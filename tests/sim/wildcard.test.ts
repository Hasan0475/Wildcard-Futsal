import { describe, expect, it } from 'vitest';
import { BALL, createEmptyInput, MATCH, PITCH, PLAYER, WILDCARD } from '../../src/sim/constants.ts';
import { createSimulationEngine } from '../../src/sim/createEngine.ts';
import { scoringTeamForBall } from '../../src/sim/physics/ball.ts';
import type { MatchState, StadiumTheme, Vec2, WeatherEffectType } from '../../src/sim/types.ts';
import { DT, fireShot, stepN, until, waitUntilPlaying } from './helpers.ts';

describe('wildcard mode & stadium themes', () => {
  it('runs two 5-minute halves with halftime break in wildcard format', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 42,
      keepers: false,
    });
    const init = engine.getState();
    expect(init.half).toBe(1);
    expect(init.clockRemaining).toBe(MATCH.WILDCARD_HALF_SECONDS);

    // Fast-forward near end of 1st half (0.1s left)
    const live = waitUntilPlaying(engine);
    live.clockRemaining = 0.08;

    const halfTime = until(engine, (s) => s.phase === 'halftime', 30);
    expect(halfTime.phase).toBe('halftime');
    expect(halfTime.events.some((e) => e.type === 'halftime')).toBe(true);

    // After halftime duration, transitions to Half 2 kickoff with fresh 5:00 clock & swapped sides!
    const secondHalfKickoff = until(
      engine,
      (s) => s.phase === 'kickoff' && s.half === 2,
      240,
    );
    expect(secondHalfKickoff.half).toBe(2);
    expect(secondHalfKickoff.sidesSwapped).toBe(true);
    expect(secondHalfKickoff.clockRemaining).toBe(MATCH.WILDCARD_HALF_SECONDS);
    expect(secondHalfKickoff.kickoffTeam).toBe('red');

    // Verify Blue is now on the RIGHT (+X) facing left (-X), and Red is on the LEFT (-X) facing right (+X)
    const blue0 = secondHalfKickoff.players.find((p) => p.id === 'blue-0')!;
    const red0 = secondHalfKickoff.players.find((p) => p.id === 'red-0')!;
    expect(blue0.pos.x).toBeGreaterThan(0);
    expect(red0.pos.x).toBeLessThan(0);
    expect(blue0.facing).toBeCloseTo(Math.PI, 4);
    expect(red0.facing).toBeCloseTo(0, 4);

    // Verify scoring into the LEFT goal (-X) now awards a goal to BLUE in the 2nd half!
    const secondLive = waitUntilPlaying(engine);
    const b0 = secondLive.players.find((p) => p.id === 'blue-0')!;
    for (const p of secondLive.players) {
      if (p.team === 'red') p.pos.z = 4.8;
    }
    b0.pos.x = -6.5;
    b0.pos.z = 0;
    b0.facing = Math.PI;
    secondLive.ball.pos.x = -7.1;
    secondLive.ball.pos.z = 0;
    secondLive.ball.ownerId = 'blue-0';
    b0.hasBall = true;
    engine.updateTuning({ shotMinSpeed: 24, shotMaxSpeed: 24, shotMaxLoft: 0, shotAssistWeight: 0.4 });
    fireShot(engine, 0, -1, 0);
    const goalState = until(engine, (s) => s.phase === 'goal_scored', 150);
    expect(goalState.score.blue).toBe(1);
    expect(goalState.lastScoringTeam).toBe('blue');
    expect(goalState.ball.pos.x).toBeLessThan(-10.5);
  });

  it('honors chosen stadium theme in standard modes and randomly shifts themes in wildcard', () => {
    const standard = createSimulationEngine({
      mode: '1p_ai',
      format: 'timed_2m',
      theme: 'fire_volcano',
      seed: 5,
    });
    expect(standard.getState().theme).toBe('fire_volcano');

    const wild = createSimulationEngine({
      mode: '1p_ai',
      format: 'wildcard',
      seed: 77,
    });
    const startTheme = wild.getState().theme;
    const live = waitUntilPlaying(wild);
    live.nextThemeShiftIn = 0.05;

    const shifted = until(
      wild,
      (s) => s.events.some((e) => e.type === 'theme_shift'),
      30,
    );
    expect(shifted.theme).not.toBe(startTheme);
    expect(shifted.events.some((e) => e.type === 'theme_shift' && e.theme === shifted.theme)).toBe(
      true,
    );
  });

  it('spawns a wildcard card automatically and grants unmissable homing shot on pickup', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 99,
    });
    const live = waitUntilPlaying(engine);
    engine.triggerWildcardSpawn?.('homing_shot');
    expect(live.wildcardCard).not.toBeNull();

    // Move blue-0 directly onto the card to pick it up
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;

    const picked = engine.step({ humans: {} }, DT);
    expect(picked.wildcardCard).toBeNull();
    expect(
      picked.activeWildcards.some(
        (e) => e.ability === 'homing_shot' && e.team === 'blue',
      ),
    ).toBe(true);

    // Give blue-0 the ball near midfield and shoot wildly sideways — homing must still score!
    const b0 = picked.players.find((p) => p.id === 'blue-0')!;
    b0.pos.x = 1.5;
    b0.pos.z = 3.5;
    picked.ball.ownerId = 'blue-0';
    b0.hasBall = true;

    fireShot(engine, 0, 0, 1); // aimed straight down toward sideline!
    const goalState = until(engine, (s) => s.phase === 'goal_scored', 150);
    expect(goalState.phase).toBe('goal_scored');
    expect(goalState.score.blue).toBe(1);
  });

  it('pushes opponents away violently when touching a glowing invincible_shield player', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 105,
    });
    const live = waitUntilPlaying(engine);
    engine.triggerWildcardSpawn?.('invincible_shield');

    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;
    engine.step({ humans: {} }, DT);

    // Place red-0 right next to glowing blue-0
    const red0 = live.players.find((p) => p.id === 'red-0')!;
    red0.pos.x = blue0.pos.x + 0.7;
    red0.pos.z = blue0.pos.z;

    const after = engine.step({ humans: {} }, DT);
    const pushedRed = after.players.find((p) => p.id === 'red-0')!;
    expect(after.events.some((e) => e.type === 'shield_push')).toBe(true);
    expect(pushedRed.action).toBe('stunned');
    expect(Math.hypot(pushedRed.vel.x, pushedRed.vel.z)).toBeGreaterThan(8);
  });

  it('spawns a temporary 3rd AI teammate on extra_teammate and removes it on expiry', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'medium',
      format: 'wildcard',
      seed: 111,
    });
    const live = waitUntilPlaying(engine);
    expect(live.players.length).toBe(4);

    engine.triggerWildcardSpawn?.('extra_teammate');
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;

    const withBackup = engine.step({ humans: {} }, DT);
    expect(withBackup.players.length).toBe(5);
    expect(withBackup.players.some((p) => p.id === 'blue-2' && p.isExtraTeammate)).toBe(true);

    // Step briefly to ensure 3v2 AI runs cleanly with zero NaNs
    for (let i = 0; i < 30; i += 1) {
      const s = engine.step({ humans: {} }, DT);
      expect(Number.isFinite(s.ball.pos.x)).toBe(true);
    }

    // Expire the extra_teammate buff
    const eff = engine.getState().activeWildcards.find((e) => e.ability === 'extra_teammate')!;
    eff.remaining = 0.01;
    const expired = engine.step({ humans: {} }, DT);
    expect(expired.players.length).toBe(4);
    expect(expired.players.some((p) => p.id === 'blue-2')).toBe(false);
  });

  it('keeps the human on their own player when the bonus teammate receives their pass', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'medium',
      format: 'wildcard',
      seed: 5,
      keepers: false,
    });
    const live = waitUntilPlaying(engine);
    engine.triggerWildcardSpawn?.('extra_teammate');
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;
    engine.step({ humans: {} }, DT);

    // Bonus teammate stands in the passing lane between the two regular players.
    const spots = { 'blue-0': [-3, 0], 'blue-2': [-0.5, 0], 'blue-1': [4, 0], 'red-0': [8, 5], 'red-1': [8, -5] };
    for (const [id, [x, z]] of Object.entries(spots)) {
      const p = live.players.find((q) => q.id === id)!;
      p.pos.x = x!;
      p.pos.z = z!;
      p.vel.x = 0;
      p.vel.z = 0;
    }
    blue0.facing = 0;
    live.ball.ownerId = 'blue-0';
    live.ball.pos.x = -2.4;
    live.ball.pos.z = 0;

    engine.step({ humans: { 0: { ...createEmptyInput(), passPressed: true, passHeld: true } } }, DT);
    engine.step({ humans: { 0: { ...createEmptyInput(), passReleased: true } } }, DT);
    const received = until(engine, (s) => s.ball.ownerId === 'blue-2', 60);
    expect(received.ball.ownerId).toBe('blue-2');

    received.activeWildcards.find((e) => e.ability === 'extra_teammate')!.remaining = 0.01;
    const expired = engine.step({ humans: {} }, DT);
    expect(expired.players.some((p) => p.id === 'blue-2')).toBe(false);
    expect(expired.players.find((p) => p.id === expired.activeHumanPlayers[0])?.controlledBy).toBe(0);
  });

  it('boosts movement speed and preserves stamina with turbo_speed wildcard', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 120,
    });
    const live = waitUntilPlaying(engine);
    engine.triggerWildcardSpawn?.('turbo_speed');

    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;
    engine.step({ humans: {} }, DT);

    // Sprint right for 25 ticks
    const inp = { ...createEmptyInput(), moveX: 1, sprint: true };
    let last = engine.getState();
    for (let i = 0; i < 25; i += 1) {
      last = engine.step({ humans: { 0: inp } }, DT);
    }
    const runner = last.players.find((p) => p.id === 'blue-0')!;
    expect(runner.vel.x).toBeGreaterThan(last.tuning.playerSprintSpeed * 1.2);
    expect(runner.stamina).toBe(1);
    expect(WILDCARD.FIRST_SPAWN_MIN).toBe(14);
    expect(WILDCARD.FIRST_SPAWN_MAX).toBe(22);
    expect(WILDCARD.SPAWN_INTERVAL_MIN).toBe(24);
    expect(WILDCARD.SPAWN_INTERVAL_MAX).toBe(38);
  });

  it('spawns 1–3 gold or weather cards more often and keeps them spaced', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 21,
    });
    const init = engine.getState();
    expect(init.nextWildcardIn).toBeGreaterThanOrEqual(WILDCARD.FIRST_SPAWN_MIN);
    expect(init.nextWildcardIn).toBeLessThanOrEqual(WILDCARD.FIRST_SPAWN_MAX);
    expect(init.wildcardCards).toEqual([]);
    expect(init.wildcardCard).toBeNull();

    const live = waitUntilPlaying(engine);
    live.nextWildcardIn = 0.01;
    const wave = engine.step({ humans: {} }, DT);
    expect(wave.wildcardCards.length).toBeGreaterThanOrEqual(1);
    expect(wave.wildcardCards.length).toBeLessThanOrEqual(3);
    expect(wave.wildcardCard?.id).toBe(wave.wildcardCards[0]?.id);
    expect(wave.events.filter((e) => e.type === 'wildcard_spawn').length).toBe(wave.wildcardCards.length);
    for (const card of wave.wildcardCards) {
      expect(card.kind === 'gold' || card.kind === 'weather').toBe(true);
    }
    expect(minCardGap(wave)).toBeGreaterThanOrEqual(2.75);

    wave.wildcardCards = [];
    wave.wildcardCard = null;
    engine.triggerWildcardSpawn?.({ kind: 'gold', count: 3 });
    const gold = engine.getState();
    expect(gold.wildcardCards).toHaveLength(3);
    expect(gold.wildcardCards.every((c) => c.kind === 'gold')).toBe(true);
    expect(gold.wildcardCard).toBe(gold.wildcardCards[0]);
    expect(minCardGap(gold)).toBeGreaterThanOrEqual(2.75);

    engine.triggerWildcardSpawn?.({ kind: 'weather', count: 3 });
    const capped = engine.getState();
    expect(capped.wildcardCards.length).toBe(WILDCARD.MAX_CARDS_ON_PITCH);
    expect(capped.wildcardCards.some((c) => c.kind === 'weather')).toBe(true);
    expect(capped.wildcardCard?.id).toBe(capped.wildcardCards[0]?.id);
    expect(minCardGap(capped)).toBeGreaterThanOrEqual(2.75);

    const forced = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_2m',
      theme: 'grass_jungle',
      seed: 3,
    });
    waitUntilPlaying(forced);
    forced.triggerWildcardSpawn?.('turbo_speed');
    const one = forced.getState();
    expect(one.wildcardCards).toHaveLength(1);
    expect(one.wildcardCards[0]?.kind).toBe('gold');
    expect(one.wildcardCard?.id).toBe(one.wildcardCards[0]?.id);
  });

  it('lets either ball be dribbled and scored, and clears the extra ball on expiry', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 64,
      keepers: false,
    });
    const live = waitUntilPlaying(engine);
    engine.triggerWildcardSpawn?.('extra_ball');
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;
    const spawned = engine.step({ humans: {} }, DT);
    expect(spawned.events.some((e) => e.type === 'extra_ball_spawn')).toBe(true);
    expect(spawned.extraBalls).toHaveLength(1);
    expect(spawned.activeWildcards.some((e) => e.ability === 'extra_ball' && e.team === 'blue')).toBe(true);

    const extra = spawned.extraBalls[0]!;
    extra.pos.x = blue0.pos.x + 0.2;
    extra.pos.z = blue0.pos.z;
    extra.pos.y = BALL.RADIUS;
    extra.vel.x = 0;
    extra.vel.y = 0;
    extra.vel.z = 0;
    spawned.ball.ownerId = 'blue-0';
    blue0.hasBall = true;
    const stillOne = engine.step({ humans: {} }, DT);
    expect(stillOne.ball.ownerId).toBe('blue-0');
    expect(stillOne.extraBalls[0]?.ownerId ?? null).toBeNull();

    stillOne.ball.ownerId = null;
    stillOne.ball.pos.x = -8;
    stillOne.ball.pos.z = 5;
    stillOne.ball.pos.y = BALL.RADIUS;
    blue0.hasBall = false;
    const loose = stillOne.extraBalls[0]!;
    loose.pos.x = blue0.pos.x;
    loose.pos.z = blue0.pos.z;
    loose.pos.y = BALL.RADIUS;
    loose.vel.x = 0;
    loose.vel.y = 0;
    loose.vel.z = 0;
    const held = engine.step({ humans: {} }, DT);
    expect(held.extraBalls[0]?.ownerId).toBe('blue-0');
    expect(held.ball.ownerId).toBeNull();
    expect(held.players.find((p) => p.id === 'blue-0')?.hasBall).toBe(true);

    const beforeX = held.extraBalls[0]!.pos.x;
    const sprint = { ...createEmptyInput(), moveX: 1, sprint: true };
    let dribble = held;
    for (let i = 0; i < 20; i += 1) {
      dribble = engine.step({ humans: { 0: sprint } }, DT);
    }
    expect(dribble.extraBalls[0]?.ownerId).toBe('blue-0');
    expect(dribble.extraBalls[0]!.pos.x).toBeGreaterThan(beforeX + 0.35);

    const carrier = dribble.players.find((p) => p.id === 'blue-0')!;
    carrier.pos.x = 6.4;
    carrier.pos.z = 0;
    carrier.facing = 0;
    carrier.hasBall = true;
    const shotBall = dribble.extraBalls[0]!;
    shotBall.ownerId = 'blue-0';
    shotBall.pos.x = 7.05;
    shotBall.pos.z = 0;
    shotBall.pos.y = BALL.RADIUS;
    shotBall.vel.x = 0;
    shotBall.vel.y = 0;
    shotBall.vel.z = 0;
    dribble.ball.ownerId = null;
    dribble.ball.pos.x = -8;
    dribble.ball.pos.z = 4.5;
    for (const p of dribble.players) {
      if (p.id === 'blue-0') continue;
      p.pos.x = -8;
      p.pos.z = p.team === 'red' ? 4.6 : -4.6;
    }
    engine.updateTuning({ shotMinSpeed: 26, shotMaxSpeed: 26, shotMaxLoft: 0.2, shotAssistWeight: 0.15, shotChargeTime: 0.05 });
    fireShot(engine, 0, 1, 0);
    const scored = until(engine, (s) => s.phase === 'goal_scored', 160);
    expect(scored.score.blue).toBeGreaterThanOrEqual(1);
    expect(scored.extraBalls).toHaveLength(0);
    expect(scored.events.some((e) => e.type === 'goal' && e.pointsAwarded === 1)).toBe(true);

    const resumed = until(
      engine,
      (s) => s.phase === 'playing' && s.extraBalls.length === 1,
      500,
    );
    expect(resumed.extraBalls).toHaveLength(1);

    const short = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 65,
    });
    const shortLive = waitUntilPlaying(short);
    short.triggerWildcardSpawn?.('extra_ball');
    const p0 = shortLive.players.find((p) => p.id === 'blue-0')!;
    p0.pos.x = shortLive.wildcardCard!.pos.x;
    p0.pos.z = shortLive.wildcardCard!.pos.z;
    const withBall = short.step({ humans: {} }, DT);
    expect(withBall.extraBalls).toHaveLength(1);
    const eff = withBall.activeWildcards.find((e) => e.ability === 'extra_ball')!;
    eff.remaining = 0.01;
    const expired = short.step({ humans: {} }, DT);
    expect(expired.extraBalls).toHaveLength(0);
    expect(expired.events.some((e) => e.type === 'wildcard_expire' && e.ability === 'extra_ball')).toBe(true);
  });

  it('awards two points when double_points is active', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 77,
      keepers: false,
    });
    const live = waitUntilPlaying(engine);
    engine.triggerWildcardSpawn?.('double_points');
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;
    engine.step({ humans: {} }, DT);

    for (const p of live.players) {
      if (p.team === 'red' || p.id === 'blue-1') {
        p.pos.x = -8;
        p.pos.z = p.id === 'blue-1' ? -4.5 : 4.6;
      }
    }
    blue0.pos.x = 6.5;
    blue0.pos.z = 0;
    blue0.facing = 0;
    blue0.hasBall = true;
    live.ball.ownerId = 'blue-0';
    live.ball.pos.x = 7.1;
    live.ball.pos.y = BALL.RADIUS;
    live.ball.pos.z = 0;
    live.ball.vel.x = 0;
    live.ball.vel.y = 0;
    live.ball.vel.z = 0;
    engine.updateTuning({ shotMinSpeed: 26, shotMaxSpeed: 26, shotMaxLoft: 0.15, shotAssistWeight: 0.2, shotChargeTime: 0.05 });
    fireShot(engine, 0, 1, 0);
    const scored = until(engine, (s) => s.phase === 'goal_scored', 160);
    expect(scored.score.blue).toBe(2);
    expect(scored.lastGoalPoints).toBe(2);
    expect(scored.events.some((e) => e.type === 'goal' && e.pointsAwarded === 2 && e.team === 'blue')).toBe(true);
  });

  it('enlarges the goal the big_goal team attacks so a wide shot scores', () => {
    const wide = { pos: { x: 11.35, y: 0.4, z: 2.2 }, vel: { x: 8, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 }, ownerId: null, lastTouchPlayerId: null, lastTouchTeam: null, speed: 8 };
    expect(scoringTeamForBall(wide)).toBeNull();
    expect(scoringTeamForBall(wide, false, { left: 1, right: WILDCARD.BIG_GOAL_WIDTH_SCALE })).toBe('blue');
    expect(PITCH.GOAL_HALF_WIDTH * WILDCARD.BIG_GOAL_WIDTH_SCALE).toBeGreaterThan(2.2);

    const blocked = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_2m',
      theme: 'grass_jungle',
      seed: 9,
    });
    const plain = waitUntilPlaying(blocked);
    parkEveryone(plain);
    plain.ball.ownerId = null;
    plain.ball.pos.x = 9.3;
    plain.ball.pos.y = 0.4;
    plain.ball.pos.z = 2.2;
    plain.ball.vel.x = 22;
    plain.ball.vel.y = 0;
    plain.ball.vel.z = 0;
    blocked.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0, playerAccel: 0, tackleSpeed: 0 });
    const missed = stepN(blocked, 40);
    expect(missed.phase).not.toBe('goal_scored');
    expect(missed.score.blue).toBe(0);
    expect(missed.ball.pos.x).toBeLessThan(PITCH.HALF_LENGTH);

    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 18,
    });
    const live = waitUntilPlaying(engine);
    engine.triggerWildcardSpawn?.('big_goal');
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;
    const picked = engine.step({ humans: {} }, DT);
    expect(picked.goalScale.right).toBeCloseTo(WILDCARD.BIG_GOAL_WIDTH_SCALE, 5);
    expect(picked.goalScale.left).toBeCloseTo(1, 5);

    picked.sidesSwapped = true;
    const flipped = engine.step({ humans: {} }, DT);
    expect(flipped.goalScale.left).toBeCloseTo(WILDCARD.BIG_GOAL_WIDTH_SCALE, 5);
    expect(flipped.goalScale.right).toBeCloseTo(1, 5);
    flipped.sidesSwapped = false;
    const restored = engine.step({ humans: {} }, DT);
    expect(restored.goalScale.right).toBeCloseTo(WILDCARD.BIG_GOAL_WIDTH_SCALE, 5);
    expect(restored.goalScale.left).toBeCloseTo(1, 5);

    parkEveryone(restored);
    restored.ball.ownerId = null;
    restored.ball.pos.x = 9.3;
    restored.ball.pos.y = 0.4;
    restored.ball.pos.z = 2.2;
    restored.ball.vel.x = 22;
    restored.ball.vel.y = 0;
    restored.ball.vel.z = 0;
    restored.ball.lastTouchPlayerId = 'blue-0';
    restored.ball.lastTouchTeam = 'blue';
    engine.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0, playerAccel: 0, tackleSpeed: 0 });
    const scored = until(engine, (s) => s.phase === 'goal_scored', 50);
    expect(scored.phase).toBe('goal_scored');
    expect(scored.score.blue).toBe(1);
    expect(scored.lastGoalPoints).toBe(1);
    expect(scored.events.some((e) => e.type === 'goal' && e.pointsAwarded === 1)).toBe(true);
  });

  it('rains fireballs into lava that burns and shoves players', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_2m',
      theme: 'fire_volcano',
      seed: 12,
    });
    const live = pickupWeather(engine);
    expect(live.activeWeather?.type).toBe('volcano_eruption');
    expect(live.activeWeather?.fireballs.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(live.activeWeather?.fireballs.length ?? 0).toBeLessThanOrEqual(2);
    expect(live.events.some((e) => e.type === 'weather_start' && e.weather === 'volcano_eruption' && e.intensity === 1)).toBe(true);
    const rising = engine.step({ humans: {} }, DT);
    expect(rising.activeWeather?.fireballs.some((f) => f.pos.y > 2)).toBe(true);

    engine.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0, playerAccel: 0, tackleSpeed: 0 });
    parkEveryone(engine.getState());
    const landed = until(
      engine,
      (s) => (s.activeWeather?.lavaZones.length ?? 0) > 0 || s.events.some((e) => e.type === 'fireball_impact'),
      100,
    );
    expect(landed.activeWeather?.lavaZones.length ?? 0).toBeGreaterThan(0);
    const zone = landed.activeWeather!.lavaZones[0]!;
    const blue0 = landed.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = zone.x;
    blue0.pos.z = zone.z;
    blue0.vel.x = 0;
    blue0.vel.z = 0;
    blue0.action = 'idle';
    const burned = engine.step({ humans: {} }, DT);
    const victim = burned.players.find((p) => p.id === 'blue-0')!;
    expect(burned.events.some((e) => e.type === 'lava_burn' && e.playerId === 'blue-0')).toBe(true);
    expect(victim.action).toBe('stunned');
    expect(victim.burnTimer ?? 0).toBeGreaterThan(0.9);
    expect(Math.hypot(victim.vel.x, victim.vel.z)).toBeGreaterThan(WILDCARD.LAVA_PUSH_SPEED * 0.9);
    const later = stepN(engine, 30);
    const still = later.players.find((p) => p.id === 'blue-0')!;
    expect(still.burnTimer ?? 0).toBeGreaterThan(0.3);
    expect(still.burnTimer ?? 0).toBeLessThan(1);
  });

  it('opens irregular ice cracks that players cannot walk through', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_2m',
      theme: 'ice_water',
      seed: 15,
    });
    const live = pickupWeather(engine);
    const cracks = live.activeWeather?.iceCracks ?? [];
    expect(live.activeWeather?.type).toBe('ice_cracks');
    expect(cracks.length === 2 || cracks.length === 3).toBe(true);
    for (const crack of cracks) {
      expect(crack.vertices.length).toBeGreaterThanOrEqual(6);
      expect(crack.vertices.length).toBeLessThanOrEqual(8);
      const radii = crack.vertices.map((v) => Math.hypot(v.x - crack.center.x, v.z - crack.center.z));
      expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(0.35);
      expect(Math.min(...radii)).toBeGreaterThanOrEqual(0.89);
      expect(Math.max(...radii)).toBeLessThanOrEqual(1.91);
      expect(Math.abs(crack.center.x)).toBeLessThan(7.2);
      expect(Math.abs(crack.center.z)).toBeLessThan(4.4);
    }
    for (let i = 0; i < cracks.length; i += 1) {
      for (let j = i + 1; j < cracks.length; j += 1) {
        const a = cracks[i]!;
        const b = cracks[j]!;
        const gap = Math.hypot(a.center.x - b.center.x, a.center.z - b.center.z);
        expect(gap).toBeGreaterThan(a.boundingRadius + b.boundingRadius);
      }
    }

    const crack = cracks[0]!;
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = crack.center.x;
    blue0.pos.z = crack.center.z;
    blue0.vel.x = 0;
    blue0.vel.z = 0;
    const shoved = engine.step({ humans: {} }, DT);
    const out = shoved.players.find((p) => p.id === 'blue-0')!;
    expect(pointInPolygon(out.pos.x, out.pos.z, crack.vertices)).toBe(false);
    expect(distanceToPolygon(out.pos.x, out.pos.z, crack.vertices)).toBeGreaterThanOrEqual(PLAYER.RADIUS - 0.05);

    const outsideX = crack.center.x + crack.boundingRadius + 0.85;
    out.pos.x = outsideX;
    out.pos.z = crack.center.z;
    out.vel.x = 0;
    out.vel.z = 0;
    const towardX = crack.center.x - outsideX;
    const towardZ = crack.center.z - crack.center.z;
    const mag = Math.hypot(towardX, towardZ) || 1;
    let walker = shoved;
    for (let i = 0; i < 50; i += 1) {
      walker = engine.step(
        { humans: { 0: { ...createEmptyInput(), moveX: towardX / mag, moveZ: towardZ / mag, sprint: true } } },
        DT,
      );
      const body = walker.players.find((p) => p.id === 'blue-0')!;
      expect(pointInPolygon(body.pos.x, body.pos.z, crack.vertices)).toBe(false);
      expect(distanceToPolygon(body.pos.x, body.pos.z, crack.vertices)).toBeGreaterThanOrEqual(PLAYER.RADIUS - 0.08);
    }
  });

  it('starts acid rain, earthquake, and sky fog from weather cards on the matching theme', () => {
    const cases: Array<[StadiumTheme, WeatherEffectType]> = [
      ['grass_jungle', 'acid_rain'],
      ['earth_ground', 'earthquake'],
      ['sky_cloud', 'sky_fog'],
    ];
    for (const [theme, weather] of cases) {
      const engine = createSimulationEngine({
        mode: '1p_ai',
        difficulty: 'easy',
        format: 'timed_2m',
        theme,
        seed: 4,
      });
      const live = pickupWeather(engine);
      expect(live.activeWeather?.type).toBe(weather);
      expect(live.activeWeather?.theme).toBe(theme);
      expect(live.activeWeather?.remaining).toBeGreaterThan(10);
      expect(live.events.some((e) => e.type === 'weather_start' && e.weather === weather && e.theme === theme)).toBe(true);
      expect(live.wildcardCard).toBeNull();
    }

    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_2m',
      theme: 'grass_jungle',
      seed: 8,
    });
    const live = pickupWeather(engine);
    expect(live.activeWeather?.type).toBe('acid_rain');
    live.activeWeather!.remaining = 0.01;
    const ended = engine.step({ humans: {} }, DT);
    expect(ended.activeWeather).toBeNull();
    expect(ended.events.some((e) => e.type === 'weather_end' && e.weather === 'acid_rain')).toBe(true);

    engine.triggerWildcardSpawn?.({ kind: 'weather', count: 1 });
    const again = engine.getState();
    const blue0 = again.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = again.wildcardCard!.pos.x;
    blue0.pos.z = again.wildcardCard!.pos.z;
    const restarted = engine.step({ humans: {} }, DT);
    expect(restarted.activeWeather?.type).toBe('acid_rain');
    engine.triggerThemeShift?.('fire_volcano');
    const shifted = engine.getState();
    expect(shifted.theme).toBe('fire_volcano');
    expect(shifted.activeWeather).toBeNull();
    expect(shifted.events.some((e) => e.type === 'weather_end')).toBe(true);
  });

  it('splashes and respawns only the ball that falls into an ice crack while keeping players blocked', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_2m',
      theme: 'ice_water',
      seed: 31,
    });
    const live = pickupWeather(engine);
    const crack = live.activeWeather!.iceCracks[0]!;

    // Spawn an extra ball so we have 2 balls in play
    engine.triggerWildcardSpawn?.('extra_ball');
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;
    const twoBalls = engine.step({ humans: {} }, DT);
    expect(twoBalls.extraBalls).toHaveLength(1);

    parkEveryone(twoBalls);
    // Keep primary ball safe at (8, 4), drop extra ball directly into the ice crack
    twoBalls.ball.pos.x = 8.0;
    twoBalls.ball.pos.y = BALL.RADIUS;
    twoBalls.ball.pos.z = 4.0;
    twoBalls.ball.vel.x = 0;
    twoBalls.ball.vel.z = 0;

    const extra = twoBalls.extraBalls[0]!;
    extra.ownerId = null;
    extra.pos.x = crack.center.x;
    extra.pos.y = BALL.RADIUS;
    extra.pos.z = crack.center.z;
    extra.vel.x = 0;
    extra.vel.z = 0;

    const after = engine.step({ humans: {} }, DT);
    expect(after.events.some((e) => e.type === 'ball_splash' && e.weather === 'ice_cracks')).toBe(true);
    // Primary ball stayed undisturbed at ~(8, 4)
    expect(after.ball.pos.x).toBeCloseTo(8.0, 1);
    expect(after.ball.pos.z).toBeCloseTo(4.0, 1);
    // Only the extra ball respawned near center (outside any crack)
    const respawned = after.extraBalls[0]!;
    expect(Math.hypot(respawned.pos.x, respawned.pos.z)).toBeLessThan(4.5);
    expect(pointInPolygon(respawned.pos.x, respawned.pos.z, crack.vertices)).toBe(false);
    expect(respawned.pos.y).toBeGreaterThan(BALL.RADIUS + 0.3);
  });

  it('burns and respawns only the ball touching a volcano lava pool while players still burn and get shoved', () => {
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_2m',
      theme: 'fire_volcano',
      seed: 33,
    });
    const live = pickupWeather(engine);
    engine.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0, playerAccel: 0, tackleSpeed: 0 });
    parkEveryone(live);
    const landed = until(engine, (s) => (s.activeWeather?.lavaZones.length ?? 0) > 0, 100);
    const zone = landed.activeWeather!.lavaZones[0]!;

    // Spawn an extra ball
    engine.triggerWildcardSpawn?.('extra_ball');
    const blue0 = landed.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = landed.wildcardCard!.pos.x;
    blue0.pos.z = landed.wildcardCard!.pos.z;
    const twoBalls = engine.step({ humans: {} }, DT);
    expect(twoBalls.extraBalls).toHaveLength(1);

    parkEveryone(twoBalls);
    // Keep extra ball safe at (-8, -4.5), put primary ball onto the lava zone
    twoBalls.extraBalls[0]!.ownerId = null;
    twoBalls.extraBalls[0]!.pos.x = -8.0;
    twoBalls.extraBalls[0]!.pos.y = BALL.RADIUS;
    twoBalls.extraBalls[0]!.pos.z = -4.5;
    twoBalls.extraBalls[0]!.vel.x = 0;
    twoBalls.extraBalls[0]!.vel.z = 0;

    twoBalls.ball.ownerId = null;
    twoBalls.ball.pos.x = zone.x;
    twoBalls.ball.pos.y = BALL.RADIUS;
    twoBalls.ball.pos.z = zone.z;
    twoBalls.ball.vel.x = 0;
    twoBalls.ball.vel.z = 0;

    const after = engine.step({ humans: {} }, DT);
    expect(after.events.some((e) => e.type === 'ball_burn' && e.weather === 'volcano_eruption')).toBe(true);
    // Extra ball stayed untouched at (-8, -4.5)
    expect(after.extraBalls[0]!.pos.x).toBeCloseTo(-8.0, 1);
    expect(after.extraBalls[0]!.pos.z).toBeCloseTo(-4.5, 1);
    // Only the primary ball respawned near center outside the lava pool
    expect(Math.hypot(after.ball.pos.x, after.ball.pos.z)).toBeLessThan(4.5);
    expect(Math.hypot(after.ball.pos.x - zone.x, after.ball.pos.z - zone.z)).toBeGreaterThan(zone.radius);
    expect(after.ball.pos.y).toBeGreaterThan(BALL.RADIUS + 0.3);
  });

  it('supports wildcard_6m (2x3m + wildcards + GG) and classic_2x3m (2x3m + side swap, no wildcards)', () => {
    const wild6 = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard_6m',
      seed: 44,
    });
    expect(wild6.getState().clockRemaining).toBe(MATCH.TIMED_3M_SECONDS);
    expect(wild6.getState().nextWildcardIn).toBeGreaterThan(0);
    const wLive = waitUntilPlaying(wild6);
    wLive.clockRemaining = 0.05;
    until(wild6, (s) => s.phase === 'halftime', 20);
    const wHalf2 = until(wild6, (s) => s.phase === 'kickoff' && s.half === 2, 240);
    expect(wHalf2.clockRemaining).toBe(MATCH.TIMED_3M_SECONDS);
    expect(wHalf2.sidesSwapped).toBe(true);

    const classic2x3 = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'classic_2x3m',
      theme: 'sky_cloud',
      seed: 45,
    });
    expect(classic2x3.getState().clockRemaining).toBe(MATCH.TIMED_3M_SECONDS);
    expect(classic2x3.getState().theme).toBe('sky_cloud');
    expect(classic2x3.getState().nextWildcardIn).toBe(0);
    const cLive = waitUntilPlaying(classic2x3);
    cLive.clockRemaining = 0.05;
    until(classic2x3, (s) => s.phase === 'halftime', 20);
    const cHalf2 = until(classic2x3, (s) => s.phase === 'kickoff' && s.half === 2, 240);
    expect(cHalf2.clockRemaining).toBe(MATCH.TIMED_3M_SECONDS);
    expect(cHalf2.sidesSwapped).toBe(true);
    const cLive2 = waitUntilPlaying(classic2x3);
    cLive2.clockRemaining = 0.05;
    const ot = until(classic2x3, (s) => s.phase === 'overtime', 20);
    expect(ot.isOvertime).toBe(true);
    expect(ot.wildcardCards).toHaveLength(0);
    expect(ot.theme).toBe('sky_cloud');
  });

  it('activates invert_colors gold wildcard cleanly and keeps weather cards rarer', () => {
    expect(WILDCARD.WEATHER_CARD_CHANCE).toBeLessThanOrEqual(0.22);
    const engine = createSimulationEngine({
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'wildcard',
      seed: 55,
    });
    const live = waitUntilPlaying(engine);
    engine.triggerWildcardSpawn?.('invert_colors');
    const blue0 = live.players.find((p) => p.id === 'blue-0')!;
    blue0.pos.x = live.wildcardCard!.pos.x;
    blue0.pos.z = live.wildcardCard!.pos.z;
    const picked = engine.step({ humans: {} }, DT);
    expect(picked.activeWildcards.some((e) => e.ability === 'invert_colors')).toBe(true);
    expect(picked.events.some((e) => e.type === 'wildcard_pickup' && e.ability === 'invert_colors')).toBe(true);
  });
});

function parkEveryone(state: MatchState): void {
  for (const p of state.players) {
    p.pos.x = p.team === 'blue' ? -9.2 : 9.2;
    p.pos.z = p.slotIndex === 0 ? 5.6 : -5.6;
    p.vel.x = 0;
    p.vel.z = 0;
    p.hasBall = false;
  }
  state.ball.ownerId = null;
}

function pickupWeather(engine: ReturnType<typeof createSimulationEngine>): MatchState {
  const live = waitUntilPlaying(engine);
  engine.triggerWildcardSpawn?.({ kind: 'weather', count: 1 });
  expect(live.wildcardCards).toHaveLength(1);
  expect(live.wildcardCards[0]?.kind).toBe('weather');
  const blue0 = live.players.find((p) => p.id === 'blue-0')!;
  blue0.pos.x = live.wildcardCard!.pos.x;
  blue0.pos.z = live.wildcardCard!.pos.z;
  return engine.step({ humans: {} }, DT);
}

function minCardGap(state: MatchState): number {
  let gap = Infinity;
  const bodies: Vec2[] = [
    ...state.players.map((p) => ({ x: p.pos.x, z: p.pos.z })),
    ...state.wildcardCards.map((c) => ({ x: c.pos.x, z: c.pos.z })),
  ];
  for (let i = 0; i < state.wildcardCards.length; i += 1) {
    const card = state.wildcardCards[i]!;
    for (const other of bodies) {
      if (other.x === card.pos.x && other.z === card.pos.z) continue;
      gap = Math.min(gap, Math.hypot(card.pos.x - other.x, card.pos.z - other.z));
    }
  }
  return gap;
}

function pointInPolygon(x: number, z: number, verts: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i, i += 1) {
    const a = verts[i];
    const b = verts[j];
    if (!a || !b) continue;
    const hit = a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z || 1e-9) + a.x;
    if (hit) inside = !inside;
  }
  return inside;
}

function distanceToPolygon(x: number, z: number, verts: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < verts.length; i += 1) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    if (!a || !b) continue;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const len2 = abx * abx + abz * abz;
    const t = len2 > 1e-10 ? Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t)));
  }
  return best;
}
