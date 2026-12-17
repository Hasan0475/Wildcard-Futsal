import * as THREE from 'three';
import { PITCH } from '../sim/constants.ts';
import type { ActiveWeatherState } from '../sim/types.ts';

function createEarthquakeCracksTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Deterministic pseudo-random helper for crisp jagged branching cracks
  let s = 918273;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const drawCrackBranch = (
    sx: number,
    sy: number,
    angle: number,
    steps: number,
    stepLen: number,
    width: number,
    depth: number,
  ) => {
    let x = sx;
    let y = sy;
    let a = angle;
    const pts: Array<{ x: number; y: number }> = [{ x, y }];

    for (let i = 0; i < steps; i += 1) {
      a += (rand() - 0.5) * 0.72;
      const len = stepLen * (0.65 + rand() * 0.7);
      x += Math.cos(a) * len;
      y += Math.sin(a) * len;
      pts.push({ x, y });

      // Occasional thin offshoot hairline crack
      if (depth < 2 && i > 1 && i < steps - 1 && rand() < 0.34) {
        const forkAngle = a + (rand() < 0.5 ? 1 : -1) * (0.55 + rand() * 0.55);
        drawCrackBranch(
          x,
          y,
          forkAngle,
          Math.max(3, Math.floor(steps * 0.5)),
          stepLen * 0.78,
          Math.max(1.2, width * 0.58),
          depth + 1,
        );
      }
    }

    // Subtle sunlit sandstone bevel highlight next to the fissure
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 224, 178, 0.32)';
    ctx.lineWidth = width + 2.2;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x + 1.5, p.y + 1.5);
      else ctx.lineTo(p.x + 1.5, p.y + 1.5);
    });
    ctx.stroke();

    // Crisp dark jagged fissure core (thin enough to look realistic underfoot)
    ctx.strokeStyle = 'rgba(28, 14, 7, 0.92)';
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
  };

  // Scatter 11 realistic fracture webs across the futsal floor
  const origins: [number, number][] = [
    [180, 120],
    [340, 360],
    [510, 210],
    [690, 140],
    [820, 350],
    [240, 260],
    [450, 410],
    [620, 310],
    [770, 190],
    [130, 390],
    [890, 130],
  ];
  for (const [ox, oy] of origins) {
    const arms = 2 + Math.floor(rand() * 2);
    for (let k = 0; k < arms; k += 1) {
      const ang = (k / arms) * Math.PI * 2 + rand() * 1.4;
      drawCrackBranch(ox, oy, ang, 7 + Math.floor(rand() * 5), 22, 3.2 + rand() * 1.4, 0);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export interface WeatherRenderOutput {
  earthquakeShake: number;
  acidRainOpacity: number;
  skyFogOpacity: number;
  fogOverride: { color: number; near: number; far: number } | null;
}

const RAIN_COUNT = 720;
const DUST_COUNT = 90;
const FOG_BANKS = 22;
const MAX_FIREBALLS = 8;
const MAX_LAVA_ZONES = 8;
const BURST_PARTICLES = 18;

interface HazardBurst {
  kind: 'splash' | 'burn';
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  drops: Array<{ mesh: THREE.Mesh; vx: number; vy: number; vz: number }>;
  elapsed: number;
  duration: number;
}

/**
 * Renders all 5 Weather Card arena hazards in 3D:
 * - Jungle: heavy neon-purple acid rain + purple haze
 * - Volcano: erupting background volcano cone, arcing fireballs, neon-orange lava pools
 * - Ice: irregular jagged polygon lake cracks showing deep icy water underneath
 * - Earth: violent earthquake camera tremor + rising canyon dust bursts
 * - Sky: thick blinding white cloud fog banks & tight visibility fog
 */
export class WeatherVisuals {
  public readonly root = new THREE.Group();

  // 1) Acid Rain (Jungle)
  private readonly rainLines: THREE.LineSegments;
  private readonly rainPos: Float32Array;

  // 2) Volcano Eruption (Volcano)
  private readonly volcanoGroup = new THREE.Group();
  private readonly fireballPool: Array<{
    group: THREE.Group;
    ball: THREE.Mesh;
    halo: THREE.Mesh;
    reticle: THREE.Mesh;
  }> = [];
  private readonly lavaPool: Array<{
    group: THREE.Group;
    disc: THREE.Mesh;
    discMat: THREE.MeshBasicMaterial;
    ring: THREE.Mesh;
    ringMat: THREE.MeshBasicMaterial;
  }> = [];

  // 3) Ice Lake Cracks (Ice)
  private readonly cracksGroup = new THREE.Group();
  private builtCrackSignature = '';

  // 4) Earthquake Dust & Purely Visual Floor Cracks (Earth)
  private readonly dustPoints: THREE.Points;
  private readonly dustPos: Float32Array;
  private readonly quakeCracksMesh: THREE.Mesh;
  private readonly quakeCracksMat: THREE.MeshBasicMaterial;
  private quakeCrackFade = 0;

  // 5) Sky Cloud Fog Banks (Sky)
  private readonly fogGroup = new THREE.Group();
  private readonly fogBanks: THREE.Mesh[] = [];

  // 6) One-shot 3D Water Splash & Lava Burn bursts when a ball falls in / incinerates
  private readonly bursts: HazardBurst[] = [];

  constructor() {
    // --- 1) Acid Rain ---
    this.rainPos = new Float32Array(RAIN_COUNT * 6);
    for (let i = 0; i < RAIN_COUNT; i += 1) {
      const x = (((i * 73) % 100) / 100 - 0.5) * 30;
      const y = (((i * 41) % 100) / 100) * 14 + 0.5;
      const z = (((i * 59) % 100) / 100 - 0.5) * 20;
      this.setRainSegment(i, x, y, z);
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rainLines = new THREE.LineSegments(
      rainGeo,
      new THREE.LineBasicMaterial({
        color: 0xd8b4fe,
        transparent: true,
        opacity: 0.88,
      }),
    );
    this.rainLines.visible = false;
    this.root.add(this.rainLines);

    // --- 2) Volcano Eruption ---
    // Dramatic background volcano range behind far wall
    const mountainMat = new THREE.MeshStandardMaterial({ color: 0x241210, roughness: 0.95 });
    const craterMat = new THREE.MeshBasicMaterial({ color: 0xff5a00 });
    const peaks: [number, number, number, number][] = [
      [0, -15.5, 6.8, 8.5],
      [-9.5, -14.8, 4.6, 5.8],
      [9.5, -14.8, 4.6, 5.8],
    ];
    for (const [px, pz, rad, h] of peaks) {
      const mountain = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 9), mountainMat);
      mountain.position.set(px, h * 0.45, pz);
      this.volcanoGroup.add(mountain);

      const craterGlow = new THREE.Mesh(new THREE.CircleGeometry(rad * 0.26, 16), craterMat);
      craterGlow.rotation.x = -Math.PI / 2;
      craterGlow.position.set(px, h * 0.95 + 0.04, pz);
      this.volcanoGroup.add(craterGlow);
    }
    this.volcanoGroup.visible = false;
    this.root.add(this.volcanoGroup);

    const fbGeo = new THREE.SphereGeometry(0.42, 14, 10);
    const fbMat = new THREE.MeshBasicMaterial({ color: 0xff5500 });
    const haloGeo = new THREE.SphereGeometry(0.68, 12, 8);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffb703,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const reticleGeo = new THREE.RingGeometry(0.85, 1.3, 28);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0xff7700,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < MAX_FIREBALLS; i += 1) {
      const group = new THREE.Group();
      const ball = new THREE.Mesh(fbGeo, fbMat);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      const reticle = new THREE.Mesh(reticleGeo, reticleMat);
      reticle.rotation.x = -Math.PI / 2;
      reticle.position.y = 0.03;
      group.add(ball, halo, reticle);
      group.visible = false;
      this.root.add(group);
      this.fireballPool.push({ group, ball, halo, reticle });
    }

    const lavaDiscGeo = new THREE.CircleGeometry(1, 28);
    const lavaRingGeo = new THREE.RingGeometry(0.82, 1.05, 32);
    for (let i = 0; i < MAX_LAVA_ZONES; i += 1) {
      const group = new THREE.Group();
      const discMat = new THREE.MeshBasicMaterial({
        color: 0xff5e00,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const disc = new THREE.Mesh(lavaDiscGeo, discMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.022;

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffb703,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(lavaRingGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.028;

      group.add(disc, ring);
      group.visible = false;
      this.root.add(group);
      this.lavaPool.push({ group, disc, discMat, ring, ringMat });
    }

    // --- 3) Ice Lake Cracks ---
    this.root.add(this.cracksGroup);

    // --- 4) Earthquake Dust ---
    this.dustPos = new Float32Array(DUST_COUNT * 3);
    for (let i = 0; i < DUST_COUNT; i += 1) {
      this.dustPos[i * 3] = (((i * 83) % 100) / 100 - 0.5) * 24;
      this.dustPos[i * 3 + 1] = (((i * 29) % 100) / 100) * 3.5;
      this.dustPos[i * 3 + 2] = (((i * 67) % 100) / 100 - 0.5) * 14;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0xe6b87d,
        size: 0.34,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    this.dustPoints.visible = false;
    this.root.add(this.dustPoints);

    // Thin purely visual branching floor cracks during Earthquake
    this.quakeCracksMat = new THREE.MeshBasicMaterial({
      map: createEarthquakeCracksTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.quakeCracksMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PITCH.LENGTH - 0.4, PITCH.WIDTH - 0.4),
      this.quakeCracksMat,
    );
    this.quakeCracksMesh.rotation.x = -Math.PI / 2;
    this.quakeCracksMesh.position.y = 0.019;
    this.quakeCracksMesh.visible = false;
    this.root.add(this.quakeCracksMesh);

    // --- 5) Sky Cloud Fog Banks (layered drifting clouds) ---
    const bankGeo = new THREE.SphereGeometry(2.5, 12, 8);
    for (let i = 0; i < FOG_BANKS; i += 1) {
      const bankMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xf5fbff : 0xe4f2ff,
        transparent: true,
        opacity: 0.28 + (i % 3) * 0.06,
        depthWrite: false,
      });
      const m = new THREE.Mesh(bankGeo, bankMat);
      m.scale.set(1.7 + (i % 3) * 0.55, 0.36 + (i % 2) * 0.14, 1.15 + (i % 3) * 0.35);
      m.position.set(
        (((i * 67) % 100) / 100 - 0.5) * 28,
        0.95 + (i % 4) * 0.75,
        (((i * 43) % 100) / 100 - 0.5) * 16,
      );
      this.fogBanks.push(m);
      this.fogGroup.add(m);
    }
    this.fogGroup.visible = false;
    this.root.add(this.fogGroup);
  }

  public spawnBallBurst(kind: 'splash' | 'burn', x: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0.04, z);

    const ringColor = kind === 'splash' ? 0x7ce8ff : 0xff6b00;
    const ringMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.42, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);

    const dropGeo = new THREE.SphereGeometry(kind === 'splash' ? 0.1 : 0.12, 8, 6);
    const drops: HazardBurst['drops'] = [];
    for (let i = 0; i < BURST_PARTICLES; i += 1) {
      const ang = (i / BURST_PARTICLES) * Math.PI * 2 + (i % 3) * 0.21;
      const spd = (kind === 'splash' ? 2.4 : 2.8) + (i % 4) * 0.65;
      const vy = (kind === 'splash' ? 4.4 : 3.6) + (i % 3) * 1.15;
      const dropColor =
        kind === 'splash'
          ? i % 2 === 0
            ? 0x9bf0ff
            : 0xffffff
          : i % 3 === 0
            ? 0xffe066
            : i % 3 === 1
              ? 0xff5500
              : 0xff1e00;
      const mat = new THREE.MeshBasicMaterial({
        color: dropColor,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(dropGeo, mat);
      mesh.position.set(0, 0.08, 0);
      group.add(mesh);
      drops.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy,
        vz: Math.sin(ang) * spd,
      });
    }

    this.root.add(group);
    this.bursts.push({
      kind,
      group,
      ring,
      ringMat,
      drops,
      elapsed: 0,
      duration: 0.78,
    });
  }

  public sync(
    weather: ActiveWeatherState | null,
    dt: number,
    simTime: number,
  ): WeatherRenderOutput {
    const out: WeatherRenderOutput = {
      earthquakeShake: 0,
      acidRainOpacity: 0,
      skyFogOpacity: 0,
      fogOverride: null,
    };

    const kind = weather?.type ?? null;

    // 1) Heavy Acid Rain
    const isRain = kind === 'acid_rain';
    this.rainLines.visible = isRain;
    if (isRain) {
      const posAttr = this.rainLines.geometry.getAttribute(
        'position',
      ) as THREE.BufferAttribute;
      for (let i = 0; i < RAIN_COUNT; i += 1) {
        let x = this.rainPos[i * 6] - 5.2 * dt;
        let y = this.rainPos[i * 6 + 1] - 29.0 * dt;
        const z = this.rainPos[i * 6 + 2];
        if (y < 0.05) {
          y = 14.8;
          x = (((i * 73 + Math.floor(simTime * 29)) % 100) / 100 - 0.5) * 34;
        }
        this.setRainSegment(i, x, y, z);
      }
      posAttr.needsUpdate = true;
      out.acidRainOpacity = 0.78;
      out.fogOverride = { color: 0x3b135c, near: 7.5, far: 26.5 };
    }

    // 2) Volcano Eruption (background volcano + fireballs + neon orange lava circles)
    const isVolcano = kind === 'volcano_eruption';
    this.volcanoGroup.visible = isVolcano;
    const fireballs = weather?.fireballs ?? [];
    for (let i = 0; i < this.fireballPool.length; i += 1) {
      const slot = this.fireballPool[i]!;
      const fb = fireballs[i];
      if (!fb || !isVolcano) {
        slot.group.visible = false;
        continue;
      }
      slot.group.visible = true;
      slot.ball.position.set(fb.pos.x, fb.pos.y, fb.pos.z);
      slot.halo.position.set(fb.pos.x, fb.pos.y, fb.pos.z);
      const pulse = 1 + Math.sin(simTime * 22 + fb.id) * 0.22;
      slot.halo.scale.setScalar(pulse);
      slot.reticle.position.set(fb.targetPos.x, 0.03, fb.targetPos.z);
      const u = Math.min(1, fb.elapsed / Math.max(0.1, fb.flightDuration));
      slot.reticle.scale.setScalar((0.5 + 0.5 * u) * fb.impactRadius);
    }

    const lavaZones = weather?.lavaZones ?? [];
    for (let i = 0; i < this.lavaPool.length; i += 1) {
      const slot = this.lavaPool[i]!;
      const zone = lavaZones[i];
      if (!zone || !isVolcano) {
        slot.group.visible = false;
        continue;
      }
      slot.group.visible = true;
      slot.group.position.set(zone.x, 0, zone.z);
      const fade = Math.min(1, zone.remaining / 1.2);
      const pulse = 1 + Math.sin(simTime * 11 + zone.id) * 0.05;
      slot.disc.scale.setScalar(zone.radius * pulse);
      slot.ring.scale.setScalar(zone.radius * (1.02 + Math.sin(simTime * 9 + zone.id) * 0.06));
      slot.discMat.opacity = 0.72 * fade;
      slot.ringMat.opacity = 0.96 * fade;
    }

    // 3) Ice Lake Cracks (irregular polygons revealing dark water underneath)
    const isIceCracks = kind === 'ice_cracks';
    const cracks = isIceCracks ? (weather?.iceCracks ?? []) : [];
    const sig = cracks.map((c) => c.id).join(',');
    if (sig !== this.builtCrackSignature) {
      this.rebuildIceCracks(cracks);
      this.builtCrackSignature = sig;
    }
    this.cracksGroup.visible = isIceCracks && cracks.length > 0;
    if (this.cracksGroup.visible) {
      // Subtle icy water shimmer
      this.cracksGroup.children.forEach((child, idx) => {
        const water = child.getObjectByName('water-fill') as THREE.Mesh | undefined;
        if (water) {
          const mat = water.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = 0.25 + 0.14 * Math.sin(simTime * 4.5 + idx);
        }
      });
    }

    // 4) Earthquake (violent shaking + dust + purely visual thin floor cracks)
    const isQuake = kind === 'earthquake';
    this.dustPoints.visible = isQuake;
    if (isQuake) {
      const posAttr = this.dustPoints.geometry.getAttribute(
        'position',
      ) as THREE.BufferAttribute;
      for (let i = 0; i < DUST_COUNT; i += 1) {
        let y = this.dustPos[i * 3 + 1] + 3.4 * dt;
        if (y > 4.0) y = 0.05;
        this.dustPos[i * 3 + 1] = y;
      }
      posAttr.needsUpdate = true;

      // Rapidly fracture open at start, fade smoothly in final 1.2s
      const endFade = Math.min(1, (weather?.remaining ?? 0) / 1.2);
      this.quakeCrackFade = Math.min(1, this.quakeCrackFade + dt * 2.2);
      this.quakeCracksMesh.visible = true;
      this.quakeCracksMat.opacity = 0.92 * this.quakeCrackFade * endFade;

      // More violent continuous tremor + sharp seismic aftershock jolts
      const pulseA = Math.sin(simTime * 11.5);
      const pulseB = Math.sin(simTime * 19.3);
      const jolt = pulseA > 0.55 || pulseB > 0.72 ? 0.55 : 0;
      out.earthquakeShake = 0.95 + jolt;
    } else {
      this.quakeCrackFade = Math.max(0, this.quakeCrackFade - dt * 2.5);
      this.quakeCracksMat.opacity = 0.92 * this.quakeCrackFade;
      this.quakeCracksMesh.visible = this.quakeCrackFade > 0.01;
    }

    // 5) Sky Cloud Fog (moving clouds & slightly clearer visibility)
    const isFog = kind === 'sky_fog';
    this.fogGroup.visible = isFog;
    if (isFog) {
      this.fogBanks.forEach((bank, idx) => {
        const speedX = (idx % 2 === 0 ? 2.4 : -1.9) * (0.85 + (idx % 3) * 0.25);
        bank.position.x += speedX * dt;
        bank.position.z += Math.sin(simTime * 0.7 + idx * 1.1) * 0.65 * dt;
        bank.position.y = 1.0 + (idx % 4) * 0.72 + Math.sin(simTime * 1.2 + idx) * 0.22;
        if (bank.position.x > 16) bank.position.x = -16;
        if (bank.position.x < -16) bank.position.x = 16;
      });
      out.skyFogOpacity = 0.46;
      out.fogOverride = { color: 0xe6f2ff, near: 7.5, far: 28.5 };
    }

    // 6) Advance one-shot splash / burn bursts
    this.updateBursts(dt);

    return out;
  }

  private updateBursts(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i -= 1) {
      const b = this.bursts[i]!;
      b.elapsed += dt;
      const t = Math.min(1, b.elapsed / b.duration);
      const fade = Math.max(0, 1 - t);

      b.ring.scale.setScalar(1 + t * 3.8);
      b.ringMat.opacity = fade * 0.9;

      const grav = b.kind === 'splash' ? 14.5 : 4.2;
      for (const d of b.drops) {
        d.vy -= grav * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y = Math.max(0.02, d.mesh.position.y + d.vy * dt);
        d.mesh.position.z += d.vz * dt;
        d.mesh.scale.setScalar(0.35 + fade * 0.85);
        (d.mesh.material as THREE.MeshBasicMaterial).opacity = fade;
      }

      if (b.elapsed >= b.duration) {
        this.root.remove(b.group);
        b.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            const m = obj.material;
            if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
            else m.dispose();
          }
        });
        this.bursts.splice(i, 1);
      }
    }
  }

  private setRainSegment(i: number, x: number, y: number, z: number): void {
    const o = i * 6;
    this.rainPos[o] = x;
    this.rainPos[o + 1] = y;
    this.rainPos[o + 2] = z;
    this.rainPos[o + 3] = x + 0.28;
    this.rainPos[o + 4] = y + 1.55;
    this.rainPos[o + 5] = z;
  }

  private rebuildIceCracks(
    cracks: readonly { id: number; vertices: { x: number; z: number }[] }[],
  ): void {
    while (this.cracksGroup.children.length > 0) {
      const child = this.cracksGroup.children.pop()!;
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          const m = obj.material;
          if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
          else m.dispose();
        }
      });
    }

    for (const crack of cracks) {
      if (crack.vertices.length < 3) continue;
      const g = new THREE.Group();

      // Build THREE.Shape in XY plane where shape.y = -world.z so rotateX(-PI/2) maps (x, y, 0) -> (x, 0, -y) = (x, 0, z)!
      const shape = new THREE.Shape();
      crack.vertices.forEach((v, idx) => {
        if (idx === 0) shape.moveTo(v.x, -v.z);
        else shape.lineTo(v.x, -v.z);
      });
      shape.closePath();

      // Deep freezing lake water fill inside the cracked ice hole
      const waterMesh = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshStandardMaterial({
          color: 0x052847,
          emissive: 0x0c5f8a,
          emissiveIntensity: 0.32,
          roughness: 0.12,
          metalness: 0.35,
        }),
      );
      waterMesh.name = 'water-fill';
      waterMesh.rotation.x = -Math.PI / 2;
      waterMesh.position.y = 0.022;
      g.add(waterMesh);

      // Jagged frosted ice border line around the crack
      const borderPts = crack.vertices.map((v) => new THREE.Vector3(v.x, 0.032, v.z));
      const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
      const borderLoop = new THREE.LineLoop(
        borderGeo,
        new THREE.LineBasicMaterial({ color: 0xdff9ff }),
      );
      g.add(borderLoop);

      // Subtle inner fracture shimmer line
      const cx = crack.vertices.reduce((s, v) => s + v.x, 0) / crack.vertices.length;
      const cz = crack.vertices.reduce((s, v) => s + v.z, 0) / crack.vertices.length;
      const innerPts = crack.vertices.map(
        (v) => new THREE.Vector3(cx + (v.x - cx) * 0.72, 0.028, cz + (v.z - cz) * 0.72),
      );
      const innerLoop = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(innerPts),
        new THREE.LineBasicMaterial({
          color: 0x38d9f5,
          transparent: true,
          opacity: 0.7,
        }),
      );
      g.add(innerLoop);

      this.cracksGroup.add(g);
    }
  }
}
