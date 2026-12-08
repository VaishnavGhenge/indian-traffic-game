import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadCurve } from './RoadCurve';
import { loadHighwayAssets, type HighwayAssets } from './HighwayAssets';
import {
  createBillboardTexture,
  createChevronSignTexture,
  createDhabaSignTexture,
  createGantrySignTexture,
  createHazardSignTexture,
  createIndianKerbTexture,
  createPuneTowerEmissiveTexture,
  createPuneTowerFacadeTexture,
  createRoadsideSignTexture,
  createRoadworkBarrierTexture,
  createTireTrackOverlayTexture,
  createTollBannerTexture,
} from './ProceduralTextures';
import { FORWARD_LANE_OFFSETS, LANE_WIDTH, MEDIAN_HALF_WIDTH, ROAD_LANDMARKS, ROAD_LENGTH } from '../types';

import {
  CLOSED_LANE, MULA_BRIDGE_START, MULA_BRIDGE_END, OUTER_ASPHALT_OFFSET, OUTER_RAIL_OFFSET, PULL_OFF_END, PULL_OFF_START,
  ROADWORK_END_S, ROADWORK_START_S, ROADWORK_TAPER_LENGTH, SERVICE_LANE_OFFSET, SERVICE_MERGE_ZONES,
  isInServiceMergeZone, leftRailOffset, roadworkClearance, roadworkConeOffset,
} from './HighwayLayout';
export const SPEED_CAM_S = 2360;

interface VegetationChunk {
  sMin: number;
  sMax: number;
  trees: THREE.InstancedMesh[];
  grass: THREE.InstancedMesh | null;
}

export class IndianHighwayWorld {
  readonly road: RoadCurve;
  readonly sunLight: THREE.DirectionalLight;
  // 5:30 PM late-afternoon Pune golden-hour western sun casting warm long shadows
  private readonly sunOffset = new THREE.Vector3(108, 34, -56);
  private readonly vegetationChunks: VegetationChunk[] = [];
  private readonly lastSunAnchor = new THREE.Vector3(99999, 99999, 99999);

  constructor(private readonly scene: THREE.Scene, private readonly renderer: THREE.WebGLRenderer) {
    this.road = new RoadCurve();

    // Warm 5:30 PM West Pune golden-hour sky & sunset haze
    this.scene.background = new THREE.Color(0xd2bfa5);
    this.scene.fog = new THREE.FogExp2(0xd2bfa5, 0.00192);

    this.sunLight = new THREE.DirectionalLight(0xffca8a, 2.95);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 210;
    const d = 38;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const hemi = new THREE.HemisphereLight(0xf6dfc2, 0x6e5c4a, 0.88);
    this.scene.add(hemi);
  }

  setShadowQuality(mapSize: number, enabled: boolean): void {
    this.sunLight.castShadow = enabled;
    if (this.sunLight.shadow.mapSize.width !== mapSize) {
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  async init(): Promise<void> {
    const [assets] = await Promise.all([loadHighwayAssets(this.renderer), this.loadSky()]);
    this.buildCarriageways(assets);
    this.buildMedianAndGuardrails(assets);
    this.buildTerrainAndHills(assets);
    this.buildStreetlightsAndMilestones();
    this.buildMedianHedgesAndRoadSigns(assets);
    this.buildDistantPylons();
    this.buildRoadsideLife(assets);
    this.buildRoadsideVegetation(assets);
    await document.fonts.load('700 54px "Noto Sans Devanagari"', 'वाकड बाणेर बालेवाडी राधा चौक मुळा नदी पुणे फूड कोर्ट म्हाळुंगे');
    this.buildLandmarks(assets);
  }

  isHittingRoadworkBarrier(s: number, lateral: number, halfWidth: number, halfLength: number): boolean {
    const edge = roadworkClearance(s, halfLength);
    return edge !== undefined && lateral + halfWidth > edge;
  }

  private async loadSky(): Promise<void> {
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const hdrTex = await new RGBELoader().loadAsync('/env/partly-cloudy.hdr');
      const envRT = pmrem.fromEquirectangular(hdrTex);
      this.scene.environment = envRT.texture;
      this.scene.background = envRT.texture;
      this.scene.backgroundBlurriness = 0.015;
      this.scene.environmentIntensity = 0.78;
      this.scene.backgroundIntensity = 0.86;
      hdrTex.dispose();
      pmrem.dispose();
    } catch (err) {
      console.warn('HDRI failed to load, using fallback sky', err);
    }
  }

  /** Keeps directional shadow frustum centered around the player car with minimal jitter */
  updateSunTarget(playerPos: THREE.Vector3): void {
    if (this.lastSunAnchor.distanceToSquared(playerPos) < 2.25) return;
    this.lastSunAnchor.copy(playerPos);
    this.sunLight.target.position.copy(playerPos);
    this.sunLight.position.copy(playerPos).add(this.sunOffset);
    this.sunLight.target.updateMatrixWorld();
  }

  /** Streams roadside vegetation chunks & shadows tightly around the player's distance along the road */
  updateVisibility(playerS: number, treeDrawDist: number, grassDrawDist: number, treeShadows: boolean): void {
    const behindTree = playerS - 45;
    const aheadTree = playerS + treeDrawDist;
    const behindGrass = playerS - 25;
    const aheadGrass = playerS + grassDrawDist;
    const shadowMin = playerS - 48;
    const shadowMax = playerS + 58;

    for (let i = 0; i < this.vegetationChunks.length; i++) {
      const chunk = this.vegetationChunks[i];
      const treeVis = chunk.sMax >= behindTree && chunk.sMin <= aheadTree;
      const castShad = treeShadows && treeVis && chunk.sMax >= shadowMin && chunk.sMin <= shadowMax;
      for (let t = 0; t < chunk.trees.length; t++) {
        const mesh = chunk.trees[t];
        mesh.visible = treeVis;
        mesh.castShadow = castShad;
      }
      if (chunk.grass) {
        chunk.grass.visible = chunk.sMax >= behindGrass && chunk.sMin <= aheadGrass;
      }
    }
  }

  /** Builds a continuous extruded ribbon along the highway centerline */
  private createRoadRibbon(
    sStart: number,
    sEnd: number,
    step: number,
    leftOffset: number | ((s: number) => number),
    rightOffset: number,
    yOffset: number,
    tileMeters: number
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

      const left = typeof leftOffset === 'number' ? leftOffset : leftOffset(s);
      pL.copy(sample.position).addScaledVector(sample.right, left);
      pL.y += yOffset;
      pR.copy(sample.position).addScaledVector(sample.right, rightOffset);
      pR.y += yOffset;

      const vIdx = i * 6;
      positions[vIdx] = pL.x;
      positions[vIdx + 1] = pL.y;
      positions[vIdx + 2] = pL.z;
      positions[vIdx + 3] = pR.x;
      positions[vIdx + 4] = pR.y;
      positions[vIdx + 5] = pR.z;

      normals[vIdx] = sample.up.x;
      normals[vIdx + 1] = sample.up.y;
      normals[vIdx + 2] = sample.up.z;
      normals[vIdx + 3] = sample.up.x;
      normals[vIdx + 4] = sample.up.y;
      normals[vIdx + 5] = sample.up.z;

      const uIdx = i * 4;
      const vCoord = s / tileMeters;
      uvs[uIdx] = left / tileMeters;
      uvs[uIdx + 1] = vCoord;
      uvs[uIdx + 2] = rightOffset / tileMeters;
      uvs[uIdx + 3] = vCoord;

      if (i < count - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  private buildCarriageways(assets: HighwayAssets): void {
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x838f9c,
      map: assets.asphalt,
      normalMap: assets.asphaltNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.94,
    });

    const carriagewayWidth = OUTER_ASPHALT_OFFSET - MEDIAN_HALF_WIDTH; // 3 lanes + shoulders
    const sStart = -60;
    const sEnd = ROAD_LENGTH + 160;

    // Forward carriageway (left side of central median)
    const fwdGeo = this.createRoadRibbon(
      sStart,
      sEnd,
      4,
      -(MEDIAN_HALF_WIDTH + carriagewayWidth),
      -MEDIAN_HALF_WIDTH,
      0,
      2.9
    );
    const fwdMesh = new THREE.Mesh(fwdGeo, roadMat);
    fwdMesh.receiveShadow = true;
    this.scene.add(fwdMesh);

    // Oncoming carriageway (right side of central median)
    const oppGeo = this.createRoadRibbon(
      sStart,
      sEnd,
      4,
      MEDIAN_HALF_WIDTH,
      MEDIAN_HALF_WIDTH + carriagewayWidth,
      0,
      2.9
    );
    const oppMesh = new THREE.Mesh(oppGeo, roadMat);
    oppMesh.receiveShadow = true;
    this.scene.add(oppMesh);

    // Dusty gravel verges outside both carriageways
    const vergeMat = new THREE.MeshStandardMaterial({
      color: 0xc4bb9f,
      map: assets.gravel,
      roughness: 0.96,
    });
    const outerStart = MEDIAN_HALF_WIDTH + carriagewayWidth;
    const leftVerge = new THREE.Mesh(
      this.createRoadRibbon(sStart, sEnd, 6, -(outerStart + 8), -outerStart + 0.1, -0.04, 3.5),
      vergeMat
    );
    leftVerge.receiveShadow = true;
    const rightVerge = new THREE.Mesh(
      this.createRoadRibbon(sStart, sEnd, 6, outerStart - 0.1, outerStart + 8, -0.04, 3.5),
      vergeMat
    );
    rightVerge.receiveShadow = true;
    this.scene.add(leftVerge, rightVerge);

    // Parallel Pune NH-48 urban service roads on both sides (interrupted across Mula River Bridge)
    const serviceMat = new THREE.MeshStandardMaterial({
      color: 0x7b848e,
      map: assets.asphalt,
      normalMap: assets.asphaltNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.95,
    });
    const svcDashMat = new THREE.MeshStandardMaterial({ color: 0xd9d8cf, roughness: 0.9 });
    const svcDashes: THREE.BufferGeometry[] = [];
    for (const [segStart, segEnd] of [[sStart, MULA_BRIDGE_START - 18], [MULA_BRIDGE_END + 18, sEnd]] as const) {
      const leftSvc = new THREE.Mesh(
        this.createRoadRibbon(segStart, segEnd, 6, -(outerStart + 8.6), -(outerStart + 0.85), -0.01, 3.0),
        serviceMat
      );
      leftSvc.receiveShadow = true;
      const rightSvc = new THREE.Mesh(
        this.createRoadRibbon(segStart, segEnd, 8, outerStart + 1.4, outerStart + 8.6, -0.02, 3.2),
        serviceMat
      );
      this.scene.add(leftSvc, rightSvc);

      // Dashed white centerline along the active left service road
      for (let s = segStart + 8; s < segEnd - 8; s += 11) {
        svcDashes.push(this.createRoadRibbon(s, Math.min(s + 3.4, segEnd), 3, SERVICE_LANE_OFFSET - 0.06, SERVICE_LANE_OFFSET + 0.06, 0.004, 1));
      }
    }

    // Smooth asphalt slip-ramp merge aprons bridging the service road directly into NH-48 Lane 0!
    for (const z of SERVICE_MERGE_ZONES) {
      const apron = new THREE.Mesh(
        this.createRoadRibbon(z.start - 10, z.end + 10, 4, -(outerStart + 5.2), -outerStart + 0.35, -0.004, 3.0),
        serviceMat
      );
      apron.receiveShadow = true;
      this.scene.add(apron);
      // Diagonal merge warning dashes along the open slip-ramp throat
      for (let s = z.start + 6; s < z.end - 6; s += 8) {
        svcDashes.push(this.createRoadRibbon(s, Math.min(s + 3.2, z.end), 2, -outerStart - 0.25, -outerStart + 0.08, 0.008, 1));
      }
    }
    if (svcDashes.length > 0) {
      const mergedSvcDash = mergeGeometries(svcDashes)!;
      svcDashes.forEach((g) => g.dispose());
      this.scene.add(new THREE.Mesh(mergedSvcDash, svcDashMat));
    }

    const pullOff = new THREE.Mesh(
      this.createRoadRibbon(PULL_OFF_START, PULL_OFF_END, 1, leftRailOffset, -OUTER_ASPHALT_OFFSET, 0, 2.5),
      new THREE.MeshStandardMaterial({ color: 0xc9bda6, map: assets.concrete, roughness: 0.9 })
    );
    pullOff.receiveShadow = true;
    this.scene.add(pullOff);

    // Subtle tire-worn wheel tracks & dusty road-edge blend (2 draw calls total)
    const wearTex = createTireTrackOverlayTexture();
    const wearMat = new THREE.MeshBasicMaterial({
      map: wearTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const buildWearOverlay = (leftOff: number, rightOff: number) => {
      const geo = this.createRoadRibbon(sStart, sEnd, 6, leftOff, rightOff, 0.004, 16);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i += 2) {
        uv.setX(i, 0);
        uv.setX(i + 1, 1);
      }
      const mesh = new THREE.Mesh(geo, wearMat);
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
    };
    buildWearOverlay(-(MEDIAN_HALF_WIDTH + carriagewayWidth), -MEDIAN_HALF_WIDTH);
    buildWearOverlay(MEDIAN_HALF_WIDTH, MEDIAN_HALF_WIDTH + carriagewayWidth);

    this.buildLaneMarkings(sStart, sEnd);
  }

  private buildLaneMarkings(start: number, end: number): void {
    const paint = new THREE.MeshStandardMaterial({ color: 0xcfcfc5, roughness: 0.9 });
    const yellowPaint = new THREE.MeshStandardMaterial({ color: 0xc69e44, roughness: 0.9 });
    const dashed: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const innerEdge = side * (MEDIAN_HALF_WIDTH + 0.3);
      const outerEdge = side * (MEDIAN_HALF_WIDTH + 3 * LANE_WIDTH + 0.12);
      for (const [offset, material] of [[innerEdge, yellowPaint], [outerEdge, paint]] as const) {
        const edge = new THREE.Mesh(
          this.createRoadRibbon(start, end, 4, offset - 0.075, offset + 0.075, 0.008, 1),
          material
        );
        edge.receiveShadow = true;
        this.scene.add(edge);
      }
      for (const lane of [1, 2]) {
        const offset = side * (MEDIAN_HALF_WIDTH + lane * LANE_WIDTH);
        for (let s = start; s < end; s += 9) {
          dashed.push(this.createRoadRibbon(s, Math.min(s + 3, end), 3, offset - 0.06, offset + 0.06, 0.009, 1));
        }
      }
    }
    const geometry = mergeGeometries(dashed)!;
    for (const dash of dashed) dash.dispose();
    const marks = new THREE.Mesh(geometry, paint);
    marks.receiveShadow = true;
    this.scene.add(marks);
  }

  private buildMedianAndGuardrails(assets: HighwayAssets): void {
    const sStart = -60;
    const sEnd = ROAD_LENGTH + 140;

    // Raised median planter top
    const medianTopMat = new THREE.MeshStandardMaterial({
      color: 0xaaa490,
      map: assets.gravel,
      roughness: 0.95,
    });
    const medianTop = new THREE.Mesh(
      this.createRoadRibbon(sStart, sEnd, 4, -MEDIAN_HALF_WIDTH, MEDIAN_HALF_WIDTH, 0.34, 10),
      medianTopMat
    );
    medianTop.receiveShadow = true;
    this.scene.add(medianTop);

    // Iconic black-and-white painted concrete Indian highway kerbs along median edges
    const kerbTex = createIndianKerbTexture();
    const kerbMat = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      map: kerbTex,
      bumpMap: assets.concrete,
      bumpScale: 0.012,
      roughness: 0.88,
      metalness: 0.05,
    });

    const buildVerticalStrip = (
      lateralOffset: number | ((s: number) => number),
      yBottom: number,
      yTop: number,
      uvMeters: number,
      mat: THREE.Material,
      segStart = sStart,
      segEnd = sEnd
    ) => {
      const step = 4;
      const count = Math.ceil((segEnd - segStart) / step) + 1;
      if (count < 2) return;
      const pos = new Float32Array(count * 2 * 3);
      const uvs = new Float32Array(count * 2 * 2);
      const idx: number[] = [];
      const p = new THREE.Vector3();

      for (let i = 0; i < count; i++) {
        const s = Math.min(segStart + i * step, segEnd);
        const sample = this.road.sampleAtS(s);
        p.copy(sample.position).addScaledVector(sample.right, typeof lateralOffset === 'number' ? lateralOffset : lateralOffset(s));

        const vi = i * 6;
        pos[vi] = p.x;
        pos[vi + 1] = p.y + yBottom;
        pos[vi + 2] = p.z;
        pos[vi + 3] = p.x;
        pos[vi + 4] = p.y + yTop;
        pos[vi + 5] = p.z;

        const ui = i * 4;
        uvs[ui] = s / uvMeters;
        uvs[ui + 1] = 0;
        uvs[ui + 2] = s / uvMeters;
        uvs[ui + 3] = 1;

        if (i < count - 1) {
          const a = i * 2;
          idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
    };

    buildVerticalStrip(-MEDIAN_HALF_WIDTH, 0, 0.35, 3.2, kerbMat);
    buildVerticalStrip(MEDIAN_HALF_WIDTH, 0, 0.35, 3.2, kerbMat);

    // Metallic W-beam highway guardrails — open cleanly at all 3 left Service-Road Slip-Ramp Merge Zones!
    const railMat = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      color: 0x999c98,
      metalness: 0.48,
      roughness: 0.52,
    });
    const outerRailOffset = OUTER_RAIL_OFFSET;
    let cursor = sStart;
    for (const z of SERVICE_MERGE_ZONES) {
      if (z.start > cursor + 4) {
        buildVerticalStrip(leftRailOffset, 0.42, 0.82, 4, railMat, cursor, z.start);
        buildVerticalStrip(leftRailOffset, 0, 0.38, 3.2, kerbMat, cursor, z.start);
      }
      cursor = z.end;
    }
    if (cursor < sEnd) {
      buildVerticalStrip(leftRailOffset, 0.42, 0.82, 4, railMat, cursor, sEnd);
      buildVerticalStrip(leftRailOffset, 0, 0.38, 3.2, kerbMat, cursor, sEnd);
    }
    buildVerticalStrip(outerRailOffset, 0.42, 0.82, 4, railMat);
    // Low concrete divider wall on outer edge of Left Service Road
    buildVerticalStrip(-(outerRailOffset + 8.6), 0, 0.55, 3.6, kerbMat, sStart, MULA_BRIDGE_START - 18);
    buildVerticalStrip(-(outerRailOffset + 8.6), 0, 0.55, 3.6, kerbMat, MULA_BRIDGE_END + 18, sEnd);

    // Guardrail posts and median reflectors
    const postGeo = new THREE.BoxGeometry(0.12, 0.9, 0.12);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x71717a, metalness: 0.65, roughness: 0.45 });
    const postCount = Math.floor((sEnd - sStart) / 8) * 2;
    const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);

    const catEyeGeo = new THREE.BoxGeometry(0.14, 0.05, 0.18);
    const catEyeMat = new THREE.MeshStandardMaterial({
      color: 0xb98722,
      roughness: 0.42,
    });
    const catCount = Math.floor((sEnd - sStart) / 14);
    const catEyes = new THREE.InstancedMesh(catEyeGeo, catEyeMat, catCount);

    const dummy = new THREE.Object3D();
    let pi = 0;
    for (let s = sStart; s < sEnd; s += 8) {
      if (pi + 1 >= postCount) break;
      const sample = this.road.sampleAtS(s);
      for (const side of [-1, 1]) {
        // Leave slip-ramp openings completely post-free so service-road traffic enters cleanly!
        if (side === -1 && isInServiceMergeZone(s)) continue;
        dummy.position.copy(sample.position).addScaledVector(sample.right, side === -1 ? leftRailOffset(s) - 0.08 : outerRailOffset + 0.08);
        dummy.position.y += 0.44;
        dummy.rotation.set(0, sample.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        posts.setMatrixAt(pi++, dummy.matrix);
      }
    }

    let ci = 0;
    for (let s = sStart; s < sEnd; s += 14) {
      if (ci >= catCount) break;
      const sample = this.road.sampleAtS(s);
      dummy.position.copy(sample.position).addScaledVector(sample.right, -MEDIAN_HALF_WIDTH - 0.18);
      dummy.position.y += 0.03;
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      catEyes.setMatrixAt(ci++, dummy.matrix);
    }

    posts.count = pi;
    catEyes.count = ci;
    this.scene.add(posts, catEyes);
  }

  private terrainHeight(x: number, z: number): number {
    const s = -z;
    const roadX = this.road.getCenterX(s);
    const roadY = this.road.getCenterY(s);
    const distance = Math.abs(x - roadX);
    const embankment = THREE.MathUtils.smoothstep(distance, 25, 82);
    const foothills = THREE.MathUtils.smoothstep(distance, 110, 390);
    const relief =
      18 * Math.sin(x * 0.01 + z * 0.0055) +
      11 * Math.cos(x * 0.019 - z * 0.01) +
      14 * Math.sin(z * 0.0038);
    // Baner-Sus-Pashan Tekdi rolling hills rising behind the West Pune skyline
    const terraced = Math.min(44, Math.max(0, relief + 18) * 1.65);
    // Carve smooth Mula River channel valley underneath the Wakad-Balewadi bridge (s = 560..760m)
    const riverDip = Math.exp(-Math.pow((s - 660) / 72, 2)) * 9.2;
    return roadY - 0.16 - 0.75 * embankment - riverDip + foothills * terraced * (1 - riverDip / 10);
  }

  private buildTerrainAndHills(assets: HighwayAssets): void {
    const terrainMat = new THREE.MeshStandardMaterial({
      map: assets.dryField,
      vertexColors: true,
      roughness: 0.98,
    });
    const groundGeo = new THREE.PlaneGeometry(1450, ROAD_LENGTH + 1100, 72, 140);
    groundGeo.rotateX(-Math.PI / 2);
    groundGeo.translate(0, 0, -ROAD_LENGTH / 2);

    const pos = groundGeo.attributes.position;
    const uv = groundGeo.attributes.uv;
    const colors = new Float32Array(pos.count * 3);
    const tint = new THREE.Color();
    const ochre = new THREE.Color(0xd8ccb0);
    const olive = new THREE.Color(0xb3bf93);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.terrainHeight(x, z));
      uv.setXY(i, x / 6.5, -z / 6.5);
      const variation = Math.sin(0.025 * x + z * 0.014) * Math.cos(z * 0.023) +
        0.32 * Math.sin(x * 0.09 - z * 0.053);
      tint.copy(ochre).lerp(olive, THREE.MathUtils.smoothstep(variation, -0.52, 0.58));
      tint.toArray(colors, i * 3);
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    groundGeo.computeVertexNormals();

    const ground = new THREE.Mesh(groundGeo, terrainMat);
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  /**
   * Authentic West Pune urban corridor: Wakad, Balewadi, Mhalunge & Baner high-rise skyline,
   * Hinjewadi glass IT towers, and Pune NH-48 roadside hoardings (instanced for 60 FPS!)
   */
  private buildRoadsideLife(assets: HighwayAssets): void {
    const dummy = new THREE.Object3D();

    const billboardSpots: Array<{ s: number; side: -1 | 1; variant: 0 | 1 | 2 }> = [
      { s: 310, side: -1, variant: 0 },
      { s: 960, side: 1, variant: 2 },
      { s: 1580, side: -1, variant: 1 },
      { s: 2220, side: 1, variant: 0 },
      { s: 2660, side: -1, variant: 1 },
    ];
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x52525b, metalness: 0.65, roughness: 0.5 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.8 });
    const boardGeo = new THREE.BoxGeometry(10.5, 5.2, 0.28);
    const poleGeo = new THREE.CylinderGeometry(0.24, 0.28, 8.2, 8);
    const texByVariant = [0, 1, 2].map((v) =>
      new THREE.MeshStandardMaterial({
        map: createBillboardTexture(v as 0 | 1 | 2),
        roughness: 0.55,
      })
    );

    for (const b of billboardSpots) {
      const sample = this.road.sampleAtS(b.s);
      const grp = new THREE.Group();
      const offset = b.side * (MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 20);
      grp.position.copy(sample.position).addScaledVector(sample.right, offset);
      grp.position.y = this.terrainHeight(grp.position.x, grp.position.z) - 0.3;
      grp.rotation.y = sample.yaw + (b.side === -1 ? 0.24 : -0.24);

      for (const px of [-3.6, 3.6]) {
        const pole = new THREE.Mesh(poleGeo, steelMat);
        pole.position.set(px, 4.1, 0);
        grp.add(pole);
      }
      const panel = new THREE.Mesh(boardGeo, [
        backMat,
        backMat,
        backMat,
        backMat,
        texByVariant[b.variant],
        backMat,
      ]);
      panel.position.set(0, 7.2, 0.2);
      grp.add(panel);
      grp.matrixAutoUpdate = false;
      grp.updateMatrix();
      this.scene.add(grp);
    }

    // West Pune High-Rise Residential Towers (Wakad, Balewadi, Baner) & IT Glass Towers (Hinjewadi/Baner)
    const resTex = createPuneTowerFacadeTexture('residential');
    resTex.repeat.set(1, 2);
    const resEmissive = createPuneTowerEmissiveTexture('residential');
    resEmissive.repeat.set(1, 2);

    const itTex = createPuneTowerFacadeTexture('it_glass');
    itTex.repeat.set(1, 2);
    const itEmissive = createPuneTowerEmissiveTexture('it_glass');
    itEmissive.repeat.set(1, 2);

    const resMat = new THREE.MeshStandardMaterial({
      map: resTex,
      emissive: 0xffc870,
      emissiveMap: resEmissive,
      emissiveIntensity: 0.45,
      roughness: 0.72,
      metalness: 0.1,
    });
    const itMat = new THREE.MeshStandardMaterial({
      map: itTex,
      emissive: 0xffd088,
      emissiveMap: itEmissive,
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.68,
      envMapIntensity: 1.6,
    });
    const roofCapMat = new THREE.MeshStandardMaterial({ color: 0x475569, map: assets.concrete, roughness: 0.85 });
    const podiumMat = new THREE.MeshStandardMaterial({ color: 0x52525b, map: assets.concrete, roughness: 0.82, metalness: 0.08 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.15 });

    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    const capGeo = new THREE.BoxGeometry(1.04, 1.1, 1.04);
    const bulkheadGeo = new THREE.BoxGeometry(0.36, 2.8, 0.34);
    const podiumGeo = new THREE.BoxGeometry(1.12, 4.4, 1.12);
    const tankGeo = new THREE.CylinderGeometry(0.95, 0.95, 1.75, 10);

    let seed = 4812;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    interface TowerSlot {
      x: number;
      y: number;
      z: number;
      w: number;
      h: number;
      d: number;
      yaw: number;
      tint: number;
    }
    const resTowers: TowerSlot[] = [];
    const itTowers: TowerSlot[] = [];
    const resTints = [0xf2eadf, 0xe8dfd1, 0xd8d3cb, 0xead8c8, 0xd6dce2];
    const itTints = [0xcbe0f2, 0xb8d4e8, 0xdbe9f4, 0xa8c6dd];

    for (let s = 40; s < ROAD_LENGTH - 60; s += 54) {
      if (s > MULA_BRIDGE_START - 60 && s < MULA_BRIDGE_END + 65) continue;

      for (const side of [-1, 1] as const) {
        if (side === 1 && s > 1320 && s < 1640) continue;
        if (side === -1 && s > 1680 && s < 1850) continue;
        if (side === 1 && s > 2820 && s < 3080) continue;

        const sample = this.road.sampleAtS(s);
        const rowCount = rand() < 0.65 ? 2 : 1;
        for (let r = 0; r < rowCount; r++) {
          const latDist = side * (36 + r * 34 + rand() * 18);
          const pos = sample.position.clone().addScaledVector(sample.right, latDist);
          const gy = this.terrainHeight(pos.x, pos.z) - 1.5;
          const w = 13 + rand() * 11;
          const d = 14 + rand() * 12;
          const h = (r === 0 ? 18 : 28) + rand() * 28;
          const isIT = (side === 1 && s < 480) || (s > 1900 && rand() < 0.42) || rand() < 0.25;
          const slot: TowerSlot = {
            x: pos.x,
            y: gy + h * 0.5,
            z: pos.z,
            w,
            h,
            d,
            yaw: sample.yaw + (rand() - 0.5) * 0.14,
            tint: isIT
              ? itTints[Math.floor(rand() * itTints.length)]
              : resTints[Math.floor(rand() * resTints.length)],
          };
          if (isIT) itTowers.push(slot);
          else resTowers.push(slot);
        }
      }
    }

    const buildTowerBatch = (slots: TowerSlot[], mat: THREE.Material, addSintexTanks: boolean) => {
      if (!slots.length) return;
      const bodies = new THREE.InstancedMesh(towerGeo, mat, slots.length);
      const podiums = new THREE.InstancedMesh(podiumGeo, podiumMat, slots.length);
      const caps = new THREE.InstancedMesh(capGeo, roofCapMat, slots.length);
      const bulkheads = new THREE.InstancedMesh(bulkheadGeo, roofCapMat, slots.length);
      const tanks = addSintexTanks ? new THREE.InstancedMesh(tankGeo, tankMat, slots.length) : null;
      const c = new THREE.Color();
      slots.forEach((t, i) => {
        // Main tower shaft
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.yaw, 0);
        dummy.scale.set(t.w, t.h, t.d);
        dummy.updateMatrix();
        bodies.setMatrixAt(i, dummy.matrix);
        c.setHex(t.tint);
        bodies.setColorAt(i, c);

        // Wider commercial/stilt podium base so towers look grounded
        dummy.position.set(t.x, t.y - t.h * 0.5 + 2.1, t.z);
        dummy.scale.set(t.w, 1, t.d);
        dummy.updateMatrix();
        podiums.setMatrixAt(i, dummy.matrix);

        // Parapet roof rim
        dummy.position.set(t.x, t.y + t.h * 0.5 + 0.45, t.z);
        dummy.scale.set(t.w, 1, t.d);
        dummy.updateMatrix();
        caps.setMatrixAt(i, dummy.matrix);

        // Off-center rooftop elevator bulkhead / penthouse
        const bx = (i % 2 === 0 ? 1 : -1) * t.w * 0.16;
        const bz = (i % 3 === 0 ? 1 : -1) * t.d * 0.14;
        dummy.position.set(t.x + bx, t.y + t.h * 0.5 + 2.1, t.z + bz);
        dummy.scale.set(t.w, 1, t.d);
        dummy.updateMatrix();
        bulkheads.setMatrixAt(i, dummy.matrix);

        // Iconic Pune rooftop water tank on residential buildings
        if (tanks) {
          dummy.position.set(t.x - bx * 1.1, t.y + t.h * 0.5 + 1.65, t.z - bz);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          tanks.setMatrixAt(i, dummy.matrix);
        }
      });
      for (const m of [bodies, podiums, caps, bulkheads]) {
        m.matrixAutoUpdate = false;
        m.computeBoundingSphere();
      }
      this.scene.add(bodies, podiums, caps, bulkheads);
      if (tanks) {
        tanks.matrixAutoUpdate = false;
        tanks.computeBoundingSphere();
        this.scene.add(tanks);
      }
    };

    buildTowerBatch(resTowers, resMat, true);
    buildTowerBatch(itTowers, itMat, false);

    // Distant Baner / Sahyadri Western Ghats hill ridge silhouette in the far fog (1 draw call!)
    const ridgeGeo = new THREE.CylinderGeometry(720, 760, 95, 72, 1, true);
    const rPos = ridgeGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const y = rPos.getY(i);
      if (y > 0) {
        const ang = Math.atan2(rPos.getZ(i), rPos.getX(i));
        const undul = Math.sin(ang * 5) * 24 + Math.cos(ang * 11 + 1.2) * 14 + Math.sin(ang * 17) * 7;
        rPos.setY(i, y + undul);
      }
    }
    ridgeGeo.computeVertexNormals();
    const ridgeMat = new THREE.MeshStandardMaterial({
      color: 0x8d8276,
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.BackSide,
    });
    const ridge = new THREE.Mesh(ridgeGeo, ridgeMat);
    ridge.position.set(0, 12, -ROAD_LENGTH * 0.5);
    ridge.matrixAutoUpdate = false;
    ridge.updateMatrix();
    this.scene.add(ridge);
  }

  private buildStreetlightsAndMilestones(): void {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.7, roughness: 0.35 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d6,
      emissive: 0xffcc70,
      emissiveIntensity: 2.0,
      roughness: 0.25,
    });

    const poleSpacing = 52;
    const poleCount = Math.floor((ROAD_LENGTH - 80) / poleSpacing);
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 9.2, 8);
    const armGeo = new THREE.BoxGeometry(3.4, 0.12, 0.12);
    const lampGeo = new THREE.BoxGeometry(0.55, 0.14, 0.28);

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, poleCount);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, poleCount);
    const lamps = new THREE.InstancedMesh(lampGeo, bulbMat, poleCount * 2);

    const dummy = new THREE.Object3D();
    let idx = 0;
    let li = 0;
    for (let s = 40; s < ROAD_LENGTH - 80 && idx < poleCount; s += poleSpacing) {
      const sample = this.road.sampleAtS(s);
      dummy.position.copy(sample.position);
      dummy.position.y += 4.6;
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      dummy.position.copy(sample.position);
      dummy.position.y += 9.1;
      dummy.updateMatrix();
      arms.setMatrixAt(idx, dummy.matrix);

      for (const side of [-1.6, 1.6]) {
        dummy.position.copy(sample.position).addScaledVector(sample.right, side);
        dummy.position.y += 8.95;
        dummy.updateMatrix();
        lamps.setMatrixAt(li++, dummy.matrix);
      }
      idx++;
    }
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    this.scene.add(poles, arms, lamps);

    // Classic Indian NHAI yellow-and-white km milestones along the left shoulder every 200m (instanced: 2 draw calls)
    const stoneBaseMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.7 });
    const stoneTopMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 });
    const baseGeo = new THREE.BoxGeometry(0.45, 0.7, 0.25);
    const topGeo = new THREE.BoxGeometry(0.45, 0.28, 0.26);


    const milestoneCount = Math.floor((ROAD_LENGTH - 100 - 200) / 200) + 1;
    const stoneBases = new THREE.InstancedMesh(baseGeo, stoneBaseMat, milestoneCount);
    const stoneTops = new THREE.InstancedMesh(topGeo, stoneTopMat, milestoneCount);
    let mi = 0;
    for (let s = 200; s < ROAD_LENGTH - 100 && mi < milestoneCount; s += 200) {
      const sample = this.road.sampleAtS(s);
      dummy.position.copy(sample.position).addScaledVector(sample.right, leftRailOffset(s) - 0.85);
      dummy.position.y += 0.35;
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stoneBases.setMatrixAt(mi, dummy.matrix);

      dummy.position.y += 0.49;
      dummy.updateMatrix();
      stoneTops.setMatrixAt(mi, dummy.matrix);
      mi++;
    }
    stoneBases.count = mi;
    stoneTops.count = mi;
    stoneBases.matrixAutoUpdate = false;
    stoneTops.matrixAutoUpdate = false;
    this.scene.add(stoneBases, stoneTops);
  }

  /**
   * Iconic Indian expressway median greenery (using real photorealistic foliage geometry!),
   * yellow-black curve chevrons, and NHAI roadside signs.
   */
  private buildMedianHedgesAndRoadSigns(assets: HighwayAssets): void {
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    // 1. Photorealistic divider foliage using the real loaded grass & broadleaf shrub meshes (zero cartoon spheres!)
    const shrubSource = assets.broadleaf[0];
    shrubSource.updateMatrixWorld(true);
    const sBounds = new THREE.Box3().setFromObject(shrubSource);
    const sCenter = sBounds.getCenter(new THREE.Vector3());
    let leafMesh: THREE.Mesh | null = null;
    shrubSource.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        // Pick the mesh with largest geometry / foliage material (skip trunk if multiple)
        if (!leafMesh || o.geometry.attributes.position.count > leafMesh.geometry.attributes.position.count) {
          leafMesh = o;
        }
      }
    });

    if (leafMesh) {
      const m = leafMesh as THREE.Mesh;
      const shrubGeo = m.geometry.clone().applyMatrix4(m.matrixWorld);
      shrubGeo.translate(-sCenter.x, -sBounds.min.y, -sCenter.z);

      let seed = 3141;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };

      // Chunk median shrubs into the existing 75m vegetationChunks? Even cleaner: create 150m chunks
      // so distant median foliage is streamed cleanly with zero perf hit!
      for (let start = 0; start < ROAD_LENGTH - 55; start += 150) {
        const end = Math.min(start + 150, ROAD_LENGTH - 55);
        const matrices: THREE.Matrix4[] = [];
        const tints: THREE.Color[] = [];

        for (let s = start + 14; s < end; s += 11 + rand() * 5) {
          if (Math.abs(s - 890) < 10) continue;
          const sample = this.road.sampleAtS(s);
          const latJitter = (rand() - 0.5) * 0.55;
          dummy.position.copy(sample.position).addScaledVector(sample.right, latJitter);
          // Sink trunk base slightly into the concrete median so lush leafy branches sit at divider height
          dummy.position.y += 0.08;
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          const sc = 0.16 + rand() * 0.07;
          dummy.scale.set(sc * 1.15, sc * 0.9, sc * 1.25);
          dummy.updateMatrix();
          matrices.push(dummy.matrix.clone());
          tint.setScalar(0.75 + rand() * 0.25);
          tints.push(tint.clone());
        }

        if (matrices.length > 0) {
          const inst = new THREE.InstancedMesh(shrubGeo, m.material, matrices.length);
          matrices.forEach((mat, i) => {
            inst.setMatrixAt(i, mat);
            inst.setColorAt(i, tints[i]);
          });
          inst.castShadow = false;
          inst.receiveShadow = false;
          inst.matrixAutoUpdate = false;
          inst.computeBoundingSphere();
          this.scene.add(inst);
          this.vegetationChunks.push({
            sMin: start,
            sMax: end,
            trees: [inst],
            grass: null,
          });
        }
      }
    }

    // 1b. NHAI Green Anti-Glare Paddles + Reflective Cat's-Eye Road Studs + Pune Bougainvillea Blooms (3 instanced draw calls total!)
    const paddleGeo = new THREE.BoxGeometry(0.06, 0.78, 0.22);
    const paddleMat = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.55, metalness: 0.1 });
    const paddleStep = 6.0;
    const paddleCount = Math.floor((ROAD_LENGTH - 60) / paddleStep);
    const paddles = new THREE.InstancedMesh(paddleGeo, paddleMat, paddleCount);
    let pi = 0;
    for (let s = 25; s < ROAD_LENGTH - 35 && pi < paddleCount; s += paddleStep) {
      if (Math.abs(s - 890) < 10) continue;
      const sample = this.road.sampleAtS(s);
      dummy.position.copy(sample.position);
      dummy.position.y += 0.82;
      dummy.rotation.set(0, sample.yaw + 0.32, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      paddles.setMatrixAt(pi++, dummy.matrix);
    }
    paddles.count = pi;
    paddles.matrixAutoUpdate = false;
    paddles.computeBoundingSphere();
    this.scene.add(paddles);

    // Reflective amber/red cat's-eye studs along median edges (massive speed feel, 1 draw call!)
    const studGeo = new THREE.BoxGeometry(0.14, 0.045, 0.14);
    const studMat = new THREE.MeshBasicMaterial({ color: 0xffc83d });
    const studStep = 14;
    const studCount = Math.floor((ROAD_LENGTH - 40) / studStep) * 2;
    const studs = new THREE.InstancedMesh(studGeo, studMat, studCount);
    let si = 0;
    for (let s = 20; s < ROAD_LENGTH - 20 && si + 1 < studCount; s += studStep) {
      const sample = this.road.sampleAtS(s);
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      for (const offset of [-(MEDIAN_HALF_WIDTH + 0.18), -OUTER_ASPHALT_OFFSET + 0.35]) {
        dummy.position.copy(sample.position).addScaledVector(sample.right, offset);
        dummy.position.y += 0.025;
        dummy.updateMatrix();
        studs.setMatrixAt(si++, dummy.matrix);
      }
    }
    studs.count = si;
    studs.matrixAutoUpdate = false;
    studs.computeBoundingSphere();
    this.scene.add(studs);

    // 2. Yellow-and-black reflective curve chevron signs (>>>) along sweeping bends
    const chevTex = createChevronSignTexture();
    const chevMat = new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.4, metalness: 0.1 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.45 });
    const chevBoardGeo = new THREE.BoxGeometry(0.9, 0.9, 0.06);
    const chevPostGeo = new THREE.CylinderGeometry(0.05, 0.06, 1.85, 6);

    const chevPlacements: Array<{ s: number; side: number }> = [];
    for (let s = 260; s < ROAD_LENGTH - 220; s += 38) {
      // Measure curvature via second derivative of road centerline X(s)
      const xPrev = this.road.getCenterX(s - 10);
      const xCurr = this.road.getCenterX(s);
      const xNext = this.road.getCenterX(s + 10);
      const curv = xNext - 2 * xCurr + xPrev;
      if (Math.abs(curv) > 0.14) {
        // Place chevron on the outer edge of the curve
        chevPlacements.push({ s, side: curv > 0 ? -1 : 1 });
      }
    }

    if (chevPlacements.length > 0) {
      const boards = new THREE.InstancedMesh(chevBoardGeo, chevMat, chevPlacements.length);
      const posts = new THREE.InstancedMesh(chevPostGeo, postMat, chevPlacements.length);
      const outerOff = MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 2.85;
      chevPlacements.forEach(({ s, side }, i) => {
        const sample = this.road.sampleAtS(s);
        dummy.position.copy(sample.position).addScaledVector(sample.right, side * outerOff);
        dummy.position.y += 0.92;
        dummy.rotation.set(0, sample.yaw + (side === -1 ? 0.15 : -0.15), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        posts.setMatrixAt(i, dummy.matrix);

        dummy.position.y += 0.85;
        dummy.scale.set(side === -1 ? 1 : -1, 1, 1);
        dummy.updateMatrix();
        boards.setMatrixAt(i, dummy.matrix);
      });
      boards.matrixAutoUpdate = false;
      posts.matrixAutoUpdate = false;
      this.scene.add(boards, posts);
    }

    // 3. Authentic NHAI roadside signboards placed strictly outside slip-ramp merge openings!
    const signKinds: Array<{ s: number; kind: 'speed100' | 'curve' | 'no_parking' }> = [
      { s: 155, kind: 'speed100' },
      { s: 820, kind: 'curve' },
      { s: 1255, kind: 'no_parking' },
      { s: 1620, kind: 'speed100' },
      { s: 2540, kind: 'curve' },
    ];
    const texCache = new Map<string, THREE.MeshStandardMaterial>();
    const signBoardGeo = new THREE.BoxGeometry(1.15, 1.45, 0.06);
    const signPostGeo = new THREE.CylinderGeometry(0.055, 0.065, 2.5, 6);
    const backMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.6 });
    const leftSignOffset = -(MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 3.4);

    for (const item of signKinds) {
      let mat = texCache.get(item.kind);
      if (!mat) {
        mat = new THREE.MeshStandardMaterial({
          map: createRoadsideSignTexture(item.kind),
          roughness: 0.38,
        });
        texCache.set(item.kind, mat);
      }
      const sample = this.road.sampleAtS(item.s);
      const grp = new THREE.Group();
      grp.position.copy(sample.position).addScaledVector(sample.right, leftSignOffset);
      grp.rotation.y = sample.yaw;
      const post = new THREE.Mesh(signPostGeo, postMat);
      post.position.y = 1.25;
      const board = new THREE.Mesh(signBoardGeo, [backMat, backMat, backMat, backMat, mat, backMat]);
      board.position.y = 2.55;
      grp.add(post, board);
      grp.matrixAutoUpdate = false;
      grp.updateMatrix();
      this.scene.add(grp);
    }
  }

  /**
   * Distant Indian high-voltage transmission pylons marching across the Sahyadri hills (1 draw call!)
   */
  private buildDistantPylons(): void {
    const parts: THREE.BufferGeometry[] = [];
    // Tapered central lattice tower legs & cross-arms merged into one clean low-poly geometry
    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0) => {
      const g = new THREE.BoxGeometry(w, h, d);
      if (rz !== 0) g.rotateZ(rz);
      g.translate(x, y, z);
      parts.push(g);
    };
    // Four slanted legs
    addBox(0.32, 26, 0.32, -1.6, 13, 0, -0.09);
    addBox(0.32, 26, 0.32, 1.6, 13, 0, 0.09);
    // Horizontal bracing
    addBox(4.8, 0.25, 0.25, 0, 6, 0);
    addBox(3.6, 0.25, 0.25, 0, 12, 0);
    addBox(2.4, 0.25, 0.25, 0, 18, 0);
    // High-voltage cross-arms
    addBox(11.5, 0.32, 0.32, 0, 19.5, 0);
    addBox(9.2, 0.32, 0.32, 0, 23.5, 0);
    addBox(0.28, 3.2, 0.28, 0, 26.8, 0);

    const pylonGeo = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      metalness: 0.65,
      roughness: 0.55,
    });

    const placements: Array<{ s: number; offset: number }> = [];
    for (let s = 180; s < ROAD_LENGTH - 120; s += 260) {
      placements.push({ s, offset: -118 - ((s * 17) % 45) });
      placements.push({ s: s + 130, offset: 125 + ((s * 13) % 55) });
    }

    const inst = new THREE.InstancedMesh(pylonGeo, pylonMat, placements.length);
    const dummy = new THREE.Object3D();
    placements.forEach(({ s, offset }, i) => {
      const pos = this.road.getWorldPosition(s, offset, 0, dummy.position);
      pos.y = this.terrainHeight(pos.x, pos.z) - 0.5;
      dummy.rotation.set(0, 0.25, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.matrixAutoUpdate = false;
    inst.computeBoundingSphere();
    this.scene.add(inst);
  }

  private buildRoadsideVegetation(assets: HighwayAssets): void {
    let seed = 9001;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const treeModels = assets.broadleaf.map((model) => {
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const center = bounds.getCenter(new THREE.Vector3());
      const meshes: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }[] = [];
      model.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
        geometry.translate(-center.x, -bounds.min.y, -center.z);
        meshes.push({ geometry, material: object.material });
      });
      return meshes;
    });
    const grassTuft = assets.grass.getObjectByName('grass_bermuda_01_seedling_b') as THREE.Mesh;
    grassTuft.geometry.computeBoundingBox();
    const grassBounds = grassTuft.geometry.boundingBox!;
    const grassCenter = grassBounds.getCenter(new THREE.Vector3());
    const grassGeometry = grassTuft.geometry.clone().translate(-grassCenter.x, -grassBounds.min.y, -grassCenter.z);

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const place = (s: number, offset: number, scale: number, baseY?: number) => {
      this.road.getWorldPosition(s, offset, 0, dummy.position);
      dummy.position.y = baseY ?? this.terrainHeight(dummy.position.x, dummy.position.z) - 0.1;
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(scale * (0.9 + rand() * 0.2), scale, scale);
      dummy.updateMatrix();
      tint.setScalar(0.72 + rand() * 0.28);
      return { matrix: dummy.matrix.clone(), tint: tint.clone() };
    };
    type PlantPlacement = ReturnType<typeof place>;
    const addInstances = (
      mesh: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] },
      placements: PlantPlacement[],
      castsShadow: boolean
    ): THREE.InstancedMesh | null => {
      if (!placements.length) return null;
      const instances = new THREE.InstancedMesh(mesh.geometry, mesh.material, placements.length);
      placements.forEach(({ matrix, tint }, i) => {
        instances.setMatrixAt(i, matrix);
        instances.setColorAt(i, tint);
      });
      instances.castShadow = castsShadow;
      instances.receiveShadow = false;
      instances.matrixAutoUpdate = false;
      instances.computeBoundingSphere();
      this.scene.add(instances);
      return instances;
    };

    // Use 75m micro-chunks so only the trees/grass immediately ahead are rendered
    for (let start = 0; start < ROAD_LENGTH - 75; start += 75) {
      const end = Math.min(start + 75, ROAD_LENGTH - 75);
      const trees: [PlantPlacement[], PlantPlacement[]] = [[], []];
      const grass: PlantPlacement[] = [];

      for (let s = start + rand() * 18; s < end; s += 30 + rand() * 22) {
        if ((s > MULA_BRIDGE_START - 20 && s < MULA_BRIDGE_END + 20) || (s > 1680 && s < 1840) || (s > 1980 && s < 2070)) continue;
        const side = rand() < 0.5 ? -1 : 1;
        const species = rand() < 0.48 ? 0 : 1;
        for (let i = 0, clusterSize = 1 + Math.floor(rand() * 2); i < clusterSize; i++) {
          const along = s + rand() * 12;
          trees[species].push(place(along, side * (24 + rand() * 16), 0.52 + rand() * 0.42));
        }
      }

      for (let s = start; s < end; s += 4.2 + rand() * 4.0) {
        for (const side of [-1, 1]) {
          if (rand() < 0.32 || (side === -1 && s > PULL_OFF_START && s < PULL_OFF_END)) continue;
          const offset = 15.4 + rand() * 4.8;
          grass.push(place(s, side * offset, 1.5 + rand() * 2.5, this.road.getCenterY(s) - 0.05));
        }
        if (rand() < 0.35) {
          grass.push(place(s, (rand() - 0.5) * 2.25, 1.3 + rand() * 1.7, this.road.getCenterY(s) + 0.33));
        }
      }

      const chunkTrees: THREE.InstancedMesh[] = [];
      treeModels.forEach((parts, species) => {
        parts.forEach((mesh) => {
          const inst = addInstances(mesh, trees[species], false);
          if (inst) chunkTrees.push(inst);
        });
      });
      const chunkGrass = addInstances({ geometry: grassGeometry, material: grassTuft.material }, grass, false);
      this.vegetationChunks.push({
        sMin: start,
        sMax: end,
        trees: chunkTrees,
        grass: chunkGrass,
      });
    }
  }

  /** Authentic Pune NH-48 Wakad → Mula Bridge → Balewadi → Baner Radha Chowk landmarks */
  private buildLandmarks(assets: HighwayAssets): void {
    // 1. Overhead NH-48 Pune Devanagari Gantries
    this.buildGantry(115, 'NH-48', 'वाकड   •   बाणेर', 'WAKAD FLYOVER  |  RADHA CHOWK  3.1 KM', 'MULA BRIDGE AHEAD  ·  KEEP LEFT');
    this.buildGantry(MULA_BRIDGE_START - 12, 'NH-48', 'मुळा नदी पूल', 'MULA RIVER BRIDGE  |  PCMC → PUNE CITY', 'MERGE CAREFULLY');
    this.buildGantry(930, 'NH-48', 'बालेवाडी   •   बाणेर', 'BALEWADI STADIUM  550 M  |  METRO LINE 3', 'RIGHT LANE WORK AHEAD');
    this.buildGantry(ROAD_LANDMARKS.balewadiPhata + 95, 'NH-48', 'बालेवाडी फाटा  •  बाणेर', 'BALEWADI PHATA  |  RADHA CHOWK  1.1 KM', 'SPEED CAMERA AHEAD  ·  LIMIT 100');
    this.buildGantry(ROAD_LANDMARKS.radhaChowk - 330, 'NH-48', 'राधा चौक  ३३० मी.', 'RADHA CHOWK  330 M  |  HOTEL ORCHID', 'BANER / BALEWADI HIGH ST ↙');

    // 2. Mula River Bridge (Wakad–Balewadi crossing with river water, piers & concrete parapets)
    this.buildMulaRiverBridge(assets.concrete);

    // 3. Elevated Pune Metro Line 3 (Hinjewadi–Shivajinagar) Viaduct & Balewadi Station
    this.buildPuneMetroLine3(assets.concrete);

    // 4. PMRDA Metro Line 3 Barricade Squeeze closing Lane 2 at s = 1320..1460m
    this.buildRoadworkChicane();

    // 5. Shree Shiv Chhatrapati Sports Complex (Balewadi Stadium) on Right (West)
    this.buildBalewadiStadium(ROAD_LANDMARKS.metroZone, assets.concrete);

    // 6. Balewadi Phata Highway Food Court & Fuel Bunk on Left
    this.buildRoadsideDhaba((PULL_OFF_START + PULL_OFF_END) / 2, assets);

    // 7. Balewadi Phata Overpass Bridge
    this.buildOverpassBridge(ROAD_LANDMARKS.balewadiPhata, assets.concrete);

    // 8. Pune Traffic Police Speed Camera Portal
    this.buildSpeedCameraZone();

    // 9. The Orchid Hotel Pune landmark on Right approaching Radha Chowk
    this.buildHotelOrchid(2950, assets.concrete);

    // 10. Baner · Radha Chowk Finish Interchange Portal
    this.buildRadhaChowkFinish(ROAD_LANDMARKS.radhaChowk, assets.concrete);
  }

  private buildOverpassBridge(s: number, concrete: THREE.Texture): void {
    const sample = this.road.sampleAtS(s);
    const group = new THREE.Group();
    group.position.copy(sample.position);
    group.rotation.y = sample.yaw;
    const concreteMat = new THREE.MeshStandardMaterial({ map: concrete, bumpMap: concrete, bumpScale: 0.015, roughness: 0.9 });
    const darkConcrete = new THREE.MeshStandardMaterial({ color: 0xb2a89b, map: concrete, roughness: 0.92 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(46, 1.5, 11), concreteMat);
    deck.position.set(0, 7.5, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    for (const pz of [-5.2, 5.2]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(46, 1.1, 0.5), darkConcrete);
      wall.position.set(0, 8.8, pz);
      group.add(wall);
    }
    const pierGeo = new THREE.CylinderGeometry(0.75, 0.85, 7.2, 10);
    for (const px of [-17.5, 0, 17.5]) {
      for (const pz of [-3.2, 3.2]) {
        const pier = new THREE.Mesh(pierGeo, darkConcrete);
        pier.position.set(px, 3.6, pz);
        group.add(pier);
      }
    }
    group.add(deck);
    this.scene.add(group);
  }

  /** Mula River Bridge (Wakad-Balewadi) with shimmering river channel below & concrete parapets */
  private buildMulaRiverBridge(concrete: THREE.Texture): void {
    const midSample = this.road.sampleAtS(ROAD_LANDMARKS.mulaBridge);
    const group = new THREE.Group();

    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x264b59,
      roughness: 0.16,
      metalness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.5,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(520, 155), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(midSample.position.x, midSample.position.y - 6.8, midSample.position.z);
    group.add(water);

    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0xc2b9ab,
      map: concrete,
      roughness: 0.88,
    });
    const pierGeo = new THREE.CylinderGeometry(0.95, 1.1, 10.5, 10);
    const wallGeo = new THREE.BoxGeometry(0.42, 1.15, 11.2);
    const spanCount = Math.floor((MULA_BRIDGE_END - MULA_BRIDGE_START) / 11) + 1;
    const walls = new THREE.InstancedMesh(wallGeo, concreteMat, spanCount * 2);
    const piers = new THREE.InstancedMesh(pierGeo, concreteMat, Math.ceil(spanCount / 2) * 3);
    const dummy = new THREE.Object3D();

    let wi = 0;
    let pi = 0;
    for (let s = MULA_BRIDGE_START; s <= MULA_BRIDGE_END; s += 11) {
      const sample = this.road.sampleAtS(s);
      for (const side of [-1, 1] as const) {
        if (wi < spanCount * 2) {
          dummy.position.copy(sample.position).addScaledVector(sample.right, side * (OUTER_ASPHALT_OFFSET + 0.35));
          dummy.position.y += 0.58;
          dummy.rotation.set(sample.pitch, sample.yaw, 0, 'YXZ');
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          walls.setMatrixAt(wi++, dummy.matrix);
        }
      }
      if ((s - MULA_BRIDGE_START) % 22 === 0) {
        for (const px of [-14.2, 0, 14.2]) {
          if (pi < piers.count) {
            dummy.position.copy(sample.position).addScaledVector(sample.right, px);
            dummy.position.y -= 5.2;
            dummy.rotation.set(0, sample.yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            piers.setMatrixAt(pi++, dummy.matrix);
          }
        }
      }
    }
    walls.count = wi;
    piers.count = pi;
    walls.matrixAutoUpdate = false;
    piers.matrixAutoUpdate = false;
    group.add(walls, piers);
    this.scene.add(group);
  }

  /** Iconic Pune Metro Line 3 (Puneri Metro) elevated concrete viaduct & Balewadi Stadium station */
  private buildPuneMetroLine3(concrete: THREE.Texture): void {
    const startS = 980;
    const endS = 2240;
    const lateral = OUTER_ASPHALT_OFFSET + 11.5;
    const deckH = 10.6;

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc5bfb6, map: concrete, roughness: 0.88 });
    const pinkAccentMat = new THREE.MeshStandardMaterial({ color: 0xd9468f, roughness: 0.45, metalness: 0.15 });

    const pierStep = 34;
    const pierCount = Math.floor((endS - startS) / pierStep) + 1;
    const shaftGeo = new THREE.BoxGeometry(1.75, deckH, 1.75);
    const capGeo = new THREE.BoxGeometry(7.2, 1.25, 2.2);
    const shafts = new THREE.InstancedMesh(shaftGeo, concreteMat, pierCount);
    const caps = new THREE.InstancedMesh(capGeo, concreteMat, pierCount);
    const dummy = new THREE.Object3D();

    let pi = 0;
    for (let s = startS; s <= endS && pi < pierCount; s += pierStep) {
      const sample = this.road.sampleAtS(s);
      dummy.position.copy(sample.position).addScaledVector(sample.right, lateral);
      dummy.position.y += deckH * 0.5 - 0.5;
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      shafts.setMatrixAt(pi, dummy.matrix);

      dummy.position.y = sample.position.y + deckH - 0.4;
      dummy.updateMatrix();
      caps.setMatrixAt(pi, dummy.matrix);
      pi++;
    }
    shafts.count = pi;
    caps.count = pi;
    shafts.matrixAutoUpdate = false;
    caps.matrixAutoUpdate = false;
    this.scene.add(shafts, caps);

    const deckGeo = this.createRoadRibbon(startS, endS, 14, lateral - 3.8, lateral + 3.8, deckH + 0.45, 16);
    this.scene.add(new THREE.Mesh(deckGeo, concreteMat));

    const fasciaParts: THREE.BufferGeometry[] = [];
    for (let s = startS; s < endS; s += 28) {
      const sample = this.road.sampleAtS(s + 14);
      const seg = new THREE.BoxGeometry(0.4, 1.35, 28.4);
      seg.rotateY(sample.yaw);
      const p = sample.position.clone().addScaledVector(sample.right, lateral - 3.7);
      seg.translate(p.x, p.y + deckH + 0.9, p.z);
      fasciaParts.push(seg);
    }
    const fasciaGeo = mergeGeometries(fasciaParts)!;
    fasciaParts.forEach((g) => g.dispose());
    this.scene.add(new THREE.Mesh(fasciaGeo, pinkAccentMat));

    // Balewadi Stadium Elevated Metro Station Canopy at s = 1520m
    const stSample = this.road.sampleAtS(1520);
    const stGroup = new THREE.Group();
    stGroup.position.copy(stSample.position).addScaledVector(stSample.right, lateral);
    stGroup.rotation.y = stSample.yaw;

    const stWallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.25 });
    const stRoofMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.35, metalness: 0.45 });
    const concourse = new THREE.Mesh(new THREE.BoxGeometry(11.5, 4.6, 56), stWallMat);
    concourse.position.set(0, deckH + 2.8, 0);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.9, 60), stRoofMat);
    roof.position.set(0, deckH + 5.5, 0);
    const pinkBand = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.65, 57), pinkAccentMat);
    pinkBand.position.set(0, deckH + 4.4, 0);
    stGroup.add(concourse, roof, pinkBand);
    stGroup.matrixAutoUpdate = false;
    stGroup.updateMatrix();
    this.scene.add(stGroup);
  }

  /** Shree Shiv Chhatrapati Sports Complex (Balewadi Stadium) on Right (West) side */
  private buildBalewadiStadium(s: number, concrete: THREE.Texture): void {
    const sample = this.road.sampleAtS(s);
    const group = new THREE.Group();
    group.position.copy(sample.position).addScaledVector(sample.right, 92);
    group.position.y = this.terrainHeight(group.position.x, group.position.z) - 1;
    group.rotation.y = sample.yaw;

    const bowlMat = new THREE.MeshStandardMaterial({ color: 0xd9d4cb, map: concrete, roughness: 0.85 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4, metalness: 0.15 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.4 });
    const floodMat = new THREE.MeshBasicMaterial({ color: 0xfff6d6 });

    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(42, 36, 15, 20, 1, true), bowlMat);
    bowl.position.y = 7.5;
    const canopy = new THREE.Mesh(new THREE.TorusGeometry(39, 4.2, 8, 24), canopyMat);
    canopy.rotation.x = Math.PI / 2;
    canopy.scale.set(1, 1, 0.45);
    canopy.position.y = 16.5;
    group.add(bowl, canopy);

    const mastGeo = new THREE.CylinderGeometry(0.45, 0.85, 34, 6);
    const headGeo = new THREE.BoxGeometry(7.5, 3.8, 1.1);
    for (const [fx, fz] of [[-32, -32], [32, -32], [-32, 32], [32, 32]] as const) {
      const mast = new THREE.Mesh(mastGeo, steelMat);
      mast.position.set(fx, 17, fz);
      const head = new THREE.Mesh(headGeo, floodMat);
      head.position.set(fx, 34.5, fz);
      head.lookAt(0, 10, 0);
      group.add(mast, head);
    }

    group.matrixAutoUpdate = false;
    group.updateMatrix();
    this.scene.add(group);
  }

  /** The Orchid Hotel Pune landmark rising beside NH-48 just before Radha Chowk */
  private buildHotelOrchid(s: number, concrete: THREE.Texture): void {
    const sample = this.road.sampleAtS(s);
    const group = new THREE.Group();
    group.position.copy(sample.position).addScaledVector(sample.right, 52);
    group.position.y = this.terrainHeight(group.position.x, group.position.z) - 1;
    group.rotation.y = sample.yaw;

    const facadeTex = createPuneTowerFacadeTexture('it_glass');
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2efe9, map: concrete, roughness: 0.65 });
    const glassMat = new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.2, metalness: 0.65, envMapIntensity: 1.6 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a024, metalness: 0.7, roughness: 0.3 });

    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(24, 34, 48), whiteMat);
    mainBlock.position.set(0, 17, 0);
    const glassCore = new THREE.Mesh(new THREE.BoxGeometry(24.6, 26, 36), glassMat);
    glassCore.position.set(0, 18, 0);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(25.2, 1.8, 49), goldMat);
    crown.position.set(0, 34.4, 0);
    const entranceCanopy = new THREE.Mesh(new THREE.BoxGeometry(9, 1.1, 16), whiteMat);
    entranceCanopy.position.set(-14, 5.2, 0);
    group.add(mainBlock, glassCore, crown, entranceCanopy);

    group.matrixAutoUpdate = false;
    group.updateMatrix();
    this.scene.add(group);
  }

  /** Baner · Radha Chowk Finish Interchange Portal (full-width 6-lane urban highway pass-through) */
  private buildRadhaChowkFinish(s: number, concrete: THREE.Texture): void {
    const sample = this.road.sampleAtS(s);
    const group = new THREE.Group();
    group.position.copy(sample.position);
    group.rotation.y = sample.yaw;

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xd6d1c8, map: concrete, roughness: 0.85 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.68, roughness: 0.35 });
    const greenLightMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 3.2,
    });
    const amberLightMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xfacc15,
      emissiveIntensity: 2.2,
    });

    const deck = new THREE.Mesh(new THREE.BoxGeometry(36, 1.9, 9.5), concreteMat);
    deck.position.set(0, 7.2, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    for (const px of [-16.2, 0, 16.2]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.3, 7.2, 3.2), concreteMat);
      pier.position.set(px, 3.6, 0);
      pier.castShadow = true;
      group.add(pier);
    }

    const bannerTex = createTollBannerTexture();
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(34.6, 2.3),
      new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.35 })
    );
    banner.position.set(0, 7.3, 4.82);
    group.add(banner);

    for (const lx of FORWARD_LANE_OFFSETS) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.62, 0.28), steelMat);
      housing.position.set(lx, 5.55, 4.86);
      const greenSig = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.34, 0.14), greenLightMat);
      greenSig.position.set(lx, 5.55, 4.98);
      group.add(housing, greenSig);
    }

    const stopLine = new THREE.Mesh(
      new THREE.PlaneGeometry(LANE_WIDTH * 3 + 0.8, 0.75),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    stopLine.rotation.x = -Math.PI / 2;
    stopLine.position.set(FORWARD_LANE_OFFSETS[1], 0.02, 4.8);
    group.add(stopLine);

    const corner = new THREE.Mesh(
      new THREE.BoxGeometry(16, 11, 22),
      new THREE.MeshStandardMaterial({ color: 0xe3d8c6, map: concrete, roughness: 0.85 })
    );
    corner.position.set(-34, 5.5, -2);
    const cornerAccent = new THREE.Mesh(new THREE.BoxGeometry(16.4, 1.4, 22.4), amberLightMat);
    cornerAccent.position.set(-34, 10.6, -2);
    group.add(corner, cornerAccent);

    this.scene.add(group);
  }

  private buildRoadworkChicane(): void {
    const warnSample = this.road.sampleAtS(ROADWORK_START_S - 110);
    const warnGroup = new THREE.Group();
    warnGroup.position
      .copy(warnSample.position)
      .addScaledVector(warnSample.right, -(MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 3.2));
    warnGroup.rotation.y = warnSample.yaw;
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x52525b, metalness: 0.6, roughness: 0.45 });
    const warnMat = new THREE.MeshStandardMaterial({ map: createHazardSignTexture('roadwork'), roughness: 0.35 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.7 });
    const wp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.6, 6), poleMat);
    wp.position.y = 1.3;
    const wb = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.4, 0.08), [
      backMat,
      backMat,
      backMat,
      backMat,
      warnMat,
      backMat,
    ]);
    wb.position.y = 2.7;
    warnGroup.add(wp, wb);
    warnGroup.matrixAutoUpdate = false;
    warnGroup.updateMatrix();
    this.scene.add(warnGroup);

    const coneGeo = new THREE.ConeGeometry(0.24, 0.78, 8);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
    const stripeGeo = new THREE.CylinderGeometry(0.11, 0.16, 0.2, 8);
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

    const coneCoords: Array<{ s: number; lat: number }> = [];
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      coneCoords.push({
        s: ROADWORK_START_S + t * ROADWORK_TAPER_LENGTH,
        lat: roadworkConeOffset(ROADWORK_START_S + t * ROADWORK_TAPER_LENGTH),
      });
    }
    for (let s = ROADWORK_START_S + 28; s <= ROADWORK_END_S; s += 9) {
      coneCoords.push({ s, lat: roadworkConeOffset(s) });
    }

    const cones = new THREE.InstancedMesh(coneGeo, coneMat, coneCoords.length);
    const stripes = new THREE.InstancedMesh(stripeGeo, stripeMat, coneCoords.length);
    const dummy = new THREE.Object3D();
    coneCoords.forEach(({ s, lat }, i) => {
      const sample = this.road.sampleAtS(s);
      dummy.position.copy(sample.position).addScaledVector(sample.right, lat);
      dummy.position.y += 0.39;
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cones.setMatrixAt(i, dummy.matrix);

      dummy.position.y += 0.06;
      dummy.updateMatrix();
      stripes.setMatrixAt(i, dummy.matrix);
    });
    cones.matrixAutoUpdate = false;
    stripes.matrixAutoUpdate = false;
    this.scene.add(cones, stripes);

    const barrierTex = createRoadworkBarrierTexture();
    const barrierMat = new THREE.MeshStandardMaterial({ map: barrierTex, roughness: 0.5 });
    const barrierGeo = new THREE.BoxGeometry(2.8, 0.95, 0.55);
    const lane2Center = FORWARD_LANE_OFFSETS[CLOSED_LANE];
    const barrierSList = [ROADWORK_START_S + 26, ROADWORK_START_S + 56, ROADWORK_START_S + 86];
    const barriers = new THREE.InstancedMesh(barrierGeo, barrierMat, barrierSList.length);
    barrierSList.forEach((s, i) => {
      const sample = this.road.sampleAtS(s);
      dummy.position.copy(sample.position).addScaledVector(sample.right, lane2Center);
      dummy.position.y += 0.48;
      dummy.rotation.set(0, sample.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      barriers.setMatrixAt(i, dummy.matrix);
    });
    barriers.matrixAutoUpdate = false;
    this.scene.add(barriers);
  }

  private buildSpeedCameraZone(): void {
    const warnSample = this.road.sampleAtS(SPEED_CAM_S - 190);
    const warnGroup = new THREE.Group();
    warnGroup.position
      .copy(warnSample.position)
      .addScaledVector(warnSample.right, -(MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 3.2));
    warnGroup.rotation.y = warnSample.yaw;
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.4 });
    const warnMat = new THREE.MeshStandardMaterial({ map: createHazardSignTexture('speedcam'), roughness: 0.35 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.7 });
    const wp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.6, 6), poleMat);
    wp.position.y = 1.3;
    const wb = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.4, 0.08), [
      backMat,
      backMat,
      backMat,
      backMat,
      warnMat,
      backMat,
    ]);
    wb.position.y = 2.7;
    warnGroup.add(wp, wb);
    warnGroup.matrixAutoUpdate = false;
    warnGroup.updateMatrix();
    this.scene.add(warnGroup);

    const camSample = this.road.sampleAtS(SPEED_CAM_S);
    const portal = new THREE.Group();
    portal.position.copy(camSample.position);
    portal.rotation.y = camSample.yaw;

    const leftEdge = -(MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 2.4);
    const rightEdge = -MEDIAN_HALF_WIDTH + 0.4;
    const span = rightEdge - leftEdge;
    const midX = (leftEdge + rightEdge) * 0.5;

    const pGeo = new THREE.CylinderGeometry(0.18, 0.22, 6.8, 8);
    const pL = new THREE.Mesh(pGeo, poleMat);
    pL.position.set(leftEdge, 3.4, 0);
    const pR = new THREE.Mesh(pGeo, poleMat);
    pR.position.set(rightEdge, 3.4, 0);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.32, 0.32), poleMat);
    beam.position.set(midX, 6.5, 0);
    portal.add(pL, pR, beam);

    const podMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    for (const lx of FORWARD_LANE_OFFSETS) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.55), podMat);
      pod.position.set(lx, 6.2, 0.25);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.08), lensMat);
      lens.position.set(lx, 6.18, 0.54);
      portal.add(pod, lens);
    }

    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(LANE_WIDTH * 3 + 0.6, 0.55),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(FORWARD_LANE_OFFSETS[1], 0.015, 0);
    portal.add(stripe);

    portal.matrixAutoUpdate = false;
    portal.updateMatrix();
    this.scene.add(portal);
  }

  private buildGantry(s: number, routeCode: string, line1: string, line2: string, accent?: string): void {
    const sample = this.road.sampleAtS(s);
    const group = new THREE.Group();
    group.position.copy(sample.position);
    group.rotation.y = sample.yaw;

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.72, roughness: 0.35 });
    const leftEdge = -(MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 2.8);
    const rightEdge = -MEDIAN_HALF_WIDTH + 0.5;
    const span = rightEdge - leftEdge;
    const midX = (leftEdge + rightEdge) * 0.5;

    // Two vertical steel truss pillars + horizontal crossbeam spanning the forward carriageway
    const pillarGeo = new THREE.CylinderGeometry(0.28, 0.34, 8.2, 10);
    const pL = new THREE.Mesh(pillarGeo, steelMat);
    pL.position.set(leftEdge, 4.1, 0);
    pL.castShadow = true;
    const pR = new THREE.Mesh(pillarGeo, steelMat);
    pR.position.set(rightEdge, 4.1, 0);
    pR.castShadow = true;

    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 1.2, 0.55, 0.55), steelMat);
    beam.position.set(midX, 7.6, 0);
    beam.castShadow = true;

    // Green NHAI signboard facing oncoming player (+Z local)
    const signTex = createGantrySignTexture(routeCode, line1, line2, accent);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.35,
      metalness: 0.1,
    });
    const signBackMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.6, metalness: 0.4 });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(11.6, 3.2, 0.22), [
      signBackMat,
      signBackMat,
      signBackMat,
      signBackMat,
      signMat,
      signBackMat,
    ]);
    signBoard.position.set(midX, 7.6, 0.35);
    signBoard.castShadow = true;

    group.add(pL, pR, beam, signBoard);
    this.scene.add(group);
  }

  private buildRoadsideDhaba(s: number, assets: HighwayAssets): void {
    const sample = this.road.sampleAtS(s);
    const group = new THREE.Group();
    const leftDist = -(MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 12.5);
    group.position.copy(sample.position).addScaledVector(sample.right, leftDist);
    group.rotation.y = sample.yaw;

    // Gravel parking layby
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 44),
      new THREE.MeshStandardMaterial({ color: 0xd0c2ab, map: assets.gravel, roughness: 0.95 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(3, 0.03, 0);
    pad.receiveShadow = true;
    group.add(pad);

    // Main Dhaba building (warm terracotta plaster + corrugated roof)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xc89c75, map: assets.concrete, roughness: 0.88 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55, roughness: 0.5 });

    const building = new THREE.Mesh(new THREE.BoxGeometry(8, 3.8, 16), wallMat);
    building.position.set(-4.5, 1.9, 0);
    building.castShadow = true;
    building.receiveShadow = true;
    group.add(building);

    // Sloped veranda canopy
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.25, 17.5), roofMat);
    canopy.position.set(-2.6, 3.9, 0);
    canopy.rotation.z = -0.08;
    canopy.castShadow = true;
    group.add(canopy);

    // Warm lit "HIGHWAY DHABA" fascia signboard
    const signTex = createDhabaSignTexture();
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 2.1, 8.5),
      new THREE.MeshStandardMaterial({
        map: signTex,
        roughness: 0.35,
      })
    );
    sign.position.set(3.2, 4.4, 0);
    group.add(sign);

    // Sign support poles
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 });
    for (const pz of [-3.4, 3.4]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.4, 8), poleMat);
      pole.position.set(3.2, 2.2, pz);
      group.add(pole);
    }

    // Classic Indian roadside fuel canopy next to the Dhaba (blue-yellow highway petrol bunk)
    const pumpCanopyMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.35, metalness: 0.25 });
    const pumpFasciaMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
    const pumpTop = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.9, 12.5), pumpCanopyMat);
    pumpTop.position.set(-1.5, 5.2, -20);
    pumpTop.castShadow = true;
    const pumpStripe = new THREE.Mesh(new THREE.BoxGeometry(10.65, 0.28, 12.65), pumpFasciaMat);
    pumpStripe.position.set(-1.5, 4.95, -20);
    group.add(pumpTop, pumpStripe);

    const colGeo = new THREE.BoxGeometry(0.55, 5.0, 0.55);
    const colMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5 });
    for (const cx of [-4.2, 1.2]) {
      for (const cz of [-16, -24]) {
        const col = new THREE.Mesh(colGeo, colMat);
        col.position.set(cx, 2.5, cz);
        group.add(col);
      }
    }

    this.scene.add(group);
  }
}
