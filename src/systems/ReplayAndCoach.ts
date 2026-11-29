import * as THREE from 'three';
import { buildRider, RiderRig } from '../models/RiderBuilder';
import { LanguageCode, RaceTelemetrySummary, RacerResult } from '../types';

export interface ReplayFrame {
  t: number;
  pPos: [number, number, number];
  pYaw: number;
  pLean: number;
  pPitch: number;
  pWheel: number;
  pSpeed: number;
  pU: number;
  ais: { x: number; y: number; z: number; yaw: number; lean: number; wheel: number }[];
}

export class ReplayManager {
  public frames: ReplayFrame[] = [];
  private sampleAccum = 0;
  private readonly maxFrames = 2400; // ~240s at 10Hz

  public clear(): void {
    this.frames = [];
    this.sampleAccum = 0;
  }

  public recordStep(
    dt: number,
    t: number,
    player: {
      pos: THREE.Vector3;
      yaw: number;
      lean: number;
      pitch: number;
      wheel: number;
      speed: number;
      u: number;
    },
    ais: {
      pos: THREE.Vector3;
      yaw: number;
      lean: number;
      wheel: number;
    }[]
  ): void {
    this.sampleAccum += dt;
    if (this.sampleAccum < 0.1) return;
    this.sampleAccum = 0;
    if (this.frames.length >= this.maxFrames) this.frames.shift();
    this.frames.push({
      t,
      pPos: [player.pos.x, player.pos.y, player.pos.z],
      pYaw: player.yaw,
      pLean: player.lean,
      pPitch: player.pitch,
      pWheel: player.wheel,
      pSpeed: player.speed,
      pU: player.u,
      ais: ais.map((a) => ({
        x: a.pos.x,
        y: a.pos.y,
        z: a.pos.z,
        yaw: a.yaw,
        lean: a.lean,
        wheel: a.wheel,
      })),
    });
  }

  public getDuration(): number {
    if (this.frames.length < 2) return 0;
    return this.frames[this.frames.length - 1].t;
  }

  public sampleAt(timeSec: number): ReplayFrame | null {
    if (this.frames.length === 0) return null;
    if (this.frames.length === 1) return this.frames[0];
    const t = THREE.MathUtils.clamp(timeSec, 0, this.getDuration());
    let lo = 0;
    let hi = this.frames.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.frames[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = this.frames[lo];
    const b = this.frames[hi];
    const span = Math.max(0.0001, b.t - a.t);
    const alpha = THREE.MathUtils.clamp((t - a.t) / span, 0, 1);

    const lerpAngle = (a0: number, a1: number) => {
      const diff = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
      return a0 + diff * alpha;
    };

    return {
      t,
      pPos: [
        THREE.MathUtils.lerp(a.pPos[0], b.pPos[0], alpha),
        THREE.MathUtils.lerp(a.pPos[1], b.pPos[1], alpha),
        THREE.MathUtils.lerp(a.pPos[2], b.pPos[2], alpha),
      ],
      pYaw: lerpAngle(a.pYaw, b.pYaw),
      pLean: THREE.MathUtils.lerp(a.pLean, b.pLean, alpha),
      pPitch: THREE.MathUtils.lerp(a.pPitch, b.pPitch, alpha),
      pWheel: THREE.MathUtils.lerp(a.pWheel, b.pWheel, alpha),
      pSpeed: THREE.MathUtils.lerp(a.pSpeed, b.pSpeed, alpha),
      pU: THREE.MathUtils.lerp(a.pU, b.pU, alpha),
      ais: a.ais.map((aiA, idx) => {
        const aiB = b.ais[idx] ?? aiA;
        return {
          x: THREE.MathUtils.lerp(aiA.x, aiB.x, alpha),
          y: THREE.MathUtils.lerp(aiA.y, aiB.y, alpha),
          z: THREE.MathUtils.lerp(aiA.z, aiB.z, alpha),
          yaw: lerpAngle(aiA.yaw, aiB.yaw),
          lean: THREE.MathUtils.lerp(aiA.lean, aiB.lean, alpha),
          wheel: THREE.MathUtils.lerp(aiA.wheel, aiB.wheel, alpha),
        };
      }),
    };
  }
}

export function generateTelemetryCoaching(
  lang: LanguageCode,
  pos: number,
  summary: RaceTelemetrySummary
): string[] {
  const tips: string[] = [];
  const fastestSectorIdx = summary.sectorBestsMs.reduce((bestIdx, val, idx, arr) => {
    if (val <= 0) return bestIdx;
    if (arr[bestIdx] <= 0 || val < arr[bestIdx]) return idx;
    return bestIdx;
  }, 0);

  if (lang === 'id') {
    if (summary.sectorBestsMs[fastestSectorIdx] > 0) {
      tips.push(`Sektor terkuat Anda berada di Sektor ${fastestSectorIdx + 1} (${(summary.sectorBestsMs[fastestSectorIdx] / 1000).toFixed(2)} dtk).`);
    }
    if (summary.offTrackCount > 3) {
      tips.push(`Terdeteksi ${summary.offTrackCount}x keluar lintasan: rem sedikit lebih awal sebelum tikungan tajam agar ban tetap di aspal.`);
    } else {
      tips.push(`Garis balap sangat rapi dengan ${summary.offTrackCount} deviasi trek dan sudut miring puncak ${Math.round(summary.maxLeanDeg)}°.`);
    }
    if (summary.remainingTire < 45) {
      tips.push(`Kondisi ban tersisa ${Math.round(summary.remainingTire)}% (${Math.round(summary.avgTireTemp)}°C). Pertimbangkan kompon Medium/Hard untuk balapan panjang.`);
    } else if (pos > 3 && summary.topSpeedKmh < 240) {
      tips.push(`Kecepatan puncak ${Math.round(summary.topSpeedKmh)} km/j: manfaatkan slipstream di belakang lawan & upgrade ECU mesin di Garasi.`);
    } else {
      tips.push(`Performa akselerasi keluar tikungan solid dengan top speed ${Math.round(summary.topSpeedKmh)} km/j!`);
    }
  } else {
    if (summary.sectorBestsMs[fastestSectorIdx] > 0) {
      tips.push(`Your strongest pace was in Sector ${fastestSectorIdx + 1} (${(summary.sectorBestsMs[fastestSectorIdx] / 1000).toFixed(2)}s).`);
    }
    if (summary.offTrackCount > 3) {
      tips.push(`Detected ${summary.offTrackCount} off-track excursions: brake slightly earlier into sharp hairpins to keep grip.`);
    } else {
      tips.push(`Clean racing lines with only ${summary.offTrackCount} track deviations and ${Math.round(summary.maxLeanDeg)}° peak lean angle.`);
    }
    if (summary.remainingTire < 45) {
      tips.push(`Tire wear dropped to ${Math.round(summary.remainingTire)}% (${Math.round(summary.avgTireTemp)}°C). Try Medium or Hard compound for longer stints.`);
    } else if (pos > 3 && summary.topSpeedKmh < 240) {
      tips.push(`Peak speed reached ${Math.round(summary.topSpeedKmh)} km/h: draft behind rivals on straights and upgrade your Engine ECU.`);
    } else {
      tips.push(`Strong corner-exit drive with ${Math.round(summary.topSpeedKmh)} km/h peak speed!`);
    }
  }
  return tips;
}

export interface PodiumStage {
  group: THREE.Group;
  riders: RiderRig[];
  dispose: () => void;
}

export function buildPodiumStage(
  origin: THREE.Vector3,
  yaw: number,
  topThree: RacerResult[],
  playerColors: { helmet: string; suitPrimary: string; suitSecondary: string; boots: string }
): PodiumStage {
  const group = new THREE.Group();
  group.position.copy(origin);
  group.rotation.y = yaw;

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const riders: RiderRig[] = [];

  // 3-step podium blocks: P2 left, P1 center, P3 right
  const tiers = [
    { pos: 1, x: 0, h: 1.05, color: '#dfff00' },
    { pos: 2, x: -1.45, h: 0.72, color: '#c5cdd7' },
    { pos: 3, x: 1.45, h: 0.5, color: '#d97706' },
  ];

  const baseMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45, metalness: 0.5 });
  mats.push(baseMat);

  tiers.forEach((tier, idx) => {
    const geo = new THREE.BoxGeometry(1.25, tier.h, 1.25);
    geos.push(geo);
    const block = new THREE.Mesh(geo, baseMat);
    block.position.set(tier.x, tier.h * 0.5, 0);
    block.castShadow = true;
    block.receiveShadow = true;
    group.add(block);

    const trimGeo = new THREE.BoxGeometry(1.28, 0.08, 1.28);
    geos.push(trimGeo);
    const trimMat = new THREE.MeshStandardMaterial({
      color: tier.color,
      emissive: tier.color,
      emissiveIntensity: 0.65,
    });
    mats.push(trimMat);
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.position.set(tier.x, tier.h - 0.04, 0);
    group.add(trim);

    // Standing celebrating rider
    const racer = topThree[idx];
    if (racer) {
      const rig = buildRider({
        name: racer.name,
        nationality: 'GP',
        number: racer.number,
        helmetColor: racer.isPlayer ? playerColors.helmet : tier.color,
        visorColor: '#00b7ff',
        suitPrimary: racer.isPlayer ? playerColors.suitPrimary : '#ff2438',
        suitSecondary: racer.isPlayer ? playerColors.suitSecondary : '#080b10',
        glovesBootsColor: racer.isPlayer ? playerColors.boots : '#ffffff',
      });
      rig.root.position.set(tier.x, tier.h - 0.45, 0);
      rig.updatePose({
        leanRad: 0,
        speedRatio: 0,
        braking: false,
        celebrating: true,
        time: idx * 0.8,
      });
      group.add(rig.root);
      riders.push(rig);
    }
  });

  // Championship Trophy on P1 step
  const cupGeo = new THREE.CylinderGeometry(0.16, 0.07, 0.34, 12);
  geos.push(cupGeo);
  const goldMat = new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.95, roughness: 0.18 });
  mats.push(goldMat);
  const trophy = new THREE.Mesh(cupGeo, goldMat);
  trophy.position.set(0.38, 1.22, 0.38);
  group.add(trophy);

  return {
    group,
    riders,
    dispose: () => {
      riders.forEach((r) => r.dispose());
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
