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
    skyHex: 0x07150d,
    fogHex: 0x0a1c11,
    fogNear: 30,
    fogFar: 64,
    turfA: '#175a30',
    turfB: '#1b6436',
    turfAccent: 'rgba(190, 255, 160, 0.05)',
    deckHex: 0x0e2a17,
    goalFloorHex: 0x124222,
    boardHex: 0x3b2a1a,
    railHex: 0x5f8a3a,
    glassHex: 0xb8f5c8,
    glassOpacity: 0.14,
    lineHex: 0xf4fff0,
    hemiSkyHex: 0xe2ffd8,
    hemiGroundHex: 0x14301b,
    hemiIntensity: 0.9,
    keyLightHex: 0xfff4d6,
    keyLightIntensity: 1.6,
    rimLightHex: 0x7cf0a0,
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
  // Secret 6th stadium: a black pitch floating in a starry void under auroras.
  mystic: {
    skyHex: 0x020107,
    fogHex: 0x05030d,
    fogNear: 40,
    fogFar: 110,
    turfA: '#040309',
    turfB: '#07050f',
    turfAccent: 'rgba(170, 140, 255, 0.06)',
    deckHex: 0x020107,
    goalFloorHex: 0x0b0818,
    boardHex: 0x0d0a1c,
    railHex: 0xb58cff,
    glassHex: 0x9f8cff,
    glassOpacity: 0.12,
    lineHex: 0xffffff,
    hemiSkyHex: 0xb2a4ff,
    hemiGroundHex: 0x0c0620,
    hemiIntensity: 0.85,
    keyLightHex: 0xece4ff,
    keyLightIntensity: 1.35,
    rimLightHex: 0xb066ff,
    rimLightIntensity: 1.0,
    particleHex: 0xffe066,
    particleRise: false,
    ballBase: '#f6f2ff',
    ballPatch: '#7c4dff',
    ballAccent: '#ffd23f',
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
  if (theme === 'grass_jungle') {
    paintJungleTurf(ctx, canvas.width, canvas.height);
  } else if (theme === 'mystic') {
    // Near-black with faint nebula wisps and pin-prick stars.
    const rnd = seeded(777);
    const hues = ['rgba(120, 60, 255, 0.07)', 'rgba(40, 200, 255, 0.05)', 'rgba(255, 60, 200, 0.05)'];
    for (let i = 0; i < 14; i += 1) {
      const x = rnd() * canvas.width;
      const y = rnd() * canvas.height;
      const r = 80 + rnd() * 160;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, hues[i % hues.length]!);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 260; i += 1) {
      ctx.fillStyle = `rgba(255, 245, 210, ${0.15 + rnd() * 0.35})`;
      const s = rnd() < 0.1 ? 2 : 1;
      ctx.fillRect(rnd() * canvas.width, rnd() * canvas.height, s, s);
    }
  } else if (theme === 'fire_volcano') {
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

/** Small seeded RNG so the painted textures look the same every load. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FLOWER_COLORS = ['#ff5d8f', '#ffd23f', '#ffffff', '#c77dff', '#ff8c42', '#7ad7ff'];

function drawGrass(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, rnd: () => number): void {
  const greens = ['rgba(64, 150, 70, 0.55)', 'rgba(30, 95, 45, 0.6)', 'rgba(110, 190, 90, 0.35)', 'rgba(16, 60, 30, 0.5)'];
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i += 1) {
    const x = rnd() * w;
    const y = rnd() * h;
    const len = 4 + rnd() * 7;
    const lean = (rnd() - 0.5) * 5;
    ctx.strokeStyle = greens[Math.floor(rnd() * greens.length)]!;
    ctx.lineWidth = 1 + rnd() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + lean * 0.3, y - len * 0.6, x + lean, y - len);
    ctx.stroke();
  }
}

function drawFlower(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, rnd: () => number): void {
  const petals = 5;
  const rot = rnd() * Math.PI;
  ctx.fillStyle = color;
  for (let p = 0; p < petals; p += 1) {
    const a = rot + (p / petals) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75, r * 0.6, r * 0.38, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffcf33';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.38, 0, Math.PI * 2);
  ctx.fill();
}

/** A tapering, branching root creeping in from (x, y) along angle `a`. */
function drawRoot(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, len: number, width: number, rnd: () => number, depth = 0): void {
  const segs = 7;
  let px = x;
  let py = y;
  let ang = a;
  for (let s = 0; s < segs; s += 1) {
    const step = len / segs;
    ang += (rnd() - 0.5) * 0.6;
    const nx = px + Math.cos(ang) * step;
    const ny = py + Math.sin(ang) * step;
    const wdt = width * (1 - s / segs) + 0.8;
    // Dark outline, then bark, then a thin highlight.
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(28, 18, 10, 0.75)';
    ctx.lineWidth = wdt + 2.4;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(nx, ny);
    ctx.stroke();
    ctx.strokeStyle = '#5a3c24';
    ctx.lineWidth = wdt;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(150, 110, 70, 0.45)';
    ctx.lineWidth = Math.max(0.8, wdt * 0.28);
    ctx.beginPath();
    ctx.moveTo(px - 1, py - 1);
    ctx.lineTo(nx - 1, ny - 1);
    ctx.stroke();
    if (depth < 2 && s > 1 && s < segs - 1 && rnd() < 0.35) {
      drawRoot(ctx, nx, ny, ang + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.6), len * 0.45, wdt * 0.6, rnd, depth + 1);
    }
    px = nx;
    py = ny;
  }
}

/** Grassy, mossy jungle turf with flower clusters and roots creeping in from the walls. */
function paintJungleTurf(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const rnd = seeded(1337);
  // Darker moss patches.
  for (let i = 0; i < 46; i += 1) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 20 + rnd() * 46;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rnd() < 0.5 ? 'rgba(8, 40, 18, 0.45)' : 'rgba(70, 140, 50, 0.18)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  drawGrass(ctx, w, h, 9000, rnd);

  // Roots creep in from the side walls and corners, staying out of the middle.
  const edgeRoots: Array<[number, number, number]> = [];
  for (let i = 0; i < 7; i += 1) edgeRoots.push([rnd() * w, -4, Math.PI / 2 + (rnd() - 0.5) * 0.9]);
  for (let i = 0; i < 7; i += 1) edgeRoots.push([rnd() * w, h + 4, -Math.PI / 2 + (rnd() - 0.5) * 0.9]);
  for (let i = 0; i < 3; i += 1) edgeRoots.push([-4, 60 + rnd() * (h - 120), (rnd() - 0.5) * 0.9]);
  for (let i = 0; i < 3; i += 1) edgeRoots.push([w + 4, 60 + rnd() * (h - 120), Math.PI + (rnd() - 0.5) * 0.9]);
  for (const [x, y, a] of edgeRoots) {
    drawRoot(ctx, x, y, a, 60 + rnd() * 70, 5 + rnd() * 4, rnd);
  }

  // Flower clusters, denser toward the edges.
  for (let i = 0; i < 70; i += 1) {
    const edgeBias = rnd() < 0.7;
    const x = rnd() * w;
    const y = edgeBias ? (rnd() < 0.5 ? rnd() * h * 0.18 : h - rnd() * h * 0.18) : rnd() * h;
    const color = FLOWER_COLORS[Math.floor(rnd() * FLOWER_COLORS.length)]!;
    const n = 2 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k += 1) {
      drawFlower(ctx, x + (rnd() - 0.5) * 22, y + (rnd() - 0.5) * 16, 2.6 + rnd() * 2.2, color, rnd);
    }
  }
  // Tiny clover leaves.
  ctx.fillStyle = 'rgba(120, 200, 90, 0.35)';
  for (let i = 0; i < 260; i += 1) {
    const x = rnd() * w;
    const y = rnd() * h;
    for (let k = 0; k < 3; k += 1) {
      const a = (k / 3) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * 2, y + Math.sin(a) * 2, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Forest floor for the ground around the jungle stadium (tiles across the deck). */
export function createJungleFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const rnd = seeded(4242);
  ctx.fillStyle = '#123a1e';
  ctx.fillRect(0, 0, 512, 512);
  // Leaf litter and soil.
  const litter = ['rgba(70, 45, 22, 0.55)', 'rgba(110, 80, 30, 0.45)', 'rgba(20, 70, 32, 0.6)', 'rgba(40, 100, 45, 0.5)'];
  for (let i = 0; i < 700; i += 1) {
    ctx.fillStyle = litter[Math.floor(rnd() * litter.length)]!;
    ctx.beginPath();
    ctx.ellipse(rnd() * 512, rnd() * 512, 3 + rnd() * 6, 1.5 + rnd() * 3, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  drawGrass(ctx, 512, 512, 5200, rnd);
  for (let i = 0; i < 40; i += 1) {
    const color = FLOWER_COLORS[Math.floor(rnd() * FLOWER_COLORS.length)]!;
    drawFlower(ctx, rnd() * 512, rnd() * 512, 2.5 + rnd() * 2, color, rnd);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 9);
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
