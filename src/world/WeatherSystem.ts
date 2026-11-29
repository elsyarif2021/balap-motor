import * as THREE from 'three';
import { ProceduralTextureSet } from '../textures/ProceduralTextures';
import { WeatherType } from '../types';
import { BuiltCircuit } from './CircuitBuilder';

interface WeatherPalette {
  sky: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunElevation: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  wetness: number;
  rainCount: number;
  floodlights: number;
}

const WEATHER_PALETTES: Record<WeatherType, WeatherPalette> = {
  sunny: {
    sky: 0x6cb4ee,
    fogDensity: 0.0011,
    sunColor: 0xfff5e0,
    sunIntensity: 2.8,
    sunElevation: 0.9,
    hemiSky: 0x93c5fd,
    hemiGround: 0x3b4238,
    hemiIntensity: 1.0,
    wetness: 0.0,
    rainCount: 0,
    floodlights: 0.1,
  },
  cloudy: {
    sky: 0x64748b,
    fogDensity: 0.0022,
    sunColor: 0xe2e8f0,
    sunIntensity: 1.4,
    sunElevation: 0.85,
    hemiSky: 0x94a3b8,
    hemiGround: 0x334155,
    hemiIntensity: 1.15,
    wetness: 0.1,
    rainCount: 0,
    floodlights: 0.25,
  },
  sunrise: {
    sky: 0xd97757,
    fogDensity: 0.0018,
    sunColor: 0xffb36b,
    sunIntensity: 2.3,
    sunElevation: 0.25,
    hemiSky: 0xfdba74,
    hemiGround: 0x2e2336,
    hemiIntensity: 0.9,
    wetness: 0.05,
    rainCount: 0,
    floodlights: 0.45,
  },
  sunset: {
    sky: 0xb94d3b,
    fogDensity: 0.002,
    sunColor: 0xff7b47,
    sunIntensity: 2.2,
    sunElevation: 0.2,
    hemiSky: 0xfb7185,
    hemiGround: 0x1e1b2e,
    hemiIntensity: 0.85,
    wetness: 0.05,
    rainCount: 0,
    floodlights: 0.85,
  },
  light_rain: {
    sky: 0x475569,
    fogDensity: 0.0032,
    sunColor: 0xcbd5e1,
    sunIntensity: 1.15,
    sunElevation: 0.7,
    hemiSky: 0x64748b,
    hemiGround: 0x1e293b,
    hemiIntensity: 1.0,
    wetness: 0.65,
    rainCount: 320,
    floodlights: 0.65,
  },
  heavy_rain: {
    sky: 0x283548,
    fogDensity: 0.0046,
    sunColor: 0x94a3b8,
    sunIntensity: 0.85,
    sunElevation: 0.65,
    hemiSky: 0x475569,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.9,
    wetness: 1.0,
    rainCount: 650,
    floodlights: 1.0,
  },
  fog: {
    sky: 0x94a3b8,
    fogDensity: 0.0075,
    sunColor: 0xe2e8f0,
    sunIntensity: 1.0,
    sunElevation: 0.6,
    hemiSky: 0xcbd5e1,
    hemiGround: 0x334155,
    hemiIntensity: 1.1,
    wetness: 0.2,
    rainCount: 0,
    floodlights: 0.5,
  },
  night: {
    sky: 0x070b14,
    fogDensity: 0.0024,
    sunColor: 0x60a5fa,
    sunIntensity: 0.65,
    sunElevation: 0.75,
    hemiSky: 0x1e293b,
    hemiGround: 0x090d16,
    hemiIntensity: 0.72,
    wetness: 0.15,
    rainCount: 0,
    floodlights: 1.5,
  },
};

const _dummy = new THREE.Object3D();
const _tempColor = new THREE.Color();

interface BurstParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  scale: number;
  color: THREE.Color;
}

export class WeatherSystem {
  public sunLight: THREE.DirectionalLight;
  public hemiLight: THREE.HemisphereLight;
  public currentWeather: WeatherType = 'sunny';
  public wetness = 0;

  private rainInst: THREE.InstancedMesh;
  private rainPositions: Float32Array;
  private maxRain = 650;

  private burstInst: THREE.InstancedMesh;
  private bursts: BurstParticle[] = [];
  private maxBursts = 140;
  private nextBurstIdx = 0;

  private dynamicTimer = 0;
  private dynamicEnabled = false;
  private weatherCycle: WeatherType[] = ['sunny', 'cloudy', 'light_rain', 'sunset'];
  private weatherCycleIdx = 0;

  private skyColor = new THREE.Color(0x6cb4ee);

  constructor(
    private scene: THREE.Scene,
    textures: ProceduralTextureSet,
    private isSoftwareGl: boolean
  ) {
    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x3b4238, 1.0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.8);
    this.sunLight.position.set(60, 95, 40);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.camera.near = 1;
      this.sunLight.shadow.camera.far = 220;
      const d = 42;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Rain InstancedMesh
    const rainGeo = new THREE.PlaneGeometry(0.03, 0.75);
    const rainMat = new THREE.MeshBasicMaterial({
      map: textures.rainStreakMap,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rainInst = new THREE.InstancedMesh(rainGeo, rainMat, this.maxRain);
    this.rainInst.frustumCulled = false;
    this.rainInst.count = 0;
    this.rainPositions = new Float32Array(this.maxRain * 3);
    for (let i = 0; i < this.maxRain; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 32;
      this.rainPositions[i * 3 + 1] = Math.random() * 14;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 32;
    }
    this.scene.add(this.rainInst);

    // Tire smoke / sparks / gravel burst InstancedMesh
    const burstGeo = new THREE.DodecahedronGeometry(0.14, 0);
    const burstMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    this.burstInst = new THREE.InstancedMesh(burstGeo, burstMat, this.maxBursts);
    this.burstInst.frustumCulled = false;
    for (let i = 0; i < this.maxBursts; i++) {
      this.bursts.push({
        active: false,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.4,
        scale: 0,
        color: new THREE.Color(0xffffff),
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.burstInst.setMatrixAt(i, _dummy.matrix);
      this.burstInst.setColorAt(i, _tempColor.set(0xffffff));
    }
    this.scene.add(this.burstInst);
  }

  public applyWeather(
    weather: WeatherType,
    dynamicWeather: boolean,
    circuit: BuiltCircuit | null,
    effectsEnabled: boolean
  ): void {
    this.currentWeather = weather;
    this.dynamicEnabled = dynamicWeather;
    this.dynamicTimer = 0;
    const pal = WEATHER_PALETTES[weather];
    this.wetness = pal.wetness;

    this.skyColor.setHex(pal.sky);
    this.scene.background = this.skyColor;
    this.scene.fog = new THREE.FogExp2(pal.sky, pal.fogDensity);

    this.sunLight.color.setHex(pal.sunColor);
    this.sunLight.intensity = pal.sunIntensity;
    this.hemiLight.color.setHex(pal.hemiSky);
    this.hemiLight.groundColor.setHex(pal.hemiGround);
    this.hemiLight.intensity = pal.hemiIntensity;

    this.rainInst.count = effectsEnabled ? pal.rainCount : 0;

    if (circuit) {
      // Wet asphalt sheen
      circuit.asphaltMaterial.roughness = THREE.MathUtils.lerp(0.82, 0.2, pal.wetness);
      circuit.asphaltMaterial.metalness = THREE.MathUtils.lerp(0.05, 0.35, pal.wetness);

      circuit.floodlightGlows.forEach((mesh) => {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = pal.floodlights * 2.5;
      });
      circuit.floodlightPoints.forEach((pt) => {
        pt.intensity = pal.floodlights * 220;
      });
    }
  }

  public applyGarageLighting(): void {
    this.skyColor.setHex(0x070a10);
    this.scene.background = this.skyColor;
    this.scene.fog = new THREE.FogExp2(0x070a10, 0.032);
    this.sunLight.color.setHex(0xfff1e0);
    this.sunLight.intensity = 2.4;
    this.sunLight.position.set(4, 7, 5);
    this.sunLight.target.position.set(0, 0.5, 0);
    this.hemiLight.color.setHex(0x60a5fa);
    this.hemiLight.groundColor.setHex(0x1e1b2e);
    this.hemiLight.intensity = 0.85;
    this.rainInst.count = 0;
  }

  public spawnBurst(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: number,
    scale: number,
    life: number
  ): void {
    const p = this.bursts[this.nextBurstIdx];
    this.nextBurstIdx = (this.nextBurstIdx + 1) % this.maxBursts;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.life = life;
    p.scale = scale;
    p.color.setHex(colorHex);
  }

  public update(
    dt: number,
    focusPos: THREE.Vector3,
    camera: THREE.Camera,
    circuit: BuiltCircuit | null,
    effectsEnabled: boolean
  ): void {
    // Follow focusPos with tight shadow frustum
    const pal = WEATHER_PALETTES[this.currentWeather];
    const sunY = Math.sin(pal.sunElevation * Math.PI * 0.5) * 95;
    const sunXZ = Math.cos(pal.sunElevation * Math.PI * 0.5) * 95;
    this.sunLight.position.set(focusPos.x + sunXZ * 0.7, focusPos.y + Math.max(18, sunY), focusPos.z + sunXZ * 0.5);
    this.sunLight.target.position.copy(focusPos);

    // Dynamic weather progression during race
    if (this.dynamicEnabled && circuit) {
      this.dynamicTimer += dt;
      if (this.dynamicTimer > 28) {
        this.dynamicTimer = 0;
        this.weatherCycleIdx = (this.weatherCycleIdx + 1) % this.weatherCycle.length;
        this.applyWeather(this.weatherCycle[this.weatherCycleIdx], true, circuit, effectsEnabled);
      }
    }

    // Update Rain Streaks around focusPos
    if (this.rainInst.count > 0) {
      const camYaw = Math.atan2(
        camera.position.x - focusPos.x,
        camera.position.z - focusPos.z
      );
      for (let i = 0; i < this.rainInst.count; i++) {
        const idx = i * 3;
        this.rainPositions[idx + 1] -= dt * 26;
        if (this.rainPositions[idx + 1] < -1) {
          this.rainPositions[idx] = (Math.random() - 0.5) * 30;
          this.rainPositions[idx + 1] = 12 + Math.random() * 4;
          this.rainPositions[idx + 2] = (Math.random() - 0.5) * 30;
        }
        _dummy.position.set(
          focusPos.x + this.rainPositions[idx],
          focusPos.y + this.rainPositions[idx + 1],
          focusPos.z + this.rainPositions[idx + 2]
        );
        _dummy.rotation.set(0, camYaw, 0.12);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        this.rainInst.setMatrixAt(i, _dummy.matrix);
      }
      this.rainInst.instanceMatrix.needsUpdate = true;
    }

    // Update Tire Smoke / Sparks / Gravel Bursts
    let burstDirty = false;
    for (let i = 0; i < this.maxBursts; i++) {
      const b = this.bursts[i];
      if (!b.active) continue;
      burstDirty = true;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.burstInst.setMatrixAt(i, _dummy.matrix);
      } else {
        b.pos.addScaledVector(b.vel, dt);
        b.vel.y -= dt * 2.5;
        const t = b.age / b.life;
        const s = b.scale * (1 - t * 0.7);
        _dummy.position.copy(b.pos);
        _dummy.rotation.set(b.age * 4, b.age * 3, 0);
        _dummy.scale.setScalar(s);
        _dummy.updateMatrix();
        this.burstInst.setMatrixAt(i, _dummy.matrix);
        this.burstInst.setColorAt(i, b.color);
      }
    }
    if (burstDirty) {
      this.burstInst.instanceMatrix.needsUpdate = true;
      if (this.burstInst.instanceColor) this.burstInst.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.rainInst.geometry.dispose();
    (this.rainInst.material as THREE.Material).dispose();
    this.burstInst.geometry.dispose();
    (this.burstInst.material as THREE.Material).dispose();
  }
}
