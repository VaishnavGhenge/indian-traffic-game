// Prepaint small repeatable tiles once. Only their world positions change as the camera moves.
export function asphaltGrain() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 256;
  const ctx = tile.getContext('2d')!;
  const pixels = ctx.createImageData(256, 256);
  let seed = 731;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    pixels.data.fill(seed % 2 ? 255 : 0, i, i + 3);
    pixels.data[i + 3] = seed % 16;
  }
  ctx.putImageData(pixels, 0, 0);
  // Fine stone chips, feathered tar repairs and hairline cracks.
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = i % 2 ? '#ffedca19' : '#00091624';
    ctx.fillRect(random()*256, random()*256, .5 + random()*1.3, 1 + random()*2);
  }
  for (let i = 0; i < 4; i++) {
    let x = random()*256, y = random()*256;
    ctx.beginPath();
    ctx.moveTo(x,y);
    for (let j=0;j<10;j++) ctx.lineTo(x += random()*8-4, y += random()*5);
    ctx.strokeStyle = '#07111f36';
    ctx.lineWidth = .85;
    ctx.stroke();
  }
  return tile;
}

export function canopy(variant: number) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 144;
  const ctx = tile.getContext('2d')!;
  let seed = variant * 1024 + 51;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const palette = [
    ['#142f24', '#214b33', '#467337', '#82a446', '#b5c967'],
    ['#122e28', '#1d4639', '#386a4a', '#63934e', '#98b361'],
    ['#2e3825', '#4f662d', '#78863b', '#a2a845', '#dfbf60'],
  ][variant];
  // Layer small leaf clusters on top of a shaded crown.
  ctx.fillStyle = palette[0];
  ctx.beginPath();
  ctx.arc(72, 72, 49, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 230; i++) {
    const angle = i * 2.4;
    const r = Math.sqrt(random()) * 54;
    const x = 72 + Math.cos(angle) * r,
      y = 72 + Math.sin(angle) * r;
    const shade = Math.floor((144 - x - y) / 48 + random() * 1.6 + 1);
    for (let j = 0; j < 32; j++) {
      const dx = random() * 20 - 10,
        dy = random() * 20 - 10;
      const light = shade + Math.floor(random() * 1.8 - (dx + dy) * 0.095);
      ctx.fillStyle = palette[Math.max(0, Math.min(4, light))];
      ctx.beginPath();
      ctx.ellipse(x + dx, y + dy, 2 + random() * 3, 1 + random() * 1.8, random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return tile;
}
