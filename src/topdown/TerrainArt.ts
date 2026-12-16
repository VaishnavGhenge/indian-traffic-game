import type { Course } from './Courses';

type Ctx = CanvasRenderingContext2D;
type Point = [number, number];

function texture(name: string) {
  const image = new Image();
  image.decoding = 'async';
  image.src = '/terrain/' + name + '.webp';
  return image;
}

const images: Partial<Record<string, HTMLImageElement>> = {};
function load(name: string) {
  return (images[name] ??= texture(name));
}

export function prepareTerrain(course: Course) {
  if (course === 'hills') {
    load('basalt');
    load('sahyadri');
  } else if (course === 'coast') {
    load('sandstone');
    load('coast-vista');
  } else {
    load('city-skyline');
  }
  // Eagerly warm the other compact terrain assets (~350 KB total) so switching courses has zero pop-in.
  for (const name of ['basalt', 'sahyadri', 'sandstone', 'coast-vista', 'city-skyline']) load(name);
}

export function terrainReady(course: Course) {
  if (course === 'hills') return !!images.sahyadri?.naturalWidth && !!images.basalt?.naturalWidth;
  if (course === 'coast') return !!images['coast-vista']?.naturalWidth && !!images.sandstone?.naturalWidth;
  return !!images['city-skyline']?.naturalWidth;
}

// Draw a wide panoramic vista with seamless mirrored horizontal wrapping so
// panning through 162° hairpins never hits an edge or stretches the image.
export function drawPanorama(
  ctx: Ctx,
  course: Course,
  w: number,
  h: number,
  panOffset: number,
  horizonY: number,
  scaleH: number,
  night: boolean,
  rainy: boolean,
) {
  const name = course === 'hills' ? 'sahyadri' : course === 'coast' ? 'coast-vista' : 'city-skyline';
  const img = load(name);
  // Fractional Y inside each painting where the natural horizon / ridge base sits.
  const imgHorizon = course === 'hills' ? 0.49 : course === 'coast' ? 0.55 : 0.78;
  const minCoverH = (h - horizonY + 16) / Math.max(0.2, 1 - imgHorizon);
  const drawH = Math.max(h * 0.44, scaleH, course === 'hills' ? minCoverH : 0);
  const topY = horizonY - drawH * imgHorizon;

  if (img.naturalWidth > 0) {
    const aspect = img.naturalWidth / img.naturalHeight;
    const tileW = Math.max(w * 1.85, drawH * aspect);
    const period = tileW * 2;
    let shift = ((panOffset % period) + period) % period;
    // Start far enough left to cover the viewport with alternating normal / mirrored tiles.
    let startX = -shift;
    let index = 0;
    while (startX > 0) {
      startX -= tileW;
      index++;
    }
    for (let x = startX; x < w + tileW; x += tileW, index++) {
      ctx.save();
      if (index % 2 === 1) {
        ctx.translate(x + tileW + 1, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, topY, tileW + 2, drawH);
      } else {
        ctx.drawImage(img, x - 1, topY, tileW + 2, drawH);
      }
      ctx.restore();
    }
    // Fill above topY cleanly with the top-most sky strip if horizon sits low.
    if (topY > 0) {
      ctx.fillStyle = course === 'hills' ? '#95b7cd' : course === 'coast' ? '#8eb4cc' : '#85a6c1';
      ctx.fillRect(0, 0, w, topY + 2);
    }
  } else {
    const fallback = ctx.createLinearGradient(0, 0, 0, Math.max(1, horizonY * 2));
    fallback.addColorStop(0, '#72a7c8');
    fallback.addColorStop(0.65, '#f2cca0');
    fallback.addColorStop(1, course === 'coast' ? '#3a9ea0' : course === 'hills' ? '#4f6d52' : '#9c8670');
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, w, h);
  }

  // Cohesive golden-hour / monsoon / night atmospheric grading.
  if (night) {
    const nightGrad = ctx.createLinearGradient(0, 0, 0, h);
    nightGrad.addColorStop(0, 'rgba(6, 13, 34, 0.84)');
    nightGrad.addColorStop(0.5, 'rgba(11, 22, 48, 0.78)');
    nightGrad.addColorStop(1, 'rgba(6, 14, 30, 0.86)');
    ctx.fillStyle = nightGrad;
    ctx.fillRect(0, 0, w, h);
  } else if (rainy) {
    const rainGrad = ctx.createLinearGradient(0, 0, 0, h);
    rainGrad.addColorStop(0, 'rgba(72, 88, 102, 0.52)');
    rainGrad.addColorStop(0.5, 'rgba(98, 114, 124, 0.48)');
    rainGrad.addColorStop(1, 'rgba(58, 74, 84, 0.42)');
    ctx.fillStyle = rainGrad;
    ctx.fillRect(0, 0, w, h);
  } else if (course === 'hills') {
    const mist = ctx.createLinearGradient(0, Math.max(0, horizonY - 40), 0, h);
    mist.addColorStop(0, 'rgba(246, 224, 192, 0.10)');
    mist.addColorStop(0.45, 'rgba(194, 214, 212, 0.14)');
    mist.addColorStop(1, 'rgba(46, 66, 56, 0.14)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, Math.max(0, horizonY - 40), w, h);
  }
}

export function drawValley(
  ctx: Ctx,
  w: number,
  h: number,
  heading: number,
  horizon: number,
  night = false,
  rainy = false,
) {
  const pan = heading * w * 0.72;
  drawPanorama(ctx, 'hills', w, h, pan, horizon, Math.max(h * 1.15, w * 0.56), night, rainy);
}

// Map each half of a road-space quad to a triangle in the stylized rock texture.
// The image coordinates stay attached to the same metres of cliff as the car moves.
export function rockFace(
  ctx: Ctx,
  topA: Point,
  topB: Point,
  baseA: Point,
  baseB: Point,
  start: number,
  end: number,
  shade: number,
  course: Course = 'hills',
) {
  const image = load(course === 'coast' ? 'sandstone' : 'basalt');
  const triangle = (o: Point, u: Point, v: Point, reverse: boolean) => {
    const dx = u[0] - o[0], dy = u[1] - o[1], ex = v[0] - o[0], ey = v[1] - o[1];
    if (Math.abs(dx * ey - dy * ex) < 0.05) return;
    ctx.save();
    ctx.transform(dx, dy, ex, ey, ...o);
    ctx.beginPath();
    ctx.moveTo(-0.015, -0.008);
    ctx.lineTo(1.02, -0.008);
    ctx.lineTo(-0.015, 1.02);
    ctx.closePath();
    ctx.clip();
    if (reverse) {
      ctx.translate(1, 1);
      ctx.scale(-1, -1);
    }
    if (image.naturalWidth > 0) {
      ctx.drawImage(
        image,
        start * image.naturalWidth,
        0,
        (end - start) * image.naturalWidth,
        image.naturalHeight,
        -0.015,
        -0.008,
        1.03,
        1.02,
      );
    } else {
      ctx.fillStyle = course === 'coast' ? '#a66844' : '#574a3e';
      ctx.fillRect(-0.02, -0.02, 1.04, 1.04);
    }
    // Subtle warm-dark ambient occlusion near the road base so rock seats naturally on asphalt.
    const ao = ctx.createLinearGradient(0, 0, 0, 1);
    ao.addColorStop(0, 'rgba(255, 224, 174, 0.06)');
    ao.addColorStop(0.68, 'rgba(18, 22, 26, 0.02)');
    ao.addColorStop(1, 'rgba(14, 18, 22, 0.36)');
    ctx.fillStyle = ao;
    ctx.fillRect(-0.02, -0.02, 1.04, 1.04);
    if (shade > 0.01) {
      ctx.fillStyle = `rgba(10, 18, 30, ${shade.toFixed(3)})`;
      ctx.fillRect(-0.02, -0.02, 1.04, 1.04);
    }
    ctx.restore();
  };
  triangle(topA, topB, baseA, false);
  triangle(baseB, baseA, topB, true);
}

export function drawRock(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  coast = false,
  night = false,
  rainy = false,
) {
  const image = load(coast ? 'sandstone' : 'basalt');
  if (image.naturalWidth > 0) {
    // Repeat horizontally if wide so rock strata never stretch excessively.
    const tileW = Math.max(h * 1.78, 120);
    for (let tx = x; tx < x + w; tx += tileW) {
      const drawW = Math.min(tileW + 1, x + w - tx);
      const srcW = (drawW / tileW) * image.naturalWidth;
      ctx.drawImage(image, 0, 0, srcW, image.naturalHeight, tx, y, drawW, h);
    }
  } else {
    ctx.fillStyle = coast ? '#a66844' : '#574b3c';
    ctx.fillRect(x, y, w, h);
  }
  if (night) {
    ctx.fillStyle = 'rgba(7, 16, 36, 0.72)';
    ctx.fillRect(x, y, w, h);
  } else if (rainy) {
    ctx.fillStyle = 'rgba(56, 74, 88, 0.34)';
    ctx.fillRect(x, y, w, h);
  }
}

// Helper to draw a realistic tunnel mouth opening with deep perspective recess and chamfered concrete haunches.
function drawBoreRecess(ctx: Ctx, left: number, width: number, roof: number, night: boolean) {
  const ch = Math.min(width * 0.12, roof * 0.2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, -roof, width, roof + 0.3);
  ctx.clip();

  const interior = ctx.createLinearGradient(0, -roof, 0, 0.2);
  interior.addColorStop(0, '#070e16');
  interior.addColorStop(0.55, '#101a24');
  interior.addColorStop(0.88, '#1b2630');
  interior.addColorStop(1, '#263038');
  ctx.fillStyle = interior;
  ctx.fillRect(left, -roof, width, roof + 0.3);

  // Subtle receding tunnel ceiling sodium lights + soft floor reflection.
  for (let j = 0; j < 5; j++) {
    const r = 1 / (1 + j * 0.75);
    const lx = left + width * 0.5 - width * r * 0.18;
    const ly = -roof * (0.44 + r * 0.44);
    const lw = Math.max(0.18, r * 0.72);
    ctx.fillStyle = 'rgba(255, 224, 150, 0.18)';
    ctx.fillRect(lx - lw * 0.35, ly - 0.12, lw * 1.7, 0.34);
    ctx.fillStyle = '#fff0b8';
    ctx.fillRect(lx, ly, lw, 0.1);
  }

  // Soft interior side-wall depth stripes.
  ctx.fillStyle = 'rgba(255, 208, 120, 0.08)';
  ctx.fillRect(left, -roof * 0.32, width * 0.08, roof * 0.32);
  ctx.fillRect(left + width * 0.92, -roof * 0.32, width * 0.08, roof * 0.32);

  // Dark concrete upper-corner haunches inside the rectangular frame (no rock bleeding through corners).
  ctx.fillStyle = night ? '#15202c' : '#2a343e';
  ctx.beginPath();
  ctx.moveTo(left, -roof);
  ctx.lineTo(left + ch, -roof);
  ctx.lineTo(left, -roof + ch);
  ctx.closePath();
  ctx.moveTo(left + width, -roof);
  ctx.lineTo(left + width - ch, -roof);
  ctx.lineTo(left + width, -roof + ch);
  ctx.closePath();
  ctx.fill();

  if (night) {
    ctx.fillStyle = 'rgba(4, 10, 22, 0.35)';
    ctx.fillRect(left, -roof, width, roof);
  }
  ctx.restore();
}

// Architectural bevel frame around neighboring tunnel bores.
function drawBoreFrame(ctx: Ctx, left: number, width: number, roof: number, night: boolean, rainy: boolean) {
  const t = (day: string, dark: string) => (night ? dark : day);
  const thick = 0.72;
  const side = 0.55;
  ctx.fillStyle = t(rainy ? '#47515a' : '#585c5e', '#202a36');
  ctx.fillRect(left - side, -roof - thick, width + side * 2, thick);
  ctx.fillRect(left - side, -roof, side, roof + 0.15);
  ctx.fillRect(left + width, -roof, side, roof + 0.15);
  // Warm sunlit top concrete lip.
  ctx.fillStyle = t(rainy ? '#707b82' : '#96938a', '#354354');
  ctx.fillRect(left - side, -roof - thick, width + side * 2, 0.16);
  // Recessed dark lintel & subtle golden hazard clearance stripe.
  ctx.fillStyle = t('#232d36', '#101822');
  ctx.fillRect(left, -roof - 0.24, width, 0.24);
  ctx.fillStyle = night ? '#d9aa38' : '#e6b843';
  ctx.fillRect(left, -roof - 0.12, width, 0.11);
}

// The tunnel mouth cuts naturally into a rocky ridge (hills), coastal headland (coast),
// or passes beneath a modern Indian urban flyover / Pune Metro viaduct (city).
// Local units are metres, with the origin at the centre of the main bore base.
export function portalTerrain(
  ctx: Ctx,
  course: Course,
  x: number,
  y: number,
  z: number,
  half: number,
  roof: number,
  trees: HTMLCanvasElement[],
  night: boolean,
  rainy = false,
  fp = false,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(z, z);

  const oncomingLeft = half + 3.2;
  const oncomingW = 13.2;
  const serviceLeft = -half - 9.8;
  const serviceW = 7.6;

  // 1. Recess neighbouring bores so distant terrain never bleeds through them.
  drawBoreRecess(ctx, oncomingLeft, oncomingW, roof, night);
  drawBoreRecess(ctx, serviceLeft, serviceW, roof, night);

  // 2. Clip out all three tunnel openings cleanly.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-78, -42, 156, 48);
  ctx.rect(-half, -roof, half * 2, roof + 0.4);
  ctx.rect(oncomingLeft, -roof, oncomingW, roof + 0.4);
  ctx.rect(serviceLeft, -roof, serviceW, roof + 0.4);
  ctx.clip('evenodd');

  if (course === 'city') {
    // Modern West Pune concrete box-girder overpass + Metro viaduct crossing.
    // Replaces crude flat overpass boxes with architectural piers, shadowed deck,
    // solid NJ concrete crash parapet, curved streetlamps, and sleek distant metro coach.
    const deckTop = -roof - 1.75;
    const parapetTop = deckTop - 1.25;

    // Abutment wing walls flanking the outer road edges so the overpass rests solidly on the ground.
    const baseDrop = fp ? 0.08 : 1.2;
    const abutmentGrad = ctx.createLinearGradient(0, -roof, 0, baseDrop + 0.4);
    abutmentGrad.addColorStop(0, night ? '#1b2430' : '#4a5259');
    abutmentGrad.addColorStop(1, night ? '#131b24' : '#3a4147');
    ctx.fillStyle = abutmentGrad;
    ctx.fillRect(-78, -roof, 78 + serviceLeft - 0.5, roof + baseDrop);
    ctx.fillRect(oncomingLeft + oncomingW + 0.5, -roof, 78 - (oncomingLeft + oncomingW), roof + baseDrop);

    // Concrete support piers between carriageways & flanking shoulders.
    const pierDrop = fp ? 0.08 : 0.6;
    const pierColor = night ? '#24303e' : rainy ? '#5a636b' : '#737677';
    const pierShade = night ? '#16202b' : rainy ? '#404951' : '#52575b';
    for (const [px, pw] of [
      [-half - 2.2, 2.2],
      [half, 3.2],
      [serviceLeft - 2.6, 2.6],
      [oncomingLeft + oncomingW, 2.8],
    ]) {
      ctx.fillStyle = pierColor;
      ctx.fillRect(px, -roof, pw, roof + pierDrop);
      ctx.fillStyle = pierShade;
      ctx.fillRect(px + pw * 0.68, -roof, pw * 0.32, roof + pierDrop);
    }

    // Subtle sunlit top-right highlight on bridge abutment walls + horizontal concrete joints.
    ctx.fillStyle = night ? 'rgba(255,255,255,0.04)' : 'rgba(255,244,218,0.12)';
    for (let i = -66; i <= 66; i += 6) {
      if (i > serviceLeft - 2 && i < oncomingLeft + oncomingW + 2) continue;
      ctx.fillRect(i, -roof + 0.3, 0.14, roof - 0.3);
    }

    // Sleek elevated Pune Metro train glimpsed ABOVE the solid concrete parapet (no bare wheels!).
    const metroBottom = parapetTop + 0.35;
    const metroH = 2.55;
    for (const carX of [-24, -10.4, 3.2]) {
      const carW = 13.0;
      const bodyGrad = ctx.createLinearGradient(0, metroBottom - metroH, 0, metroBottom);
      bodyGrad.addColorStop(0, night ? '#3c4d63' : rainy ? '#b5bec4' : '#edeae2');
      bodyGrad.addColorStop(0.55, night ? '#273548' : rainy ? '#909aa2' : '#c9c8c4');
      bodyGrad.addColorStop(1, night ? '#1b2636' : '#7a838a');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(carX + 0.45, metroBottom - metroH);
      ctx.lineTo(carX + carW - 0.45, metroBottom - metroH);
      ctx.quadraticCurveTo(carX + carW, metroBottom - metroH, carX + carW, metroBottom - metroH + 0.55);
      ctx.lineTo(carX + carW, metroBottom);
      ctx.lineTo(carX, metroBottom);
      ctx.lineTo(carX, metroBottom - metroH + 0.55);
      ctx.quadraticCurveTo(carX, metroBottom - metroH, carX + 0.45, metroBottom - metroH);
      ctx.closePath();
      ctx.fill();

      // Continuous dark tinted panoramic glass band with subtle sky/warm interior reflections.
      ctx.fillStyle = night ? '#233246' : '#26394a';
      ctx.fillRect(carX + 0.55, metroBottom - metroH + 0.55, carW - 1.1, 1.02);
      for (let wIdx = 0; wIdx < 5; wIdx++) {
        const wx = carX + 0.85 + wIdx * 2.32;
        ctx.fillStyle = night ? 'rgba(255, 224, 152, 0.72)' : 'rgba(222, 236, 245, 0.24)';
        ctx.fillRect(wx, metroBottom - metroH + 0.65, 1.72, 0.82);
        // Glass glint diagonal
        if (!night) {
          ctx.fillStyle = 'rgba(255, 245, 222, 0.22)';
          ctx.fillRect(wx + 0.15, metroBottom - metroH + 0.68, 0.35, 0.76);
        }
      }
      // Signature Pune Metro Line 3 magenta/pink livery stripe along lower waist.
      ctx.fillStyle = night ? '#9e3264' : '#d94884';
      ctx.fillRect(carX + 0.15, metroBottom - 0.72, carW - 0.3, 0.24);
      // Roof HVAC pods.
      ctx.fillStyle = night ? '#243140' : '#99a0a4';
      ctx.fillRect(carX + 2.4, metroBottom - metroH - 0.28, 3.1, 0.28);
      ctx.fillRect(carX + 7.6, metroBottom - metroH - 0.28, 3.1, 0.28);
    }

    // Main structural box-girder overpass beam spanning cleanly across all bores.
    const deckGrad = ctx.createLinearGradient(0, deckTop, 0, -roof + 0.2);
    deckGrad.addColorStop(0, night ? '#364354' : rainy ? '#7e878e' : '#a9a499');
    deckGrad.addColorStop(0.24, night ? '#2a3645' : rainy ? '#6a747c' : '#8d8b84');
    deckGrad.addColorStop(1, night ? '#1b2430' : rainy ? '#4c565e' : '#65696c');
    ctx.fillStyle = deckGrad;
    ctx.fillRect(-78, deckTop, 156, 1.9);

    // Solid concrete crash parapet wall above deck (hides wheels/axles naturally).
    const paraGrad = ctx.createLinearGradient(0, parapetTop, 0, deckTop);
    paraGrad.addColorStop(0, night ? '#48576a' : rainy ? '#98a1a8' : '#ccc6b9');
    paraGrad.addColorStop(0.2, night ? '#394657' : rainy ? '#838c94' : '#b2ada1');
    paraGrad.addColorStop(1, night ? '#263240' : rainy ? '#616a72' : '#85847e');
    ctx.fillStyle = paraGrad;
    ctx.fillRect(-78, parapetTop, 156, 1.3);

    // Subtle expansion joints & recessed architectural panel grooves along fascia.
    ctx.fillStyle = night ? 'rgba(10, 16, 26, 0.45)' : 'rgba(34, 42, 48, 0.22)';
    for (let i = -72; i <= 72; i += 4.5) {
      ctx.fillRect(i, parapetTop + 0.15, 0.09, 2.9);
    }
    // Thin safety handrail perched neatly on top of the solid concrete parapet.
    ctx.fillStyle = night ? '#526275' : '#cfd5d4';
    ctx.fillRect(-78, parapetTop - 0.55, 156, 0.09);
    for (let i = -72; i <= 72; i += 3) {
      ctx.fillStyle = night ? '#384656' : '#737d84';
      ctx.fillRect(i, parapetTop - 0.55, 0.09, 0.58);
    }

    // Modern twin-arm urban streetlamps rising along the overpass deck.
    for (let lx = -48; lx <= 48; lx += 16) {
      ctx.fillStyle = night ? '#3c4a5a' : '#6b757e';
      ctx.fillRect(lx - 0.12, parapetTop - 4.4, 0.24, 4.45);
      ctx.fillRect(lx - 1.3, parapetTop - 4.45, 2.6, 0.16);
      ctx.fillStyle = night ? '#ffdf93' : '#e6ecef';
      ctx.fillRect(lx - 1.4, parapetTop - 4.35, 0.65, 0.14);
      ctx.fillRect(lx + 0.75, parapetTop - 4.35, 0.65, 0.14);
      if (night) {
        const glow = ctx.createRadialGradient(lx, parapetTop - 4.1, 0.1, lx, parapetTop - 4.1, 3.8);
        glow.addColorStop(0, 'rgba(255, 220, 138, 0.45)');
        glow.addColorStop(1, 'rgba(255, 220, 138, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(lx - 3.8, parapetTop - 7.9, 7.6, 7.6);
      }
    }

    // Grounded roadside trees softening the outer edges of the city underpass embankment.
    for (const [tx, ty, sz] of [
      [-half - 13.5, 0.6, 5.4],
      [-half - 18.2, 1.0, 6.2],
      [oncomingLeft + oncomingW + 4.5, 0.5, 5.6],
      [oncomingLeft + oncomingW + 9.8, 1.1, 6.4],
    ]) {
      const yBase = fp ? 0 : ty;
      ctx.drawImage(trees[Math.abs(Math.round(tx)) % 3], tx - sz * 0.5, yBase - sz * 0.94, sz, sz);
    }
  } else {
    // Organic mountain ridge (hills) or Konkan sandstone headland (coast) that
    // slopes naturally into the surrounding terrain instead of cutting a sharp horizontal line.
    const isCoast = course === 'coast';
    const crest = (i: number) => {
      if (isCoast) {
        // Slopes down toward the Arabian Sea on the left, rises into a coastal hill on the right.
        const seaTaper = i < -half - 10 ? Math.max(0, 1 - ((-half - 10 - i) / 34) ** 1.35) : 1;
        const hillHeight = (roof + 3.6 + 6.8 * Math.exp(-((i - 6) * (i - 6)) / 980) + 1.1 * Math.sin(i * 0.34)) * seaTaper;
        return -Math.max(0.2, hillHeight);
      }
      return -(
        roof +
        5.5 +
        10.5 * Math.exp(-(i * i) / 920) +
        2.1 * Math.sin(i * 0.31) +
        1.1 * Math.cos(i * 0.74)
      );
    };
    // Lower skirt curves gently downward on the outer flanks in chase view,
    // while staying strictly at ground level (y = 0) in first-person pinhole projection
    // so portal rock and foliage never droop onto the foreground highway surface.
    const footY = (i: number) => {
      if (fp) return 0.08;
      if (i > serviceLeft - 1.5 && i < oncomingLeft + oncomingW + 1.5) return 0.15;
      const dist = i < serviceLeft ? serviceLeft - 1.5 - i : i - (oncomingLeft + oncomingW + 1.5);
      return Math.min(2.0, dist * 0.08 + 0.35 * Math.sin(i * 0.42) + 0.3);
    };

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-76, footY(-76));
    for (let i = -76; i <= 76; i += 2) ctx.lineTo(i, crest(i));
    for (let i = 76; i >= -76; i -= 2) ctx.lineTo(i, footY(i));
    ctx.closePath();
    ctx.clip();

    drawRock(ctx, -78, -roof - 22, 156, roof + 26, isCoast, night, rainy);

    // Subtle sunlit upper ridge glow + grounded base ambient occlusion.
    const shade = ctx.createLinearGradient(0, -roof - 16, 0, 3);
    shade.addColorStop(0, night ? 'rgba(20, 34, 58, 0.15)' : 'rgba(255, 224, 174, 0.12)');
    shade.addColorStop(0.65, 'rgba(18, 26, 28, 0.04)');
    shade.addColorStop(1, 'rgba(14, 22, 22, 0.48)');
    ctx.fillStyle = shade;
    ctx.fillRect(-78, -roof - 22, 156, roof + 26);
    ctx.restore();

    // On coast, add irregular weathered laterite boulders & wispy surf foam along the shoreline.
    if (isCoast) {
      for (let i = -64; i <= serviceLeft - 4; i += 6.5) {
        const fy = footY(i);
        const bw = 2.8 + Math.sin(i * 1.7) * 0.8;
        const bh = 1.1 + Math.cos(i * 2.1) * 0.35;
        ctx.fillStyle = night ? 'rgba(120, 160, 178, 0.22)' : 'rgba(246, 244, 232, 0.42)';
        ctx.beginPath();
        ctx.ellipse(i - 0.3, fy + 0.42, bw * 1.1, bh * 0.24, -0.06, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = night ? '#2c2528' : '#7f5037';
        ctx.beginPath();
        ctx.moveTo(i - bw * 0.65, fy + 0.15);
        ctx.lineTo(i - bw * 0.35, fy - bh * 0.55);
        ctx.lineTo(i + bw * 0.2, fy - bh * 0.62);
        ctx.lineTo(i + bw * 0.65, fy - bh * 0.12);
        ctx.lineTo(i + bw * 0.52, fy + 0.22);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = night ? '#3c3438' : '#b87a51';
        ctx.beginPath();
        ctx.moveTo(i - bw * 0.35, fy - bh * 0.55);
        ctx.lineTo(i + bw * 0.2, fy - bh * 0.62);
        ctx.lineTo(i + bw * 0.38, fy - bh * 0.25);
        ctx.lineTo(i - bw * 0.22, fy - bh * 0.22);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Lush layered foliage crowning the ridge crest.
    const leftTreeMin = isCoast ? serviceLeft - 14 : -68;
    for (let i = leftTreeMin; i <= 68; i += 2.6) {
      const cy = crest(i);
      if (cy > -2.2) continue;
      const size = (isCoast ? 3.5 : 4.6) + 1.6 * Math.cos(i * 4.3);
      ctx.drawImage(trees[Math.abs(Math.round(i)) % 3], i - size * 0.5, cy - size * 0.62, size, size);
    }

    // Grounded hillside scrub/trees hugging the outer base flanks (seated strictly above footY).
    for (let i = -54; i <= 58; i += 4.2) {
      if (i > serviceLeft - 2.6 && i < oncomingLeft + oncomingW + 2.6) continue;
      if (isCoast && i < serviceLeft - 10) continue; // keep sea open on far left of coast
      const fy = footY(i);
      const size = 4.2 + 1.4 * Math.sin(i * 3.1);
      ctx.drawImage(trees[Math.abs(Math.round(i + 2)) % 3], i - size * 0.5, fy - size * 0.94, size, size);
    }
  }

  ctx.restore();

  // 3. Architectural concrete portal frames around the neighboring bores.
  drawBoreFrame(ctx, oncomingLeft, oncomingW, roof, night, rainy);
  drawBoreFrame(ctx, serviceLeft, serviceW, roof, night, rainy);

  ctx.restore();
}
