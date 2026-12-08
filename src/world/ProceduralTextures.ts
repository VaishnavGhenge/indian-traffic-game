import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/**
 * Iconic Indian highway black-and-white painted concrete median kerb texture
 */
export function createIndianKerbTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 128);
  ctx.fillStyle = '#e5e2d9';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#1f2022';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle roadside dust & grime along bottom
  const grime = ctx.createLinearGradient(0, 128, 0, 48);
  grime.addColorStop(0, 'rgba(120, 96, 70, 0.55)');
  grime.addColorStop(1, 'rgba(120, 96, 70, 0)');
  ctx.fillStyle = grime;
  ctx.fillRect(0, 0, 512, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Crisp NHAI Green Overhead Highway Gantry Sign
 */
export function createGantrySignTexture(
  routeCode: string,
  line1: string,
  line2: string,
  accent?: string
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(1024, 320);

  // NHAI Expressway Deep Green
  ctx.fillStyle = '#0b663a';
  ctx.fillRect(0, 0, 1024, 320);

  // Crisp white border
  ctx.strokeStyle = '#f3f6f4';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 292);

  // Route shield badge on left
  ctx.fillStyle = '#facc15';
  ctx.fillRect(42, 42, 165, 92);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 5;
  ctx.strokeRect(42, 42, 165, 92);
  ctx.fillStyle = '#111827';
  ctx.font = '800 46px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(routeCode, 124, 90);

  // Main highway destinations
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = '700 54px "Noto Sans Devanagari", sans-serif';
  ctx.fillText(line1, 240, 104, 745);

  ctx.fillStyle = '#d7f5e4';
  ctx.font = '700 40px Inter, sans-serif';
  ctx.fillText(line2, 240, 186, 745);

  if (accent) {
    ctx.fillStyle = '#fde047';
    ctx.font = '800 32px Inter, sans-serif';
    ctx.fillText(accent, 240, 256, 605);
  }

  // Downward lane arrows on right
  ctx.fillStyle = '#ffffff';
  for (const ax of [880, 945]) {
    ctx.fillRect(ax - 5, 222, 10, 34);
    ctx.beginPath();
    ctx.moveTo(ax - 18, 250);
    ctx.lineTo(ax + 18, 250);
    ctx.lineTo(ax, 276);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Iconic Indian Highway Truck Rear Board ("HORN OK PLEASE" + folk colors + reflective tape)
 */
export function createIndianTruckRearTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);

  // Rich saffron/marigold base
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, 0, 512, 512);

  // Decorative dark-red & teal frame
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 22;
  ctx.strokeRect(18, 18, 476, 476);
  ctx.strokeStyle = '#0f766e';
  ctx.lineWidth = 8;
  ctx.strokeRect(36, 36, 440, 440);

  // Top banner: ALL INDIA PERMIT
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(52, 52, 408, 62);
  ctx.fillStyle = '#fde047';
  ctx.font = '800 30px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ALL INDIA PERMIT', 256, 84);

  // Center iconic "HORN OK PLEASE"
  ctx.fillStyle = '#fffbeb';
  ctx.font = '900 44px Inter, sans-serif';
  ctx.fillText('HORN', 135, 195);
  ctx.fillText('PLEASE', 372, 195);

  ctx.fillStyle = '#15803d';
  ctx.beginPath();
  ctx.arc(256, 195, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px Inter, sans-serif';
  ctx.fillText('OK', 256, 198);

  // Decorative folk lotus/stripes
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(60, 278, 392, 16);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(60, 300, 392, 10);

  // Yellow commercial Indian license plate
  ctx.fillStyle = '#facc15';
  ctx.fillRect(150, 336, 212, 56);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 4;
  ctx.strokeRect(150, 336, 212, 56);
  ctx.fillStyle = '#111827';
  ctx.font = '800 28px JetBrains Mono, monospace';
  ctx.fillText('RJ 14 GA 8842', 256, 366);

  // Red-white diagonal reflective safety tape at bottom
  for (let x = 36; x < 476; x += 40) {
    ctx.fillStyle = (x / 40) % 2 === 0 ? '#ef4444' : '#f8fafc';
    ctx.fillRect(x, 424, 40, 34);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Indian Dhaba roadside signboard
 */
export function createDhabaSignTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 192);
  ctx.fillStyle = '#9a3412';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 172);

  ctx.fillStyle = '#fef08a';
  ctx.font = '700 50px "Noto Sans Devanagari", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('पुणे फूड कोर्ट', 256, 74);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px Inter, sans-serif';
  ctx.fillText('BALEWADI PHATA  •  MISAL  •  CHAI', 256, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Radha Chowk · Baner NH-48 Interchange overhead portal banner
 */
export function createTollBannerTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(1024, 192);
  ctx.fillStyle = '#0b663a';
  ctx.fillRect(0, 0, 1024, 192);

  // Crisp NHAI white border & yellow top accent
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 1024, 14);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 20, 1004, 162);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 50px "Noto Sans Devanagari", sans-serif';
  ctx.fillText('राधा चौक  •  बाणेर', 512, 78);
  ctx.fillStyle = '#fef08a';
  ctx.font = '800 30px Inter, sans-serif';
  ctx.fillText('RADHA CHOWK   |   BANER / BALEWADI HIGH ST ↙   |   KATRAJ ↑', 512, 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMaharashtraPlateTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);
  ctx.fillStyle = '#f1f0e7';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#33373a';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 240);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#14538d';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('IND', 43, 137);
  ctx.fillStyle = '#131619';
  ctx.font = 'bold 69px monospace';
  ctx.fillText('MH 14 AB 0048', 278, 134, 411);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  return texture;
}

/**
 * Indian IRC yellow-and-black curve chevron board (>>>)
 */
export function createChevronSignTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#18181b';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 240);

  // Bold black chevron pointing right
  ctx.fillStyle = '#18181b';
  ctx.beginPath();
  ctx.moveTo(64, 34);
  ctx.lineTo(132, 34);
  ctx.lineTo(206, 128);
  ctx.lineTo(132, 222);
  ctx.lineTo(64, 222);
  ctx.lineTo(138, 128);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Authentic Indian NHAI roadside circular/rectangular signs (Speed Limit 100, Curve Ahead, Lane Discipline)
 */
export function createRoadsideSignTexture(kind: 'speed100' | 'curve' | 'no_parking'): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 320);
  ctx.fillStyle = '#f3f4f6';
  ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 308);

  if (kind === 'speed100') {
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(128, 124, 82, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 72px Inter, sans-serif';
    ctx.fillText('100', 128, 128);

    ctx.fillStyle = '#111827';
    ctx.font = '800 28px Inter, sans-serif';
    ctx.fillText('SPEED LIMIT', 128, 252);
    ctx.font = '700 22px Inter, sans-serif';
    ctx.fillStyle = '#4b5563';
    ctx.fillText('KM / HR', 128, 286);
  } else if (kind === 'curve') {
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(128, 30);
    ctx.lineTo(222, 204);
    ctx.lineTo(34, 204);
    ctx.closePath();
    ctx.stroke();

    // S-curve icon inside triangle
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(116, 184);
    ctx.bezierCurveTo(116, 148, 148, 146, 144, 114);
    ctx.lineTo(132, 92);
    ctx.stroke();

    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 26px Inter, sans-serif';
    ctx.fillText('CURVE AHEAD', 128, 252);
    ctx.font = '700 21px Inter, sans-serif';
    ctx.fillStyle = '#b91c1c';
    ctx.fillText('DRIVE SLOW', 128, 286);
  } else {
    ctx.fillStyle = '#0b663a';
    ctx.fillRect(14, 14, 228, 292);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 24, 208, 272);
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 32px Inter, sans-serif';
    ctx.fillText('NH-48', 128, 76);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px Inter, sans-serif';
    ctx.fillText('NO STOPPING', 128, 152);
    ctx.fillText('ON HIGHWAY', 128, 192);
    ctx.fillStyle = '#bbf7d0';
    ctx.font = '700 22px Inter, sans-serif';
    ctx.fillText('HELPLINE 1033', 128, 256);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Subtle translucent tire-worn wheel tracks across 3 lanes so asphalt has depth & speed cues
 */
export function createTireTrackOverlayTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);
  ctx.clearRect(0, 0, 512, 256);

  // 3 lanes across carriageway width
  const laneCenters = [0.22, 0.50, 0.78];
  for (const lc of laneCenters) {
    for (const wheelOff of [-0.055, 0.055]) {
      const cx = (lc + wheelOff) * 512;
      const g = ctx.createLinearGradient(cx - 22, 0, cx + 22, 0);
      g.addColorStop(0, 'rgba(12, 12, 14, 0)');
      g.addColorStop(0.5, 'rgba(12, 12, 14, 0.24)');
      g.addColorStop(1, 'rgba(12, 12, 14, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 22, 0, 44, 256);
    }
  }

  // Subtle dusty shoulder edges
  const leftEdge = ctx.createLinearGradient(0, 0, 68, 0);
  leftEdge.addColorStop(0, 'rgba(145, 118, 86, 0.48)');
  leftEdge.addColorStop(1, 'rgba(145, 118, 86, 0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, 68, 256);

  const rightEdge = ctx.createLinearGradient(512, 0, 456, 0);
  rightEdge.addColorStop(0, 'rgba(145, 118, 86, 0.36)');
  rightEdge.addColorStop(1, 'rgba(145, 118, 86, 0)');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(456, 0, 56, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Authentic weathered Indian highway hoarding billboards along NH-48
 */
export function createBillboardTexture(variant: 0 | 1 | 2): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);

  if (variant === 0) {
    // Classic West Pune Wakad-Baner High-Rise Real Estate Hoarding
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 512, 20);
    ctx.fillRect(0, 236, 512, 20);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px Inter, sans-serif';
    ctx.fillText('BANER SKYLINE', 256, 94);
    ctx.fillStyle = '#fde047';
    ctx.font = '800 24px Inter, sans-serif';
    ctx.fillText('3 & 4 BHK RESIDENCES  •  WAKAD–BALEWADI', 256, 166);
  } else if (variant === 1) {
    // Balewadi High Street Hoarding
    ctx.fillStyle = '#7c2d12';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, 488, 232);
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 40px Inter, sans-serif';
    ctx.fillText('BALEWADI HIGH ST.', 256, 94);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '700 24px Inter, sans-serif';
    ctx.fillText('CAFES • DINING • EXIT AT RADHA CHOWK', 256, 166);
  } else {
    // Pune Metro Line 3 (PMRDA) Corridor Hoarding
    ctx.fillStyle = '#0f3d6e';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#ec4899';
    ctx.fillRect(0, 178, 512, 78);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px Inter, sans-serif';
    ctx.fillText('PUNE METRO LINE 3', 256, 94);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 24px Inter, sans-serif';
    ctx.fillText('HINJEWADI  •  BALEWADI  •  SHIVAJINAGAR', 256, 217);
  }

  // Subtle sun-fade dust vignette
  ctx.fillStyle = 'rgba(210, 185, 145, 0.08)';
  ctx.fillRect(0, 0, 512, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * NHAI Roadwork & Speed Camera Highway Warning Signs
 */
export function createHazardSignTexture(kind: 'roadwork' | 'speedcam'): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(384, 256);

  if (kind === 'roadwork') {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, 384, 256);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 364, 236);
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 34px Inter, sans-serif';
    ctx.fillText('METRO LINE 3 WORK', 192, 80);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 28px Inter, sans-serif';
    ctx.fillText('RIGHT LANE CLOSED', 192, 144);
    ctx.fillStyle = '#fde047';
    ctx.font = '800 28px Inter, sans-serif';
    ctx.fillText('◀  KEEP LEFT', 192, 202);
  } else {
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, 384, 256);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 364, 236);
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 34px Inter, sans-serif';
    ctx.fillText('PUNE TRAFFIC CAM', 192, 78);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 32px Inter, sans-serif';
    ctx.fillText('LIMIT 100 KM/H', 192, 144);
    ctx.fillStyle = '#bfdbfe';
    ctx.font = '700 22px Inter, sans-serif';
    ctx.fillText('BALEWADI E-CHALLAN', 192, 202);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Blue-and-white PMRDA Pune Metro Line 3 highway barricade texture
 */
export function createRoadworkBarrierTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 128);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 256, 128);
  // Pink Pune Metro Line 3 accent band
  ctx.fillStyle = '#ec4899';
  ctx.fillRect(0, 0, 256, 20);
  // High-vis yellow/white reflective chevron band at bottom
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 88, 256, 40);
  ctx.fillStyle = '#dc2626';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 22, 128);
    ctx.lineTo(x + 42, 88);
    ctx.lineTo(x + 20, 88);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 22px Inter, sans-serif';
  ctx.fillText('PUNE METRO 3', 128, 54);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Crisp architectural facade textures for Wakad, Balewadi, Mhalunge & Baner high-rises + IT glass towers
 */
export function createPuneTowerFacadeTexture(variant: 'residential' | 'it_glass'): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 512);
  if (variant === 'it_glass') {
    ctx.fillStyle = '#4f6d82';
    ctx.fillRect(0, 0, 256, 512);
    // Bright sunlit glass-and-aluminum Pune IT tower curtain wall catching 5:30 PM golden sky
    for (let y = 0; y < 512; y += 32) {
      ctx.fillStyle = '#8fa4b3';
      ctx.fillRect(0, y, 256, 6);
      ctx.fillStyle = '#3c586e';
      ctx.fillRect(0, y + 6, 256, 24);
      for (let x = 6; x < 256; x += 32) {
        // Reflective sky-blue & warm sunset-gold window panes
        ctx.fillStyle = (x + y) % 96 === 0 ? '#e3bd8a' : (x * 3 + y) % 64 === 0 ? '#84adc8' : '#58829e';
        ctx.fillRect(x, y + 8, 22, 19);
      }
    }
  } else {
    // Modern Pune residential apartment tower (cream/sandstone facade + recessed balcony grids)
    ctx.fillStyle = '#ddd4c6';
    ctx.fillRect(0, 0, 256, 512);
    for (let y = 10; y < 502; y += 36) {
      ctx.fillStyle = '#b9ad9b';
      ctx.fillRect(0, y + 26, 256, 4);
      for (let x = 14; x < 242; x += 60) {
        // Recessed shadowed balcony + warm afternoon interior hint
        ctx.fillStyle = '#3c434d';
        ctx.fillRect(x, y, 42, 22);
        ctx.fillStyle = '#7c8b99';
        ctx.fillRect(x + 2, y + 14, 38, 7);
        if ((x * 7 + y * 3) % 5 === 0) {
          ctx.fillStyle = '#f5d08a';
          ctx.fillRect(x + 6, y + 3, 12, 9);
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
