import { TD_FORWARD_LANES } from '../topdown/TopDownTypes';

// Shared by the road renderer and wheel contact audio.
export const puddles = Array.from({length: 26}, (_, i) => ({
  s: 72 + i * 121 + (i % 4) * 7,
  lateral: TD_FORWARD_LANES[(i+1)%3] + (i%2 ? -.58 : .58),
}));
