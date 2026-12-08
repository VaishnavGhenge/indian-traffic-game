import type { TDPlayer } from './TopDownSim';
import type { TDDifficulty, TDPlayerRideId, TDVehicleKind } from './TopDownTypes';

/** 'crashed': wrecked out (body 0%). 'dnf': dropped by the server (post-finish time limit or stale connection). */
export type RaceStatus = 'racing' | 'finished' | 'crashed' | 'dnf';

export type Pose = Pick<
  TDPlayer,
  's' | 'lateral' | 'speed' | 'heading' | 'steeringAngle' | 'wheelPhase' | 'braking'
> & { lean?: number };

/** Compact wire pose: [s, lateral, speed, heading, steeringAngle, wheelPhase, braking(0|1), lean] */
export type PoseTuple = [number, number, number, number, number, number, 0 | 1, number];

/** Compact peer tick: [number, s, lateral, speed, heading, steeringAngle, wheelPhase, braking(0|1), lean] */
export type PeerTick = [number, number, number, number, number, number, number, 0 | 1, number];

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

/** Dynamic traffic frame sent at 25Hz:
 * [id, s, lateral, speed, heading, steeringAngle, flags(braking | (blinker+1)<<1), lean, headYaw] */
export type AgentDyn = [number, number, number, number, number, number, number, number, number];

export type Racer = {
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

export type RoomView = {
  code: string;
  host: boolean;
  number: number;
  difficulty: TDDifficulty;
  startsIn: number | null;
  round: number;
  racers: Racer[];
};

export type Session = { token: string; urls: string[]; room: RoomView };

export type LanServerMsg =
  | { t: 'room'; room: RoomView }
  | { t: 'tick'; r: number; p: PeerTick[]; m?: AgentMeta[]; a: AgentDyn[] }
  | { t: 'err'; error: string }
  | { t: 'left'; reason?: string };

export type LanClientMsg =
  | { t: 'auth'; token: string }
  | { t: 'pose'; r: number; p: PoseTuple; st: RaceStatus }
  | { t: 'cfg'; ride?: TDPlayerRideId; difficulty?: TDDifficulty; ready?: boolean; name?: string }
  | { t: 'start' }
  /** Spectating: centre this client's traffic window on racer number n (null = own position). */
  | { t: 'watch'; n: number | null }
  | { t: 'leave' };
