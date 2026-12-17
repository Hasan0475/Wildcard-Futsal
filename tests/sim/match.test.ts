import { describe, expect, it } from 'vitest';
import { BALL, PITCH, PLAYER } from '../../src/sim/constants.ts';
import { createSimulationEngine } from '../../src/sim/createEngine.ts';
import type { MatchState, SimulationEngine } from '../../src/sim/types.ts';
import { DT } from './helpers.ts';

function asAiVsAi(engine: SimulationEngine): void {
  const state = engine.getState();
  for (const player of state.players) player.controlledBy = 'ai';
  state.activeHumanPlayers = {};
}

function finiteState(state: MatchState): void {
  const nums = [
    state.simTime,
    state.clockRemaining,
    state.ball.pos.x,
    state.ball.pos.y,
    state.ball.pos.z,
    state.ball.vel.x,
    state.ball.vel.y,
    state.ball.vel.z,
    state.ball.speed,
    state.ball.spin.x,
    state.ball.spin.y,
    state.ball.spin.z,
  ];
  for (const n of nums) {
    expect(Number.isFinite(n)).toBe(true);
  }
  expect(state.ball.pos.y).toBeGreaterThanOrEqual(-0.001);
  expect(state.ball.pos.y).toBeLessThan(8);
  expect(Math.abs(state.ball.pos.x)).toBeLessThanOrEqual(PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH + 0.08);
  expect(Math.abs(state.ball.pos.z)).toBeLessThanOrEqual(PITCH.HALF_WIDTH + 0.08);
  for (const p of state.players) {
    expect(Number.isFinite(p.pos.x)).toBe(true);
    expect(Number.isFinite(p.pos.z)).toBe(true);
    expect(Number.isFinite(p.vel.x)).toBe(true);
    expect(Number.isFinite(p.vel.z)).toBe(true);
    expect(Number.isFinite(p.facing)).toBe(true);
    expect(p.pos.y).toBe(0);
    expect(Math.abs(p.pos.x)).toBeLessThanOrEqual(PITCH.HALF_LENGTH - PLAYER.RADIUS + 0.05);
    expect(Math.abs(p.pos.z)).toBeLessThanOrEqual(PITCH.HALF_WIDTH - PLAYER.RADIUS + 0.05);
    expect(p.stamina).toBeGreaterThanOrEqual(0);
    expect(p.stamina).toBeLessThanOrEqual(1);
    expect(p.chargeRatio).toBeGreaterThanOrEqual(0);
    expect(p.chargeRatio).toBeLessThanOrEqual(1);
  }
  expect(state.ball.pos.y).toBeGreaterThanOrEqual(BALL.RADIUS - 0.02);
}

describe('headless match', () => {
  it('replays the same seed and diverges on a different seed', () => {
    const left = createSimulationEngine({ seed: 42, mode: '1p_ai', difficulty: 'easy', format: 'timed_3m' });
    const right = createSimulationEngine({ seed: 42, mode: '1p_ai', difficulty: 'easy', format: 'timed_3m' });
    const other = createSimulationEngine({ seed: 99, mode: '1p_ai', difficulty: 'easy', format: 'timed_3m' });
    asAiVsAi(left);
    asAiVsAi(right);
    asAiVsAi(other);
    for (let i = 0; i < 240; i += 1) {
      left.step({ humans: {} }, DT);
      right.step({ humans: {} }, DT);
      other.step({ humans: {} }, DT);
    }
    const a = left.getState();
    const b = right.getState();
    const c = other.getState();
    expect(a.ball.pos.x).toBeCloseTo(b.ball.pos.x, 6);
    expect(a.ball.pos.z).toBeCloseTo(b.ball.pos.z, 6);
    expect(a.players.map((p) => p.pos.x)).toEqual(b.players.map((p) => p.pos.x));
    const same =
      Math.abs(a.ball.pos.x - c.ball.pos.x) < 1e-6 &&
      Math.abs(a.ball.pos.z - c.ball.pos.z) < 1e-6 &&
      a.players.every((p, i) => Math.abs(p.pos.x - (c.players[i]?.pos.x ?? 0)) < 1e-6);
    expect(same).toBe(false);

    left.reset();
    expect(left.getState().tick).toBe(0);
    expect(left.getState().score).toEqual({ blue: 0, red: 0 });
    expect(left.getState().phase).toBe('kickoff');
  });

  it('plays 3600 ticks of AI versus AI without NaNs or bound breaks', () => {
    const engine = createSimulationEngine({
      seed: 1337,
      mode: '1p_ai',
      difficulty: 'medium',
      format: 'timed_3m',
    });
    asAiVsAi(engine);
    let travel = 0;
    let prevX = engine.getState().ball.pos.x;
    let prevZ = engine.getState().ball.pos.z;
    let actions = 0;
    let state = engine.getState();
    for (let i = 0; i < 3600; i += 1) {
      state = engine.step({ humans: {} }, DT);
      finiteState(state);
      travel += Math.hypot(state.ball.pos.x - prevX, state.ball.pos.z - prevZ);
      prevX = state.ball.pos.x;
      prevZ = state.ball.pos.z;
      for (const ev of state.events) {
        if (ev.type === 'pass' || ev.type === 'shot' || ev.type === 'tackle_win' || ev.type === 'tackle_attempt' || ev.type === 'goal') {
          actions += 1;
        }
      }
    }
    expect(state.tick).toBe(3600);
    expect(travel).toBeGreaterThan(20);
    expect(actions).toBeGreaterThan(8);
    expect(state.phase === 'playing' || state.phase === 'kickoff' || state.phase === 'goal_scored' || state.phase === 'overtime').toBe(true);
  }, 20000);
});
