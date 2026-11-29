import * as THREE from 'three';
import { ProceduralTextureSet } from '../textures/ProceduralTextures';
import { CircuitSpec } from '../types';

export interface SplineSample {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

export class TrackSplineLUT {
  public readonly curve: THREE.CatmullRomCurve3;
  public readonly sampleCount = 640;
  public readonly positions: THREE.Vector3[] = [];
  public readonly tangents: THREE.Vector3[] = [];
  public readonly rights: THREE.Vector3[] = [];
  public readonly curvatures: Float32Array;
  public readonly totalLength: number;
  public readonly minX: number;
  public readonly maxX: number;
  public readonly minZ: number;
  public readonly maxZ: number;

  constructor(points: [number, number, number][]) {
    const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.curve = new THREE.CatmullRomCurve3(vecs, true, 'catmullrom', 0.45);
    this.totalLength = this.curve.getLength();
    this.curvatures = new Float32Array(this.sampleCount);

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < this.sampleCount; i++) {
      const u = i / this.sampleCount;
      const p = this.curve.getPointAt(u);
      const t = this.curve.getTangentAt(u).normalize();
      const r = new THREE.Vector3().crossVectors(t, up).normalize();
      this.positions.push(p);
      this.tangents.push(t);
      this.rights.push(r);
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }

    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;

    // Compute signed curvature (positive = turning right, negative = turning left)
    for (let i = 0; i < this.sampleCount; i++) {
      const prev = this.tangents[(i - 2 + this.sampleCount) % this.sampleCount];
      const next = this.tangents[(i + 2) % this.sampleCount];
      const crossY = prev.z * next.x - prev.x * next.z;
      this.curvatures[i] = crossY * 14;
    }
  }

  public sampleAt(u: number, outPos: THREE.Vector3, outTan: THREE.Vector3, outRight: THREE.Vector3): number {
    const wrapped = ((u % 1) + 1) % 1;
    const fIdx = wrapped * this.sampleCount;
    const i0 = Math.floor(fIdx) % this.sampleCount;
    const i1 = (i0 + 1) % this.sampleCount;
    const alpha = fIdx - Math.floor(fIdx);

    outPos.lerpVectors(this.positions[i0], this.positions[i1], alpha);
    outTan.lerpVectors(this.tangents[i0], this.tangents[i1], alpha).normalize();
    outRight.lerpVectors(this.rights[i0], this.rights[i1], alpha).normalize();
    return THREE.MathUtils.lerp(this.curvatures[i0], this.curvatures[i1], alpha);
  }

  public findNearestU(pos: THREE.Vector3, hintU?: number): { u: number; lateral: number; distSq: number } {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintU !== undefined) {
      const center = Math.floor((((hintU % 1) + 1) % 1) * this.sampleCount);
      const windowRadius = 36;
      for (let offset = -windowRadius; offset <= windowRadius; offset++) {
        const idx = (center + offset + this.sampleCount) % this.sampleCount;
        const p = this.positions[idx];
        const dx = pos.x - p.x;
        const dz = pos.z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
      if (bestDistSq < 1800) {
        return this.refineSample(pos, bestIdx);
      }
    }

    for (let i = 0; i < this.sampleCount; i++) {
      const p = this.positions[i];
      const dx = pos.x - p.x;
      const dz = pos.z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    return this.refineSample(pos, bestIdx);
  }

  private refineSample(pos: THREE.Vector3, idx: number): { u: number; lateral: number; distSq: number } {
    const p = this.positions[idx];
    const t = this.tangents[idx];
    const r = this.rights[idx];
    const dx = pos.x - p.x;
    const dz = pos.z - p.z;
    const along = dx * t.x + dz * t.z;
    const segLen = this.totalLength / this.sampleCount;
    const u = ((idx + along / segLen) / this.sampleCount + 1) % 1;
    const lateral = dx * r.x + dz * r.z;
    return { u, lateral, distSq: dx * dx + dz * dz };
  }
}

export interface BuiltCircuit {
  spec: CircuitSpec;
  lut: TrackSplineLUT;
  group: THREE.Group;
  asphaltMaterial: THREE.MeshStandardMaterial;
  startLightMeshes: THREE.Mesh[];
  floodlightGlows: THREE.Mesh[];
  floodlightPoints: THREE.PointLight[];
  dispose: () => void;
}

function createRibbonGeometry(
  lut: TrackSplineLUT,
  widthLeft: number,
  widthRight: number,
  yOffset: number,
  uvRepeatY: number
): THREE.BufferGeometry {
  const N = lut.sampleCount;
  const positions = new Float32Array((N + 1) * 2 * 3);
  const normals = new Float32Array((N + 1) * 2 * 3);
  const uvs = new Float32Array((N + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= N; i++) {
    const idx = i % N;
    const p = lut.positions[idx];
    const r = lut.rights[idx];
    const v = (i / N) * uvRepeatY;

    const lx = p.x - r.x * widthLeft;
    const ly = p.y + yOffset;
    const lz = p.z - r.z * widthLeft;

    const rx = p.x + r.x * widthRight;
    const ry = p.y + yOffset;
    const rz = p.z + r.z * widthRight;

    const baseV = i * 6;
    positions[baseV] = lx;
    positions[baseV + 1] = ly;
    positions[baseV + 2] = lz;
    positions[baseV + 3] = rx;
    positions[baseV + 4] = ry;
    positions[baseV + 5] = rz;

    normals[baseV] = 0;
    normals[baseV + 1] = 1;
    normals[baseV + 2] = 0;
    normals[baseV + 3] = 0;
    normals[baseV + 4] = 1;
    normals[baseV + 5] = 0;

    const uvBase = i * 4;
    uvs[uvBase] = 0;
    uvs[uvBase + 1] = v;
    uvs[uvBase + 2] = 1;
    uvs[uvBase + 3] = v;

    if (i < N) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildCircuit(
  spec: CircuitSpec,
  textures: ProceduralTextureSet,
  crowdDensity: number,
  isSoftwareGl: boolean
): BuiltCircuit {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const lut = new TrackSplineLUT(spec.points);

  const halfW = spec.trackWidth * 0.5;

  // 1. Extended Terrain Floor matching Biome
  const groundColor =
    spec.biome === 'desert_canyon'
      ? '#a1623b'
      : spec.biome === 'night_neon'
        ? '#1a1b24'
        : spec.biome === 'arctic_aurora'
          ? '#243b4a'
          : spec.biome === 'volcanic_island'
            ? '#2f4530'
            : spec.biome === 'tropical_coast'
              ? '#245c36'
              : '#2d4c2b';

  const groundGeo = new THREE.PlaneGeometry(3600, 3600);
  groundGeo.rotateX(-Math.PI / 2);
  geometries.push(groundGeo);
  const groundMat = new THREE.MeshStandardMaterial({
    color: groundColor,
    roughness: 0.95,
    metalness: 0.02,
  });
  materials.push(groundMat);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.y = -0.35;
  ground.receiveShadow = true;
  group.add(ground);

  // Coastal Ocean Plane if coastal/tropical/volcanic
  if (
    spec.biome === 'tropical_coast' ||
    spec.biome === 'coastal_cliffs' ||
    spec.biome === 'volcanic_island'
  ) {
    const seaGeo = new THREE.PlaneGeometry(3600, 1800);
    seaGeo.rotateX(-Math.PI / 2);
    geometries.push(seaGeo);
    const seaMat = new THREE.MeshStandardMaterial({
      color: spec.biome === 'tropical_coast' ? '#06b6d4' : '#0284c7',
      roughness: 0.16,
      metalness: 0.35,
    });
    materials.push(seaMat);
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.position.set(800, -0.25, -400);
    group.add(sea);
  }

  // 2. Gravel / Runoff Shoulder Ribbon (y = -0.05)
  const runoffGeo = createRibbonGeometry(lut, halfW + 7.5, halfW + 7.5, -0.05, 80);
  geometries.push(runoffGeo);
  const runoffMat = new THREE.MeshStandardMaterial({
    color: spec.biome === 'desert_canyon' ? '#8b5e3c' : '#57534e',
    roughness: 0.96,
    metalness: 0.02,
  });
  materials.push(runoffMat);
  const runoffMesh = new THREE.Mesh(runoffGeo, runoffMat);
  runoffMesh.receiveShadow = true;
  group.add(runoffMesh);

  // 3. Main Racing Asphalt Ribbon (y = 0)
  const asphaltGeo = createRibbonGeometry(lut, halfW, halfW, 0.0, Math.round(lut.totalLength / 10));
  geometries.push(asphaltGeo);
  const asphaltMaterial = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.78,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  materials.push(asphaltMaterial);
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMaterial);
  asphaltMesh.receiveShadow = true;
  group.add(asphaltMesh);

  // 4. Apex Curbs (Left & Right shoulders at y = +0.02)
  const curbMat = new THREE.MeshStandardMaterial({
    map: textures.curbMap,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  materials.push(curbMat);
  const leftCurbGeo = createRibbonGeometry(lut, halfW + 1.15, -halfW + 0.05, 0.02, 160);
  const rightCurbGeo = createRibbonGeometry(lut, -halfW + 0.05, halfW + 1.15, 0.02, 160);
  geometries.push(leftCurbGeo, rightCurbGeo);
  group.add(new THREE.Mesh(leftCurbGeo, curbMat), new THREE.Mesh(rightCurbGeo, curbMat));

  // 5. Outer Safety Barriers (InstancedMesh every ~12m along track edges)
  const barrierStep = 6;
  const barrierCount = Math.floor(lut.sampleCount / barrierStep) * 2;
  const barrierGeo = new THREE.BoxGeometry(0.45, 1.05, 9.5);
  geometries.push(barrierGeo);
  const barrierMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.5,
    metalness: 0.35,
  });
  materials.push(barrierMat);
  const barrierInst = new THREE.InstancedMesh(barrierGeo, barrierMat, barrierCount);
  const dummy = new THREE.Object3D();
  const colorRed = new THREE.Color('#ef1a2d');
  const colorWhite = new THREE.Color('#f8fafc');
  let bIdx = 0;
  for (let i = 0; i < lut.sampleCount; i += barrierStep) {
    const p = lut.positions[i];
    const t = lut.tangents[i];
    const r = lut.rights[i];
    const yaw = Math.atan2(t.x, t.z);
    for (const side of [-1, 1]) {
      const dist = halfW + 7.2;
      dummy.position.set(p.x + r.x * side * dist, p.y + 0.52, p.z + r.z * side * dist);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      barrierInst.setMatrixAt(bIdx, dummy.matrix);
      barrierInst.setColorAt(bIdx, (i / barrierStep) % 2 === 0 ? colorRed : colorWhite);
      bIdx++;
    }
  }
  barrierInst.instanceMatrix.needsUpdate = true;
  if (barrierInst.instanceColor) barrierInst.instanceColor.needsUpdate = true;
  barrierInst.computeBoundingSphere();
  group.add(barrierInst);

  // 6. Start/Finish Gantry, Checkered Strip, Starting Lights & Pit Complex
  const startPos = lut.positions[0];
  const startTan = lut.tangents[0];
  const startRight = lut.rights[0];
  const startYaw = Math.atan2(startTan.x, startTan.z);

  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startPos);
  gantryGroup.rotation.y = startYaw;
  group.add(gantryGroup);

  const pillarGeo = new THREE.BoxGeometry(0.65, 6.2, 0.65);
  const bridgeGeo = new THREE.BoxGeometry(spec.trackWidth + 2.8, 1.35, 1.1);
  geometries.push(pillarGeo, bridgeGeo);
  const gantryMat = new THREE.MeshStandardMaterial({
    color: '#111827',
    roughness: 0.4,
    metalness: 0.75,
  });
  materials.push(gantryMat);

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, gantryMat);
    pillar.position.set(side * (halfW + 1.1), 3.1, 0);
    pillar.castShadow = true;
    gantryGroup.add(pillar);
  }
  const bridge = new THREE.Mesh(bridgeGeo, gantryMat);
  bridge.position.set(0, 6.1, 0);
  bridge.castShadow = true;
  gantryGroup.add(bridge);

  // Sponsor Banner on Gantry
  const gantryBannerGeo = new THREE.PlaneGeometry(spec.trackWidth - 1.5, 1.05);
  geometries.push(gantryBannerGeo);
  const gantryBannerMat = new THREE.MeshStandardMaterial({
    map: textures.sponsorMaps[0],
    roughness: 0.35,
  });
  materials.push(gantryBannerMat);
  const frontBanner = new THREE.Mesh(gantryBannerGeo, gantryBannerMat);
  frontBanner.position.set(0, 6.15, 0.56);
  const backBanner = new THREE.Mesh(gantryBannerGeo, gantryBannerMat);
  backBanner.position.set(0, 6.15, -0.56);
  backBanner.rotation.y = Math.PI;
  gantryGroup.add(frontBanner, backBanner);

  // Checkered Finish Line Strip
  const finishCanvas = document.createElement('canvas');
  finishCanvas.width = 256;
  finishCanvas.height = 64;
  const fctx = finishCanvas.getContext('2d')!;
  for (let x = 0; x < 16; x++) {
    for (let y = 0; y < 4; y++) {
      fctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#0f172a';
      fctx.fillRect(x * 16, y * 16, 16, 16);
    }
  }
  const finishTex = new THREE.CanvasTexture(finishCanvas);
  finishTex.colorSpace = THREE.SRGBColorSpace;
  const finishGeo = new THREE.PlaneGeometry(spec.trackWidth, 2.2);
  finishGeo.rotateX(-Math.PI / 2);
  geometries.push(finishGeo);
  const finishMat = new THREE.MeshStandardMaterial({
    map: finishTex,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  materials.push(finishMat);
  const finishLine = new THREE.Mesh(finishGeo, finishMat);
  finishLine.position.y = 0.03;
  gantryGroup.add(finishLine);

  // 5 Starting Countdown Lights on Gantry
  const startLightMeshes: THREE.Mesh[] = [];
  const bulbGeo = new THREE.SphereGeometry(0.22, 12, 10);
  geometries.push(bulbGeo);
  for (let i = 0; i < 5; i++) {
    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      emissive: '#000000',
      emissiveIntensity: 0,
    });
    materials.push(bulbMat);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set((i - 2) * 0.9, 5.15, 0.5);
    gantryGroup.add(bulb);
    startLightMeshes.push(bulb);
  }

  // Pit Lane Building along Start Straight
  const pitGeo = new THREE.BoxGeometry(9, 4.6, 54);
  geometries.push(pitGeo);
  const pitMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.55,
    metalness: 0.4,
  });
  materials.push(pitMat);
  const pitBuilding = new THREE.Mesh(pitGeo, pitMat);
  pitBuilding.position.set(
    startPos.x + startRight.x * (halfW + 17),
    startPos.y + 2.3,
    startPos.z + startRight.z * (halfW + 17)
  );
  pitBuilding.rotation.y = startYaw;
  pitBuilding.castShadow = true;
  group.add(pitBuilding);

  // 7. Grandstands & Advertising Boards
  const standCount = Math.max(4, Math.round(10 * crowdDensity));
  const standGeo = new THREE.BoxGeometry(10, 5.5, 22);
  geometries.push(standGeo);
  const standMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.72,
    metalness: 0.18,
  });
  materials.push(standMat);
  const standInst = new THREE.InstancedMesh(standGeo, standMat, standCount);
  for (let s = 0; s < standCount; s++) {
    const idx = Math.floor(((s + 0.5) / standCount) * lut.sampleCount);
    const p = lut.positions[idx];
    const t = lut.tangents[idx];
    const r = lut.rights[idx];
    const side = s % 2 === 0 ? -1 : 1;
    dummy.position.set(
      p.x + r.x * side * (halfW + 18),
      p.y + 2.5,
      p.z + r.z * side * (halfW + 18)
    );
    dummy.rotation.set(0, Math.atan2(t.x, t.z), 0);
    dummy.scale.set(1, 0.8 + (s % 3) * 0.2, 1);
    dummy.updateMatrix();
    standInst.setMatrixAt(s, dummy.matrix);
  }
  standInst.instanceMatrix.needsUpdate = true;
  standInst.computeBoundingSphere();
  group.add(standInst);

  // Sponsor Boards along track
  const boardGeo = new THREE.BoxGeometry(0.3, 1.8, 6.5);
  geometries.push(boardGeo);
  for (let i = 0; i < 16; i++) {
    const idx = (i * 39 + 18) % lut.sampleCount;
    const p = lut.positions[idx];
    const t = lut.tangents[idx];
    const r = lut.rights[idx];
    const side = i % 2 === 0 ? 1 : -1;
    const mat = new THREE.MeshStandardMaterial({
      map: textures.sponsorMaps[i % textures.sponsorMaps.length],
      roughness: 0.4,
    });
    materials.push(mat);
    const b = new THREE.Mesh(boardGeo, mat);
    b.position.set(p.x + r.x * side * (halfW + 9), p.y + 1.1, p.z + r.z * side * (halfW + 9));
    b.rotation.y = Math.atan2(t.x, t.z);
    group.add(b);
  }

  // 8. Floodlight Towers (Essential for Night / Sunset)
  const floodlightGlows: THREE.Mesh[] = [];
  const floodlightPoints: THREE.PointLight[] = [];
  const towerPoleGeo = new THREE.CylinderGeometry(0.18, 0.32, 14, 8);
  const towerHeadGeo = new THREE.BoxGeometry(2.6, 0.9, 0.5);
  geometries.push(towerPoleGeo, towerHeadGeo);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.8, roughness: 0.35 });
  materials.push(poleMat);

  for (let i = 0; i < 14; i++) {
    const idx = Math.floor((i / 14) * lut.sampleCount);
    const p = lut.positions[idx];
    const r = lut.rights[idx];
    const side = i % 2 === 0 ? -1 : 1;
    const tx = p.x + r.x * side * (halfW + 12);
    const tz = p.z + r.z * side * (halfW + 12);

    const pole = new THREE.Mesh(towerPoleGeo, poleMat);
    pole.position.set(tx, p.y + 7, tz);
    group.add(pole);

    const headMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      emissive: '#fef9c3',
      emissiveIntensity: 0.2,
    });
    materials.push(headMat);
    const head = new THREE.Mesh(towerHeadGeo, headMat);
    head.position.set(tx, p.y + 14.1, tz);
    head.lookAt(p.x, p.y, p.z);
    group.add(head);
    floodlightGlows.push(head);

    if (!isSoftwareGl && i % 2 === 0) {
      const pt = new THREE.PointLight(0xfef3c7, 0, 85, 1.4);
      pt.position.set(tx, p.y + 13.2, tz);
      group.add(pt);
      floodlightPoints.push(pt);
    }
  }

  // 9. Biome-Matched Instanced Scenery (Trees / Canyon Rocks / Perimeter Mountains)
  const sceneryCount = 120;
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.4, 4.5, 6);
  const crownGeo =
    spec.biome === 'desert_canyon'
      ? new THREE.DodecahedronGeometry(3.2, 0)
      : new THREE.ConeGeometry(2.8, 6.5, 7);
  geometries.push(trunkGeo, crownGeo);

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3525', roughness: 0.92 });
  const crownColor =
    spec.biome === 'desert_canyon'
      ? '#9a4f2d'
      : spec.biome === 'night_neon'
        ? '#1e293b'
        : spec.biome === 'arctic_aurora'
          ? '#2a4d57'
          : '#1e5631';
  const crownMat = new THREE.MeshStandardMaterial({ color: crownColor, roughness: 0.85 });
  materials.push(trunkMat, crownMat);

  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, sceneryCount);
  const trunkInst =
    spec.biome !== 'desert_canyon'
      ? new THREE.InstancedMesh(trunkGeo, trunkMat, sceneryCount)
      : null;

  const centerX = (lut.minX + lut.maxX) * 0.5;
  const centerZ = (lut.minZ + lut.maxZ) * 0.5;
  const tintColor = new THREE.Color();

  for (let i = 0; i < sceneryCount; i++) {
    let px = 0;
    let pz = 0;
    // Place safely outside track corridor
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = (i / sceneryCount) * Math.PI * 2 + attempt * 0.37;
      const dist = 120 + ((i * 73 + attempt * 41) % 360);
      px = centerX + Math.cos(angle) * dist * 1.4;
      pz = centerZ + Math.sin(angle) * dist;
      const nearest = lut.findNearestU(new THREE.Vector3(px, 0, pz));
      if (nearest.distSq > Math.pow(halfW + 24, 2)) break;
    }

    const scale = 0.8 + ((i * 17) % 10) * 0.08;
    if (trunkInst) {
      dummy.position.set(px, 2.0 * scale, pz);
      dummy.rotation.set(0, i * 0.5, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
    }

    dummy.position.set(px, (spec.biome === 'desert_canyon' ? 1.8 : 6.2) * scale, pz);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.scale.set(scale, scale * (spec.biome === 'desert_canyon' ? 1.4 : 1.15), scale);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);
    tintColor.set(crownColor).offsetHSL(0, 0, ((i % 5) - 2) * 0.03);
    crownInst.setColorAt(i, tintColor);
  }
  crownInst.instanceMatrix.needsUpdate = true;
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  crownInst.computeBoundingSphere();
  group.add(crownInst);
  if (trunkInst) {
    trunkInst.instanceMatrix.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    group.add(trunkInst);
  }

  // Distant Mountain Ring (Natural Outdoor Perimeter)
  const mountainGeo = new THREE.ConeGeometry(95, 110, 6);
  geometries.push(mountainGeo);
  const mountainMat = new THREE.MeshStandardMaterial({
    color:
      spec.biome === 'desert_canyon'
        ? '#7c3f26'
        : spec.biome === 'arctic_aurora'
          ? '#334e5e'
          : '#263834',
    roughness: 0.95,
  });
  materials.push(mountainMat);
  const mountainInst = new THREE.InstancedMesh(mountainGeo, mountainMat, 28);
  for (let m = 0; m < 28; m++) {
    const a = (m / 28) * Math.PI * 2;
    const rad = 760 + (m % 3) * 90;
    dummy.position.set(centerX + Math.cos(a) * rad, 40, centerZ + Math.sin(a) * rad);
    dummy.rotation.set(0, a, 0);
    const s = 0.85 + (m % 4) * 0.25;
    dummy.scale.set(s * 1.4, s, s);
    dummy.updateMatrix();
    mountainInst.setMatrixAt(m, dummy.matrix);
  }
  mountainInst.instanceMatrix.needsUpdate = true;
  mountainInst.computeBoundingSphere();
  group.add(mountainInst);

  // Iconic Volcano Landmark for Nusantara Volcano GP
  if (spec.biome === 'volcanic_island') {
    const volcGeo = new THREE.ConeGeometry(160, 195, 12, 1, true);
    geometries.push(volcGeo);
    const volcMat = new THREE.MeshStandardMaterial({ color: '#3b3330', roughness: 0.95 });
    materials.push(volcMat);
    const volc = new THREE.Mesh(volcGeo, volcMat);
    volc.position.set(centerX - 380, 95, centerZ - 420);
    group.add(volc);

    const glowGeo = new THREE.CircleGeometry(36, 16);
    glowGeo.rotateX(-Math.PI / 2);
    geometries.push(glowGeo);
    const glowMat = new THREE.MeshBasicMaterial({ color: '#f97316' });
    materials.push(glowMat);
    const crater = new THREE.Mesh(glowGeo, glowMat);
    crater.position.set(centerX - 380, 185, centerZ - 420);
    group.add(crater);
  }

  return {
    spec,
    lut,
    group,
    asphaltMaterial,
    startLightMeshes,
    floodlightGlows,
    floodlightPoints,
    dispose: () => {
      finishTex.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
