import * as THREE from 'three';
import { ProceduralTextureSet } from '../textures/ProceduralTextures';
import { BikeCustomization, BikeSpec, RiderCustomization } from '../types';
import { buildMotorcycle, MotorcycleRig } from '../models/MotorcycleBuilder';
import { buildRider, RiderRig } from '../models/RiderBuilder';

export class GarageShowcaseScene {
  public group = new THREE.Group();
  public turntable = new THREE.Group();
  private bikeRig: MotorcycleRig | null = null;
  private riderRig: RiderRig | null = null;
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private orbitYaw = 0.65;
  private orbitPitch = 0.24;
  private orbitDistance = 3.2;
  private targetYaw = 0.65;
  private targetPitch = 0.24;
  private targetDistance = 3.2;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private isSoftwareGl: boolean;

  constructor(private textures: ProceduralTextureSet, isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;
    this.buildEnvironment();
  }

  private buildEnvironment(): void {
    // Grounded epoxy floor
    const floorGeo = new THREE.CircleGeometry(18, 48);
    floorGeo.rotateX(-Math.PI / 2);
    this.geometries.push(floorGeo);
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.textures.garageFloorMap,
      roughness: 0.28,
      metalness: 0.35,
    });
    this.materials.push(floorMat);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    this.group.add(floor);

    // Turntable podium (height = 0.08m, bike sits at y = 0.08m)
    const podiumGeo = new THREE.CylinderGeometry(1.55, 1.68, 0.08, 48);
    this.geometries.push(podiumGeo);
    const podiumMat = new THREE.MeshStandardMaterial({
      map: this.textures.carbonMap,
      bumpMap: this.textures.carbonBump,
      bumpScale: 0.01,
      roughness: 0.36,
      metalness: 0.4,
    });
    this.materials.push(podiumMat);
    const podium = new THREE.Mesh(podiumGeo, podiumMat);
    podium.position.y = 0.04;
    podium.receiveShadow = true;
    this.turntable.add(podium);

    // Neon red glowing ring around podium
    const ringGeo = new THREE.TorusGeometry(1.62, 0.018, 10, 64);
    ringGeo.rotateX(Math.PI / 2);
    this.geometries.push(ringGeo);
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#ef1a2d',
      emissive: '#ef1a2d',
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    this.materials.push(ringMat);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.075;
    this.turntable.add(ring);

    this.group.add(this.turntable);

    // Curved Carbon Garage Back Wall + Sponsor Panels
    const wallGeo = new THREE.CylinderGeometry(9.5, 9.5, 5.2, 32, 1, true, Math.PI * 0.6, Math.PI * 0.8);
    this.geometries.push(wallGeo);
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#0e131c',
      map: this.textures.carbonMap,
      roughness: 0.55,
      metalness: 0.25,
      side: THREE.BackSide,
    });
    this.materials.push(wallMat);
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.y = 2.6;
    this.group.add(wall);

    // Overhead illuminated truss strips
    const stripGeo = new THREE.BoxGeometry(3.8, 0.08, 0.24);
    this.geometries.push(stripGeo);
    const stripMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#e0f2fe',
      emissiveIntensity: 2.4,
    });
    const redStripMat = new THREE.MeshStandardMaterial({
      color: '#ef1a2d',
      emissive: '#ef1a2d',
      emissiveIntensity: 2.0,
    });
    this.materials.push(stripMat, redStripMat);

    for (let i = -1; i <= 1; i++) {
      const strip = new THREE.Mesh(stripGeo, i === 0 ? stripMat : redStripMat);
      strip.position.set(0, 3.6, i * 1.4);
      this.group.add(strip);
    }

    // Sponsor back wall boards
    const boardGeo = new THREE.PlaneGeometry(2.6, 0.65);
    this.geometries.push(boardGeo);
    this.textures.sponsorMaps.forEach((tex, i) => {
      const angle = (i - 1.5) * 0.34;
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 });
      this.materials.push(mat);
      const board = new THREE.Mesh(boardGeo, mat);
      board.position.set(Math.sin(angle) * 8.6, 1.9, -Math.cos(angle) * 8.6);
      board.lookAt(0, 1.9, 0);
      this.group.add(board);
    });

    // Garage accent lights
    const redAccent = new THREE.PointLight(0xef1a2d, 14, 14);
    redAccent.position.set(-3.2, 2.2, -2.5);
    const blueAccent = new THREE.PointLight(0x00b4ff, 12, 14);
    blueAccent.position.set(3.2, 2.0, -2.0);
    this.group.add(redAccent, blueAccent);
  }

  public setShowcaseSubject(
    bike: BikeSpec,
    bikeCustom: BikeCustomization,
    riderCustom: RiderCustomization,
    showRider: boolean
  ): void {
    if (this.bikeRig) {
      this.turntable.remove(this.bikeRig.root);
      this.bikeRig.dispose();
      this.bikeRig = null;
    }
    if (this.riderRig) {
      this.turntable.remove(this.riderRig.root);
      this.riderRig.dispose();
      this.riderRig = null;
    }

    this.bikeRig = buildMotorcycle(bike, bikeCustom, this.textures, {
      detailedCockpit: true,
      withHeadlight: false,
      isSoftwareGl: this.isSoftwareGl,
    });
    this.bikeRig.root.position.y = 0.08;
    this.bikeRig.leanGroup.rotation.z = 0.08; // Slight paddock stand tilt
    this.turntable.add(this.bikeRig.root);

    if (showRider) {
      this.riderRig = buildRider(riderCustom);
      this.riderRig.root.position.y = 0.08;
      this.riderRig.root.rotation.z = 0.08;
      this.riderRig.updatePose({
        leanRad: 0.1,
        speedRatio: 0.2,
        braking: false,
        celebrating: false,
        time: 0,
      });
      this.turntable.add(this.riderRig.root);
    }
  }

  public onPointerDown(clientX: number, clientY: number): void {
    this.dragging = true;
    this.lastX = clientX;
    this.lastY = clientY;
  }

  public onPointerMove(clientX: number, clientY: number): void {
    if (!this.dragging) return;
    const dx = clientX - this.lastX;
    const dy = clientY - this.lastY;
    this.lastX = clientX;
    this.lastY = clientY;
    this.targetYaw -= dx * 0.008;
    this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.005, 0.06, 0.85);
  }

  public onPointerUp(): void {
    this.dragging = false;
  }

  public onWheel(deltaY: number): void {
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance + deltaY * 0.002,
      1.8,
      5.2
    );
  }

  public setFocusPart(part: 'full' | 'front' | 'engine' | 'rear' | 'rider'): void {
    if (part === 'full') {
      this.targetDistance = 3.2;
      this.targetPitch = 0.24;
    } else if (part === 'front') {
      this.targetYaw = 0.35;
      this.targetDistance = 2.05;
      this.targetPitch = 0.22;
    } else if (part === 'engine') {
      this.targetYaw = 1.45;
      this.targetDistance = 1.95;
      this.targetPitch = 0.16;
    } else if (part === 'rear') {
      this.targetYaw = 2.6;
      this.targetDistance = 2.15;
      this.targetPitch = 0.2;
    } else if (part === 'rider') {
      this.targetYaw = 0.5;
      this.targetDistance = 2.4;
      this.targetPitch = 0.32;
    }
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, mode: 'title' | 'garage'): void {
    if (mode === 'title') {
      this.turntable.rotation.y += dt * 0.22;
      const pan = Math.sin(performance.now() * 0.00025) * 0.2;
      camera.position.set(2.1 + pan, 1.38, 2.75);
      camera.lookAt(-0.45, 0.72, 0);
    } else {
      this.turntable.rotation.y += dt * 0.08;
      const damp = 1 - Math.exp(-10 * dt);
      this.orbitYaw = THREE.MathUtils.lerp(this.orbitYaw, this.targetYaw, damp);
      this.orbitPitch = THREE.MathUtils.lerp(this.orbitPitch, this.targetPitch, damp);
      this.orbitDistance = THREE.MathUtils.lerp(this.orbitDistance, this.targetDistance, damp);

      const cx = Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDistance;
      const cy = 0.68 + Math.sin(this.orbitPitch) * this.orbitDistance;
      const cz = Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDistance;
      camera.position.set(cx, cy, cz);
      camera.lookAt(0, 0.7, 0);
    }
  }

  public dispose(): void {
    this.bikeRig?.dispose();
    this.riderRig?.dispose();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
