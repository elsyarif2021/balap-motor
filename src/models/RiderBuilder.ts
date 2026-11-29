import * as THREE from 'three';
import { RiderCustomization } from '../types';

export interface RiderRig {
  root: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  suitPrimaryMat: THREE.MeshStandardMaterial;
  suitSecondaryMat: THREE.MeshStandardMaterial;
  helmetMat: THREE.MeshPhysicalMaterial;
  visorMat: THREE.MeshPhysicalMaterial;
  gearMat: THREE.MeshStandardMaterial;
  updatePose: (params: {
    leanRad: number;
    speedRatio: number;
    braking: boolean;
    celebrating: boolean;
    time: number;
  }) => void;
  dispose: () => void;
}

export function buildRider(config: RiderCustomization): RiderRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const root = new THREE.Group();
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.88, 0.3);
  root.add(torsoGroup);

  const suitPrimaryMat = new THREE.MeshStandardMaterial({
    color: config.suitPrimary,
    roughness: 0.52,
    metalness: 0.08,
  });
  const suitSecondaryMat = new THREE.MeshStandardMaterial({
    color: config.suitSecondary,
    roughness: 0.68,
    metalness: 0.05,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: config.helmetColor,
    roughness: 0.14,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: config.visorColor,
    roughness: 0.08,
    metalness: 0.88,
    clearcoat: 1.0,
  });
  const gearMat = new THREE.MeshStandardMaterial({
    color: config.glovesBootsColor,
    roughness: 0.45,
    metalness: 0.2,
  });
  materials.push(suitPrimaryMat, suitSecondaryMat, helmetMat, visorMat, gearMat);

  // Pelvis seated on matic jok
  const pelvisGeo = new THREE.BoxGeometry(0.26, 0.14, 0.22);
  geometries.push(pelvisGeo);
  const pelvis = new THREE.Mesh(pelvisGeo, suitSecondaryMat);
  pelvis.position.set(0, 0.83, 0.22);
  pelvis.castShadow = true;
  root.add(pelvis);

  // Torso (upright sporty Honda Matic riding posture)
  const chestGeo = new THREE.CapsuleGeometry(0.14, 0.30, 6, 12);
  geometries.push(chestGeo);
  const chest = new THREE.Mesh(chestGeo, suitPrimaryMat);
  chest.position.set(0, 0.21, -0.05);
  chest.rotation.x = -0.28;
  chest.scale.set(1.12, 1, 0.82);
  chest.castShadow = true;
  torsoGroup.position.set(0, 0.85, 0.20);
  torsoGroup.add(chest);

  // Back protector / racing jacket pad
  const humpGeo = new THREE.ConeGeometry(0.08, 0.24, 8);
  geometries.push(humpGeo);
  const hump = new THREE.Mesh(humpGeo, suitSecondaryMat);
  hump.position.set(0, 0.26, 0.04);
  hump.rotation.x = -0.62;
  torsoGroup.add(hump);

  // Helmet Group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.46, -0.14);
  torsoGroup.add(headGroup);

  const helmetGeo = new THREE.SphereGeometry(0.135, 18, 14);
  geometries.push(helmetGeo);
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.scale.set(0.92, 1.02, 1.12);
  helmet.castShadow = true;
  headGroup.add(helmet);

  // Reflective Visor
  const visorGeo = new THREE.SphereGeometry(0.137, 14, 10, -Math.PI * 0.85, Math.PI * 0.7, 0.28, 0.55);
  geometries.push(visorGeo);
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.rotation.y = Math.PI;
  headGroup.add(visor);

  // Helmet Rear Aero Spoiler
  const spoilerGeo = new THREE.BoxGeometry(0.11, 0.03, 0.1);
  geometries.push(spoilerGeo);
  const spoiler = new THREE.Mesh(spoilerGeo, gearMat);
  spoiler.position.set(0, 0.06, 0.12);
  spoiler.rotation.x = 0.25;
  headGroup.add(spoiler);

  // Arms reaching upright matic handlebars
  const armGeo = new THREE.CapsuleGeometry(0.046, 0.36, 4, 8);
  const gloveGeo = new THREE.SphereGeometry(0.046, 8, 8);
  geometries.push(armGeo, gloveGeo);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(armGeo, suitPrimaryMat);
    arm.position.set(side * 0.21, 0.18, -0.30);
    arm.rotation.x = 1.25;
    arm.rotation.z = side * -0.14;
    arm.castShadow = true;
    torsoGroup.add(arm);

    const glove = new THREE.Mesh(gloveGeo, gearMat);
    glove.position.set(side * 0.24, 0.12, -0.49);
    torsoGroup.add(glove);
  }

  // Scooter Leg Ergonomics (knees bent cleanly, boots resting forward on floorboard)
  const thighGeo = new THREE.CapsuleGeometry(0.066, 0.28, 4, 8);
  const shinGeo = new THREE.CapsuleGeometry(0.054, 0.30, 4, 8);
  const bootGeo = new THREE.BoxGeometry(0.09, 0.075, 0.21);
  geometries.push(thighGeo, shinGeo, bootGeo);

  const makeLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.12, 0.79, 0.18);

    const thigh = new THREE.Mesh(thighGeo, suitSecondaryMat);
    thigh.position.set(side * 0.04, -0.08, -0.16);
    thigh.rotation.x = 1.35;
    thigh.rotation.z = side * -0.12;
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Mesh(shinGeo, suitPrimaryMat);
    shin.position.set(side * 0.04, -0.29, -0.32);
    shin.rotation.x = 0.08;
    leg.add(shin);

    const boot = new THREE.Mesh(bootGeo, gearMat);
    boot.position.set(side * 0.04, -0.47, -0.34);
    leg.add(boot);

    root.add(leg);
    return leg;
  };

  const leftKnee = makeLeg(-1);
  const rightKnee = makeLeg(1);

  return {
    root,
    torsoGroup,
    headGroup,
    leftKnee,
    rightKnee,
    suitPrimaryMat,
    suitSecondaryMat,
    helmetMat,
    visorMat,
    gearMat,
    updatePose: ({ leanRad, speedRatio, braking, celebrating, time }) => {
      const hangFactor = THREE.MathUtils.clamp(leanRad / 0.9, -1, 1);
      const tuck = braking ? 0.0 : THREE.MathUtils.clamp(speedRatio, 0, 1);

      torsoGroup.position.x = -hangFactor * 0.14;
      torsoGroup.position.y = 0.85 - tuck * 0.05 + (braking ? 0.04 : 0);
      torsoGroup.rotation.x = -tuck * 0.20 + (braking ? 0.14 : 0);
      torsoGroup.rotation.z = hangFactor * 0.24;

      if (celebrating) {
        torsoGroup.rotation.x = 0.2 + Math.sin(time * 8) * 0.06;
      }

      headGroup.rotation.z = -hangFactor * 0.30;
      headGroup.rotation.y = hangFactor * 0.22;
      headGroup.rotation.x = tuck * 0.16;

      leftKnee.rotation.z = hangFactor > 0.15 ? hangFactor * 0.34 : 0;
      rightKnee.rotation.z = hangFactor < -0.15 ? hangFactor * 0.34 : 0;
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
