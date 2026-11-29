export interface PlayerInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  reverse: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  lookBehind: boolean;
  gearUpPressed: boolean;
  gearDownPressed: boolean;
  cameraPressed: boolean;
  resetPressed: boolean;
  pausePressed: boolean;
  photoPressed: boolean;
}

export class InputManager {
  private held = new Set<string>();
  private touchState = {
    throttle: 0,
    brake: 0,
    reverse: 0,
    left: 0,
    right: 0,
  };
  private gyroSteerValue = 0;
  private gyroEnabled = false;

  private justPressedQueue = new Set<string>();
  private prevGamepadButtons: boolean[] = [];

  private onKeyDownBound = (e: KeyboardEvent) => this.onKeyDown(e);
  private onKeyUpBound = (e: KeyboardEvent) => this.onKeyUp(e);
  private onBlurBound = () => this.clearHeld();
  private onOrientationBound = (e: DeviceOrientationEvent) => this.onDeviceOrientation(e);

  constructor() {
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    window.addEventListener('deviceorientation', this.onOrientationBound);
  }

  public setGyroEnabled(enabled: boolean): void {
    this.gyroEnabled = enabled;
    if (!enabled) this.gyroSteerValue = 0;
  }

  public setTouchControl(
    control: 'throttle' | 'brake' | 'reverse' | 'left' | 'right',
    active: boolean
  ): void {
    this.touchState[control] = active ? 1 : 0;
  }

  public triggerAction(action: 'gearUp' | 'gearDown' | 'camera' | 'reset' | 'pause' | 'photo'): void {
    this.justPressedQueue.add(action);
  }

  private onDeviceOrientation(e: DeviceOrientationEvent): void {
    if (!this.gyroEnabled || e.gamma === null) return;
    // Tilt phone left/right
    const gamma = Math.max(-45, Math.min(45, e.gamma));
    this.gyroSteerValue = Math.abs(gamma) < 4 ? 0 : -gamma / 35;
  }

  private onKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (!e.repeat) {
      if (e.code === 'KeyE') this.justPressedQueue.add('gearUp');
      if (e.code === 'KeyQ') this.justPressedQueue.add('gearDown');
      if (e.code === 'KeyC') this.justPressedQueue.add('camera');
      if (e.code === 'KeyR') this.justPressedQueue.add('reset');
      if (e.code === 'KeyP') this.justPressedQueue.add('photo');
      if (e.code === 'KeyF') {
        if (!document.fullscreenElement) {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          void document.exitFullscreen?.().catch(() => {});
        }
      }
      if (e.code === 'Escape') this.justPressedQueue.add('pause');
    }
    this.held.add(e.code);
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.held.delete(e.code);
  }

  public clearHeld(): void {
    this.held.clear();
    this.touchState.throttle = 0;
    this.touchState.brake = 0;
    this.touchState.reverse = 0;
    this.touchState.left = 0;
    this.touchState.right = 0;
  }

  public sample(): PlayerInputState {
    let throttle =
      this.held.has('KeyW') || this.held.has('ArrowUp') || this.touchState.throttle > 0 ? 1 : 0;
    let brake =
      this.held.has('KeyS') || this.held.has('ArrowDown') || this.touchState.brake > 0 ? 1 : 0;
    const reverse =
      this.held.has('KeyX') || this.held.has('KeyB') || this.touchState.reverse > 0 ? 1 : 0;
    let steer = 0;
    if (this.held.has('KeyA') || this.held.has('ArrowLeft') || this.touchState.left > 0) steer += 1;
    if (this.held.has('KeyD') || this.held.has('ArrowRight') || this.touchState.right > 0) steer -= 1;

    if (this.gyroEnabled && Math.abs(this.gyroSteerValue) > 0.05) {
      steer = Math.max(-1, Math.min(1, steer + this.gyroSteerValue));
    }

    // Poll Gamepad API if connected
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads?.[0];
    if (pad) {
      const stickX = Math.abs(pad.axes[0] ?? 0) > 0.12 ? -(pad.axes[0] ?? 0) : 0;
      if (Math.abs(stickX) > 0) steer = Math.max(-1, Math.min(1, steer + stickX));
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.08) throttle = Math.max(throttle, rt);
      if (lt > 0.08) brake = Math.max(brake, lt);

      const checkPadEdge = (btnIdx: number, action: string) => {
        const pressed = Boolean(pad.buttons[btnIdx]?.pressed);
        if (pressed && !this.prevGamepadButtons[btnIdx]) {
          this.justPressedQueue.add(action);
        }
        this.prevGamepadButtons[btnIdx] = pressed;
      };
      checkPadEdge(5, 'gearUp'); // RB
      checkPadEdge(4, 'gearDown'); // LB
      checkPadEdge(3, 'camera'); // Y
      checkPadEdge(9, 'pause'); // Start
    }

    const out: PlayerInputState = {
      throttle,
      brake,
      reverse,
      steer,
      lookBehind: this.held.has('KeyV'),
      gearUpPressed: this.justPressedQueue.has('gearUp'),
      gearDownPressed: this.justPressedQueue.has('gearDown'),
      cameraPressed: this.justPressedQueue.has('camera'),
      resetPressed: this.justPressedQueue.has('reset'),
      pausePressed: this.justPressedQueue.has('pause'),
      photoPressed: this.justPressedQueue.has('photo'),
    };
    this.justPressedQueue.clear();
    return out;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    window.removeEventListener('deviceorientation', this.onOrientationBound);
  }
}
