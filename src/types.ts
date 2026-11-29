export type BikeClass =
  | '110cc eSP'
  | '125cc eSP+'
  | '160cc 4-Valve'
  | 'Maxi 250-350cc'
  | '750cc DCT / Race';

export type FairingStyle = 'aero' | 'sharp' | 'endurance' | 'prototype';

export type PaintFinish = 'gloss' | 'metallic' | 'matte' | 'carbon';

export type TireCompound = 'soft' | 'medium' | 'hard' | 'wet';

export type LanguageCode = 'id' | 'en';

export type UpgradeKey =
  | 'engine'
  | 'braking'
  | 'suspension'
  | 'transmission'
  | 'aerodynamics'
  | 'exhaust'
  | 'tires'
  | 'tractionControl';

export type UpgradeLevels = Record<UpgradeKey, number>;

export interface BikeStats {
  maxSpeed: number; // km/h base
  acceleration: number; // 1-100
  braking: number; // 1-100
  handling: number; // 1-100
  stability: number; // 1-100
  grip: number; // 1-100
  weightKg: number;
  powerHp: number;
}

export interface BikeSpec {
  id: string;
  name: string;
  brand: string;
  bikeClass: BikeClass;
  fairingStyle: FairingStyle;
  price: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  stats: BikeStats;
}

export type AIPersonality =
  | 'aggressive'
  | 'defensive'
  | 'technical'
  | 'speedster'
  | 'consistent';

export interface RiderCustomization {
  name: string;
  nationality: string;
  number: number;
  helmetColor: string;
  visorColor: string;
  suitPrimary: string;
  suitSecondary: string;
  glovesBootsColor: string;
}

export interface BikeCustomization {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  wheelColor: string;
  racingNumber: number;
  finish: PaintFinish;
}

export type CircuitBiome =
  | 'tropical_coast'
  | 'alpine_mountain'
  | 'desert_canyon'
  | 'japanese_tech'
  | 'coastal_cliffs'
  | 'countryside'
  | 'forest'
  | 'night_neon'
  | 'volcanic_island'
  | 'arctic_aurora';

export interface CircuitSpec {
  id: string;
  name: string;
  country: string;
  biome: CircuitBiome;
  lengthKm: number;
  trackWidth: number;
  unlockCost: number;
  description: string;
  points: [number, number, number][];
}

export type WeatherType =
  | 'sunny'
  | 'cloudy'
  | 'light_rain'
  | 'heavy_rain'
  | 'fog'
  | 'sunrise'
  | 'sunset'
  | 'night';

export type DifficultyLevel = 'beginner' | 'normal' | 'pro' | 'legend';
export type HandlingMode = 'arcade' | 'sport' | 'simulation';
export type TransmissionMode = 'auto' | 'manual';

export type CameraMode =
  | 'chase'
  | 'close_chase'
  | 'wide_chase'
  | 'helmet'
  | 'cockpit'
  | 'low_angle'
  | 'broadcast'
  | 'drone';

export type GameMode =
  | 'quick_race'
  | 'career'
  | 'championship'
  | 'time_trial'
  | 'practice'
  | 'sprint'
  | 'endurance'
  | 'training'
  | 'custom_gp'
  | 'multiplayer';

export type GraphicsPreset = 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA' | '4K_EXTREME';

export interface GraphicsSettings {
  preset: GraphicsPreset;
  renderScale: number;
  shadows: boolean;
  weatherEffects: boolean;
  crowdDensity: number; // 0.25 - 1.0
  motionBlurLines: boolean;
  fpsLimit: 60 | 120;
}

export interface AudioSettings {
  masterVolume: number;
  engineVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface ControlSettings {
  touchControls: 'auto' | 'on' | 'off';
  gyroSteer: boolean;
  haptics: boolean;
  cameraShake: number; // 0 - 1
  hudScale: number; // 0.8 - 1.2
  hudMinimal: boolean;
}

export interface CareerProgress {
  teamName: string;
  sponsorName: string;
  stageIndex: number;
  racesWon: number;
  podiums: number;
  totalRaces: number;
}

export interface ChampionshipState {
  active: boolean;
  roundIndex: number;
  totalRounds: number;
  circuitIds: string[];
  standings: Record<string, number>;
}

export interface RaceConfig {
  mode: GameMode;
  circuitId: string;
  weather: WeatherType;
  dynamicWeather: boolean;
  difficulty: DifficultyLevel;
  opponentsCount: number; // 0-23
  laps: number;
  handling: HandlingMode;
  transmission: TransmissionMode;
  tireCompound: TireCompound;
}

export interface RacerResult {
  id: string;
  name: string;
  number: number;
  team: string;
  isPlayer: boolean;
  position: number;
  totalTimeMs: number;
  bestLapMs: number;
  finished: boolean;
}

export interface RaceTelemetrySummary {
  topSpeedKmh: number;
  maxLeanDeg: number;
  offTrackCount: number;
  hardBrakeEvents: number;
  sectorBestsMs: [number, number, number];
  avgTireTemp: number;
  remainingFuel: number;
  remainingTire: number;
}

export interface SaveData {
  version: number;
  language: LanguageCode;
  xp: number;
  level: number;
  credits: number;
  selectedBikeId: string;
  ownedBikeIds: string[];
  unlockedCircuitIds: string[];
  bikeUpgrades: Record<string, UpgradeLevels>;
  bikeCustomizations: Record<string, BikeCustomization>;
  rider: RiderCustomization;
  bestLapByCircuit: Record<string, number>;
  career: CareerProgress;
  championship: ChampionshipState;
  achievements: string[];
  graphics: GraphicsSettings;
  audio: AudioSettings;
  controls: ControlSettings;
  handling: HandlingMode;
  transmission: TransmissionMode;
  tireCompound: TireCompound;
}
