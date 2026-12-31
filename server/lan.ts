import { ArrivalClock, CONTACT_HORIZON_MS } from '../src/topdown/LanProtocol';
import { crossingTime, orderFinishers, Series } from './RaceTiming';
import { drawGrid, gridPosition, ROOM_CAPACITY } from '../src/topdown/RaceGrid';
import { Rankings } from './Rankings';
import { isCourse, isSky } from '../src/topdown/Courses';
import { contact, type Body, type Kick } from '../src/topdown/HighwayContact';
import { randomBytes, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Socket } from 'node:net';
import type { Plugin, ViteDevServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { TopDownSim, type TDObstacle } from '../src/topdown/TopDownSim';
import { TD_DIFFICULTIES, TD_HANDLING, TD_PLAYER_SPECS, TD_VEHICLE_SPECS, type TDHandling } from '../src/topdown/TopDownTypes';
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
/** Room above that for a Formula 1 car on the circuit, where it runs its longer gears. */
const paceOf = (sim: { circuit: boolean }) => sim.circuit ? 100 / MAX_PLAUSIBLE_SPEED : 1;
const topKmh = (ride: TDPlayerRideId, sim: { circuit: boolean }) =>
  TD_PLAYER_SPECS[ride].maxSpeedKmh * (sim.circuit ? TD_PLAYER_SPECS[ride].trackSpeed ?? 1 : 1);
/** Start line s used by TopDownSim.makePlayer. */
const START_S = 16;
/** After the first finisher, remaining racers get this long before they are marked DNF. */
const FINISH_GRACE_MS = 90_000;
/** Laps in a hatchback take far longer than in a Formula 1 car. */
const CIRCUIT_GRACE_MS = 180_000;
/** A racer whose pose has not updated for this long is dropped from the race (DNF). */
const POSE_STALE_DNF_MS = 30_000;
/** Poses older than this are not used as traffic obstacles. */
const OBSTACLE_MAX_AGE_MS = 1_000;

function isRide(v: unknown): v is TDPlayerRideId {
  return typeof v === 'string' && Object.hasOwn(TD_PLAYER_SPECS, v);
}

function isHandling(v: unknown): v is TDHandling {
  return typeof v === 'string' && Object.hasOwn(TD_HANDLING, v);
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
  if (msg.t === 'tick' && ws.bufferedAmount > 49_152) return; // drop stale tick on severely congested Wi-Fi
  ws.send(JSON.stringify(msg));
}

function parsePoseTuple(raw: unknown, length: number, top = 72): Pose | undefined {
  if (!Array.isArray(raw) || raw.length < 7) return;
  const [s, lateral, speed, heading, steeringAngle, wheelPhase, braking, lean = 0, stats] = raw as PoseTuple;
  if ([s, lateral, speed, heading, steeringAngle, wheelPhase, lean].some(v => typeof v !== 'number' || !Number.isFinite(v))) {
    return;
  }
  return {
    stats: Array.isArray(stats) && stats.length === 3 &&
      stats.every(n => Number.isSafeInteger(n) && n >= 0) &&
      stats[0] <= 100 && stats[1] <= 99999999 && stats[2] <= 99999 ? stats : undefined,
    s: Math.max(0, Math.min(length + 5, s)),
    lateral: Math.max(-25, Math.min(15, lateral)),
    speed: Math.max(0, Math.min(top, speed)),
    heading: Math.max(-4, Math.min(4, heading)),
    steeringAngle: Math.max(-0.65, Math.min(0.65, steeringAngle)),
    wheelPhase: Math.max(0, Math.min(1_000_000, wheelPhase)),
    braking: braking === 1,
    lean: Math.max(-0.85, Math.min(0.85, lean)),
  };
}

export function raceServer(gameOrigin?: string) {
  type SentAgent = {
    at: number;
    lat: number;
    speed: number;
    heading: number;
    steer: number;
    flags: number;
    wreck: boolean;
  };
  type Member = Omit<Racer, 'host'> & {
    token: string;
    ip: string;
    seen: number;
    /** Server time of the last accepted pose this round. */
    poseAt?: number;
    /** When the last pose was sampled, with upload jitter removed. Positions only. */
    sampleAt?: number;
    clock?: ArrivalClock;
    /** Finish time in ms since race start. */
    timeMs?: number;
    /** Racer number this member is spectating (traffic window follows them). */
    watch?: number;
    ws?: WebSocket;
    knownAgents: Set<number>;
    sentAgents: Map<number, SentAgent>;
    overhead: boolean;
    motion?: [number, number];
    signals: number;
    contactId: number;
    checkpoint: number;
    awaitingSince?: number;
    hitCooldown: Map<string, number>;
  };
  type Room = {
    code: string;
    creatorIp: string;
    sim: TopDownSim;
    members: Member[];
    host: Member;
    round: number;
    startsAt: number | null;
    updated: number;
    nextBroadcast: number;
    playerContact: boolean;
    solidRound: boolean;
    publicRace: boolean;
    nextEntrant: number;
    catchUp: boolean;
    series?: Series;
    departedFinishers: Racer[];
    /** Server time the first racer finished this round, for the DNF grace period. */
    firstFinishAt: number | null;
  };

  const rooms = new Map<string, Room>();
  const rankings = new Rankings();
  const available = (r: Room) => r.publicRace && !isRacing(r) && r.members.length < ROOM_CAPACITY;
  const board = (r: Room) => [r.sim.course,r.sim.sky,r.sim.difficulty].join('/');
  const sessions = new Map<string, { room: Room; member: Member }>();
  const httpRates = new Map<string, { start: number; count: number }>();
  const wsCounts = new Map<string, { total: number; unauth: number }>();

  function clientIp(req: IncomingMessage): string {
    if (gameOrigin) {
      const xff = req.headers['x-forwarded-for'];
      const raw = Array.isArray(xff) ? xff[xff.length - 1] : xff;
      if (typeof raw === 'string') {
        const parts = raw.split(',');
        for (let i = parts.length - 1; i >= 0; i--) {
          const entry = parts[i].trim();
          if (entry) return entry;
        }
      }
    }
    return req.socket.remoteAddress || 'unknown';
  }

  function allowHttp(ip: string, now: number): boolean {
    const entry = httpRates.get(ip);
    if (!entry || now - entry.start >= 10_000) {
      httpRates.set(ip, { start: now, count: 1 });
      return true;
    }
    if (entry.count >= 40) return false;
    entry.count++;
    return true;
  }

  function isRacing(room: Room): boolean {
    return room.startsAt !== null && room.members.some(member => member.status === 'racing');
  }

  /** Ends the round once nobody is racing, so the room returns to the lobby.
   * Non-host ready flags were cleared at race start; any set since (from the end screen) carry over. */
  function endRaceIfDone(room: Room, now: number): boolean {
    if (room.startsAt === null || room.members.some(member => member.status === 'racing')) return false;
    room.series?.score([...room.members,...room.departedFinishers]);
    room.startsAt = null;
    room.firstFinishAt = null;
    room.sim.externalObstacles = [];
    broadcastRoom(room, now);
    return true;
  }

  /** DNF racers who stopped reporting or ran past the post-finish grace period. */
  function superviseRace(room: Room, now: number): void {
    if (room.startsAt === null || room.startsAt > now) return;
    const graceOver = room.firstFinishAt !== null && now - room.firstFinishAt > (room.sim.circuit ? CIRCUIT_GRACE_MS : FINISH_GRACE_MS);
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
        s: pose.s + (member.motion?.[0] ?? pose.speed) * Math.min(age, 0.25),
        vl: member.motion?.[1],
        horn: !!(member.signals & 1),
        dipper: !!(member.signals & 2),
        lateral: pose.lateral,
        halfW,
        halfL,
        speed: pose.speed,
      });
    }
    room.sim.externalObstacles = obstacles;
  }

  // Resolve each pair once, with both poses predicted to the same instant.
  // Immediately update the server's tracked pose/motion so rivals see the crash
  // without waiting for an extra round trip, and use per-target cooldowns instead
  // of locking a driver out of all collisions for 500ms.
  function resolveContacts(room: Room, now: number): boolean {
    const drivers: { member: Member; body: Body }[] = [];
    for (const member of room.members) {
      const { pose, motion } = member;
      const poseAt = member.sampleAt ?? member.poseAt;
      if (!member.overhead || member.status !== 'racing' || !pose || !motion || !poseAt ||
          member.ws?.readyState !== WebSocket.OPEN || now - poseAt > CONTACT_HORIZON_MS) continue;
      if (member.awaitingSince !== undefined && now - member.awaitingSince >= 220) {
        member.awaitingSince = undefined;
      }
      const age = Math.max(0, now - poseAt) / 1000;
      const [vs, vl] = motion;
      drivers.push({ member, body: { ...rideHalfExtents(member.ride), mass: TD_PLAYER_SPECS[member.ride].massKg,
        s: pose.s + age * vs, lateral: pose.lateral + age * vl, heading: pose.heading, vs, vl } });
    }
    let contacted = false;
    function cooling(m: Member, key: string): boolean {
      const until = m.hitCooldown.get(key);
      if (until === undefined) return false;
      if (now >= until) {
        m.hitCooldown.delete(key);
        return false;
      }
      return true;
    }
    function deliver(m: Member, body: Body, kick: Kick, targetKey: string, rival?: number, agent?: number) {
      contacted = true;
      m.awaitingSince = now;
      m.hitCooldown.set(targetKey, now + (rival !== undefined ? 180 : 150));
      // Immediately reflect the impulse in server state so ticks broadcast the
      // post-collision trajectory right away without an extra client round-trip.
      if (m.pose) {
        const nvs = Math.max(-12, Math.min(72 * paceOf(room.sim), body.vs + kick.dvs));
        const nvl = Math.max(-15, Math.min(15, body.vl + kick.dvl));
        const c = Math.cos(m.pose.heading), s = Math.sin(m.pose.heading);
        m.pose.s = Math.max(2, Math.min(room.sim.roadLength + 5, body.s + kick.ds));
        m.pose.lateral = Math.max(-25, Math.min(15, body.lateral + kick.dl));
        m.pose.speed = Math.max(0, Math.min(72 * paceOf(room.sim), nvs * c + nvl * s));
        m.motion = [nvs, nvl];
        m.poseAt = m.sampleAt = now;
        body.s = m.pose.s;
        body.lateral = m.pose.lateral;
        body.vs = nvs;
        body.vl = nvl;
      }
      sendJson(m.ws, { t: 'contact', r: room.round, id: ++m.contactId, kick, rival, agent });
    }
    const solid = room.solidRound;
    for (let i = 0; i < drivers.length; i++) {
      const a = drivers[i];
      for (let j = i + 1; solid && j < drivers.length; j++) {
        const b = drivers[j];
        const keyA = `r${b.member.number}`;
        const keyB = `r${a.member.number}`;
        if (cooling(a.member, keyA) || cooling(b.member, keyB)) continue;
        const hit = contact(a.body, b.body);
        if (!hit) continue;
        deliver(a.member, a.body, hit[0], keyA, b.member.number);
        deliver(b.member, b.body, hit[1], keyB, a.member.number);
      }
      for (const vehicle of room.sim.agents) {
        const key = `a${vehicle.id}`;
        if (cooling(a.member, key)) continue;
        const hit = room.sim.trafficContact(a.body, vehicle);
        if (!hit) continue;
        deliver(a.member, a.body, hit, key, undefined, vehicle.id);
        break;
      }
    }
    return contacted;
  }

  function view(room: Room, member: Member, now: number): RoomView {
    return {
      code: room.code,
      host: room.host === member,
      number: member.number,
      difficulty: room.sim.difficulty,
      handling: room.sim.handling,
      catchUp: room.catchUp,
      sprint: room.sim.sprint,
      championship: !!room.series,
      series: room.series,
      course: room.sim.course,
      sky: room.sim.sky,
      round: room.round,
      startsIn: room.startsAt === null ? null : Math.max(0, (room.startsAt - now) / 1000),
      publicRace: room.publicRace,
      serverContacts: member.overhead,
      playerContact: isRacing(room) ? room.solidRound : room.members.every(m => m.overhead) ? room.playerContact : undefined,
      departedFinishers: room.departedFinishers,
      racers: room.members.map(({ number, gridSlot, name, ride, ready, pose, status, place, timeMs, entrant, sectors }) => ({
        number, gridSlot, entrant, sectors,
        name,
        ride,
        host: room.host.number === number,
        ready,
        // Show the full grid during countdown, before the first movement
        // packet. Keep simulated obstacles limited to reported poses.
        pose: pose ?? (gridSlot !== undefined && room.startsAt !== null && now < room.startsAt ? {
          ...gridPosition(gridSlot), speed: 0, heading: 0, steeringAngle: 0, wheelPhase: 0, braking: false,
        } : undefined),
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
    if (!sessions.delete(member.token)) return;
    if (member.place !== undefined) {
      const { number, name, ride, status, place, timeMs } = member;
      room.departedFinishers.push({ number, name, ride, status, place, timeMs, entrant:member.entrant, sectors:member.sectors, host: false, ready: false });
    }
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
    const roadLen = room.sim.roadLength;
    for (const m of room.members) {
      if (!m.pose) continue;
      // A new broadcast can still contain an old driver sample. Preserve its age
      // so receivers can coast visually without extending the server collision horizon.
      const poseAgeMs = Math.round(Math.max(0, now - (m.sampleAt ?? m.poseAt ?? now)));
      const age = Math.min(CONTACT_HORIZON_MS, poseAgeMs) / 1000;
      const vs = m.motion ? m.motion[0] : m.pose.speed * Math.cos(m.pose.heading);
      const vl = m.motion ? m.motion[1] : m.pose.speed * Math.sin(m.pose.heading);
      const predS = Math.max(0, Math.min(roadLen + 5, m.pose.s + vs * age));
      const predLat = Math.max(-25, Math.min(15, m.pose.lateral + vl * age));
      allPeers.push([
        m.number,
        r2(predS),
        r2(predLat),
        r2(m.pose.speed),
        r3(m.pose.heading),
        r3(m.pose.steeringAngle),
        r2(m.pose.wheelPhase),
        m.pose.braking ? 1 : 0,
        r3(m.pose.lean ?? 0),
        r2(vs),
        r2(vl),
        poseAgeMs,
        m.pose.stats,
      ]);
    }

    const agents = room.sim.agents;
    for (const member of room.members) {
      if (!member.ws || member.ws.readyState !== WebSocket.OPEN || member.ws.bufferedAmount > 49_152) {
        continue;
      }
      const peersForMember = allPeers.filter(p => p[0] !== member.number);
      // On temporary socket backpressure, keep peer positions flowing instead of starving rivals.
      if (member.ws.bufferedAmount > 16_384) {
        if (peersForMember.length) {
          member.ws.send(JSON.stringify({ t: 'tick', r: room.round, ts: now, p: peersForMember, a: [] } satisfies LanServerMsg));
        }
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
        const isNew = !member.knownAgents.has(a.id);
        if (isNew) {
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
        const flags = (a.braking ? 1 : 0) | ((a.blinker + 1) << 1) | (member.overhead && a.hornTime ? 8 : 0) | ((a.incident ?? 0) << 4);
        const prev = member.sentAgents.get(a.id);
        const wrecked = !!a.wreck;
        let shouldSend = isNew || !prev || wrecked;
        if (!shouldSend && prev) {
          const elapsed = now - prev.at;
          if (a.parked || a.speed === 0) {
            shouldSend = prev.speed !== a.speed || elapsed >= 450 || flags !== prev.flags || prev.wreck ||
              Math.abs(a.lateral - prev.lat) > 0.05 || Math.abs(a.heading - prev.heading) > 0.02;
          } else {
            const near = ds >= -55 && ds <= 135;
            const changed = flags !== prev.flags || prev.wreck ||
              Math.abs(a.speed - prev.speed) > 0.25 ||
              Math.abs(a.lateral - prev.lat) > 0.05 ||
              Math.abs(a.heading - prev.heading) > 0.02 ||
              Math.abs(a.steeringAngle - prev.steer) > 0.04;
            const interval = near ? (changed ? 0 : 115) : (changed ? 65 : 160);
            shouldSend = elapsed >= interval;
          }
        }
        if (!shouldSend) continue;
        member.sentAgents.set(a.id, {
          at: now,
          lat: a.lateral,
          speed: a.speed,
          heading: a.heading,
          steer: a.steeringAngle,
          flags,
          wreck: wrecked,
        });
        if (a.wreck) {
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
            r2(a.wreck.vs),
            r2(a.wreck.vlat),
          ]);
        } else if (a.lean !== 0 || a.headYaw !== 0) {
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
        } else {
          dyn.push([
            a.id,
            r2(a.s),
            r2(a.lateral),
            r2(a.speed),
            r3(a.heading),
            r3(a.steeringAngle),
            flags,
          ]);
        }
      }
      // Prune entries that left the send window so re-entry snaps/sends immediately
      if (member.sentAgents.size > 90) {
        for (const [id, entry] of member.sentAgents) {
          if (now - entry.at > 1500) member.sentAgents.delete(id);
        }
      }

      const msg: LanServerMsg = meta.length
        ? { t: 'tick', r: room.round, ts: now, p: peersForMember, m: meta, a: dyn }
        : { t: 'tick', r: room.round, ts: now, p: peersForMember, a: dyn };
      member.ws.send(JSON.stringify(msg));
    }
  }

  function install(server: {
    httpServer: ViteDevServer['httpServer'];
    middlewares: { use: (path: string, handler: (req: IncomingMessage, res: ServerResponse) => void) => void };
  }) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });

    // Authoritative 50Hz simulation step + drift-corrected 30Hz WebSocket broadcast (immediate flush on contact)
    const simLoop = setInterval(() => {
      const now = Date.now();
      for (const room of rooms.values()) {
        superviseRace(room, now);
        if (!isRacing(room)) continue;
        room.updated = Math.max(room.updated, now - 160);
        let contacted = false;
        if (room.updated + 20 <= now) updateObstacles(room, now);
        while (room.updated + 20 <= now) {
          room.sim.step(0.02, INPUT_OFF, false);
          room.updated += 20;
          if (resolveContacts(room, room.updated)) contacted = true;
        }
        if (contacted || now >= room.nextBroadcast) {
          broadcastTicks(room, now);
          room.nextBroadcast = contacted
            ? now + 33
            : Math.max(now + 16, (room.nextBroadcast || now) + 33);
        }
      }
    }, 16);
    simLoop.unref();

    // Idle session reaper & rate-limit map cleanup
    const timeout = setInterval(() => {
      const now = Date.now();
      for (const room of rooms.values()) {
        for (const member of [...room.members]) {
          const ttl = member.ws && member.ws.readyState === WebSocket.OPEN ? 35_000 : 12_000;
          if (now - member.seen > ttl) leave(room, member);
        }
      }
      for (const [ip, entry] of httpRates) {
        if (now - entry.start >= 10_000) httpRates.delete(ip);
      }
    }, 4000);
    timeout.unref();

    if (server.httpServer) {
      server.httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        if (gameOrigin) {
          if (req.url !== '/__lan_ws' || req.headers.origin !== gameOrigin || wss.clients.size >= 110) {
            socket.destroy();
            return;
          }
        } else if (req.url !== '/__lan_ws') return; // Vite HMR
        if (!gameOrigin && req.headers.origin && req.headers.host) {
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
        const ip = clientIp(req);
        const counts = wsCounts.get(ip);
        if (counts && (counts.total >= 16 || counts.unauth >= 10)) {
          socket.destroy();
          return;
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

    wss.on('connection', (ws, req: IncomingMessage) => {
      let bound: { room: Room; member: Member } | undefined;
      const ip = clientIp(req);
      let ipEntry = wsCounts.get(ip);
      if (!ipEntry) {
        ipEntry = { total: 0, unauth: 0 };
        wsCounts.set(ip, ipEntry);
      }
      ipEntry.total++;
      ipEntry.unauth++;
      let countedUnauth = true;
      let cleanedUp = false;
      const releaseUnauth = () => {
        if (!countedUnauth) return;
        countedUnauth = false;
        const entry = wsCounts.get(ip);
        if (entry) entry.unauth = Math.max(0, entry.unauth - 1);
      };
      const releaseSocket = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        releaseUnauth();
        const entry = wsCounts.get(ip);
        if (entry) {
          entry.total = Math.max(0, entry.total - 1);
          if (entry.total === 0 && entry.unauth === 0) wsCounts.delete(ip);
        }
      };

      const authDeadline = setTimeout(() => ws.terminate(), 4000);
      ws.on('error', () => ws.terminate());
      ws.once('close', () => {
        clearTimeout(authDeadline);
        releaseSocket();
      });
      let windowStart = Date.now();
      let messages = 0;
      ws.on('message', raw => {
        if (Date.now() - windowStart >= 1000) {
          windowStart = Date.now();
          messages = 0;
        }
        if (++messages > 180) return ws.terminate();
        let msg: LanClientMsg;
        try {
          msg = JSON.parse(String(raw)) as LanClientMsg;
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') return;
        const now = Date.now();

        if (msg.t === 'auth') {
          if (bound) return;
          clearTimeout(authDeadline);
          const entry = typeof msg.token === 'string' ? sessions.get(msg.token) : undefined;
          if (!entry) {
            sendJson(ws, { t: 'left', reason: 'Race session expired. Rejoin the room.' });
            ws.close(1000, 'expired');
            return;
          }
          if (entry.member.ws && entry.member.ws !== ws && entry.member.ws.readyState === WebSocket.OPEN) {
            entry.member.ws.close(1000, 'replaced');
          }
          releaseUnauth();
          bound = entry;
          entry.member.ws = ws;
          entry.member.seen = now;
          entry.member.knownAgents.clear();
          entry.member.sentAgents.clear();
          sendJson(ws, { t: 'room', room: view(entry.room, entry.member, now) });
          return;
        }

        if (!bound || bound.member.ws !== ws) return;
        const { room, member } = bound;
        member.seen = now;

        switch (msg.t) {
          case 'pose': {
            if (msg.r !== room.round || room.startsAt === null || room.startsAt > now || member.status !== 'racing') {
              return;
            }
            let sectorChanged = false;
            let finishAt = now;
            const pose = parsePoseTuple(msg.p, room.sim.roadLength, 72 * paceOf(room.sim));
            if (pose) {
              // Cap forward & lateral progress at plausible rates since the last accepted pose.
              const prevPose = member.pose;
              const prevS = prevPose?.s ?? gridPosition(member.gridSlot ?? 0).s;
              const prevAt = member.poseAt ?? room.startsAt;
              const dtSec = Math.max(0.02, (now - prevAt) / 1000);
              const rideMax = (topKmh(member.ride, room.sim) + 34) / 3.6;
              pose.speed = Math.min(pose.speed, rideMax);
              const maxS = prevS + (MAX_PLAUSIBLE_SPEED * paceOf(room.sim) * Math.max(0, now - prevAt)) / 1000 + 20;
              if (pose.s > maxS) pose.s = maxS;
              if (prevPose) {
                const maxLatJump = 16 * dtSec + 5;
                pose.lateral = Math.max(prevPose.lateral - maxLatJump, Math.min(prevPose.lateral + maxLatJump, pose.lateral));
              }
              let stalePreAck = false;
              if (member.overhead) {
                if (msg.ack === member.contactId && member.awaitingSince !== undefined) {
                  member.awaitingSince = undefined;
                } else if (member.awaitingSince !== undefined && now - member.awaitingSince < 220 && (msg.ack ?? 0) < member.contactId) {
                  stalePreAck = true;
                }
                member.signals = (msg.signals ?? 0) & 3;
                if (!stalePreAck) {
                  const motion = msg.motion;
                  if (Array.isArray(motion) && motion.length === 2 && motion.every(Number.isFinite)) {
                    const vs = Math.max(-12, Math.min(72 * paceOf(room.sim), rideMax, motion[0]));
                    let vl = Math.max(-12, Math.min(12, motion[1]));
                    if (prevPose && dtSec <= 0.35) {
                      const obsVl = (pose.lateral - prevPose.lateral) / dtSec;
                      vl = Math.max(obsVl - 8, Math.min(obsVl + 8, vl));
                    }
                    member.motion = [vs, vl];
                  }
                }
              }
              // Only public rounds with continuous progress qualify for the board.
              if (room.publicRace && member.checkpoint >= 0) {
                const limit = (topKmh(member.ride, room.sim) + 24) / 3.6;
                if (now - prevAt > 5000 || pose.s - prevS > limit * (now - prevAt) / 1000 + 16 ||
                    pose.s - START_S > limit * (now - room.startsAt) / 1000 + 20) member.checkpoint = -1;
                else if (pose.s >= (member.checkpoint + 1) * room.sim.roadLength / 10) member.checkpoint++;
              }
              const sectors = member.sectors ??= [];
              const line = room.sim.roadLength*(sectors.length+1)/3;
              if (sectors.length<2 && pose.s>=line) {
                const at = crossingTime(prevS,pose.s,line,prevAt,now);
                sectors.push(at-room.startsAt-(sectors[0] ?? 0));
                sectorChanged = true;
              }
              finishAt = crossingTime(prevS,pose.s,room.sim.roadLength,prevAt,now);
              if (!stalePreAck) {
                member.pose = pose;
                member.poseAt = now;
                member.sampleAt = (member.clock ??= new ArrivalClock()).at(msg.ct, now);
              }
            }
            const minRaceMs = ((room.sim.roadLength - START_S) / (MAX_PLAUSIBLE_SPEED * paceOf(room.sim))) * 1000;
            let statusChanged = sectorChanged;
            if (msg.st === 'finished' && pose && pose.s >= room.sim.roadLength && now - room.startsAt >= minRaceMs) {
              member.status = 'finished';
              member.timeMs = Math.max(Math.ceil(minRaceMs),finishAt-room.startsAt);
              if (member.sectors?.length===2) member.sectors.push(member.timeMs-member.sectors[0]-member.sectors[1]);
              orderFinishers([...room.members,...room.departedFinishers]);
              if (room.publicRace && member.checkpoint >= 10) {
                rankings.add(board(room), { name: member.name, ride: member.ride, timeMs: member.timeMs });
              }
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
            let changed = false;
            if (isRide(msg.ride) && member.ride !== msg.ride) {
              member.ride = msg.ride;
              changed = true;
            }
            if (typeof msg.name === 'string') {
              const nextName = sanitizeName(msg.name, member.number);
              if (member.name !== nextName) {
                member.name = nextName;
                changed = true;
              }
            }
            if (typeof msg.ready === 'boolean' && room.host !== member && member.ready !== msg.ready) {
              member.ready = msg.ready;
              changed = true;
            }
            if (!room.publicRace && room.host === member && room.members.every(m => m.overhead)) {
              if (typeof msg.sprint === 'boolean' && room.sim.sprint !== msg.sprint) {
                room.sim.sprint = msg.sprint;
                changed = true;
              }
              if (typeof msg.catchUp === 'boolean' && room.catchUp !== msg.catchUp) {
                room.catchUp = msg.catchUp;
                changed = true;
              }
              if (typeof msg.championship === 'boolean' && (!room.series?.heat || room.series.completed)) {
                if (msg.championship && !room.series) {
                  room.series = new Series();
                  changed = true;
                } else if (!msg.championship && room.series) {
                  room.series = undefined;
                  changed = true;
                }
              }
              if (isCourse(msg.course) && room.sim.course !== msg.course) {
                room.sim.course = msg.course;
                changed = true;
              }
              if (isSky(msg.sky) && room.sim.sky !== msg.sky) {
                room.sim.sky = msg.sky;
                changed = true;
              }
            }
            if (!room.publicRace && room.host === member && typeof msg.playerContact === 'boolean' && room.playerContact !== msg.playerContact) {
              room.playerContact = msg.playerContact;
              changed = true;
            }
            // Active rounds returned above. Guests can only configure their own driver.
            if (!room.publicRace && room.host === member) {
              if (isDifficulty(msg.difficulty) && room.sim.difficulty !== msg.difficulty) {
                room.sim.difficulty = msg.difficulty;
                changed = true;
              }
              if (isHandling(msg.handling) && room.sim.handling !== msg.handling) {
                room.sim.handling = msg.handling;
                changed = true;
              }
            }
            if (changed) broadcastRoom(room, now);
            break;
          }
          case 'ping':
            // Legacy idle keepalives need no reply. Echo only a numbered probe to its sender.
            if (typeof msg.id === 'number' && Number.isSafeInteger(msg.id)) {
              sendJson(ws, { t: 'pong', id: msg.id });
            }
            break;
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
            room.solidRound = room.playerContact && room.members.every(m => m.overhead);
            room.round++;
            room.updated = room.startsAt = now + 3200;
            room.nextBroadcast = 0;
            room.series?.start();
            room.departedFinishers = [];
            room.firstFinishAt = null;
            room.sim.externalObstacles = [];
            const grid = drawGrid(room.members.length, randomInt);
            for (const [index, player] of room.members.entries()) {
              player.gridSlot = grid[index];
              player.sectors = [];
              player.status = 'racing';
              player.pose = undefined;
              player.poseAt = player.sampleAt = undefined;
              player.place = undefined;
              player.timeMs = undefined;
              player.watch = undefined;
              player.motion = undefined;
              player.signals = player.contactId = player.checkpoint = 0;
              player.awaitingSince = undefined;
              player.hitCooldown.clear();
              if (player !== room.host) player.ready = false;
              player.knownAgents.clear();
              player.sentAgents.clear();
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
        res.writeHead(status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(JSON.stringify(body));
      };
      try {
        if (gameOrigin) {
          if (req.headers.origin !== gameOrigin) return reply(403, { error: 'Invalid game origin.' });
          res.setHeader('Access-Control-Allow-Origin', gameOrigin);
          res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
          if (req.method === 'OPTIONS') return reply(200, {});
        } else if (req.headers['sec-fetch-site'] === 'cross-site' ||
                   (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)) {
          return reply(403, { error: 'Open the game from the LAN host address.' });
        }
        if (req.method !== 'POST') return reply(405, { error: 'Expected POST.' });
        const now = Date.now();
        const ip = clientIp(req);
        if (!allowHttp(ip, now)) {
          return reply(429, { error: 'Too many requests. Try again in a few seconds.' });
        }
        let raw = '';
        const bodyTimer = setTimeout(() => req.destroy(), 5000);
        try {
          for await (const chunk of req) {
            raw += chunk.toString();
            if (raw.length > 4096) return reply(413, { error: 'Request is too large.' });
          }
        } finally {
          clearTimeout(bodyTimer);
        }
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object' || Array.isArray(data)) return reply(400, { error: 'Invalid request.' });

        if (data.action === 'rooms') {
          const open = [...rooms.values()].filter(available).map(r => ({
            course: r.sim.course, sky: r.sim.sky, difficulty: r.sim.difficulty, code: r.code, drivers: r.members.length,
          }));
          return reply(200, { rooms: open });
        }
        if (data.action === 'rankings' || data.action === 'match') {
          if (!isCourse(data.course) || !isSky(data.sky) || !isDifficulty(data.difficulty)) {
            return reply(400, { error: 'Choose a route, weather and traffic level.' });
          }
          const key = [data.course,data.sky,data.difficulty].join('/');
          if (data.action === 'rankings') return reply(200, { rows: rankings.get(key), persistent: rankings.persistent });
          const match = [...rooms.values()].filter(r => available(r) && board(r) === key)
            .sort((a,b) => b.members.length - a.members.length)[0];
          data.action = match ? 'join' : 'create';
          data.code = match?.code;
          data.publicRace = true;
        }
        if (data.action === 'leave') {
          const entry = typeof data.token === 'string' ? sessions.get(data.token) : undefined;
          if (entry) leave(entry.room, entry.member);
          return reply(200, {});
        }

        if (data.action === 'create' || data.action === 'join') {
          if (!isRide(data.ride)) return reply(400, { error: 'Choose a vehicle.' });
          let room = typeof data.code === 'string' ? rooms.get(data.code.trim().toUpperCase()) : undefined;
          if (data.action === 'join' && !room) return reply(404, { error: 'Room code not found. Check the 5-character code.' });
          if (data.action === 'create' && rooms.size >= 24) return reply(409, { error: 'Too many open rooms on this server.' });
          if (data.action === 'create') {
            const perIpCap = gameOrigin ? 4 : 6;
            let ipRooms = 0;
            for (const r of rooms.values()) {
              if (r.creatorIp === ip) ipRooms++;
            }
            if (ipRooms >= perIpCap) {
              return reply(429, { error: 'Too many open rooms from your network. Try again shortly.' });
            }
          }
          const existing = data.action === 'join' ? room : undefined;
          if (data.publicRace && data.overhead !== true) return reply(400, { error: 'Use the 2.5D game for public races.' });
          if (existing) {
            if (existing.publicRace !== (data.publicRace === true)) {
              return reply(409, { error: existing.publicRace ? 'This room is public. Join it from Open rooms.' : 'Use the private room code to join.' });
            }
            if (!data.overhead && (existing.sim.course !== 'city' || existing.sim.sky !== 'clear' || existing.sim.sprint || !existing.catchUp || existing.series)) {
              return reply(409, { error: 'Open this invite in the 2.5D game for this route or weather.' });
            }
            if (existing.members.length >= ROOM_CAPACITY) return reply(409, { error: `That room is full (${ROOM_CAPACITY}/${ROOM_CAPACITY} players).` });
            if (isRacing(existing)) return reply(409, { error: 'That room is currently mid-race. Try again after the round.' });
          }
          const number = Array.from({length: ROOM_CAPACITY}, (_,i) => i+1).find(n => !existing?.members.some(player => player.number === n))!;
          const member: Member = {
            token: randomBytes(24).toString('hex'),
            ip,
            number,
            name: sanitizeName(data.name, number),
            ride: data.ride,
            ready: !existing,
            seen: now,
            status: existing && existing.round > 0 ? 'finished' : 'racing',
            knownAgents: new Set<number>(),
            sentAgents: new Map<number, SentAgent>(),
            overhead: data.overhead === true,
            signals: 0,
            contactId: 0,
            checkpoint: 0,
            hitCooldown: new Map<string, number>(),
          };
          if (!existing) {
            let code: string;
            do { code = Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); }
            while (rooms.has(code));
            const sim = new TopDownSim();
            sim.sharedHost = true;
            if (member.overhead && isCourse(data.course)) sim.course = data.course;
            if (member.overhead && isSky(data.sky)) sim.sky = data.sky;
            sim.difficulty = isDifficulty(data.difficulty) ? data.difficulty : 'moderate';
            // Public rooms race on Easy so strangers share one standard; private hosts choose.
            sim.handling = !data.publicRace && isHandling(data.handling) ? data.handling : 'easy';
            room = {
              code,
              creatorIp: ip,
              sim,
              host: member,
              members: [],
              round: 0,
              startsAt: null,
              updated: now,
              nextBroadcast: 0,
              playerContact: true,
              solidRound: false,
              publicRace: data.publicRace === true,
              nextEntrant: 1, catchUp: true,
              departedFinishers: [],
              firstFinishAt: null,
            };
            rooms.set(code, room);
          }
          member.entrant = room!.nextEntrant++;
          room!.members.push(member);
          sessions.set(member.token, { room: room!, member });
          broadcastRoom(room!, now);
          const port = new URL('http://' + req.headers.host).port;
          const urls = gameOrigin ? [] : Object.values(networkInterfaces()).flat().flatMap(address =>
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

  return install;
}

export function lanRacing(): Plugin {
  const install = raceServer();
  return { name: 'lan-racing', configureServer: install, configurePreviewServer: install };
}
