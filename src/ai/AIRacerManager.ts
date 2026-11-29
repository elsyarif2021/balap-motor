import * as THREE from 'three';
import { AI_RIDERS, BIKES } from '../constants';
import { buildMotorcycle, MotorcycleRig } from '../models/MotorcycleBuilder';
import { buildRider, RiderRig } from '../models/RiderBuilder';
import { ProceduralTextureSet } from '../textures/ProceduralTextures';
import { AIPersonality, BikeClass, DifficultyLevel, RacerResult } from '../types';
import { TrackSplineLUT } from '../world/CircuitBuilder';

export interface AIRacer {
  id: string;
  name: string;
  number: number;
  team: string;
  personality: AIPersonality;
  rig: MotorcycleRig;
  rider: RiderRig;
  position: THREE.Vector3;
  yaw: number;
  leanRad: number;
  speedMs: number;
  wheelAngle: number;
  splineU: number;
  prevU: number;
  lateral: number;
  targetLateral: number;
  lap: number;
  totalProgress: number;
  bestLapMs: number;
  lapStartMs: number;
  finished: boolean;
  finishTimeMs: number;
  skillFactor: number;
  mistakeTimer: number;
}

const _p0 = new THREE.Vector3();
const _t0 = new THREE.Vector3();
const _r0 = new THREE.Vector3();
const _pAhead = new THREE.Vector3();
const _tAhead = new THREE.Vector3();
const _rAhead = new THREE.Vector3();

export class AIRacerManager {
  public racers: AIRacer[] = [];
  private group = new THREE.Group();

  constructor(private scene: THREE.Scene, private textures: ProceduralTextureSet) {
    this.scene.add(this.group);
  }

  public spawnGrid(params: {
    count: number;
    bikeClass: BikeClass;
    difficulty: DifficultyLevel;
    lut: TrackSplineLUT;
    trackWidth: number;
    isSoftwareGl: boolean;
  }): void {
    this.clear();

    const classBikes = BIKES.filter((b) => b.bikeClass === params.bikeClass);
    const diffMult =
      params.difficulty === 'beginner'
        ? 0.72
        : params.difficulty === 'normal'
          ? 0.86
          : params.difficulty === 'pro'
            ? 0.96
            : 1.05;

    const totalGrid = Math.min(23, Math.max(0, params.count));
    for (let i = 0; i < totalGrid; i++) {
      const template = AI_RIDERS[i % AI_RIDERS.length];
      const spec = classBikes[i % classBikes.length] ?? BIKES[0];
      const rig = buildMotorcycle(
        spec,
        {
          primaryColor: template.primaryColor,
          secondaryColor: template.secondaryColor,
          accentColor: '#dfff00',
          wheelColor: '#1b222c',
          racingNumber: template.number,
          finish: 'gloss',
        },
        this.textures,
        { detailedCockpit: false, withHeadlight: false, isSoftwareGl: params.isSoftwareGl }
      );
      const rider = buildRider({
        name: template.name,
        nationality: 'INT',
        number: template.number,
        helmetColor: template.primaryColor,
        visorColor: '#00b7ff',
        suitPrimary: template.primaryColor,
        suitSecondary: template.secondaryColor,
        glovesBootsColor: '#dfff00',
      });
      rig.pitchGroup.add(rider.root);
      this.group.add(rig.root);

      // Staggered MotoGP 3-wide grid behind start line (player starts P12 or last row)
      const row = Math.floor(i / 3) + 1;
      const col = (i % 3) - 1; // -1, 0, +1
      const gridDist = 6 + row * 4.5;
      const u = (1 - gridDist / params.lut.totalLength) % 1;
      const lateral = col * Math.min(3.2, params.trackWidth * 0.22);

      params.lut.sampleAt(u, _p0, _t0, _r0);
      const pos = _p0.clone().addScaledVector(_r0, lateral);
      const yaw = Math.atan2(_t0.x, _t0.z);

      rig.root.position.copy(pos);
      rig.root.rotation.y = yaw;

      // Spread AI skill realistically across the grid
      const paceSpread = 1.03 - (i / Math.max(1, totalGrid)) * 0.14;
      const personalityBonus =
        template.personality === 'speedster'
          ? 1.02
          : template.personality === 'consistent'
            ? 1.0
            : 0.99;

      this.racers.push({
        id: `ai_${i}`,
        name: template.name,
        number: template.number,
        team: template.team,
        personality: template.personality,
        rig,
        rider,
        position: pos,
        yaw,
        leanRad: 0,
        speedMs: 0,
        wheelAngle: 0,
        splineU: u,
        prevU: u,
        lateral,
        targetLateral: lateral,
        lap: 1,
        totalProgress: u - 1,
        bestLapMs: 0,
        lapStartMs: 0,
        finished: false,
        finishTimeMs: 0,
        skillFactor: diffMult * paceSpread * personalityBonus,
        mistakeTimer: 8 + Math.random() * 18,
      });
    }
  }

  public update(
    dt: number,
    lut: TrackSplineLUT,
    trackWidth: number,
    weatherGrip: number,
    raceElapsedMs: number,
    totalLaps: number,
    canMove: boolean,
    playerPos: THREE.Vector3,
    playerU: number,
    classMaxSpeedMs: number
  ): void {
    const halfW = trackWidth * 0.5 - 1.6;

    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      if (!canMove) {
        r.rig.root.position.copy(r.position);
        r.rig.root.rotation.y = r.yaw;
        continue;
      }

      // Lookahead curvature (15m to 65m ahead)
      const lookU = (r.splineU + 38 / lut.totalLength) % 1;
      const farU = (r.splineU + 78 / lut.totalLength) % 1;
      const curvNear = lut.sampleAt(lookU, _p0, _t0, _r0);
      const curvFar = lut.sampleAt(farU, _pAhead, _tAhead, _rAhead);
      const peakCurv = Math.max(Math.abs(curvNear), Math.abs(curvFar) * 0.85);

      // Optimal racing line: hug inside of corners
      const apexOffset = THREE.MathUtils.clamp(-curvNear * 4.5, -halfW * 0.75, halfW * 0.75);
      let desiredLat = apexOffset;

      // Occasional believable mistake (slightly wide)
      r.mistakeTimer -= dt;
      if (r.mistakeTimer <= 0) {
        r.mistakeTimer = 10 + Math.random() * 20;
        desiredLat += (Math.random() - 0.5) * 3.5;
      }

      // Overtaking / Collision avoidance with nearby bikes
      for (let j = 0; j < this.racers.length; j++) {
        if (i === j) continue;
        const other = this.racers[j];
        const du = ((other.splineU - r.splineU + 1.5) % 1) - 0.5;
        if (du > 0 && du * lut.totalLength < 14 && Math.abs(other.lateral - r.lateral) < 2.2) {
          const passDir = r.lateral >= other.lateral ? 1 : -1;
          desiredLat = THREE.MathUtils.clamp(other.lateral + passDir * 2.8, -halfW, halfW);
        }
      }
      // Avoid player collision
      const dPlayerU = ((playerU - r.splineU + 1.5) % 1) - 0.5;
      if (dPlayerU > 0 && dPlayerU * lut.totalLength < 12) {
        const distSq = r.position.distanceToSquared(playerPos);
        if (distSq < 18) {
          desiredLat = r.lateral > 0 ? Math.min(halfW, r.lateral + 2.5) : Math.max(-halfW, r.lateral - 2.5);
        }
      }

      r.targetLateral = THREE.MathUtils.lerp(r.targetLateral, desiredLat, 1 - Math.exp(-3.5 * dt));
      r.lateral = THREE.MathUtils.lerp(r.lateral, r.targetLateral, 1 - Math.exp(-3.0 * dt));

      // Target cornering & straightaway speed
      const cornerSpeedLimit = THREE.MathUtils.clamp(
        classMaxSpeedMs * (1.0 - peakCurv * 0.52),
        22,
        classMaxSpeedMs
      );
      const targetSpeed = cornerSpeedLimit * r.skillFactor * (0.85 + 0.15 * weatherGrip);
      const accelRate = targetSpeed > r.speedMs ? 19 : 26;
      r.speedMs = THREE.MathUtils.lerp(r.speedMs, targetSpeed, 1 - Math.exp(-(accelRate / 18) * dt));

      // Advance along spline
      r.prevU = r.splineU;
      r.splineU = (r.splineU + (r.speedMs * dt) / lut.totalLength) % 1;

      // Lap detection
      if (r.prevU > 0.85 && r.splineU < 0.15) {
        if (r.lapStartMs > 0) {
          const lapMs = raceElapsedMs - r.lapStartMs;
          if (lapMs > 5000 && (r.bestLapMs === 0 || lapMs < r.bestLapMs)) {
            r.bestLapMs = lapMs;
          }
        }
        r.lapStartMs = raceElapsedMs;
        if (!r.finished) {
          if (r.lap >= totalLaps) {
            r.finished = true;
            r.finishTimeMs = raceElapsedMs;
          } else {
            r.lap++;
          }
        }
      }
      r.totalProgress = r.finished ? totalLaps + 1 - r.finishTimeMs * 0.000001 : (r.lap - 1) + r.splineU;

      // Sample world transform
      const curCurv = lut.sampleAt(r.splineU, _p0, _t0, _r0);
      r.position.copy(_p0).addScaledVector(_r0, r.lateral);
      const targetYaw = Math.atan2(_t0.x, _t0.z);
      const yawDiff = Math.atan2(Math.sin(targetYaw - r.yaw), Math.cos(targetYaw - r.yaw));
      r.yaw += yawDiff * Math.min(1, dt * 8);

      const targetLean = THREE.MathUtils.clamp(-curCurv * (r.speedMs / 55) * 0.9, -0.88, 0.88);
      r.leanRad = THREE.MathUtils.lerp(r.leanRad, targetLean, 1 - Math.exp(-7 * dt));

      r.wheelAngle += (r.speedMs / 0.31) * dt;

      // Update 3D Rig
      r.rig.root.position.copy(r.position);
      r.rig.root.rotation.y = r.yaw;
      r.rig.leanGroup.rotation.z = r.leanRad;
      r.rig.frontWheel.rotation.x = -r.wheelAngle;
      r.rig.rearWheel.rotation.x = -r.wheelAngle;
      r.rider.updatePose({
        leanRad: r.leanRad,
        speedRatio: r.speedMs / classMaxSpeedMs,
        braking: targetSpeed < r.speedMs - 3,
        celebrating: r.finished,
        time: raceElapsedMs * 0.001,
      });
    }
  }

  public getResults(
    playerName: string,
    playerNumber: number,
    playerTeam: string,
    playerTotalProgress: number,
    playerBestLapMs: number,
    playerFinished: boolean,
    playerFinishMs: number
  ): RacerResult[] {
    const all: {
      id: string;
      name: string;
      number: number;
      team: string;
      isPlayer: boolean;
      progress: number;
      totalTimeMs: number;
      bestLapMs: number;
      finished: boolean;
    }[] = [
      {
        id: 'player',
        name: playerName,
        number: playerNumber,
        team: playerTeam,
        isPlayer: true,
        progress: playerTotalProgress,
        totalTimeMs: playerFinishMs,
        bestLapMs: playerBestLapMs,
        finished: playerFinished,
      },
      ...this.racers.map((r) => ({
        id: r.id,
        name: r.name,
        number: r.number,
        team: r.team,
        isPlayer: false,
        progress: r.totalProgress,
        totalTimeMs: r.finishTimeMs,
        bestLapMs: r.bestLapMs,
        finished: r.finished,
      })),
    ];

    all.sort((a, b) => b.progress - a.progress);
    return all.map((entry, idx) => ({
      id: entry.id,
      name: entry.name,
      number: entry.number,
      team: entry.team,
      isPlayer: entry.isPlayer,
      position: idx + 1,
      totalTimeMs: entry.totalTimeMs,
      bestLapMs: entry.bestLapMs,
      finished: entry.finished,
    }));
  }

  public clear(): void {
    for (const r of this.racers) {
      this.group.remove(r.rig.root);
      r.rig.dispose();
      r.rider.dispose();
    }
    this.racers = [];
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.group);
  }
}
