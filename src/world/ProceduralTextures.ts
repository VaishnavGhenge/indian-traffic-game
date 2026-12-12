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
  // 64 m of road wear. Seeded so the same joins and repairs appear on replay.
  const [canvas, ctx] = createCanvas(1024, 4096);
  let seed = 14531;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const lane of [.305, .582, .86]) {
    for (const track of [-.055, .055]) {
      const x = (lane + track) * 1024;
      const fade = ctx.createLinearGradient(x-45,0,x+45,0);
      fade.addColorStop(0,'#10132000');
      fade.addColorStop(.5,'#0a0d1532');
      fade.addColorStop(1,'#10132000');
      ctx.fillStyle = fade;
      ctx.fillRect(x-45,0,90,4096);
    }
  }
  const dust = ctx.createLinearGradient(0,0,1024,0);
  dust.addColorStop(0,'#c29a7490');
  dust.addColorStop(.19,'#977b5900');
  dust.addColorStop(.94,'#977b5900');
  dust.addColorStop(1,'#c19f7444');
  ctx.fillStyle = dust;
  ctx.fillRect(0,0,1024,4096);
  for (let i=0; i<13; i++) {
    const x = 30+random()*830, y=240+random()*3600;
    const w=40+random()*118, h=68+random()*205;
    ctx.beginPath();
    ctx.moveTo(x,y); ctx.lineTo(x+w,y-3); ctx.lineTo(x+w-5,y+h); ctx.lineTo(x+3,y+h+4);
    ctx.closePath();
    ctx.fillStyle=i%3 ? '#080e1826' : '#c2bbb319';
    ctx.fill();
    ctx.lineWidth=1.5+random()*2; ctx.strokeStyle='#0a0d1240'; ctx.stroke();
  }
  function fissure(x:number,y:number,a:number,n:number,branch:boolean) {
    ctx.beginPath(); ctx.moveTo(x,y);
    for(let j=0;j<n;j++){
      a+=(random()-.5)*.66;
      x+=Math.sin(a)*8+random()*5-2.5; y+=Math.cos(a)*9;
      ctx.lineTo(x,y);
    }
    ctx.lineWidth=branch?1.3:3.2;
    ctx.strokeStyle=branch?'#0c0c1380':'#0c0c1370'; ctx.stroke();
    if(!branch) fissure(x,y,a+1,12,true);
  }
  for(let i=0;i<47;i++) fissure(random()*1024,random()*3700,random()*3,10+random()*37,false);
  for(let i=0;i<7;i++) {
    const x=78+random()*825, y=190+random()*3600, r=10+random()*17;
    ctx.beginPath();
    for(let t=0;t<32;t++){
      const a=t*Math.PI/16, radius=r*(.77+random()*.43);
      ctx.lineTo(x+Math.cos(a)*radius*1.3,y+Math.sin(a)*radius);
    }
    ctx.closePath();
    const edge=ctx.createLinearGradient(x,y-r,x,y+r);
    edge.addColorStop(0,'#ad978465'); edge.addColorStop(.42,'#1a17169c'); edge.addColorStop(1,'#080912cb');
    ctx.fillStyle=edge;ctx.fill();
    ctx.strokeStyle='#69605a72';ctx.lineWidth=4;ctx.stroke();
    for(let k=0;k<80;k++){
      ctx.fillStyle=k%2?'#27201a8c':'#a69d9260';
      ctx.fillRect(x+(random()-.5)*r*3,y+(random()-.5)*r*2.6,2,2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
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
  const [canvas, ctx] = createCanvas(512, 512);
  if (variant === 'it_glass') {
    // Sleek Hinjewadi / Baner IT glass curtain wall with vertical aluminum fins & sunset reflections
    const bgGrad = ctx.createLinearGradient(0, 0, 0, 512);
    bgGrad.addColorStop(0, '#46647a');
    bgGrad.addColorStop(0.55, '#3b566b');
    bgGrad.addColorStop(1, '#263847');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 512, 512);

    // Horizontal floor spandrel bands + glass panes
    for (let y = 0; y < 512; y += 32) {
      // Brushed aluminum floor spandrel
      ctx.fillStyle = '#7e95a6';
      ctx.fillRect(0, y, 512, 5);
      ctx.fillStyle = '#2c4152';
      ctx.fillRect(0, y + 5, 512, 2);

      for (let x = 0; x < 512; x += 32) {
        // Glass pane gradient catching 5:30 PM sky & warm sunset
        const h = (x * 7 + y * 13) % 19;
        const pGrad = ctx.createLinearGradient(x, y + 7, x, y + 30);
        if (h === 0 || h === 7) {
          // Warm golden sunset reflection / lit office interior
          pGrad.addColorStop(0, '#e8c48e');
          pGrad.addColorStop(1, '#9c7d56');
        } else if (h % 3 === 0) {
          pGrad.addColorStop(0, '#88b3ce');
          pGrad.addColorStop(1, '#4b738f');
        } else {
          pGrad.addColorStop(0, '#628aa6');
          pGrad.addColorStop(1, '#345269');
        }
        ctx.fillStyle = pGrad;
        ctx.fillRect(x + 3, y + 8, 26, 22);

        // Subtle diagonal sky reflection sheen
        ctx.fillStyle = 'rgba(255, 245, 225, 0.08)';
        ctx.fillRect(x + 3, y + 8, 26, 7);

        // Vertical aluminum mullion
        ctx.fillStyle = '#9db1c0';
        ctx.fillRect(x, y, 3, 32);
      }
    }

    // Stronger structural vertical fins every 4 bays
    for (let x = 0; x < 512; x += 128) {
      ctx.fillStyle = '#b4c5d1';
      ctx.fillRect(x, 0, 6, 512);
      ctx.fillStyle = 'rgba(12, 20, 28, 0.35)';
      ctx.fillRect(x + 6, 0, 5, 512);
    }
  } else {
    // Modern West Pune residential tower (stucco + vertical accent columns + recessed glass balconies)
    ctx.fillStyle = '#ded5c7';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle plaster texture & vertical accent bands
    ctx.fillStyle = '#c8bfb0';
    ctx.fillRect(0, 0, 20, 512);
    ctx.fillRect(246, 0, 20, 512);
    ctx.fillRect(492, 0, 20, 512);
    // Warm terracotta / slate accent strip down center column
    ctx.fillStyle = '#8b6f5c';
    ctx.fillRect(252, 0, 8, 512);

    for (let y = 8; y < 504; y += 36) {
      // Concrete slab projection & shadow under slab
      ctx.fillStyle = '#bfb4a2';
      ctx.fillRect(0, y + 26, 512, 5);
      ctx.fillStyle = 'rgba(24, 22, 20, 0.22)';
      ctx.fillRect(0, y + 31, 512, 3);

      for (const x of [30, 128, 284, 382]) {
        // Deep shadowed balcony recess
        ctx.fillStyle = '#2d343d';
        ctx.fillRect(x, y, 86, 24);
        // Warm afternoon lit room inside ~28% of flats
        const hash = (x * 11 + y * 5) % 11;
        if (hash === 0 || hash === 4 || hash === 8) {
          ctx.fillStyle = '#f5cf86';
          ctx.fillRect(x + 12, y + 4, 28, 13);
        } else {
          ctx.fillStyle = '#475569';
          ctx.fillRect(x + 10, y + 4, 30, 13);
        }
        // Tinted balcony glass railing + top handrail
        ctx.fillStyle = 'rgba(130, 165, 185, 0.65)';
        ctx.fillRect(x + 2, y + 14, 82, 9);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(x + 1, y + 13, 84, 2);
        // Tiny white AC outdoor unit on alternating balconies
        if (hash % 2 === 0) {
          ctx.fillStyle = '#e2e8f0';
          ctx.fillRect(x + 68, y + 6, 12, 8);
        }
      }
    }
  }

  // Subtle ambient occlusion gradient near bottom edge for grounding
  const ao = ctx.createLinearGradient(0, 440, 0, 512);
  ao.addColorStop(0, 'rgba(10, 14, 18, 0)');
  ao.addColorStop(1, 'rgba(10, 14, 18, 0.32)');
  ctx.fillStyle = ao;
  ctx.fillRect(0, 440, 512, 72);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Companion emissive mask so select office & apartment windows glow warmly at 5:30 PM golden hour (zero extra lights!)
 */
export function createPuneTowerEmissiveTexture(variant: 'residential' | 'it_glass'): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 256, 256);
  if (variant === 'it_glass') {
    for (let y = 0; y < 256; y += 16) {
      for (let x = 0; x < 256; x += 16) {
        const h = (x * 7 + y * 13) % 19;
        if (h === 0 || h === 7) {
          ctx.fillStyle = '#ffcf80';
          ctx.fillRect(x + 2, y + 4, 12, 10);
        }
      }
    }
  } else {
    for (let y = 4; y < 252; y += 18) {
      for (const x of [15, 64, 142, 191]) {
        const hash = (x * 11 + y * 5) % 11;
        if (hash === 0 || hash === 4 || hash === 8) {
          ctx.fillStyle = '#ffc973';
          ctx.fillRect(x + 6, y + 2, 14, 7);
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Bilingual PMRDA Pune Metro Line 3 (Puneri Metro) elevated station fascia sign
 */
export function createMetroStationSignTexture(marathi: string, english: string): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(1024, 192);
  // Deep navy architectural fascia background
  ctx.fillStyle = '#0f1f38';
  ctx.fillRect(0, 0, 1024, 192);

  // Iconic Pune Metro Line 3 magenta-pink accent stripes top & bottom
  ctx.fillStyle = '#e11d74';
  ctx.fillRect(0, 0, 1024, 18);
  ctx.fillRect(0, 174, 1024, 18);

  // Left Line 3 roundel badge
  ctx.fillStyle = '#e11d74';
  ctx.beginPath();
  ctx.roundRect(36, 36, 138, 120, 18);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 26px Inter, system-ui, sans-serif';
  ctx.fillText('LINE', 105, 68);
  ctx.font = '900 58px Inter, system-ui, sans-serif';
  ctx.fillText('3', 105, 118);

  // Station name in Devanagari Marathi & crisp English uppercase
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 44px "Noto Sans Devanagari", system-ui, sans-serif';
  ctx.fillText(marathi, 206, 72);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '800 42px Inter, system-ui, sans-serif';
  ctx.fillText(english, 206, 132);

  // Right Puneri Metro tag
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f472b6';
  ctx.font = '700 22px Inter, system-ui, sans-serif';
  ctx.fillText('PUNERI METRO', 986, 74);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px Inter, system-ui, sans-serif';
  ctx.fillText('HINJEWADI ↔ SHIVAJINAGAR', 986, 120);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Glowing amber LED headsign display for Pune Metro Line 3 Alstom train front cabs
 */
export function createMetroLedTexture(destination: string): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 64);
  ctx.fillStyle = '#090d12';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#ff9f1c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 26px monospace';
  ctx.fillText(destination, 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
