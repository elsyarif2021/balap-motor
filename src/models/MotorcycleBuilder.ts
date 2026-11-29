import * as THREE from 'three';
import { BikeCustomization, BikeSpec } from '../types';
import { CockpitDashTexture, ProceduralTextureSet } from '../textures/ProceduralTextures';

export interface MotorcycleRig {
  root: THREE.Group;
  leanGroup: THREE.Group;
  pitchGroup: THREE.Group;
  frontAssembly: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  exhaustFlame: THREE.Mesh;
  headlightBeam?: THREE.SpotLight;
  cockpitDash?: CockpitDashTexture;
  helmetCamAnchor: THREE.Object3D;
  cockpitCamAnchor: THREE.Object3D;
  paintMaterial: THREE.MeshPhysicalMaterial;
  secondaryMaterial: THREE.MeshStandardMaterial;
  accentMaterial: THREE.MeshStandardMaterial;
  wheelMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function createScooterRearBodyGeometry(style: BikeSpec['fairingStyle'], widthScale: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  if (style === 'endurance') {
    // Rounded retro Scoopy / Stylo silhouette
    shape.moveTo(-0.08, 0.36);
    shape.lineTo(0.62, 0.38);
    shape.quadraticCurveTo(0.86, 0.50, 0.82, 0.72);
    shape.quadraticCurveTo(0.55, 0.82, 0.02, 0.76);
    shape.quadraticCurveTo(-0.14, 0.62, -0.08, 0.36);
  } else if (style === 'aero' || style === 'prototype') {
    // Long maxi PCX / Forza / ADV body
    shape.moveTo(-0.10, 0.34);
    shape.lineTo(0.76, 0.40);
    shape.lineTo(0.92, 0.66);
    shape.lineTo(0.74, 0.79);
    shape.lineTo(0.05, 0.75);
    shape.lineTo(-0.14, 0.54);
    shape.lineTo(-0.10, 0.34);
  } else {
    // Sharp BeAT / Vario sporty angular matic tail
    shape.moveTo(-0.06, 0.36);
    shape.lineTo(0.66, 0.42);
    shape.lineTo(0.88, 0.68);
    shape.lineTo(0.72, 0.80);
    shape.lineTo(0.06, 0.74);
    shape.lineTo(-0.12, 0.55);
    shape.lineTo(-0.06, 0.36);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.36 * widthScale,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 3,
    steps: 1,
  });
  geo.center();
  // Rotate so shape +X becomes +Z (rearward)
  geo.rotateY(-Math.PI / 2);
  return geo;
}

function createWheel(
  radius: number,
  tube: number,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  discMat: THREE.Material,
  geometriesToDispose: THREE.BufferGeometry[]
): THREE.Group {
  const wheelGroup = new THREE.Group();

  const tireGeo = new THREE.TorusGeometry(radius - tube * 0.55, tube, 14, 32);
  tireGeo.rotateY(Math.PI / 2);
  geometriesToDispose.push(tireGeo);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  wheelGroup.add(tire);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, tube * 1.12, 20);
  rimGeo.rotateZ(Math.PI / 2);
  geometriesToDispose.push(rimGeo);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  wheelGroup.add(rim);

  // Honda Matic 5-Y alloy spokes
  const spokeGeo = new THREE.BoxGeometry(tube * 0.42, radius * 1.15, 0.022);
  geometriesToDispose.push(spokeGeo);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (i * Math.PI) / 5;
    wheelGroup.add(spoke);
  }

  // Wave brake disc
  const discGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, 0.012, 24);
  discGeo.rotateZ(Math.PI / 2);
  geometriesToDispose.push(discGeo);
  const discL = new THREE.Mesh(discGeo, discMat);
  discL.position.x = tube * 0.62;
  wheelGroup.add(discL);

  return wheelGroup;
}

export function buildMotorcycle(
  spec: BikeSpec,
  customization: BikeCustomization,
  textures: ProceduralTextureSet,
  options: {
    detailedCockpit?: boolean;
    withHeadlight?: boolean;
    isSoftwareGl?: boolean;
  } = {}
): MotorcycleRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const root = new THREE.Group();
  const leanGroup = new THREE.Group();
  const pitchGroup = new THREE.Group();
  root.add(leanGroup);
  leanGroup.add(pitchGroup);

  // Soft radial contact shadow on ground
  const shadowGeo = new THREE.PlaneGeometry(1.05, 2.3);
  shadowGeo.rotateX(-Math.PI / 2);
  geometries.push(shadowGeo);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  materials.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.015;
  root.add(contactShadow);

  // Shared PBR Materials
  const finish = customization.finish ?? 'gloss';
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: customization.primaryColor,
    roughness: finish === 'matte' ? 0.68 : finish === 'metallic' ? 0.2 : finish === 'carbon' ? 0.38 : 0.14,
    metalness: finish === 'metallic' ? 0.82 : finish === 'matte' ? 0.12 : finish === 'carbon' ? 0.25 : 0.28,
    clearcoat: finish === 'matte' ? 0.0 : finish === 'carbon' ? 0.35 : 1.0,
    clearcoatRoughness: 0.08,
    map: finish === 'carbon' ? textures.carbonMap : null,
    bumpMap: finish === 'carbon' ? textures.carbonBump : null,
    bumpScale: finish === 'carbon' ? 0.008 : 0,
  });
  const secondaryMaterial = new THREE.MeshStandardMaterial({
    color: customization.secondaryColor,
    map: textures.carbonMap,
    bumpMap: textures.carbonBump,
    bumpScale: 0.008,
    roughness: 0.48,
    metalness: 0.16,
  });
  const accentMaterial = new THREE.MeshStandardMaterial({
    color: customization.accentColor,
    roughness: 0.22,
    metalness: 0.45,
  });
  const wheelMaterial = new THREE.MeshStandardMaterial({
    color: customization.wheelColor,
    roughness: 0.25,
    metalness: 0.85,
  });
  const tireMaterial = new THREE.MeshStandardMaterial({
    color: '#14171d',
    roughness: 0.88,
    metalness: 0.04,
  });
  const alloyMaterial = new THREE.MeshStandardMaterial({
    color: '#9ca3af',
    roughness: 0.26,
    metalness: 0.88,
  });
  const goldShockMaterial = new THREE.MeshStandardMaterial({
    color: '#eab308',
    roughness: 0.2,
    metalness: 0.88,
  });
  const discMaterial = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.3,
    metalness: 0.92,
  });
  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: options.isSoftwareGl ? 0.38 : 0.48,
    transmission: options.isSoftwareGl ? 0 : 0.72,
    ior: 1.48,
    depthWrite: false,
  });
  const seatMaterial = new THREE.MeshStandardMaterial({
    color: '#11151d',
    roughness: 0.9,
    metalness: 0.03,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#e0f2fe',
    emissiveIntensity: 2.3,
    roughness: 0.1,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#ef1a2d',
    emissive: '#ef1a2d',
    emissiveIntensity: 1.9,
    roughness: 0.2,
  });

  materials.push(
    paintMaterial,
    secondaryMaterial,
    accentMaterial,
    wheelMaterial,
    tireMaterial,
    alloyMaterial,
    goldShockMaterial,
    discMaterial,
    glassMaterial,
    seatMaterial,
    headlightMat,
    taillightMat
  );

  const isMaxi =
    spec.bikeClass === 'Maxi 250-350cc' || spec.bikeClass === '750cc DCT / Race';
  const isMid = spec.bikeClass === '160cc 4-Valve';
  const widthScale = isMaxi ? 1.15 : isMid ? 1.02 : 0.92;
  const frontR = isMaxi ? 0.275 : isMid ? 0.255 : 0.245;
  const rearR = isMaxi ? 0.28 : isMid ? 0.26 : 0.25;
  const wheelbaseHalf = isMaxi ? 0.74 : isMid ? 0.68 : 0.65;

  // 1. Scooter Wheels (14" compact / 15-16" maxi)
  const frontWheel = createWheel(
    frontR,
    0.072 * widthScale,
    tireMaterial,
    wheelMaterial,
    discMaterial,
    geometries
  );
  const rearWheel = createWheel(
    rearR,
    0.095 * widthScale,
    tireMaterial,
    wheelMaterial,
    discMaterial,
    geometries
  );
  rearWheel.position.set(0, rearR, wheelbaseHalf);
  pitchGroup.add(rearWheel);

  // 2. Step-Through Floorboard (Dek Matic) + Optional Maxi Center Tunnel (PCX/ADV/Forza)
  const dekGeo = new THREE.BoxGeometry(0.38 * widthScale, 0.07, wheelbaseHalf * 0.95);
  geometries.push(dekGeo);
  const floorboard = new THREE.Mesh(dekGeo, secondaryMaterial);
  floorboard.position.set(0, 0.23, -0.14);
  floorboard.castShadow = true;
  floorboard.receiveShadow = true;
  pitchGroup.add(floorboard);

  // Rubber grip strips on floorboard
  const gripStripGeo = new THREE.BoxGeometry(0.08 * widthScale, 0.015, wheelbaseHalf * 0.72);
  geometries.push(gripStripGeo);
  for (const side of [-1, 1]) {
    const strip = new THREE.Mesh(gripStripGeo, tireMaterial);
    strip.position.set(side * 0.13 * widthScale, 0.27, -0.13);
    pitchGroup.add(strip);
  }

  if (spec.fairingStyle === 'aero' || spec.fairingStyle === 'prototype' || isMaxi) {
    // Center tunnel spine (PCX / ADV / Forza signature)
    const tunnelGeo = new THREE.BoxGeometry(0.14 * widthScale, 0.19, wheelbaseHalf * 0.85);
    geometries.push(tunnelGeo);
    const tunnel = new THREE.Mesh(tunnelGeo, paintMaterial);
    tunnel.position.set(0, 0.34, -0.12);
    tunnel.castShadow = true;
    pitchGroup.add(tunnel);

    const capGeo = new THREE.BoxGeometry(0.11 * widthScale, 0.03, wheelbaseHalf * 0.72);
    geometries.push(capGeo);
    const tunnelCap = new THREE.Mesh(capGeo, secondaryMaterial);
    tunnelCap.position.set(0, 0.44, -0.12);
    pitchGroup.add(tunnelCap);
  }

  // 3. Rear Scooter Body Fairing (Bagasi & Sayap Belakang)
  const rearBodyGeo = createScooterRearBodyGeometry(spec.fairingStyle, widthScale);
  geometries.push(rearBodyGeo);
  const rearBody = new THREE.Mesh(rearBodyGeo, paintMaterial);
  rearBody.position.set(0, 0.56, 0.38);
  rearBody.castShadow = true;
  rearBody.receiveShadow = true;
  pitchGroup.add(rearBody);

  // Accent Honda Racing side trim
  const sideAccentGeo = new THREE.BoxGeometry(0.39 * widthScale, 0.04, 0.56);
  geometries.push(sideAccentGeo);
  const sideAccent = new THREE.Mesh(sideAccentGeo, accentMaterial);
  sideAccent.position.set(0, 0.62, 0.42);
  sideAccent.rotation.x = -0.14;
  pitchGroup.add(sideAccent);

  // 4. Stepped Double Scooter Seat (Jok Matic) + Rear Grab Rail (Behel)
  const frontSeatGeo = new THREE.BoxGeometry(0.28 * widthScale, 0.085, 0.36);
  geometries.push(frontSeatGeo);
  const frontSeat = new THREE.Mesh(frontSeatGeo, seatMaterial);
  frontSeat.position.set(0, 0.75, 0.20);
  frontSeat.rotation.x = -0.04;
  frontSeat.castShadow = true;
  pitchGroup.add(frontSeat);

  const rearSeatGeo = new THREE.BoxGeometry(0.25 * widthScale, 0.095, 0.34);
  geometries.push(rearSeatGeo);
  const rearSeat = new THREE.Mesh(rearSeatGeo, seatMaterial);
  rearSeat.position.set(0, 0.80, 0.52);
  rearSeat.rotation.x = -0.08;
  rearSeat.castShadow = true;
  pitchGroup.add(rearSeat);

  // Behel Belakang (Rear Grab Rail)
  const grabGeo = new THREE.TorusGeometry(0.11 * widthScale, 0.018, 8, 16, Math.PI);
  grabGeo.rotateX(Math.PI / 2);
  geometries.push(grabGeo);
  const grabRail = new THREE.Mesh(grabGeo, alloyMaterial);
  grabRail.position.set(0, 0.80, 0.72);
  pitchGroup.add(grabRail);

  // Wide LED Taillight + Rear Fender
  const tailLightGeo = new THREE.BoxGeometry(0.18 * widthScale, 0.05, 0.04);
  geometries.push(tailLightGeo);
  const tailLight = new THREE.Mesh(tailLightGeo, taillightMat);
  tailLight.position.set(0, 0.69, 0.83);
  pitchGroup.add(tailLight);

  const rearFenderGeo = new THREE.BoxGeometry(0.14 * widthScale, 0.22, 0.03);
  geometries.push(rearFenderGeo);
  const rearFender = new THREE.Mesh(rearFenderGeo, secondaryMaterial);
  rearFender.position.set(0, 0.50, 0.89);
  rearFender.rotation.x = 0.42;
  pitchGroup.add(rearFender);

  // 5. Left Side CVT Transmission Housing (Bak CVT khas Matic!)
  const cvtGeo = new THREE.BoxGeometry(0.095, 0.14, 0.56);
  geometries.push(cvtGeo);
  const cvtCover = new THREE.Mesh(cvtGeo, secondaryMaterial);
  cvtCover.position.set(-0.15 * widthScale, 0.28, 0.38);
  cvtCover.castShadow = true;
  pitchGroup.add(cvtCover);

  const cvtBadgeGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.03, 14);
  cvtBadgeGeo.rotateZ(Math.PI / 2);
  geometries.push(cvtBadgeGeo);
  const cvtBadge = new THREE.Mesh(cvtBadgeGeo, alloyMaterial);
  cvtBadge.position.set(-0.19 * widthScale, 0.27, 0.20);
  pitchGroup.add(cvtBadge);

  // Rear Showa Shock Absorbers
  const shockGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.28, 8);
  geometries.push(shockGeo);
  const shockSides = isMaxi || isMid ? [-1, 1] : [-1];
  for (const side of shockSides) {
    const shock = new THREE.Mesh(shockGeo, goldShockMaterial);
    shock.position.set(side * 0.13 * widthScale, 0.44, 0.58);
    shock.rotation.x = 0.25;
    pitchGroup.add(shock);
  }

  // 6. Right Side Scooter Exhaust Muffler (Knalpot Matic + Cover) + Flame
  const exhaustCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.08 * widthScale, 0.24, 0.12),
    new THREE.Vector3(0.16 * widthScale, 0.23, 0.38),
    new THREE.Vector3(0.18 * widthScale, 0.30, 0.62),
    new THREE.Vector3(0.19 * widthScale, 0.36, 0.84),
  ]);
  const exhaustGeo = new THREE.TubeGeometry(exhaustCurve, 12, 0.034, 10, false);
  geometries.push(exhaustGeo);
  const exhaustPipe = new THREE.Mesh(exhaustGeo, alloyMaterial);
  exhaustPipe.castShadow = true;
  pitchGroup.add(exhaustPipe);

  const mufflerGeo = new THREE.CylinderGeometry(0.055, 0.048, 0.34, 12);
  mufflerGeo.rotateX(Math.PI / 2 - 0.18);
  geometries.push(mufflerGeo);
  const muffler = new THREE.Mesh(mufflerGeo, secondaryMaterial);
  muffler.position.set(0.19 * widthScale, 0.33, 0.69);
  muffler.castShadow = true;
  pitchGroup.add(muffler);

  const flameGeo = new THREE.ConeGeometry(0.045, 0.24, 8);
  flameGeo.rotateX(Math.PI / 2);
  geometries.push(flameGeo);
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.85,
  });
  materials.push(flameMat);
  const exhaustFlame = new THREE.Mesh(flameGeo, flameMat);
  exhaustFlame.position.set(0.19 * widthScale, 0.37, 0.96);
  exhaustFlame.visible = false;
  pitchGroup.add(exhaustFlame);

  // 7. Front Steering Assembly (Tameng Depan, Lampu LED, Visor, Stang Matic, Speedometer)
  const frontAssembly = new THREE.Group();
  frontAssembly.position.set(0, frontR, -wheelbaseHalf);
  pitchGroup.add(frontAssembly);
  frontAssembly.add(frontWheel);

  // Front Telescopic Forks
  const forkGeo = new THREE.CylinderGeometry(0.02, 0.018, 0.54, 10);
  geometries.push(forkGeo);
  for (const side of [-1, 1]) {
    const fork = new THREE.Mesh(forkGeo, alloyMaterial);
    fork.position.set(side * 0.085 * widthScale, 0.24, 0.08);
    fork.rotation.x = 0.28;
    frontAssembly.add(fork);
  }

  // Front Fender (Spakbor Depan)
  const fenderGeo = new THREE.CylinderGeometry(frontR + 0.03, frontR + 0.03, 0.14 * widthScale, 12, 1, true, -0.7, 1.4);
  fenderGeo.rotateZ(Math.PI / 2);
  geometries.push(fenderGeo);
  const frontFender = new THREE.Mesh(fenderGeo, paintMaterial);
  frontFender.rotation.x = -0.35;
  frontAssembly.add(frontFender);

  // Iconic Honda Matic Front Leg-Shield / Apron (Tameng Depan)
  const shieldGeo = new THREE.BoxGeometry(0.35 * widthScale, 0.56, 0.22);
  geometries.push(shieldGeo);
  const frontShield = new THREE.Mesh(shieldGeo, paintMaterial);
  frontShield.position.set(0, 0.44, 0.08);
  frontShield.rotation.x = -0.32;
  frontShield.castShadow = true;
  frontAssembly.add(frontShield);

  // Inner Black Leg-Shield Backing (Dek Dalam)
  const innerShieldGeo = new THREE.BoxGeometry(0.32 * widthScale, 0.50, 0.08);
  geometries.push(innerShieldGeo);
  const innerShield = new THREE.Mesh(innerShieldGeo, secondaryMaterial);
  innerShield.position.set(0, 0.43, 0.20);
  innerShield.rotation.x = -0.28;
  frontAssembly.add(innerShield);

  // Headlight Cluster: Retro Round (Scoopy/Stylo) vs Sharp Twin-LED V-Eye (BeAT/Vario/PCX/ADV/Forza)
  if (spec.fairingStyle === 'endurance') {
    const roundLampGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 16);
    roundLampGeo.rotateX(Math.PI / 2);
    geometries.push(roundLampGeo);
    const roundLamp = new THREE.Mesh(roundLampGeo, headlightMat);
    roundLamp.position.set(0, 0.48, -0.05);
    frontAssembly.add(roundLamp);
  } else {
    const eyeGeo = new THREE.BoxGeometry(0.11 * widthScale, 0.034, 0.045);
    geometries.push(eyeGeo);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, headlightMat);
      eye.position.set(side * 0.095 * widthScale, 0.42, -0.05);
      eye.rotation.y = side * -0.24;
      eye.rotation.z = side * 0.2;
      frontAssembly.add(eye);
    }
  }

  // Handlebar Cover (Batok Kepala) & Upright Matic Handlebars (Stang)
  const barGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.60, 8);
  barGeo.rotateZ(Math.PI / 2);
  geometries.push(barGeo);
  const handlebar = new THREE.Mesh(barGeo, secondaryMaterial);
  handlebar.position.set(0, 0.72, 0.19);
  frontAssembly.add(handlebar);

  // Handlebar Batok Cowl (except naked BeAT Street / ADV feel keeps sleek mini cowl)
  const batokGeo = new THREE.BoxGeometry(0.24 * widthScale, 0.13, 0.16);
  geometries.push(batokGeo);
  const batok = new THREE.Mesh(
    batokGeo,
    spec.id === 'honda_beat_street' ? secondaryMaterial : paintMaterial
  );
  batok.position.set(0, 0.73, 0.15);
  batok.rotation.x = -0.25;
  batok.castShadow = true;
  frontAssembly.add(batok);

  // Visor / Windscreen (Tall on Maxi/ADV/PCX, Compact Sport on BeAT/Vario/Scoopy)
  const visorHeight = isMaxi || spec.fairingStyle === 'aero' || spec.fairingStyle === 'prototype' ? 0.34 : 0.14;
  const screenGeo = new THREE.BoxGeometry(0.24 * widthScale, visorHeight, 0.018);
  geometries.push(screenGeo);
  const windscreen = new THREE.Mesh(screenGeo, glassMaterial);
  windscreen.position.set(0, 0.72 + visorHeight * 0.45, 0.05);
  windscreen.rotation.x = -0.45;
  frontAssembly.add(windscreen);

  // Rearview Mirrors (Spion Matic)
  const stemGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6);
  const mirrorGeo = new THREE.BoxGeometry(0.085, 0.048, 0.02);
  geometries.push(stemGeo, mirrorGeo);
  for (const side of [-1, 1]) {
    const stem = new THREE.Mesh(stemGeo, secondaryMaterial);
    stem.position.set(side * 0.24, 0.80, 0.18);
    stem.rotation.z = side * -0.35;
    frontAssembly.add(stem);

    const mir = new THREE.Mesh(mirrorGeo, secondaryMaterial);
    mir.position.set(side * 0.29, 0.87, 0.18);
    mir.rotation.y = side * 0.2;
    frontAssembly.add(mir);
  }

  // Digital Matic Speedometer TFT/LCD Dash
  let cockpitDash: CockpitDashTexture | undefined;
  if (options.detailedCockpit) {
    cockpitDash = new CockpitDashTexture();
    const dashGeo = new THREE.PlaneGeometry(0.17, 0.088);
    geometries.push(dashGeo);
    const dashMat = new THREE.MeshBasicMaterial({ map: cockpitDash.texture });
    materials.push(dashMat);
    const dashMesh = new THREE.Mesh(dashGeo, dashMat);
    dashMesh.position.set(0, 0.78, 0.19);
    dashMesh.rotation.x = -0.68;
    frontAssembly.add(dashMesh);
  }

  // Optional Real-Time Headlight SpotLight
  let headlightBeam: THREE.SpotLight | undefined;
  if (options.withHeadlight && !options.isSoftwareGl) {
    headlightBeam = new THREE.SpotLight(0xe0f2fe, 14, 90, Math.PI / 5, 0.45, 1.4);
    headlightBeam.position.set(0, 0.48, -0.15);
    const target = new THREE.Object3D();
    target.position.set(0, 0.1, -24);
    frontAssembly.add(target);
    headlightBeam.target = target;
    frontAssembly.add(headlightBeam);
  }

  // First-person Camera Anchors (upright scooter riding posture)
  const helmetCamAnchor = new THREE.Object3D();
  helmetCamAnchor.position.set(0, 1.32, 0.02);
  pitchGroup.add(helmetCamAnchor);

  const cockpitCamAnchor = new THREE.Object3D();
  cockpitCamAnchor.position.set(0, 1.12, -0.16);
  pitchGroup.add(cockpitCamAnchor);

  return {
    root,
    leanGroup,
    pitchGroup,
    frontAssembly,
    frontWheel,
    rearWheel,
    exhaustFlame,
    headlightBeam,
    cockpitDash,
    helmetCamAnchor,
    cockpitCamAnchor,
    paintMaterial,
    secondaryMaterial,
    accentMaterial,
    wheelMaterial,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      cockpitDash?.dispose();
    },
  };
}
