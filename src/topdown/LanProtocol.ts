import type { Course, Sky } from './Courses';
import type { Kick } from './HighwayContact';
import type { TDPlayer } from './TopDownSim';
import type { TDDifficulty, TDHandling, TDPlayerRideId, TDVehicleKind } from './TopDownTypes';

/** 'crashed': wrecked out (body 0%). 'dnf': dropped by the server (post-finish time limit or stale connection). */
export type RaceStatus = 'racing' | 'finished' | 'crashed' | 'dnf';

/** Client-reported display values only. Never used for classification. */
type DriverStats = [health: number, points: number, nearMisses: number];

export type Pose = Pick<
  TDPlayer,
  's' | 'lateral' | 'speed' | 'heading' | 'steeringAngle' | 'wheelPhase' | 'braking'
> & { lean?: number; stats?: DriverStats };

/** Compact wire pose: [s, lateral, speed, heading, steeringAngle, wheelPhase, braking(0|1), lean, stats?] */
export type PoseTuple = [number, number, number, number, number, number, 0 | 1, number, DriverStats?];

/** Beyond this horizon coasting is visual only. No damage against a stale driver. */
export const CONTACT_HORIZON_MS = 180;

/** Estimates when a timestamped message would have arrived with the least delay
 * seen so far. Late arrivals then read as older samples instead of shifting the
 * vehicle, and the two clocks never need to agree. */
export class ArrivalClock {
  private offset?: number;
  private late = 0;

  at(sent: number | undefined, now: number): number {
    if (sent === undefined || !Number.isFinite(sent)) return now;
    const seen = now - sent;
    // A reload or a clock step moves the offset for good. A stall does not.
    this.late = this.offset !== undefined && Math.abs(seen - this.offset) > 500 ? this.late + 1 : 0;
    if (this.offset === undefined || this.late > 4) {
      this.offset = seen;
      this.late = 0;
    } else if (!this.late) this.offset = Math.min(seen, this.offset + .05);
    // Bound the correction so a claimed timestamp cannot project a car far ahead.
    return Math.max(now - 120, Math.min(now, sent + this.offset));
  }
}

/** Compact peer tick: [number, s, lateral, speed, heading, steeringAngle, wheelPhase, braking(0|1), lean, vs?, vl?, poseAgeMs?, stats?] */
export type PeerTick = [number, number, number, number, number, number, number, 0 | 1, number, number?, number?, number?, DriverStats?];

/** Static traffic metadata sent once per agent per round:
 * [id, kind, color, helmetColor, jacketColor, direction, wrongSide(0|1), halfW, halfL] */
export type AgentMeta = [
  number,
  TDVehicleKind,
  string,
  string,
  string,
  1 | -1,
  0 | 1,
  number,
  number,
];

/** Dynamic traffic frame sent at up to 30Hz (delta/tiered; trailing lean/headYaw omitted when zero; vs/vl included when wrecked):
 * [id, s, lateral, speed, heading, steeringAngle, flags(braking | (blinker+1)<<1 | horn<<3 | incident<<4), lean?, headYaw?, vs?, vl?] */
export type AgentDyn = [number, number, number, number, number, number, number, number?, number?, number?, number?];

export type Racer = {
  kind?: TDVehicleKind;
  gridSlot?: number;
  entrant?: number;
  sectors?: number[];
  number: number;
  name: string;
  ride: TDPlayerRideId;
  host: boolean;
  ready: boolean;
  pose?: Pose;
  status: RaceStatus;
  place?: number;
  /** Finish time in ms since race start (server clock); only set when status is 'finished' with a place. */
  timeMs?: number;
};

export type PublicRoom = { code: string; course: Course; sky: Sky; difficulty: TDDifficulty; drivers: number };
export type RankedTime = { name: string; ride: TDPlayerRideId; timeMs: number };
export type SeriesStanding = { entrant:number; name:string; points:number; wins:number; finishes:number; time:number };
export type RaceOptions = { sprint?: boolean; catchUp?: boolean; championship?: boolean };
export type RoomView = RaceOptions & {
  series?: { heat:number; completed:boolean; standings:SeriesStanding[] };
  publicRace?: boolean;
  code: string;
  host: boolean;
  number: number;
  difficulty: TDDifficulty;
  /** Driving difficulty, set by the host and the same for every racer. */
  handling?: TDHandling;
  startsIn: number | null;
  round: number;
  racers: Racer[];
  serverContacts?: boolean;
  course?: Course;
  sky?: Sky;
  playerContact?: boolean;
  /** Results only. Departed drivers no longer occupy their lobby slots. */
  departedFinishers?: Racer[];
};

export type Session = { token: string; urls: string[]; room: RoomView };

export type LanServerMsg =
  | { t: 'pong'; id: number }
  | { t: 'room'; room: RoomView }
  | { t: 'contact'; r: number; id: number; kick: Kick; rival?: number; agent?: number }
  | { t: 'tick'; r: number; ts?: number; p: PeerTick[]; m?: AgentMeta[]; a: AgentDyn[] }
  | { t: 'err'; error: string }
  | { t: 'left'; reason?: string };

export type LanClientMsg =
  | { t: 'auth'; token: string }
  | { t: 'pose'; r: number; p: PoseTuple; st: RaceStatus; motion?: [number, number]; signals?: number; ack?: number; ct?: number }
  | RaceOptions & { t: 'cfg'; course?: Course; sky?: Sky; playerContact?: boolean; ride?: TDPlayerRideId; difficulty?: TDDifficulty; handling?: TDHandling; ready?: boolean; name?: string }
  | { t: 'start' }
  /** Spectating: centre this client's traffic window on racer number n (null = own position). */
  | { t: 'watch'; n: number | null }
  | { t: 'ping'; id?: number }
  | { t: 'leave' };
