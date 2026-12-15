import { TD_FORWARD_LANES } from './TopDownTypes';

export const DRIVER_COLORS = [
  '#38bdf8', '#fb7185', '#ff8a4c', '#f472d0', '#a78bfa', '#34d399', '#d1ec53', '#eef2ff',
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
