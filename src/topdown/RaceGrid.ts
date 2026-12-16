import { TD_FORWARD_LANES } from './TopDownTypes';

// Car paints seen on the road: Nexa blue, fire red, truck orange, truck-art pink,
// auto-rickshaw green, copper, silver and pearl white. Yellow stays the local driver's.
export const DRIVER_COLORS = [
  '#3fa7e0', '#e5484d', '#f08a24', '#e05fa0', '#46b563', '#c58a4a', '#9aa3ad', '#f2efe6',
] as const;
export const ROOM_CAPACITY = DRIVER_COLORS.length;

// Driver numbers are stable across rounds. Only the server draws grid slots.
export function drawGrid(count: number, randomInt: (limit: number) => number) {
  const slots = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  return slots;
}

export function gridPosition(slot: number) {
  return { lateral: TD_FORWARD_LANES[slot % 3], s: 16 - 6 * Math.floor(slot / 3) };
}
