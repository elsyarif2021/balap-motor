import { TRAINING_LESSONS } from '../constants';
import { t } from '../locales/i18n';
import { SaveManager } from '../managers/SaveManager';
import { InputManager, PlayerInputState } from '../physics/InputManager';
import { TransmissionMode, WeatherType } from '../types';
import { TrackSplineLUT } from '../world/CircuitBuilder';

export type TouchControlKey = 'left' | 'right' | 'throttle' | 'brake' | 'reverse';

export interface RaceHUDActions {
  onCycleCamera: () => void;
  onEnterPhotoMode: () => void;
  onToggleMute: () => void;
  onPlayClick: () => void;
}

export interface RaceHUDUpdateParams {
  pos: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  lapTimeMs: number;
  bestLapMs: number;
  weather: WeatherType;
  speedKmh: number;
  gear: number;
  isReversing?: boolean;
  transmission?: TransmissionMode;
  bikeName?: string;
  rpmRatio: number;
  tireWear: number;
  tireTemp: number;
  fuel: number;
  cameraModeLabel: string;
  countdownState: 'hidden' | 'red_1' | 'red_2' | 'red_3' | 'green';
  trainingLessonIdx: number | null;
  pitToastVisible?: boolean;
  lut: TrackSplineLUT;
  playerU: number;
  aiUs: number[];
  activeInput?: PlayerInputState;
}

function formatLapTime(ms: number): string {
  if (!ms || ms <= 0) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

/**
 * Persistent Racing HUD Overlay & Honda Matic On-Screen Touch Controls.
 * Built for automatic CVT ("Twist & Go") operation with visually distinct,
 * multi-touch-safe buttons for Throttle (Maju/Gas), Brake (Rem), Reverse (Mundur),
 * and Left/Right Steering.
 */
export class RaceHUD {
  private container: HTMLElement;
  private touchLayer: HTMLElement;

  // Live telemetry references (updated without DOM rebuild)
  private hudPosEl: HTMLElement;
  private hudLapEl: HTMLElement;
  private hudTimeEl: HTMLElement;
  private hudBestEl: HTMLElement;
  private hudWeatherEl: HTMLElement;
  private hudSpeedEl: HTMLElement;
  private hudGearEl: HTMLElement;
  private hudDriveModeEl: HTMLElement;
  private hudBikeBadgeEl: HTMLElement;
  private hudRpmBarEl: HTMLElement;
  private hudTireEl: HTMLElement;
  private hudFuelEl: HTMLElement;
  private hudCamBtn: HTMLButtonElement;
  private hudMuteBtn: HTMLButtonElement;
  private countdownWrap: HTMLElement;
  private countdownBulbs: HTMLElement[];
  private countdownTextEl: HTMLElement;
  private trainingBannerEl: HTMLElement;
  private pitToastEl: HTMLElement;
  private minimapCanvas: HTMLCanvasElement;
  private minimapCtx: CanvasRenderingContext2D;

  // On-screen control elements & multi-pointer state
  private ctrlToggleBtn: HTMLButtonElement | null;
  private dctShiftCluster: HTMLElement | null;
  private cvtDriveChip: HTMLElement | null;
  private controlButtons = new Map<TouchControlKey, HTMLButtonElement>();
  private pointerControlMap = new Map<number, TouchControlKey>();
  private pointerCounts: Record<TouchControlKey, number> = {
    left: 0,
    right: 0,
    throttle: 0,
    brake: 0,
    reverse: 0,
  };

  constructor(
    private root: HTMLElement,
    private save: SaveManager,
    private input: InputManager,
    private transmission: TransmissionMode,
    private bikeName: string,
    private actions: RaceHUDActions
  ) {
    const isId = this.save.data.language === 'id';
    const minimal = this.save.data.controls.hudMinimal;
    const showControls = this.save.data.controls.touchControls !== 'off';
    const isManualDct = this.transmission === 'manual';

    this.container = document.createElement('div');
    this.container.className = `race-hud tabular-nums${minimal ? ' hud-minimal' : ''}`;
    this.container.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-cluster">
          <div class="hud-metric">
            <span class="hud-label">POS</span>
            <span class="hud-value accent" id="hud-pos">P1</span>
          </div>
          <div class="hud-metric">
            <span class="hud-label">LAP</span>
            <span class="hud-value" id="hud-lap">1/3</span>
          </div>
          <div class="hud-metric">
            <span class="hud-label">TIME</span>
            <span class="hud-value sm" id="hud-time">00:00.00</span>
          </div>
          <div class="hud-metric">
            <span class="hud-label">BEST</span>
            <span class="hud-value sm blue" id="hud-best">--:--.--</span>
          </div>
          <div class="hud-metric">
            <span class="hud-label">CONDITIONS</span>
            <span class="hud-value sm" id="hud-weather">SUNNY</span>
          </div>
        </div>

        <div class="hud-top-actions">
          <button class="btn-small ${showControls ? 'active' : ''}" id="hud-ctrl-btn" type="button">
            ${showControls ? (isId ? 'TOMBOL: ON' : 'CONTROLS: ON') : isId ? 'TOMBOL: OFF' : 'CONTROLS: OFF'}
          </button>
          <button class="btn-small" id="hud-cam-btn" type="button">CAM (C)</button>
          <button class="btn-small" id="hud-photo-btn" type="button">PHOTO (P)</button>
          <button class="btn-small" id="hud-mute-btn" type="button">${this.save.data.audio.muted ? 'MUTE' : 'SFX'}</button>
          <button class="btn-small" id="hud-pause-btn" type="button">PAUSE (ESC)</button>
        </div>
      </div>

      <div class="training-banner hidden" id="training-banner"></div>
      <div class="pit-toast hidden" id="pit-toast">${t(this.save.data.language, 'pitRefill')}</div>

      <div class="hud-center-banner hidden" id="countdown-wrap">
        <div class="countdown-lights">
          <div class="light-bulb"></div>
          <div class="light-bulb"></div>
          <div class="light-bulb"></div>
          <div class="light-bulb"></div>
          <div class="light-bulb"></div>
        </div>
        <div class="countdown-text" id="countdown-text">3</div>
      </div>

      <div class="hud-bottom-row">
        <div class="minimap-box">
          <canvas id="minimap-canvas" width="144" height="144"></canvas>
        </div>

        <div class="tach-cluster">
          <div>
            <div class="matic-bike-line" id="hud-bike-badge">${this.escapeHtml(this.bikeName)}</div>
            <div style="display:flex;align-items:baseline;gap:8px;justify-content:flex-end;">
              <span class="speed-readout" id="hud-speed">0</span>
              <span style="font-size:12px;color:#94a3b8;font-weight:700;">KM/H</span>
            </div>
            <div class="rpm-bar-track"><div class="rpm-bar-fill" id="hud-rpm-bar"></div></div>
            <div class="bike-health-row">
              <span id="hud-tire">TIRE 100%</span>
              <span id="hud-fuel">FUEL 100%</span>
            </div>
          </div>
          <div class="gear-badge matic-drive-badge">
            <span class="drive-mode-label" id="hud-drive-mode">${isManualDct ? 'DCT' : 'CVT'}</span>
            <span class="gear-num" id="hud-gear">${isManualDct ? '1' : 'D'}</span>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(this.container);

    this.hudPosEl = this.container.querySelector('#hud-pos')!;
    this.hudLapEl = this.container.querySelector('#hud-lap')!;
    this.hudTimeEl = this.container.querySelector('#hud-time')!;
    this.hudBestEl = this.container.querySelector('#hud-best')!;
    this.hudWeatherEl = this.container.querySelector('#hud-weather')!;
    this.hudSpeedEl = this.container.querySelector('#hud-speed')!;
    this.hudGearEl = this.container.querySelector('#hud-gear')!;
    this.hudDriveModeEl = this.container.querySelector('#hud-drive-mode')!;
    this.hudBikeBadgeEl = this.container.querySelector('#hud-bike-badge')!;
    this.hudRpmBarEl = this.container.querySelector('#hud-rpm-bar')!;
    this.hudTireEl = this.container.querySelector('#hud-tire')!;
    this.hudFuelEl = this.container.querySelector('#hud-fuel')!;
    this.hudCamBtn = this.container.querySelector('#hud-cam-btn')!;
    this.hudMuteBtn = this.container.querySelector('#hud-mute-btn')!;
    this.countdownWrap = this.container.querySelector('#countdown-wrap')!;
    this.countdownBulbs = Array.from(this.container.querySelectorAll('.light-bulb'));
    this.countdownTextEl = this.container.querySelector('#countdown-text')!;
    this.trainingBannerEl = this.container.querySelector('#training-banner')!;
    this.pitToastEl = this.container.querySelector('#pit-toast')!;
    this.minimapCanvas = this.container.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.ctrlToggleBtn = this.container.querySelector('#hud-ctrl-btn');

    // Persistent Honda Matic Touch & On-Screen Control Overlay
    this.touchLayer = document.createElement('div');
    this.touchLayer.className = showControls ? 'touch-controls' : 'touch-controls hidden';
    this.touchLayer.innerHTML = `
      <div class="touch-cluster touch-steer-pod" aria-label="Steering Controls">
        <button class="touch-btn steer" id="t-left" type="button" aria-label="Steer Left">
          <svg class="touch-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/>
          </svg>
          <span>${isId ? 'KIRI' : 'LEFT'}</span>
          <span class="touch-btn-sub">A / &larr;</span>
        </button>
        <button class="touch-btn steer" id="t-right" type="button" aria-label="Steer Right">
          <svg class="touch-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z"/>
          </svg>
          <span>${isId ? 'KANAN' : 'RIGHT'}</span>
          <span class="touch-btn-sub">D / &rarr;</span>
        </button>
      </div>

      <div class="touch-matic-right">
        <div class="matic-cvt-pill ${isManualDct ? 'hidden' : ''}" id="t-cvt-pill">
          <span class="cvt-dot"></span>
          <span>CVT AUTO &bull; eSP+</span>
        </div>
        <div class="touch-cluster dct-shift-cluster ${isManualDct ? '' : 'hidden'}" id="t-dct-shifts">
          <button class="touch-btn shift" id="t-gdown" type="button" aria-label="Shift Down">
            <span>G-</span>
            <span class="touch-btn-sub">Q</span>
          </button>
          <button class="touch-btn shift" id="t-gup" type="button" aria-label="Shift Up">
            <span>G+</span>
            <span class="touch-btn-sub">E</span>
          </button>
        </div>

        <div class="touch-cluster touch-pedal-pod" aria-label="Honda Matic Drive Pedals">
          <button class="touch-btn reverse" id="t-rev" type="button" aria-label="Reverse">
            <svg class="touch-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="currentColor" d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/>
            </svg>
            <span>${isId ? 'MUNDUR' : 'REV'}</span>
            <span class="touch-btn-sub">R &bull; X</span>
          </button>

          <button class="touch-btn brake" id="t-brake" type="button" aria-label="Brake">
            <svg class="touch-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 16c-3.31 0-6-2.69-6-6s2.69-6 6-6 6 2.69 6 6-2.69 6-6 6zm-2-9h4v6h-4z"/>
            </svg>
            <span>${isId ? 'REM' : 'BRAKE'}</span>
            <span class="touch-btn-sub">CBS &bull; S</span>
          </button>

          <button class="touch-btn gas" id="t-gas" type="button" aria-label="Throttle Forward">
            <svg class="touch-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="currentColor" d="M12 4l-7 8h4.5v8h5v-8H19z"/>
            </svg>
            <span>${isId ? 'MAJU / GAS' : 'GAS / FWD'}</span>
            <span class="touch-btn-sub">CVT &bull; W</span>
          </button>
        </div>
      </div>
    `;
    this.root.appendChild(this.touchLayer);

    this.dctShiftCluster = this.touchLayer.querySelector('#t-dct-shifts');
    this.cvtDriveChip = this.touchLayer.querySelector('#t-cvt-pill');

    this.bindEvents(isId);
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private bindEvents(isId: boolean): void {
    this.ctrlToggleBtn?.addEventListener('click', () => {
      const next = this.save.data.controls.touchControls === 'off' ? 'on' : 'off';
      this.save.data.controls.touchControls = next;
      this.save.save();
      const visible = next !== 'off';
      this.touchLayer.classList.toggle('hidden', !visible);
      if (!visible) this.releaseAllPointers();
      if (this.ctrlToggleBtn) {
        this.ctrlToggleBtn.classList.toggle('active', visible);
        this.ctrlToggleBtn.textContent = visible
          ? isId
            ? 'TOMBOL: ON'
            : 'CONTROLS: ON'
          : isId
            ? 'TOMBOL: OFF'
            : 'CONTROLS: OFF';
      }
    });

    this.hudCamBtn.addEventListener('click', () => this.actions.onCycleCamera());
    this.container.querySelector('#hud-photo-btn')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onEnterPhotoMode();
    });
    this.hudMuteBtn.addEventListener('click', () => {
      this.actions.onToggleMute();
      this.hudMuteBtn.textContent = this.save.data.audio.muted ? 'MUTE' : 'SFX';
    });
    this.container.querySelector('#hud-pause-btn')?.addEventListener('click', () => {
      this.input.triggerAction('pause');
    });

    const bindHold = (id: string, ctrl: TouchControlKey) => {
      const btn = this.touchLayer.querySelector(`#${id}`) as HTMLButtonElement | null;
      if (!btn) return;
      this.controlButtons.set(ctrl, btn);

      btn.addEventListener('pointerdown', (e: PointerEvent) => {
        e.preventDefault();
        if (this.pointerControlMap.has(e.pointerId)) return;
        this.pointerControlMap.set(e.pointerId, ctrl);
        this.pointerCounts[ctrl]++;
        this.input.setTouchControl(ctrl, true);
        btn.classList.add('pressed');
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // Ignore environments where pointer capture is unavailable
        }
      });

      const releasePointer = (e: PointerEvent) => {
        const mapped = this.pointerControlMap.get(e.pointerId);
        if (mapped !== ctrl) return;
        this.pointerControlMap.delete(e.pointerId);
        this.pointerCounts[ctrl] = Math.max(0, this.pointerCounts[ctrl] - 1);
        if (this.pointerCounts[ctrl] === 0) {
          this.input.setTouchControl(ctrl, false);
          btn.classList.remove('pressed');
        }
      };

      btn.addEventListener('pointerup', releasePointer);
      btn.addEventListener('pointercancel', releasePointer);
      btn.addEventListener('lostpointercapture', releasePointer);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    };

    bindHold('t-left', 'left');
    bindHold('t-right', 'right');
    bindHold('t-rev', 'reverse');
    bindHold('t-brake', 'brake');
    bindHold('t-gas', 'throttle');

    this.touchLayer.querySelector('#t-gup')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.input.triggerAction('gearUp');
    });
    this.touchLayer.querySelector('#t-gdown')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.input.triggerAction('gearDown');
    });
  }

  private releaseAllPointers(): void {
    this.pointerControlMap.clear();
    (Object.keys(this.pointerCounts) as TouchControlKey[]).forEach((k) => {
      this.pointerCounts[k] = 0;
      this.input.setTouchControl(k, false);
      this.controlButtons.get(k)?.classList.remove('pressed');
    });
  }

  public update(params: RaceHUDUpdateParams): void {
    this.hudPosEl.textContent = `P${params.pos}/${params.totalRacers}`;
    this.hudLapEl.textContent = `${params.lap}/${params.totalLaps}`;
    this.hudTimeEl.textContent = formatLapTime(params.lapTimeMs);
    this.hudBestEl.textContent = formatLapTime(params.bestLapMs);
    this.hudWeatherEl.textContent = params.weather.replace('_', ' ').toUpperCase();
    this.hudSpeedEl.textContent = String(Math.round(params.speedKmh));

    const trans = params.transmission ?? this.transmission;
    const isAutoCvt = trans === 'auto';
    if (params.bikeName && this.hudBikeBadgeEl.textContent !== params.bikeName) {
      this.hudBikeBadgeEl.textContent = params.bikeName;
    }

    if (this.dctShiftCluster) this.dctShiftCluster.classList.toggle('hidden', isAutoCvt);
    if (this.cvtDriveChip) this.cvtDriveChip.classList.toggle('hidden', !isAutoCvt);

    // Honda Matic CVT displays D (Drive), R (Reverse), or N (Standstill)
    if (params.isReversing) {
      this.hudDriveModeEl.textContent = isAutoCvt ? 'CVT' : 'DCT';
      this.hudGearEl.textContent = 'R';
      this.hudGearEl.style.color = '#f97316';
    } else if (isAutoCvt) {
      this.hudDriveModeEl.textContent = 'CVT';
      const isMovingOrGas = params.speedKmh > 1 || (params.activeInput?.throttle ?? 0) > 0.05;
      this.hudGearEl.textContent = isMovingOrGas ? 'D' : 'N';
      this.hudGearEl.style.color = isMovingOrGas ? '#4ade80' : '#facc15';
    } else {
      this.hudDriveModeEl.textContent = 'DCT';
      this.hudGearEl.textContent = String(params.gear);
      this.hudGearEl.style.color = '';
    }

    this.hudRpmBarEl.style.width = `${Math.round(params.rpmRatio * 100)}%`;
    this.hudTireEl.textContent = `TIRE ${Math.round(params.tireWear)}% (${Math.round(params.tireTemp)}°C)`;
    this.hudFuelEl.textContent = `FUEL ${Math.round(params.fuel)}%`;
    this.hudCamBtn.textContent = `${params.cameraModeLabel.toUpperCase()} (C)`;

    // Sync button illumination when controlled via keyboard or gamepad
    if (params.activeInput) {
      const inp = params.activeInput;
      this.controlButtons.get('left')?.classList.toggle('pressed', inp.steer > 0.1 || this.pointerCounts.left > 0);
      this.controlButtons.get('right')?.classList.toggle('pressed', inp.steer < -0.1 || this.pointerCounts.right > 0);
      this.controlButtons.get('throttle')?.classList.toggle('pressed', inp.throttle > 0.05 || this.pointerCounts.throttle > 0);
      this.controlButtons.get('brake')?.classList.toggle('pressed', inp.brake > 0.05 || this.pointerCounts.brake > 0);
      this.controlButtons.get('reverse')?.classList.toggle('pressed', inp.reverse > 0.05 || this.pointerCounts.reverse > 0);
    }

    if (params.pitToastVisible) this.pitToastEl.classList.remove('hidden');
    else this.pitToastEl.classList.add('hidden');

    if (params.countdownState === 'hidden') {
      this.countdownWrap.classList.add('hidden');
    } else {
      this.countdownWrap.classList.remove('hidden');
      const countRed =
        params.countdownState === 'red_1'
          ? 2
          : params.countdownState === 'red_2'
            ? 4
            : params.countdownState === 'red_3'
              ? 5
              : 0;
      const isGreen = params.countdownState === 'green';
      this.countdownBulbs.forEach((b, i) => {
        b.className = 'light-bulb';
        if (isGreen) b.classList.add('green');
        else if (i < countRed) b.classList.add('red');
      });
      this.countdownTextEl.textContent = isGreen
        ? 'GO!'
        : params.countdownState === 'red_1'
          ? '3'
          : params.countdownState === 'red_2'
            ? '2'
            : '1';
      this.countdownTextEl.style.color = isGreen ? '#22c55e' : '#ffffff';
    }

    if (params.trainingLessonIdx !== null && TRAINING_LESSONS[params.trainingLessonIdx]) {
      const l = TRAINING_LESSONS[params.trainingLessonIdx];
      this.trainingBannerEl.classList.remove('hidden');
      this.trainingBannerEl.innerHTML = `<strong>${l.title}:</strong> ${l.goal}`;
    } else {
      this.trainingBannerEl.classList.add('hidden');
    }

    if (!this.save.data.controls.hudMinimal) {
      this.drawMinimap(params.lut, params.playerU, params.aiUs);
    }
  }

  private drawMinimap(lut: TrackSplineLUT, playerU: number, aiUs: number[]): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const spanX = Math.max(1, lut.maxX - lut.minX);
    const spanZ = Math.max(1, lut.maxZ - lut.minZ);
    const pad = 14;
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    const offX = (w - spanX * scale) * 0.5 - lut.minX * scale;
    const offY = (h - spanZ * scale) * 0.5 - lut.minZ * scale;

    ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i < lut.sampleCount; i += 4) {
      const p = lut.positions[i];
      const sx = p.x * scale + offX;
      const sy = p.z * scale + offY;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    for (const u of aiUs) {
      const idx = Math.floor((((u % 1) + 1) % 1) * lut.sampleCount);
      const p = lut.positions[idx];
      ctx.beginPath();
      ctx.arc(p.x * scale + offX, p.z * scale + offY, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    const pIdx = Math.floor((((playerU % 1) + 1) % 1) * lut.sampleCount);
    const pp = lut.positions[pIdx];
    ctx.fillStyle = '#ef1a2d';
    ctx.beginPath();
    ctx.arc(pp.x * scale + offX, pp.z * scale + offY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  public dispose(): void {
    this.releaseAllPointers();
    this.container.remove();
    this.touchLayer.remove();
  }
}
