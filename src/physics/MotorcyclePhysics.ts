import * as THREE from 'three';
import { TIRE_COMPOUNDS } from '../constants';
import {
  BikeSpec,
  BikeStats,
  HandlingMode,
  TireCompound,
  TransmissionMode,
  UpgradeLevels,
} from '../types';
import { TrackSplineLUT } from '../world/CircuitBuilder';
import { PlayerInputState } from './InputManager';

export interface BikePhysicsState {
  position: THREE.Vector3;
  yaw: number; // radians, 0 = -Z? We align forward = (sin(yaw), 0, cos(yaw))
  speedMs: number;
  speedKmh: number;
  leanRad: number; // + = leaning left, - = leaning right
  pitchRad: number; // + = wheelie nose up, - = braking dive
  steerVisualRad: number;
  wheelAngle: number;
  gear: number; // 1..6
  isReversing: boolean;
  rpm: number; // 2500..15500
  rpmRatio: number; // 0..1
  tireTemp: number; // Celsius 45..115
  tireWear: number; // 0..100% remaining
  fuel: number; // 0..100%
  slipstreamBoost: number; // 0..1
  tireSlip: number; // 0..1
  offTrack: boolean;
  backfireTrigger: boolean;
  crashRecoveryTimer: number;
  splineU: number;
  lateralOffset: number;
}

const GEAR_RATIOS = [0, 2.55, 1.94, 1.56, 1.31, 1.13, 1.0];
const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _right = new THREE.Vector3();

export class MotorcyclePhysics {
  public state: BikePhysicsState;
  private reverseStandstillTimer = 0;

  constructor(startPos: THREE.Vector3, startYaw: number, startU: number) {
    this.state = {
      position: startPos.clone(),
      yaw: startYaw,
      speedMs: 0,
      speedKmh: 0,
      leanRad: 0,
      pitchRad: 0,
      steerVisualRad: 0,
      wheelAngle: 0,
      gear: 1,
      isReversing: false,
      rpm: 2800,
      rpmRatio: 0.12,
      tireTemp: 62,
      tireWear: 100,
      fuel: 100,
      slipstreamBoost: 0,
      tireSlip: 0,
      offTrack: false,
      backfireTrigger: false,
      crashRecoveryTimer: 0,
      splineU: startU,
      lateralOffset: 0,
    };
  }

  public refillPitStop(): void {
    this.state.tireWear = 100;
    this.state.fuel = 100;
  }

  public step(
    dt: number,
    input: PlayerInputState,
    _spec: BikeSpec,
    stats: BikeStats,
    upgrades: UpgradeLevels,
    lut: TrackSplineLUT,
    trackWidth: number,
    options: {
      weatherGrip: number;
      isWetTrack: boolean;
      tireCompound: TireCompound;
      handling: HandlingMode;
      transmission: TransmissionMode;
      canMove: boolean;
      hasSlipstream: boolean;
    }
  ): void {
    const s = this.state;
    s.backfireTrigger = false;

    if (s.crashRecoveryTimer > 0) {
      s.crashRecoveryTimer = Math.max(0, s.crashRecoveryTimer - dt);
    }

    // Track spline lookup
    const nearest = lut.findNearestU(s.position, s.splineU);
    s.splineU = nearest.u;
    s.lateralOffset = nearest.lateral;
    const halfW = trackWidth * 0.5;
    const absLat = Math.abs(nearest.lateral);
    s.offTrack = absLat > halfW + 0.8;

    // Reset bike onto track if requested
    if (input.resetPressed) {
      lut.sampleAt(s.splineU, _pos, _tan, _right);
      s.position.copy(_pos);
      s.yaw = Math.atan2(_tan.x, _tan.z);
      s.speedMs = Math.min(Math.max(0, s.speedMs), 12);
      s.isReversing = false;
      this.reverseStandstillTimer = 0;
      s.leanRad = 0;
      s.pitchRad = 0;
      return;
    }

    // Countdown launch revving before green light
    if (!options.canMove) {
      const targetRpm = 2800 + input.throttle * 9500;
      s.rpm = THREE.MathUtils.lerp(s.rpm, targetRpm, 1 - Math.exp(-12 * dt));
      s.rpmRatio = THREE.MathUtils.clamp((s.rpm - 2000) / 13500, 0, 1);
      s.speedMs = 0;
      s.speedKmh = 0;
      s.isReversing = false;
      this.reverseStandstillTimer = 0;
      return;
    }

    const maxSpeedMs = (stats.maxSpeed / 3.6) * (options.hasSlipstream ? 1.07 : 1.0);
    s.slipstreamBoost = THREE.MathUtils.lerp(
      s.slipstreamBoost,
      options.hasSlipstream ? 1 : 0,
      1 - Math.exp(-4 * dt)
    );

    // Manual or Auto Gearbox
    if (options.transmission === 'manual') {
      if (input.gearUpPressed && s.gear < 6) {
        s.gear++;
      } else if (input.gearDownPressed && s.gear > 1) {
        s.gear--;
        if (s.speedMs > 25) s.backfireTrigger = true;
      }
    } else {
      const speedFrac = Math.max(0, s.speedMs) / maxSpeedMs;
      const desiredGear = THREE.MathUtils.clamp(Math.floor(speedFrac * 6) + 1, 1, 6);
      if (desiredGear !== s.gear) {
        if (desiredGear < s.gear && s.speedMs > 28) s.backfireTrigger = true;
        s.gear = desiredGear;
      }
    }

    // Acceleration, Braking & Reverse Physics
    const accelPower = (16 + (stats.acceleration / 100) * 26) * (0.78 + 0.22 * (1 / GEAR_RATIOS[s.gear]));
    const gearMaxSpeed = maxSpeedMs * (s.gear / 6) * (s.gear === 6 ? 1.0 : 1.12);
    const brakePower = 24 + (stats.braking / 100) * 32;

    const compound = TIRE_COMPOUNDS.find((c) => c.id === options.tireCompound) ?? TIRE_COMPOUNDS[1];
    const compoundGrip = options.isWetTrack ? compound.wetGrip : compound.dryGrip;

    const tcFactor =
      options.handling === 'simulation'
        ? 0.88 + upgrades.tractionControl * 0.04
        : options.handling === 'sport'
          ? 0.94 + upgrades.tractionControl * 0.02
          : 1.0;
    const wearGrip = 0.78 + (s.tireWear / 100) * 0.22;
    const totalGrip =
      (0.76 + (stats.grip / 100) * 0.28) *
      options.weatherGrip *
      compoundGrip *
      wearGrip *
      (s.offTrack ? 0.52 : 1.0);

    // Aerodynamic drag + rolling resistance
    const absSpeedPre = Math.abs(s.speedMs);
    const aeroDrag = 0.0022 * s.speedMs * absSpeedPre;
    const gravelDrag = s.offTrack ? Math.sign(s.speedMs) * 22.0 : 0.0;
    const activeBrakeReverse =
      input.brake > 0 && input.throttle < 0.05 && s.speedMs <= 0.35 && this.reverseStandstillTimer > 0.25;
    const activelyReversing = input.reverse > 0 || activeBrakeReverse;

    let engineBrake = 0;
    if (s.speedMs > 0.01 && input.throttle < 0.05) {
      engineBrake = 3.5 + s.speedMs * 0.08;
    } else if (s.speedMs < -0.01 && !activelyReversing && input.throttle < 0.05) {
      engineBrake = -(6.5 + absSpeedPre * 1.4);
    }

    let netAccel = -aeroDrag - gravelDrag - engineBrake;
    if (input.throttle > 0 && s.fuel > 0) {
      this.reverseStandstillTimer = 0;
      if (s.speedMs < -0.05) {
        // Pressing gas while reversing cleanly stops reverse motion and launches forward
        netAccel += input.throttle * Math.max(accelPower, 30);
      } else {
        const overRevPenalty = s.speedMs > gearMaxSpeed ? 0.15 : 1.0;
        netAccel += input.throttle * accelPower * Math.min(1.05, totalGrip) * tcFactor * overRevPenalty;
      }
      s.fuel = Math.max(0, s.fuel - dt * 0.16 * input.throttle);
    }

    if (input.reverse > 0 && input.throttle < 0.05) {
      this.reverseStandstillTimer = 0;
      if (s.speedMs > 0.35) {
        netAccel -= input.reverse * brakePower * Math.min(1.05, totalGrip);
      } else {
        netAccel -= input.reverse * 11.5;
      }
    } else if (input.brake > 0) {
      if (s.speedMs > 0.35) {
        this.reverseStandstillTimer = 0;
        const absBoost = options.handling === 'arcade' ? 1.0 : 0.92 + upgrades.braking * 0.025;
        netAccel -= input.brake * brakePower * Math.min(1.05, totalGrip) * absBoost;
      } else if (input.throttle < 0.05) {
        this.reverseStandstillTimer += dt;
        if (this.reverseStandstillTimer > 0.25) {
          netAccel -= input.brake * 9.5;
        } else {
          s.speedMs = 0;
          netAccel = 0;
        }
      }
    } else {
      this.reverseStandstillTimer = 0;
    }

    s.speedMs = THREE.MathUtils.clamp(s.speedMs + netAccel * dt, -7.5, maxSpeedMs * 1.03);
    if (
      Math.abs(s.speedMs) < 0.06 &&
      input.throttle < 0.05 &&
      input.reverse < 0.05 &&
      input.brake < 0.05
    ) {
      s.speedMs = 0;
    }
    s.isReversing = s.speedMs < -0.15;
    s.speedKmh = Math.abs(s.speedMs) * 3.6;

    const absSpeed = Math.abs(s.speedMs);

    // Lean & Counter-Steering Simulation
    const maxLeanRad = THREE.MathUtils.degToRad(
      options.handling === 'simulation' ? 60 : options.handling === 'sport' ? 58 : 56
    );
    const speedSteerFactor = THREE.MathUtils.clamp(absSpeed / 10, 0.25, 1.0);
    const handlingResponsiveness = 5.0 + (stats.handling / 100) * 5.0;
    const targetLean = s.isReversing
      ? input.steer * maxLeanRad * 0.22
      : input.steer * maxLeanRad * speedSteerFactor;

    s.leanRad = THREE.MathUtils.lerp(
      s.leanRad,
      targetLean,
      1 - Math.exp(-handlingResponsiveness * dt)
    );

    // Turn rate from lean angle & speed (motorcycle cornering geometry + reverse steer)
    const leanRatio = s.leanRad / maxLeanRad;
    const baseTurnRate = 1.48 + (stats.handling / 100) * 0.65;
    const highSpeedTightening = THREE.MathUtils.lerp(1.35, 0.68, THREE.MathUtils.clamp(absSpeed / 85, 0, 1));
    const gripTurnScale = Math.min(1.08, totalGrip);
    const speedDir = s.isReversing ? -1 : 1;
    const turnInput = s.isReversing ? input.steer * 0.65 : leanRatio;
    const yawRate =
      turnInput *
      speedDir *
      baseTurnRate *
      highSpeedTightening *
      gripTurnScale *
      THREE.MathUtils.clamp(absSpeed / 4.5, 0, 1);

    s.yaw += yawRate * dt;

    // Counter-steering visual handlebar deflection
    const targetVisualSteer = -input.steer * 0.16 + leanRatio * 0.06;
    s.steerVisualRad = THREE.MathUtils.lerp(s.steerVisualRad, targetVisualSteer, 1 - Math.exp(-10 * dt));

    // Wheelie / Brake Dive Pitch
    const launchWheelie = input.throttle > 0.8 && s.gear <= 2 && s.speedMs > 6 && s.speedMs < 46 ? 0.095 : 0;
    const brakeDive = input.brake > 0.2 && s.speedMs > 8 ? -0.085 * input.brake : 0;
    s.pitchRad = THREE.MathUtils.lerp(s.pitchRad, launchWheelie + brakeDive, 1 - Math.exp(-8 * dt));

    // Tire Slip, Temp & Wear
    const cornerLoad = Math.abs(leanRatio) * (absSpeed / 65);
    const slip = THREE.MathUtils.clamp(
      (cornerLoad / Math.max(0.5, totalGrip)) - 0.55 + (s.offTrack ? 0.45 : 0),
      0,
      1
    );
    s.tireSlip = slip;
    const targetTemp = compound.optTemp - 18 + (absSpeed / 90) * 24 + cornerLoad * 24 - (1 - options.weatherGrip) * 18;
    s.tireTemp = THREE.MathUtils.lerp(s.tireTemp, targetTemp, 1 - Math.exp(-0.35 * dt));
    const wearRate = (0.045 + slip * 0.22) * compound.wearMult * (1 - upgrades.tires * 0.14);
    s.tireWear = Math.max(15, s.tireWear - wearRate * dt);

    // Advance World Position
    const fwdX = Math.sin(s.yaw);
    const fwdZ = Math.cos(s.yaw);
    s.position.x += fwdX * s.speedMs * dt;
    s.position.z += fwdZ * s.speedMs * dt;

    // Track Surface Elevation & Barrier Containment
    const updated = lut.findNearestU(s.position, s.splineU);
    s.splineU = updated.u;
    s.lateralOffset = updated.lateral;
    lut.sampleAt(s.splineU, _pos, _tan, _right);
    s.position.y = _pos.y;

    // Soft Barrier Containment at halfW + 6.3m
    const maxLateral = halfW + 6.2;
    if (Math.abs(updated.lateral) > maxLateral) {
      const sign = Math.sign(updated.lateral);
      const excess = Math.abs(updated.lateral) - maxLateral;
      s.position.x -= _right.x * sign * excess;
      s.position.z -= _right.z * sign * excess;
      // Align gently back toward track tangent & scrub speed
      const trackYaw = Math.atan2(_tan.x, _tan.z);
      const diff = Math.atan2(Math.sin(trackYaw - s.yaw), Math.cos(trackYaw - s.yaw));
      s.yaw += diff * 0.45;
      s.speedMs *= 0.72;
      s.crashRecoveryTimer = 0.35;
    }

    // Wheel Rotation & RPM Readout
    s.wheelAngle += (s.speedMs / 0.31) * dt;
    const gearTop = maxSpeedMs * (s.gear / 6);
    const gearMin = maxSpeedMs * ((s.gear - 1) / 6) * 0.7;
    const inGearFrac = THREE.MathUtils.clamp((absSpeed - gearMin) / Math.max(8, gearTop - gearMin), 0, 1);
    const targetRpm =
      3000 +
      inGearFrac * 11800 +
      ((input.throttle > 0.5 || input.reverse > 0.5) && absSpeed < 8 ? 3500 : 0);
    s.rpm = THREE.MathUtils.lerp(s.rpm, targetRpm, 1 - Math.exp(-14 * dt));
    s.rpmRatio = THREE.MathUtils.clamp((s.rpm - 2000) / 13500, 0, 1);
  }
}
