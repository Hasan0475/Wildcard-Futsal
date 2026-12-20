import * as THREE from 'three';
import type { StadiumTheme } from '../sim/types.ts';

/**
 * Purely cosmetic background life outside the pitch: penguins on the ice,
 * birds over the cloud stadium, bats over the canyon, monkeys swinging through
 * the jungle and an erupting volcano. Nothing here touches the simulation, and
 * it uses Math.random freely because it never affects gameplay.
 *
 * With the match camera, the visible ground outside the stadium is mostly the
 * strip behind the far wall (z ≈ -7 … -20); the near side is barely in frame.
 */

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;

interface Actor {
  readonly obj: THREE.Object3D;
  /** Advance the actor; return false once it has left the scene. */
  update(dt: number): boolean;
}

function std(color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.02, ...extra });
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, shadow = false): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow;
  return m;
}

// ---------------------------------------------------------------------------
// Penguins (ice stadium): waddle along behind the far wall, sometimes flop onto
// their bellies and toboggan.
// ---------------------------------------------------------------------------

const PENGUIN = {
  black: std(0x1b1f2a),
  white: std(0xf4f7fb),
  orange: std(0xff9f1c),
  eye: new THREE.MeshBasicMaterial({ color: 0x0b0d12 }),
  body: new THREE.SphereGeometry(1, 14, 12),
  beak: new THREE.ConeGeometry(0.035, 0.11, 8),
  flipper: new THREE.BoxGeometry(0.035, 0.24, 0.09),
  foot: new THREE.BoxGeometry(0.08, 0.025, 0.11),
  eyeGeo: new THREE.SphereGeometry(0.018, 6, 6),
};

const PENGUIN_SLIDE_TILT = 1.38;

class Penguin implements Actor {
  readonly obj = new THREE.Group();
  private readonly pivot = new THREE.Group();
  private readonly flipL = new THREE.Group();
  private readonly flipR = new THREE.Group();
  private x: number;
  private readonly dir: 1 | -1;
  private speed = 0.75;
  private phase = Math.random() * 10;
  private tilt = 0;
  private sliding = false;
  private slideTimer = 0;
  private nextSlide = rand(1.2, 6.5);
  private readonly walkSpeed = rand(0.62, 0.86);

  constructor(x: number, z: number, dir: 1 | -1, scale: number) {
    this.x = x;
    this.dir = dir;
    const p = this.pivot;
    const body = mesh(PENGUIN.body, PENGUIN.black, true);
    body.scale.set(0.2, 0.3, 0.19);
    body.position.y = 0.32;
    const belly = mesh(PENGUIN.body, PENGUIN.white);
    belly.scale.set(0.155, 0.25, 0.1);
    belly.position.set(0, 0.3, 0.1);
    const head = mesh(PENGUIN.body, PENGUIN.black, true);
    head.scale.setScalar(0.125);
    head.position.y = 0.62;
    const face = mesh(PENGUIN.body, PENGUIN.white);
    face.scale.set(0.09, 0.08, 0.06);
    face.position.set(0, 0.62, 0.075);
    const beak = mesh(PENGUIN.beak, PENGUIN.orange);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.6, 0.16);
    for (const s of [-1, 1]) {
      const eye = mesh(PENGUIN.eyeGeo, PENGUIN.eye);
      eye.position.set(s * 0.045, 0.65, 0.115);
      p.add(eye);
      const foot = mesh(PENGUIN.foot, PENGUIN.orange);
      foot.position.set(s * 0.07, 0.012, 0.05);
      p.add(foot);
    }
    for (const [g, s] of [[this.flipL, 1], [this.flipR, -1]] as const) {
      g.position.set(s * 0.19, 0.44, 0);
      const f = mesh(PENGUIN.flipper, PENGUIN.black);
      f.position.y = -0.12;
      g.add(f);
      p.add(g);
    }
    p.add(body, belly, head, face, beak);
    this.obj.add(p);
    this.obj.scale.setScalar(scale);
    this.obj.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.obj.position.set(x, 0, z);
  }

  update(dt: number): boolean {
    if (this.sliding) {
      this.slideTimer -= dt;
      this.speed = Math.max(0.9, this.speed - 0.75 * dt);
      if (this.slideTimer <= 0) {
        this.sliding = false;
        this.nextSlide = rand(3, 9);
      }
    } else {
      this.speed += (this.walkSpeed - this.speed) * Math.min(1, dt * 3);
      this.nextSlide -= dt;
      // Only flop once it is fully upright again.
      if (this.nextSlide <= 0 && this.tilt < 0.05) {
        this.sliding = true;
        this.slideTimer = rand(1.3, 2.4);
        this.speed = rand(2.4, 3.1);
      }
    }
    const targetTilt = this.sliding ? PENGUIN_SLIDE_TILT : 0;
    this.tilt += (targetTilt - this.tilt) * Math.min(1, dt * (this.sliding ? 9 : 4));
    const lying = this.tilt / PENGUIN_SLIDE_TILT;

    this.phase += dt * (this.sliding ? 3 : 10);
    this.pivot.rotation.x = this.tilt;
    this.pivot.rotation.z = Math.sin(this.phase) * 0.17 * (1 - lying);
    this.pivot.position.y = lying * 0.2 + Math.abs(Math.sin(this.phase)) * 0.02 * (1 - lying);
    // Flippers: little flaps while walking, spread wide on the slide.
    const flap = 0.22 + Math.sin(this.phase * 2) * 0.1 * (1 - lying) + lying * 1.05;
    this.flipL.rotation.z = flap;
    this.flipR.rotation.z = -flap;

    this.x += this.dir * this.speed * dt;
    this.obj.position.x = this.x;
    return this.dir > 0 ? this.x < 22 : this.x > -22;
  }
}

function spawnPenguins(): Actor[] {
  const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
  const count = 2 + Math.floor(Math.random() * 4);
  const baseZ = rand(-12.6, -10.4);
  const out: Actor[] = [];
  for (let i = 0; i < count; i += 1) {
    const x = -dir * (17.5 + i * rand(0.55, 0.95));
    const chick = i > 0 && Math.random() < 0.25;
    out.push(new Penguin(x, baseZ + rand(-0.45, 0.45), dir, chick ? rand(1.05, 1.25) : rand(1.6, 1.9)));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Birds (cloud stadium): a flock in loose V formation crossing high over the
// pitch, flapping and gliding. They cast little shadows on the turf.
// ---------------------------------------------------------------------------

const BIRD = {
  body: std(0x2f3340),
  wing: std(0x3a3f4f, { side: THREE.DoubleSide }),
  belly: std(0xd9dde6),
  beak: std(0xffb020),
  bodyGeo: new THREE.SphereGeometry(1, 10, 8),
  wingGeo: new THREE.BoxGeometry(0.34, 0.014, 0.13),
  tipGeo: new THREE.BoxGeometry(0.2, 0.012, 0.08),
  beakGeo: new THREE.ConeGeometry(0.022, 0.07, 6),
  tailGeo: new THREE.BoxGeometry(0.1, 0.012, 0.12),
};

interface BirdRig {
  root: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  tipL: THREE.Group;
  tipR: THREE.Group;
  phase: number;
  rate: number;
  glide: number;
  glideTimer: number;
  bobPhase: number;
}

function buildBird(): BirdRig {
  const root = new THREE.Group();
  const body = mesh(BIRD.bodyGeo, BIRD.body, true);
  body.scale.set(0.07, 0.065, 0.17);
  const belly = mesh(BIRD.bodyGeo, BIRD.belly);
  belly.scale.set(0.055, 0.045, 0.13);
  belly.position.set(0, -0.022, 0.01);
  const head = mesh(BIRD.bodyGeo, BIRD.body, true);
  head.scale.setScalar(0.055);
  head.position.set(0, 0.025, 0.16);
  const beak = mesh(BIRD.beakGeo, BIRD.beak);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.02, 0.23);
  const tail = mesh(BIRD.tailGeo, BIRD.wing, true);
  tail.position.set(0, 0, -0.2);
  root.add(body, belly, head, beak, tail);

  const makeWing = (side: 1 | -1): { wing: THREE.Group; tip: THREE.Group } => {
    const wing = new THREE.Group();
    wing.position.set(side * 0.05, 0.02, 0.02);
    const inner = mesh(BIRD.wingGeo, BIRD.wing, true);
    inner.position.x = side * 0.17;
    wing.add(inner);
    const tip = new THREE.Group();
    tip.position.x = side * 0.34;
    const outer = mesh(BIRD.tipGeo, BIRD.wing, true);
    outer.position.set(side * 0.1, 0, -0.02);
    tip.add(outer);
    wing.add(tip);
    root.add(wing);
    return { wing, tip };
  };
  const l = makeWing(1);
  const r = makeWing(-1);
  return {
    root,
    wingL: l.wing,
    wingR: r.wing,
    tipL: l.tip,
    tipR: r.tip,
    phase: Math.random() * 6,
    rate: rand(11, 14),
    glide: 0,
    glideTimer: rand(0.5, 2.5),
    bobPhase: Math.random() * 6,
  };
}

class Flock implements Actor {
  readonly obj = new THREE.Group();
  private readonly birds: BirdRig[] = [];
  private readonly dir: 1 | -1;
  private readonly speed = rand(4.6, 6.2);
  private readonly vz = rand(-0.7, 0.7);
  private readonly baseY = rand(5.2, 7.2);
  private t = 0;

  constructor() {
    this.dir = Math.random() < 0.5 ? 1 : -1;
    const count = 4 + Math.floor(Math.random() * 6);
    const scale = rand(1.05, 1.25);
    for (let i = 0; i < count; i += 1) {
      const bird = buildBird();
      // Loose V: the leader in front, alternating arms trailing behind.
      const rank = Math.ceil(i / 2);
      const side = i === 0 ? 0 : i % 2 === 0 ? 1 : -1;
      bird.root.position.set(rand(-0.15, 0.15), rand(-0.25, 0.25), 0);
      bird.root.userData.offset = new THREE.Vector3(side * rank * 0.75, rand(-0.2, 0.2), -rank * 0.85);
      bird.root.scale.setScalar(scale);
      this.birds.push(bird);
      this.obj.add(bird.root);
    }
    this.obj.rotation.y = this.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.obj.position.set(-this.dir * 25, this.baseY, rand(-7, 3));
  }

  update(dt: number): boolean {
    this.t += dt;
    this.obj.position.x += this.dir * this.speed * dt;
    this.obj.position.z += this.vz * dt;
    this.obj.position.y = this.baseY + Math.sin(this.t * 0.6) * 0.3;
    for (const b of this.birds) {
      b.glideTimer -= dt;
      if (b.glideTimer <= 0) {
        b.glide = b.glide > 0.5 ? 0 : 1;
        b.glideTimer = b.glide ? rand(0.6, 1.6) : rand(1.2, 3);
      }
      b.phase += dt * b.rate * (b.glide ? 0.25 : 1);
      const flap = b.glide ? 0.12 + Math.sin(b.phase) * 0.04 : 0.1 + Math.sin(b.phase) * 0.55;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
      // Wing tips lag behind the stroke for a softer flap.
      const tip = b.glide ? 0 : Math.sin(b.phase - 0.9) * 0.3;
      b.tipL.rotation.z = tip;
      b.tipR.rotation.z = -tip;
      b.bobPhase += dt * 2;
      const off = b.root.userData.offset as THREE.Vector3;
      b.root.position.set(off.x, off.y + Math.sin(b.bobPhase) * 0.08 - flap * 0.04, off.z);
    }
    const x = this.obj.position.x;
    return this.dir > 0 ? x < 27 : x > -27;
  }
}

// ---------------------------------------------------------------------------
// Bats (canyon stadium): a small swarm flittering low over the pitch.
// ---------------------------------------------------------------------------

function batWingGeometry(): THREE.ShapeGeometry {
  // Scalloped membrane, root at the origin, tip toward +x.
  const s = new THREE.Shape();
  s.moveTo(0, 0.05);
  s.quadraticCurveTo(0.14, 0.1, 0.34, 0.04);
  s.lineTo(0.3, -0.03);
  s.quadraticCurveTo(0.25, -0.01, 0.22, -0.08);
  s.quadraticCurveTo(0.16, -0.03, 0.12, -0.1);
  s.quadraticCurveTo(0.07, -0.04, 0, -0.07);
  s.closePath();
  return new THREE.ShapeGeometry(s, 6);
}

const BAT = {
  body: std(0x241a26),
  wing: std(0x35263a, { side: THREE.DoubleSide, roughness: 0.9 }),
  eye: new THREE.MeshBasicMaterial({ color: 0xff5a3c }),
  bodyGeo: new THREE.SphereGeometry(1, 10, 8),
  earGeo: new THREE.ConeGeometry(0.022, 0.06, 5),
  eyeGeo: new THREE.SphereGeometry(0.009, 5, 5),
  wingGeo: batWingGeometry(),
};

class Bat implements Actor {
  readonly obj = new THREE.Group();
  private readonly wingL = new THREE.Group();
  private readonly wingR = new THREE.Group();
  private readonly dir: 1 | -1;
  private readonly speed = rand(4.2, 6.4);
  private readonly baseY = rand(2.6, 5.6);
  private readonly baseZ: number;
  private readonly fy = rand(1.6, 3.2);
  private readonly fz = rand(0.7, 1.6);
  private readonly ay = rand(0.4, 0.9);
  private readonly az = rand(0.8, 2.2);
  private t = Math.random() * 10;
  private flap = Math.random() * 6;
  private x: number;

  constructor(dir: 1 | -1, x: number, z: number) {
    this.dir = dir;
    this.x = x;
    this.baseZ = z;
    const body = mesh(BAT.bodyGeo, BAT.body, true);
    body.scale.set(0.055, 0.05, 0.085);
    const head = mesh(BAT.bodyGeo, BAT.body, true);
    head.scale.setScalar(0.045);
    head.position.set(0, 0.02, 0.085);
    this.obj.add(body, head);
    for (const s of [-1, 1]) {
      const ear = mesh(BAT.earGeo, BAT.body);
      ear.position.set(s * 0.022, 0.07, 0.085);
      ear.rotation.z = -s * 0.25;
      const eye = mesh(BAT.eyeGeo, BAT.eye);
      eye.position.set(s * 0.017, 0.03, 0.125);
      this.obj.add(ear, eye);
    }
    for (const [g, s] of [[this.wingL, 1], [this.wingR, -1]] as const) {
      g.position.set(s * 0.035, 0.01, 0);
      const w = mesh(BAT.wingGeo, BAT.wing, true);
      // Shape lies in XY; lay it flat (XZ) with the leading edge forward.
      w.rotation.x = -Math.PI / 2;
      w.scale.x = s;
      g.add(w);
      this.obj.add(g);
    }
    this.obj.scale.setScalar(rand(1.7, 2.1));
    this.place(0);
  }

  private place(dt: number): void {
    const vy = Math.cos(this.t * this.fy) * this.fy * this.ay;
    const vz = Math.cos(this.t * this.fz) * this.fz * this.az;
    const vx = this.dir * this.speed;
    this.x += vx * dt;
    this.obj.position.set(
      this.x,
      this.baseY + Math.sin(this.t * this.fy) * this.ay,
      this.baseZ + Math.sin(this.t * this.fz) * this.az,
    );
    this.obj.rotation.set(0, Math.atan2(vx, vz), 0);
    this.obj.rotateX(-Math.atan2(vy, Math.hypot(vx, vz)) * 0.6);
    this.obj.rotateZ(-vz * 0.08 * this.dir);
  }

  update(dt: number): boolean {
    this.t += dt;
    this.flap += dt * 24;
    const f = 0.15 + Math.sin(this.flap) * 0.75;
    this.wingL.rotation.z = f;
    this.wingR.rotation.z = -f;
    this.place(dt);
    return this.dir > 0 ? this.x < 24 : this.x > -24;
  }
}

function spawnBats(): Actor[] {
  const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
  const count = 3 + Math.floor(Math.random() * 6);
  const z = rand(-6, 3);
  const out: Actor[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(new Bat(dir, -dir * (21 + rand(0, 4)), z + rand(-2.5, 2.5)));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Monkeys (jungle stadium): swing vine to vine through the trees behind the
// far wall like a pendulum, letting go at the top of each arc.
// ---------------------------------------------------------------------------

const MONKEY = {
  fur: std(0x6b4226),
  furDark: std(0x4a2c18),
  skin: std(0xd8a878),
  eye: new THREE.MeshBasicMaterial({ color: 0x120a06 }),
  vine: std(0x3f6b2a, { roughness: 0.9 }),
  ball: new THREE.SphereGeometry(1, 12, 10),
  limb: new THREE.CylinderGeometry(0.035, 0.03, 1, 6),
  tail: new THREE.TorusGeometry(0.16, 0.025, 6, 14, Math.PI * 1.5),
  eyeGeo: new THREE.SphereGeometry(0.016, 6, 6),
  vineGeo: new THREE.CylinderGeometry(0.022, 0.022, 1, 5),
};

const MONKEY_Z = -9.9;
const VINE_TOP = 3.0;
const VINE_LEN = 1.25;
const SWING_MAX = 0.86;
const SWING_SPAN = 2 * VINE_LEN * Math.sin(SWING_MAX);
const ARM_LEN = 0.36;

class Monkey implements Actor {
  readonly obj = new THREE.Group();
  /** Rotates about the grip point; the monkey hangs below it. */
  private readonly swing = new THREE.Group();
  private readonly figure = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly tail: THREE.Mesh;
  private readonly vine: THREE.Mesh;
  private readonly dir: 1 | -1;
  private anchorX: number;
  private u = 0;
  private readonly period = rand(0.85, 1.05);
  private gripLeft = true;
  private readonly z: number;

  constructor(dir: 1 | -1, startX: number, z = MONKEY_Z) {
    this.dir = dir;
    this.anchorX = startX;
    this.z = z;

    const f = this.figure;
    const body = mesh(MONKEY.ball, MONKEY.fur, true);
    body.scale.set(0.15, 0.2, 0.13);
    body.position.y = -0.5;
    const belly = mesh(MONKEY.ball, MONKEY.skin);
    belly.scale.set(0.1, 0.14, 0.06);
    belly.position.set(0, -0.52, 0.085);
    const head = mesh(MONKEY.ball, MONKEY.fur, true);
    head.scale.setScalar(0.12);
    head.position.y = -0.24;
    const face = mesh(MONKEY.ball, MONKEY.skin);
    face.scale.set(0.085, 0.075, 0.06);
    face.position.set(0, -0.26, 0.08);
    f.add(body, belly, head, face);
    for (const s of [-1, 1]) {
      const ear = mesh(MONKEY.ball, MONKEY.skin);
      ear.scale.set(0.035, 0.045, 0.02);
      ear.position.set(s * 0.12, -0.22, 0);
      const eye = mesh(MONKEY.eyeGeo, MONKEY.eye);
      eye.position.set(s * 0.032, -0.235, 0.13);
      f.add(ear, eye);
    }
    // Arms hang from the shoulders and reach up toward the grip point.
    for (const [g, s] of [[this.armL, 1], [this.armR, -1]] as const) {
      g.position.set(s * 0.13, -0.38, 0);
      const arm = mesh(MONKEY.limb, MONKEY.furDark, true);
      arm.scale.y = ARM_LEN;
      arm.position.y = ARM_LEN / 2;
      const hand = mesh(MONKEY.ball, MONKEY.skin);
      hand.scale.setScalar(0.04);
      hand.position.y = ARM_LEN;
      g.add(arm, hand);
      f.add(g);
    }
    for (const [g, s] of [[this.legL, 1], [this.legR, -1]] as const) {
      g.position.set(s * 0.075, -0.66, 0);
      const leg = mesh(MONKEY.limb, MONKEY.furDark, true);
      leg.scale.y = 0.26;
      leg.position.y = -0.13;
      const foot = mesh(MONKEY.ball, MONKEY.skin);
      foot.scale.set(0.04, 0.03, 0.06);
      foot.position.set(0, -0.27, 0.02);
      g.add(leg, foot);
      f.add(g);
    }
    this.tail = mesh(MONKEY.tail, MONKEY.fur, true);
    this.tail.position.set(0, -0.62, -0.16);
    this.tail.rotation.y = Math.PI / 2;
    f.add(this.tail);

    f.scale.setScalar(1.5);
    this.swing.add(f);
    this.obj.add(this.swing);
    this.obj.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;

    this.vine = mesh(MONKEY.vineGeo, MONKEY.vine);
    this.vine.scale.y = VINE_LEN;
    this.vineHolder.add(this.vine);
    this.pose();
  }

  /** Vines live in world space (not rotated with the monkey). */
  readonly vineHolder = new THREE.Group();

  private pose(): void {
    // θ runs -max → +max over one swing: slow at the ends, fast at the bottom.
    const theta = -SWING_MAX * Math.cos(Math.PI * this.u);
    const ax = this.anchorX;
    const hx = ax + this.dir * VINE_LEN * Math.sin(theta);
    const hy = VINE_TOP - VINE_LEN * Math.cos(theta);
    this.obj.position.set(hx, hy, this.z);
    // Hang along the vine line (local forward is the travel direction).
    this.swing.rotation.x = -theta;

    const grip = this.gripLeft ? this.armL : this.armR;
    const free = this.gripLeft ? this.armR : this.armL;
    const gs = this.gripLeft ? 1 : -1;
    // Gripping arm leans in over the head to the grip point.
    grip.rotation.set(0, 0, gs * 0.34);
    // Free arm reaches forward for the next vine late in the swing.
    const reach = THREE.MathUtils.smoothstep(this.u, 0.35, 0.95);
    free.rotation.set(0.6 + reach * 1.7, 0, -gs * (0.5 - reach * 0.3));
    // Legs trail behind the swing, tail curls with it.
    const lag = Math.sin(Math.PI * this.u) * 0.5;
    this.legL.rotation.x = -0.25 - lag + theta * 0.3;
    this.legR.rotation.x = -0.05 - lag * 0.7 + theta * 0.3;
    this.tail.rotation.x = theta * 0.6;

    // Vine from the canopy anchor down to the hand.
    this.vine.position.set((ax + hx) / 2, (VINE_TOP + hy) / 2, this.z);
    this.vine.rotation.set(0, 0, this.dir * theta);
  }

  update(dt: number): boolean {
    this.u += dt / this.period;
    if (this.u >= 1) {
      // Let go at the top of the arc and catch the next vine one span ahead.
      this.u -= 1;
      this.anchorX += this.dir * SWING_SPAN;
      this.gripLeft = !this.gripLeft;
    }
    this.pose();
    const x = this.obj.position.x;
    return this.dir > 0 ? x < 22 : x > -22;
  }
}

class MonkeyActor implements Actor {
  readonly obj = new THREE.Group();
  private readonly monkey: Monkey;
  constructor(dir: 1 | -1, startX: number, z?: number) {
    this.monkey = new Monkey(dir, startX, z);
    this.obj.add(this.monkey.obj, this.monkey.vineHolder);
  }
  update(dt: number): boolean {
    return this.monkey.update(dt);
  }
}

function spawnMonkeys(): Actor[] {
  const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
  const out: Actor[] = [new MonkeyActor(dir, -dir * 20.5)];
  // Sometimes a second one follows a couple of vines behind.
  if (Math.random() < 0.35) out.push(new MonkeyActor(dir, -dir * (20.5 + SWING_SPAN * 2), MONKEY_Z - 0.5));
  return out;
}

/** Tall rainforest trees, hanging vines and undergrowth behind the far wall. */
function buildJungleBackdrop(): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = std(0x4a3220, { roughness: 0.95, flatShading: true });
  const barkDark = std(0x35231a, { roughness: 0.95, flatShading: true });
  const leafMats = [0x14532d, 0x166534, 0x1f6b35, 0x0f4a26].map((c) => std(c, { flatShading: true }));
  const vineMat = std(0x3f6b2a, { roughness: 0.9 });
  const bushMats = [0x1c6b34, 0x22803f, 0x16572b].map((c) => std(c, { flatShading: true }));
  const flowerMats = [0xff5d8f, 0xffd23f, 0xffffff, 0xc77dff, 0xff8c42].map((c) => std(c, { roughness: 0.6 }));
  const crownGeo = new THREE.DodecahedronGeometry(1, 0);
  const bushGeo = new THREE.IcosahedronGeometry(1, 0);
  const flowerGeo = new THREE.SphereGeometry(0.07, 6, 5);
  const vineGeo = new THREE.CylinderGeometry(0.025, 0.02, 1, 5);
  const rootGeo = new THREE.ConeGeometry(0.16, 1, 4);

  // Canopy trees: trunks run off the top of the frame, crowns overhead.
  let x = -19.5;
  let i = 0;
  while (x < 20) {
    const tree = new THREE.Group();
    const z = -11.7 - (i % 2) * 0.9 - Math.random() * 0.5;
    const r = rand(0.3, 0.46);
    const trunk = mesh(new THREE.CylinderGeometry(r * 0.75, r, 6.5, 8), trunkMat, true);
    trunk.position.y = 3.25;
    tree.add(trunk);
    // Buttress roots flaring out at the base.
    const roots = 3 + (i % 3);
    for (let k = 0; k < roots; k += 1) {
      const a = (k / roots) * Math.PI * 2 + Math.random();
      const root = mesh(rootGeo, barkDark);
      root.scale.set(1, 0.9 + Math.random() * 0.5, 0.45);
      root.position.set(Math.cos(a) * r * 1.2, 0.35, Math.sin(a) * r * 1.2);
      root.rotation.set(0, -a, 0);
      root.rotateZ(0.55);
      tree.add(root);
    }
    for (let k = 0; k < 3; k += 1) {
      const crown = mesh(crownGeo, pick(leafMats), true);
      crown.scale.set(rand(1.5, 2.2), rand(1.0, 1.4), rand(1.4, 2));
      crown.position.set(rand(-0.8, 0.8), rand(3.7, 4.8), rand(-0.6, 0.6));
      crown.rotation.y = Math.random() * Math.PI;
      tree.add(crown);
    }
    tree.position.set(x, 0, z);
    g.add(tree);
    x += rand(2.8, 3.8);
    i += 1;
  }

  // Overhanging canopy above the monkeys' lane: the vines they swing on hang from it.
  for (let cx = -20; cx < 20; cx += rand(1.2, 1.9)) {
    const leaf = mesh(crownGeo, pick(leafMats), true);
    leaf.scale.set(rand(1.0, 1.5), rand(0.45, 0.7), rand(0.9, 1.3));
    leaf.position.set(cx, rand(3.25, 3.6), rand(-10.6, -9.5));
    leaf.rotation.y = Math.random() * Math.PI;
    g.add(leaf);
  }

  // Decorative hanging vines just behind the lane.
  for (let k = 0; k < 18; k += 1) {
    const len = rand(0.8, 1.9);
    const vine = mesh(vineGeo, vineMat);
    vine.scale.y = len;
    vine.position.set(rand(-19, 19), 3.35 - len / 2, rand(-10.9, -10.4));
    vine.rotation.z = rand(-0.08, 0.08);
    g.add(vine);
  }

  // Low undergrowth in front (kept short so monkeys stay visible).
  for (let k = 0; k < 26; k += 1) {
    const bush = new THREE.Group();
    const parts = 2 + Math.floor(Math.random() * 2);
    for (let p = 0; p < parts; p += 1) {
      const b = mesh(bushGeo, pick(bushMats));
      const s = rand(0.3, 0.55);
      b.scale.set(s, s * rand(0.55, 0.8), s);
      b.position.set(rand(-0.4, 0.4), s * 0.45, rand(-0.3, 0.3));
      bush.add(b);
    }
    if (Math.random() < 0.6) {
      for (let p = 0; p < 3; p += 1) {
        const fl = mesh(flowerGeo, pick(flowerMats));
        fl.position.set(rand(-0.45, 0.45), rand(0.35, 0.6), rand(-0.2, 0.35));
        bush.add(fl);
      }
    }
    bush.position.set(rand(-19, 19), 0, rand(-8.8, -7.3));
    g.add(bush);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Volcano (fire stadium): a smoking cone behind the far wall that erupts every
// so often, throwing lava bombs that land well outside the stadium.
// ---------------------------------------------------------------------------

const VOLCANO_X = 7.2;
const VOLCANO_Z = -11.2;
const VOLCANO_H = 1.85;
const VOLCANO_R_BASE = 3.9;
const VOLCANO_R_TOP = 0.95;

function volcanoSurfaceY(x: number, z: number): number {
  const r = Math.hypot(x - VOLCANO_X, z - VOLCANO_Z);
  if (r >= VOLCANO_R_BASE) return 0;
  if (r <= VOLCANO_R_TOP) return VOLCANO_H - 0.15;
  return ((VOLCANO_R_BASE - r) / (VOLCANO_R_BASE - VOLCANO_R_TOP)) * VOLCANO_H;
}

interface Bomb {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
}

interface Puff {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vel: THREE.Vector3;
  age: number;
  life: number;
  grow: number;
  maxOpacity: number;
}

interface Splat {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
}

class VolcanoBackdrop {
  readonly group = new THREE.Group();
  readonly light = new THREE.PointLight(0xff6a2a, 0, 34, 1.6);
  private readonly craterMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
  private readonly streamMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
  private readonly bombGeo = new THREE.SphereGeometry(1, 8, 6);
  private readonly bombMats = [0xffb43a, 0xff6a1a, 0xe8380e].map((c) => new THREE.MeshBasicMaterial({ color: c }));
  private readonly puffGeo = new THREE.IcosahedronGeometry(1, 1);
  private readonly splatGeo = new THREE.CircleGeometry(1, 12);
  private readonly bombs: Bomb[] = [];
  private readonly puffs: Puff[] = [];
  private readonly splats: Splat[] = [];
  private phase: 'idle' | 'rumble' | 'burst' = 'idle';
  private timer = rand(2.5, 5);
  private puffTimer = 0;
  private bombTimer = 0;
  private t = 0;
  private active = false;

  constructor() {
    const g = this.group;
    // Rocky cone with jittered vertices.
    const coneGeo = new THREE.CylinderGeometry(VOLCANO_R_TOP, VOLCANO_R_BASE, VOLCANO_H, 18, 4, true);
    const pos = coneGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k += 1) {
      const y = pos.getY(k);
      if (y > VOLCANO_H / 2 - 0.01 || y < -VOLCANO_H / 2 + 0.01) continue;
      const j = 1 + (Math.sin(k * 12.9898) * 43758.5453 % 1) * 0.12;
      pos.setX(k, pos.getX(k) * j);
      pos.setZ(k, pos.getZ(k) * j);
      pos.setY(k, y + Math.sin(k * 7.1) * 0.06);
    }
    coneGeo.computeVertexNormals();
    const cone = new THREE.Mesh(coneGeo, std(0x2a1512, { roughness: 0.95, flatShading: true }));
    cone.position.set(VOLCANO_X, VOLCANO_H / 2, VOLCANO_Z);
    cone.receiveShadow = true;
    g.add(cone);

    // Crater: dark rim with a glowing lava lake.
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(VOLCANO_R_TOP * 0.92, 0.16, 6, 18),
      std(0x1c0d0b, { flatShading: true }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(VOLCANO_X, VOLCANO_H, VOLCANO_Z);
    g.add(rim);
    const lake = new THREE.Mesh(new THREE.CircleGeometry(VOLCANO_R_TOP * 0.85, 18), this.craterMat);
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(VOLCANO_X, VOLCANO_H - 0.12, VOLCANO_Z);
    g.add(lake);

    // Lava streams running down the camera-facing slopes.
    for (const a of [0.95, 1.45, 1.9, 2.4]) {
      const pts: THREE.Vector3[] = [];
      const reach = rand(3.0, 3.7);
      for (let s = 0; s <= 6; s += 1) {
        const r = VOLCANO_R_TOP * 0.95 + ((reach - VOLCANO_R_TOP) * s) / 6;
        const wob = a + Math.sin(s * 1.7 + a * 3) * 0.06;
        const x = VOLCANO_X + Math.cos(wob) * r;
        const z = VOLCANO_Z + Math.sin(wob) * r;
        pts.push(new THREE.Vector3(x, volcanoSurfaceY(x, z) + 0.05, z));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.055, 5),
        this.streamMat,
      );
      g.add(tube);
    }

    this.light.position.set(VOLCANO_X, VOLCANO_H + 1.2, VOLCANO_Z + 1.5);
  }

  setActive(active: boolean): void {
    this.active = active;
    this.group.visible = active;
    this.light.intensity = 0;
    if (!active) {
      for (const b of this.bombs) this.group.remove(b.mesh);
      for (const p of this.puffs) {
        this.group.remove(p.mesh);
        p.mat.dispose();
      }
      for (const s of this.splats) {
        this.group.remove(s.mesh);
        s.mat.dispose();
      }
      this.bombs.length = 0;
      this.puffs.length = 0;
      this.splats.length = 0;
      this.phase = 'idle';
      this.timer = rand(2.5, 5);
    }
  }

  private emitPuff(heavy: boolean): void {
    const mat = new THREE.MeshStandardMaterial({
      color: heavy ? 0x4a3b36 : 0x5a4e4a,
      roughness: 1,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      emissive: 0xff4a10,
      emissiveIntensity: heavy ? 0.35 : 0.08,
    });
    const m = new THREE.Mesh(this.puffGeo, mat);
    const s = rand(0.3, 0.5) * (heavy ? 1.3 : 1);
    m.scale.setScalar(s);
    m.position.set(VOLCANO_X + rand(-0.5, 0.5), VOLCANO_H + 0.1, VOLCANO_Z + rand(-0.4, 0.4));
    this.group.add(m);
    this.puffs.push({
      mesh: m,
      mat,
      vel: new THREE.Vector3(rand(0.15, 0.6), heavy ? rand(2.6, 3.8) : rand(0.9, 1.6), rand(-0.25, 0.25)),
      age: 0,
      life: heavy ? rand(2.6, 3.6) : rand(3.5, 5),
      grow: heavy ? rand(0.9, 1.4) : rand(0.35, 0.6),
      maxOpacity: heavy ? 0.75 : 0.5,
    });
  }

  private emitBomb(): void {
    const m = new THREE.Mesh(this.bombGeo, pick(this.bombMats));
    m.scale.setScalar(rand(0.09, 0.21));
    m.position.set(VOLCANO_X + rand(-0.4, 0.4), VOLCANO_H, VOLCANO_Z + rand(-0.3, 0.3));
    this.group.add(m);
    // Lateral speed is capped so bombs always land behind the far wall.
    this.bombs.push({ mesh: m, vel: new THREE.Vector3(rand(-2.4, 2.4), rand(5.5, 8.5), rand(-1.3, 0.9)) });
  }

  private splat(x: number, y: number, z: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff7a2a,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(this.splatGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y + 0.03, z);
    m.scale.setScalar(rand(0.15, 0.28));
    this.group.add(m);
    this.splats.push({ mesh: m, mat, age: 0 });
  }

  update(dt: number): void {
    if (!this.active) return;
    this.t += dt;
    this.timer -= dt;
    let glow: number;
    if (this.phase === 'idle') {
      glow = 0.2 + Math.sin(this.t * 2.3) * 0.05 + Math.sin(this.t * 7.1) * 0.03;
      if (this.timer <= 0) {
        this.phase = 'rumble';
        this.timer = 1.3;
      }
    } else if (this.phase === 'rumble') {
      const p = 1 - this.timer / 1.3;
      glow = 0.25 + p * 0.45 + Math.sin(this.t * 30) * 0.06 * p;
      if (this.timer <= 0) {
        this.phase = 'burst';
        this.timer = rand(2, 2.8);
        for (let k = 0; k < 6; k += 1) this.emitPuff(true);
      }
    } else {
      glow = 0.75 + Math.sin(this.t * 19) * 0.15 + Math.random() * 0.1;
      this.bombTimer -= dt;
      while (this.bombTimer <= 0) {
        this.emitBomb();
        this.bombTimer += rand(0.04, 0.1);
      }
      if (this.timer <= 0) {
        this.phase = 'idle';
        this.timer = rand(6, 11);
      }
    }

    this.light.intensity = 6 + glow * 70;
    const c = this.craterMat.color;
    // Kept deep red-orange: tone mapping washes brighter oranges out to cream.
    c.setRGB(1, 0.16 + glow * 0.3, 0.02 + glow * 0.05);
    this.streamMat.color.setRGB(0.85 + glow * 0.15, 0.1 + glow * 0.12, 0.01);

    this.puffTimer -= dt;
    if (this.puffTimer <= 0) {
      const heavy = this.phase === 'burst';
      this.emitPuff(heavy);
      this.puffTimer = heavy ? 0.08 : this.phase === 'rumble' ? 0.18 : 0.38;
    }

    for (let k = this.bombs.length - 1; k >= 0; k -= 1) {
      const b = this.bombs[k]!;
      b.vel.y -= 9.8 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      const p = b.mesh.position;
      const ground = volcanoSurfaceY(p.x, p.z);
      if (b.vel.y < 0 && p.y <= ground) {
        if (ground < 0.05) this.splat(p.x, 0, p.z);
        this.group.remove(b.mesh);
        this.bombs.splice(k, 1);
      }
    }

    for (let k = this.puffs.length - 1; k >= 0; k -= 1) {
      const p = this.puffs[k]!;
      p.age += dt;
      const life = p.age / p.life;
      if (life >= 1) {
        this.group.remove(p.mesh);
        p.mat.dispose();
        this.puffs.splice(k, 1);
        continue;
      }
      p.vel.y *= 1 - dt * 0.25;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.multiplyScalar(1 + p.grow * dt);
      p.mat.opacity = p.maxOpacity * Math.min(1, life * 6) * (1 - life);
      p.mat.emissiveIntensity *= 1 - dt * 1.2;
    }

    for (let k = this.splats.length - 1; k >= 0; k -= 1) {
      const s = this.splats[k]!;
      s.age += dt;
      if (s.age >= 1.6) {
        this.group.remove(s.mesh);
        s.mat.dispose();
        this.splats.splice(k, 1);
        continue;
      }
      s.mat.opacity = 0.9 * (1 - s.age / 1.6);
    }
  }
}

// ---------------------------------------------------------------------------

const SPAWN_DELAY: Partial<Record<StadiumTheme, [number, number]>> = {
  ice_water: [10, 18],
  sky_cloud: [6, 12],
  earth_ground: [6, 11],
  grass_jungle: [7, 13],
};

export class AmbientLife {
  readonly root = new THREE.Group();
  private readonly jungleBackdrop = buildJungleBackdrop();
  private readonly volcano = new VolcanoBackdrop();
  private readonly actors: Actor[] = [];
  private theme: StadiumTheme | null = null;
  private spawnTimer = 0;

  constructor() {
    this.root.add(this.jungleBackdrop, this.volcano.group);
    // The light stays in the scene (at zero intensity off-theme) so switching
    // stadiums never changes the light count and forces shader recompiles.
    this.root.add(this.volcano.light);
    this.jungleBackdrop.visible = false;
    this.volcano.setActive(false);
  }

  setTheme(theme: StadiumTheme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    for (const a of this.actors) this.root.remove(a.obj);
    this.actors.length = 0;
    this.jungleBackdrop.visible = theme === 'grass_jungle';
    this.volcano.setActive(theme === 'fire_volcano');
    // First visitor shows up soon after arriving in a stadium.
    this.spawnTimer = rand(1.5, 3.5);
  }

  /** Spawn the current stadium's visitors right away (used by the tune drawer / debugging). */
  spawnNow(): void {
    this.spawn();
  }

  private spawn(): void {
    let batch: Actor[] = [];
    switch (this.theme) {
      case 'ice_water':
        batch = spawnPenguins();
        break;
      case 'sky_cloud':
        batch = [new Flock()];
        break;
      case 'earth_ground':
        batch = spawnBats();
        break;
      case 'grass_jungle':
        batch = spawnMonkeys();
        break;
      default:
        return;
    }
    for (const a of batch) {
      this.actors.push(a);
      this.root.add(a.obj);
    }
  }

  update(rawDt: number): void {
    const dt = Math.min(rawDt, 0.1);
    if (dt <= 0 || !this.theme) return;
    const delay = SPAWN_DELAY[this.theme];
    if (delay) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        // Keep the background calm: at most a couple of groups at once.
        if (this.actors.length < 12) this.spawn();
        this.spawnTimer = rand(delay[0], delay[1]);
      }
    }
    for (let k = this.actors.length - 1; k >= 0; k -= 1) {
      const a = this.actors[k]!;
      if (!a.update(dt)) {
        this.root.remove(a.obj);
        this.actors.splice(k, 1);
      }
    }
    this.volcano.update(dt);
  }
}
