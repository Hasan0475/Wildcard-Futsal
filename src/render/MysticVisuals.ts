import * as THREE from 'three';
import type { TeamId } from '../sim/types.ts';

/**
 * The Mystic Realm's sky and pitch effects (render only): aurora curtains and a
 * twinkling starfield in the void around the floating stadium, golden shooting
 * stars, and glowing trails behind every outfield player.
 */

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

// --- Aurora -----------------------------------------------------------------

function createAuroraMaterial(time: { value: number }, seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: time, uSeed: { value: seed } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      vec3 hsv2rgb(vec3 c) {
        vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
        return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
      }
      void main() {
        float t = uTime + uSeed * 17.0;
        float x = vUv.x * 7.0 + uSeed * 3.0;
        // Folding curtain base line.
        float wave = sin(x * 1.3 + t * 0.35) * 0.1 + sin(x * 2.9 - t * 0.55) * 0.05 + sin(x * 0.5 + t * 0.21) * 0.12;
        float y = vUv.y - (0.32 + wave);
        // Bright lower edge fading upward into tall rays.
        float curtain = smoothstep(-0.03, 0.025, y) * exp(-max(y, 0.0) * 3.2);
        float rays = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(x * 10.0 + sin(x * 2.3 + t * 0.8) * 2.4 + t * 1.1), 2.0);
        float shimmer = 0.75 + 0.25 * sin(t * 2.0 + x * 4.0);
        // Green → cyan → violet → pink, drifting along the curtain.
        float hue = 0.33 + 0.55 * fract(vUv.x * 0.55 + t * 0.025 + y * 0.6);
        vec3 col = hsv2rgb(vec3(hue, 0.75, 1.0));
        float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        float a = curtain * rays * shimmer * edge;
        gl_FragColor = vec4(col * a * 1.25, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

// --- Points (stars and shooting-star trails) --------------------------------

function createPointsMaterial(time: { value: number }, twinkle: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: time, uTwinkle: { value: twinkle ? 1 : 0 } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uTwinkle;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float tw = mix(1.0, 0.55 + 0.45 * sin(uTime * (1.5 + aPhase * 0.5) + aPhase * 6.28), uTwinkle);
        vAlpha = aAlpha * tw;
        vColor = aColor;
        gl_PointSize = aSize * (260.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d);
        float core = smoothstep(0.5, 0.0, r);
        float a = pow(core, 1.8) * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * a, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

const STREAK_POOL = 16;
const STREAK_LEN = 18;

interface Streak {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size: number;
}

// --- Player trails ----------------------------------------------------------

const TRAIL_MAX = 64;
const TRAIL_LIFE = 0.85;
const TRAIL_WIDTH = 0.4;
const TRAIL_COLORS: Record<TeamId, THREE.Color> = {
  blue: new THREE.Color(0x3d9bff),
  red: new THREE.Color(0xff3d6e),
};

interface TrailPoint {
  x: number;
  z: number;
  t: number;
}

class Trail {
  readonly mesh: THREE.Mesh;
  private readonly points: TrailPoint[] = [];
  private readonly pos = new Float32Array(TRAIL_MAX * 2 * 3);
  private readonly alpha = new Float32Array(TRAIL_MAX * 2);
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat: THREE.ShaderMaterial;

  constructor(team: TeamId, time: { value: number }) {
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_MAX - 1; i += 1) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const side = new Float32Array(TRAIL_MAX * 2);
    for (let i = 0; i < TRAIL_MAX; i += 1) side[i * 2 + 1] = 1;
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: TRAIL_COLORS[team].clone() }, uTime: time },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        attribute float aSide;
        varying float vAlpha;
        varying float vSide;
        varying vec3 vWorld;
        void main() {
          vAlpha = aAlpha;
          vSide = aSide;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uTime;
        varying float vAlpha;
        varying float vSide;
        varying vec3 vWorld;
        void main() {
          float across = 1.0 - abs(vSide * 2.0 - 1.0);
          float glow = pow(across, 1.5);
          float sparkle = 0.8 + 0.2 * sin(uTime * 9.0 + vWorld.x * 7.0 + vWorld.z * 5.0);
          vec3 col = (uColor * 1.8 + vec3(1.0) * pow(across, 6.0) * vAlpha * 1.2) * sparkle;
          float a = vAlpha * glow;
          gl_FragColor = vec4(col * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  setTeam(team: TeamId): void {
    (this.mat.uniforms.uColor!.value as THREE.Color).copy(TRAIL_COLORS[team]);
  }

  clear(): void {
    this.points.length = 0;
    this.geo.setDrawRange(0, 0);
  }

  update(now: number, x: number, z: number, visible: boolean): void {
    const last = this.points[this.points.length - 1];
    if (visible) {
      // A teleport (kickoff reset) starts a fresh trail instead of a streak across the pitch.
      if (last && Math.hypot(x - last.x, z - last.z) > 2.5) this.points.length = 0;
      const prev = this.points[this.points.length - 1];
      const moved = !prev || Math.hypot(x - prev.x, z - prev.z) > 0.07;
      if (moved) {
        this.points.push({ x, z, t: now });
        if (this.points.length > TRAIL_MAX) this.points.shift();
      }
    }
    while (this.points.length > 0 && now - this.points[0]!.t > TRAIL_LIFE) this.points.shift();
    const n = this.points.length;
    if (n < 2) {
      this.geo.setDrawRange(0, 0);
      return;
    }
    for (let i = 0; i < n; i += 1) {
      const p = this.points[i]!;
      const a = this.points[Math.max(0, i - 1)]!;
      const b = this.points[Math.min(n - 1, i + 1)]!;
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      const age = Math.min(1, (now - p.t) / TRAIL_LIFE);
      const w = TRAIL_WIDTH * Math.pow(1 - age, 0.6) * (0.4 + 0.6 * Math.min(1, i / 3 + 0.4));
      const px = -dz * w;
      const pz = dx * w;
      const o = i * 6;
      this.pos[o] = p.x + px;
      this.pos[o + 1] = 0.02;
      this.pos[o + 2] = p.z + pz;
      this.pos[o + 3] = p.x - px;
      this.pos[o + 4] = 0.02;
      this.pos[o + 5] = p.z - pz;
      const al = Math.pow(1 - age, 1.6) * 0.95;
      this.alpha[i * 2] = al;
      this.alpha[i * 2 + 1] = al;
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
  }
}

export interface TrailSource {
  id: string;
  team: TeamId;
  x: number;
  z: number;
  visible: boolean;
}

export class MysticVisuals {
  readonly root = new THREE.Group();
  private readonly time = { value: 0 };
  private active = false;
  private clock = 0;

  private readonly streaks: Streak[] = [];
  private readonly streakGeo = new THREE.BufferGeometry();
  private readonly streakPos = new Float32Array(STREAK_POOL * STREAK_LEN * 3);
  private readonly streakAlpha = new Float32Array(STREAK_POOL * STREAK_LEN);
  private readonly streakSize = new Float32Array(STREAK_POOL * STREAK_LEN);
  private streakTimer = 0.5;

  private readonly trails = new Map<string, Trail>();
  private readonly trailRoot = new THREE.Group();

  constructor() {
    // Aurora curtains hanging in the void behind and beside the stadium.
    const curtains: Array<[number, number, number, number, number, number, number]> = [
      // x, y, z, width, height, rotY, seed
      [0, -9, -36, 110, 30, 0, 0.1],
      [-10, -6, -28, 70, 22, 0.15, 0.55],
      [16, -7, -31, 70, 24, -0.2, 0.9],
      [-44, -10, -4, 60, 26, Math.PI / 2.6, 1.4],
      [44, -10, -4, 60, 26, -Math.PI / 2.6, 1.9],
    ];
    for (const [x, y, z, w, h, ry, seed] of curtains) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 1, 1), createAuroraMaterial(this.time, seed));
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.renderOrder = -2;
      this.root.add(m);
    }

    // Static twinkling starfield in the void (kept clear of the stadium).
    const count = 1600;
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const alpha = new Float32Array(count);
    const phase = new Float32Array(count);
    const color = new Float32Array(count * 3);
    const tints = [new THREE.Color(0xffffff), new THREE.Color(0xfff1b8), new THREE.Color(0xbfd4ff), new THREE.Color(0xe6c8ff)];
    for (let i = 0; i < count; i += 1) {
      let x = 0;
      let y = 0;
      let z = 0;
      do {
        x = rand(-80, 80);
        y = rand(-50, 6);
        z = rand(-75, 45);
      } while (Math.abs(x) < 15 && Math.abs(z) < 11 && y > -6);
      pos.set([x, y, z], i * 3);
      size[i] = Math.random() < 0.06 ? rand(2.2, 3.4) : rand(0.6, 1.6);
      alpha[i] = rand(0.45, 1);
      phase[i] = Math.random();
      const c = tints[Math.floor(Math.random() * tints.length)]!;
      color.set([c.r, c.g, c.b], i * 3);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    starGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    starGeo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    const stars = new THREE.Points(starGeo, createPointsMaterial(this.time, true));
    stars.renderOrder = -1;
    this.root.add(stars);

    // Golden shooting stars: a head plus a fading tail of points.
    const gold = new Float32Array(STREAK_POOL * STREAK_LEN * 3);
    const phaseZero = new Float32Array(STREAK_POOL * STREAK_LEN);
    for (let i = 0; i < STREAK_POOL * STREAK_LEN; i += 1) {
      const head = i % STREAK_LEN === 0;
      gold.set(head ? [1, 0.98, 0.85] : [1, 0.82, 0.3], i * 3);
    }
    this.streakGeo.setAttribute('position', new THREE.BufferAttribute(this.streakPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.streakGeo.setAttribute('aSize', new THREE.BufferAttribute(this.streakSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.streakGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.streakAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.streakGeo.setAttribute('aPhase', new THREE.BufferAttribute(phaseZero, 1));
    this.streakGeo.setAttribute('aColor', new THREE.BufferAttribute(gold, 3));
    const streakPoints = new THREE.Points(this.streakGeo, createPointsMaterial(this.time, false));
    streakPoints.frustumCulled = false;
    this.root.add(streakPoints);
    for (let i = 0; i < STREAK_POOL; i += 1) {
      this.streaks.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, life: 1, size: 1 });
    }

    this.root.add(this.trailRoot);
    this.root.visible = false;
  }

  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    this.root.visible = active;
    for (const t of this.trails.values()) t.clear();
    for (const s of this.streaks) s.active = false;
    this.streakAlpha.fill(0);
    this.streakTimer = 0.2;
  }

  private spawnStreak(): void {
    const s = this.streaks.find((k) => !k.active);
    if (!s) return;
    const dir = Math.random() < 0.5 ? -1 : 1;
    const backdrop = Math.random() < 0.8;
    if (backdrop) {
      // Falls through the void behind the far wall.
      s.pos.set(rand(-38, 38), rand(-3, 3), rand(-40, -22));
      s.vel.set(dir * rand(9, 16), -rand(7, 12), rand(-1, 1.5));
    } else {
      // Occasionally streaks down past the sides of the stadium.
      const side = Math.random() < 0.5 ? -1 : 1;
      s.pos.set(side * rand(16, 26), rand(0, 4), rand(-12, 6));
      s.vel.set(side * rand(2, 6), -rand(8, 12), rand(-4, 4));
    }
    s.age = 0;
    s.life = rand(1.1, 1.8);
    s.size = rand(2.4, 3.8);
    s.active = true;
  }

  private updateStreaks(dt: number): void {
    this.streakTimer -= dt;
    if (this.streakTimer <= 0) {
      this.spawnStreak();
      if (Math.random() < 0.25) this.spawnStreak();
      this.streakTimer = rand(0.18, 0.55);
    }
    for (let i = 0; i < STREAK_POOL; i += 1) {
      const s = this.streaks[i]!;
      const base = i * STREAK_LEN;
      if (!s.active) {
        for (let k = 0; k < STREAK_LEN; k += 1) this.streakAlpha[base + k] = 0;
        continue;
      }
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        continue;
      }
      s.pos.addScaledVector(s.vel, dt);
      const life = s.age / s.life;
      const fade = Math.min(1, life * 6) * (1 - life * life);
      for (let k = 0; k < STREAK_LEN; k += 1) {
        const back = k * 0.028;
        const o = (base + k) * 3;
        this.streakPos[o] = s.pos.x - s.vel.x * back;
        this.streakPos[o + 1] = s.pos.y - s.vel.y * back;
        this.streakPos[o + 2] = s.pos.z - s.vel.z * back;
        const tail = 1 - k / STREAK_LEN;
        this.streakAlpha[base + k] = fade * tail * tail;
        this.streakSize[base + k] = s.size * (k === 0 ? 1.6 : 0.35 + tail * 0.8);
      }
    }
    (this.streakGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.streakGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (this.streakGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateTrails(sources: readonly TrailSource[], now: number): void {
    const seen = new Set<string>();
    for (const src of sources) {
      seen.add(src.id);
      let trail = this.trails.get(src.id);
      if (!trail) {
        trail = new Trail(src.team, this.time);
        this.trails.set(src.id, trail);
        this.trailRoot.add(trail.mesh);
      }
      trail.setTeam(src.team);
      trail.update(now, src.x, src.z, src.visible);
    }
    for (const [id, trail] of this.trails) {
      if (!seen.has(id)) trail.update(now, 0, 0, false);
    }
  }

  /** simTime drives the trails so they freeze on pause and stretch in slow-motion. */
  update(rawDt: number, sources: readonly TrailSource[], simTime: number): void {
    if (!this.active) return;
    const dt = Math.min(rawDt, 0.1);
    this.clock += dt;
    this.time.value = this.clock;
    this.updateStreaks(dt);
    this.updateTrails(sources, simTime);
  }
}
