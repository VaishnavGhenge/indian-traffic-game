import { randomBytes, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Socket } from 'node:net';
import type { Plugin } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { TopDownSim, type TDObstacle } from '../src/topdown/TopDownSim';
import { TD_DIFFICULTIES, TD_PLAYER_SPECS, TD_ROAD_LENGTH, TD_VEHICLE_SPECS } from '../src/topdown/TopDownTypes';
import type { TDDifficulty, TDPlayerRideId } from '../src/topdown/TopDownTypes';
import type {
  AgentDyn,
  AgentMeta,
  LanClientMsg,
  LanServerMsg,
  PeerTick,
  Pose,
  PoseTuple,
  Racer,
  RoomView,
} from '../src/topdown/LanProtocol';

const INPUT_OFF = { throttle: false, brake: false, left: false, right: false, horn: false, dipper: false };
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Generous upper bound on any ride's forward speed (m/s), incl. slipstream boost. */
const MAX_PLAUSIBLE_SPEED = 75;
/** Start line s used by TopDownSim.makePlayer. */
const START_S = 16;
/** After the first finisher, remaining racers get this long before they are marked DNF. */
const FINISH_GRACE_MS = 90_000;
/** A racer whose pose has not updated for this long is dropped from the race (DNF). */
const POSE_STALE_DNF_MS = 30_000;
/** Poses older than this are not used as traffic obstacles. */
const OBSTACLE_MAX_AGE_MS = 1_000;

function isRide(v: unknown): v is TDPlayerRideId {
  return typeof v === 'string' && Object.hasOwn(TD_PLAYER_SPECS, v);
}

function isDifficulty(v: unknown): v is TDDifficulty {
  return typeof v === 'string' && Object.hasOwn(TD_DIFFICULTIES, v);
}

/** Same sizing as TopDownSim.makePlayer. */
function rideHalfExtents(ride: TDPlayerRideId): { halfW: number; halfL: number } {
  const vSpec = TD_VEHICLE_SPECS[TD_PLAYER_SPECS[ride].kind];
  return { halfW: vSpec.width * 0.46, halfL: vSpec.length * 0.47 };
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function sanitizeName(raw: unknown, fallbackNum: number): string {
  if (typeof raw !== 'string') return `Driver ${fallbackNum}`;
  const clean = raw.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 16);
  return clean || `Driver ${fallbackNum}`;
}

function sendJson(ws: WebSocket | undefined, msg: LanServerMsg): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  if (msg.t === 'tick' && ws.bufferedAmount > 32_768) return; // drop stale tick on congested Wi-Fi
  ws.send(JSON.stringify(msg));
}

function parsePoseTuple(raw: unknown): Pose | undefined {
  if (!Array.isArray(raw) || raw.length < 7) return;
  const [s, lateral, speed, heading, steeringAngle, wheelPhase, braking, lean = 0] = raw as PoseTuple;
  if ([s, lateral, speed, heading, steeringAngle, wheelPhase, lean].some(v => typeof v !== 'number' || !Number.isFinite(v))) {
    return;
  }
  return {
    s: Math.max(0, Math.min(TD_ROAD_LENGTH + 5, s)),
    lateral: Math.max(-25, Math.min(15, lateral)),
    speed: Math.max(0, Math.min(72, speed)),
    heading: Math.max(-1.1, Math.min(1.1, heading)),
    steeringAngle: Math.max(-0.65, Math.min(0.65, steeringAngle)),
    wheelPhase: Math.max(0, Math.min(1_000_000, wheelPhase)),
    braking: braking === 1,
    lean: Math.max(-0.85, Math.min(0.85, lean)),
  };
}

export function lanRacing(): Plugin {
  type Member = Omit<Racer, 'host'> & {
    token: string;
    seen: number;
    /** Server time of the last accepted pose this round. */
    poseAt?: number;
    /** Finish time in ms since race start. */
    timeMs?: number;
    /** Racer number this member is spectating (traffic window follows them). */
    watch?: number;
    ws?: WebSocket;
    knownAgents: Set<number>;
  };
  type Room = {
    code: string;
    sim: TopDownSim;
    members: Member[];
    host: Member;
    round: number;
    startsAt: number | null;
    updated: number;
    lastBroadcast: number;
    nextPlace: number;
    /** Server time the first racer finished this round, for the DNF grace period. */
    firstFinishAt: number | null;
  };

  const rooms = new Map<string, Room>();
  const sessions = new Map<string, { room: Room; member: Member }>();

  function isRacing(room: Room): boolean {
    return room.startsAt !== null && room.members.some(member => member.status === 'racing');
  }

  /** Ends the round once nobody is racing, so the room returns to the lobby.
   * Non-host ready flags were cleared at race start; any set since (from the end screen) carry over. */
  function endRaceIfDone(room: Room, now: number): boolean {
    if (room.startsAt === null || room.members.some(member => member.status === 'racing')) return false;
    room.startsAt = null;
    room.firstFinishAt = null;
    room.sim.externalObstacles = [];
    broadcastRoom(room, now);
    return true;
  }

  /** DNF racers who stopped reporting or ran past the post-finish grace period. */
  function superviseRace(room: Room, now: number): void {
    if (room.startsAt === null || room.startsAt > now) return;
    const graceOver = room.firstFinishAt !== null && now - room.firstFinishAt > FINISH_GRACE_MS;
    let changed = false;
    for (const member of room.members) {
      if (member.status !== 'racing') continue;
      const lastPose = Math.max(room.startsAt, member.poseAt ?? 0);
      if (graceOver || now - lastPose > POSE_STALE_DNF_MS) {
        member.status = 'dnf';
        member.place = undefined;
        changed = true;
      }
    }
    if (!endRaceIfDone(room, now) && changed) broadcastRoom(room, now);
  }

  /** Real players as obstacles for the authoritative traffic sim. */
  function updateObstacles(room: Room, now: number): void {
    const obstacles: TDObstacle[] = [];
    for (const member of room.members) {
      const pose = member.pose;
      if (!pose || member.status !== 'racing' || member.poseAt === undefined) continue;
      if (!member.ws || member.ws.readyState !== WebSocket.OPEN) continue;
      const age = (now - member.poseAt) / 1000;
      if (age * 1000 > OBSTACLE_MAX_AGE_MS) continue;
      const { halfW, halfL } = rideHalfExtents(member.ride);
      obstacles.push({
        s: pose.s + pose.speed * Math.min(age, 0.25),
        lateral: pose.lateral,
        halfW,
        halfL,
        speed: pose.speed,
      });
    }
    room.sim.externalObstacles = obstacles;
  }

  function view(room: Room, member: Member, now: number): RoomView {
    return {
      code: room.code,
      host: room.host === member,
      number: member.number,
      difficulty: room.sim.difficulty,
      round: room.round,
      startsIn: room.startsAt === null ? null : Math.max(0, (room.startsAt - now) / 1000),
      racers: room.members.map(({ number, name, ride, ready, pose, status, place, timeMs }) => ({
        number,
        name,
        ride,
        host: room.host.number === number,
        ready,
        pose,
        status,
        place,
        timeMs,
      })),
    };
  }

  function broadcastRoom(room: Room, now = Date.now()): void {
    for (const member of room.members) {
      sendJson(member.ws, { t: 'room', room: view(room, member, now) });
    }
  }

  function leave(room: Room, member: Member): void {
    sessions.delete(member.token);
    if (member.ws && member.ws.readyState === WebSocket.OPEN) {
      member.ws.close(1000, 'left');
    }
    member.ws = undefined;
    room.members = room.members.filter(other => other !== member);
    if (!room.members.length) {
      rooms.delete(room.code);
    } else {
      if (room.host === member) {
        room.host = room.members[0];
        room.host.ready = true;
      }
      if (!endRaceIfDone(room, Date.now())) broadcastRoom(room);
    }
  }

  function broadcastTicks(room: Room, now: number): void {
    const allPeers: PeerTick[] = [];
    for (const m of room.members) {
      if (!m.pose) continue;
      allPeers.push([
        m.number,
        r2(m.pose.s),
        r2(m.pose.lateral),
        r2(m.pose.speed),
        r3(m.pose.heading),
        r3(m.pose.steeringAngle),
        r2(m.pose.wheelPhase),
        m.pose.braking ? 1 : 0,
        r3(m.pose.lean ?? 0),
      ]);
    }

    const agents = room.sim.agents;
    for (const member of room.members) {
      if (!member.ws || member.ws.readyState !== WebSocket.OPEN || member.ws.bufferedAmount > 32_768) {
        continue;
      }
      const watched = member.watch !== undefined && member.status !== 'racing'
        ? room.members.find(other => other.number === member.watch && other.pose)
        : undefined;
      const ms = (watched ?? member).pose?.s ?? START_S;
      const meta: AgentMeta[] = [];
      const dyn: AgentDyn[] = [];
      for (let i = 0; i < agents.length; i++) {
        const a = agents[i];
        const ds = a.s - ms;
        if (ds < -140 || ds > 210) continue;
        if (!member.knownAgents.has(a.id)) {
          member.knownAgents.add(a.id);
          meta.push([
            a.id,
            a.kind,
            a.color,
            a.helmetColor,
            a.jacketColor,
            a.direction,
            a.wrongSide ? 1 : 0,
            r2(a.halfW),
            r2(a.halfL),
          ]);
        }
        const flags = (a.braking ? 1 : 0) | ((a.blinker + 1) << 1);
        dyn.push([
          a.id,
          r2(a.s),
          r2(a.lateral),
          r2(a.speed),
          r3(a.heading),
          r3(a.steeringAngle),
          flags,
          r3(a.lean),
          r3(a.headYaw),
        ]);
      }

      const peersForMember = allPeers.filter(p => p[0] !== member.number);
      const msg: LanServerMsg = meta.length
        ? { t: 'tick', r: room.round, p: peersForMember, m: meta, a: dyn }
        : { t: 'tick', r: room.round, p: peersForMember, a: dyn };
      member.ws.send(JSON.stringify(msg));
    }
    room.lastBroadcast = now;
  }

  function install(server: {
    httpServer: HttpServer | null;
    middlewares: { use: (path: string, handler: (req: IncomingMessage, res: ServerResponse) => void) => void };
  }) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

    // Authoritative 40Hz simulation step + 25Hz WebSocket broadcast
    const simLoop = setInterval(() => {
      const now = Date.now();
      for (const room of rooms.values()) {
        superviseRace(room, now);
        if (!isRacing(room)) continue;
        room.updated = Math.max(room.updated, now - 200);
        if (room.updated + 25 <= now) updateObstacles(room, now);
        while (room.updated + 25 <= now) {
          room.sim.step(0.025, INPUT_OFF, false);
          room.updated += 25;
        }
        if (now - room.lastBroadcast >= 40) {
          broadcastTicks(room, now);
        }
      }
    }, 20);
    simLoop.unref();

    // Idle session reaper
    const timeout = setInterval(() => {
      const now = Date.now();
      for (const room of rooms.values()) {
        for (const member of [...room.members]) {
          const ttl = member.ws && member.ws.readyState === WebSocket.OPEN ? 35_000 : 12_000;
          if (now - member.seen > ttl) leave(room, member);
        }
      }
    }, 4000);
    timeout.unref();

    if (server.httpServer) {
      server.httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        if (!req.url || !req.url.startsWith('/__lan_ws')) return; // let Vite HMR handle all other paths
        if (req.headers.origin && req.headers.host) {
          try {
            if (new URL(req.headers.origin).host !== req.headers.host) {
              socket.destroy();
              return;
            }
          } catch {
            socket.destroy();
            return;
          }
        }
        // Disable Nagle algorithm for minimum LAN latency!
        if ('setNoDelay' in socket && typeof (socket as Socket).setNoDelay === 'function') {
          (socket as Socket).setNoDelay(true);
        }
        wss.handleUpgrade(req, socket, head, ws => {
          wss.emit('connection', ws, req);
        });
      });
    }

    wss.on('connection', ws => {
      let bound: { room: Room; member: Member } | undefined;

      ws.on('message', raw => {
        let msg: LanClientMsg;
        try {
          msg = JSON.parse(String(raw)) as LanClientMsg;
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') return;
        const now = Date.now();

        if (msg.t === 'auth') {
          const entry = typeof msg.token === 'string' ? sessions.get(msg.token) : undefined;
          if (!entry) {
            sendJson(ws, { t: 'left', reason: 'LAN session expired. Rejoin the room.' });
            ws.close(1000, 'expired');
            return;
          }
          if (entry.member.ws && entry.member.ws !== ws && entry.member.ws.readyState === WebSocket.OPEN) {
            entry.member.ws.close(1000, 'replaced');
          }
          bound = entry;
          entry.member.ws = ws;
          entry.member.seen = now;
          entry.member.knownAgents.clear();
          sendJson(ws, { t: 'room', room: view(entry.room, entry.member, now) });
          return;
        }

        if (!bound) return;
        const { room, member } = bound;
        member.seen = now;

        switch (msg.t) {
          case 'pose': {
            if (msg.r !== room.round || room.startsAt === null || room.startsAt > now || member.status !== 'racing') {
              return;
            }
            const pose = parsePoseTuple(msg.p);
            if (pose) {
              // Cap forward progress at a plausible rate since the last accepted pose (or the start line).
              const prevS = member.pose?.s ?? START_S;
              const prevAt = member.poseAt ?? room.startsAt;
              const maxS = prevS + (MAX_PLAUSIBLE_SPEED * Math.max(0, now - prevAt)) / 1000 + 20;
              if (pose.s > maxS) pose.s = maxS;
              member.pose = pose;
              member.poseAt = now;
            }
            const minRaceMs = ((TD_ROAD_LENGTH - START_S) / MAX_PLAUSIBLE_SPEED) * 1000;
            let statusChanged = false;
            if (msg.st === 'finished' && pose && pose.s >= TD_ROAD_LENGTH && now - room.startsAt >= minRaceMs) {
              member.status = 'finished';
              member.place = room.nextPlace++;
              member.timeMs = now - room.startsAt;
              room.firstFinishAt ??= now;
              statusChanged = true;
            } else if (msg.st === 'crashed') {
              member.status = 'crashed';
              member.place = undefined;
              member.timeMs = undefined;
              statusChanged = true;
            }
            if (statusChanged && !endRaceIfDone(room, now)) broadcastRoom(room, now);
            break;
          }
          case 'cfg': {
            if (isRacing(room)) {
              // Mid-race only a non-host who is already out may flag ready for the next round
              if (typeof msg.ready === 'boolean' && room.host !== member && member.status !== 'racing' &&
                  member.ready !== msg.ready) {
                member.ready = msg.ready;
                broadcastRoom(room, now);
              }
              return;
            }
            if (isRide(msg.ride)) {
              member.ride = msg.ride;
            }
            if (typeof msg.name === 'string') {
              member.name = sanitizeName(msg.name, member.number);
            }
            if (typeof msg.ready === 'boolean' && room.host !== member) {
              member.ready = msg.ready;
            }
            if (room.host === member && isDifficulty(msg.difficulty)) {
              room.sim.difficulty = msg.difficulty;
            }
            broadcastRoom(room, now);
            break;
          }
          case 'start': {
            if (room.host !== member || room.members.length < 2 || isRacing(room)) {
              sendJson(ws, { t: 'err', error: 'Host can start once at least 2 players are in the room.' });
              return;
            }
            const notReady = room.members.filter(player => player !== room.host && !player.ready);
            if (notReady.length) {
              sendJson(ws, { t: 'err', error: `Waiting for ${notReady.map(player => player.name).join(', ')} to ready up.` });
              return;
            }
            room.sim.reset(room.sim.difficulty, false);
            room.round++;
            room.updated = room.startsAt = now + 3200;
            room.lastBroadcast = 0;
            room.nextPlace = 1;
            room.firstFinishAt = null;
            room.sim.externalObstacles = [];
            for (const player of room.members) {
              player.status = 'racing';
              player.pose = undefined;
              player.poseAt = undefined;
              player.place = undefined;
              player.timeMs = undefined;
              player.watch = undefined;
              if (player !== room.host) player.ready = false;
              player.knownAgents.clear();
            }
            broadcastRoom(room, now);
            broadcastTicks(room, now);
            break;
          }
          case 'watch': {
            if (msg.n === null) member.watch = undefined;
            else if (typeof msg.n === 'number' && Number.isInteger(msg.n)) member.watch = msg.n;
            break;
          }
          case 'leave': {
            leave(room, member);
            bound = undefined;
            break;
          }
        }
      });

      ws.on('close', () => {
        if (bound && bound.member.ws === ws) {
          bound.member.ws = undefined;
        }
      });
    });

    // HTTP endpoints for create / join / pagehide-leave beacon
    server.middlewares.use('/__lan', async (req, res) => {
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(body));
      };
      try {
        if (req.method !== 'POST' || req.headers['sec-fetch-site'] === 'cross-site' ||
            (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)) {
          return reply(403, { error: 'Open the game from the LAN host address.' });
        }
        let raw = '';
        for await (const chunk of req) {
          raw += chunk.toString();
          if (raw.length > 4096) return reply(413, { error: 'Request is too large.' });
        }
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object' || Array.isArray(data)) return reply(400, { error: 'Invalid request.' });
        const now = Date.now();

        if (data.action === 'leave') {
          const entry = typeof data.token === 'string' ? sessions.get(data.token) : undefined;
          if (entry) leave(entry.room, entry.member);
          return reply(200, {});
        }

        if (data.action === 'create' || data.action === 'join') {
          if (!isRide(data.ride)) return reply(400, { error: 'Choose a vehicle.' });
          let room = typeof data.code === 'string' ? rooms.get(data.code.trim().toUpperCase()) : undefined;
          if (data.action === 'join' && !room) return reply(404, { error: 'Room code not found. Check the 5-letter code.' });
          if (data.action === 'create' && rooms.size >= 24) return reply(409, { error: 'Too many open rooms on this LAN server.' });
          const existing = data.action === 'join' ? room : undefined;
          if (existing) {
            if (existing.members.length >= 4) return reply(409, { error: 'That room is full (4/4 players).' });
            if (isRacing(existing)) return reply(409, { error: 'That room is currently mid-race. Try again after the round.' });
          }
          const number = [1, 2, 3, 4].find(n => !existing?.members.some(player => player.number === n))!;
          const member: Member = {
            token: randomBytes(24).toString('hex'),
            number,
            name: sanitizeName(data.name, number),
            ride: data.ride,
            ready: !existing,
            seen: now,
            status: existing && existing.round > 0 ? 'finished' : 'racing',
            knownAgents: new Set<number>(),
          };
          if (!existing) {
            let code: string;
            do { code = Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); }
            while (rooms.has(code));
            const sim = new TopDownSim();
            sim.difficulty = isDifficulty(data.difficulty) ? data.difficulty : 'moderate';
            room = {
              code,
              sim,
              host: member,
              members: [],
              round: 0,
              startsAt: null,
              updated: now,
              lastBroadcast: 0,
              nextPlace: 1,
              firstFinishAt: null,
            };
            rooms.set(code, room);
          }
          room!.members.push(member);
          sessions.set(member.token, { room: room!, member });
          broadcastRoom(room!, now);
          const port = new URL('http://' + req.headers.host).port;
          const urls = Object.values(networkInterfaces()).flat().flatMap(address =>
            address?.family === 'IPv4' && !address.internal
              ? [`http://${address.address}${port ? ':' + port : ''}/`] : []);
          return reply(200, { token: member.token, urls, room: view(room!, member, now) });
        }

        return reply(400, { error: 'Unknown LAN action.' });
      } catch {
        if (!res.headersSent) reply(400, { error: 'Invalid LAN request.' });
      }
    });
  }

  return { name: 'lan-racing', configureServer: install, configurePreviewServer: install };
}
