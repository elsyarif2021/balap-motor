import { RaceHUD, RaceHUDUpdateParams } from '../components/RaceHUD';
import {
  BIKES,
  CAREER_STAGES,
  CIRCUITS,
  GRAPHICS_PRESETS,
  LIVERY_SWATCHES,
  TIRE_COMPOUNDS,
  UPGRADE_KEYS,
  WEATHER_OPTIONS,
} from '../constants';
import { t } from '../locales/i18n';
import { SaveManager } from '../managers/SaveManager';
import { CAMERA_MODES } from '../physics/CameraController';
import { InputManager } from '../physics/InputManager';
import {
  BikeClass,
  DifficultyLevel,
  GameMode,
  GraphicsPreset,
  HandlingMode,
  PaintFinish,
  RaceConfig,
  RacerResult,
  TireCompound,
  WeatherType,
} from '../types';

export type ScreenId =
  | 'title'
  | 'garage'
  | 'rider'
  | 'setup'
  | 'leaderboard'
  | 'settings'
  | 'multiplayer'
  | 'racing'
  | 'pause'
  | 'photo'
  | 'replay'
  | 'results';

export interface UIActions {
  onNavigate: (screen: ScreenId, mode?: GameMode) => void;
  onStartRace: (config: RaceConfig) => void;
  onResumeRace: () => void;
  onRestartRace: () => void;
  onQuitToMenu: () => void;
  onBikeChanged: () => void;
  onRiderChanged: () => void;
  onGarageFocus: (part: 'full' | 'front' | 'engine' | 'rear' | 'rider') => void;
  onGraphicsChanged: () => void;
  onAudioChanged: () => void;
  onHapticsChanged: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onEnterXR: () => void;
  onEnterSimulator: () => void;
  onPlayClick: () => void;
  onEnterPhotoMode: () => void;
  onExitPhotoMode: () => void;
  onPhotoParamsChanged: (params: { fov: number; exposure: number; filter: string }) => void;
  onCapturePhoto: (filter: string) => void;
  onStartReplay: () => void;
  onExitReplay: () => void;
  onReplayCommand: (cmd: { playing?: boolean; speed?: number; time?: number }) => void;
}

const ALL_BIKE_CLASSES: ('ALL' | BikeClass)[] = [
  'ALL',
  '110cc eSP',
  '125cc eSP+',
  '160cc 4-Valve',
  'Maxi 250-350cc',
  '750cc DCT / Race',
];

const PAINT_FINISHES: PaintFinish[] = ['gloss', 'metallic', 'matte', 'carbon'];
const NATIONALITIES = ['IDN', 'JPN', 'ITA', 'ESP', 'USA', 'GBR', 'FRA', 'AUS', 'DEU', 'INT'];

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatLapTime(ms: number): string {
  if (!ms || ms <= 0) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class GameUI {
  private root: HTMLElement;
  private currentScreen: ScreenId = 'title';
  private garageTab: 'livery' | 'upgrades' | 'inspect' = 'livery';
  private garageClassFilter: 'ALL' | BikeClass = 'ALL';
  private setupMode: GameMode = 'quick_race';
  private raceConfig: RaceConfig;
  private xrSupported = false;

  // Photo state
  private photoFov = 58;
  private photoExposure = 1.1;
  private photoFilter = 'none';
  private photoHideUi = false;

  // Replay state
  private replayPlaying = true;
  private replaySpeed = 1;
  private replayTimeEl: HTMLElement | null = null;
  private replayScrubEl: HTMLInputElement | null = null;
  private replayPlayBtn: HTMLButtonElement | null = null;
  private replayCamBtn: HTMLButtonElement | null = null;

  // Live Racing HUD overlay component
  private raceHud: RaceHUD | null = null;

  constructor(
    private save: SaveManager,
    private input: InputManager,
    private actions: UIActions
  ) {
    let el = document.getElementById('game-ui-root');
    if (!el) {
      el = document.createElement('div');
      el.id = 'game-ui-root';
      document.body.appendChild(el);
    }
    this.root = el;

    this.raceConfig = {
      mode: 'quick_race',
      circuitId: CIRCUITS[0].id,
      weather: 'sunny',
      dynamicWeather: false,
      difficulty: 'normal',
      opponentsCount: 11,
      laps: 3,
      handling: this.save.data.handling,
      transmission: this.save.data.transmission,
      tireCompound: this.save.data.tireCompound,
    };

    if (navigator.xr) {
      navigator.xr
        .isSessionSupported('immersive-vr')
        .then((ok) => {
          this.xrSupported = ok;
          if (this.currentScreen === 'title') this.render();
        })
        .catch(() => {});
    }

    window.addEventListener('keydown', (e) => {
      if (this.currentScreen === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        this.actions.onPlayClick();
        this.openSetup('quick_race');
      }
    });
  }

  private L(key: Parameters<typeof t>[1]): string {
    return t(this.save.data.language, key);
  }

  public getRaceConfig(): RaceConfig {
    return this.raceConfig;
  }

  public showScreen(screen: ScreenId, mode?: GameMode): void {
    this.currentScreen = screen;
    if (mode) this.setupMode = mode;
    this.render();
  }

  public openSetup(mode: GameMode): void {
    if (mode === 'multiplayer') {
      this.showScreen('multiplayer');
      return;
    }

    this.setupMode = mode;
    this.raceConfig.mode = mode;

    if (mode === 'career') {
      const stage = CAREER_STAGES[Math.min(this.save.data.career.stageIndex, CAREER_STAGES.length - 1)];
      this.raceConfig.circuitId = stage.circuitId;
      this.raceConfig.opponentsCount = 15;
      this.raceConfig.laps = 2;
      this.raceConfig.difficulty = this.save.data.career.stageIndex >= 3 ? 'pro' : 'normal';
    } else if (mode === 'championship') {
      const ch = this.save.data.championship;
      this.raceConfig.circuitId = ch.circuitIds[ch.roundIndex % ch.circuitIds.length];
      this.raceConfig.opponentsCount = 23;
      this.raceConfig.laps = 3;
    } else if (mode === 'sprint') {
      this.raceConfig.opponentsCount = 15;
      this.raceConfig.laps = 2;
    } else if (mode === 'endurance') {
      this.raceConfig.opponentsCount = 15;
      this.raceConfig.laps = 8;
      this.raceConfig.dynamicWeather = true;
    } else if (mode === 'custom_gp') {
      this.raceConfig.opponentsCount = 18;
      this.raceConfig.laps = 5;
    } else if (mode === 'time_trial' || mode === 'practice' || mode === 'training') {
      this.raceConfig.opponentsCount = 0;
      this.raceConfig.laps = mode === 'training' ? 1 : 3;
      if (mode === 'training') {
        this.raceConfig.circuitId = CIRCUITS[0].id;
        this.raceConfig.weather = 'sunny';
      }
    } else {
      if (this.raceConfig.opponentsCount === 0) this.raceConfig.opponentsCount = 11;
    }

    this.showScreen('setup', mode);
  }

  private render(): void {
    this.raceHud?.dispose();
    this.raceHud = null;
    this.root.innerHTML = '';
    if (this.currentScreen === 'title') this.renderTitleScreen();
    else if (this.currentScreen === 'garage') this.renderGarageScreen();
    else if (this.currentScreen === 'rider') this.renderRiderScreen();
    else if (this.currentScreen === 'setup') this.renderSetupScreen();
    else if (this.currentScreen === 'leaderboard') this.renderLeaderboardScreen();
    else if (this.currentScreen === 'settings') this.renderSettingsScreen();
    else if (this.currentScreen === 'multiplayer') this.renderMultiplayerModal();
    else if (this.currentScreen === 'racing') this.renderRacingHUD();
    else if (this.currentScreen === 'pause') {
      this.renderRacingHUD();
      this.renderPauseModal();
    } else if (this.currentScreen === 'photo') {
      this.renderPhotoModeOverlay();
    } else if (this.currentScreen === 'replay') {
      this.renderReplayBar();
    }
  }

  private renderTitleScreen(): void {
    const bike = this.save.getSelectedBike();
    const lang = this.save.data.language;
    const wrap = document.createElement('div');
    wrap.className = 'title-screen';
    wrap.innerHTML = `
      <div class="title-topbar">
        <div class="profile-pill tabular-nums">
          <span>LVL <strong>${this.save.data.level}</strong></span>
          <span>CR <strong>$${this.save.data.credits.toLocaleString()}</strong></span>
          <span>BIKE: <strong>${bike.name} (${bike.bikeClass})</strong></span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn-small active" id="btn-lang-toggle">${lang === 'id' ? 'ID / EN' : 'EN / ID'}</button>
          ${this.xrSupported ? `<button class="btn-small" id="btn-enter-xr">ENTER XR</button>` : ''}
          <button class="btn-small" id="btn-enter-sim">XR SIMULATOR</button>
          <button class="btn-small" id="btn-title-mute">${this.save.data.audio.muted ? 'UNMUTE' : 'AUDIO ON'}</button>
        </div>
      </div>

      <div class="title-main">
        <div class="title-logo-wrap">
          <svg viewBox="0 0 560 132" width="100%" aria-label="HONDA MATIC RACING 4K">
            <defs>
              <linearGradient id="metalGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#ffffff" />
                <stop offset="55%" stop-color="#cbd5e1" />
                <stop offset="100%" stop-color="#64748b" />
              </linearGradient>
              <linearGradient id="redGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#ff2438" />
                <stop offset="100%" stop-color="#f97316" />
              </linearGradient>
            </defs>
            <polygon points="0,12 18,12 10,32 0,32" fill="#ff2438"/>
            <text x="26" y="30" fill="#00b7ff" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="14" letter-spacing="3">${this.L('tagline')}</text>
            <text x="0" y="92" fill="url(#metalGrad)" font-family="Teko, sans-serif" font-weight="700" font-style="italic" font-size="72" letter-spacing="1.5">HONDA MATIC</text>
            <rect x="315" y="42" width="185" height="44" transform="skewX(-14)" fill="url(#redGrad)" />
            <text x="330" y="75" fill="#ffffff" font-family="Teko, sans-serif" font-weight="700" font-style="italic" font-size="36" letter-spacing="2">RACING 4K</text>
            <text x="2" y="122" fill="#dfff00" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="16" letter-spacing="3.5">${lang === 'id' ? '30 MOTOR HONDA MATIC · 15 SIRKUIT · 10 MODE' : '30 HONDA MATIC SCOOTERS · 15 CIRCUITS · 10 MODES'}</text>
          </svg>
        </div>

        <div class="title-nav-grid">
          <button class="btn-primary-race" id="nav-play">
            <span>${this.L('play')}</span>
            <span style="font-size:20px;font-family:var(--font-ui);">${this.L('quickRaceDesc')}</span>
          </button>
          <button class="btn-menu accent" id="nav-career"><span>${this.L('career')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu accent" id="nav-champ"><span>${this.L('championship')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-sprint"><span>${this.L('sprint')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-endurance"><span>${this.L('endurance')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-timetrial"><span>${this.L('timeTrial')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-practice"><span>${this.L('practice')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-training"><span>${this.L('training')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-customgp"><span>${this.L('customGp')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-multiplayer"><span>${this.L('multiplayer')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-garage"><span>${this.L('garage')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-rider"><span>${this.L('riderGear')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-leaderboard"><span>${this.L('leaderboard')}</span><span>&rsaquo;</span></button>
          <button class="btn-menu" id="nav-settings"><span>${this.L('settings')}</span><span>&rsaquo;</span></button>
        </div>
      </div>

      <div class="title-footer">
        <div class="control-hint-line">
          W/S Gas &amp; Rem &middot; X Mundur &middot; A/D Belok &middot; Q/E CVT &middot; C Kamera &middot; V Spion &middot; P Foto &middot; R Reset
        </div>
        <div class="control-hint-line">
          TEAM: ${escapeHtml(this.save.data.career.teamName.toUpperCase())} &middot; RIDER #${this.save.data.rider.number} ${escapeHtml(this.save.data.rider.name)} (${escapeHtml(this.save.data.rider.nationality)})
        </div>
      </div>
    `;
    this.root.appendChild(wrap);

    const bind = (id: string, fn: () => void) => {
      wrap.querySelector(`#${id}`)?.addEventListener('click', () => {
        this.actions.onPlayClick();
        fn();
      });
    };

    bind('btn-lang-toggle', () => {
      this.save.data.language = this.save.data.language === 'id' ? 'en' : 'id';
      this.save.save();
      this.render();
    });
    bind('nav-play', () => this.openSetup('quick_race'));
    bind('nav-career', () => this.openSetup('career'));
    bind('nav-champ', () => this.openSetup('championship'));
    bind('nav-sprint', () => this.openSetup('sprint'));
    bind('nav-endurance', () => this.openSetup('endurance'));
    bind('nav-timetrial', () => this.openSetup('time_trial'));
    bind('nav-practice', () => this.openSetup('practice'));
    bind('nav-training', () => this.openSetup('training'));
    bind('nav-customgp', () => this.openSetup('custom_gp'));
    bind('nav-multiplayer', () => this.openSetup('multiplayer'));
    bind('nav-garage', () => this.actions.onNavigate('garage'));
    bind('nav-rider', () => this.actions.onNavigate('rider'));
    bind('nav-leaderboard', () => this.actions.onNavigate('leaderboard'));
    bind('nav-settings', () => this.actions.onNavigate('settings'));
    bind('btn-enter-xr', () => this.actions.onEnterXR());
    bind('btn-enter-sim', () => this.actions.onEnterSimulator());
    bind('btn-title-mute', () => {
      this.actions.onToggleMute();
      this.render();
    });
  }

  private renderMultiplayerModal(): void {
    const modal = document.createElement('div');
    modal.className = 'center-modal-backdrop';
    modal.innerHTML = `
      <div class="center-modal-card" style="max-width:520px;">
        <h2 class="modal-title">${this.L('multiplayerTitle')}</h2>
        <p style="font-size:13px;line-height:1.55;color:#cbd5e1;margin:0;">
          ${this.L('multiplayerNotice')}
        </p>
        <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
          <button class="btn-small" id="mp-quick">${this.L('play')}</button>
          <button class="btn-small active" id="mp-back">${this.L('backMenu')}</button>
        </div>
      </div>
    `;
    this.root.appendChild(modal);

    modal.querySelector('#mp-quick')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.openSetup('quick_race');
    });
    modal.querySelector('#mp-back')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onNavigate('title');
    });
  }

  private renderGarageScreen(): void {
    const bike = this.save.getSelectedBike();
    const stats = this.save.getEffectiveStats(bike);
    const custom = this.save.getBikeCustomization(bike.id);
    const upg = this.save.data.bikeUpgrades[bike.id] ?? {
      engine: 0, braking: 0, suspension: 0, transmission: 0, aerodynamics: 0, exhaust: 0, tires: 0, tractionControl: 0,
    };

    const filteredBikes =
      this.garageClassFilter === 'ALL'
        ? BIKES
        : BIKES.filter((b) => b.bikeClass === this.garageClassFilter);

    const wrap = document.createElement('div');
    wrap.className = 'modal-shell transparent-center';
    wrap.innerHTML = `
      <div class="modal-header">
        <div>
          <h2 class="modal-title">GARASI 360° <span>HONDA MATIC</span></h2>
          <div style="font-size:12px;color:#94a3b8;">30 Motor Honda Matic &middot; 5 Kelas &middot; Credits: <strong style="color:#facc15">$${this.save.data.credits.toLocaleString()}</strong></div>
        </div>
        <div style="display:flex;gap:8px;pointer-events:auto;">
          <button class="btn-small" id="btn-garage-race">${this.L('raceThisBike')}</button>
          <button class="btn-small" id="btn-garage-back">${this.L('backMenu')}</button>
        </div>
      </div>

      <div class="garage-layout">
        <div class="panel-box garage-sidebar interactive-panel">
          <div class="chip-group">
            ${ALL_BIKE_CLASSES.map(
              (cls) =>
                `<button class="btn-small ${this.garageClassFilter === cls ? 'active' : ''}" data-cls="${cls}">${cls}</button>`
            ).join('')}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${filteredBikes
              .map((b) => {
                const owned = this.save.data.ownedBikeIds.includes(b.id);
                const selected = b.id === bike.id;
                return `
                  <button class="bike-card-item ${selected ? 'selected' : ''}" data-bike-id="${b.id}">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <strong>${b.name}</strong>
                      <span style="font-size:11px;color:${selected ? '#facc15' : owned ? '#4ade80' : '#00b4ff'};">
                        ${selected ? 'SELECTED' : owned ? 'OWNED' : `$${b.price.toLocaleString()}`}
                      </span>
                    </div>
                    <div style="font-size:11px;color:#94a3b8;">${b.brand} &middot; ${b.bikeClass} &middot; ${b.stats.powerHp} HP &middot; ${b.stats.maxSpeed} km/h</div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="panel-box garage-sidebar interactive-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${bike.name}</strong>
            <span style="font-size:12px;color:#facc15;">${stats.powerHp} HP / ${stats.weightKg} kg</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <div class="stat-row"><span>TOP SPEED</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${Math.min(100, (stats.maxSpeed / 315) * 100)}%"></div></div><span>${stats.maxSpeed}</span></div>
            <div class="stat-row"><span>ACCEL</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${stats.acceleration}%"></div></div><span>${stats.acceleration}</span></div>
            <div class="stat-row"><span>BRAKING</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${stats.braking}%"></div></div><span>${stats.braking}</span></div>
            <div class="stat-row"><span>HANDLING</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${stats.handling}%"></div></div><span>${stats.handling}</span></div>
            <div class="stat-row"><span>GRIP</span><div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${stats.grip}%"></div></div><span>${stats.grip}</span></div>
          </div>

          <div class="chip-group">
            <button class="btn-small ${this.garageTab === 'livery' ? 'active' : ''}" data-tab="livery">${this.L('liveryTab')}</button>
            <button class="btn-small ${this.garageTab === 'upgrades' ? 'active' : ''}" data-tab="upgrades">${this.L('upgradesTab')}</button>
            <button class="btn-small ${this.garageTab === 'inspect' ? 'active' : ''}" data-tab="inspect">${this.L('inspectTab')}</button>
          </div>

          <div id="garage-tab-body" style="display:flex;flex-direction:column;gap:10px;"></div>
        </div>
      </div>

      <div class="garage-bottom-dock">
        <span style="font-size:12px;color:#cbd5e1;">CLASS: <strong>${bike.bikeClass}</strong> &middot; FINISH: <strong>${(custom.finish ?? 'gloss').toUpperCase()}</strong></span>
        <span style="font-size:12px;color:#94a3b8;">Drag 3D viewport to rotate &middot; Scroll to zoom</span>
      </div>
    `;
    this.root.appendChild(wrap);

    const tabBody = wrap.querySelector('#garage-tab-body')!;
    if (this.garageTab === 'livery') {
      tabBody.innerHTML = `
        <div style="font-size:12px;color:#94a3b8;">${this.L('paintFinish')}</div>
        <div class="chip-group">
          ${PAINT_FINISHES.map(
            (fin) => `<button class="btn-small ${(custom.finish ?? 'gloss') === fin ? 'active' : ''}" data-finish="${fin}">${fin.toUpperCase()}</button>`
          ).join('')}
        </div>
        <div style="font-size:12px;color:#94a3b8;">PRIMARY PAINT</div>
        <div class="swatch-row">${LIVERY_SWATCHES.map((c) => `<button class="swatch-btn ${custom.primaryColor === c ? 'active' : ''}" data-pcol="${c}" style="background:${c}"></button>`).join('')}</div>
        <div style="font-size:12px;color:#94a3b8;">CARBON / SECONDARY</div>
        <div class="swatch-row">${LIVERY_SWATCHES.map((c) => `<button class="swatch-btn ${custom.secondaryColor === c ? 'active' : ''}" data-scol="${c}" style="background:${c}"></button>`).join('')}</div>
        <div style="font-size:12px;color:#94a3b8;">ACCENT &amp; RIMS</div>
        <div class="swatch-row">${LIVERY_SWATCHES.map((c) => `<button class="swatch-btn ${custom.accentColor === c ? 'active' : ''}" data-acol="${c}" style="background:${c}"></button>`).join('')}</div>
        <div class="swatch-row">${LIVERY_SWATCHES.map((c) => `<button class="swatch-btn ${custom.wheelColor === c ? 'active' : ''}" data-wcol="${c}" style="background:${c}"></button>`).join('')}</div>
      `;
      tabBody.querySelectorAll('[data-finish]').forEach((b) =>
        b.addEventListener('click', () => {
          this.actions.onPlayClick();
          custom.finish = (b as HTMLElement).dataset.finish as PaintFinish;
          this.save.save();
          this.actions.onBikeChanged();
          this.render();
        })
      );
      tabBody.querySelectorAll('[data-pcol]').forEach((b) =>
        b.addEventListener('click', () => {
          custom.primaryColor = (b as HTMLElement).dataset.pcol!;
          this.save.save();
          this.actions.onBikeChanged();
          this.render();
        })
      );
      tabBody.querySelectorAll('[data-scol]').forEach((b) =>
        b.addEventListener('click', () => {
          custom.secondaryColor = (b as HTMLElement).dataset.scol!;
          this.save.save();
          this.actions.onBikeChanged();
          this.render();
        })
      );
      tabBody.querySelectorAll('[data-acol]').forEach((b) =>
        b.addEventListener('click', () => {
          custom.accentColor = (b as HTMLElement).dataset.acol!;
          this.save.save();
          this.actions.onBikeChanged();
          this.render();
        })
      );
      tabBody.querySelectorAll('[data-wcol]').forEach((b) =>
        b.addEventListener('click', () => {
          custom.wheelColor = (b as HTMLElement).dataset.wcol!;
          this.save.save();
          this.actions.onBikeChanged();
          this.render();
        })
      );
    } else if (this.garageTab === 'upgrades') {
      tabBody.innerHTML = UPGRADE_KEYS.map((u) => {
        const lvl = upg[u.key] ?? 0;
        const cost = this.save.getUpgradeCost(bike, u.key);
        const maxed = lvl >= 3;
        const canAfford = this.save.data.credits >= cost;
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,0.07);padding-bottom:6px;">
            <div>
              <div style="font-size:12px;font-weight:700;">${u.label} <span style="color:#facc15;">LV ${lvl}/3</span></div>
              <div style="font-size:10px;color:#94a3b8;">${u.desc}</div>
            </div>
            <button class="btn-small" data-upg="${u.key}" ${maxed || !canAfford ? 'disabled' : ''}>
              ${maxed ? 'MAX' : `$${cost.toLocaleString()}`}
            </button>
          </div>
        `;
      }).join('');
      tabBody.querySelectorAll('[data-upg]').forEach((b) =>
        b.addEventListener('click', () => {
          this.actions.onPlayClick();
          const key = (b as HTMLElement).dataset.upg as keyof typeof upg;
          if (this.save.purchaseUpgrade(bike, key)) {
            this.render();
          }
        })
      );
    } else {
      tabBody.innerHTML = `
        <div style="font-size:12px;color:#94a3b8;">INSPEKSI KOMPONEN HONDA MATIC</div>
        <button class="btn-small" data-focus="full">TAMPILAN PENUH 360°</button>
        <button class="btn-small" data-focus="front">TAMENG DEPAN &amp; SPEEDOMETER</button>
        <button class="btn-small" data-focus="engine">DEK, RANGKA &amp; CVT</button>
        <button class="btn-small" data-focus="rear">SHOCK SHOWA &amp; KNALPOT MATIC</button>
      `;
      tabBody.querySelectorAll('[data-focus]').forEach((b) =>
        b.addEventListener('click', () => {
          this.actions.onPlayClick();
          this.actions.onGarageFocus((b as HTMLElement).dataset.focus as 'full');
        })
      );
    }

    wrap.querySelector('#btn-garage-back')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onNavigate('title');
    });
    wrap.querySelector('#btn-garage-race')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.openSetup('quick_race');
    });
    wrap.querySelectorAll('[data-cls]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        this.garageClassFilter = (b as HTMLElement).dataset.cls as 'ALL' | BikeClass;
        this.render();
      })
    );
    wrap.querySelectorAll('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        this.garageTab = (b as HTMLElement).dataset.tab as 'livery' | 'upgrades' | 'inspect';
        this.render();
      })
    );
    wrap.querySelectorAll('[data-bike-id]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        const id = (b as HTMLElement).dataset.bikeId!;
        const target = BIKES.find((x) => x.id === id)!;
        if (this.save.buyOrSelectBike(target)) {
          this.actions.onBikeChanged();
          this.render();
        }
      })
    );
  }

  private renderRiderScreen(): void {
    const r = this.save.data.rider;
    const wrap = document.createElement('div');
    wrap.className = 'modal-shell transparent-center';
    wrap.innerHTML = `
      <div class="modal-header">
        <div>
          <h2 class="modal-title">${this.L('riderGear')}</h2>
          <div style="font-size:12px;color:#94a3b8;">Helmet, reflective visor, racing suit, gloves, boots &amp; nationality.</div>
        </div>
        <button class="btn-small" id="btn-rider-back" style="pointer-events:auto;">${this.L('saveBack')}</button>
      </div>

      <div class="garage-layout">
        <div class="panel-box garage-sidebar interactive-panel">
          <div style="font-size:12px;color:#94a3b8;">RIDER IDENTITY</div>
          <label style="font-size:12px;">NAME
            <input id="inp-rider-name" type="text" maxlength="16" value="${escapeHtml(r.name)}" style="width:100%;margin-top:4px;padding:8px;background:#090b10;border:1px solid rgba(255,255,255,0.2);color:#fff;font-family:var(--font-ui);" />
          </label>
          <label style="font-size:12px;">RACING NUMBER (#1 - #99)
            <input id="inp-rider-num" type="number" min="1" max="99" value="${r.number}" style="width:100%;margin-top:4px;padding:8px;background:#090b10;border:1px solid rgba(255,255,255,0.2);color:#fff;font-family:var(--font-ui);" />
          </label>
          <div style="font-size:12px;color:#94a3b8;">NATIONALITY</div>
          <div class="chip-group">
            ${NATIONALITIES.map((nat) => `<button class="btn-small ${r.nationality === nat ? 'active' : ''}" data-nat="${nat}">${nat}</button>`).join('')}
          </div>
          <div style="font-size:12px;color:#94a3b8;">HELMET SHELL</div>
          <div class="swatch-row">${LIVERY_SWATCHES.map((c) => `<button class="swatch-btn ${r.helmetColor === c ? 'active' : ''}" data-hcol="${c}" style="background:${c}"></button>`).join('')}</div>
          <div style="font-size:12px;color:#94a3b8;">VISOR TINT</div>
          <div class="swatch-row">${['#0ea5e9', '#facc15', '#ef1a2d', '#111827', '#a855f7'].map((c) => `<button class="swatch-btn ${r.visorColor === c ? 'active' : ''}" data-vcol="${c}" style="background:${c}"></button>`).join('')}</div>
        </div>

        <div class="panel-box garage-sidebar interactive-panel">
          <div style="font-size:12px;color:#94a3b8;">LEATHER SUIT PRIMARY</div>
          <div class="swatch-row">${LIVERY_SWATCHES.map((c) => `<button class="swatch-btn ${r.suitPrimary === c ? 'active' : ''}" data-spcol="${c}" style="background:${c}"></button>`).join('')}</div>
          <div style="font-size:12px;color:#94a3b8;">SUIT SECONDARY</div>
          <div class="swatch-row">${LIVERY_SWATCHES.map((c) => `<button class="swatch-btn ${r.suitSecondary === c ? 'active' : ''}" data-sscol="${c}" style="background:${c}"></button>`).join('')}</div>
          <div style="font-size:12px;color:#94a3b8;">GLOVES &amp; BOOTS</div>
          <div class="swatch-row">${LIVERY_SWATCHES.map((c) => `<button class="swatch-btn ${r.glovesBootsColor === c ? 'active' : ''}" data-gbcol="${c}" style="background:${c}"></button>`).join('')}</div>
        </div>
      </div>

      <div class="garage-bottom-dock">
        <span style="font-size:12px;">RIDER: <strong>#${r.number} ${escapeHtml(r.name)} (${escapeHtml(r.nationality)})</strong></span>
        <span style="font-size:12px;color:#94a3b8;">Drag viewport to inspect protective gear from 360°</span>
      </div>
    `;
    this.root.appendChild(wrap);

    wrap.querySelector('#btn-rider-back')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onNavigate('title');
    });
    wrap.querySelector('#inp-rider-name')?.addEventListener('input', (e) => {
      this.save.data.rider.name = ((e.target as HTMLInputElement).value || 'APEX RIDER').toUpperCase();
      this.save.save();
    });
    wrap.querySelector('#inp-rider-num')?.addEventListener('input', (e) => {
      const n = Math.max(1, Math.min(99, parseInt((e.target as HTMLInputElement).value || '1', 10)));
      this.save.data.rider.number = n;
      this.save.save();
    });
    wrap.querySelectorAll('[data-nat]').forEach((b) =>
      b.addEventListener('click', () => {
        r.nationality = (b as HTMLElement).dataset.nat!;
        this.save.save();
        this.render();
      })
    );

    const bindSwatch = (attr: string, apply: (c: string) => void) => {
      wrap.querySelectorAll(`[${attr}]`).forEach((b) =>
        b.addEventListener('click', () => {
          apply((b as HTMLElement).getAttribute(attr)!);
          this.save.save();
          this.actions.onRiderChanged();
          this.render();
        })
      );
    };
    bindSwatch('data-hcol', (c) => (r.helmetColor = c));
    bindSwatch('data-vcol', (c) => (r.visorColor = c));
    bindSwatch('data-spcol', (c) => (r.suitPrimary = c));
    bindSwatch('data-sscol', (c) => (r.suitSecondary = c));
    bindSwatch('data-gbcol', (c) => (r.glovesBootsColor = c));
  }

  private renderSetupScreen(): void {
    const modeLabels: Record<GameMode, string> = {
      quick_race: this.L('play'),
      career: this.L('career'),
      championship: this.L('championship'),
      time_trial: this.L('timeTrial'),
      practice: this.L('practice'),
      sprint: this.L('sprint'),
      endurance: this.L('endurance'),
      training: this.L('training'),
      custom_gp: this.L('customGp'),
      multiplayer: this.L('multiplayer'),
    };

    const careerStage = CAREER_STAGES[Math.min(this.save.data.career.stageIndex, CAREER_STAGES.length - 1)];
    const champ = this.save.data.championship;

    const wrap = document.createElement('div');
    wrap.className = 'modal-shell';
    wrap.innerHTML = `
      <div class="modal-header">
        <div>
          <h2 class="modal-title">${modeLabels[this.setupMode]} <span>SETUP</span></h2>
          <div style="font-size:12px;color:#94a3b8;">Credits: <strong style="color:#facc15">$${this.save.data.credits.toLocaleString()}</strong> &middot; Bike: <strong>${this.save.getSelectedBike().name}</strong></div>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn-small" id="btn-setup-garage">${this.L('garage')}</button>
          <button class="btn-small" id="btn-setup-back">${this.L('backMenu')}</button>
        </div>
      </div>

      <div class="setup-grid">
        <div class="panel-box scroll-area">
          <div style="font-size:13px;font-weight:700;color:#facc15;">${this.L('selectCircuit')} (${CIRCUITS.length})</div>
          <div class="circuit-grid">
            ${CIRCUITS.map((c) => {
              const unlocked = this.save.data.unlockedCircuitIds.includes(c.id);
              const selected = this.raceConfig.circuitId === c.id;
              const best = this.save.data.bestLapByCircuit[c.id];
              return `
                <button class="circuit-card ${selected ? 'selected' : ''}" data-circuit-id="${c.id}">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <strong style="font-size:13px;">${c.name}</strong>
                    <span style="font-size:11px;color:${unlocked ? '#4ade80' : '#facc15'};">${unlocked ? c.country : `$${c.unlockCost.toLocaleString()}`}</span>
                  </div>
                  <div style="font-size:11px;color:#94a3b8;">${c.lengthKm} km &middot; ${c.description}</div>
                  ${best ? `<div style="font-size:11px;color:#00b4ff;">BEST LAP: ${formatLapTime(best)}</div>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="panel-box scroll-area">
          ${
            this.setupMode === 'career'
              ? `<div style="padding:10px;background:rgba(239,26,45,0.14);border-left:3px solid #ef1a2d;">
                  <div style="font-size:12px;color:#facc15;font-weight:700;">STAGE ${this.save.data.career.stageIndex + 1}: ${careerStage.title.toUpperCase()}</div>
                  <div style="font-size:12px;">Team: ${careerStage.team} &middot; Sponsor: ${careerStage.sponsor}</div>
                  <div style="font-size:12px;">Objective: Finish P${careerStage.targetPos} or better &middot; Bonus: $${careerStage.reward.toLocaleString()}</div>
                 </div>`
              : this.setupMode === 'championship'
                ? `<div style="padding:10px;background:rgba(0,180,255,0.14);border-left:3px solid #00b4ff;">
                    <div style="font-size:12px;color:#00b4ff;font-weight:700;">ROUND ${champ.roundIndex + 1} / ${champ.totalRounds}</div>
                    <div style="font-size:12px;">Your Points: ${champ.standings['player'] ?? 0} pts</div>
                   </div>`
                : ''
          }

          <div style="font-size:12px;color:#94a3b8;">${this.L('weatherLabel')}</div>
          <div class="chip-group">
            ${WEATHER_OPTIONS.map(
              (w) => `<button class="btn-small ${this.raceConfig.weather === w.id ? 'active' : ''}" data-weather="${w.id}">${w.label}</button>`
            ).join('')}
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" id="chk-dyn-weather" ${this.raceConfig.dynamicWeather ? 'checked' : ''} />
            Dynamic Progressive Weather Transitions
          </label>

          <div style="font-size:12px;color:#94a3b8;">${this.L('tireCompound')}</div>
          <div class="chip-group">
            ${TIRE_COMPOUNDS.map(
              (tc) => `<button class="btn-small ${this.raceConfig.tireCompound === tc.id ? 'active' : ''}" data-compound="${tc.id}">${tc.label}</button>`
            ).join('')}
          </div>

          <div style="font-size:12px;color:#94a3b8;">${this.L('difficultyLabel')}</div>
          <div class="chip-group">
            ${(['beginner', 'normal', 'pro', 'legend'] as DifficultyLevel[])
              .map((d) => `<button class="btn-small ${this.raceConfig.difficulty === d ? 'active' : ''}" data-diff="${d}">${d.toUpperCase()}</button>`)
              .join('')}
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div>
              <div style="font-size:12px;color:#94a3b8;">${this.L('opponents')}: <strong style="color:#fff;">${this.raceConfig.opponentsCount}</strong></div>
              <input id="rng-opponents" type="range" min="0" max="23" step="1" value="${this.raceConfig.opponentsCount}" style="width:100%;" />
            </div>
            <div>
              <div style="font-size:12px;color:#94a3b8;">${this.L('laps')}: <strong style="color:#fff;">${this.raceConfig.laps}</strong></div>
              <input id="rng-laps" type="range" min="1" max="12" step="1" value="${this.raceConfig.laps}" style="width:100%;" />
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div>
              <div style="font-size:12px;color:#94a3b8;margin-bottom:4px;">${this.L('handlingStyle')}</div>
              <div class="chip-group">
                ${(['arcade', 'sport', 'simulation'] as HandlingMode[])
                  .map((h) => `<button class="btn-small ${this.raceConfig.handling === h ? 'active' : ''}" data-handling="${h}">${h.toUpperCase()}</button>`)
                  .join('')}
              </div>
            </div>
            <div>
              <div style="font-size:12px;color:#94a3b8;margin-bottom:4px;">${this.L('transmission')}</div>
              <div class="chip-group">
                <button class="btn-small ${this.raceConfig.transmission === 'auto' ? 'active' : ''}" data-trans="auto">AUTO</button>
                <button class="btn-small ${this.raceConfig.transmission === 'manual' ? 'active' : ''}" data-trans="manual">MANUAL (Q/E)</button>
              </div>
            </div>
          </div>

          <button class="btn-primary-race" id="btn-launch-race" style="margin-top:auto;">
            <span>${this.L('startRace')}</span>
            <span style="font-size:18px;font-family:var(--font-ui);">${this.L('gridUp')}</span>
          </button>
        </div>
      </div>
    `;
    this.root.appendChild(wrap);

    wrap.querySelector('#btn-setup-back')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onNavigate('title');
    });
    wrap.querySelector('#btn-setup-garage')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onNavigate('garage');
    });
    wrap.querySelectorAll('[data-circuit-id]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        const cid = (b as HTMLElement).dataset.circuitId!;
        const c = CIRCUITS.find((x) => x.id === cid)!;
        if (this.save.unlockCircuit(cid, c.unlockCost)) {
          this.raceConfig.circuitId = cid;
          this.render();
        }
      })
    );
    wrap.querySelectorAll('[data-weather]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        this.raceConfig.weather = (b as HTMLElement).dataset.weather as WeatherType;
        this.render();
      })
    );
    wrap.querySelectorAll('[data-compound]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        const tc = (b as HTMLElement).dataset.compound as TireCompound;
        this.raceConfig.tireCompound = tc;
        this.save.data.tireCompound = tc;
        this.save.save();
        this.render();
      })
    );
    wrap.querySelector('#chk-dyn-weather')?.addEventListener('change', (e) => {
      this.raceConfig.dynamicWeather = (e.target as HTMLInputElement).checked;
    });
    wrap.querySelectorAll('[data-diff]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        this.raceConfig.difficulty = (b as HTMLElement).dataset.diff as DifficultyLevel;
        this.render();
      })
    );
    wrap.querySelector('#rng-opponents')?.addEventListener('input', (e) => {
      this.raceConfig.opponentsCount = parseInt((e.target as HTMLInputElement).value, 10);
      this.render();
    });
    wrap.querySelector('#rng-laps')?.addEventListener('input', (e) => {
      this.raceConfig.laps = parseInt((e.target as HTMLInputElement).value, 10);
      this.render();
    });
    wrap.querySelectorAll('[data-handling]').forEach((b) =>
      b.addEventListener('click', () => {
        this.raceConfig.handling = (b as HTMLElement).dataset.handling as HandlingMode;
        this.save.data.handling = this.raceConfig.handling;
        this.save.save();
        this.render();
      })
    );
    wrap.querySelectorAll('[data-trans]').forEach((b) =>
      b.addEventListener('click', () => {
        this.raceConfig.transmission = (b as HTMLElement).dataset.trans as 'auto' | 'manual';
        this.save.data.transmission = this.raceConfig.transmission;
        this.save.save();
        this.render();
      })
    );
    wrap.querySelector('#btn-launch-race')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onStartRace({ ...this.raceConfig });
    });
  }

  private renderLeaderboardScreen(): void {
    const wrap = document.createElement('div');
    wrap.className = 'modal-shell';
    wrap.innerHTML = `
      <div class="modal-header">
        <h2 class="modal-title">${this.L('leaderboard')}</h2>
        <button class="btn-small" id="btn-lb-back">${this.L('backMenu')}</button>
      </div>
      <div class="setup-grid">
        <div class="panel-box scroll-area">
          <div style="font-size:13px;font-weight:700;color:#facc15;">CIRCUIT LAP RECORDS (${CIRCUITS.length} TRACKS)</div>
          <table class="results-table tabular-nums">
            <thead><tr><th>CIRCUIT</th><th>COUNTRY</th><th>BEST LAP</th></tr></thead>
            <tbody>
              ${CIRCUITS.map((c) => `
                <tr>
                  <td>${c.name}</td>
                  <td>${c.country}</td>
                  <td style="color:#00b4ff;">${formatLapTime(this.save.data.bestLapByCircuit[c.id] ?? 0)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div class="panel-box scroll-area">
          <div style="font-size:13px;font-weight:700;color:#facc15;">CAREER &amp; ACHIEVEMENTS</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:13px;">
            <div>Races Completed: <strong>${this.save.data.career.totalRaces}</strong></div>
            <div>Wins: <strong style="color:#4ade80;">${this.save.data.career.racesWon}</strong></div>
            <div>Podiums: <strong style="color:#facc15;">${this.save.data.career.podiums}</strong></div>
            <div>Career Stage: <strong>${this.save.data.career.stageIndex + 1}/${CAREER_STAGES.length}</strong></div>
          </div>
          <div style="font-size:12px;color:#94a3b8;margin-top:8px;">UNLOCKED ACHIEVEMENTS (${this.save.data.achievements.length})</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${
              this.save.data.achievements.length === 0
                ? '<span style="font-size:12px;color:#64748b;">Complete races and upgrades to earn trophies.</span>'
                : this.save.data.achievements
                    .map((a) => `<span class="btn-small active">${a.replace(/_/g, ' ')}</span>`)
                    .join('')
            }
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(wrap);
    wrap.querySelector('#btn-lb-back')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onNavigate('title');
    });
  }

  private renderSettingsScreen(): void {
    const g = this.save.data.graphics;
    const a = this.save.data.audio;
    const c = this.save.data.controls;

    const wrap = document.createElement('div');
    wrap.className = 'modal-shell';
    wrap.innerHTML = `
      <div class="modal-header">
        <h2 class="modal-title">${this.L('settings')}</h2>
        <button class="btn-small" id="btn-set-back">${this.L('saveBack')}</button>
      </div>
      <div class="setup-grid">
        <div class="panel-box scroll-area">
          <div style="font-size:13px;font-weight:700;color:#facc15;">${this.L('language')}</div>
          <div class="chip-group">
            <button class="btn-small ${this.save.data.language === 'id' ? 'active' : ''}" data-setlang="id">INDONESIA</button>
            <button class="btn-small ${this.save.data.language === 'en' ? 'active' : ''}" data-setlang="en">ENGLISH</button>
          </div>
          <div style="font-size:13px;font-weight:700;color:#facc15;margin-top:6px;">GRAPHICS PRESETS (4K SCALABLE)</div>
          <div class="chip-group">
            ${(['LOW', 'MEDIUM', 'HIGH', 'ULTRA', '4K_EXTREME'] as GraphicsPreset[])
              .map((p) => `<button class="btn-small ${g.preset === p ? 'active' : ''}" data-preset="${p}">${p.replace('_', ' ')}</button>`)
              .join('')}
          </div>
          <label style="font-size:12px;">Render Scale (${Math.round(g.renderScale * 100)}%)
            <input id="set-rscale" type="range" min="0.5" max="1.5" step="0.05" value="${g.renderScale}" style="width:100%;" />
          </label>
          <label style="display:flex;gap:8px;font-size:12px;"><input id="set-shadows" type="checkbox" ${g.shadows ? 'checked' : ''} /> Dynamic Shadows</label>
          <label style="display:flex;gap:8px;font-size:12px;"><input id="set-weatherfx" type="checkbox" ${g.weatherEffects ? 'checked' : ''} /> Rain &amp; Tire Particles</label>
          <label style="display:flex;gap:8px;font-size:12px;"><input id="set-speedlines" type="checkbox" ${g.motionBlurLines ? 'checked' : ''} /> High-Speed Wind / FOV Blur</label>
        </div>

        <div class="panel-box scroll-area">
          <div style="font-size:13px;font-weight:700;color:#facc15;">AUDIO &amp; CONTROLS</div>
          <label style="font-size:12px;">Master Volume (${Math.round(a.masterVolume * 100)}%)
            <input id="set-mvol" type="range" min="0" max="1" step="0.05" value="${a.masterVolume}" style="width:100%;" />
          </label>
          <label style="font-size:12px;">Engine Exhaust Volume (${Math.round(a.engineVolume * 100)}%)
            <input id="set-evol" type="range" min="0" max="1" step="0.05" value="${a.engineVolume}" style="width:100%;" />
          </label>
          <label style="font-size:12px;">SFX &amp; Ambience Volume (${Math.round(a.sfxVolume * 100)}%)
            <input id="set-svol" type="range" min="0" max="1" step="0.05" value="${a.sfxVolume}" style="width:100%;" />
          </label>
          <div style="font-size:12px;color:#94a3b8;">TOMBOL LAYAR (MAJU / MUNDUR / GAS / REM)</div>
          <div class="chip-group">
            ${(['auto', 'on', 'off'] as const)
              .map((tc) => `<button class="btn-small ${c.touchControls === tc ? 'active' : ''}" data-touch="${tc}">${tc === 'auto' ? 'DEFAULT ON' : tc.toUpperCase()}</button>`)
              .join('')}
          </div>
          <label style="display:flex;gap:8px;font-size:12px;"><input id="set-gyro" type="checkbox" ${c.gyroSteer ? 'checked' : ''} /> Mobile Gyroscope Steering</label>
          <label style="display:flex;gap:8px;font-size:12px;"><input id="set-haptics" type="checkbox" ${c.haptics ? 'checked' : ''} /> Gamepad Haptic Vibration</label>
          <label style="display:flex;gap:8px;font-size:12px;"><input id="set-minimal-hud" type="checkbox" ${c.hudMinimal ? 'checked' : ''} /> Minimal Racing HUD</label>
          <label style="font-size:12px;">Camera Shake (${Math.round(c.cameraShake * 100)}%)
            <input id="set-shake" type="range" min="0" max="1" step="0.05" value="${c.cameraShake}" style="width:100%;" />
          </label>
        </div>
      </div>
    `;
    this.root.appendChild(wrap);

    wrap.querySelector('#btn-set-back')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onNavigate('title');
    });
    wrap.querySelectorAll('[data-setlang]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        this.save.data.language = (b as HTMLElement).dataset.setlang as 'id' | 'en';
        this.save.save();
        this.render();
      })
    );
    wrap.querySelectorAll('[data-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onPlayClick();
        const preset = (b as HTMLElement).dataset.preset as GraphicsPreset;
        this.save.data.graphics = { ...GRAPHICS_PRESETS[preset] };
        this.save.save();
        this.actions.onGraphicsChanged();
        this.render();
      })
    );
    wrap.querySelector('#set-rscale')?.addEventListener('input', (e) => {
      g.renderScale = parseFloat((e.target as HTMLInputElement).value);
      this.save.save();
      this.actions.onGraphicsChanged();
    });
    wrap.querySelector('#set-shadows')?.addEventListener('change', (e) => {
      g.shadows = (e.target as HTMLInputElement).checked;
      this.save.save();
      this.actions.onGraphicsChanged();
    });
    wrap.querySelector('#set-weatherfx')?.addEventListener('change', (e) => {
      g.weatherEffects = (e.target as HTMLInputElement).checked;
      this.save.save();
    });
    wrap.querySelector('#set-speedlines')?.addEventListener('change', (e) => {
      g.motionBlurLines = (e.target as HTMLInputElement).checked;
      this.save.save();
    });
    wrap.querySelector('#set-mvol')?.addEventListener('input', (e) => {
      a.masterVolume = parseFloat((e.target as HTMLInputElement).value);
      this.save.save();
      this.actions.onAudioChanged();
    });
    wrap.querySelector('#set-evol')?.addEventListener('input', (e) => {
      a.engineVolume = parseFloat((e.target as HTMLInputElement).value);
      this.save.save();
      this.actions.onAudioChanged();
    });
    wrap.querySelector('#set-svol')?.addEventListener('input', (e) => {
      a.sfxVolume = parseFloat((e.target as HTMLInputElement).value);
      this.save.save();
      this.actions.onAudioChanged();
    });
    wrap.querySelectorAll('[data-touch]').forEach((b) =>
      b.addEventListener('click', () => {
        c.touchControls = (b as HTMLElement).dataset.touch as 'auto' | 'on' | 'off';
        this.save.save();
        this.render();
      })
    );
    wrap.querySelector('#set-gyro')?.addEventListener('change', (e) => {
      c.gyroSteer = (e.target as HTMLInputElement).checked;
      this.input.setGyroEnabled(c.gyroSteer);
      this.save.save();
    });
    wrap.querySelector('#set-haptics')?.addEventListener('change', (e) => {
      c.haptics = (e.target as HTMLInputElement).checked;
      this.save.save();
      this.actions.onHapticsChanged();
    });
    wrap.querySelector('#set-minimal-hud')?.addEventListener('change', (e) => {
      c.hudMinimal = (e.target as HTMLInputElement).checked;
      this.save.save();
    });
    wrap.querySelector('#set-shake')?.addEventListener('input', (e) => {
      c.cameraShake = parseFloat((e.target as HTMLInputElement).value);
      this.save.save();
    });
  }

  private renderRacingHUD(): void {
    const bike = this.save.getSelectedBike();
    this.raceHud = new RaceHUD(
      this.root,
      this.save,
      this.input,
      this.raceConfig.transmission,
      bike.name,
      {
        onCycleCamera: () => this.actions.onCycleCamera(),
        onEnterPhotoMode: () => this.actions.onEnterPhotoMode(),
        onToggleMute: () => this.actions.onToggleMute(),
        onPlayClick: () => this.actions.onPlayClick(),
      }
    );
  }

  public updateHUD(params: RaceHUDUpdateParams): void {
    if (this.currentScreen !== 'racing' || !this.raceHud) return;
    this.raceHud.update(params);
  }

  private renderPauseModal(): void {
    const modal = document.createElement('div');
    modal.className = 'center-modal-backdrop';
    modal.innerHTML = `
      <div class="center-modal-card" style="max-width:420px;text-align:center;">
        <h2 class="modal-title">${this.L('racePaused')}</h2>
        <button class="btn-primary-race" id="p-resume"><span>${this.L('resume')}</span><span>&rarr;</span></button>
        <button class="btn-menu" id="p-restart"><span>${this.L('restart')}</span><span>&rsaquo;</span></button>
        <button class="btn-menu" id="p-cam"><span>${this.L('switchCam')}</span><span>&rsaquo;</span></button>
        <button class="btn-menu" id="p-photo"><span>${this.L('photoMode')}</span><span>&rsaquo;</span></button>
        <button class="btn-menu" id="p-quit"><span>${this.L('exitMenu')}</span><span>&rsaquo;</span></button>
      </div>
    `;
    this.root.appendChild(modal);

    modal.querySelector('#p-resume')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onResumeRace();
    });
    modal.querySelector('#p-restart')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onRestartRace();
    });
    modal.querySelector('#p-cam')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onCycleCamera();
      this.actions.onResumeRace();
    });
    modal.querySelector('#p-photo')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onEnterPhotoMode();
    });
    modal.querySelector('#p-quit')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onQuitToMenu();
    });
  }

  private renderPhotoModeOverlay(): void {
    const wrap = document.createElement('div');
    wrap.className = `photo-hud${this.photoHideUi ? ' ui-hidden' : ''}`;
    wrap.innerHTML = `
      <div class="photo-panel photo-panel-collapsible">
        <span style="font-size:12px;color:#cbd5e1;font-weight:700;">${this.L('photoControls')}</span>
        <div style="display:flex;gap:8px;">
          <button class="btn-small" id="ph-hide">HIDE UI</button>
          <button class="btn-small active" id="ph-cap">${this.L('capturePng')}</button>
          <button class="btn-small" id="ph-exit">${this.L('exitPhoto')}</button>
        </div>
      </div>

      ${
        this.photoHideUi
          ? `<div style="display:flex;justify-content:flex-end;pointer-events:auto;"><button class="btn-small" id="ph-show">SHOW UI</button></div>`
          : `<div class="photo-panel photo-panel-collapsible">
              <label style="font-size:12px;">FOV <strong id="ph-fov-val">${this.photoFov}°</strong>
                <input id="ph-fov" type="range" min="28" max="95" step="1" value="${this.photoFov}" />
              </label>
              <label style="font-size:12px;">EXPOSURE <strong id="ph-exp-val">${this.photoExposure.toFixed(2)}</strong>
                <input id="ph-exp" type="range" min="0.5" max="1.9" step="0.05" value="${this.photoExposure}" />
              </label>
              <div class="chip-group">
                ${[
                  { id: 'none', label: 'RAW' },
                  { id: 'contrast(1.25) saturate(1.3)', label: 'VIVID' },
                  { id: 'grayscale(1) contrast(1.25)', label: 'NOIR' },
                  { id: 'sepia(0.45) contrast(1.1)', label: 'RETRO' },
                ]
                  .map((f) => `<button class="btn-small ${this.photoFilter === f.id ? 'active' : ''}" data-pfilter="${f.id}">${f.label}</button>`)
                  .join('')}
              </div>
            </div>`
      }
    `;
    this.root.appendChild(wrap);

    wrap.querySelector('#ph-hide')?.addEventListener('click', () => {
      this.photoHideUi = true;
      this.render();
    });
    wrap.querySelector('#ph-show')?.addEventListener('click', () => {
      this.photoHideUi = false;
      this.render();
    });
    wrap.querySelector('#ph-cap')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onCapturePhoto(this.photoFilter);
    });
    wrap.querySelector('#ph-exit')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.photoHideUi = false;
      this.actions.onExitPhotoMode();
    });
    wrap.querySelector('#ph-fov')?.addEventListener('input', (e) => {
      this.photoFov = parseInt((e.target as HTMLInputElement).value, 10);
      const valEl = wrap.querySelector('#ph-fov-val');
      if (valEl) valEl.textContent = `${this.photoFov}°`;
      this.actions.onPhotoParamsChanged({ fov: this.photoFov, exposure: this.photoExposure, filter: this.photoFilter });
    });
    wrap.querySelector('#ph-exp')?.addEventListener('input', (e) => {
      this.photoExposure = parseFloat((e.target as HTMLInputElement).value);
      const valEl = wrap.querySelector('#ph-exp-val');
      if (valEl) valEl.textContent = this.photoExposure.toFixed(2);
      this.actions.onPhotoParamsChanged({ fov: this.photoFov, exposure: this.photoExposure, filter: this.photoFilter });
    });
    wrap.querySelectorAll('[data-pfilter]').forEach((b) =>
      b.addEventListener('click', () => {
        this.photoFilter = (b as HTMLElement).dataset.pfilter!;
        this.actions.onPhotoParamsChanged({ fov: this.photoFov, exposure: this.photoExposure, filter: this.photoFilter });
        this.render();
      })
    );
  }

  private renderReplayBar(): void {
    const bar = document.createElement('div');
    bar.className = 'replay-bar tabular-nums';
    bar.innerHTML = `
      <div class="replay-row">
        <strong style="font-family:var(--font-display);font-size:20px;color:#facc15;">${this.L('replayControls')}</strong>
        <span id="rp-time" style="font-size:13px;color:#cbd5e1;">00:00.00 / 00:00.00</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn-small active" id="rp-play">${this.replayPlaying ? 'PAUSE' : 'PLAY'}</button>
          <button class="btn-small ${this.replaySpeed === 0.5 ? 'active' : ''}" data-rpspd="0.5">0.5X</button>
          <button class="btn-small ${this.replaySpeed === 1 ? 'active' : ''}" data-rpspd="1">1X</button>
          <button class="btn-small ${this.replaySpeed === 2 ? 'active' : ''}" data-rpspd="2">2X</button>
          <button class="btn-small" id="rp-cam">CAM</button>
          <button class="btn-small" id="rp-exit">${this.L('closeReplay')}</button>
        </div>
      </div>
      <input id="rp-scrub" type="range" min="0" max="100" step="0.1" value="0" style="width:100%;" />
    `;
    this.root.appendChild(bar);

    this.replayTimeEl = bar.querySelector('#rp-time');
    this.replayScrubEl = bar.querySelector('#rp-scrub');
    this.replayPlayBtn = bar.querySelector('#rp-play');
    this.replayCamBtn = bar.querySelector('#rp-cam');

    this.replayPlayBtn?.addEventListener('click', () => {
      this.replayPlaying = !this.replayPlaying;
      if (this.replayPlayBtn) this.replayPlayBtn.textContent = this.replayPlaying ? 'PAUSE' : 'PLAY';
      this.actions.onReplayCommand({ playing: this.replayPlaying });
    });
    bar.querySelectorAll('[data-rpspd]').forEach((b) =>
      b.addEventListener('click', () => {
        this.replaySpeed = parseFloat((b as HTMLElement).dataset.rpspd!);
        this.actions.onReplayCommand({ speed: this.replaySpeed });
        this.render();
      })
    );
    this.replayScrubEl?.addEventListener('input', (e) => {
      const val = parseFloat((e.target as HTMLInputElement).value);
      this.actions.onReplayCommand({ time: val });
    });
    this.replayCamBtn?.addEventListener('click', () => this.actions.onCycleCamera());
    bar.querySelector('#rp-exit')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onExitReplay();
    });
  }

  public updateReplayUI(timeSec: number, durationSec: number, playing: boolean, cameraLabel: string): void {
    if (this.currentScreen !== 'replay') return;
    this.replayPlaying = playing;
    if (this.replayTimeEl) {
      this.replayTimeEl.textContent = `${formatLapTime(timeSec * 1000)} / ${formatLapTime(durationSec * 1000)}`;
    }
    if (this.replayScrubEl) {
      this.replayScrubEl.max = String(Math.max(0.1, durationSec));
      this.replayScrubEl.value = String(timeSec);
    }
    if (this.replayPlayBtn) {
      this.replayPlayBtn.textContent = playing ? 'PAUSE' : 'PLAY';
    }
    if (this.replayCamBtn) {
      this.replayCamBtn.textContent = cameraLabel.toUpperCase();
    }
  }

  public showResults(params: {
    results: RacerResult[];
    playerPos: number;
    xpEarned: number;
    creditsEarned: number;
    newRecord: boolean;
    careerSummary?: string;
    coachTips?: string[];
    hasReplay?: boolean;
  }): void {
    this.currentScreen = 'results';
    this.root.innerHTML = '';

    const modal = document.createElement('div');
    modal.className = 'center-modal-backdrop';
    modal.innerHTML = `
      <div class="center-modal-card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h2 class="modal-title">${params.playerPos <= 3 ? this.L('podiumFinish') : this.L('raceComplete')}</h2>
          <span style="font-family:var(--font-display);font-size:40px;color:${params.playerPos === 1 ? '#facc15' : '#00b4ff'};">P${params.playerPos}</span>
        </div>
        <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:13px;background:rgba(255,255,255,0.04);padding:10px 14px;">
          <span>XP: <strong style="color:#00b4ff;">+${params.xpEarned}</strong></span>
          <span>CREDITS: <strong style="color:#facc15;">+$${params.creditsEarned.toLocaleString()}</strong></span>
          ${params.newRecord ? `<span style="color:#4ade80;font-weight:700;">NEW TRACK RECORD!</span>` : ''}
          ${params.careerSummary ? `<span style="color:#facc15;">${params.careerSummary}</span>` : ''}
        </div>
        ${
          params.coachTips && params.coachTips.length > 0
            ? `<div class="coach-box">
                <strong style="color:#00b7ff;">${this.L('coachTitle')}</strong>
                ${params.coachTips.map((tip) => `<div>&bull; ${escapeHtml(tip)}</div>`).join('')}
              </div>`
            : ''
        }
        <div style="max-height:220px;overflow-y:auto;">
          <table class="results-table tabular-nums">
            <thead><tr><th>POS</th><th>#</th><th>RIDER</th><th>TEAM</th><th>BEST LAP</th></tr></thead>
            <tbody>
              ${params.results
                .slice(0, 12)
                .map(
                  (r) => `
                  <tr class="${r.isPlayer ? 'player-row' : ''}">
                    <td>P${r.position}</td>
                    <td>#${r.number}</td>
                    <td>${escapeHtml(r.name)}</td>
                    <td>${escapeHtml(r.team)}</td>
                    <td>${formatLapTime(r.bestLapMs)}</td>
                  </tr>
                `
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
          ${params.hasReplay ? `<button class="btn-small" id="res-replay">${this.L('viewReplay')}</button>` : ''}
          <button class="btn-small" id="res-restart">${this.L('raceAgain')}</button>
          <button class="btn-small" id="res-garage">${this.L('upgradeGarage')}</button>
          <button class="btn-small active" id="res-menu">${this.L('backMenu')}</button>
        </div>
      </div>
    `;
    this.root.appendChild(modal);

    modal.querySelector('#res-replay')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onStartReplay();
    });
    modal.querySelector('#res-restart')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onRestartRace();
    });
    modal.querySelector('#res-garage')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onQuitToMenu();
      this.actions.onNavigate('garage');
    });
    modal.querySelector('#res-menu')?.addEventListener('click', () => {
      this.actions.onPlayClick();
      this.actions.onQuitToMenu();
    });
  }
}
