export function canopy(variant: number) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 144;
  const ctx = tile.getContext('2d')!;
  let seed = variant * 1024 + 51;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const palette = [
    ['#1d3627', '#2b5236', '#4c753d', '#7e9b4b', '#b5bf6a'],
    ['#19332b', '#264d3b', '#416c49', '#6b8f50', '#9fb36a'],
    ['#313c27', '#546932', '#7c8840', '#a9a64d', '#d7bd69'],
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

// A repeatable 12 m strip. The renderer projects short slices onto the road
// so the aggregate, repairs and wheel wear travel at the speed of the surface.
export function roadGrain() {
  const tile = document.createElement('canvas');
  tile.width = 640;
  tile.height = 384;
  const c = tile.getContext('2d')!;
  let seed = 15481;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const data = c.createImageData(tile.width,tile.height);
  for (let i=0; i<data.data.length; i+=4) {
    const value = 128 + (rand()+rand()-1)*115;
    data.data[i]=data.data[i+1]=data.data[i+2]=value;
    data.data[i+3]=255;
  }
  c.putImageData(data,0,0);
  for(let i=0;i<440;i++) {
    c.fillStyle=i%2 ? '#0809081a' : '#fff7da14';
    c.fillRect(rand()*640,rand()*384,rand()*2+.3,rand()*40);
  }
  for(let i=0;i<5;i++) {
    let x=rand()*640, y=rand()*300;
    c.beginPath();c.moveTo(x,y);
    for(let j=0;j<16;j++) {x+=rand()*8-3;y+=rand()*5;c.lineTo(x,y);}
    c.strokeStyle='#080e1466';c.lineWidth=1.3;c.stroke();
  }
  return tile;
}
