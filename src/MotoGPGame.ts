import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import { AIRacerManager } from './ai/AIRacerManager';
import { SoundEngine } from './audio/SoundEngine';
import { CAREER_STAGES, CIRCUITS, WEATHER_OPTIONS } from './constants';
import { SaveManager } from './managers/SaveManager';
import { buildMotorcycle, MotorcycleRig } from './models/MotorcycleBuilder';
import { buildRider, RiderRig } from './models/RiderBuilder';
import { CAMERA_MODES, CameraController } from './physics/CameraController';
import { HapticManager } from './physics/HapticManager';
import { InputManager } from './physics/InputManager';
import { MotorcyclePhysics } from './physics/MotorcyclePhysics';
import {
  buildPodiumStage,
  generateTelemetryCoaching,
  PodiumStage,
  ReplayManager,
} from './systems/ReplayAndCoach';
import { createProceduralTextures, ProceduralTextureSet } from './textures/ProceduralTextures';
import { GameMode, RaceConfig, RaceTelemetrySummary, RacerResult, WeatherType } from './types';
import { GameUI, ScreenId } from './ui/GameUI';
import { buildCircuit, BuiltCircuit } from './world/CircuitBuilder';
import { GarageShowcaseScene } from './world/GarageShowcaseScene';
import { WeatherSystem } from './world/WeatherSystem';

type AppState =
  | 'title'
  | 'garage'
  | 'rider'
  | 'countdown'
  | 'racing'
  | 'paused'
  | 'photo'
  | 'replay'
  | 'podium';

const _tempPos = new THREE.Vector3();
const _tempTan = new THREE.Vector3();
const _tempRight = new THREE.Vector3();
const _burstVel = new THREE.Vector3();
const _burstPos = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class MotoGPGame extends xb.Script {
  private isSoftwareGl = false;
  private textures!: ProceduralTextureSet;
  private save!: SaveManager;
  private sound!: SoundEngine;
  private input!: InputManager;
  private weather!: WeatherSystem;
  private garage!: GarageShowcaseScene;
  private aiManager!: AIRacerManager;
  private camCtrl!: CameraController;
  private haptics!: HapticManager;
  private ui!: GameUI;
  private replay = new ReplayManager();

  private appState: AppState = 'title';
  private activeCircuit: BuiltCircuit | null = null;
  private playerRig: MotorcycleRig | null = null;
  private playerRider: RiderRig | null = null;
  private playerPhysics: MotorcyclePhysics | null = null;
  private activeRaceConfig: RaceConfig | null = null;
  private podiumStage: PodiumStage | null = null;
  private podiumFocusPos = new THREE.Vector3();

  // Race timing & progression state
  private countdownTimer = 0;
  private lastCountdownStep = -1;
  private raceElapsedMs = 0;
  private currentLap = 1;
  private lapStartMs = 0;
  private bestLapMs = 0;
  private prevSplineU = 0;
  private passedMidpoint = false;
  private backfireTimer = 0;
  private podiumTimer = 0;
  private pitToastTimer = 0;
  private lastPitLap = -1;
  private prevBarrierCrash = false;
  private bikeContactCooldown = 0;
  private trainingLessonIdx = 0;
  private lastCameraName = CAMERA_MODES[0].label;

  // Telemetry Coach tracking
  private teleTopSpeedKmh = 0;
  private teleMaxLeanDeg = 0;
  private teleOffTrackCount = 0;
  private telePrevOffTrack = false;
  private teleHardBrakeEvents = 0;
  private telePrevHardBrake = false;
  private teleSectorBestsMs: [number, number, number] = [0, 0, 0];
  private teleCurrentSector = 0;
  private teleSectorStartMs = 0;
  private teleTempSum = 0;
  private teleTempSamples = 0;

  // Replay playback state
  private replayPlaying = true;
  private replaySpeed = 1;
  private replayTimeSec = 0;
  private lastResultsPayload: {
    results: RacerResult[];
    playerPos: number;
    xpEarned: number;
    creditsEarned: number;
    newRecord: boolean;
    careerSummary?: string;
    coachTips?: string[];
    hasReplay?: boolean;
  } | null = null;

  // Photo mode state
  private photoReturnState: 'racing' | 'countdown' | 'paused' = 'racing';
  private photoOrbitYaw = 0.65;
  private photoOrbitPitch = 0.24;
  private photoOrbitDist = 3.8;
  private photoDragging = false;
  private photoLastX = 0;
  private photoLastY = 0;
  private photoSavedFov = 66;
  private photoSavedExposure = 1.1;

  // Time Trial Ghost Marker
  private ghostMesh: THREE.Group | null = null;
  private ghostLapRecord: { u: number; t: number }[] = [];
  private currentLapRecord: { u: number; t: number }[] = [];
  private ghostSampleTimer = 0;

  // Spatial XR HUD Card (visible inside WebXR / Simulator sessions)
  private xrHudCard: xb.UICard | null = null;
  private xrHudText: xb.UIText | null = null;

  private onPointerDownBound = (e: PointerEvent) => {
    if (this.appState === 'garage' || this.appState === 'rider') {
      this.garage.onPointerDown(e.clientX, e.clientY);
    } else if (this.appState === 'photo') {
      this.photoDragging = true;
      this.photoLastX = e.clientX;
      this.photoLastY = e.clientY;
    }
  };
  private onPointerMoveBound = (e: PointerEvent) => {
    if (this.appState === 'garage' || this.appState === 'rider') {
      this.garage.onPointerMove(e.clientX, e.clientY);
    } else if (this.appState === 'photo' && this.photoDragging) {
      const dx = e.clientX - this.photoLastX;
      const dy = e.clientY - this.photoLastY;
      this.photoLastX = e.clientX;
      this.photoLastY = e.clientY;
      this.photoOrbitYaw -= dx * 0.008;
      this.photoOrbitPitch = THREE.MathUtils.clamp(this.photoOrbitPitch + dy * 0.006, 0.05, 1.15);
    }
  };
  private onPointerUpBound = () => {
    this.garage.onPointerUp();
    this.photoDragging = false;
  };
  private onWheelBound = (e: WheelEvent) => {
    if (this.appState === 'garage' || this.appState === 'rider') {
      this.garage.onWheel(e.deltaY);
    } else if (this.appState === 'photo') {
      this.photoOrbitDist = THREE.MathUtils.clamp(this.photoOrbitDist + e.deltaY * 0.004, 1.9, 10.5);
    }
  };

  init(): void {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.save = new SaveManager();
    this.sound = new SoundEngine(this.save.data.audio);
    this.input = new InputManager();
    this.input.setGyroEnabled(this.save.data.controls.gyroSteer);
    this.haptics = new HapticManager(this.save.data.controls.haptics);
    this.camCtrl = new CameraController();

    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyGraphicsSettings();

    const pmrem = new THREE.PMREMGenerator(renderer);
    xb.core.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    this.weather = new WeatherSystem(xb.core.scene, this.textures, this.isSoftwareGl);
    this.garage = new GarageShowcaseScene(this.textures, this.isSoftwareGl);
    this.add(this.garage.group);

    this.aiManager = new AIRacerManager(xb.core.scene, this.textures);

    this.ui = new GameUI(this.save, this.input, {
      onNavigate: (screen: ScreenId, mode?: GameMode) => this.handleNavigate(screen, mode),
      onStartRace: (cfg: RaceConfig) => this.startRace(cfg),
      onResumeRace: () => this.resumeRace(),
      onRestartRace: () => {
        if (this.activeRaceConfig) this.startRace(this.activeRaceConfig);
      },
      onQuitToMenu: () => this.returnToMenu('title'),
      onBikeChanged: () => this.refreshGarageSubject(),
      onRiderChanged: () => this.refreshGarageSubject(),
      onGarageFocus: (part) => this.garage.setFocusPart(part),
      onGraphicsChanged: () => this.applyGraphicsSettings(),
      onAudioChanged: () => this.sound.applySettings(this.save.data.audio),
      onHapticsChanged: () => this.haptics.setEnabled(this.save.data.controls.haptics),
      onCycleCamera: () => this.cycleCamera(),
      onToggleMute: () => {
        this.save.data.audio.muted = !this.save.data.audio.muted;
        this.save.save();
        this.sound.applySettings(this.save.data.audio);
      },
      onEnterXR: () => void xb.core.webXRSessionManager?.startSession(),
      onEnterSimulator: () => void xb.core.startSimulator(),
      onPlayClick: () => this.sound.playClick(),
      onEnterPhotoMode: () => this.enterPhotoMode(),
      onExitPhotoMode: () => this.exitPhotoMode(),
      onPhotoParamsChanged: ({ fov, exposure, filter }) => this.applyPhotoParams(fov, exposure, filter),
      onCapturePhoto: (filter) => this.capturePhoto(filter),
      onStartReplay: () => this.startReplay(),
      onExitReplay: () => this.exitReplay(),
      onReplayCommand: (cmd) => {
        if (cmd.playing !== undefined) this.replayPlaying = cmd.playing;
        if (cmd.speed !== undefined) this.replaySpeed = cmd.speed;
        if (cmd.time !== undefined) this.replayTimeSec = cmd.time;
      },
    });

    this.xrHudText = new xb.UIText({
      text: 'HONDA MATIC 4K READY',
      style: { fontSize: 22, fontWeight: 'bold', textAlign: 'center' },
    });
    this.xrHudCard = new xb.UICard({
      size: { width: 0.48, height: 'auto' },
      style: { padding: 14, borderRadius: 16, backgroundColor: 'rgba(10,14,22,0.85)' },
      children: [this.xrHudText],
    });
    this.xrHudCard.visible = false;
    this.xrHudCard.add(
      new xb.FollowHead({ offset: new THREE.Vector3(0, -0.24, -0.95), smoothing: 0.14 }),
      new xb.FaceCamera({ mode: 'spherical', smoothing: 0.2 })
    );
    this.add(this.xrHudCard);

    const canvas = renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    canvas.addEventListener('wheel', this.onWheelBound, { passive: true });

    this.enterGarageView('title');
  }

  onXRSessionStarted(): void {
    if (this.xrHudCard) this.xrHudCard.visible = true;
  }

  onSimulatorStarted(): void {
    if (this.xrHudCard) this.xrHudCard.visible = true;
  }

  private applyGraphicsSettings(): void {
    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    const g = this.save.data.graphics;
    if (this.isSoftwareGl) {
      renderer.setPixelRatio(1);
      renderer.shadowMap.enabled = false;
    } else {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio * g.renderScale, 2));
      renderer.shadowMap.enabled = g.shadows;
    }
  }

  private enterGarageView(target: 'title' | 'garage' | 'rider'): void {
    this.clearRaceWorld();
    this.appState = target;
    this.garage.group.visible = true;
    this.weather.applyGarageLighting();
    this.refreshGarageSubject();
    this.garage.setFocusPart(target === 'rider' ? 'rider' : 'full');
    this.haptics.resetState();
    this.sound.updateRaceAudio({
      active: false,
      rpmRatio: 0,
      throttle: 0,
      speedKmh: 0,
      tireSlip: 0,
      rainIntensity: 0,
      is1000cc: false,
    });
    this.ui.showScreen(target);
  }

  private refreshGarageSubject(): void {
    const bike = this.save.getSelectedBike();
    const custom = this.save.getBikeCustomization(bike.id);
    this.garage.setShowcaseSubject(
      bike,
      custom,
      this.save.data.rider,
      this.appState === 'rider'
    );
  }

  private handleNavigate(screen: ScreenId, mode?: GameMode): void {
    if (screen === 'title' || screen === 'garage' || screen === 'rider') {
      this.enterGarageView(screen);
    } else {
      this.ui.showScreen(screen, mode);
    }
  }

  private startRace(config: RaceConfig): void {
    this.sound.unlock();
    this.clearRaceWorld();
    this.garage.group.visible = false;
    this.activeRaceConfig = config;
    this.lastResultsPayload = null;
    this.replay.clear();

    const spec = CIRCUITS.find((c) => c.id === config.circuitId) ?? CIRCUITS[0];
    this.activeCircuit = buildCircuit(
      spec,
      this.textures,
      this.save.data.graphics.crowdDensity,
      this.isSoftwareGl
    );
    this.add(this.activeCircuit.group);

    this.weather.applyWeather(
      config.weather,
      config.dynamicWeather,
      this.activeCircuit,
      this.save.data.graphics.weatherEffects
    );

    const bikeSpec = this.save.getSelectedBike();
    const bikeCustom = this.save.getBikeCustomization(bikeSpec.id);

    this.playerRig = buildMotorcycle(bikeSpec, bikeCustom, this.textures, {
      detailedCockpit: true,
      withHeadlight: config.weather === 'night' || config.weather === 'heavy_rain' || config.weather === 'fog',
      isSoftwareGl: this.isSoftwareGl,
    });
    this.playerRider = buildRider(this.save.data.rider);
    this.playerRig.pitchGroup.add(this.playerRider.root);
    this.add(this.playerRig.root);

    const aiCount =
      config.mode === 'time_trial' || config.mode === 'practice' || config.mode === 'training'
        ? 0
        : config.opponentsCount;
    this.aiManager.spawnGrid({
      count: aiCount,
      bikeClass: bikeSpec.bikeClass,
      difficulty: config.difficulty,
      lut: this.activeCircuit.lut,
      trackWidth: spec.trackWidth,
      isSoftwareGl: this.isSoftwareGl,
    });

    const playerGridRow = Math.floor(aiCount / 3) + 1;
    const gridOffsetMeters = aiCount > 0 ? 6 + playerGridRow * 4.5 : 5;
    const startU = (1 - gridOffsetMeters / this.activeCircuit.lut.totalLength) % 1;
    this.activeCircuit.lut.sampleAt(startU, _tempPos, _tempTan, _tempRight);
    const startYaw = Math.atan2(_tempTan.x, _tempTan.z);

    this.playerPhysics = new MotorcyclePhysics(_tempPos, startYaw, startU);
    this.playerRig.root.position.copy(_tempPos);
    this.playerRig.root.rotation.y = startYaw;

    if (config.mode === 'time_trial') {
      this.setupTimeTrialGhost();
    }

    this.appState = 'countdown';
    this.countdownTimer = 3.4;
    this.lastCountdownStep = -1;
    this.raceElapsedMs = 0;
    this.currentLap = 1;
    this.lapStartMs = 0;
    this.bestLapMs = this.save.data.bestLapByCircuit[spec.id] ?? 0;
    this.prevSplineU = startU;
    this.passedMidpoint = false;
    this.pitToastTimer = 0;
    this.lastPitLap = -1;
    this.prevBarrierCrash = false;
    this.bikeContactCooldown = 0;
    this.haptics.resetState();
    this.trainingLessonIdx = 0;
    this.currentLapRecord = [];
    this.ghostSampleTimer = 0;

    // Reset Telemetry Summary
    this.teleTopSpeedKmh = 0;
    this.teleMaxLeanDeg = 0;
    this.teleOffTrackCount = 0;
    this.telePrevOffTrack = false;
    this.teleHardBrakeEvents = 0;
    this.telePrevHardBrake = false;
    this.teleSectorBestsMs = [0, 0, 0];
    this.teleCurrentSector = 0;
    this.teleSectorStartMs = 0;
    this.teleTempSum = 0;
    this.teleTempSamples = 0;

    this.camCtrl.reset();
    this.ui.showScreen('racing');
  }

  private setupTimeTrialGhost(): void {
    const geo = new THREE.CapsuleGeometry(0.28, 1.1, 4, 8);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x00b4ff,
      transparent: true,
      opacity: 0.42,
      wireframe: false,
    });
    this.ghostMesh = new THREE.Group();
    const m = new THREE.Mesh(geo, mat);
    m.position.y = 0.72;
    this.ghostMesh.add(m);
    this.ghostMesh.visible = this.ghostLapRecord.length > 2;
    this.add(this.ghostMesh);
  }

  private cycleCamera(): void {
    const mode = this.camCtrl.cycleMode();
    this.lastCameraName = CAMERA_MODES.find((m) => m.id === mode)?.label ?? 'Chase';
    if (this.playerRider) {
      this.playerRider.headGroup.visible = mode !== 'helmet';
    }
  }

  private enterPhotoMode(): void {
    if (!this.playerRig || !this.activeCircuit) return;
    if (this.appState === 'paused' || this.appState === 'racing' || this.appState === 'countdown') {
      this.photoReturnState = this.appState;
    } else {
      return;
    }
    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    const cam = xb.core.camera as THREE.PerspectiveCamera;
    this.photoSavedFov = cam.fov;
    this.photoSavedExposure = renderer.toneMappingExposure;
    this.photoOrbitYaw = (this.playerPhysics?.state.yaw ?? 0) + 0.65;
    this.photoOrbitPitch = 0.24;
    this.photoOrbitDist = 3.8;
    this.appState = 'photo';
    this.ui.showScreen('photo');
  }

  private exitPhotoMode(): void {
    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    const cam = xb.core.camera as THREE.PerspectiveCamera;
    renderer.domElement.style.filter = '';
    renderer.toneMappingExposure = this.photoSavedExposure;
    cam.fov = this.photoSavedFov;
    cam.updateProjectionMatrix();

    if (this.photoReturnState === 'paused') {
      this.appState = 'paused';
      this.ui.showScreen('pause');
    } else {
      this.appState = this.photoReturnState;
      this.ui.showScreen('racing');
    }
  }

  private applyPhotoParams(fov: number, exposure: number, filter: string): void {
    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    const cam = xb.core.camera as THREE.PerspectiveCamera;
    cam.fov = fov;
    cam.updateProjectionMatrix();
    renderer.toneMappingExposure = exposure;
    renderer.domElement.style.filter = filter === 'none' ? '' : filter;
  }

  private capturePhoto(filter: string): void {
    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    const cam = xb.core.camera;
    renderer.render(xb.core.scene, cam);

    let dataUrl: string;
    if (filter && filter !== 'none') {
      const off = document.createElement('canvas');
      off.width = renderer.domElement.width;
      off.height = renderer.domElement.height;
      const ctx = off.getContext('2d');
      if (ctx) {
        ctx.filter = filter;
        ctx.drawImage(renderer.domElement, 0, 0);
        dataUrl = off.toDataURL('image/png');
      } else {
        dataUrl = renderer.domElement.toDataURL('image/png');
      }
    } else {
      dataUrl = renderer.domElement.toDataURL('image/png');
    }

    const link = document.createElement('a');
    link.download = `apex-gp-4k-${Date.now()}.png`;
    link.href = dataUrl;
    link.click();
  }

  private startReplay(): void {
    if (this.replay.frames.length < 2 || !this.playerRig || !this.activeCircuit) return;
    if (this.podiumStage) {
      this.podiumStage.group.visible = false;
    }
    this.appState = 'replay';
    this.replayTimeSec = 0;
    this.replayPlaying = true;
    this.camCtrl.reset();
    if (this.playerRider) {
      this.playerRider.headGroup.visible = this.camCtrl.mode !== 'helmet';
    }
    this.ui.showScreen('replay');
  }

  private exitReplay(): void {
    if (this.podiumStage) {
      this.podiumStage.group.visible = true;
    }
    this.appState = 'paused';
    if (this.lastResultsPayload) {
      this.ui.showResults(this.lastResultsPayload);
    } else {
      this.returnToMenu('title');
    }
  }

  private resumeRace(): void {
    this.appState = this.countdownTimer > 0 ? 'countdown' : 'racing';
    this.ui.showScreen('racing');
  }

  private returnToMenu(screen: ScreenId): void {
    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    renderer.domElement.style.filter = '';
    this.enterGarageView(screen === 'garage' || screen === 'rider' ? screen : 'title');
  }

  private clearRaceWorld(): void {
    if (this.activeCircuit) {
      this.remove(this.activeCircuit.group);
      this.activeCircuit.dispose();
      this.activeCircuit = null;
    }
    if (this.playerRig) {
      this.remove(this.playerRig.root);
      this.playerRig.dispose();
      this.playerRig = null;
    }
    if (this.playerRider) {
      this.playerRider.dispose();
      this.playerRider = null;
    }
    if (this.podiumStage) {
      this.remove(this.podiumStage.group);
      this.podiumStage.dispose();
      this.podiumStage = null;
    }
    if (this.ghostMesh) {
      this.remove(this.ghostMesh);
      this.ghostMesh.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).geometry.dispose();
          ((o as THREE.Mesh).material as THREE.Material).dispose();
        }
      });
      this.ghostMesh = null;
    }
    this.aiManager.clear();
    this.playerPhysics = null;
  }

  update(): void {
    const rawDt = xb.getDeltaTime();
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    const cam = xb.core.camera;

    if (this.appState === 'title') {
      if (!xb.core.renderer.xr.isPresenting) {
        this.garage.update(dt, cam, 'title');
      }
      return;
    }
    if (this.appState === 'garage' || this.appState === 'rider') {
      if (!xb.core.renderer.xr.isPresenting) {
        this.garage.update(dt, cam, 'garage');
      }
      return;
    }
    if (this.appState === 'paused') {
      this.haptics.stop();
      this.sound.updateRaceAudio({
        active: false,
        rpmRatio: 0,
        throttle: 0,
        speedKmh: 0,
        tireSlip: 0,
        rainIntensity: 0,
        is1000cc: false,
      });
      return;
    }

    if (!this.activeCircuit || !this.playerRig || !this.playerRider || !this.playerPhysics || !this.activeRaceConfig) {
      return;
    }

    if (this.appState === 'photo') {
      this.haptics.stop();
      const target = this.playerRig.root.position;
      const horiz = Math.cos(this.photoOrbitPitch) * this.photoOrbitDist;
      cam.position.set(
        target.x + Math.sin(this.photoOrbitYaw) * horiz,
        target.y + 0.8 + Math.sin(this.photoOrbitPitch) * this.photoOrbitDist,
        target.z + Math.cos(this.photoOrbitYaw) * horiz
      );
      cam.lookAt(target.x, target.y + 0.72, target.z);
      this.sound.updateRaceAudio({
        active: false,
        rpmRatio: 0,
        throttle: 0,
        speedKmh: 0,
        tireSlip: 0,
        rainIntensity: 0,
        is1000cc: false,
      });
      return;
    }

    if (this.appState === 'replay') {
      const duration = Math.max(0.1, this.replay.getDuration());
      if (this.replayPlaying) {
        this.replayTimeSec += dt * this.replaySpeed;
        if (this.replayTimeSec > duration) this.replayTimeSec = 0;
      }
      const frame = this.replay.sampleAt(this.replayTimeSec);
      if (frame) {
        this.playerRig.root.position.set(frame.pPos[0], frame.pPos[1], frame.pPos[2]);
        this.playerRig.root.rotation.y = frame.pYaw;
        this.playerRig.leanGroup.rotation.z = frame.pLean;
        this.playerRig.pitchGroup.rotation.x = frame.pPitch;
        this.playerRig.frontWheel.rotation.x = -frame.pWheel;
        this.playerRig.rearWheel.rotation.x = -frame.pWheel;
        this.playerRider.updatePose({
          leanRad: frame.pLean,
          speedRatio: THREE.MathUtils.clamp(frame.pSpeed / 330, 0, 1),
          braking: false,
          celebrating: false,
          time: this.replayTimeSec,
        });
        frame.ais.forEach((aiF, idx) => {
          const r = this.aiManager.racers[idx];
          if (!r) return;
          r.rig.root.position.set(aiF.x, aiF.y, aiF.z);
          r.rig.root.rotation.y = aiF.yaw;
          r.rig.leanGroup.rotation.z = aiF.lean;
          r.rig.frontWheel.rotation.x = -aiF.wheel;
          r.rig.rearWheel.rotation.x = -aiF.wheel;
          r.rider.updatePose({
            leanRad: aiF.lean,
            speedRatio: 0.7,
            braking: false,
            celebrating: false,
            time: this.replayTimeSec,
          });
        });

        if (!xb.core.renderer.xr.isPresenting) {
          this.camCtrl.update(dt, cam, this.playerRig, {
            yaw: frame.pYaw,
            leanRad: frame.pLean,
            speedKmh: frame.pSpeed,
            splineU: frame.pU,
            lut: this.activeCircuit.lut,
            shakeScale: 0,
            isPodium: false,
          });
        }
        this.ui.updateReplayUI(this.replayTimeSec, duration, this.replayPlaying, this.lastCameraName);
      }
      this.haptics.stop();
      this.sound.updateRaceAudio({
        active: false,
        rpmRatio: 0,
        throttle: 0,
        speedKmh: 0,
        tireSlip: 0,
        rainIntensity: 0,
        is1000cc: false,
      });
      return;
    }

    const input = this.input.sample();
    if (input.cameraPressed) this.cycleCamera();
    if (input.photoPressed && (this.appState === 'racing' || this.appState === 'countdown')) {
      this.enterPhotoMode();
      return;
    }
    if (input.pausePressed && (this.appState === 'racing' || this.appState === 'countdown')) {
      this.appState = 'paused';
      this.ui.showScreen('pause');
      return;
    }

    const bikeSpec = this.save.getSelectedBike();
    const bikeStats = this.save.getEffectiveStats(bikeSpec);
    const upgrades = this.save.data.bikeUpgrades[bikeSpec.id] ?? {
      engine: 0, braking: 0, suspension: 0, transmission: 0, aerodynamics: 0, exhaust: 0, tires: 0, tractionControl: 0,
    };

    let countdownState: 'hidden' | 'red_1' | 'red_2' | 'red_3' | 'green' = 'hidden';
    if (this.appState === 'countdown') {
      this.countdownTimer -= dt;
      const step = Math.ceil(this.countdownTimer);
      if (step !== this.lastCountdownStep && step >= 1 && step <= 3) {
        this.lastCountdownStep = step;
        this.sound.playBeep(false);
      }
      if (this.countdownTimer > 2.2) countdownState = 'red_1';
      else if (this.countdownTimer > 1.1) countdownState = 'red_2';
      else if (this.countdownTimer > 0) countdownState = 'red_3';
      else {
        countdownState = 'green';
        this.appState = 'racing';
        this.sound.playBeep(true);
        this.lapStartMs = 0;
        this.teleSectorStartMs = 0;
        this.updateGantryLights('green');
      }
      if (countdownState !== 'green') {
        this.updateGantryLights(countdownState);
      }
    } else if (this.appState === 'racing' && this.raceElapsedMs < 1100) {
      countdownState = 'green';
    } else if (this.appState === 'racing') {
      this.updateGantryLights('hidden');
    }

    const canMove = this.appState === 'racing' || this.appState === 'podium';
    if (this.appState === 'racing') {
      this.raceElapsedMs += dt * 1000;
    }
    if (this.pitToastTimer > 0) {
      this.pitToastTimer = Math.max(0, this.pitToastTimer - dt);
    }

    const weatherInfo = WEATHER_OPTIONS.find((w) => w.id === this.weather.currentWeather) ?? WEATHER_OPTIONS[0];
    const isWetTrack =
      this.weather.currentWeather === 'light_rain' || this.weather.currentWeather === 'heavy_rain';
    const rainIntensity =
      this.weather.currentWeather === 'heavy_rain'
        ? 1
        : this.weather.currentWeather === 'light_rain'
          ? 0.5
          : 0;

    const ps = this.playerPhysics.state;
    let hasSlipstream = false;
    for (const ai of this.aiManager.racers) {
      const du = ((ai.splineU - ps.splineU + 1) % 1) * this.activeCircuit.lut.totalLength;
      if (du > 2 && du < 24 && Math.abs(ai.lateral - ps.lateralOffset) < 1.8) {
        hasSlipstream = true;
        break;
      }
    }

    const effectiveInput =
      this.appState === 'podium'
        ? { ...input, throttle: 0.4, brake: 0, reverse: 0, steer: 0 }
        : input;

    this.playerPhysics.step(
      dt,
      effectiveInput,
      bikeSpec,
      bikeStats,
      upgrades,
      this.activeCircuit.lut,
      this.activeCircuit.spec.trackWidth,
      {
        weatherGrip: weatherInfo.gripFactor,
        isWetTrack,
        tireCompound: this.activeRaceConfig.tireCompound,
        handling: this.activeRaceConfig.handling,
        transmission: this.activeRaceConfig.transmission,
        canMove,
        hasSlipstream,
      }
    );

    const barrierCrash = ps.crashRecoveryTimer > 0.3;
    if (barrierCrash) {
      this.camCtrl.addShake(0.65);
      if (!this.prevBarrierCrash && this.appState === 'racing') {
        this.haptics.triggerCollision(THREE.MathUtils.clamp(0.45 + ps.speedKmh / 200, 0.45, 1.0));
      }
    }
    this.prevBarrierCrash = barrierCrash;

    const classMaxMs = (bikeStats.maxSpeed / 3.6) * 0.98;
    this.aiManager.update(
      dt,
      this.activeCircuit.lut,
      this.activeCircuit.spec.trackWidth,
      weatherInfo.gripFactor,
      this.raceElapsedMs,
      this.activeRaceConfig.laps,
      canMove,
      ps.position,
      ps.splineU,
      classMaxMs
    );

    if (this.bikeContactCooldown > 0) {
      this.bikeContactCooldown = Math.max(0, this.bikeContactCooldown - dt);
    } else if (this.appState === 'racing' && ps.speedKmh > 25) {
      for (const ai of this.aiManager.racers) {
        if (ps.position.distanceToSquared(ai.position) < 1.95) {
          this.bikeContactCooldown = 0.45;
          ps.speedMs *= 0.94;
          this.camCtrl.addShake(0.45);
          const relSpeed = Math.abs(ps.speedMs - ai.speedMs);
          this.haptics.triggerCollision(THREE.MathUtils.clamp(0.42 + relSpeed / 35, 0.42, 0.92));
          break;
        }
      }
    }

    this.haptics.update(dt, {
      active: this.appState === 'racing',
      brake: effectiveInput.brake,
      speedKmh: ps.speedKmh,
      rpmRatio: ps.rpmRatio,
      tireSlip: ps.tireSlip,
      offTrack: ps.offTrack,
      gear: ps.gear,
    });

    this.playerRig.root.position.copy(ps.position);
    this.playerRig.root.rotation.y = ps.yaw;
    this.playerRig.leanGroup.rotation.z = ps.leanRad;
    this.playerRig.pitchGroup.rotation.x = ps.pitchRad;
    this.playerRig.frontAssembly.rotation.y = ps.steerVisualRad;
    this.playerRig.frontWheel.rotation.x = -ps.wheelAngle;
    this.playerRig.rearWheel.rotation.x = -ps.wheelAngle;
    this.playerRig.cockpitDash?.updateDash(
      ps.speedKmh,
      ps.gear,
      ps.rpmRatio,
      THREE.MathUtils.radToDeg(ps.leanRad)
    );

    if (ps.backfireTrigger) {
      this.backfireTimer = 0.14;
      this.sound.playBackfire();
    }
    this.backfireTimer = Math.max(0, this.backfireTimer - dt);
    this.playerRig.exhaustFlame.visible = this.backfireTimer > 0;

    this.playerRider.updatePose({
      leanRad: ps.leanRad,
      speedRatio: ps.speedMs / classMaxMs,
      braking: effectiveInput.brake > 0.2,
      celebrating: this.appState === 'podium',
      time: this.raceElapsedMs * 0.001,
    });

    if (this.save.data.graphics.weatherEffects && this.appState === 'racing') {
      if (Math.abs(ps.leanRad) > 0.78 && ps.speedKmh > 95 && Math.random() < 0.45) {
        _burstPos.copy(ps.position);
        _burstPos.y += 0.12;
        _burstVel.set((Math.random() - 0.5) * 2, 1.4 + Math.random() * 1.8, (Math.random() - 0.5) * 2);
        this.weather.spawnBurst(_burstPos, _burstVel, 0xfacc15, 0.35, 0.28);
      }
      if ((ps.tireSlip > 0.35 || ps.offTrack) && ps.speedKmh > 35 && Math.random() < 0.5) {
        _burstPos.copy(ps.position);
        _burstPos.y += 0.16;
        _burstVel.set((Math.random() - 0.5) * 1.5, 1.1, (Math.random() - 0.5) * 1.5);
        const col = ps.offTrack ? 0x9ca3af : rainIntensity > 0 ? 0xcbd5e1 : 0xe2e8f0;
        this.weather.spawnBurst(_burstPos, _burstVel, col, 0.9, 0.45);
      }
    }

    // Lap, Pit Stop, Replay & Telemetry Tracking
    if (this.appState === 'racing') {
      this.teleTopSpeedKmh = Math.max(this.teleTopSpeedKmh, ps.speedKmh);
      this.teleMaxLeanDeg = Math.max(this.teleMaxLeanDeg, Math.abs(THREE.MathUtils.radToDeg(ps.leanRad)));
      if (ps.offTrack && !this.telePrevOffTrack) this.teleOffTrackCount++;
      this.telePrevOffTrack = ps.offTrack;

      const hardBrake = input.brake > 0.65 && ps.speedKmh > 120;
      if (hardBrake && !this.telePrevHardBrake) this.teleHardBrakeEvents++;
      this.telePrevHardBrake = hardBrake;

      this.teleTempSum += ps.tireTemp;
      this.teleTempSamples++;

      const sec = ps.splineU < 0.333 ? 0 : ps.splineU < 0.666 ? 1 : 2;
      if (sec !== this.teleCurrentSector) {
        const splitMs = this.raceElapsedMs - this.teleSectorStartMs;
        if (splitMs > 2000 && (this.teleSectorBestsMs[this.teleCurrentSector] === 0 || splitMs < this.teleSectorBestsMs[this.teleCurrentSector])) {
          this.teleSectorBestsMs[this.teleCurrentSector] = splitMs;
        }
        this.teleCurrentSector = sec;
        this.teleSectorStartMs = this.raceElapsedMs;
      }

      // Pit stop refill in Pit Lane (right edge near S/F line)
      const inPitZone =
        (ps.splineU > 0.94 || ps.splineU < 0.04) &&
        ps.lateralOffset > this.activeCircuit.spec.trackWidth * 0.5 - 3.2 &&
        ps.speedKmh < 135;
      if (
        inPitZone &&
        this.lastPitLap !== this.currentLap &&
        (this.activeRaceConfig.mode === 'endurance' || ps.fuel < 85 || ps.tireWear < 85)
      ) {
        this.lastPitLap = this.currentLap;
        this.playerPhysics.refillPitStop();
        this.pitToastTimer = 2.6;
        this.sound.playBeep(true);
      }

      this.replay.recordStep(
        dt,
        this.raceElapsedMs * 0.001,
        {
          pos: ps.position,
          yaw: ps.yaw,
          lean: ps.leanRad,
          pitch: ps.pitchRad,
          wheel: ps.wheelAngle,
          speed: ps.speedKmh,
          u: ps.splineU,
        },
        this.aiManager.racers.map((r) => ({
          pos: r.rig.root.position,
          yaw: r.rig.root.rotation.y,
          lean: r.rig.leanGroup.rotation.z,
          wheel: r.rig.frontWheel.rotation.x,
        }))
      );

      if (ps.splineU > 0.4 && ps.splineU < 0.65) {
        this.passedMidpoint = true;
      }

      if (this.activeRaceConfig.mode === 'time_trial') {
        this.ghostSampleTimer += dt;
        if (this.ghostSampleTimer >= 0.12) {
          this.ghostSampleTimer = 0;
          this.currentLapRecord.push({ u: ps.splineU, t: this.raceElapsedMs - this.lapStartMs });
        }
        this.updateTimeTrialGhost(this.raceElapsedMs - this.lapStartMs);
      }

      if (this.activeRaceConfig.mode === 'training') {
        if (this.trainingLessonIdx === 0 && ps.speedKmh >= 95) this.trainingLessonIdx = 1;
        else if (this.trainingLessonIdx === 1 && (input.brake > 0.2 || input.reverse > 0.2) && ps.speedKmh <= 50) this.trainingLessonIdx = 2;
        else if (this.trainingLessonIdx === 2 && Math.abs(THREE.MathUtils.radToDeg(ps.leanRad)) >= 30) this.trainingLessonIdx = 3;
      }

      if (this.prevSplineU > 0.85 && ps.splineU < 0.15 && this.passedMidpoint) {
        this.passedMidpoint = false;
        const lapMs = this.raceElapsedMs - this.lapStartMs;
        this.lapStartMs = this.raceElapsedMs;
        if (lapMs > 5000) {
          if (this.bestLapMs === 0 || lapMs < this.bestLapMs) {
            this.bestLapMs = lapMs;
            if (this.activeRaceConfig.mode === 'time_trial') {
              this.ghostLapRecord = [...this.currentLapRecord];
            }
          }
          this.currentLapRecord = [];
          this.sound.playBeep(true);
        }

        if (this.activeRaceConfig.mode !== 'practice' && this.currentLap >= this.activeRaceConfig.laps) {
          this.finishRace();
        } else {
          this.currentLap++;
        }
      }
      this.prevSplineU = ps.splineU;
    }

    if (this.appState === 'podium') {
      this.podiumTimer -= dt;
      if (this.podiumTimer <= 0) {
        this.presentFinalResults();
        return;
      }
    }

    this.weather.update(
      dt,
      ps.position,
      cam,
      this.activeCircuit,
      this.save.data.graphics.weatherEffects
    );

    if (!xb.core.renderer.xr.isPresenting) {
      this.camCtrl.update(dt, cam, this.playerRig, {
        yaw: ps.yaw,
        leanRad: ps.leanRad,
        speedKmh: ps.speedKmh,
        splineU: ps.splineU,
        lut: this.activeCircuit.lut,
        shakeScale: this.save.data.controls.cameraShake,
        isPodium: this.appState === 'podium',
        lookBehind: input.lookBehind && this.appState === 'racing',
        podiumFocusPos: this.podiumStage ? this.podiumFocusPos : undefined,
      });
    }

    const isHeavyClass =
      bikeSpec.bikeClass === 'Maxi 250-350cc' ||
      bikeSpec.bikeClass === '750cc DCT / Race';

    this.sound.updateRaceAudio({
      active: this.appState === 'countdown' || this.appState === 'racing',
      rpmRatio: ps.rpmRatio,
      throttle: effectiveInput.throttle,
      speedKmh: ps.speedKmh,
      tireSlip: ps.tireSlip,
      rainIntensity,
      is1000cc: isHeavyClass,
    });

    const playerTotalProg = (this.currentLap - 1) + ps.splineU;
    let playerPos = 1;
    for (const ai of this.aiManager.racers) {
      if (ai.totalProgress > playerTotalProg) playerPos++;
    }

    this.ui.updateHUD({
      pos: playerPos,
      totalRacers: 1 + this.aiManager.racers.length,
      lap: Math.min(this.currentLap, this.activeRaceConfig.laps),
      totalLaps: this.activeRaceConfig.laps,
      lapTimeMs: this.appState === 'racing' ? this.raceElapsedMs - this.lapStartMs : 0,
      bestLapMs: this.bestLapMs,
      weather: this.weather.currentWeather,
      speedKmh: ps.speedKmh,
      gear: ps.gear,
      isReversing: ps.isReversing,
      transmission: this.activeRaceConfig.transmission,
      bikeName: bikeSpec.name,
      rpmRatio: ps.rpmRatio,
      tireWear: ps.tireWear,
      tireTemp: ps.tireTemp,
      fuel: ps.fuel,
      cameraModeLabel: this.lastCameraName,
      countdownState,
      trainingLessonIdx: this.activeRaceConfig.mode === 'training' ? this.trainingLessonIdx : null,
      pitToastVisible: this.pitToastTimer > 0,
      lut: this.activeCircuit.lut,
      playerU: ps.splineU,
      aiUs: this.aiManager.racers.map((r) => r.splineU),
      activeInput: effectiveInput,
    });

    if (this.xrHudText && this.xrHudCard?.visible) {
      this.xrHudText.text = `P${playerPos} | LAP ${this.currentLap}/${this.activeRaceConfig.laps}\n${Math.round(ps.speedKmh)} KM/H | GEAR ${ps.isReversing ? 'R' : ps.gear}`;
    }
  }

  private updateGantryLights(state: 'hidden' | 'red_1' | 'red_2' | 'red_3' | 'green'): void {
    if (!this.activeCircuit) return;
    const redCount = state === 'red_1' ? 2 : state === 'red_2' ? 4 : state === 'red_3' ? 5 : 0;
    this.activeCircuit.startLightMeshes.forEach((m, i) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (state === 'green') {
        mat.color.set('#22c55e');
        mat.emissive.set('#22c55e');
        mat.emissiveIntensity = 3.0;
      } else if (i < redCount) {
        mat.color.set('#ef1a2d');
        mat.emissive.set('#ef1a2d');
        mat.emissiveIntensity = 3.0;
      } else {
        mat.color.set('#1e293b');
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 0;
      }
    });
  }

  private updateTimeTrialGhost(lapTimeMs: number): void {
    if (!this.ghostMesh || !this.activeCircuit || this.ghostLapRecord.length < 2) return;
    this.ghostMesh.visible = true;
    const rec = this.ghostLapRecord;
    let sample = rec[rec.length - 1];
    for (let i = 0; i < rec.length - 1; i++) {
      if (lapTimeMs >= rec[i].t && lapTimeMs <= rec[i + 1].t) {
        sample = rec[i];
        break;
      }
    }
    this.activeCircuit.lut.sampleAt(sample.u, _tempPos, _tempTan, _tempRight);
    this.ghostMesh.position.copy(_tempPos);
    this.ghostMesh.rotation.y = Math.atan2(_tempTan.x, _tempTan.z);
  }

  private finishRace(): void {
    this.appState = 'podium';
    this.podiumTimer = 3.2;
    this.sound.playFinishFanfare();

    if (this.activeCircuit && this.activeRaceConfig) {
      const playerTotalProg = this.activeRaceConfig.laps + 1;
      const results = this.aiManager.getResults(
        this.save.data.rider.name,
        this.save.data.rider.number,
        this.save.data.career.teamName,
        playerTotalProg - this.raceElapsedMs * 0.000001,
        this.bestLapMs,
        true,
        this.raceElapsedMs
      );
      this.activeCircuit.lut.sampleAt(0.015, _tempPos, _tempTan, _tempRight);
      const podiumOrigin = _tempPos.clone().addScaledVector(_tempRight, -(this.activeCircuit.spec.trackWidth * 0.5 + 3.5));
      this.podiumFocusPos.copy(podiumOrigin);
      const podiumYaw = Math.atan2(-_tempRight.x, -_tempRight.z);
      if (this.podiumStage) {
        this.remove(this.podiumStage.group);
        this.podiumStage.dispose();
      }
      this.podiumStage = buildPodiumStage(podiumOrigin, podiumYaw, results.slice(0, 3), {
        helmet: this.save.data.rider.helmetColor,
        suitPrimary: this.save.data.rider.suitPrimary,
        suitSecondary: this.save.data.rider.suitSecondary,
        boots: this.save.data.rider.glovesBootsColor,
      });
      this.add(this.podiumStage.group);
    }
  }

  private presentFinalResults(): void {
    if (!this.activeRaceConfig || !this.activeCircuit || !this.playerPhysics) return;
    this.appState = 'paused';
    this.sound.updateRaceAudio({
      active: false,
      rpmRatio: 0,
      throttle: 0,
      speedKmh: 0,
      tireSlip: 0,
      rainIntensity: 0,
      is1000cc: false,
    });

    const ps = this.playerPhysics.state;
    const playerTotalProg = this.activeRaceConfig.laps + 1;
    const results = this.aiManager.getResults(
      this.save.data.rider.name,
      this.save.data.rider.number,
      this.save.data.career.teamName,
      playerTotalProg - this.raceElapsedMs * 0.000001,
      this.bestLapMs,
      true,
      this.raceElapsedMs
    );
    const playerEntry = results.find((r) => r.isPlayer)!;
    const pos = playerEntry.position;

    const newRecord = this.save.recordBestLap(this.activeCircuit.spec.id, this.bestLapMs);
    const totalGrid = results.length;
    const baseReward = Math.max(1500, (totalGrid - pos + 1) * 850 + (pos === 1 ? 4500 : pos <= 3 ? 2000 : 0));
    const xpEarned = Math.max(80, (totalGrid - pos + 1) * 35 + (pos === 1 ? 150 : 0));

    let careerSummary: string | undefined;
    this.save.data.career.totalRaces++;
    if (pos === 1) {
      this.save.data.career.racesWon++;
      this.save.unlockAchievement('FIRST_VICTORY');
    }
    if (pos <= 3) {
      this.save.data.career.podiums++;
      this.save.unlockAchievement('PODIUM_FINISHER');
    }
    if (this.save.data.ownedBikeIds.length >= 10) {
      this.save.unlockAchievement('GARAGE_KING');
    }

    let totalCredits = baseReward;
    if (this.activeRaceConfig.mode === 'career') {
      const stage = CAREER_STAGES[Math.min(this.save.data.career.stageIndex, CAREER_STAGES.length - 1)];
      if (pos <= stage.targetPos) {
        totalCredits += stage.reward;
        this.save.data.career.teamName = stage.team;
        this.save.data.career.sponsorName = stage.sponsor;
        if (this.save.data.career.stageIndex < CAREER_STAGES.length - 1) {
          this.save.data.career.stageIndex++;
        } else {
          this.save.unlockAchievement('CAREER_CHAMPION');
        }
        careerSummary = `STAGE CLEARED! +$${stage.reward.toLocaleString()} SPONSOR BONUS`;
      } else {
        careerSummary = `NEED P${stage.targetPos} OR BETTER TO ADVANCE STAGE`;
      }
    } else if (this.activeRaceConfig.mode === 'championship') {
      const ptsTable = [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
      const pts = ptsTable[pos - 1] ?? 0;
      const ch = this.save.data.championship;
      ch.standings['player'] = (ch.standings['player'] ?? 0) + pts;
      ch.roundIndex = (ch.roundIndex + 1) % ch.totalRounds;
      careerSummary = `+${pts} CHAMPIONSHIP PTS (TOTAL: ${ch.standings['player']})`;
    }

    this.save.addRewards(xpEarned, totalCredits);

    const summary: RaceTelemetrySummary = {
      topSpeedKmh: this.teleTopSpeedKmh,
      maxLeanDeg: this.teleMaxLeanDeg,
      offTrackCount: this.teleOffTrackCount,
      hardBrakeEvents: this.teleHardBrakeEvents,
      sectorBestsMs: this.teleSectorBestsMs,
      avgTireTemp: this.teleTempSamples > 0 ? this.teleTempSum / this.teleTempSamples : ps.tireTemp,
      remainingFuel: ps.fuel,
      remainingTire: ps.tireWear,
    };
    const coachTips = generateTelemetryCoaching(this.save.data.language, pos, summary);

    this.lastResultsPayload = {
      results,
      playerPos: pos,
      xpEarned,
      creditsEarned: totalCredits,
      newRecord,
      careerSummary,
      coachTips,
      hasReplay: this.replay.frames.length >= 2,
    };
    this.ui.showResults(this.lastResultsPayload);
  }

  dispose(): void {
    const canvas = (xb.core.renderer as THREE.WebGLRenderer | undefined)?.domElement;
    if (canvas) {
      canvas.removeEventListener('pointerdown', this.onPointerDownBound);
      canvas.removeEventListener('wheel', this.onWheelBound);
    }
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    this.clearRaceWorld();
    this.garage.dispose();
    this.weather.dispose();
    this.aiManager.dispose();
    this.textures.dispose();
    this.sound.dispose();
    this.haptics.dispose();
    this.input.dispose();
  }
}
