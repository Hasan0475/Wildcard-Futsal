import {
  ALL_STADIUM_THEMES,
  ALL_WILDCARD_ABILITIES,
  BALL,
  isWildcardFormat,
  MYSTIC,
  PITCH,
  teamAttackSign,
  WILDCARD,
  WILDCARD_META,
} from '../constants.ts';
import type {
  BallState,
  BaseStadiumTheme,
  MatchState,
  PlayerId,
  PlayerState,
  StadiumTheme,
  TeamId,
  WildcardAbility,
  WildcardCardKind,
  WildcardSpawnOptions,
} from '../types.ts';
import { syncBallSpeed } from '../physics/ball.ts';
import { clamp, type Rng } from '../physics/math.ts';
import {
  createWeatherRuntime,
  endActiveWeather,
  isHazardPoint,
  startWeatherFromCard,
  tickWeather,
  type WeatherRuntime,
} from './weather.ts';

export interface WildcardCounters {
  nextCardId: number;
  nextEffectId: number;
  shieldPushCooldown: Record<PlayerId, number>;
  /** Gold cards spawned with a guaranteed ability (manual trigger / tests). */
  forcedAbilityByCardId: Map<number, WildcardAbility>;
  weather: WeatherRuntime;
}

const CARD_SEPARATION = 2.8;

export function createWildcardCounters(): WildcardCounters {
  return {
    nextCardId: 1,
    nextEffectId: 1,
    shieldPushCooldown: {
      'blue-0': 0,
      'blue-1': 0,
      'blue-2': 0,
      'red-0': 0,
      'red-1': 0,
      'red-2': 0,
    },
    forcedAbilityByCardId: new Map(),
    weather: createWeatherRuntime(),
  };
}

export function syncWildcardCardAlias(state: MatchState): void {
  state.wildcardCard = state.wildcardCards[0] ?? null;
}

export function recomputeGoalScale(state: MatchState): void {
  let left = 1;
  let right = 1;
  for (const team of ['blue', 'red'] as const) {
    if (!hasTeamEffect(state, team, 'big_goal')) continue;
    const sign = teamAttackSign(team, state.sidesSwapped);
    if (sign > 0) right = WILDCARD.BIG_GOAL_WIDTH_SCALE;
    else left = WILDCARD.BIG_GOAL_WIDTH_SCALE;
  }
  state.goalScale.left = left;
  state.goalScale.right = right;
}

export function clearExtraBalls(state: MatchState): void {
  for (const ball of state.extraBalls) {
    if (!ball.ownerId) continue;
    const owner = state.players.find((p) => p.id === ball.ownerId);
    if (owner && state.ball.ownerId !== owner.id) owner.hasBall = false;
  }
  state.extraBalls = [];
}

/** Drop a second live ball near midfield. No-op when one is already in play or the phase is stopped. */
export function spawnExtraBall(state: MatchState, rng?: Rng): boolean {
  if (state.extraBalls.length > 0) return false;
  if (
    state.phase === 'kickoff' ||
    state.phase === 'halftime' ||
    state.phase === 'goal_scored' ||
    state.phase === 'full_time'
  ) {
    return false;
  }
  const jx = rng ? (rng.next() * 2 - 1) * 1.05 : 0.4;
  const jz = rng ? (rng.next() * 2 - 1) * 0.75 : -0.28;
  const ball: BallState = {
    pos: { x: jx, y: BALL.RADIUS + 0.2, z: jz },
    vel: {
      x: rng ? (rng.next() * 2 - 1) * 1.4 : 0.55,
      y: 3.4,
      z: rng ? (rng.next() * 2 - 1) * 1.4 : -0.4,
    },
    spin: { x: 0, y: 0, z: 0 },
    ownerId: null,
    lastTouchPlayerId: null,
    lastTouchTeam: null,
    speed: 0,
    homingTeam: null,
    megaPower: false,
  };
  syncBallSpeed(ball);
  state.extraBalls.push(ball);
  state.events.push({
    type: 'extra_ball_spawn',
    time: state.simTime,
    pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z },
    intensity: 0.9,
  });
  return true;
}

export function hasTeamEffect(
  state: MatchState,
  team: TeamId,
  ability: WildcardAbility,
): boolean {
  return state.activeWildcards.some(
    (e) => e.team === team && e.ability === ability && e.remaining > 0,
  );
}

export function hasPlayerInvincibleShield(
  state: MatchState,
  playerId: PlayerId,
): boolean {
  return state.activeWildcards.some(
    (e) =>
      e.ability === 'invincible_shield' &&
      e.playerId === playerId &&
      e.remaining > 0,
  );
}

export function playerWildcardSpeedMult(
  state: MatchState,
  player: PlayerState,
): number {
  // The Mystic stadium makes everyone faster, walking and sprinting.
  let mult = state.theme === 'mystic' ? MYSTIC.SPEED_MULT : 1;
  if (hasTeamEffect(state, player.team, 'turbo_speed')) {
    mult *= WILDCARD.TURBO_SPEED_MULT;
  }
  const opp: TeamId = player.team === 'blue' ? 'red' : 'blue';
  if (hasTeamEffect(state, opp, 'freeze_opponents')) {
    mult *= WILDCARD.FREEZE_SPEED_MULT;
  }
  return mult;
}

export function playerHasInfiniteStamina(
  state: MatchState,
  player: PlayerState,
): boolean {
  return (
    state.theme === 'mystic' ||
    hasTeamEffect(state, player.team, 'turbo_speed') ||
    hasPlayerInvincibleShield(state, player.id)
  );
}

export function consumeTeamHomingShot(
  state: MatchState,
  team: TeamId,
): boolean {
  const idx = state.activeWildcards.findIndex(
    (e) => e.team === team && e.ability === 'homing_shot' && e.remaining > 0,
  );
  if (idx < 0) return false;
  state.activeWildcards.splice(idx, 1);
  return true;
}

export function hasTeamMegaKick(state: MatchState, team: TeamId): boolean {
  return hasTeamEffect(state, team, 'mega_kick');
}

export function extraPlayerIdForTeam(team: TeamId): PlayerId {
  return team === 'blue' ? 'blue-2' : 'red-2';
}

export function pickRandomTheme(
  rng: Rng,
  exclude?: StadiumTheme,
): BaseStadiumTheme {
  const pool = exclude
    ? ALL_STADIUM_THEMES.filter((t) => t !== exclude)
    : [...ALL_STADIUM_THEMES];
  const idx = Math.floor(rng.next() * pool.length) % pool.length;
  return pool[idx] ?? 'grass_jungle';
}

export function rollNextWildcardDelay(rng: Rng, isFirst: boolean): number {
  const min = isFirst ? WILDCARD.FIRST_SPAWN_MIN : WILDCARD.SPAWN_INTERVAL_MIN;
  const max = isFirst ? WILDCARD.FIRST_SPAWN_MAX : WILDCARD.SPAWN_INTERVAL_MAX;
  return min + rng.next() * (max - min);
}

export function rollNextThemeShiftDelay(rng: Rng): number {
  return (
    WILDCARD.THEME_SHIFT_MIN +
    rng.next() * (WILDCARD.THEME_SHIFT_MAX - WILDCARD.THEME_SHIFT_MIN)
  );
}

function cardClearance(state: MatchState, x: number, z: number): number {
  if (state.activeWeather && isHazardPoint(state.activeWeather, x, z)) {
    return -10;
  }
  let minD = Infinity;
  for (const p of state.players) {
    minD = Math.min(minD, Math.hypot(p.pos.x - x, p.pos.z - z));
  }
  for (const card of state.wildcardCards) {
    minD = Math.min(minD, Math.hypot(card.pos.x - x, card.pos.z - z));
  }
  return minD;
}

function findCardSpot(state: MatchState, rng: Rng): { x: number; z: number } {
  let bestX = 0;
  let bestZ = 0;
  let bestClearance = -1;
  const consider = (x: number, z: number): void => {
    const clearance = cardClearance(state, x, z);
    if (clearance > bestClearance) {
      bestClearance = clearance;
      bestX = x;
      bestZ = z;
    }
  };
  for (let attempt = 0; attempt < 28; attempt += 1) {
    consider((rng.next() * 2 - 1) * 6.4, (rng.next() * 2 - 1) * 4.3);
    if (bestClearance >= CARD_SEPARATION) return { x: bestX, z: bestZ };
  }
  for (let ix = -6; ix <= 6; ix += 1.4) {
    for (let iz = -4; iz <= 4; iz += 1.4) {
      consider(ix, iz);
    }
  }
  return { x: bestX, z: bestZ };
}

function rollCardKind(state: MatchState, rng: Rng, requested?: WildcardCardKind): WildcardCardKind {
  // The Mystic stadium has no weather: only gold wildcards spawn there.
  if (state.theme === 'mystic') return 'gold';
  if (requested) return requested;
  return rng.next() < WILDCARD.WEATHER_CARD_CHANCE ? 'weather' : 'gold';
}

/**
 * Spawn a wave of gold and/or weather cards.
 * `count` omitted rolls 1..3. Cards stay at least ~2.8m apart, capped at MAX_CARDS_ON_PITCH.
 */
export function spawnWildcardCard(
  state: MatchState,
  rng: Rng,
  counters: WildcardCounters,
  opts?: WildcardSpawnOptions,
): void {
  const room = WILDCARD.MAX_CARDS_ON_PITCH - state.wildcardCards.length;
  if (room <= 0) return;
  const requested = opts?.count ?? 1 + Math.floor(rng.next() * 3);
  const count = Math.max(0, Math.min(requested, room));
  for (let i = 0; i < count; i += 1) {
    const kind = rollCardKind(state, rng, opts?.kind);
    const spot = findCardSpot(state, rng);
    const card = {
      id: counters.nextCardId++,
      kind,
      pos: { x: spot.x, y: 0.75, z: spot.z },
      spawnedAt: state.simTime,
    };
    state.wildcardCards.push(card);
    if (kind === 'gold' && opts?.ability) {
      counters.forcedAbilityByCardId.set(card.id, opts.ability);
    }
    state.events.push({
      type: 'wildcard_spawn',
      time: state.simTime,
      pos: { x: spot.x, y: 0.75, z: spot.z },
      cardKind: kind,
      ability: kind === 'gold' ? opts?.ability : undefined,
      intensity: 0.85,
    });
  }
  syncWildcardCardAlias(state);
}

function spawnExtraTeammate(state: MatchState, team: TeamId): void {
  const id = extraPlayerIdForTeam(team);
  if (state.players.some((p) => p.id === id)) return;
  const attack = teamAttackSign(team, state.sidesSwapped);
  const x = -attack * 4.8;
  const z = -attack * 2.2;
  const extra: PlayerState = {
    id,
    team,
    slotIndex: 2,
    jerseyNumber: 99,
    pos: { x, y: 0, z },
    vel: { x: 0, y: 0, z: 0 },
    facing: attack > 0 ? 0 : Math.PI,
    stamina: 1,
    hasBall: false,
    action: 'idle',
    chargeType: 'none',
    chargeRatio: 0,
    tackleTimer: 0,
    tackleCooldown: 0,
    recoveryTimer: 0,
    stealImmunityTimer: 0,
    controlledBy: 'ai',
    aiRole: 'support',
    stridePhase: 0,
    isExtraTeammate: true,
  };
  state.players.push(extra);
}

export function removeExtraTeammate(state: MatchState, team: TeamId): void {
  const id = extraPlayerIdForTeam(team);
  const idx = state.players.findIndex((p) => p.id === id);
  if (idx < 0) return;
  if (state.ball.ownerId === id) {
    state.ball.ownerId = null;
  }
  for (const ball of state.extraBalls) {
    if (ball.ownerId === id) ball.ownerId = null;
  }
  state.players.splice(idx, 1);
}

function pickSurpriseAbility(
  state: MatchState,
  team: TeamId,
  rng: Rng,
): WildcardAbility {
  const activeForTeam = new Set(
    state.activeWildcards
      .filter((e) => e.team === team)
      .map((e) => e.ability),
  );
  const fresh = ALL_WILDCARD_ABILITIES.filter((a) => !activeForTeam.has(a));
  const pool = fresh.length > 0 ? fresh : [...ALL_WILDCARD_ABILITIES];
  const idx = Math.floor(rng.next() * pool.length) % pool.length;
  return pool[idx] ?? 'turbo_speed';
}

export function activateWildcardAbility(
  state: MatchState,
  collector: PlayerState,
  ability: WildcardAbility,
  counters: WildcardCounters,
): void {
  const meta = WILDCARD_META[ability];
  // Refresh existing same-ability effect for the same team rather than duplicating
  const existing = state.activeWildcards.find(
    (e) => e.team === collector.team && e.ability === ability,
  );
  if (existing) {
    existing.playerId = collector.id;
    existing.remaining = meta.duration;
    existing.duration = meta.duration;
  } else {
    state.activeWildcards.push({
      id: counters.nextEffectId++,
      ability,
      team: collector.team,
      playerId: collector.id,
      remaining: meta.duration,
      duration: meta.duration,
    });
  }

  if (ability === 'extra_teammate') {
    spawnExtraTeammate(state, collector.team);
  } else if (ability === 'extra_ball') {
    spawnExtraBall(state);
  } else if (ability === 'big_goal') {
    recomputeGoalScale(state);
  } else if (ability === 'turbo_speed') {
    for (const p of state.players) {
      if (p.team === collector.team) p.stamina = 1;
    }
  } else if (ability === 'invincible_shield') {
    collector.stamina = 1;
    collector.stealImmunityTimer = Math.max(collector.stealImmunityTimer, 0.5);
  }

  state.events.push({
    type: 'wildcard_pickup',
    time: state.simTime,
    pos: { x: collector.pos.x, y: 0.75, z: collector.pos.z },
    team: collector.team,
    playerId: collector.id,
    ability,
    cardKind: 'gold',
    intensity: 1,
  });
}

export function triggerThemeShiftNow(
  state: MatchState,
  rng: Rng,
  explicitTheme?: StadiumTheme,
): void {
  if (state.activeWeather) endActiveWeather(state);
  const nextTheme = explicitTheme ?? pickRandomTheme(rng, state.theme);
  state.theme = nextTheme;
  state.nextThemeShiftIn = rollNextThemeShiftDelay(rng);
  state.mysticRemaining = nextTheme === 'mystic' ? MYSTIC.DURATION : 0;
  if (nextTheme === 'mystic') state.mysticUsed = true;
  state.events.push({
    type: 'theme_shift',
    time: state.simTime,
    pos: { x: 0, y: 1, z: 0 },
    theme: nextTheme,
    intensity: 1,
  });
}

/** Send the match back to a random regular stadium if it is in the Mystic one. */
export function leaveMysticIfActive(state: MatchState, rng: Rng): void {
  if (state.theme === 'mystic') triggerThemeShiftNow(state, rng);
}

/**
 * A weather card normally starts the current stadium's weather. Once per match,
 * in Wildcard mode, it instead has a small chance to open the Mystic stadium.
 */
export function rollMystic(state: MatchState, rng: Rng): boolean {
  if (state.mysticUsed || state.theme === 'mystic' || !isWildcardFormat(state.config.format)) return false;
  return rng.next() < MYSTIC.CHANCE;
}

export function resolveInvinciblePushbacks(
  state: MatchState,
  counters: WildcardCounters,
  dt: number,
): void {
  const ids: PlayerId[] = [
    'blue-0',
    'blue-1',
    'blue-2',
    'red-0',
    'red-1',
    'red-2',
  ];
  for (const id of ids) {
    counters.shieldPushCooldown[id] = Math.max(
      0,
      counters.shieldPushCooldown[id] - dt,
    );
  }

  for (const eff of state.activeWildcards) {
    if (eff.ability !== 'invincible_shield' || eff.remaining <= 0) continue;
    const hero = state.players.find((p) => p.id === eff.playerId);
    if (!hero) continue;

    // Keep hero immune to tackles and energized
    hero.stealImmunityTimer = Math.max(hero.stealImmunityTimer, 0.25);

    for (const opp of state.players) {
      if (opp.team === hero.team) continue;
      if (counters.shieldPushCooldown[opp.id] > 0) continue;

      const dx = opp.pos.x - hero.pos.x;
      const dz = opp.pos.z - hero.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > WILDCARD.SHIELD_PUSH_RADIUS) continue;

      let nx = dist > 1e-4 ? dx / dist : Math.cos(hero.facing);
      let nz = dist > 1e-4 ? dz / dist : Math.sin(hero.facing);
      const nLen = Math.hypot(nx, nz) || 1;
      nx /= nLen;
      nz /= nLen;

      // Blast opponent back & briefly stun them
      opp.vel.x = nx * WILDCARD.SHIELD_PUSH_SPEED;
      opp.vel.z = nz * WILDCARD.SHIELD_PUSH_SPEED;
      opp.pos.x = clamp(
        opp.pos.x + nx * 0.45,
        -PITCH.HALF_LENGTH + 0.5,
        PITCH.HALF_LENGTH - 0.5,
      );
      opp.pos.z = clamp(
        opp.pos.z + nz * 0.45,
        -PITCH.HALF_WIDTH + 0.5,
        PITCH.HALF_WIDTH - 0.5,
      );
      opp.action = 'stunned';
      opp.recoveryTimer = WILDCARD.SHIELD_STUN_DURATION;
      opp.tackleTimer = 0;
      opp.chargeType = 'none';
      opp.chargeRatio = 0;
      counters.shieldPushCooldown[opp.id] = 0.55;

      // Dislodge whichever ball the pushed opponent was carrying.
      const carried =
        state.ball.ownerId === opp.id
          ? state.ball
          : state.extraBalls.find((b) => b.ownerId === opp.id);
      if (carried) {
        opp.hasBall = false;
        const heroAlready =
          state.ball.ownerId === hero.id || state.extraBalls.some((b) => b.ownerId === hero.id);
        if (!heroAlready) {
          carried.ownerId = hero.id;
          hero.hasBall = true;
          carried.lastTouchPlayerId = hero.id;
          carried.lastTouchTeam = hero.team;
        } else {
          carried.ownerId = null;
        }
      }

      state.events.push({
        type: 'shield_push',
        time: state.simTime,
        pos: { x: opp.pos.x, y: 0.6, z: opp.pos.z },
        team: hero.team,
        playerId: hero.id,
        intensity: 0.9,
      });
    }
  }
}

function resolveCardPickups(state: MatchState, rng: Rng, counters: WildcardCounters): void {
  if (state.wildcardCards.length === 0) return;
  const claims: Array<{ cardId: number; player: PlayerState; dist: number }> = [];
  for (const card of state.wildcardCards) {
    let best: PlayerState | null = null;
    let bestDist: number = WILDCARD.PICKUP_RADIUS;
    for (const p of state.players) {
      const d = Math.hypot(p.pos.x - card.pos.x, p.pos.z - card.pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    if (best) claims.push({ cardId: card.id, player: best, dist: bestDist });
  }
  claims.sort((a, b) => a.dist - b.dist);
  const usedPlayers = new Set<PlayerId>();
  const removeIds = new Set<number>();
  for (const claim of claims) {
    if (usedPlayers.has(claim.player.id) || removeIds.has(claim.cardId)) continue;
    const card = state.wildcardCards.find((c) => c.id === claim.cardId);
    if (!card) continue;
    usedPlayers.add(claim.player.id);
    removeIds.add(card.id);
    if (card.kind === 'weather') {
      state.events.push({
        type: 'wildcard_pickup',
        time: state.simTime,
        pos: { x: claim.player.pos.x, y: 0.75, z: claim.player.pos.z },
        team: claim.player.team,
        playerId: claim.player.id,
        cardKind: 'weather',
        intensity: 1,
      });
      if (rollMystic(state, rng)) {
        triggerThemeShiftNow(state, rng, 'mystic');
        // Any other weather cards vanish: there is no weather in the Mystic stadium.
        for (const other of state.wildcardCards) if (other.kind === 'weather') removeIds.add(other.id);
      } else {
        startWeatherFromCard(state, claim.player.team, claim.player.id, counters.weather, rng);
      }
    } else {
      const forced = counters.forcedAbilityByCardId.get(card.id);
      counters.forcedAbilityByCardId.delete(card.id);
      const chosen = forced ?? pickSurpriseAbility(state, claim.player.team, rng);
      activateWildcardAbility(state, claim.player, chosen, counters);
    }
  }
  if (removeIds.size === 0) return;
  state.wildcardCards = state.wildcardCards.filter((c) => !removeIds.has(c.id));
  syncWildcardCardAlias(state);
}

export function tickWildcardSystem(
  state: MatchState,
  rng: Rng,
  dt: number,
  counters: WildcardCounters,
): void {
  // Decay active wildcard timers in playing/overtime
  if (state.phase === 'playing' || state.phase === 'overtime') {
    for (let i = state.activeWildcards.length - 1; i >= 0; i -= 1) {
      const eff = state.activeWildcards[i];
      if (!eff) continue;
      eff.remaining -= dt;
      if (eff.remaining <= 0) {
        state.activeWildcards.splice(i, 1);
        if (eff.ability === 'extra_teammate') {
          removeExtraTeammate(state, eff.team);
        } else if (eff.ability === 'extra_ball') {
          const other: TeamId = eff.team === 'blue' ? 'red' : 'blue';
          if (!hasTeamEffect(state, other, 'extra_ball')) clearExtraBalls(state);
        } else if (eff.ability === 'big_goal') {
          recomputeGoalScale(state);
        }
        state.events.push({
          type: 'wildcard_expire',
          time: state.simTime,
          pos: { x: 0, y: 0, z: 0 },
          team: eff.team,
          playerId: eff.playerId,
          ability: eff.ability,
          intensity: 0.35,
        });
      }
    }

    resolveCardPickups(state, rng, counters);
    resolveInvinciblePushbacks(state, counters, dt);
    tickWeather(state, counters.weather, rng, dt);

    if (hasTeamEffect(state, 'blue', 'extra_ball') || hasTeamEffect(state, 'red', 'extra_ball')) {
      spawnExtraBall(state, rng);
    }
    recomputeGoalScale(state);

    // Wildcard mode: cards every 24–38s (first wave 14–22s), 1–3 at a time, plus theme shifts.
    if (isWildcardFormat(state.config.format)) {
      state.nextWildcardIn -= dt;
      if (state.nextWildcardIn <= 0) {
        spawnWildcardCard(state, rng, counters);
        state.nextWildcardIn = rollNextWildcardDelay(rng, false);
      }

      if (state.theme === 'mystic') {
        // The Mystic stadium lasts a fixed 90s of match clock, then returns to a
        // random regular stadium. The clock only runs during live play.
        if (state.phase === 'playing') {
          state.mysticRemaining -= dt;
          if (state.mysticRemaining <= 0) triggerThemeShiftNow(state, rng);
        }
      } else {
        state.nextThemeShiftIn -= dt;
        if (state.nextThemeShiftIn <= 0) {
          triggerThemeShiftNow(state, rng);
        }
      }
    }
  }
}
