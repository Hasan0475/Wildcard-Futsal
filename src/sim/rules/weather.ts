import {
  BALL,
  PITCH,
  PLAYER,
  THEME_TO_WEATHER,
  WEATHER_META,
  WILDCARD,
} from '../constants.ts';
import type {
  ActiveWeatherState,
  BallState,
  IceCrackPolygon,
  LavaZone,
  MatchState,
  PlayerId,
  PlayerState,
  TeamId,
  Vec2,
  VolcanoFireball,
} from '../types.ts';
import { syncBallSpeed } from '../physics/ball.ts';
import { clamp, type Rng } from '../physics/math.ts';
import { clampPlayerToPitch } from '../physics/players.ts';

export interface WeatherRuntime {
  nextHazardId: number;
  volcanoSpawnIn: number;
  lavaPushCooldown: Record<PlayerId, number>;
}

const PLAYER_IDS: PlayerId[] = ['blue-0', 'blue-1', 'blue-2', 'red-0', 'red-1', 'red-2'];

export function createWeatherRuntime(): WeatherRuntime {
  return {
    nextHazardId: 1,
    volcanoSpawnIn: 2,
    lavaPushCooldown: {
      'blue-0': 0,
      'blue-1': 0,
      'blue-2': 0,
      'red-0': 0,
      'red-1': 0,
      'red-2': 0,
    },
  };
}

const LAVA_PUSH_COOLDOWN = 0.55;
const FIREBALL_FLIGHT = 1.15;
const FIREBALL_PEAK = 7.5;
const VOLCANO_SPAWN_MIN = 1.8;
const VOLCANO_SPAWN_MAX = 2.6;

function emit(
  state: MatchState,
  type: 'weather_start' | 'weather_end' | 'fireball_impact' | 'lava_burn' | 'ball_splash' | 'ball_burn',
  extra: Partial<MatchState['events'][number]> = {},
): void {
  state.events.push({
    type,
    time: state.simTime,
    pos: extra.pos ?? { x: 0, y: 1, z: 0 },
    ...extra,
  });
}

export function endActiveWeather(state: MatchState): void {
  const weather = state.activeWeather;
  if (!weather) return;
  emit(state, 'weather_end', {
    pos: { x: 0, y: 1.2, z: 0 },
    team: weather.triggeredByTeam,
    playerId: weather.triggeredByPlayerId,
    weather: weather.type,
    theme: weather.theme,
    intensity: 0.55,
  });
  state.activeWeather = null;
}

function dropOwnedBalls(state: MatchState, player: PlayerState): void {
  if (state.ball.ownerId === player.id) {
    state.ball.ownerId = null;
    state.ball.vel.x = player.vel.x;
    state.ball.vel.z = player.vel.z;
  }
  for (const ball of state.extraBalls) {
    if (ball.ownerId === player.id) {
      ball.ownerId = null;
      ball.vel.x = player.vel.x;
      ball.vel.z = player.vel.z;
    }
  }
  player.hasBall = false;
  player.chargeType = 'none';
  player.chargeRatio = 0;
}

function rollVolcanoDelay(rng: Rng): number {
  return VOLCANO_SPAWN_MIN + rng.next() * (VOLCANO_SPAWN_MAX - VOLCANO_SPAWN_MIN);
}

function spawnFireball(weather: ActiveWeatherState, runtime: WeatherRuntime, rng: Rng): void {
  const tx = (rng.next() * 2 - 1) * 8.5;
  const tz = (rng.next() * 2 - 1) * 4.8;
  const startX = (rng.next() * 2 - 1) * 12;
  const startY = 1.5;
  const startZ = -13.5;
  const fireball: VolcanoFireball = {
    id: runtime.nextHazardId++,
    startPos: { x: startX, y: startY, z: startZ },
    targetPos: { x: tx, z: tz },
    pos: { x: startX, y: startY, z: startZ },
    elapsed: 0,
    flightDuration: FIREBALL_FLIGHT,
    impactRadius: WILDCARD.LAVA_ZONE_RADIUS,
  };
  weather.fireballs.push(fireball);
}

function spawnLavaZone(
  state: MatchState,
  weather: ActiveWeatherState,
  runtime: WeatherRuntime,
  x: number,
  z: number,
): void {
  const zone: LavaZone = {
    id: runtime.nextHazardId++,
    x,
    z,
    radius: WILDCARD.LAVA_ZONE_RADIUS,
    remaining: WILDCARD.LAVA_ZONE_DURATION,
    duration: WILDCARD.LAVA_ZONE_DURATION,
  };
  weather.lavaZones.push(zone);
  emit(state, 'fireball_impact', {
    pos: { x, y: 0.15, z },
    weather: 'volcano_eruption',
    theme: weather.theme,
    intensity: 1,
  });
}

function pointInPolygon(x: number, z: number, verts: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i, i += 1) {
    const a = verts[i];
    const b = verts[j];
    if (!a || !b) continue;
    const intersect = a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z || 1e-9) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface EdgeHit {
  dist: number;
  cx: number;
  cz: number;
}

function closestPointOnPolygon(x: number, z: number, verts: Vec2[]): EdgeHit {
  let best: EdgeHit = { dist: Infinity, cx: x, cz: z };
  const n = verts.length;
  for (let i = 0; i < n; i += 1) {
    const a = verts[i];
    const b = verts[(i + 1) % n];
    if (!a || !b) continue;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const len2 = abx * abx + abz * abz;
    let t = 0;
    if (len2 > 1e-10) t = clamp(((x - a.x) * abx + (z - a.z) * abz) / len2, 0, 1);
    const cx = a.x + abx * t;
    const cz = a.z + abz * t;
    const dist = Math.hypot(x - cx, z - cz);
    if (dist < best.dist) best = { dist, cx, cz };
  }
  return best;
}

function buildCrack(runtime: WeatherRuntime, rng: Rng, cx: number, cz: number): IceCrackPolygon {
  const count = 6 + Math.floor(rng.next() * 3);
  const base = [0.95, 1.75, 1.15, 1.85, 1.05, 1.62, 1.28, 1.7];
  const vertices: Vec2[] = [];
  let bounding = 0;
  for (let i = 0; i < count; i += 1) {
    const ang = (i / count) * Math.PI * 2 + (rng.next() - 0.5) * 0.18;
    const jagged = base[i] ?? 1.2;
    const radius = clamp(jagged + (rng.next() - 0.5) * 0.22, 0.9, 1.9);
    bounding = Math.max(bounding, radius);
    vertices.push({
      x: cx + Math.cos(ang) * radius,
      z: cz + Math.sin(ang) * radius,
    });
  }
  return {
    id: runtime.nextHazardId++,
    center: { x: cx, z: cz },
    vertices,
    boundingRadius: bounding,
  };
}

function cracksOverlap(a: IceCrackPolygon, b: IceCrackPolygon): boolean {
  return Math.hypot(a.center.x - b.center.x, a.center.z - b.center.z) < a.boundingRadius + b.boundingRadius + 0.45;
}

function generateIceCracks(state: MatchState, runtime: WeatherRuntime, rng: Rng): IceCrackPolygon[] {
  const want = 2 + Math.floor(rng.next() * 2);
  const slots = [
    { x: -4.6, z: -1.5 },
    { x: 4.7, z: 1.35 },
    { x: 0.15, z: 3.15 },
  ];
  const cracks: IceCrackPolygon[] = [];
  for (let n = 0; n < want; n += 1) {
    const slot = slots[n] ?? { x: 0, z: 0 };
    let placed: IceCrackPolygon | null = null;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const jitter = attempt === 9 ? 0 : 0.55;
      const cx = clamp(slot.x + (rng.next() * 2 - 1) * jitter, -7.15, 7.15);
      const cz = clamp(slot.z + (rng.next() * 2 - 1) * jitter * 0.65, -4.25, 4.25);
      const nearPlayer = state.players.some((p) => Math.hypot(p.pos.x - cx, p.pos.z - cz) < 1.7);
      if (nearPlayer && attempt < 8) continue;
      const crack = buildCrack(runtime, rng, cx, cz);
      if (cracks.some((other) => cracksOverlap(crack, other))) continue;
      placed = crack;
      break;
    }
    if (!placed) {
      placed = buildCrack(runtime, rng, slot.x, slot.z);
    }
    cracks.push(placed);
  }
  return cracks;
}

/** Push every player circle out of impassable ice-crack polygons. Balls are not affected. */
export function resolveIceCrackCollisions(state: MatchState): void {
  const cracks = state.activeWeather?.type === 'ice_cracks' ? state.activeWeather.iceCracks : null;
  if (!cracks || cracks.length === 0) return;

  for (const player of state.players) {
    for (let iter = 0; iter < 3; iter += 1) {
      let pushed = false;
      for (const crack of cracks) {
        const broad = Math.hypot(player.pos.x - crack.center.x, player.pos.z - crack.center.z);
        if (broad > crack.boundingRadius + PLAYER.RADIUS + 0.2) continue;
        const inside = pointInPolygon(player.pos.x, player.pos.z, crack.vertices);
        const edge = closestPointOnPolygon(player.pos.x, player.pos.z, crack.vertices);
        if (!inside && edge.dist >= PLAYER.RADIUS - 1e-4) continue;

        let ox = edge.cx - crack.center.x;
        let oz = edge.cz - crack.center.z;
        if (!inside) {
          ox = player.pos.x - edge.cx;
          oz = player.pos.z - edge.cz;
        }
        const olen = Math.hypot(ox, oz);
        if (olen < 1e-6) {
          ox = 1;
          oz = 0;
        } else {
          ox /= olen;
          oz /= olen;
        }
        player.pos.x = edge.cx + ox * (PLAYER.RADIUS + 0.02);
        player.pos.z = edge.cz + oz * (PLAYER.RADIUS + 0.02);
        const inward = -(player.vel.x * ox + player.vel.z * oz);
        if (inward > 0) {
          player.vel.x += ox * inward;
          player.vel.z += oz * inward;
        }
        pushed = true;
      }
      if (!pushed) break;
    }
    clampPlayerToPitch(player);
  }
}

function resolveLavaContact(state: MatchState, weather: ActiveWeatherState, runtime: WeatherRuntime, dt: number): void {
  for (const id of PLAYER_IDS) {
    runtime.lavaPushCooldown[id] = Math.max(0, runtime.lavaPushCooldown[id] - dt);
  }
  for (let i = weather.lavaZones.length - 1; i >= 0; i -= 1) {
    const zone = weather.lavaZones[i];
    if (!zone) continue;
    zone.remaining -= dt;
    if (zone.remaining <= 0) {
      weather.lavaZones.splice(i, 1);
      continue;
    }
    const reach = zone.radius + PLAYER.RADIUS * 0.4;
    for (const player of state.players) {
      if (runtime.lavaPushCooldown[player.id] > 0) continue;
      const dx = player.pos.x - zone.x;
      const dz = player.pos.z - zone.z;
      const dist = Math.hypot(dx, dz);
      if (dist > reach) continue;
      let nx = dist > 1e-4 ? dx / dist : 1;
      let nz = dist > 1e-4 ? dz / dist : 0;
      const nLen = Math.hypot(nx, nz) || 1;
      nx /= nLen;
      nz /= nLen;
      player.vel.x = nx * WILDCARD.LAVA_PUSH_SPEED;
      player.vel.z = nz * WILDCARD.LAVA_PUSH_SPEED;
      player.vel.y = 0;
      player.pos.x = clamp(player.pos.x + nx * 0.28, -PITCH.HALF_LENGTH + 0.5, PITCH.HALF_LENGTH - 0.5);
      player.pos.z = clamp(player.pos.z + nz * 0.28, -PITCH.HALF_WIDTH + 0.5, PITCH.HALF_WIDTH - 0.5);
      player.action = 'stunned';
      player.recoveryTimer = WILDCARD.LAVA_STUN_DURATION;
      player.burnTimer = WILDCARD.LAVA_BURN_GLOW_DURATION;
      player.tackleTimer = 0;
      player.chargeType = 'none';
      player.chargeRatio = 0;
      dropOwnedBalls(state, player);
      runtime.lavaPushCooldown[player.id] = LAVA_PUSH_COOLDOWN;
      emit(state, 'lava_burn', {
        pos: { x: player.pos.x, y: 0.5, z: player.pos.z },
        team: player.team,
        playerId: player.id,
        weather: 'volcano_eruption',
        intensity: 0.95,
      });
    }
  }
}

function advanceFireballs(state: MatchState, weather: ActiveWeatherState, runtime: WeatherRuntime, dt: number): void {
  for (let i = weather.fireballs.length - 1; i >= 0; i -= 1) {
    const fireball = weather.fireballs[i];
    if (!fireball) continue;
    fireball.elapsed += dt;
    const u = clamp(fireball.elapsed / fireball.flightDuration, 0, 1);
    const startY = fireball.startPos.y;
    fireball.pos.x = fireball.startPos.x + (fireball.targetPos.x - fireball.startPos.x) * u;
    fireball.pos.z = fireball.startPos.z + (fireball.targetPos.z - fireball.startPos.z) * u;
    fireball.pos.y = startY * (1 - u) + 4 * FIREBALL_PEAK * u * (1 - u);
    if (fireball.elapsed < fireball.flightDuration) continue;
    weather.fireballs.splice(i, 1);
    spawnLavaZone(state, weather, runtime, fireball.targetPos.x, fireball.targetPos.z);
  }
}

export function startWeatherFromCard(
  state: MatchState,
  team: TeamId,
  playerId: PlayerId,
  runtime: WeatherRuntime,
  rng: Rng,
): void {
  if (state.activeWeather) endActiveWeather(state);
  // No weather exists in the Mystic stadium.
  if (state.theme === 'mystic') return;
  const type = THEME_TO_WEATHER[state.theme];
  const duration = WEATHER_META[type].duration;
  const weather: ActiveWeatherState = {
    type,
    theme: state.theme,
    triggeredByTeam: team,
    triggeredByPlayerId: playerId,
    remaining: duration,
    duration,
    fireballs: [],
    lavaZones: [],
    iceCracks: [],
  };
  state.activeWeather = weather;

  if (type === 'volcano_eruption') {
    const burst = 1 + Math.floor(rng.next() * 2);
    for (let i = 0; i < burst; i += 1) spawnFireball(weather, runtime, rng);
    runtime.volcanoSpawnIn = rollVolcanoDelay(rng);
  } else if (type === 'ice_cracks') {
    weather.iceCracks = generateIceCracks(state, runtime, rng);
    resolveIceCrackCollisions(state);
  }

  emit(state, 'weather_start', {
    pos: { x: 0, y: 1.4, z: 0 },
    team,
    playerId,
    weather: type,
    theme: state.theme,
    intensity: 1,
  });
}

export function isHazardPoint(weather: ActiveWeatherState, x: number, z: number): boolean {
  if (weather.type === 'ice_cracks') {
    return weather.iceCracks.some(
      (c) => pointInPolygon(x, z, c.vertices) || closestPointOnPolygon(x, z, c.vertices).dist < BALL.RADIUS + 0.35,
    );
  }
  if (weather.type === 'volcano_eruption') {
    return weather.lavaZones.some((zZone) => Math.hypot(x - zZone.x, z - zZone.z) <= zZone.radius + BALL.RADIUS + 0.4);
  }
  return false;
}

function findSafeCenterRespawn(weather: ActiveWeatherState): Vec2 {
  if (!isHazardPoint(weather, 0, 0)) return { x: 0, z: 0 };
  const radii = [1.8, 3.0, 4.2];
  for (const r of radii) {
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      if (!isHazardPoint(weather, x, z)) return { x, z };
    }
  }
  return { x: 0, z: 0 };
}

function respawnSingleBallAtCenter(state: MatchState, weather: ActiveWeatherState, ball: BallState): void {
  if (ball.ownerId) {
    const owner = state.players.find((p) => p.id === ball.ownerId);
    if (owner) {
      owner.hasBall = false;
      owner.chargeType = 'none';
      owner.chargeRatio = 0;
    }
    ball.ownerId = null;
  }
  const safe = findSafeCenterRespawn(weather);
  ball.pos.x = safe.x;
  ball.pos.y = BALL.RADIUS + 0.65;
  ball.pos.z = safe.z;
  ball.vel.x = 0;
  ball.vel.y = 0;
  ball.vel.z = 0;
  ball.spin.x = 0;
  ball.spin.y = 0;
  ball.spin.z = 0;
  ball.homingTeam = null;
  ball.megaPower = false;
  syncBallSpeed(ball);
}

/**
 * Ice cracks swallow low/rolling balls (splash + center respawn).
 * Volcano lava pools incinerate low/rolling balls (burn + center respawn).
 * In multi-ball play, only the affected ball respawns.
 */
export function resolveBallWeatherHazards(state: MatchState, weather: ActiveWeatherState): void {
  const balls: BallState[] = [state.ball, ...state.extraBalls];

  if (weather.type === 'ice_cracks') {
    for (const ball of balls) {
      if (ball.homingTeam) continue;
      if (ball.pos.y > BALL.RADIUS + 0.3) continue;
      const hitCrack = weather.iceCracks.some((c) => pointInPolygon(ball.pos.x, ball.pos.z, c.vertices));
      if (!hitCrack) continue;
      const splashPos = { x: ball.pos.x, y: 0.06, z: ball.pos.z };
      emit(state, 'ball_splash', {
        pos: splashPos,
        weather: 'ice_cracks',
        theme: weather.theme,
        intensity: 1,
      });
      respawnSingleBallAtCenter(state, weather, ball);
    }
    return;
  }

  if (weather.type === 'volcano_eruption') {
    for (const ball of balls) {
      if (ball.homingTeam) continue;
      if (ball.pos.y > BALL.RADIUS + 0.35) continue;
      const hitLava = weather.lavaZones.some(
        (z) => Math.hypot(ball.pos.x - z.x, ball.pos.z - z.z) <= z.radius + BALL.RADIUS * 0.45,
      );
      if (!hitLava) continue;
      const burnPos = { x: ball.pos.x, y: 0.12, z: ball.pos.z };
      emit(state, 'ball_burn', {
        pos: burnPos,
        weather: 'volcano_eruption',
        theme: weather.theme,
        intensity: 1,
      });
      respawnSingleBallAtCenter(state, weather, ball);
    }
  }
}

export function tickWeather(state: MatchState, runtime: WeatherRuntime, rng: Rng, dt: number): void {
  const weather = state.activeWeather;
  if (!weather) return;
  weather.remaining -= dt;
  if (weather.remaining <= 0) {
    endActiveWeather(state);
    return;
  }
  if (weather.type === 'volcano_eruption') {
    advanceFireballs(state, weather, runtime, dt);
    runtime.volcanoSpawnIn -= dt;
    if (runtime.volcanoSpawnIn <= 0) {
      spawnFireball(weather, runtime, rng);
      runtime.volcanoSpawnIn = rollVolcanoDelay(rng);
    }
    resolveLavaContact(state, weather, runtime, dt);
    resolveBallWeatherHazards(state, weather);
  } else if (weather.type === 'ice_cracks') {
    resolveBallWeatherHazards(state, weather);
  }
}
