import { describe, expect, it } from 'vitest';
import { ALL_STADIUM_THEMES, MYSTIC } from '../../src/sim/constants.ts';
import { createSimulationEngine } from '../../src/sim/createEngine.ts';
import { awardGoal } from '../../src/sim/physics/actions.ts';
import { playerHasInfiniteStamina, playerWildcardSpeedMult, rollMystic } from '../../src/sim/rules/wildcard.ts';
import type { Rng } from '../../src/sim/physics/math.ts';
import { stepN, until, waitUntilPlaying } from './helpers.ts';

const fixedRng = (value: number): Rng => ({ next: () => value }) as unknown as Rng;

function wildcardEngine(seed = 7) {
  return createSimulationEngine({ mode: '1p_ai', difficulty: 'easy', format: 'wildcard', seed, keepers: false });
}

describe('Mystic Realm (secret 6th stadium)', () => {
  it('opens on a 10% weather-card roll, only once per match, only in Wildcard mode', () => {
    const engine = wildcardEngine();
    const state = waitUntilPlaying(engine);
    expect(rollMystic(state, fixedRng(MYSTIC.CHANCE - 0.01))).toBe(true);
    expect(rollMystic(state, fixedRng(MYSTIC.CHANCE + 0.01))).toBe(false);

    state.mysticUsed = true;
    expect(rollMystic(state, fixedRng(0))).toBe(false);

    const classic = createSimulationEngine({ mode: '1p_ai', format: 'classic_2x3m', seed: 3, keepers: false });
    expect(rollMystic(waitUntilPlaying(classic), fixedRng(0))).toBe(false);
  });

  it('spawns only gold wildcards and no weather while in the Mystic stadium', () => {
    const engine = wildcardEngine();
    waitUntilPlaying(engine);
    engine.triggerThemeShift?.('mystic');
    const s = engine.getState();
    expect(s.theme).toBe('mystic');
    expect(s.mysticUsed).toBe(true);
    expect(s.mysticRemaining).toBe(MYSTIC.DURATION);
    engine.triggerWildcardSpawn?.({ kind: 'weather', count: 3 });
    expect(engine.getState().wildcardCards.length).toBeGreaterThan(0);
    expect(engine.getState().wildcardCards.every((c) => c.kind === 'gold')).toBe(true);
  });

  it('lasts 90 seconds of match clock, then returns to a regular stadium', () => {
    const engine = wildcardEngine(11);
    waitUntilPlaying(engine);
    engine.triggerThemeShift?.('mystic');
    const live = engine.getState();
    // Regular stadium shifts are suspended while there.
    live.nextThemeShiftIn = 0.01;
    stepN(engine, 30);
    expect(engine.getState().theme).toBe('mystic');

    // Count down only while the clock runs; jump near the end to keep the test fast.
    const clockBefore = engine.getState().clockRemaining;
    const mysticBefore = engine.getState().mysticRemaining;
    stepN(engine, 60);
    const after = engine.getState();
    if (after.phase === 'playing') {
      expect(mysticBefore - after.mysticRemaining).toBeCloseTo(clockBefore - after.clockRemaining, 5);
    }

    after.mysticRemaining = 0.05;
    const back = until(engine, (s) => s.theme !== 'mystic', 600);
    expect(ALL_STADIUM_THEMES).toContain(back.theme);
    expect(back.mysticRemaining).toBe(0);
    expect(back.events.some((e) => e.type === 'theme_shift' && e.theme === back.theme)).toBe(true);
  });

  it('leaves the Mystic stadium at halftime', () => {
    const engine = wildcardEngine(42);
    const live = waitUntilPlaying(engine);
    engine.triggerThemeShift?.('mystic');
    live.clockRemaining = 0.08;
    const half = until(engine, (s) => s.phase === 'halftime', 60);
    expect(half.phase).toBe('halftime');
    expect(half.theme).not.toBe('mystic');
    expect(ALL_STADIUM_THEMES).toContain(half.theme);
  });

  it('doubles every goal, stacking with the Double Goals wildcard to 4', () => {
    const engine = wildcardEngine(5);
    waitUntilPlaying(engine);
    engine.triggerThemeShift?.('mystic');
    const s = engine.getState();
    awardGoal(s, 'blue');
    expect(s.score.blue).toBe(2);
    expect(s.lastGoalPoints).toBe(2);

    s.activeWildcards.push({ id: 999, ability: 'double_points', team: 'red', playerId: 'red-0', remaining: 20, duration: 30 });
    awardGoal(s, 'red');
    expect(s.score.red).toBe(4);
    expect(s.lastGoalPoints).toBe(4);
  });

  it('makes every player faster with unlimited stamina only while in Mystic', () => {
    const engine = wildcardEngine(9);
    const s = waitUntilPlaying(engine);
    const p = s.players.find((pl) => pl.id === 'red-1')!;
    expect(playerWildcardSpeedMult(s, p)).toBe(1);
    expect(playerHasInfiniteStamina(s, p)).toBe(false);

    engine.triggerThemeShift?.('mystic');
    expect(playerWildcardSpeedMult(engine.getState(), p)).toBeCloseTo(MYSTIC.SPEED_MULT, 6);
    expect(playerHasInfiniteStamina(engine.getState(), p)).toBe(true);
    p.stamina = 0.3;
    stepN(engine, 30);
    expect(engine.getState().players.find((pl) => pl.id === 'red-1')!.stamina).toBe(1);
  });
});