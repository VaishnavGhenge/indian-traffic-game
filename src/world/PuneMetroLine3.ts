import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRoadSample, type RoadCurve } from './RoadCurve';
import { OUTER_ASPHALT_OFFSET } from './HighwayLayout';
import { createMetroLedTexture, createMetroStationSignTexture } from './ProceduralTextures';

export const METRO_START_S = 820;
export const METRO_END_S = 2820;
export const METRO_LATERAL = OUTER_ASPHALT_OFFSET + 11.5;

const DECK_H = 10.6;
const RAIL_TOP_Y = DECK_H + 0.56;
const TRACK_UP_OFFSET = -2.05;   // Highway-side track (+s, toward Shivajinagar)
const TRACK_DOWN_OFFSET = 2.05;  // Outer track (-s, toward Hinjewadi)
const CAR_LENGTH = 19.2;
const CAR_SPACING = 20.1;
const CAR_WIDTH = 2.94;
const CAR_HEIGHT = 3.55;
const CRUISE_SPEED = 22.5; // ~81 km/h Alstom Metropolis Pune Metro Line 3 cruise

interface StationDef {
  s: number;
  marathi: string;
  english: string;
}

const STATIONS: readonly StationDef[] = [
  { s: 1520, marathi: 'बालेवाडी स्टेडियम', english: 'BALEWADI STADIUM' },
  { s: 2360, marathi: 'बालेवाडी फाटा', english: 'BALEWADI PHATA' },
];

interface MetroTrain {
  direction: 1 | -1;
  trackOffset: number;
  s: number;
  speed: number;
  dwellTimer: number;
  lastStationIdx: number;
  cars: THREE.Group[];
  headlightHalos: THREE.Sprite[];
}

export interface MetroProximity {
  distS: number;
  speed: number;
  lateralDelta: number;
}

/**
 * Upgraded Pune Metro Line 3 (Puneri Metro — Hinjewadi ↔ Balewadi ↔ Shivajinagar):
 * - 2 km elevated dual-track concrete U-girder viaduct with sculpted PMRDA piers,
 *   magenta Line 3 noise-barrier parapets, steel rails, and OHE catenary masts/wires.
 * - Two open-through elevated stations (Balewadi Stadium & Balewadi Phata) with
 *   bilingual Marathi/English signage, platforms, canopies, and glowing lighting.
 * - Two live animated 3-car Alstom Metropolis EMU metro trains gliding in opposite
 *   directions, curving smoothly with the corridor and stopping at stations.
 */
export class PuneMetroLine3 {
  private readonly trains: MetroTrain[] = [];
  private readonly sample = createRoadSample();
  private readonly glowMat: THREE.SpriteMaterial;
  private readonly windowMat: THREE.MeshStandardMaterial;
  private readonly stationLightMat: THREE.MeshStandardMaterial;
  private readonly headlightMat: THREE.MeshStandardMaterial;
  private readonly taillightMat: THREE.MeshStandardMaterial;
  private nightFactor = 0.5;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly road: RoadCurve,
    concrete: THREE.Texture,
    private readonly terrainHeight: (x: number, z: number) => number,
  ) {
    // Shared materials so weather transitions light up both stations & trains together
    this.glowMat = this.buildGlowSpriteMaterial();
    this.windowMat = new THREE.MeshStandardMaterial({
      color: 0x162235,
      emissive: 0xffd79b,
      emissiveIntensity: 0.45,
      roughness: 0.14,
      metalness: 0.65,
      envMapIntensity: 1.4,
    });
    this.stationLightMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfff1d6,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });
    this.headlightMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff8e6,
      emissiveIntensity: 3.8,
      roughness: 0.1,
    });
    this.taillightMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xff2222,
      emissiveIntensity: 3.2,
      roughness: 0.2,
    });

    this.buildViaduct(concrete);
    for (const st of STATIONS) {
      this.buildStation(st, concrete);
    }

    // Two live 3-car Pune Metro Line 3 trains running in opposite directions:
    // Train 1 (Up-line, highway-side): starts near s=1040m so you catch up & pace it past Mula Bridge.
    // Train 2 (Down-line, outer track): starts near s=2460m heading back toward Wakad/Hinjewadi.
    this.trains.push(
      this.createTrain(1, TRACK_UP_OFFSET, 1040, 'SHIVAJINAGAR'),
      this.createTrain(-1, TRACK_DOWN_OFFSET, 2460, 'HINJEWADI'),
    );
    this.positionTrains();
  }

  private buildGlowSpriteMaterial(): THREE.SpriteMaterial {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d')!;
    const grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.18, '#fff7dce8');
    grad.addColorStop(0.45, '#ffd79a44');
    grad.addColorStop(1, '#ffba6b00');
    c.fillStyle = grad;
    c.fillRect(0, 0, 64, 64);
    return new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(canvas),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.85,
    });
  }

  private createRibbon(
    sStart: number,
    sEnd: number,
    step: number,
    leftOffset: number,
    rightOffset: number,
    yOffset: number,
    tileMeters: number,
  ): THREE.BufferGeometry {
    const count = Math.ceil((sEnd - sStart) / step) + 1;
    const positions = new Float32Array(count * 2 * 3);
    const normals = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);
    const indices: number[] = [];
    const pL = new THREE.Vector3();
    const pR = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const s = Math.min(sStart + i * step, sEnd);
      const sample = this.road.sampleAtS(s);
      pL.copy(sample.position).addScaledVector(sample.right, leftOffset);
      pL.y += yOffset;
      pR.copy(sample.position).addScaledVector(sample.right, rightOffset);
      pR.y += yOffset;

      const vi = i * 6;
      positions[vi] = pL.x;
      positions[vi + 1] = pL.y;
      positions[vi + 2] = pL.z;
      positions[vi + 3] = pR.x;
      positions[vi + 4] = pR.y;
      positions[vi + 5] = pR.z;

      normals[vi] = sample.up.x;
      normals[vi + 1] = sample.up.y;
      normals[vi + 2] = sample.up.z;
      normals[vi + 3] = sample.up.x;
      normals[vi + 4] = sample.up.y;
      normals[vi + 5] = sample.up.z;

      const ui = i * 4;
      const vCoord = s / tileMeters;
      uvs[ui] = leftOffset / tileMeters;
      uvs[ui + 1] = vCoord;
      uvs[ui + 2] = rightOffset / tileMeters;
      uvs[ui + 3] = vCoord;

      if (i < count - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  private buildViaduct(concrete: THREE.Texture): void {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc9c3ba, map: concrete, roughness: 0.86 });
    const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0xa6a098, map: concrete, roughness: 0.9 });
    const pinkAccentMat = new THREE.MeshStandardMaterial({ color: 0xe11d74, roughness: 0.38, metalness: 0.18 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.34 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xb8c4d0, metalness: 0.85, roughness: 0.25 });
    const wireMat = new THREE.MeshBasicMaterial({ color: 0x334155 });

    // 1. Sculpted PMRDA piers, ground pedestals, hammerhead caps & magenta Line 3 collars
    const pierStep = 34;
    const pierCount = Math.floor((METRO_END_S - METRO_START_S) / pierStep) + 1;
    const shaftGeo = new THREE.CylinderGeometry(1.12, 1.26, 1, 8);
    const plinthGeo = new THREE.BoxGeometry(3.1, 1.5, 3.1);
    const capGeo = new THREE.BoxGeometry(9.4, 1.35, 2.45);
    const collarGeo = new THREE.CylinderGeometry(1.22, 1.22, 0.55, 8);
    const oheMastGeo = new THREE.BoxGeometry(0.28, 5.4, 0.28);
    const oheArmGeo = new THREE.BoxGeometry(4.9, 0.16, 0.16);

    const shafts = new THREE.InstancedMesh(shaftGeo, concreteMat, pierCount);
    const plinths = new THREE.InstancedMesh(plinthGeo, darkConcreteMat, pierCount);
    const caps = new THREE.InstancedMesh(capGeo, concreteMat, pierCount);
    const collars = new THREE.InstancedMesh(collarGeo, pinkAccentMat, pierCount);
    const oheMasts = new THREE.InstancedMesh(oheMastGeo, steelMat, pierCount);
    const oheArms = new THREE.InstancedMesh(oheArmGeo, steelMat, pierCount);

    const dummy = new THREE.Object3D();
    let pi = 0;
    let oheIdx = 0;

    for (let s = METRO_START_S; s <= METRO_END_S && pi < pierCount; s += pierStep) {
      const sample = this.road.sampleAtS(s);
      const basePos = sample.position.clone().addScaledVector(sample.right, METRO_LATERAL);
      const groundY = Math.min(sample.position.y - 0.8, this.terrainHeight(basePos.x, basePos.z) - 0.6);
      const topY = sample.position.y + DECK_H - 0.9;
      const shaftH = Math.max(4, topY - groundY);

      // Pier shaft reaching down into ground
      dummy.position.set(basePos.x, groundY + shaftH * 0.5, basePos.z);
      dummy.rotation.set(0, sample.yaw + Math.PI / 8, 0);
      dummy.scale.set(1, shaftH, 1);
      dummy.updateMatrix();
      shafts.setMatrixAt(pi, dummy.matrix);

      // Ground plinth
      dummy.position.set(basePos.x, groundY + 0.75, basePos.z);
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      plinths.setMatrixAt(pi, dummy.matrix);

      // Flared hammerhead pier cap
      dummy.position.set(basePos.x, sample.position.y + DECK_H - 0.45, basePos.z);
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      caps.setMatrixAt(pi, dummy.matrix);

      // Magenta Pune Metro Line 3 collar ring below cap
      dummy.position.set(basePos.x, sample.position.y + DECK_H - 1.55, basePos.z);
      dummy.rotation.set(0, sample.yaw + Math.PI / 8, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      collars.setMatrixAt(pi, dummy.matrix);

      pi++;

      // Skip OHE mast inside station canopies (canopy carries overhead wire inside stations)
      const inStation = STATIONS.some(st => Math.abs(s - st.s) < 40);
      if (!inStation) {
        dummy.position.set(basePos.x, sample.position.y + DECK_H + 3.05, basePos.z);
        dummy.rotation.set(0, sample.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        oheMasts.setMatrixAt(oheIdx, dummy.matrix);

        dummy.position.set(basePos.x, sample.position.y + DECK_H + 5.35, basePos.z);
        dummy.updateMatrix();
        oheArms.setMatrixAt(oheIdx, dummy.matrix);
        oheIdx++;
      }
    }

    for (const m of [shafts, plinths, caps, collars]) {
      m.count = pi;
      m.matrixAutoUpdate = false;
      m.computeBoundingSphere();
    }
    for (const m of [oheMasts, oheArms]) {
      m.count = oheIdx;
      m.matrixAutoUpdate = false;
      m.computeBoundingSphere();
    }
    this.scene.add(shafts, plinths, caps, collars, oheMasts, oheArms);

    // 2. Viaduct U-girder track deck + box-girder spine + twin acoustic parapets + pink Line 3 fascia
    const deckGeo = this.createRibbon(METRO_START_S, METRO_END_S, 12, METRO_LATERAL - 4.75, METRO_LATERAL + 4.75, DECK_H + 0.35, 16);
    const deckMesh = new THREE.Mesh(deckGeo, darkConcreteMat);
    deckMesh.matrixAutoUpdate = false;
    this.scene.add(deckMesh);

    const girderParts: THREE.BufferGeometry[] = [];
    const parapetParts: THREE.BufferGeometry[] = [];
    const pinkParts: THREE.BufferGeometry[] = [];
    const segStep = 24;
    for (let s = METRO_START_S; s < METRO_END_S; s += segStep) {
      const len = Math.min(segStep, METRO_END_S - s);
      const mid = s + len * 0.5;
      const sample = this.road.sampleAtS(mid);
      const inStation = STATIONS.some(st => Math.abs(mid - st.s) < 38);

      // Concrete U-girder belly underside
      const belly = new THREE.BoxGeometry(8.2, 1.05, len + 0.45);
      belly.rotateX(sample.pitch);
      belly.rotateY(sample.yaw);
      const pCenter = sample.position.clone().addScaledVector(sample.right, METRO_LATERAL);
      belly.translate(pCenter.x, pCenter.y + DECK_H - 0.15, pCenter.z);
      girderParts.push(belly);

      if (!inStation) {
        // Left & right acoustic noise-barrier parapets
        for (const side of [-4.68, 4.68]) {
          const wall = new THREE.BoxGeometry(0.38, 1.42, len + 0.45);
          wall.rotateX(sample.pitch);
          wall.rotateY(sample.yaw);
          const pw = sample.position.clone().addScaledVector(sample.right, METRO_LATERAL + side);
          wall.translate(pw.x, pw.y + DECK_H + 1.0, pw.z);
          parapetParts.push(wall);
        }

        // Signature Pune Metro Line 3 vivid magenta-pink stripe along highway-facing edge
        const stripe = new THREE.BoxGeometry(0.14, 0.52, len + 0.45);
        stripe.rotateX(sample.pitch);
        stripe.rotateY(sample.yaw);
        const ps = sample.position.clone().addScaledVector(sample.right, METRO_LATERAL - 4.88);
        stripe.translate(ps.x, ps.y + DECK_H + 1.12, ps.z);
        pinkParts.push(stripe);
      }
    }

    const addMerged = (parts: THREE.BufferGeometry[], mat: THREE.Material) => {
      if (!parts.length) return;
      const geo = mergeGeometries(parts)!;
      parts.forEach(g => g.dispose());
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
    };
    addMerged(girderParts, concreteMat);
    addMerged(parapetParts, concreteMat);
    addMerged(pinkParts, pinkAccentMat);

    // Short instanced sections keep sleepers outside the cab view culled.
    const tieGeo=new THREE.BoxGeometry(2.42,.115,.24);
    const tieMat=new THREE.MeshStandardMaterial({color:0x655f59,roughness:.89});
    for(let start=METRO_START_S;start<METRO_END_S;start+=100){
      const ties=new THREE.InstancedMesh(tieGeo,tieMat,250);
      let n=0;
      for(let i=0;i<125;i++){
        const s=start+i*.8;
        const sample=this.road.sampleAtS(s);
        for(const side of [TRACK_UP_OFFSET,TRACK_DOWN_OFFSET]){
          this.road.getWorldPosition(s,METRO_LATERAL+side,RAIL_TOP_Y-.088,dummy.position);
          dummy.rotation.set(sample.pitch,sample.yaw,0,'YXZ');
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          ties.setMatrixAt(n++,dummy.matrix);
        }
      }
      this.scene.add(ties);
    }
    // 3. Dual standard-gauge steel rails (4 continuous ribbons) + overhead catenary contact wires
    const railParts: THREE.BufferGeometry[] = [];
    const wireParts: THREE.BufferGeometry[] = [];
    for (const trackOff of [TRACK_UP_OFFSET, TRACK_DOWN_OFFSET]) {
      for (const gauge of [-0.72, 0.72]) {
        railParts.push(
          this.createRibbon(
            METRO_START_S,
            METRO_END_S,
            14,
            METRO_LATERAL + trackOff + gauge - 0.06,
            METRO_LATERAL + trackOff + gauge + 0.06,
            RAIL_TOP_Y,
            12,
          ),
        );
      }
      // Overhead contact wire ribbon
      wireParts.push(
        this.createRibbon(
          METRO_START_S,
          METRO_END_S,
          20,
          METRO_LATERAL + trackOff - 0.035,
          METRO_LATERAL + trackOff + 0.035,
          DECK_H + 5.18,
          20,
        ),
      );
    }
    addMerged(railParts, railMat);
    addMerged(wireParts, wireMat);
  }

  /** Open-through elevated Pune Metro Line 3 station so live trains glide inside & stop at platforms */
  private buildStation(st: StationDef, concrete: THREE.Texture): void {
    const sample = this.road.sampleAtS(st.s);
    const group = new THREE.Group();
    group.position.copy(sample.position).addScaledVector(sample.right, METRO_LATERAL);
    group.rotation.y = sample.yaw;

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xd0cac1, map: concrete, roughness: 0.82 });
    const claddingMat = new THREE.MeshStandardMaterial({ color: 0xe6edf5, roughness: 0.36, metalness: 0.32 });
    const navyRoofMat = new THREE.MeshStandardMaterial({ color: 0x13294b, roughness: 0.34, metalness: 0.48 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.35, metalness: 0.72 });
    const pinkMat = new THREE.MeshStandardMaterial({ color: 0xe11d74, roughness: 0.38, metalness: 0.2 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      emissive: 0x3b6ea5,
      emissiveIntensity: 0.25,
      roughness: 0.14,
      metalness: 0.6,
      transparent: true,
      opacity: 0.78,
    });

    const stLen = 76;

    // 1. Elevated Concourse Level BELOW the track slab (never blocks the tracks!)
    const concourse = new THREE.Mesh(new THREE.BoxGeometry(14.8, 3.2, 58), claddingMat);
    concourse.position.set(0, DECK_H - 2.35, 0);
    group.add(concourse);

    const concourseGlass = new THREE.Mesh(new THREE.BoxGeometry(15.05, 1.5, 48), glassMat);
    concourseGlass.position.set(0, DECK_H - 2.15, 0);
    group.add(concourseGlass);

    // Concourse support twin piers to ground
    const groundDrop = Math.max(8, sample.position.y - this.terrainHeight(group.position.x, group.position.z) + DECK_H);
    const pillarH = Math.max(6.5, DECK_H - 3.6);
    for (const pz of [-21, 0, 21]) {
      for (const px of [-5.2, 5.2]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(1.15, pillarH + 2, 1.15), concreteMat);
        col.position.set(px, DECK_H - 3.9 - pillarH * 0.5, pz);
        group.add(col);
      }
    }
    void groundDrop;

    // 2. Twin Side Platforms flanking the dual tracks (clear opening in center x = -4.2..+4.2 for trains!)
    for (const side of [-1, 1] as const) {
      const platX = side * 5.75;
      const platform = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.25, stLen), concreteMat);
      platform.position.set(platX, DECK_H + 0.85, 0);
      group.add(platform);

      // Tactile yellow safety edge strip facing track
      const safety = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, stLen - 2), yellowMat);
      safety.position.set(side * 4.34, DECK_H + 1.5, 0);
      group.add(safety);

      // Translucent glazed outer wind-screen wall + vertical steel portal ribs
      const outerWall = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.8, stLen - 4), glassMat);
      outerWall.position.set(side * 7.25, DECK_H + 3.4, 0);
      group.add(outerWall);

      const lowerSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.45, stLen), claddingMat);
      lowerSkirt.position.set(side * 7.3, DECK_H + 1.45, 0);
      group.add(lowerSkirt);

      // Glowing platform LED light strips under roof eaves
      const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, stLen - 8), this.stationLightMat);
      ledStrip.position.set(side * 5.6, DECK_H + 6.15, 0);
      group.add(ledStrip);
    }

    // 3. Arched/Ribbed Puneri Metro Architectural Canopy Roof
    const mainRoof = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.72, stLen + 4), navyRoofMat);
    mainRoof.position.set(0, DECK_H + 6.75, 0);
    group.add(mainRoof);

    // Translucent skylight spine along center roof
    const skylight = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.55, stLen - 6), this.stationLightMat);
    skylight.position.set(0, DECK_H + 7.12, 0);
    group.add(skylight);

    // Bold magenta-pink architectural fascia ribs & roofline trim
    const pinkRimL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.65, stLen + 4.4), pinkMat);
    pinkRimL.position.set(-8.35, DECK_H + 6.65, 0);
    const pinkRimR = pinkRimL.clone();
    pinkRimR.position.x = 8.35;
    group.add(pinkRimL, pinkRimR);

    for (let rz = -34; rz <= 34; rz += 11.3) {
      for (const side of [-1, 1] as const) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.38, 5.5, 0.42), steelMat);
        rib.position.set(side * 7.45, DECK_H + 3.9, rz);
        group.add(rib);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.36, 0.36), steelMat);
      truss.position.set(0, DECK_H + 6.32, rz);
      group.add(truss);
    }

    // 4. Crisp Bilingual Marathi + English Station Fascia Signboards (facing NH-48 highway!)
    const signTex = createMetroStationSignTexture(st.marathi, st.english);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0xffffff,
      emissiveMap: signTex,
      emissiveIntensity: 0.42,
      roughness: 0.32,
    });
    const signBoardL = new THREE.Mesh(new THREE.PlaneGeometry(24, 4.4), signMat);
    signBoardL.position.set(-7.56, DECK_H + 4.1, 0);
    signBoardL.rotation.y = -Math.PI / 2;
    group.add(signBoardL);

    // Approach-facing fascia sign on the Wakad (+Z) end of the canopy so drivers read it head-on
    const signBoardFront = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 2.7), signMat);
    signBoardFront.position.set(0, DECK_H + 6.75, stLen * 0.5 + 2.12);
    group.add(signBoardFront);

    // Street-facing glass escalator / staircase entry shaft on the highway side
    const entryShaft = new THREE.Mesh(new THREE.BoxGeometry(4.2, DECK_H - 1.2, 11.5), glassMat);
    entryShaft.position.set(-7.6, (DECK_H - 1.2) * 0.5, -18);
    const entryFrame = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.55, 11.8), pinkMat);
    entryFrame.position.set(-7.6, DECK_H - 1.0, -18);
    group.add(entryShaft, entryFrame);

    group.matrixAutoUpdate = false;
    group.updateMatrix();
    this.scene.add(group);
  }

  /** Builds a sleek 3-car Pune Metro Line 3 (Alstom Metropolis) articulated EMU rake */
  private createTrain(
    direction: 1 | -1,
    trackOffset: number,
    initialS: number,
    destination: string,
  ): MetroTrain {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xeef2f7,
      roughness: 0.26,
      metalness: 0.44,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0xd5dce6,
      roughness: 0.42,
      metalness: 0.25,
    });
    const pinkLiveryMat = new THREE.MeshStandardMaterial({
      color: 0xe11d74,
      roughness: 0.3,
      metalness: 0.24,
    });
    const darkMaskMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.16,
      metalness: 0.55,
    });
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.45,
    });
    const doorSeamMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.35,
      metalness: 0.5,
    });
    const ledTex = createMetroLedTexture(destination);
    const ledMat = new THREE.MeshBasicMaterial({ map: ledTex });

    const cars: THREE.Group[] = [];
    const headlightHalos: THREE.Sprite[] = [];

    // 3 cars: index 0 = Lead Cab (+front), index 1 = Middle Coach (with Pantograph), index 2 = Tail Cab
    for (let idx = 0; idx < 3; idx++) {
      const car = new THREE.Group();
      const isLead = idx === 0;
      const isTail = idx === 2;
      const isMiddle = idx === 1;

      const mainLen = isMiddle ? CAR_LENGTH : CAR_LENGTH - 1.5;
      const bodyOffsetZ = isLead ? 0.65 : isTail ? -0.65 : 0;

      // Main brushed-aluminum / pearl-white passenger shell
      const shell = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH, CAR_HEIGHT - 0.65, mainLen), bodyMat);
      shell.position.set(0, 0.65 + (CAR_HEIGHT - 0.65) * 0.5, bodyOffsetZ);
      car.add(shell);

      // Curved roof crown fairing
      const roof = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH - 0.36, 0.34, mainLen - 0.2), roofMat);
      roof.position.set(0, CAR_HEIGHT + 0.14, bodyOffsetZ);
      car.add(roof);

      // Lower underbody bogie/equipment skirt
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH - 0.26, 0.62, mainLen - 0.6), skirtMat);
      skirt.position.set(0, 0.34, bodyOffsetZ);
      car.add(skirt);

      // Signature Pune Metro Line 3 magenta-pink waist stripe along both sides
      const pinkBelt = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH + 0.05, 0.52, mainLen - 0.1), pinkLiveryMat);
      pinkBelt.position.set(0, 1.18, bodyOffsetZ);
      car.add(pinkBelt);

      // Continuous dark panoramic tinted passenger window band (glows warmly at sunset/night!)
      const winBand = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH + 0.04, 1.05, mainLen - 1.2), this.windowMat);
      winBand.position.set(0, 2.26, bodyOffsetZ);
      car.add(winBand);

      // Subtle vertical passenger sliding door frames (3 double-doors per car)
      for (const dz of [-5.2, 0, 5.2]) {
        const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH + 0.06, 2.15, 0.08), doorSeamMat);
        doorFrame.position.set(0, 1.72, bodyOffsetZ + dz);
        car.add(doorFrame);
      }

      // Recessed door panels and individual windows on the boarding side.
      if(isMiddle && direction===1){
        for(const sign of [-1,1]){
          const door=new THREE.Mesh(new THREE.BoxGeometry(.06,2.17,.81),doorSeamMat);
          door.position.set(-1.54,1.95,sign*.43);
          const pane=new THREE.Mesh(new THREE.BoxGeometry(.045,1.02,.58),darkMaskMat);
          pane.position.set(-1.59,2.26,sign*.43);
          car.add(door,pane);
          for(let i=1;i<5;i++){
            const trim=new THREE.Mesh(new THREE.BoxGeometry(.06,1.08,.14),darkMaskMat);
            trim.position.set(-1.51,2.26,sign*(i*1.86+.1));
            car.add(trim);
          }
        }
      }
      // Roof HVAC air-conditioning units
      for (const hz of [-4.2, 4.2]) {
        const hvac = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.36, 2.8), roofMat);
        hvac.position.set(0, CAR_HEIGHT + 0.42, bodyOffsetZ + hz);
        car.add(hvac);
      }

      // Gangway flexible bellows connecting coaches
      if (isLead || isMiddle) {
        const bellow = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH - 0.55, CAR_HEIGHT - 0.85, 1.15), darkMaskMat);
        bellow.position.set(0, 1.95, CAR_LENGTH * 0.5 + 0.42);
        car.add(bellow);
      }

      // Articulated diamond pantograph on middle coach reaching OHE wire
      if (isMiddle) {
        const panto = new THREE.Group();
        panto.position.set(0, CAR_HEIGHT + 0.32, 0);
        const arm1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 1.45), skirtMat);
        arm1.rotation.x = 0.42;
        arm1.position.set(0, 0.3, -0.4);
        const arm2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 1.45), skirtMat);
        arm2.rotation.x = -0.42;
        arm2.position.set(0, 0.78, -0.4);
        const panHead = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.08, 0.24), skirtMat);
        panHead.position.set(0, 1.04, 0.05);
        panto.add(arm1, arm2, panHead);
        car.add(panto);
      }

      // Aerodynamic sloped driving cabs on Lead (-Z front) and Tail (+Z rear)
      if (isLead || isTail) {
        const endSign = isLead ? -1 : 1;
        const noseZ = endSign * (CAR_LENGTH * 0.5 - 0.72);

        // Sloped front nose shell
        const nose = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH - 0.1, CAR_HEIGHT - 0.75, 1.9), bodyMat);
        nose.position.set(0, 1.88, noseZ);
        nose.rotation.x = endSign * 0.16;
        car.add(nose);

        // Sleek black front mask + wrap-around cab windshield
        const mask = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH - 0.26, 2.25, 0.25), darkMaskMat);
        mask.position.set(0, 2.1, endSign * (CAR_LENGTH * 0.5 + 0.12));
        mask.rotation.x = endSign * 0.18;
        car.add(mask);

        // Pink nose accent chevron
        const nosePink = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH - 0.06, 0.48, 1.6), pinkLiveryMat);
        nosePink.position.set(0, 1.15, noseZ);
        car.add(nosePink);

        // Amber LED Destination display above windshield
        const led = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.34), ledMat);
        led.position.set(0, 3.04, endSign * (CAR_LENGTH * 0.5 + 0.1));
        if (isLead) led.rotation.y = Math.PI;
        car.add(led);

        // Bright LED Headlights on leading cab, Red LED Taillights on trailing cab
        const lampMat = isLead ? this.headlightMat : this.taillightMat;
        for (const lx of [-0.95, 0.95]) {
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.12), lampMat);
          lamp.position.set(lx, 1.18, endSign * (CAR_LENGTH * 0.5 + 0.24));
          car.add(lamp);

          if (isLead) {
            const halo = new THREE.Sprite(this.glowMat);
            halo.position.set(lx, 1.18, endSign * (CAR_LENGTH * 0.5 + 0.35));
            halo.scale.set(2.2, 1.4, 1);
            car.add(halo);
            headlightHalos.push(halo);
          }
        }
      }

      this.scene.add(car);
      cars.push(car);
    }

    return {
      direction,
      trackOffset,
      s: initialS,
      speed: CRUISE_SPEED * 0.7,
      dwellTimer: 0,
      lastStationIdx: -1,
      cars,
      headlightHalos,
    };
  }

  /** Syncs metro train lighting & station illumination with Day / Sunset / Rain weather */
  setWeather(mode: 'day' | 'sunset' | 'rain'): void {
    this.nightFactor = mode === 'rain' ? 1 : mode === 'sunset' ? 0.55 : 0.08;
    this.windowMat.emissiveIntensity = mode === 'rain' ? 1.55 : mode === 'sunset' ? 0.72 : 0.06;
    this.stationLightMat.emissiveIntensity = mode === 'rain' ? 2.8 : mode === 'sunset' ? 1.45 : 0.35;
    this.headlightMat.emissiveIntensity = mode === 'rain' ? 5.2 : mode === 'sunset' ? 3.8 : 2.2;
    this.taillightMat.emissiveIntensity = mode === 'rain' ? 4.4 : mode === 'sunset' ? 3.2 : 1.8;
    this.glowMat.opacity = mode === 'rain' ? 0.95 : mode === 'sunset' ? 0.72 : 0.25;
  }

  /** Animates both 3-car Pune Metro Line 3 trains with realistic station stops & smooth curve bending */
  update(dt: number): void {
    const stepDt = Math.min(0.05, Math.max(0, dt));
    const accel = 1.65;
    const decel = 1.45;
    const margin = 58;

    for (const train of this.trains) {
      // Dwell inside station platform
      if (train.dwellTimer > 0) {
        train.dwellTimer -= stepDt;
        train.speed = 0;
        continue;
      }

      // Check upcoming station in travel direction
      let targetSpeed = CRUISE_SPEED;
      let arrivedStation = -1;
      for (let i = 0; i < STATIONS.length; i++) {
        if (i === train.lastStationIdx) continue;
        const distAhead = (STATIONS[i].s - train.s) * train.direction;
        if (distAhead > -2 && distAhead < 190) {
          if (distAhead <= 1.2) {
            arrivedStation = i;
            targetSpeed = 0;
          } else {
            // Smooth braking curve v = sqrt(2 * a * d)
            targetSpeed = Math.min(targetSpeed, Math.max(1.8, Math.sqrt(2 * decel * distAhead)));
          }
        }
      }

      if (arrivedStation !== -1) {
        train.s = STATIONS[arrivedStation].s;
        train.speed = 0;
        train.dwellTimer = 3.6;
        train.lastStationIdx = arrivedStation;
      } else {
        if (train.speed < targetSpeed) {
          train.speed = Math.min(targetSpeed, train.speed + accel * stepDt);
        } else {
          train.speed = Math.max(targetSpeed, train.speed - decel * 1.4 * stepDt);
        }
        train.s += train.direction * train.speed * stepDt;

        // Clear lastStationIdx once train clears the platform
        if (train.lastStationIdx >= 0 && Math.abs(train.s - STATIONS[train.lastStationIdx].s) > 95) {
          train.lastStationIdx = -1;
        }
      }

      // Loop seamlessly along the 2 km corridor
      if (train.direction === 1 && train.s > METRO_END_S + margin) {
        train.s = METRO_START_S - margin;
        train.speed = CRUISE_SPEED * 0.85;
        train.lastStationIdx = -1;
      } else if (train.direction === -1 && train.s < METRO_START_S - margin) {
        train.s = METRO_END_S + margin;
        train.speed = CRUISE_SPEED * 0.85;
        train.lastStationIdx = -1;
      }
    }

    this.positionTrains();
  }

  private positionTrains(): void {
    const dirYawFor = (dir: 1 | -1) => (dir === 1 ? 0 : Math.PI);

    for (const train of this.trains) {
      const baseYawOffset = dirYawFor(train.direction);
      for (let i = 0; i < train.cars.length; i++) {
        // Car 0 is lead (+CAR_SPACING ahead of center), Car 1 is center (0), Car 2 is tail (-CAR_SPACING)
        const carOffset = (1 - i) * CAR_SPACING * train.direction;
        const carS = train.s + carOffset;
        const car = train.cars[i];

        // Hide individual coach cleanly outside viaduct ends
        const visible = carS >= METRO_START_S - 10 && carS <= METRO_END_S + 10;
        car.visible = visible;
        if (!visible) continue;

        const clampedS = Math.max(METRO_START_S, Math.min(METRO_END_S, carS));
        this.road.sampleAtS(clampedS, this.sample);
        car.position
          .copy(this.sample.position)
          .addScaledVector(this.sample.right, METRO_LATERAL + train.trackOffset);
        car.position.y += RAIL_TOP_Y + 0.04;
        car.rotation.order = 'YXZ';
        car.rotation.y = this.sample.yaw + baseYawOffset;
        car.rotation.x = train.direction === 1 ? this.sample.pitch : -this.sample.pitch;
        car.rotation.z = 0;
      }

      for (const halo of train.headlightHalos) {
        halo.visible = this.nightFactor > 0.2;
      }
    }
  }

  /** Returns proximity of the nearest moving metro train to the player for subtle rail audio */
  getClosestTrain(playerS: number, playerLat: number): MetroProximity | null {
    let best: MetroProximity | null = null;
    let bestDist = 110;
    for (const train of this.trains) {
      if (train.speed < 1) continue;
      // Closest point along the 60m trainset to playerS
      const halfTrain = CAR_SPACING + CAR_LENGTH * 0.5;
      const clampedS = Math.max(train.s - halfTrain, Math.min(train.s + halfTrain, playerS));
      const distS = Math.abs(clampedS - playerS);
      if (distS < bestDist) {
        bestDist = distS;
        best = {
          distS,
          speed: train.speed,
          lateralDelta: METRO_LATERAL + train.trackOffset - playerLat,
        };
      }
    }
    return best;
  }
}
