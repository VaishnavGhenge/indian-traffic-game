export const qualityLevels = {
  low:    { dpr: 1,    shadow: 0,    detail: 78,  trees: 150, grass: 45,  cast: 0 },
  medium: { dpr: 1.25, shadow: 1024, detail: 98,  trees: 190, grass: 75,  cast: 34 },
  high:   { dpr: 1.75, shadow: 2048, detail: 130, trees: 240, grass: 110, cast: 52 },
  ultra:  { dpr: 2,    shadow: 4096, detail: 170, trees: 310, grass: 150, cast: 65 },
};
export type GraphicsQuality = keyof typeof qualityLevels;

export function setupGraphics(apply: (value: GraphicsQuality) => void) {
  const select = document.querySelector<HTMLSelectElement>('#graphics-quality')!;
  const key = 'nh48_3d_quality';
  let level: GraphicsQuality = matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
  try {
    const saved = localStorage.getItem(key);
    if (saved && Object.hasOwn(qualityLevels, saved)) level = saved as GraphicsQuality;
  } catch { /* Private browsing may disable storage. */ }
  select.value = level;
  apply(level);
  select.addEventListener('change', () => {
    apply(select.value as GraphicsQuality);
    try { localStorage.setItem(key, select.value); } catch { /* Session only. */ }
  });
}
