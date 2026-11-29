import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  garageFloorMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  rainStreakMap: THREE.CanvasTexture;
  sponsorMaps: THREE.CanvasTexture[];
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.min(Math.max(1, maxAnisotropy), 16);

  // 1. Asphalt Tarmac Albedo + Roughness
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 512;
  asphaltCanvas.height = 512;
  const actx = asphaltCanvas.getContext('2d')!;
  actx.fillStyle = '#23272e';
  actx.fillRect(0, 0, 512, 512);

  // Subtle rubber racing line darkening in center
  const lineGrad = actx.createLinearGradient(0, 0, 512, 0);
  lineGrad.addColorStop(0, 'rgba(18,20,24,0.2)');
  lineGrad.addColorStop(0.2, 'rgba(30,34,40,0.0)');
  lineGrad.addColorStop(0.5, 'rgba(12,14,18,0.42)');
  lineGrad.addColorStop(0.8, 'rgba(30,34,40,0.0)');
  lineGrad.addColorStop(1, 'rgba(18,20,24,0.2)');
  actx.fillStyle = lineGrad;
  actx.fillRect(0, 0, 512, 512);

  // Aggregate stone speckle
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 26 + Math.floor(Math.random() * 34);
    actx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
    actx.fillRect(x, y, 2, 2);
  }
  // White track edge lines
  actx.fillStyle = 'rgba(240,244,248,0.88)';
  actx.fillRect(10, 0, 10, 512);
  actx.fillRect(492, 0, 10, 512);
  // Subtle center dashed racing marker
  actx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let y = 0; y < 512; y += 64) {
    actx.fillRect(254, y, 4, 24);
  }

  const asphaltMap = new THREE.CanvasTexture(asphaltCanvas);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.RepeatWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = aniso;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = 150 + Math.floor(Math.random() * 85);
    rctx.fillStyle = `rgb(${v},${v},${v})`;
    rctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const asphaltRoughness = new THREE.CanvasTexture(roughCanvas);
  asphaltRoughness.wrapS = THREE.RepeatWrapping;
  asphaltRoughness.wrapT = THREE.RepeatWrapping;
  asphaltRoughness.anisotropy = aniso;

  // 2. Carbon Fiber Weave (Albedo + Bump)
  const carbonCanvas = document.createElement('canvas');
  carbonCanvas.width = 128;
  carbonCanvas.height = 128;
  const cctx = carbonCanvas.getContext('2d')!;
  cctx.fillStyle = '#11141a';
  cctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      cctx.fillStyle = alt ? '#1f2530' : '#0b0e13';
      cctx.fillRect(x, y, 6, 4);
      cctx.fillStyle = alt ? '#161b24' : '#262d3a';
      cctx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const carbonMap = new THREE.CanvasTexture(carbonCanvas);
  carbonMap.colorSpace = THREE.SRGBColorSpace;
  carbonMap.wrapS = THREE.RepeatWrapping;
  carbonMap.wrapT = THREE.RepeatWrapping;
  carbonMap.repeat.set(6, 6);
  carbonMap.anisotropy = aniso;

  const carbonBump = new THREE.CanvasTexture(carbonCanvas);
  carbonBump.wrapS = THREE.RepeatWrapping;
  carbonBump.wrapT = THREE.RepeatWrapping;
  carbonBump.repeat.set(6, 6);

  // 3. Red & White Racing Apex Curb
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const kctx = curbCanvas.getContext('2d')!;
  for (let i = 0; i < 4; i++) {
    kctx.fillStyle = i % 2 === 0 ? '#ef1a2d' : '#f8fafc';
    kctx.fillRect(0, i * 64, 128, 64);
  }
  kctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let i = 0; i < 16; i++) {
    kctx.fillRect(0, i * 16, 128, 2);
  }
  const curbMap = new THREE.CanvasTexture(curbCanvas);
  curbMap.colorSpace = THREE.SRGBColorSpace;
  curbMap.wrapS = THREE.RepeatWrapping;
  curbMap.wrapT = THREE.RepeatWrapping;
  curbMap.anisotropy = aniso;

  // 4. Garage Metallic Epoxy Floor
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 512;
  gCanvas.height = 512;
  const gctx = gCanvas.getContext('2d')!;
  gctx.fillStyle = '#12161f';
  gctx.fillRect(0, 0, 512, 512);
  gctx.strokeStyle = 'rgba(255,255,255,0.06)';
  gctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    gctx.beginPath();
    gctx.moveTo(i, 0);
    gctx.lineTo(i, 512);
    gctx.stroke();
    gctx.beginPath();
    gctx.moveTo(0, i);
    gctx.lineTo(512, i);
    gctx.stroke();
  }
  // Subtle red safety stripe
  gctx.fillStyle = 'rgba(239, 26, 45, 0.25)';
  gctx.fillRect(0, 250, 512, 6);
  const garageFloorMap = new THREE.CanvasTexture(gCanvas);
  garageFloorMap.colorSpace = THREE.SRGBColorSpace;
  garageFloorMap.wrapS = THREE.RepeatWrapping;
  garageFloorMap.wrapT = THREE.RepeatWrapping;
  garageFloorMap.repeat.set(8, 8);
  garageFloorMap.anisotropy = aniso;

  // 5. Soft Radial Contact Shadow
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 128;
  sCanvas.height = 128;
  const sctx = sCanvas.getContext('2d')!;
  const rad = sctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  rad.addColorStop(0, 'rgba(0,0,0,0.75)');
  rad.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  rad.addColorStop(1, 'rgba(0,0,0,0.0)');
  sctx.fillStyle = rad;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(sCanvas);

  // 6. Rain Streak Texture
  const rnCanvas = document.createElement('canvas');
  rnCanvas.width = 32;
  rnCanvas.height = 128;
  const rnctx = rnCanvas.getContext('2d')!;
  const rgrad = rnctx.createLinearGradient(0, 0, 0, 128);
  rgrad.addColorStop(0, 'rgba(200,230,255,0)');
  rgrad.addColorStop(0.5, 'rgba(215,238,255,0.75)');
  rgrad.addColorStop(1, 'rgba(200,230,255,0)');
  rnctx.fillStyle = rgrad;
  rnctx.fillRect(13, 0, 6, 128);
  const rainStreakMap = new THREE.CanvasTexture(rnCanvas);

  // 7. Honda Matic Sponsor Billboards
  const sponsors = [
    { name: 'HONDA AHM', bg: '#111827', fg: '#ffffff', bar: '#ef1a2d' },
    { name: 'ONE HEART', bg: '#450a0a', fg: '#facc15', bar: '#ef1a2d' },
    { name: 'HRC MATIC', bg: '#090d16', fg: '#ffffff', bar: '#00b4ff' },
    { name: 'eSP+ POWER', bg: '#052e16', fg: '#4ade80', bar: '#ffffff' },
  ];
  const sponsorMaps = sponsors.map((sp) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = sp.bg;
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = sp.bar;
    ctx.fillRect(0, 0, 22, 128);
    ctx.fillRect(490, 0, 22, 128);
    ctx.fillStyle = sp.fg;
    ctx.font = 'italic bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sp.name, 256, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso;
    return tex;
  });

  return {
    asphaltMap,
    asphaltRoughness,
    carbonMap,
    carbonBump,
    curbMap,
    garageFloorMap,
    contactShadowMap,
    rainStreakMap,
    sponsorMaps,
    dispose: () => {
      asphaltMap.dispose();
      asphaltRoughness.dispose();
      carbonMap.dispose();
      carbonBump.dispose();
      curbMap.dispose();
      garageFloorMap.dispose();
      contactShadowMap.dispose();
      rainStreakMap.dispose();
      sponsorMaps.forEach((m) => m.dispose());
    },
  };
}

export class CockpitDashTexture {
  public canvas: HTMLCanvasElement;
  public ctx: CanvasRenderingContext2D;
  public texture: THREE.CanvasTexture;
  private lastDrawTime = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 128;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.updateDash(0, 1, 0.1, 0);
  }

  public updateDash(speedKmh: number, gear: number, rpmRatio: number, leanDeg: number): void {
    const now = performance.now();
    if (now - this.lastDrawTime < 45) return; // ~22Hz TFT refresh
    this.lastDrawTime = now;

    const { ctx } = this;
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, 256, 128);

    // RPM bar across top
    const bars = 16;
    const filled = Math.round(Math.min(1, Math.max(0, rpmRatio)) * bars);
    for (let i = 0; i < bars; i++) {
      ctx.fillStyle =
        i < filled
          ? i > 12
            ? '#ef1a2d'
            : i > 8
              ? '#facc15'
              : '#00b4ff'
          : '#1e293b';
      ctx.fillRect(10 + i * 15, 10, 11, 18);
    }

    // Gear box
    ctx.fillStyle = 'rgba(239, 26, 45, 0.25)';
    ctx.fillRect(12, 40, 62, 74);
    ctx.strokeStyle = '#ef1a2d';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 40, 62, 74);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 50px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(gear), 43, 80);

    // Speed
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(speedKmh)), 242, 72);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(`KM/H   LEAN ${Math.abs(Math.round(leanDeg))}°`, 242, 110);

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
