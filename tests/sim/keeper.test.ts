import { describe, expect, it } from 'vitest';
import { BALL, PITCH } from '../../src/sim/constants.ts';
import { createSimulationEngine } from '../../src/sim/createEngine.ts';
import type { MatchState, SimulationEngine } from '../../src/sim/types.ts';
import { collect, DT, fireShot, hasEvent, until, waitUntilPlaying } from './helpers.ts';

function setUpShooter(engine: SimulationEngine, x: number, z: number): MatchState {
  const live = waitUntilPlaying(engine);
  for (const p of live.players) {
    if (p.id === 'blue-0') continue;
    p.pos.x = p.team === 'red' ? -8 : -6;
    p.pos.z = p.id === 'blue-1' ? -5 : 5;
  }
  const b0 = live.players.find((p) => p.id === 'blue-0')!;
  b0.pos.x = x;
  b0.pos.z = z;
  b0.facing = 0;
  b0.hasBall = true;
  live.ball.ownerId = 'blue-0';
  live.ball.pos.x = x + 0.6;
  live.ball.pos.y = BALL.RADIUS;
  live.ball.pos.z = z;
  live.ball.vel.x = 0;
  live.ball.vel.y = 0;
  live.ball.vel.z = 0;
  return live;
}

describe('auto goalkeepers', () => {
  it('places one keeper on each goal line and swaps them with the sides', () => {
    const engine = createSimulationEngine({ seed: 3, mode: '1p_ai', format: 'wildcard' });
    const state = engine.getState();
    expect(state.keepers).toHaveLength(2);
    const blue = state.keepers.find((k) => k.team === 'blue')!;
    const red = state.keepers.find((k) => k.team === 'red')!;
    expect(blue.pos.x).toBeLessThan(-PITCH.HALF_LENGTH + 1);
    expect(red.pos.x).toBeGreaterThan(PITCH.HALF_LENGTH - 1);

    const half = until(engine, (s) => s.phase === 'halftime', 60 * 60 * 6);
    expect(half.phase).toBe('halftime');
    const second = until(engine, (s) => s.half === 2 && s.phase === 'kickoff', 400);
    const blue2 = second.keepers.find((k) => k.team === 'blue')!;
    expect(blue2.pos.x).toBeGreaterThan(PITCH.HALF_LENGTH - 1);
  }, 20000);

  it('can be switched off for empty-net rule tests', () => {
    const engine = createSimulationEngine({ seed: 3, keepers: false });
    expect(engine.getState().keepers).toHaveLength(0);
  });

  it('catches a soft centred shot and throws it out to a teammate', () => {
    const engine = createSimulationEngine({ seed: 21, mode: '1p_ai', difficulty: 'hard', format: 'timed_3m' });
    engine.updateTuning({ shotMinSpeed: 10, shotMaxSpeed: 10, shotChargeTime: 0.08, shotMaxLoft: 0.1, shotAssistWeight: 0 });
    setUpShooter(engine, 5.5, 0);
    const events = fireShot(engine, 0, 1, 0);
    const after = collect(engine, 120);
    const all = [...events, ...after.events];
    expect(hasEvent(all, 'goal')).toBe(false);
    expect(all.some((e) => e.type === 'keeper_catch' && e.team === 'red')).toBe(true);
    expect(all.some((e) => e.type === 'keeper_throw' && e.team === 'red')).toBe(true);
    expect(after.state.ball.keeperTeam ?? null).toBeNull();
  });

  it('cannot reach a hard shot into the far corner when caught out of position', () => {
    const engine = createSimulationEngine({ seed: 5, mode: '1p_ai', difficulty: 'hard', format: 'timed_3m' });
    engine.updateTuning({ shotMinSpeed: 26, shotMaxSpeed: 26, shotChargeTime: 0.08, shotMaxLoft: 0.1, shotAssistWeight: 0 });
    const live = setUpShooter(engine, 8.2, 0);
    const red = live.keepers.find((k) => k.team === 'red')!;
    red.pos.z = -1.45;
    // Aim at the +Z corner of the right goal.
    const dx = PITCH.HALF_LENGTH - live.ball.pos.x;
    const dz = 1.2 - live.ball.pos.z;
    const m = Math.hypot(dx, dz);
    fireShot(engine, 0, dx / m, dz / m);
    const scored = until(engine, (s) => s.phase === 'goal_scored', 90);
    expect(scored.phase).toBe('goal_scored');
    expect(scored.score.blue).toBe(1);
  });

  it('keeps players from walking through the keeper', () => {
    const engine = createSimulationEngine({ seed: 9, mode: '1p_ai', format: 'timed_3m' });
    const live = waitUntilPlaying(engine);
    const red = live.keepers.find((k) => k.team === 'red')!;
    const b1 = live.players.find((p) => p.id === 'blue-1')!;
    b1.pos.x = red.pos.x;
    b1.pos.z = red.pos.z;
    engine.step({ humans: {} }, DT);
    const k = engine.getState().keepers.find((kk) => kk.team === 'red')!;
    const p = engine.getState().players.find((pp) => pp.id === 'blue-1')!;
    expect(Math.hypot(p.pos.x - k.pos.x, p.pos.z - k.pos.z)).toBeGreaterThan(0.8);
  });
});
