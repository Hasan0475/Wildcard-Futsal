import * as THREE from 'three';
import { isPerfectRelease, SHOT } from '../sim/constants.ts';
import type { HumanSlot, KeeperState, PlayerState, StadiumTheme, TeamId } from '../sim/types.ts';

/** Goalkeeper kits contrast with both outfield teams. */
const KEEPER_KIT: Record<TeamId, { jersey: number; glove: number }> = {
  blue: { jersey: 0xa3e635, glove: 0xf8fafc },
  red: { jersey: 0xf59e0b, glove: 0xf8fafc },
};

export interface PlayerAuraFlags {
  invincible: boolean;
  turbo: boolean;
  frozen: boolean;
  homingReady: boolean;
  burning: boolean;
}

type GenderKind = 'masculine' | 'feminine';
type HairStyleKind =
  | 'short_crop'
  | 'mohawk'
  | 'afro'
  | 'ponytail'
  | 'twin_buns'
  | 'spiky';

interface OutfitPalette {
  trimHex: number;
  shortsTintHex: number;
  sockHex: number;
  bootHex: number;
  sleeveIsLong: boolean;
  stripeColor: string;
  collarColor: string;
}

const SKIN_TONES = [
  0xf8d5b8,
  0xe8b892,
  0xd19a6e,
  0xa86e44,
  0x7d4a2b,
  0x522f1c,
] as const;

const HAIR_COLORS = [
  0x181820,
  0x3b2517,
  0x6e421e,
  0xd4a24e,
  0x96321f,
  0x2c1f30,
] as const;

const MASC_HAIRS: readonly HairStyleKind[] = [
  'short_crop',
  'mohawk',
  'afro',
  'spiky',
];
const FEM_HAIRS: readonly HairStyleKind[] = [
  'ponytail',
  'twin_buns',
  'afro',
  'short_crop',
];

const OUTFITS: Record<StadiumTheme, OutfitPalette> = {
  grass_jungle: {
    trimHex: 0x34d399,
    shortsTintHex: 0x0f2d1e,
    sockHex: 0xecfdf5,
    bootHex: 0x22c55e,
    sleeveIsLong: false,
    stripeColor: 'rgba(110, 231, 183, 0.38)',
    collarColor: '#fbbf24',
  },
  fire_volcano: {
    trimHex: 0xff6b1a,
    shortsTintHex: 0x1c1212,
    sockHex: 0x261614,
    bootHex: 0xff5500,
    sleeveIsLong: false,
    stripeColor: 'rgba(255, 120, 30, 0.45)',
    collarColor: '#ff7b00',
  },
  ice_water: {
    trimHex: 0x7ce8ff,
    shortsTintHex: 0x102d47,
    sockHex: 0xe0f7ff,
    bootHex: 0x93e9ff,
    sleeveIsLong: true,
    stripeColor: 'rgba(186, 244, 255, 0.44)',
    collarColor: '#a5f3fc',
  },
  earth_ground: {
    trimHex: 0xe6a14c,
    shortsTintHex: 0x3b2414,
    sockHex: 0xf7e3c3,
    bootHex: 0xc96f2d,
    sleeveIsLong: false,
    stripeColor: 'rgba(245, 200, 130, 0.42)',
    collarColor: '#f59e0b',
  },
  sky_cloud: {
    trimHex: 0xffd166,
    shortsTintHex: 0xe8f3ff,
    sockHex: 0xffffff,
    bootHex: 0xffd166,
    sleeveIsLong: false,
    stripeColor: 'rgba(255, 235, 165, 0.5)',
    collarColor: '#ffe066',
  },
  mystic: {
    trimHex: 0xc58bff,
    shortsTintHex: 0x120c24,
    sockHex: 0x1a1233,
    bootHex: 0xffe066,
    sleeveIsLong: true,
    stripeColor: 'rgba(255, 230, 120, 0.75)',
    collarColor: '#c58bff',
  },
};

function createSeededRand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createJerseyTexture(
  num: number,
  team: TeamId,
  theme: StadiumTheme,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const outfit = OUTFITS[theme];

  // Clear Blue vs Red base kit color
  ctx.fillStyle = team === 'blue' ? '#1f7aed' : '#e63946';
  ctx.fillRect(0, 0, 128, 128);

  // Theme-unique jersey pattern
  ctx.fillStyle = outfit.stripeColor;
  if (theme === 'grass_jungle') {
    // Diagonal jungle leaf chevrons
    for (let y = 0; y < 128; y += 26) {
      ctx.beginPath();
      ctx.moveTo(0, y + 14);
      ctx.lineTo(64, y);
      ctx.lineTo(128, y + 14);
      ctx.lineTo(128, y + 22);
      ctx.lineTo(64, y + 8);
      ctx.lineTo(0, y + 22);
      ctx.closePath();
      ctx.fill();
    }
  } else if (theme === 'fire_volcano') {
    // Rising volcanic flame zig-zags from hem
    ctx.beginPath();
    ctx.moveTo(0, 128);
    for (let x = 0; x <= 128; x += 16) {
      ctx.lineTo(x, x % 32 === 0 ? 78 : 104);
    }
    ctx.lineTo(128, 128);
    ctx.closePath();
    ctx.fill();
  } else if (theme === 'ice_water') {
    // Crisp frost crystal diamond bands
    for (let x = 16; x < 128; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 12);
      ctx.lineTo(x + 12, 30);
      ctx.lineTo(x, 48);
      ctx.lineTo(x - 12, 30);
      ctx.closePath();
      ctx.fill();
    }
  } else if (theme === 'earth_ground') {
    // Canyon horizontal sandstone bands
    ctx.fillRect(0, 22, 128, 10);
    ctx.fillRect(0, 96, 128, 14);
  } else if (theme === 'mystic') {
    // Scattered golden stars
    const star = (cx: number, cy: number, r: number): void => {
      ctx.beginPath();
      for (let k = 0; k < 10; k += 1) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const rr = k % 2 === 0 ? r : r * 0.45;
        ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
    };
    for (const [sx, sy, sr] of [[22, 30, 9], [100, 24, 7], [64, 58, 6], [18, 96, 6], [108, 92, 9], [62, 112, 5]] as const) {
      star(sx, sy, sr);
    }
  } else if (theme === 'sky_cloud') {
    // Celestial gold wing sash
    ctx.beginPath();
    ctx.moveTo(0, 18);
    ctx.lineTo(128, 98);
    ctx.lineTo(128, 118);
    ctx.lineTo(0, 38);
    ctx.closePath();
    ctx.fill();
  }

  // Collar accent trim
  ctx.fillStyle = outfit.collarColor;
  ctx.fillRect(0, 0, 128, 11);

  if (num === 99) {
    ctx.fillStyle = 'rgba(255, 224, 102, 0.35)';
    ctx.fillRect(0, 14, 128, 10);
  }

  // Crisp jersey number
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(10, 16, 25, 0.55)';
  ctx.lineWidth = 4;
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText(String(num), 64, 72);
  ctx.fillText(String(num), 64, 72);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOverheadBadge(label: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(64, 88);
  ctx.lineTo(42, 54);
  ctx.lineTo(86, 54);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(10, 16, 25, 0.85)';
  ctx.beginPath();
  ctx.roundRect(22, 12, 84, 36, 10);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 30);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.95, 0.72, 1);
  sprite.position.y = 2.32;
  sprite.renderOrder = 20;
  return sprite;
}

function buildHairMesh(
  style: HairStyleKind,
  mat: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();
  const baseCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.232, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    mat,
  );
  baseCap.position.y = 0.02;
  g.add(baseCap);

  if (style === 'mohawk') {
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, 0.09), mat);
    crest.position.set(-0.02, 0.24, 0);
    g.add(crest);
  } else if (style === 'afro') {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.285, 14, 12), mat);
    puff.position.set(-0.03, 0.09, 0);
    g.add(puff);
  } else if (style === 'ponytail') {
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.24, 6, 8), mat);
    tail.position.set(-0.24, -0.02, 0);
    tail.rotation.z = -0.62;
    g.add(tail);
  } else if (style === 'twin_buns') {
    for (const zSign of [-1, 1]) {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), mat);
      bun.position.set(-0.08, 0.19, zSign * 0.19);
      g.add(bun);
    }
  } else if (style === 'spiky') {
    for (let i = 0; i < 4; i += 1) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.18, 6), mat);
      spike.position.set(-0.1 + i * 0.08, 0.24, (i % 2 === 0 ? 1 : -1) * 0.05);
      spike.rotation.z = -0.25 + i * 0.15;
      g.add(spike);
    }
  }

  return g;
}

export class PlayerVisual {
  public readonly root = new THREE.Group();
  private readonly team: TeamId;
  private readonly isExtra: boolean;
  private readonly isKeeper: boolean;
  private readonly handMeshes: THREE.Mesh[] = [];

  private readonly bodyPivot = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private hairGroup: THREE.Group;

  private readonly torsoMesh: THREE.Mesh;
  private readonly shouldersMesh: THREE.Mesh;
  private readonly collarMesh: THREE.Mesh;
  private readonly leftSleeveMesh: THREE.Mesh;
  private readonly rightSleeveMesh: THREE.Mesh;
  private readonly leftForearmMesh: THREE.Mesh;
  private readonly rightForearmMesh: THREE.Mesh;

  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial;
  private readonly torsoMat: THREE.MeshStandardMaterial;
  private readonly jerseySolidMat: THREE.MeshStandardMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;
  private readonly shortsMat: THREE.MeshStandardMaterial;
  private readonly sockMat: THREE.MeshStandardMaterial;
  private readonly bootMat: THREE.MeshStandardMaterial;
  private readonly jerseyTextures: Record<StadiumTheme, THREE.CanvasTexture>;

  private readonly activeRing: THREE.Mesh;
  private readonly activeRingMat: THREE.MeshBasicMaterial;
  private readonly passTargetRing: THREE.Mesh;
  private readonly chargeArc: THREE.Mesh;
  private readonly chargeArcMat: THREE.MeshBasicMaterial;
  private readonly p1Badge: THREE.Sprite;
  private readonly p2Badge: THREE.Sprite;
  private readonly extraBadge: THREE.Sprite | null;
  private readonly directionArrow: THREE.Mesh;
  private readonly shieldSphere: THREE.Mesh;
  private readonly shieldMat: THREE.MeshBasicMaterial;
  private readonly auraRing: THREE.Mesh;
  private readonly auraRingMat: THREE.MeshBasicMaterial;

  private lastChargeBucket = -1;

  constructor(team: TeamId, jerseyNumber: number, isExtra = false, initialSeed = 101, isKeeper = false) {
    this.team = team;
    this.isExtra = isExtra;
    this.isKeeper = isKeeper;
    const primaryHex = team === 'blue' ? 0x1f7aed : 0xe63946;

    // Pre-generate all 5 stadium outfit jersey textures for instant zero-hitch switching
    this.jerseyTextures = {
      grass_jungle: createJerseyTexture(jerseyNumber, team, 'grass_jungle'),
      fire_volcano: createJerseyTexture(jerseyNumber, team, 'fire_volcano'),
      ice_water: createJerseyTexture(jerseyNumber, team, 'ice_water'),
      earth_ground: createJerseyTexture(jerseyNumber, team, 'earth_ground'),
      sky_cloud: createJerseyTexture(jerseyNumber, team, 'sky_cloud'),
      mystic: createJerseyTexture(jerseyNumber, team, 'mystic'),
    };

    // Ground contact shadow
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.48, 20),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.016;
    this.root.add(shadow);

    this.activeRingMat = new THREE.MeshBasicMaterial({
      color: primaryHex,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    this.activeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.62, 32),
      this.activeRingMat,
    );
    this.activeRing.rotation.x = -Math.PI / 2;
    this.activeRing.position.y = 0.022;
    this.root.add(this.activeRing);

    this.auraRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.auraRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1.08, 32),
      this.auraRingMat,
    );
    this.auraRing.rotation.x = -Math.PI / 2;
    this.auraRing.position.y = 0.028;
    this.auraRing.visible = false;
    this.root.add(this.auraRing);

    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0.84, 0);
    arrowShape.lineTo(0.62, 0.16);
    arrowShape.lineTo(0.62, -0.16);
    arrowShape.closePath();
    this.directionArrow = new THREE.Mesh(
      new THREE.ShapeGeometry(arrowShape),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.directionArrow.rotation.x = -Math.PI / 2;
    this.directionArrow.position.y = 0.024;
    this.root.add(this.directionArrow);

    this.passTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.66, 0.76, 28),
      new THREE.MeshBasicMaterial({
        color: 0x7bed9f,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
    );
    this.passTargetRing.rotation.x = -Math.PI / 2;
    this.passTargetRing.position.y = 0.02;
    this.passTargetRing.visible = false;
    this.root.add(this.passTargetRing);

    this.chargeArcMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.chargeArc = new THREE.Mesh(
      new THREE.RingGeometry(0.66, 0.84, 24, 1, 0, Math.PI * 2),
      this.chargeArcMat,
    );
    this.chargeArc.rotation.x = -Math.PI / 2;
    this.chargeArc.position.y = 0.026;
    this.chargeArc.visible = false;
    this.root.add(this.chargeArc);

    // Character materials
    this.skinMat = new THREE.MeshStandardMaterial({ color: 0xe8b892, roughness: 0.58 });
    this.hairMat = new THREE.MeshStandardMaterial({ color: 0x1e2736, roughness: 0.78 });
    this.torsoMat = new THREE.MeshStandardMaterial({
      map: this.jerseyTextures.grass_jungle,
      roughness: 0.48,
      metalness: 0.08,
    });
    this.jerseySolidMat = new THREE.MeshStandardMaterial({
      color: primaryHex,
      roughness: 0.5,
    });
    this.trimMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      roughness: 0.4,
      metalness: 0.18,
    });
    this.shortsMat = new THREE.MeshStandardMaterial({
      color: team === 'blue' ? 0x16325c : 0x5c1824,
      roughness: 0.65,
    });
    this.sockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    this.bootMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.45 });

    this.root.add(this.bodyPivot);

    // Articulated Legs (hip -> shorts leg -> skin calf -> sock -> boot)
    const buildLeg = (zOffset: number, pivot: THREE.Group) => {
      pivot.position.set(0, 0.58, zOffset);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.1, 0.24, 10), this.shortsMat);
      thigh.position.y = -0.11;
      thigh.castShadow = true;

      const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.075, 0.16, 10), this.skinMat);
      calf.position.y = -0.3;

      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.072, 0.18, 10), this.sockMat);
      sock.position.y = -0.44;

      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.13), this.bootMat);
      boot.position.set(0.04, -0.53, 0);
      boot.castShadow = true;

      pivot.add(thigh, calf, sock, boot);
      this.bodyPivot.add(pivot);
    };
    buildLeg(-0.14, this.leftLegPivot);
    buildLeg(0.14, this.rightLegPivot);

    // Waist/hip shorts block
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.24, 0.2, 14), this.shortsMat);
    pelvis.position.y = 0.6;
    this.bodyPivot.add(pelvis);

    // Torso with themed jersey texture
    this.torsoMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.27, 0.23, 0.56, 16),
      this.torsoMat,
    );
    this.torsoMesh.position.y = 0.94;
    this.torsoMesh.castShadow = true;
    this.bodyPivot.add(this.torsoMesh);

    // Shoulders & themed trim collar
    this.shouldersMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.16, 0.66),
      this.jerseySolidMat,
    );
    this.shouldersMesh.position.y = 1.15;
    this.shouldersMesh.castShadow = true;
    this.bodyPivot.add(this.shouldersMesh);

    this.collarMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.042, 8, 16),
      this.trimMat,
    );
    this.collarMesh.rotation.x = Math.PI / 2;
    this.collarMesh.position.y = 1.24;
    this.bodyPivot.add(this.collarMesh);

    // Articulated Arms (shoulder -> sleeve -> forearm -> hand)
    const buildArm = (zOffset: number, pivot: THREE.Group) => {
      pivot.position.set(0, 1.14, zOffset);
      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.088, 0.078, 0.2, 10),
        this.jerseySolidMat,
      );
      sleeve.position.y = -0.1;
      sleeve.castShadow = true;

      const forearm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.058, 0.24, 10),
        this.skinMat,
      );
      forearm.position.y = -0.3;

      const hand = new THREE.Mesh(new THREE.SphereGeometry(isKeeper ? 0.085 : 0.062, 10, 8), this.skinMat);
      hand.position.y = -0.44;
      this.handMeshes.push(hand);

      pivot.add(sleeve, forearm, hand);
      this.bodyPivot.add(pivot);
      return { sleeve, forearm };
    };
    const leftArmParts = buildArm(-0.37, this.leftArmPivot);
    const rightArmParts = buildArm(0.37, this.rightArmPivot);
    this.leftSleeveMesh = leftArmParts.sleeve;
    this.rightSleeveMesh = rightArmParts.sleeve;
    this.leftForearmMesh = leftArmParts.forearm;
    this.rightForearmMesh = rightArmParts.forearm;

    // Head + subtle facial features facing +X
    this.headGroup.position.y = 1.46;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 14), this.skinMat);
    head.castShadow = true;
    this.headGroup.add(head);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x151922 });
    const eyeGeo = new THREE.SphereGeometry(0.026, 8, 6);
    for (const zSign of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(0.195, 0.025, zSign * 0.072);
      this.headGroup.add(eye);
    }

    this.hairGroup = buildHairMesh('short_crop', this.hairMat);
    this.headGroup.add(this.hairGroup);
    this.bodyPivot.add(this.headGroup);

    // Invincible Shield dome
    this.shieldMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shieldSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.04, 20, 14),
      this.shieldMat,
    );
    this.shieldSphere.position.y = 0.94;
    this.shieldSphere.visible = false;
    this.root.add(this.shieldSphere);

    this.p1Badge = createOverheadBadge('P1', '#ffd166');
    this.p2Badge = createOverheadBadge('P2', '#2ed573');
    this.p1Badge.visible = false;
    this.p2Badge.visible = false;
    this.root.add(this.p1Badge);
    this.root.add(this.p2Badge);

    if (isExtra) {
      this.extraBadge = createOverheadBadge('WILD', '#ff8e3c');
      this.root.add(this.extraBadge);
    } else {
      this.extraBadge = null;
    }

    if (isKeeper) {
      const kit = KEEPER_KIT[team];
      const gloveMat = new THREE.MeshStandardMaterial({ color: kit.glove, roughness: 0.55 });
      for (const hand of this.handMeshes) hand.material = gloveMat;
      this.activeRing.visible = false;
      this.directionArrow.visible = false;
      this.keeperBadge = createOverheadBadge('GK', '#f8fafc');
      this.keeperBadge.position.y = 2.2;
      this.keeperBadge.scale.multiplyScalar(0.7);
      this.root.add(this.keeperBadge);
    }

    this.randomizeAppearance(initialSeed);
    this.applyTheme('grass_jungle');
  }

  private keeperBadge: THREE.Sprite | null = null;

  /** Randomizes gender silhouette, skin tone, hair color, and 3D hairstyle. */
  public randomizeAppearance(seed: number): void {
    const rand = createSeededRand(seed);
    const gender: GenderKind = rand() < 0.5 ? 'masculine' : 'feminine';
    const skin = SKIN_TONES[Math.floor(rand() * SKIN_TONES.length)] ?? SKIN_TONES[0];
    const hairColor = this.isExtra
      ? 0xffd166
      : (HAIR_COLORS[Math.floor(rand() * HAIR_COLORS.length)] ?? HAIR_COLORS[0]);
    const pool = gender === 'feminine' ? FEM_HAIRS : MASC_HAIRS;
    const style = pool[Math.floor(rand() * pool.length)] ?? 'short_crop';

    this.skinMat.color.setHex(skin);
    this.hairMat.color.setHex(hairColor);

    // Subtle gender body silhouette variation
    if (gender === 'feminine') {
      this.shouldersMesh.scale.set(0.92, 0.92, 0.88);
      this.torsoMesh.scale.set(0.94, 1.0, 0.92);
      this.leftArmPivot.position.z = -0.34;
      this.rightArmPivot.position.z = 0.34;
    } else {
      this.shouldersMesh.scale.set(1.04, 1.02, 1.04);
      this.torsoMesh.scale.set(1.02, 1.0, 1.02);
      this.leftArmPivot.position.z = -0.38;
      this.rightArmPivot.position.z = 0.38;
    }

    // Swap 3D hairstyle cleanly
    this.headGroup.remove(this.hairGroup);
    this.hairGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    this.hairGroup = buildHairMesh(style, this.hairMat);
    this.headGroup.add(this.hairGroup);
  }

  /** Switches player outfit (jersey pattern, collar/trim, shorts, sleeves, socks, boots) to match stadium theme. */
  public applyTheme(theme: StadiumTheme): void {
    const outfit = OUTFITS[theme];
    if (this.isKeeper) {
      const kit = KEEPER_KIT[this.team];
      this.torsoMat.map = null;
      this.torsoMat.color.setHex(kit.jersey);
      this.jerseySolidMat.color.setHex(kit.jersey);
    } else {
      this.torsoMat.map = this.jerseyTextures[theme];
    }
    this.torsoMat.needsUpdate = true;

    this.trimMat.color.setHex(outfit.trimHex);
    this.sockMat.color.setHex(outfit.sockHex);
    this.bootMat.color.setHex(outfit.bootHex);

    // Blend team shorts tone slightly with theme shorts palette so Blue vs Red remains crisp
    const baseShorts = new THREE.Color(this.team === 'blue' ? 0x16325c : 0x5c1824);
    const themeShorts = new THREE.Color(outfit.shortsTintHex);
    this.shortsMat.color.copy(baseShorts).lerp(themeShorts, 0.45);

    // Ice theme gets thermal long sleeves; other themes show athletic short sleeves
    const forearmMat = outfit.sleeveIsLong ? this.trimMat : this.skinMat;
    this.leftForearmMesh.material = forearmMat;
    this.rightForearmMesh.material = forearmMat;
    this.leftSleeveMesh.material = this.jerseySolidMat;
    this.rightSleeveMesh.material = this.jerseySolidMat;
  }

  public sync(
    prev: PlayerState,
    curr: PlayerState,
    alpha: number,
    isPassTarget: boolean,
    humanSlot: HumanSlot | null,
    simTime: number,
    auras: PlayerAuraFlags,
  ): void {
    const x = prev.pos.x + (curr.pos.x - prev.pos.x) * alpha;
    const y = prev.pos.y + (curr.pos.y - prev.pos.y) * alpha;
    const z = prev.pos.z + (curr.pos.z - prev.pos.z) * alpha;
    this.root.position.set(x, y, z);

    let diff = curr.facing - prev.facing;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const facing = prev.facing + diff * alpha;

    this.bodyPivot.rotation.y = -facing;
    this.directionArrow.rotation.z = -facing;

    const speed = Math.hypot(curr.vel.x, curr.vel.z);
    const swingAmp = Math.min(0.72, speed * 0.09);
    const stride = prev.stridePhase + (curr.stridePhase - prev.stridePhase) * alpha;
    const legSwing = Math.sin(stride) * swingAmp;
    this.leftLegPivot.rotation.z = legSwing;
    this.rightLegPivot.rotation.z = -legSwing;
    // Arms pump opposite to legs for lively futsal running feel!
    this.leftArmPivot.rotation.z = -legSwing * 0.85;
    this.rightArmPivot.rotation.z = legSwing * 0.85;
    this.bodyPivot.position.y = Math.abs(Math.sin(stride)) * Math.min(0.08, speed * 0.01);

    if (curr.action === 'tackling') {
      this.bodyPivot.rotation.z = -0.45;
      this.bodyPivot.position.y = -0.14;
    } else if (curr.action === 'stunned') {
      this.bodyPivot.rotation.z = Math.sin(simTime * 28) * 0.16;
    } else {
      this.bodyPivot.rotation.z = -Math.min(0.16, speed * 0.018);
    }

    // Wildcard & weather glow / aura visuals (burning > invincible > frozen > homing > turbo > steal immunity)
    if (auras.burning) {
      this.shieldSphere.visible = false;
      this.torsoMat.emissive.setHex(0xff1e00);
      this.torsoMat.emissiveIntensity = 1.15 + 0.45 * Math.sin(simTime * 28);
      this.auraRing.visible = true;
      this.auraRingMat.color.setHex(0xff3300);
      this.auraRing.scale.setScalar(1.08 + Math.sin(simTime * 20) * 0.12);
    } else if (auras.invincible) {
      this.shieldSphere.visible = true;
      const pulse = 1 + Math.sin(simTime * 11) * 0.09;
      this.shieldSphere.scale.setScalar(pulse);
      this.shieldMat.opacity = 0.24 + 0.14 * Math.sin(simTime * 11);
      this.torsoMat.emissive.setHex(0xffd740);
      this.torsoMat.emissiveIntensity = 0.85 + 0.35 * Math.sin(simTime * 12);
      this.auraRing.visible = true;
      this.auraRingMat.color.setHex(0xffe066);
      this.auraRing.scale.setScalar(1.05 + Math.sin(simTime * 10) * 0.1);
    } else {
      this.shieldSphere.visible = false;
      if (auras.frozen) {
        this.torsoMat.emissive.setHex(0x38d9f5);
        this.torsoMat.emissiveIntensity = 0.55;
        this.auraRing.visible = true;
        this.auraRingMat.color.setHex(0x38d9f5);
        this.auraRing.scale.setScalar(0.95);
      } else if (auras.homingReady && curr.hasBall) {
        this.torsoMat.emissive.setHex(0xff4df0);
        this.torsoMat.emissiveIntensity = 0.5 + 0.25 * Math.sin(simTime * 10);
        this.auraRing.visible = true;
        this.auraRingMat.color.setHex(0xff4df0);
        this.auraRing.scale.setScalar(1 + Math.sin(simTime * 9) * 0.08);
      } else if (auras.turbo) {
        this.torsoMat.emissive.setHex(0xff9f1c);
        this.torsoMat.emissiveIntensity = 0.32;
        this.auraRing.visible = true;
        this.auraRingMat.color.setHex(0xffd166);
        this.auraRing.scale.setScalar(0.98 + Math.sin(simTime * 14) * 0.06);
      } else if (curr.stealImmunityTimer > 0) {
        this.torsoMat.emissive.setHex(0xffffff);
        this.torsoMat.emissiveIntensity = 0.22 * (0.5 + 0.5 * Math.sin(simTime * 26));
        this.auraRing.visible = false;
      } else {
        this.torsoMat.emissiveIntensity = 0;
        this.auraRing.visible = false;
      }
    }

    this.p1Badge.visible = humanSlot === 0;
    this.p2Badge.visible = humanSlot === 1;
    if (this.extraBadge) {
      this.extraBadge.position.y = 2.32 + Math.sin(simTime * 6) * 0.06;
    }

    if (humanSlot === 0) {
      this.activeRingMat.color.setHex(0xffd166);
      this.activeRingMat.opacity = 0.95;
      this.p1Badge.position.y = 2.32 + Math.sin(simTime * 6) * 0.06;
    } else if (humanSlot === 1) {
      this.activeRingMat.color.setHex(0x2ed573);
      this.activeRingMat.opacity = 0.95;
      this.p2Badge.position.y = 2.32 + Math.sin(simTime * 6) * 0.06;
    } else {
      this.activeRingMat.color.setHex(curr.team === 'blue' ? 0x2f8cff : 0xff4757);
      this.activeRingMat.opacity = curr.hasBall ? 0.85 : 0.35;
    }

    this.directionArrow.visible = humanSlot !== null || curr.hasBall;

    this.passTargetRing.visible = isPassTarget && humanSlot === null;
    if (this.passTargetRing.visible) {
      const pulse = 1 + Math.sin(simTime * 9) * 0.07;
      this.passTargetRing.scale.set(pulse, pulse, 1);
    }

    if (curr.chargeType !== 'none' && curr.chargeRatio > 0.02) {
      this.chargeArc.visible = true;
      const bucket = Math.max(1, Math.min(24, Math.round(curr.chargeRatio * 24)));
      if (bucket !== this.lastChargeBucket) {
        this.lastChargeBucket = bucket;
        this.chargeArc.geometry.dispose();
        const theta = (bucket / 24) * Math.PI * 2;
        this.chargeArc.geometry = new THREE.RingGeometry(0.68, 0.86, Math.max(6, bucket), 1, 0, theta);
      }
      if (curr.chargeType === 'pass') {
        this.chargeArcMat.color.setHex(0x2ed573);
      } else if (isPerfectRelease(curr.chargeRatio)) {
        this.chargeArcMat.color.setHex(0x2ef2ff);
      } else if (curr.chargeRatio > SHOT.PERFECT_MAX) {
        this.chargeArcMat.color.setHex(0xff4757);
      } else {
        this.chargeArcMat.color.setHex(0xffd166);
      }
    } else {
      this.chargeArc.visible = false;
    }
  }

  /** Goalkeeper pose: ready stance, sideways dive, ball cradled when holding. */
  public syncKeeper(prev: KeeperState, curr: KeeperState, alpha: number, simTime: number): void {
    const x = prev.pos.x + (curr.pos.x - prev.pos.x) * alpha;
    const z = prev.pos.z + (curr.pos.z - prev.pos.z) * alpha;
    let diff = curr.facing - prev.facing;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const facing = prev.facing + diff * alpha;
    this.bodyPivot.rotation.y = -facing;

    const speed = Math.hypot(curr.vel.x, curr.vel.z);
    const stride = prev.stridePhase + (curr.stridePhase - prev.stridePhase) * alpha;
    const legSwing = Math.sin(stride) * Math.min(0.5, speed * 0.1);
    this.leftLegPivot.rotation.z = legSwing;
    this.rightLegPivot.rotation.z = -legSwing;

    if (curr.action === 'diving') {
      // Lay out sideways along the goal line, arms stretched over the head.
      this.root.position.set(x, 0, z);
      this.bodyPivot.rotation.x = curr.diveDirZ * 1.15;
      this.bodyPivot.rotation.z = 0;
      this.bodyPivot.position.y = 0.32;
      this.leftArmPivot.rotation.set(2.8, 0, 0.2);
      this.rightArmPivot.rotation.set(-2.8, 0, 0.2);
    } else if (curr.action === 'holding') {
      this.root.position.set(x, 0, z);
      this.bodyPivot.rotation.x = 0;
      this.bodyPivot.rotation.z = -0.08;
      this.bodyPivot.position.y = 0;
      // Arms forward to cradle the ball against the chest.
      this.leftArmPivot.rotation.set(-0.3, 0, 1.25);
      this.rightArmPivot.rotation.set(0.3, 0, 1.25);
    } else {
      this.root.position.set(x, 0, z);
      const crouch = curr.action === 'recovering' ? 0.12 : 0.06 + Math.sin(simTime * 5) * 0.01;
      this.bodyPivot.rotation.x = 0;
      this.bodyPivot.rotation.z = -0.12;
      this.bodyPivot.position.y = -crouch;
      // Ready stance: arms out wide and slightly forward.
      this.leftArmPivot.rotation.set(0.7, 0, 0.35);
      this.rightArmPivot.rotation.set(-0.7, 0, 0.35);
    }
    this.torsoMat.emissiveIntensity = 0;
    this.auraRing.visible = false;
    this.shieldSphere.visible = false;
    this.chargeArc.visible = false;
    this.passTargetRing.visible = false;
    this.p1Badge.visible = false;
    this.p2Badge.visible = false;
    if (this.keeperBadge) this.keeperBadge.position.y = 2.15 + Math.sin(simTime * 4) * 0.04;
  }
}
