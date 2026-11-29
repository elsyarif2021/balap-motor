import * as THREE from 'three';
import { MotorcycleRig } from '../models/MotorcycleBuilder';
import { CameraMode } from '../types';
import { TrackSplineLUT } from '../world/CircuitBuilder';

export const CAMERA_MODES: { id: CameraMode; label: string }[] = [
  { id: 'chase', label: '3rd Person Chase' },
  { id: 'close_chase', label: 'Close Chase' },
  { id: 'wide_chase', label: 'Wide Chase' },
  { id: 'helmet', label: '1st Person Helmet' },
  { id: 'cockpit', label: 'Cockpit Dash' },
  { id: 'low_angle', label: 'Low Exhaust Cam' },
  { id: 'broadcast', label: 'TV Broadcast' },
  { id: 'drone', label: 'Drone Replay' },
];

const _desiredPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const _anchorWorldPos = new THREE.Vector3();
const _anchorWorldQuat = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _splinePos = new THREE.Vector3();
const _splineTan = new THREE.Vector3();
const _splineRight = new THREE.Vector3();

export class CameraController {
  public mode: CameraMode = 'chase';
  public shakeIntensity = 0;
  private smoothPos = new THREE.Vector3();
  private smoothTarget = new THREE.Vector3();
  private initialized = false;
  private droneAngle = 0;

  public cycleMode(): CameraMode {
    const idx = CAMERA_MODES.findIndex((m) => m.id === this.mode);
    this.mode = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length].id;
    return this.mode;
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(1, this.shakeIntensity + amount);
  }

  public reset(): void {
    this.initialized = false;
    this.shakeIntensity = 0;
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    rig: MotorcycleRig,
    params: {
      yaw: number;
      leanRad: number;
      speedKmh: number;
      splineU: number;
      lut: TrackSplineLUT;
      shakeScale: number;
      isPodium: boolean;
      lookBehind?: boolean;
      podiumFocusPos?: THREE.Vector3;
    }
  ): void {
    _fwd.set(Math.sin(params.yaw), 0, Math.cos(params.yaw));
    const speedRatio = THREE.MathUtils.clamp(params.speedKmh / 350, 0, 1);

    const targetFov =
      this.mode === 'helmet' || this.mode === 'cockpit'
        ? 78 + speedRatio * 14
        : this.mode === 'low_angle' || this.mode === 'wide_chase'
          ? 76 + speedRatio * 16
          : 66 + speedRatio * 16;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-6 * dt));
      camera.updateProjectionMatrix();
    }

    if (params.isPodium) {
      this.droneAngle += dt * 0.48;
      const focus = params.podiumFocusPos ?? rig.root.position;
      _desiredPos.set(
        focus.x + Math.sin(this.droneAngle) * 4.8,
        focus.y + 1.85,
        focus.z + Math.cos(this.droneAngle) * 4.8
      );
      _desiredTarget.copy(focus).add(new THREE.Vector3(0, 1.15, 0));
      camera.position.lerp(_desiredPos, 1 - Math.exp(-6 * dt));
      camera.lookAt(_desiredTarget);
      return;
    }

    if (params.lookBehind) {
      _desiredPos
        .copy(rig.root.position)
        .addScaledVector(_fwd, 2.2)
        .addScaledVector(_up, 1.32);
      _desiredTarget
        .copy(rig.root.position)
        .addScaledVector(_fwd, -16.0)
        .addScaledVector(_up, 0.85);
      camera.position.copy(_desiredPos);
      camera.lookAt(_desiredTarget);
      return;
    }

    if (this.mode === 'helmet' || this.mode === 'cockpit') {
      const anchor = this.mode === 'helmet' ? rig.helmetCamAnchor : rig.cockpitCamAnchor;
      anchor.getWorldPosition(_anchorWorldPos);
      anchor.getWorldQuaternion(_anchorWorldQuat);
      camera.position.copy(_anchorWorldPos);
      _desiredTarget.copy(_anchorWorldPos).addScaledVector(_fwd, 28);
      _desiredTarget.y -= 1.4;
      camera.lookAt(_desiredTarget);
      camera.rotateZ(-params.leanRad * (this.mode === 'helmet' ? 0.55 : 0.78));
    } else if (this.mode === 'chase') {
      const dist = 3.55 + speedRatio * 0.65;
      _desiredPos
        .copy(rig.root.position)
        .addScaledVector(_fwd, -dist)
        .addScaledVector(_up, 1.48);
      _desiredTarget
        .copy(rig.root.position)
        .addScaledVector(_fwd, 8.0)
        .addScaledVector(_up, 0.95);
    } else if (this.mode === 'close_chase') {
      const dist = 2.65 + speedRatio * 0.4;
      _desiredPos
        .copy(rig.root.position)
        .addScaledVector(_fwd, -dist)
        .addScaledVector(_up, 1.24);
      _desiredTarget
        .copy(rig.root.position)
        .addScaledVector(_fwd, 9.5)
        .addScaledVector(_up, 0.88);
    } else if (this.mode === 'wide_chase') {
      const dist = 4.65 + speedRatio * 0.9;
      _desiredPos
        .copy(rig.root.position)
        .addScaledVector(_fwd, -dist)
        .addScaledVector(_up, 1.9);
      _desiredTarget
        .copy(rig.root.position)
        .addScaledVector(_fwd, 7.0)
        .addScaledVector(_up, 0.9);
    } else if (this.mode === 'low_angle') {
      _desiredPos
        .copy(rig.root.position)
        .addScaledVector(_fwd, -2.35)
        .addScaledVector(_up, 0.52);
      _desiredTarget
        .copy(rig.root.position)
        .addScaledVector(_fwd, 10.0)
        .addScaledVector(_up, 0.7);
    } else if (this.mode === 'broadcast') {
      const aheadU = (params.splineU + 0.028) % 1;
      params.lut.sampleAt(aheadU, _splinePos, _splineTan, _splineRight);
      _desiredPos.copy(_splinePos).addScaledVector(_splineRight, 9.5).addScaledVector(_up, 4.2);
      _desiredTarget.copy(rig.root.position).addScaledVector(_up, 0.8);
    } else if (this.mode === 'drone') {
      this.droneAngle += dt * 0.6;
      _desiredPos
        .copy(rig.root.position)
        .add(new THREE.Vector3(Math.sin(this.droneAngle) * 6.5, 4.2, Math.cos(this.droneAngle) * 6.5));
      _desiredTarget.copy(rig.root.position).addScaledVector(_up, 0.7);
    }

    if (this.mode !== 'helmet' && this.mode !== 'cockpit') {
      const isStaticCam = this.mode === 'broadcast';
      const posDamp = isStaticCam ? 16 : 12;
      const targetDamp = 16;

      if (!this.initialized) {
        this.smoothPos.copy(_desiredPos);
        this.smoothTarget.copy(_desiredTarget);
        this.initialized = true;
      } else {
        this.smoothPos.lerp(_desiredPos, 1 - Math.exp(-posDamp * dt));
        this.smoothTarget.lerp(_desiredTarget, 1 - Math.exp(-targetDamp * dt));
      }

      camera.position.copy(this.smoothPos);
      camera.lookAt(this.smoothTarget);
    }

    // Decaying Camera Shake
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);
    const speedVibration = speedRatio > 0.55 ? (speedRatio - 0.55) * 0.015 : 0;
    const totalShake = (this.shakeIntensity * 0.06 + speedVibration) * params.shakeScale;
    if (totalShake > 0.0005) {
      camera.position.x += (Math.random() - 0.5) * totalShake;
      camera.position.y += (Math.random() - 0.5) * totalShake;
    }
  }
}
