import * as THREE from 'three';
import { PITCH, WILDCARD } from '../sim/constants.ts';
import type { GoalScaleState, StadiumTheme } from '../sim/types.ts';
import { createJungleFloorTexture, createThemeTurfTexture, THEME_PALETTES } from './StadiumThemes.ts';

export interface PitchVisuals {
  group: THREE.Group;
  leftGoalGlow: THREE.MeshBasicMaterial;
  rightGoalGlow: THREE.MeshBasicMaterial;
  setSidesSwapped: (swapped: boolean) => void;
  setGoalScale: (scale: GoalScaleState) => void;
  applyTheme: (theme: StadiumTheme) => void;
  updateAmbient: (dt: number, simTime: number) => void;
}

function createNetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(240, 248, 255, 0.65)';
  ctx.lineWidth = 3;

  const step = 16;
  for (let i = -128; i <= 256; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, 128);
    ctx.lineTo(i + 128, 0);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

/** Every pitch-marking mesh, so the Mystic stadium can swap in rainbow materials. */
const lineMeshes: THREE.Mesh[] = [];
/** Wider soft copies of the markings that only show in the Mystic stadium. */
const lineHalos: THREE.Mesh[] = [];

function addLineBox(
  parent: THREE.Group,
  w: number,
  d: number,
  x: number,
  z: number,
  mat: THREE.Material,
): void {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.012, z);
  parent.add(mesh);
  lineMeshes.push(mesh);
  for (const grow of [0.16, 0.42]) {
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(w + grow, d + grow), mat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(x, 0.008, z);
    halo.userData.grow = grow;
    halo.visible = false;
    parent.add(halo);
    lineHalos.push(halo);
  }
}

/**
 * Animated rainbow for the Mystic stadium's markings: hue flows along the
 * pitch over time. Shared time uniform; opacity differs per layer.
 */
function createRainbowLineMaterial(time: { value: number }, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: time, uOpacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vWorld;
      vec3 hsv2rgb(vec3 c) {
        vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
        return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
      }
      void main() {
        float hue = fract((vWorld.x * 0.045 + vWorld.z * 0.03) - uTime * 0.18);
        float pulse = 0.85 + 0.15 * sin(uTime * 3.0 + vWorld.x * 0.6);
        vec3 col = hsv2rgb(vec3(hue, 0.85, 1.0)) * pulse;
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function buildMiniGoal(
  side: -1 | 1,
  accentHex: number,
  netTex: THREE.CanvasTexture,
  goalFloorMat: THREE.MeshStandardMaterial,
): { group: THREE.Group; glowMat: THREE.MeshBasicMaterial } {
  const g = new THREE.Group();
  const xLine = side * PITCH.HALF_LENGTH;
  const xBack = side * (PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH);
  const hw = PITCH.GOAL_HALF_WIDTH;
  const h = PITCH.GOAL_HEIGHT;
  const r = PITCH.POST_RADIUS;

  const postMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fb,
    roughness: 0.3,
    metalness: 0.35,
  });

  const postGeo = new THREE.CylinderGeometry(r, r, h, 16);
  for (const zSign of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(xLine, h / 2, zSign * hw);
    post.castShadow = true;
    g.add(post);

    const backPost = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.65, r * 0.65, h, 10),
      postMat,
    );
    backPost.position.set(xBack, h / 2, zSign * hw);
    g.add(backPost);

    const sideBar = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.65, r * 0.65, PITCH.GOAL_DEPTH, 10),
      postMat,
    );
    sideBar.rotation.z = Math.PI / 2;
    sideBar.position.set((xLine + xBack) / 2, h, zSign * hw);
    g.add(sideBar);
  }

  const crossbar = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, PITCH.GOAL_WIDTH + r * 2, 16),
    postMat,
  );
  crossbar.rotation.x = Math.PI / 2;
  crossbar.position.set(xLine, h, 0);
  crossbar.castShadow = true;
  g.add(crossbar);

  const backTop = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.65, r * 0.65, PITCH.GOAL_WIDTH, 10),
    postMat,
  );
  backTop.rotation.x = Math.PI / 2;
  backTop.position.set(xBack, h, 0);
  g.add(backTop);

  const netMat = new THREE.MeshBasicMaterial({
    map: netTex,
    transparent: true,
    opacity: 0.52,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const backNet = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH.GOAL_WIDTH, h),
    netMat,
  );
  backNet.rotation.y = Math.PI / 2;
  backNet.position.set(xBack, h / 2, 0);
  g.add(backNet);

  const topNet = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH.GOAL_DEPTH, PITCH.GOAL_WIDTH),
    netMat,
  );
  topNet.rotation.x = -Math.PI / 2;
  topNet.position.set((xLine + xBack) / 2, h, 0);
  g.add(topNet);

  for (const zSign of [-1, 1]) {
    const sideNet = new THREE.Mesh(
      new THREE.PlaneGeometry(PITCH.GOAL_DEPTH, h),
      netMat,
    );
    sideNet.position.set((xLine + xBack) / 2, h / 2, zSign * hw);
    g.add(sideNet);
  }

  const goalFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH.GOAL_DEPTH, PITCH.GOAL_WIDTH),
    goalFloorMat,
  );
  goalFloor.rotation.x = -Math.PI / 2;
  goalFloor.position.set((xLine + xBack) / 2, 0.004, 0);
  goalFloor.receiveShadow = true;
  g.add(goalFloor);

  const glowMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.4,
  });
  const glowStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.14, PITCH.GOAL_WIDTH),
    glowMat,
  );
  glowStrip.rotation.x = -Math.PI / 2;
  glowStrip.position.set(xLine + side * 0.07, 0.015, 0);
  g.add(glowStrip);

  return { group: g, glowMat };
}

function buildThemeProps(): Record<StadiumTheme, THREE.Group> {
  const ringPositions: [number, number][] = [
    [-14.5, -8.5],
    [-7.5, -9.8],
    [0, -10.2],
    [7.5, -9.8],
    [14.5, -8.5],
    [-15.2, 0],
    [15.2, 0],
    [-14.5, 8.2],
    [14.5, 8.2],
  ];

  // 1) Jungle foliage clusters
  const jungle = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3d24, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x1c7a40, roughness: 0.75 });
  const leafMatDark = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.8 });
  ringPositions.forEach(([x, z], idx) => {
    // The far side gets the canopy backdrop (AmbientLife) with a clear lane for
    // the swinging monkeys, so only the side trees stay here.
    if (idx <= 4) return;
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 2.2 + (idx % 3) * 0.5, 8), trunkMat);
    trunk.position.y = 1.1;
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15 + (idx % 2) * 0.35, 0), leafMat);
    crown.position.y = 2.4 + (idx % 3) * 0.3;
    const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.8, 0), leafMatDark);
    crown2.position.set(0.6, 2.0 + (idx % 2) * 0.3, 0.4);
    tree.add(trunk, crown, crown2);
    tree.position.set(x, 0, z);
    jungle.add(tree);
  });

  // 2) Volcano basalt spires + glowing magma pools
  const volcano = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x261717, roughness: 0.9 });
  const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
  ringPositions.forEach(([x, z], idx) => {
    // Leave the gap behind the far wall clear for the erupting volcano backdrop.
    if (idx === 3) return;
    const spike = new THREE.Mesh(
      new THREE.ConeGeometry(0.95 + (idx % 2) * 0.35, 2.8 + (idx % 3) * 0.9, 6),
      rockMat,
    );
    spike.position.set(x, 1.3, z);
    volcano.add(spike);

    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.15, 14), lavaMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(x * 0.92, 0.01, z * 0.92);
    volcano.add(pool);
  });

  // 3) Glacier crystal pillars
  const ice = new THREE.Group();
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0x8be9ff,
    roughness: 0.15,
    metalness: 0.1,
    transparent: true,
    opacity: 0.78,
  });
  ringPositions.forEach(([x, z], idx) => {
    const shard = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.95 + (idx % 2) * 0.35, 0),
      crystalMat,
    );
    shard.scale.set(0.8, 2.1 + (idx % 3) * 0.45, 0.8);
    shard.position.set(x, 1.4, z);
    shard.rotation.y = idx * 0.7;
    ice.add(shard);
  });

  // 4) Desert canyon mesas & boulders
  const earth = new THREE.Group();
  const mesaMat = new THREE.MeshStandardMaterial({ color: 0x8f4d28, roughness: 0.92 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xc97b42, roughness: 0.85 });
  ringPositions.forEach(([x, z], idx) => {
    const mesa = new THREE.Group();
    const h = 1.6 + (idx % 3) * 0.8;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.45, h, 7), mesaMat);
    base.position.y = h / 2;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.02, 0.25, 7), capMat);
    top.position.y = h + 0.1;
    mesa.add(base, top);
    mesa.position.set(x, 0, z);
    earth.add(mesa);
  });

  // 5) Floating fluffy 3D clouds + golden sky pillars
  const sky = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  ringPositions.forEach(([x, z], idx) => {
    const cloud = new THREE.Group();
    const a = new THREE.Mesh(new THREE.SphereGeometry(1.25, 12, 10), cloudMat);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 8), cloudMat);
    b.position.set(0.95, -0.15, 0.2);
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), cloudMat);
    c.position.set(-0.9, -0.2, -0.15);
    cloud.add(a, b, c);
    cloud.position.set(x, 0.9 + (idx % 3) * 0.75, z);
    sky.add(cloud);
  });

  // 6) Mystic: floating glowing crystals with orbiting rune rings
  const mystic = new THREE.Group();
  const crystalColors = [0xb388ff, 0x5ce1ff, 0xff7ad9, 0xffe066, 0x7cffb2];
  const floaters: Array<{ obj: THREE.Object3D; baseY: number; phase: number; spin: number }> = [];
  ringPositions.forEach(([x, z], idx) => {
    const hex = crystalColors[idx % crystalColors.length]!;
    const holder = new THREE.Group();
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55 + (idx % 2) * 0.2, 0),
      new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.3,
        flatShading: true,
      }),
    );
    gem.scale.set(0.8, 1.6, 0.8);
    holder.add(gem);
    const rune = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.03, 6, 40),
      new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.7 }),
    );
    rune.rotation.x = Math.PI / 2 + 0.35;
    holder.add(rune);
    const baseY = 1.6 + (idx % 3) * 0.35;
    holder.position.set(x, baseY, z);
    mystic.add(holder);
    floaters.push({ obj: holder, baseY, phase: idx * 1.7, spin: 0.4 + (idx % 3) * 0.25 });
  });
  mystic.userData.floaters = floaters;

  return {
    grass_jungle: jungle,
    fire_volcano: volcano,
    ice_water: ice,
    earth_ground: earth,
    sky_cloud: sky,
    mystic,
  };
}

export function buildPitchVisuals(): PitchVisuals {
  const group = new THREE.Group();

  const turfTextures: Record<StadiumTheme, THREE.CanvasTexture> = {
    grass_jungle: createThemeTurfTexture('grass_jungle'),
    fire_volcano: createThemeTurfTexture('fire_volcano'),
    ice_water: createThemeTurfTexture('ice_water'),
    earth_ground: createThemeTurfTexture('earth_ground'),
    sky_cloud: createThemeTurfTexture('sky_cloud'),
    mystic: createThemeTurfTexture('mystic'),
  };

  const jungleFloorTex = createJungleFloorTexture();
  const deckMat = new THREE.MeshStandardMaterial({
    color: THEME_PALETTES.grass_jungle.deckHex,
    roughness: 0.92,
    metalness: 0.08,
  });
  const deck = new THREE.Mesh(new THREE.PlaneGeometry(72, 52), deckMat);
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = -0.02;
  deck.receiveShadow = true;
  group.add(deck);

  const turfMat = new THREE.MeshStandardMaterial({
    map: turfTextures.grass_jungle,
    roughness: 0.86,
    metalness: 0.04,
  });
  const turf = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH.LENGTH, PITCH.WIDTH),
    turfMat,
  );
  turf.rotation.x = -Math.PI / 2;
  turf.receiveShadow = true;
  group.add(turf);

  const lineMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.88,
  });
  const lw = 0.09;
  lineMeshes.length = 0;
  lineHalos.length = 0;
  // Mystic stadium: rainbow core lines plus two soft glow layers.
  const rainbowTime = { value: 0 };
  const rainbowCoreMat = createRainbowLineMaterial(rainbowTime, 1);
  const rainbowHaloMat = createRainbowLineMaterial(rainbowTime, 0.32);
  const rainbowOuterMat = createRainbowLineMaterial(rainbowTime, 0.12);

  addLineBox(group, PITCH.LENGTH, lw, 0, -PITCH.HALF_WIDTH + lw / 2, lineMat);
  addLineBox(group, PITCH.LENGTH, lw, 0, PITCH.HALF_WIDTH - lw / 2, lineMat);
  addLineBox(group, lw, PITCH.WIDTH, -PITCH.HALF_LENGTH + lw / 2, 0, lineMat);
  addLineBox(group, lw, PITCH.WIDTH, PITCH.HALF_LENGTH - lw / 2, 0, lineMat);
  addLineBox(group, lw, PITCH.WIDTH, 0, 0, lineMat);

  const circle = new THREE.Mesh(
    new THREE.RingGeometry(
      PITCH.CENTER_CIRCLE_RADIUS - lw * 0.5,
      PITCH.CENTER_CIRCLE_RADIUS + lw * 0.5,
      48,
    ),
    lineMat,
  );
  circle.rotation.x = -Math.PI / 2;
  circle.position.y = 0.012;
  group.add(circle);
  lineMeshes.push(circle);

  const spot = new THREE.Mesh(new THREE.CircleGeometry(0.16, 20), lineMat);
  spot.rotation.x = -Math.PI / 2;
  spot.position.y = 0.013;
  group.add(spot);
  lineMeshes.push(spot);

  for (const grow of [0.08, 0.21]) {
    const ringHalo = new THREE.Mesh(
      new THREE.RingGeometry(
        PITCH.CENTER_CIRCLE_RADIUS - lw * 0.5 - grow,
        PITCH.CENTER_CIRCLE_RADIUS + lw * 0.5 + grow,
        64,
      ),
      lineMat,
    );
    ringHalo.rotation.x = -Math.PI / 2;
    ringHalo.position.y = 0.008;
    ringHalo.userData.grow = grow * 2;
    ringHalo.visible = false;
    group.add(ringHalo);
    lineHalos.push(ringHalo);
  }

  for (const side of [-1, 1] as const) {
    const xOuter = side * PITCH.HALF_LENGTH;
    const xInner = side * (PITCH.HALF_LENGTH - PITCH.PENALTY_BOX_DEPTH);
    const halfBoxW = PITCH.PENALTY_BOX_WIDTH / 2;

    addLineBox(group, lw, PITCH.PENALTY_BOX_WIDTH, xInner, 0, lineMat);
    addLineBox(group, PITCH.PENALTY_BOX_DEPTH, lw, (xOuter + xInner) / 2, -halfBoxW, lineMat);
    addLineBox(group, PITCH.PENALTY_BOX_DEPTH, lw, (xOuter + xInner) / 2, halfBoxW, lineMat);
  }

  const boardMat = new THREE.MeshStandardMaterial({
    color: THEME_PALETTES.grass_jungle.boardHex,
    roughness: 0.45,
    metalness: 0.35,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: THEME_PALETTES.grass_jungle.glassHex,
    transparent: true,
    opacity: 0.16,
    roughness: 0.12,
    metalness: 0.1,
    depthWrite: false,
  });
  const nearGlassMat = new THREE.MeshPhysicalMaterial({
    color: THEME_PALETTES.grass_jungle.glassHex,
    transparent: true,
    opacity: 0.06,
    roughness: 0.15,
    depthWrite: false,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: THEME_PALETTES.grass_jungle.railHex,
    roughness: 0.35,
    metalness: 0.5,
  });

  const boardThick = 0.14;
  const solidH = 0.52;
  const glassH = PITCH.WALL_HEIGHT - solidH;

  const farBoard = new THREE.Mesh(
    new THREE.BoxGeometry(PITCH.LENGTH + boardThick * 2, solidH, boardThick),
    boardMat,
  );
  farBoard.position.set(0, solidH / 2, -PITCH.HALF_WIDTH - boardThick / 2);
  farBoard.receiveShadow = true;
  group.add(farBoard);

  const farGlass = new THREE.Mesh(
    new THREE.BoxGeometry(PITCH.LENGTH, glassH, 0.05),
    glassMat,
  );
  farGlass.position.set(0, solidH + glassH / 2, -PITCH.HALF_WIDTH - boardThick / 2);
  group.add(farGlass);

  const farTopRail = new THREE.Mesh(
    new THREE.BoxGeometry(PITCH.LENGTH + boardThick * 2, 0.06, 0.08),
    railMat,
  );
  farTopRail.position.set(0, PITCH.WALL_HEIGHT, -PITCH.HALF_WIDTH - boardThick / 2);
  group.add(farTopRail);

  const nearSolidH = 0.28;
  const nearBoard = new THREE.Mesh(
    new THREE.BoxGeometry(PITCH.LENGTH + boardThick * 2, nearSolidH, boardThick),
    boardMat,
  );
  nearBoard.position.set(0, nearSolidH / 2, PITCH.HALF_WIDTH + boardThick / 2);
  group.add(nearBoard);

  const nearGlass = new THREE.Mesh(
    new THREE.BoxGeometry(PITCH.LENGTH, 0.45, 0.04),
    nearGlassMat,
  );
  nearGlass.position.set(0, nearSolidH + 0.225, PITCH.HALF_WIDTH + boardThick / 2);
  group.add(nearGlass);

  const leftStripMat = new THREE.MeshBasicMaterial({ color: 0x2f8cff });
  const rightStripMat = new THREE.MeshBasicMaterial({ color: 0xff4757 });
  const endSegLen = PITCH.HALF_WIDTH - PITCH.GOAL_HALF_WIDTH;
  const endWallSegments: Record<'left' | 'right', Array<{ zSign: -1 | 1; meshes: THREE.Mesh[] }>> = {
    left: [],
    right: [],
  };
  for (const xSign of [-1, 1] as const) {
    const stripMat = xSign === -1 ? leftStripMat : rightStripMat;
    const endKey = xSign === -1 ? 'left' : 'right';

    for (const zSign of [-1, 1] as const) {
      const zCenter = zSign * (PITCH.GOAL_HALF_WIDTH + endSegLen / 2);
      const xPos = xSign * (PITCH.HALF_LENGTH + boardThick / 2);

      const segBoard = new THREE.Mesh(
        new THREE.BoxGeometry(boardThick, solidH, endSegLen),
        boardMat,
      );
      segBoard.position.set(xPos, solidH / 2, zCenter);
      group.add(segBoard);

      const segGlass = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, glassH, endSegLen),
        glassMat,
      );
      segGlass.position.set(xPos, solidH + glassH / 2, zCenter);
      group.add(segGlass);

      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(boardThick + 0.02, 0.05, endSegLen),
        stripMat,
      );
      strip.position.set(xPos, solidH + 0.02, zCenter);
      group.add(strip);

      endWallSegments[endKey].push({ zSign, meshes: [segBoard, segGlass, strip] });
    }
  }

  const pillarGeo = new THREE.CylinderGeometry(0.11, 0.11, PITCH.WALL_HEIGHT + 0.15, 12);
  for (const xSign of [-1, 1]) {
    for (const zSign of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, railMat);
      pillar.position.set(
        xSign * (PITCH.HALF_LENGTH + boardThick / 2),
        (PITCH.WALL_HEIGHT + 0.15) / 2,
        zSign * (PITCH.HALF_WIDTH + boardThick / 2),
      );
      group.add(pillar);
    }
  }

  const goalFloorMat = new THREE.MeshStandardMaterial({
    color: THEME_PALETTES.grass_jungle.goalFloorHex,
    roughness: 0.92,
  });
  const netTex = createNetTexture();
  const leftGoal = buildMiniGoal(-1, 0x2f8cff, netTex, goalFloorMat);
  const rightGoal = buildMiniGoal(1, 0xff4757, netTex, goalFloorMat);
  group.add(leftGoal.group);
  group.add(rightGoal.group);

  // Per-theme decorative perimeter props
  const propGroups = buildThemeProps();
  for (const [k, g] of Object.entries(propGroups)) {
    g.visible = k === 'grass_jungle';
    group.add(g);
  }

  // Ambient weather/atmosphere particles (embers / snow / fireflies / canyon dust / sky sparkles)
  const particleCount = 110;
  const particlePositions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i += 1) {
    particlePositions[i * 3] = (((i * 73) % 100) / 100 - 0.5) * 32;
    particlePositions[i * 3 + 1] = (((i * 37) % 100) / 100) * 7.5 + 0.2;
    particlePositions[i * 3 + 2] = (((i * 59) % 100) / 100 - 0.5) * 20;
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  const particleMat = new THREE.PointsMaterial({
    color: THEME_PALETTES.grass_jungle.particleHex,
    size: 0.16,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  group.add(particles);

  // Mystic: the stadium floats in a void, so the deck is swapped for a dark
  // platform slab with a glowing rainbow rim.
  const platform = new THREE.Group();
  const slabW = PITCH.LENGTH + 1.4;
  const slabD = PITCH.WIDTH + 1.4;
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(slabW, 0.9, slabD),
    new THREE.MeshStandardMaterial({ color: 0x0a0716, roughness: 0.6, metalness: 0.3 }),
  );
  slab.position.y = -0.47;
  platform.add(slab);
  for (const [w, d, x, z] of [
    [slabW, 0.07, 0, -slabD / 2],
    [slabW, 0.07, 0, slabD / 2],
    [0.07, slabD, -slabW / 2, 0],
    [0.07, slabD, slabW / 2, 0],
  ] as const) {
    const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, d), rainbowCoreMat);
    rim.position.set(x, -0.04, z);
    platform.add(rim);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(w + 0.25, 0.5, d + 0.25), rainbowOuterMat);
    glow.position.set(x, -0.3, z);
    platform.add(glow);
  }
  platform.visible = false;
  group.add(platform);
  const mysticFloaters = propGroups.mystic.userData.floaters as Array<{
    obj: THREE.Object3D;
    baseY: number;
    phase: number;
    spin: number;
  }>;
  let ambientClock = 0;

  let currentTheme: StadiumTheme = 'grass_jungle';

  function applyTheme(theme: StadiumTheme): void {
    currentTheme = theme;
    const pal = THEME_PALETTES[theme];
    turfMat.map = turfTextures[theme];
    turfMat.roughness = theme === 'ice_water' ? 0.25 : 0.86;
    turfMat.metalness = theme === 'ice_water' ? 0.15 : 0.04;
    turfMat.needsUpdate = true;

    // Jungle gets a grassy forest floor outside the stadium; others a flat deck.
    if (theme === 'grass_jungle') {
      deckMat.map = jungleFloorTex;
      deckMat.color.setHex(0xffffff);
    } else {
      deckMat.map = null;
      deckMat.color.setHex(pal.deckHex);
    }
    deckMat.needsUpdate = true;
    goalFloorMat.color.setHex(pal.goalFloorHex);
    boardMat.color.setHex(pal.boardHex);
    railMat.color.setHex(pal.railHex);
    glassMat.color.setHex(pal.glassHex);
    glassMat.opacity = pal.glassOpacity;
    nearGlassMat.color.setHex(pal.glassHex);
    lineMat.color.setHex(pal.lineHex);
    particleMat.color.setHex(pal.particleHex);

    for (const [k, g] of Object.entries(propGroups)) {
      g.visible = k === theme;
    }

    const mystic = theme === 'mystic';
    for (const m of lineMeshes) m.material = mystic ? rainbowCoreMat : lineMat;
    for (const h of lineHalos) {
      h.visible = mystic;
      h.material = (h.userData.grow as number) < 0.3 ? rainbowHaloMat : rainbowOuterMat;
    }
    deck.visible = !mystic;
    platform.visible = mystic;
  }

  function updateAmbient(dt: number, simTime: number): void {
    ambientClock += dt;
    rainbowTime.value = ambientClock;
    if (currentTheme === 'mystic') {
      for (const f of mysticFloaters) {
        f.obj.position.y = f.baseY + Math.sin(ambientClock * 1.3 + f.phase) * 0.25;
        f.obj.rotation.y = ambientClock * f.spin + f.phase;
      }
    }
    const pal = THEME_PALETTES[currentTheme];
    const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const dir = pal.particleRise ? 1 : -1;
    const speedY = currentTheme === 'fire_volcano' ? 1.8 : currentTheme === 'ice_water' ? 1.45 : 0.55;
    for (let i = 0; i < particleCount; i += 1) {
      let y = arr[i * 3 + 1] + dir * speedY * dt;
      if (y > 8.2) y = 0.2;
      if (y < 0.2) y = 8.2;
      arr[i * 3 + 1] = y;
      arr[i * 3] += Math.sin(simTime * 0.9 + i) * 0.18 * dt;
    }
    posAttr.needsUpdate = true;

    if (currentTheme === 'sky_cloud') {
      propGroups.sky_cloud.position.y = Math.sin(simTime * 0.8) * 0.25;
    }
  }

  function setSidesSwapped(swapped: boolean): void {
    const leftColor = swapped ? 0xff4757 : 0x2f8cff;
    const rightColor = swapped ? 0x2f8cff : 0xff4757;
    leftStripMat.color.setHex(leftColor);
    rightStripMat.color.setHex(rightColor);
    leftGoal.glowMat.color.setHex(leftColor);
    rightGoal.glowMat.color.setHex(rightColor);
  }

  function updateGoalEnd(endKey: 'left' | 'right', widthScale: number): void {
    const targetGoal = endKey === 'left' ? leftGoal.group : rightGoal.group;
    const heightScale = widthScale > 1.01 ? WILDCARD.BIG_GOAL_HEIGHT_SCALE : 1;
    targetGoal.scale.set(1, heightScale, widthScale);

    const newHalfW = Math.min(PITCH.HALF_WIDTH - 0.3, PITCH.GOAL_HALF_WIDTH * widthScale);
    const newSegLen = Math.max(0.2, PITCH.HALF_WIDTH - newHalfW);
    const scaleZ = newSegLen / endSegLen;
    for (const seg of endWallSegments[endKey]) {
      const zCenter = seg.zSign * (newHalfW + newSegLen / 2);
      for (const m of seg.meshes) {
        m.scale.z = scaleZ;
        m.position.z = zCenter;
      }
    }
  }

  function setGoalScale(scale: GoalScaleState): void {
    updateGoalEnd('left', scale.left);
    updateGoalEnd('right', scale.right);
  }

  return {
    group,
    leftGoalGlow: leftGoal.glowMat,
    rightGoalGlow: rightGoal.glowMat,
    setSidesSwapped,
    setGoalScale,
    applyTheme,
    updateAmbient,
  };
}
