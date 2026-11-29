import * as THREE from 'three';

export type HapticDeviceProfileId =
  | 'xbox'
  | 'dualsense'
  | 'dualshock'
  | 'switch'
  | 'generic';

export type HapticEventType =
  | 'collision'
  | 'gear_upshift'
  | 'gear_downshift'
  | 'heavy_braking'
  | 'redline'
  | 'off_track';

export interface HapticDeviceProfile {
  id: HapticDeviceProfileId;
  strongScale: number;
  weakScale: number;
  durationScale: number;
  supportsTriggerRumble: boolean;
}

export interface HapticPatternStep {
  durationMs: number;
  strong: number;
  weak: number;
  leftTrigger?: number;
  rightTrigger?: number;
}

interface DualRumbleEffectParams {
  startDelay: number;
  duration: number;
  weakMagnitude: number;
  strongMagnitude: number;
  leftTrigger?: number;
  rightTrigger?: number;
}

interface ExtendedVibrationActuator {
  type?: string;
  effects?: readonly string[];
  playEffect?: (
    type: 'dual-rumble' | 'trigger-rumble',
    params: DualRumbleEffectParams
  ) => Promise<string>;
  reset?: () => Promise<string>;
}

interface LegacyHapticActuator {
  pulse?: (value: number, duration: number) => Promise<boolean>;
}

type ExtendedGamepad = Omit<Gamepad, 'vibrationActuator' | 'hapticActuators'> & {
  vibrationActuator?: ExtendedVibrationActuator | null;
  hapticActuators?: readonly LegacyHapticActuator[];
};

export interface HapticTelemetryInput {
  active: boolean;
  brake: number;
  speedKmh: number;
  rpmRatio: number;
  tireSlip: number;
  offTrack: boolean;
  gear: number;
}

interface ActivePatternState {
  steps: HapticPatternStep[];
  stepIndex: number;
  remainingSec: number;
  priority: number;
}

export class HapticManager {
  private enabled = true;
  private pulseCooldownTimer = 0;
  private absPhase = 0;
  private lastGear = 1;
  private lastRpmRatio = 0;
  private wasActive = false;
  private isVibrating = false;
  private activePattern: ActivePatternState | null = null;

  constructor(enabled = true) {
    this.enabled = enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.activePattern = null;
      this.stop();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public resetState(): void {
    this.lastGear = 1;
    this.lastRpmRatio = 0;
    this.wasActive = false;
    this.absPhase = 0;
    this.pulseCooldownTimer = 0;
    this.activePattern = null;
    this.stop();
  }

  /**
   * Detects hardware-specific motor characteristics from the Gamepad API ID
   * and supported actuator effect capabilities.
   */
  public detectDeviceProfile(pad: Gamepad | ExtendedGamepad): HapticDeviceProfile {
    const ext = pad as ExtendedGamepad;
    const idLower = (pad.id || '').toLowerCase();
    const effects = ext.vibrationActuator?.effects ?? [];
    const hasTriggerRumble = effects.includes('trigger-rumble');

    if (/dualsense|054c.*0ce6|054c.*0df2|ps5/.test(idLower)) {
      return {
        id: 'dualsense',
        strongScale: 0.92,
        weakScale: 1.05,
        durationScale: 0.9,
        supportsTriggerRumble: hasTriggerRumble,
      };
    }
    if (/dualshock|054c|sony|playstation|ps4/.test(idLower)) {
      return {
        id: 'dualshock',
        strongScale: 1.0,
        weakScale: 0.95,
        durationScale: 1.0,
        supportsTriggerRumble: hasTriggerRumble,
      };
    }
    if (/xbox|xinput|045e|microsoft/.test(idLower)) {
      return {
        id: 'xbox',
        strongScale: 1.0,
        weakScale: 0.92,
        durationScale: 1.0,
        supportsTriggerRumble: hasTriggerRumble,
      };
    }
    if (/nintendo|switch|joy-con|pro controller|057e/.test(idLower)) {
      return {
        id: 'switch',
        strongScale: 0.78,
        weakScale: 1.0,
        durationScale: 0.85,
        supportsTriggerRumble: false,
      };
    }
    return {
      id: 'generic',
      strongScale: 1.0,
      weakScale: 1.0,
      durationScale: 1.0,
      supportsTriggerRumble: hasTriggerRumble,
    };
  }

  /**
   * Returns profiles for all currently connected gamepads.
   */
  public getConnectedProfiles(): { index: number; id: string; profile: HapticDeviceProfile }[] {
    return this.getGamepads()
      .filter((pad): pad is ExtendedGamepad => Boolean(pad && pad.connected))
      .map((pad) => ({
        index: pad.index,
        id: pad.id,
        profile: this.detectDeviceProfile(pad),
      }));
  }

  /**
   * Plays a named multi-step vibration pattern tailored to each connected device.
   */
  public playPattern(eventType: HapticEventType, intensity = 1.0): void {
    if (!this.enabled) return;
    const scale = THREE.MathUtils.clamp(intensity, 0.15, 1.0);
    let priority = 1;
    let steps: HapticPatternStep[];

    switch (eventType) {
      case 'collision':
        priority = 3;
        steps = [
          {
            durationMs: Math.round(80 + scale * 45),
            strong: THREE.MathUtils.clamp(0.55 + scale * 0.45, 0, 1),
            weak: THREE.MathUtils.clamp(0.4 + scale * 0.55, 0, 1),
            leftTrigger: 0.85 * scale,
            rightTrigger: 0.65 * scale,
          },
          {
            durationMs: Math.round(75 + scale * 55),
            strong: 0.42 * scale,
            weak: 0.25 * scale,
            leftTrigger: 0.28 * scale,
            rightTrigger: 0.18 * scale,
          },
        ];
        break;
      case 'gear_upshift':
        priority = 2;
        steps = [
          {
            durationMs: 42,
            strong: 0.36 + scale * 0.26,
            weak: 0.55 + scale * 0.35,
            leftTrigger: 0,
            rightTrigger: 0.62 * scale,
          },
          {
            durationMs: 36,
            strong: 0.16 * scale,
            weak: 0.3 * scale,
            leftTrigger: 0,
            rightTrigger: 0.22 * scale,
          },
        ];
        break;
      case 'gear_downshift':
        priority = 2;
        steps = [
          {
            durationMs: 52,
            strong: 0.44 + scale * 0.32,
            weak: 0.38 + scale * 0.25,
            leftTrigger: 0.55 * scale,
            rightTrigger: 0.2 * scale,
          },
          {
            durationMs: 44,
            strong: 0.22 * scale,
            weak: 0.62 * scale,
            leftTrigger: 0.2 * scale,
            rightTrigger: 0.48 * scale,
          },
        ];
        break;
      case 'heavy_braking':
        priority = 1;
        steps = [
          {
            durationMs: 75,
            strong: 0.62 * scale,
            weak: 0.48 * scale,
            leftTrigger: 0.78 * scale,
            rightTrigger: 0,
          },
        ];
        break;
      case 'redline':
        priority = 1;
        steps = [
          {
            durationMs: 65,
            strong: 0.18 * scale,
            weak: 0.45 * scale,
            leftTrigger: 0,
            rightTrigger: 0.52 * scale,
          },
        ];
        break;
      case 'off_track':
      default:
        priority = 1;
        steps = [
          {
            durationMs: 80,
            strong: 0.38 * scale,
            weak: 0.28 * scale,
            leftTrigger: 0.25 * scale,
            rightTrigger: 0.25 * scale,
          },
        ];
        break;
    }

    if (this.activePattern && this.activePattern.priority > priority) {
      return;
    }

    this.activePattern = {
      steps,
      stepIndex: 0,
      remainingSec: steps[0].durationMs / 1000,
      priority,
    };
    this.dispatchStep(steps[0]);
  }

  /**
   * Triggers a strong collision vibration pattern on all connected gamepads.
   */
  public triggerCollision(intensity = 1.0): void {
    this.playPattern('collision', intensity);
  }

  /**
   * Triggers a crisp mechanical shift pattern for high-RPM gear changes.
   */
  public triggerHighRpmShift(rpmRatio: number, isUpshift = true): void {
    const intensity = THREE.MathUtils.clamp((rpmRatio - 0.5) / 0.5, 0.3, 1.0);
    this.playPattern(isUpshift ? 'gear_upshift' : 'gear_downshift', intensity);
  }

  /**
   * Samples live motorcycle telemetry to drive collision/shift patterns and
   * continuous modulated heavy braking, redline, and off-track rumble.
   */
  public update(dt: number, telemetry: HapticTelemetryInput): void {
    if (!this.enabled || !telemetry.active) {
      if (this.wasActive || this.isVibrating || this.activePattern) {
        this.activePattern = null;
        this.stop();
      }
      this.wasActive = false;
      this.lastGear = telemetry.gear;
      this.lastRpmRatio = telemetry.rpmRatio;
      return;
    }

    if (!this.wasActive) {
      this.wasActive = true;
      this.lastGear = telemetry.gear;
      this.lastRpmRatio = telemetry.rpmRatio;
    }

    // Detect high-RPM upshifts or aggressive downshifts
    if (telemetry.gear !== this.lastGear) {
      const isUpshift = telemetry.gear > this.lastGear;
      const peakRpm = Math.max(this.lastRpmRatio, telemetry.rpmRatio);
      if ((isUpshift && peakRpm >= 0.64) || (!isUpshift && telemetry.speedKmh > 55)) {
        this.triggerHighRpmShift(peakRpm, isUpshift);
      }
      this.lastGear = telemetry.gear;
    }
    this.lastRpmRatio = telemetry.rpmRatio;

    // Advance active multi-step event pattern if one is playing
    if (this.activePattern) {
      this.activePattern.remainingSec -= dt;
      if (this.activePattern.remainingSec <= 0) {
        this.activePattern.stepIndex++;
        if (this.activePattern.stepIndex < this.activePattern.steps.length) {
          const next = this.activePattern.steps[this.activePattern.stepIndex];
          this.activePattern.remainingSec = next.durationMs / 1000;
          this.dispatchStep(next);
          return;
        }
        this.activePattern = null;
      } else {
        return;
      }
    }

    // Continuous modulated effects (~16 Hz cadence)
    this.absPhase += dt * 44; // ~7 Hz ABS oscillation wave
    this.pulseCooldownTimer -= dt;
    if (this.pulseCooldownTimer > 0) {
      return;
    }
    this.pulseCooldownTimer = 0.06;

    let strong = 0;
    let weak = 0;
    let leftTrigger = 0;
    let rightTrigger = 0;

    // 1. Heavy Braking with ABS pulse modulation
    if (telemetry.brake > 0.5 && telemetry.speedKmh > 45) {
      const brakeStrength = THREE.MathUtils.clamp((telemetry.brake - 0.5) / 0.5, 0, 1);
      const speedScale = THREE.MathUtils.clamp((telemetry.speedKmh - 45) / 180, 0.25, 1.0);
      const absPulse = 0.8 + 0.2 * Math.sin(this.absPhase);
      strong += (0.28 + brakeStrength * 0.45) * speedScale * absPulse;
      weak += (0.22 + brakeStrength * 0.36 + telemetry.tireSlip * 0.28) * speedScale;
      leftTrigger += (0.35 + brakeStrength * 0.55) * speedScale * absPulse;
    }

    // 2. High-RPM Rev Limiter Engine Vibration
    if (telemetry.rpmRatio > 0.84 && telemetry.speedKmh > 30) {
      const overRev = THREE.MathUtils.clamp((telemetry.rpmRatio - 0.84) / 0.16, 0, 1);
      weak += overRev * 0.34;
      strong += overRev * 0.12;
      rightTrigger += overRev * 0.45;
    }

    // 3. Off-Track Gravel / Kerb Rumble
    if (telemetry.offTrack && telemetry.speedKmh > 25) {
      const gravelScale = THREE.MathUtils.clamp(telemetry.speedKmh / 140, 0.25, 1.0);
      const kerbMod = 0.82 + 0.18 * Math.cos(this.absPhase * 1.4);
      strong += 0.28 * gravelScale * kerbMod;
      weak += 0.22 * gravelScale * kerbMod;
    }

    strong = THREE.MathUtils.clamp(strong, 0, 1);
    weak = THREE.MathUtils.clamp(weak, 0, 1);
    leftTrigger = THREE.MathUtils.clamp(leftTrigger, 0, 1);
    rightTrigger = THREE.MathUtils.clamp(rightTrigger, 0, 1);

    if (strong > 0.02 || weak > 0.02 || leftTrigger > 0.02 || rightTrigger > 0.02) {
      this.dispatchStep({
        durationMs: 85,
        strong,
        weak,
        leftTrigger,
        rightTrigger,
      });
    } else if (this.isVibrating) {
      this.stop();
    }
  }

  public stop(): void {
    this.isVibrating = false;
    const pads = this.getGamepads();
    for (const pad of pads) {
      if (!pad) continue;
      try {
        if (pad.vibrationActuator?.reset) {
          void pad.vibrationActuator.reset().catch(() => {});
        } else if (pad.vibrationActuator?.playEffect) {
          void pad.vibrationActuator
            .playEffect('dual-rumble', {
              startDelay: 0,
              duration: 1,
              weakMagnitude: 0,
              strongMagnitude: 0,
            })
            .catch(() => {});
        }
      } catch {
        // Ignore unsupported gamepad actuator errors
      }
    }
  }

  public dispose(): void {
    this.activePattern = null;
    this.stop();
  }

  private getGamepads(): readonly (ExtendedGamepad | null)[] {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    try {
      return (navigator.getGamepads() ?? []) as readonly (ExtendedGamepad | null)[];
    } catch {
      return [];
    }
  }

  private dispatchStep(step: HapticPatternStep): void {
    const pads = this.getGamepads();
    let triggered = false;

    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const profile = this.detectDeviceProfile(pad);
      const strongMagnitude = THREE.MathUtils.clamp(step.strong * profile.strongScale, 0, 1);
      const weakMagnitude = THREE.MathUtils.clamp(step.weak * profile.weakScale, 0, 1);
      const duration = Math.max(15, Math.round(step.durationMs * profile.durationScale));

      try {
        const actuator = pad.vibrationActuator;
        if (actuator?.playEffect) {
          if (
            profile.supportsTriggerRumble &&
            ((step.leftTrigger ?? 0) > 0.02 || (step.rightTrigger ?? 0) > 0.02)
          ) {
            void actuator
              .playEffect('trigger-rumble', {
                startDelay: 0,
                duration,
                weakMagnitude,
                strongMagnitude,
                leftTrigger: THREE.MathUtils.clamp(step.leftTrigger ?? 0, 0, 1),
                rightTrigger: THREE.MathUtils.clamp(step.rightTrigger ?? 0, 0, 1),
              })
              .catch(() => {});
          } else {
            void actuator
              .playEffect('dual-rumble', {
                startDelay: 0,
                duration,
                weakMagnitude,
                strongMagnitude,
              })
              .catch(() => {});
          }
          triggered = true;
        } else if (pad.hapticActuators && pad.hapticActuators.length > 0) {
          const avg = Math.max(strongMagnitude, weakMagnitude);
          void pad.hapticActuators[0]?.pulse?.(avg, duration).catch(() => {});
          triggered = true;
        }
      } catch {
        // Ignore transient browser Gamepad API errors
      }
    }

    this.isVibrating = triggered;
  }
}
