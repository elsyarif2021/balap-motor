import {
  BIKES,
  CIRCUITS,
  DEFAULT_UPGRADES,
  GRAPHICS_PRESETS,
} from '../constants';
import {
  BikeCustomization,
  BikeSpec,
  BikeStats,
  SaveData,
  UpgradeKey,
} from '../types';

const STORAGE_KEY = 'honda_matic_racing_4k_save_v1';

function createDefaultSave(): SaveData {
  const starter = BIKES[0];
  const bikeUpgrades: SaveData['bikeUpgrades'] = {};
  const bikeCustomizations: SaveData['bikeCustomizations'] = {};
  for (const bike of BIKES) {
    bikeUpgrades[bike.id] = DEFAULT_UPGRADES();
    bikeCustomizations[bike.id] = {
      primaryColor: bike.primaryColor,
      secondaryColor: bike.secondaryColor,
      accentColor: bike.accentColor,
      wheelColor: '#1b222c',
      racingNumber: 1,
      finish: 'gloss',
    };
  }
  return {
    version: 3,
    language: 'id',
    xp: 0,
    level: 1,
    credits: 18000,
    selectedBikeId: starter.id,
    ownedBikeIds: [starter.id],
    unlockedCircuitIds: CIRCUITS.filter((c) => c.unlockCost === 0).map((c) => c.id),
    bikeUpgrades,
    bikeCustomizations,
    rider: {
      name: 'MATIC RIDER',
      nationality: 'IDN',
      number: 1,
      helmetColor: '#ff2438',
      visorColor: '#00b7ff',
      suitPrimary: '#ff2438',
      suitSecondary: '#080b10',
      glovesBootsColor: '#dfff00',
    },
    bestLapByCircuit: {},
    career: {
      teamName: 'One Heart Honda Matic',
      sponsorName: 'AHM OIL MPX2',
      stageIndex: 0,
      racesWon: 0,
      podiums: 0,
      totalRaces: 0,
    },
    championship: {
      active: false,
      roundIndex: 0,
      totalRounds: 6,
      circuitIds: [
        'mandala_coast',
        'sakura_technical',
        'alpine_velocity',
        'iberia_desert',
        'arabian_night',
        'nusantara_volcano',
      ],
      standings: {},
    },
    achievements: [],
    graphics: { ...GRAPHICS_PRESETS.HIGH },
    audio: {
      masterVolume: 0.75,
      engineVolume: 0.85,
      sfxVolume: 0.8,
      muted: false,
    },
    controls: {
      touchControls: 'auto',
      gyroSteer: false,
      haptics: true,
      cameraShake: 0.65,
      hudScale: 1.0,
      hudMinimal: false,
    },
    handling: 'arcade',
    transmission: 'auto',
    tireCompound: 'medium',
  };
}

export class SaveManager {
  public data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    const base = createDefaultSave();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      if (!parsed || typeof parsed !== 'object') return base;

      const merged: SaveData = {
        ...base,
        ...parsed,
        rider: { ...base.rider, ...(parsed.rider ?? {}) },
        career: { ...base.career, ...(parsed.career ?? {}) },
        championship: { ...base.championship, ...(parsed.championship ?? {}) },
        graphics: { ...base.graphics, ...(parsed.graphics ?? {}) },
        audio: { ...base.audio, ...(parsed.audio ?? {}) },
        controls: { ...base.controls, ...(parsed.controls ?? {}) },
        bikeUpgrades: { ...base.bikeUpgrades, ...(parsed.bikeUpgrades ?? {}) },
        bikeCustomizations: {
          ...base.bikeCustomizations,
          ...(parsed.bikeCustomizations ?? {}),
        },
      };

      if (!BIKES.some((b) => b.id === merged.selectedBikeId)) {
        merged.selectedBikeId = BIKES[0].id;
      }
      if (!merged.ownedBikeIds.includes(BIKES[0].id)) {
        merged.ownedBikeIds.push(BIKES[0].id);
      }
      return merged;
    } catch {
      return base;
    }
  }

  public save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota errors
    }
  }

  public getSelectedBike(): BikeSpec {
    return BIKES.find((b) => b.id === this.data.selectedBikeId) ?? BIKES[0];
  }

  public getBikeCustomization(bikeId: string): BikeCustomization {
    const bike = BIKES.find((b) => b.id === bikeId) ?? BIKES[0];
    if (!this.data.bikeCustomizations[bikeId]) {
      this.data.bikeCustomizations[bikeId] = {
        primaryColor: bike.primaryColor,
        secondaryColor: bike.secondaryColor,
        accentColor: bike.accentColor,
        wheelColor: '#1b222c',
        racingNumber: this.data.rider.number,
        finish: 'gloss',
      };
    }
    return this.data.bikeCustomizations[bikeId];
  }

  public getEffectiveStats(bike: BikeSpec): BikeStats {
    const upg = this.data.bikeUpgrades[bike.id] ?? DEFAULT_UPGRADES();
    return {
      maxSpeed: Math.round(
        bike.stats.maxSpeed + upg.engine * 6 + upg.aerodynamics * 3 + upg.exhaust * 2
      ),
      acceleration: Math.min(
        100,
        bike.stats.acceleration + upg.engine * 3 + upg.transmission * 3 + upg.exhaust * 2
      ),
      braking: Math.min(100, bike.stats.braking + upg.braking * 5 + upg.suspension * 2),
      handling: Math.min(
        100,
        bike.stats.handling + upg.suspension * 4 + upg.aerodynamics * 2
      ),
      stability: Math.min(
        100,
        bike.stats.stability + upg.suspension * 3 + upg.tractionControl * 4
      ),
      grip: Math.min(
        100,
        bike.stats.grip + upg.tires * 5 + upg.tractionControl * 2
      ),
      weightKg: Math.max(122, bike.stats.weightKg - upg.exhaust * 2 - upg.aerodynamics),
      powerHp: Math.round(bike.stats.powerHp + upg.engine * 8 + upg.exhaust * 5),
    };
  }

  public getUpgradeCost(bike: BikeSpec, key: UpgradeKey): number {
    const level = (this.data.bikeUpgrades[bike.id] ?? DEFAULT_UPGRADES())[key];
    const classMult =
      bike.bikeClass === '110cc eSP'
        ? 1
        : bike.bikeClass === '125cc eSP+'
          ? 1.8
          : bike.bikeClass === '160cc 4-Valve'
            ? 3.2
            : bike.bikeClass === 'Maxi 250-350cc'
              ? 4.8
              : 6.4;
    return Math.round((1500 + level * 2000) * classMult);
  }

  public purchaseUpgrade(bike: BikeSpec, key: UpgradeKey): boolean {
    const levels = this.data.bikeUpgrades[bike.id] ?? DEFAULT_UPGRADES();
    if (levels[key] >= 3) return false;
    const cost = this.getUpgradeCost(bike, key);
    if (this.data.credits < cost) return false;
    this.data.credits -= cost;
    levels[key] += 1;
    this.data.bikeUpgrades[bike.id] = levels;
    this.unlockAchievement('FIRST_UPGRADE');
    this.save();
    return true;
  }

  public buyOrSelectBike(bike: BikeSpec): boolean {
    if (this.data.ownedBikeIds.includes(bike.id)) {
      this.data.selectedBikeId = bike.id;
      this.save();
      return true;
    }
    if (this.data.credits < bike.price) return false;
    this.data.credits -= bike.price;
    this.data.ownedBikeIds.push(bike.id);
    this.data.selectedBikeId = bike.id;
    if (
      bike.bikeClass === '160cc 4-Valve' ||
      bike.bikeClass === 'Maxi 250-350cc' ||
      bike.bikeClass === '750cc DCT / Race'
    ) {
      this.unlockAchievement('MAXI_SCOOTER_CLASS');
    }
    if (this.data.ownedBikeIds.length >= BIKES.length) {
      this.unlockAchievement('GARAGE_KING');
    }
    this.save();
    return true;
  }

  public unlockCircuit(circuitId: string, cost: number): boolean {
    if (this.data.unlockedCircuitIds.includes(circuitId)) return true;
    if (this.data.credits < cost) return false;
    this.data.credits -= cost;
    this.data.unlockedCircuitIds.push(circuitId);
    this.save();
    return true;
  }

  public addRewards(xpEarned: number, creditsEarned: number): void {
    this.data.xp += xpEarned;
    this.data.credits += creditsEarned;
    this.data.level = Math.min(100, 1 + Math.floor(this.data.xp / 500));
    if (this.data.level >= 100) this.unlockAchievement('APEX_LEGEND');
    this.save();
  }

  public recordBestLap(circuitId: string, lapMs: number): boolean {
    if (lapMs <= 1000) return false;
    const prev = this.data.bestLapByCircuit[circuitId];
    if (!prev || lapMs < prev) {
      this.data.bestLapByCircuit[circuitId] = lapMs;
      this.save();
      return true;
    }
    return false;
  }

  public unlockAchievement(id: string): void {
    if (!this.data.achievements.includes(id)) {
      this.data.achievements.push(id);
      this.save();
    }
  }
}
