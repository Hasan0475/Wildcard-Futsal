import * as THREE from 'three';
import type { StadiumTheme } from '../sim/types.ts';

export interface ThemePalette {
  skyHex: number;
  fogHex: number;
  fogNear: number;
  fogFar: number;
  turfA: string;
  turfB: string;
  turfAccent: string;
  deckHex: number;
  goalFloorHex: number;
  boardHex: number;
  railHex: number;
  glassHex: number;
  glassOpacity: number;
  lineHex: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  keyLightHex: number;
  keyLightIntensity: number;
  rimLightHex: number;
  rimLightIntensity: number;
  particleHex: number;
  particleRise: boolean;
  ballBase: string;
  ballPatch: string;
  ballAccent: string;
}

export const THEME_PALETTES: Record<StadiumTheme, ThemePalette> = {
  grass_jungle: {
    skyHex: 0x0c1b18,
    fogHex: 0x0c1b18,
    fogNear: 30,
    fogFar: 64,
    turfA: '#1d7a46',
    turfB: '#258f53',
    turfAccent: 'rgba(170, 255, 190, 0.04)',
    deckHex: 0x10241c,
    goalFloorHex: 0x155231,
    boardHex: 0x1f3629,
    railHex: 0x52795e,
    glassHex: 0xaef7cb,
    glassOpacity: 0.16,
    lineHex: 0xffffff,
    hemiSkyHex: 0xdfffea,
    hemiGroundHex: 0x183822,
    hemiIntensity: 0.88,
    keyLightHex: 0xfff8e2,
    keyLightIntensity: 1.55,
    rimLightHex: 0x6ff5a8,
    rimLightIntensity: 0.55,
    particleHex: 0xc8ff6e,
    particleRise: true,
    ballBase: '#f4fff6',
    ballPatch: '#144d2c',
    ballAccent: '#ffd166',
  },
  fire_volcano: {
    skyHex: 0x1a0806,
    fogHex: 0x220a07,
    fogNear: 24,
    fogFar: 56,
    turfA: '#2c1816',
    turfB: '#3a1f1b',
    turfAccent: 'rgba(255, 105, 35, 0.12)',
    deckHex: 0x1b0b09,
    goalFloorHex: 0x45150c,
    boardHex: 0x2a1412,
    railHex: 0xff6b35,
    glassHex: 0xff8c42,
    glassOpacity: 0.2,
    lineHex: 0xffb36b,
    hemiSkyHex: 0xffa06b,
    hemiGroundHex: 0x3b120b,
    hemiIntensity: 0.85,
    keyLightHex: 0xffd2a8,
    keyLightIntensity: 1.65,
    rimLightHex: 0xff4500,
    rimLightIntensity: 0.95,
    particleHex: 0xff822e,
    particleRise: true,
    ballBase: '#261412',
    ballPatch: '#ff5722',
    ballAccent: '#ffe066',
  },
  ice_water: {
    skyHex: 0x081a2c,
    fogHex: 0x0b2238,
    fogNear: 28,
    fogFar: 62,
    turfA: '#5db8e6',
    turfB: '#73c9f2',
    turfAccent: 'rgba(255, 255, 255, 0.14)',
    deckHex: 0x0c2944,
    goalFloorHex: 0x2978a8,
    boardHex: 0x163f63,
    railHex: 0x7ce8ff,
    glassHex: 0xbef5ff,
    glassOpacity: 0.28,
    lineHex: 0xf4fcff,
    hemiSkyHex: 0xcff6ff,
    hemiGroundHex: 0x123e5e,
    hemiIntensity: 0.95,
    keyLightHex: 0xeefbff,
    keyLightIntensity: 1.5,
    rimLightHex: 0x38d9f5,
    rimLightIntensity: 0.85,
    particleHex: 0xeafaff,
    particleRise: false,
    ballBase: '#dff8ff',
    ballPatch: '#0d6ca3',
    ballAccent: '#80f0ff',
  },
  earth_ground: {
    skyHex: 0x21150d,
    fogHex: 0x2a1a10,
    fogNear: 28,
    fogFar: 60,
    turfA: '#a66238',
    turfB: '#b97143',
    turfAccent: 'rgba(255, 222, 168, 0.08)',
    deckHex: 0x3b2314,
    goalFloorHex: 0x734122,
    boardHex: 0x4d2f1d,
    railHex: 0xd99b52,
    glassHex: 0xffd59e,
    glassOpacity: 0.14,
    lineHex: 0xfff3de,
    hemiSkyHex: 0xffe4bd,
    hemiGroundHex: 0x4a2914,
    hemiIntensity: 0.86,
    keyLightHex: 0xffdfad,
    keyLightIntensity: 1.65,
    rimLightHex: 0xf0933c,
    rimLightIntensity: 0.65,
    particleHex: 0xf5cc8c,
    particleRise: true,
    ballBase: '#f7e5c8',
    ballPatch: '#7a3e1d',
    ballAccent: '#e69f45',
  },
  sky_cloud: {
    skyHex: 0x5aa9f2,
    fogHex: 0x8bc7ff,
    fogNear: 30,
    fogFar: 72,
    turfA: '#d9efff',
    turfB: '#eef7ff',
    turfAccent: 'rgba(255, 215, 110, 0.12)',
    deckHex: 0x4a94de,
    goalFloorHex: 0xb5dcff,
    boardHex: 0xdbeeff,
    railHex: 0xffd166,
    glassHex: 0xffffff,
    glassOpacity: 0.24,
    lineHex: 0x2b76c9,
    hemiSkyHex: 0xffffff,
    hemiGroundHex: 0x8cc6ff,
    hemiIntensity: 1.15,
    keyLightHex: 0xfffcf0,
    keyLightIntensity: 1.45,
    rimLightHex: 0xffe28a,
    rimLightIntensity: 0.7,
    particleHex: 0xfff6c7,
    particleRise: true,
    ballBase: '#ffffff',
    ballPatch: '#2f8cff',
    ballAccent: '#ffd166',
  },
};

export function createThemeTurfTexture(theme: StadiumTheme): THREE.CanvasTexture {
  const pal = THEME_PALETTES[theme];
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const stripeCount = 12;
  const stripeW = canvas.width / stripeCount;
  for (let i = 0; i < stripeCount; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? pal.turfA : pal.turfB;
    ctx.fillRect(i * stripeW, 0, stripeW + 1, canvas.height);
  }

  // Theme-specific surface details
  if (theme === 'fire_volcano') {
    ctx.strokeStyle = 'rgba(255, 102, 34, 0.32)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 24; i += 1) {
      const sx = ((i * 157) % 980) + 20;
      const sy = ((i * 89) % 470) + 20;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + ((i % 3) - 1) * 48, sy + 36);
      ctx.lineTo(sx + ((i % 2 === 0 ? 1 : -1)) * 62, sy + 72);
      ctx.stroke();
    }
  } else if (theme === 'ice_water') {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 36; i += 1) {
      const sx = (i * 131) % 1000;
      const sy = (i * 73) % 500;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 55, sy + 22);
      ctx.stroke();
    }
  } else if (theme === 'earth_ground') {
    ctx.fillStyle = 'rgba(70, 34, 14, 0.14)';
    for (let i = 0; i < 240; i += 1) {
      const x = (i * 97) % canvas.width;
      const y = (i * 53) % canvas.height;
      ctx.fillRect(x, y, 8 + (i % 9), 3);
    }
  } else if (theme === 'sky_cloud') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
    for (let i = 0; i < 42; i += 1) {
      const cx = (i * 113) % canvas.width;
      const cy = (i * 71) % canvas.height;
      ctx.beginPath();
      ctx.arc(cx, cy, 24 + (i % 18), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Fine grain texture
  ctx.fillStyle = pal.turfAccent;
  for (let i = 0; i < 3200; i += 1) {
    const x = (i * 73) % canvas.width;
    const y = (i * 197) % canvas.height;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createThemeBallTexture(theme: StadiumTheme): THREE.CanvasTexture {
  const pal = THEME_PALETTES[theme];
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = pal.ballBase;
  ctx.fillRect(0, 0, 256, 128);

  // Classic geometric patches in theme colors
  ctx.fillStyle = pal.ballPatch;
  const spots: [number, number, number][] = [
    [32, 32, 16],
    [96, 32, 16],
    [160, 32, 16],
    [224, 32, 16],
    [64, 88, 17],
    [128, 88, 17],
    [192, 88, 17],
    [0, 88, 17],
    [256, 88, 17],
  ];
  for (const [cx, cy, r] of spots) {
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  // Accent equator band & theme-specific flair
  ctx.strokeStyle = pal.ballAccent;
  ctx.lineWidth = theme === 'fire_volcano' ? 4 : 3;
  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(256, 64);
  ctx.stroke();

  if (theme === 'fire_volcano') {
    ctx.strokeStyle = '#ff9d2e';
    ctx.lineWidth = 2;
    for (let x = 16; x < 256; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 8, 64);
      ctx.lineTo(x - 6, 128);
      ctx.stroke();
    }
  } else if (theme === 'ice_water') {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    for (let x = 32; x < 256; x += 64) {
      ctx.beginPath();
      ctx.arc(x, 64, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
