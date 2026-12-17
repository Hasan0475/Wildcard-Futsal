import type { Vec2, Vec3 } from '../types.ts';

export function clamp(v: number, min: number, max: number): number {
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function hypot2(x: number, z: number): number {
  return Math.hypot(x, z);
}

export function hypot3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

/** Unit XZ vector. Falls back when the input is degenerate. */
export function safeNorm(x: number, z: number, fallbackX = 1, fallbackZ = 0): Vec2 {
  const m = Math.hypot(x, z);
  if (!Number.isFinite(m) || m < 1e-8) return { x: fallbackX, z: fallbackZ };
  return { x: x / m, z: z / m };
}

export function shortestAngle(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function capVec3(v: Vec3, maxSpeed: number): void {
  const s = Math.hypot(v.x, v.y, v.z);
  if (s > maxSpeed && s > 0) {
    const k = maxSpeed / s;
    v.x *= k;
    v.y *= k;
    v.z *= k;
  }
}

/**
 * Mulberry32. Deterministic, no Math.random.
 * `seed` is mixed into a uint32; 0 is a valid distinct seed.
 */
export function createRng(seed: number) {
  let a = seed >>> 0;
  return {
    next(): number {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    nextSigned(): number {
      return this.next() * 2 - 1;
    },
    range(min: number, max: number): number {
      return min + (max - min) * this.next();
    },
    reset(nextSeed: number): void {
      a = nextSeed >>> 0;
    },
  };
}

export type Rng = ReturnType<typeof createRng>;

/**
 * Blend a stick/facing aim with an assist vector.
 * Neutral stick uses the assist target directly (pass-to-teammate / shoot-at-goal).
 * A stick aimed well away from the assist target (wall bank, driven clearance)
 * keeps most of the player's aim.
 */
export function blendAim(
  stickX: number,
  stickZ: number,
  facing: number,
  targetX: number,
  targetZ: number,
  assist: number,
): Vec2 {
  const fx = Math.cos(facing);
  const fz = Math.sin(facing);
  const to = safeNorm(targetX, targetZ, fx, fz);
  const stickMag = Math.hypot(stickX, stickZ);
  const weight = clamp(assist, 0, 1);
  if (stickMag < 0.18) return to;
  const stick = { x: stickX / stickMag, z: stickZ / stickMag };
  const dot = stick.x * to.x + stick.z * to.z;
  const w = dot < 0.35 ? weight * 0.18 : weight;
  return safeNorm(stick.x * (1 - w) + to.x * w, stick.z * (1 - w) + to.z * w, stick.x, stick.z);
}

/**
 * Shot loft from hold time. `heldFraction` is elapsed / shotChargeTime, capped at 1.2
 * (the auto-release point). The square curve keeps a medium charge flat; only a full
 * overcharge reaches `maxLoft`. Result is always in `[0, maxLoft]`.
 */
export function shotVerticalSpeed(heldFraction: number, maxLoft: number): number {
  const u = clamp(heldFraction, 0, 1.2);
  const loft = Math.max(0, maxLoft) * (u / 1.2) ** 2;
  return Math.min(Math.max(0, maxLoft), loft);
}
