import { describe, expect, it } from 'vitest';
import { BALL, isPerfectRelease, PITCH, SHOT } from '../../src/sim/constants.ts';
import { createSimulationEngine } from '../../src/sim/createEngine.ts';
import type { MatchEvent, MatchState, SimulationEngine } from '../../src/sim/types.ts';
import { DT, slotInput, waitUntilPlaying } from './helpers.ts';

function carrierAt(engine: SimulationEngine, x: number, z: number): MatchState {
  const live = waitUntilPlaying(engine);
  for (const p of live.players) {
    if (p.id === 'blue-0') continue;
    p.pos.x = -8;
    p.pos.z = p.team === 'red' ? 5 : -5;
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
  return live;
}

/** Hold shoot for `frames` ticks with a fixed stick, then release. Returns the shot event. */
function holdAndShoot(engine: SimulationEngine, frames: number, moveX: number, moveZ: number): MatchEvent | undefined {
  const events: MatchEvent[] = [];
  events.push(...engine.step(slotInput(0, { shootPressed: true, shootHeld: true, moveX, moveZ }), DT).events);
  for (let i = 1; i < frames; i += 1) {
    events.push(...engine.step(slotInput(0, { shootHeld: true, moveX, moveZ }), DT).events);
    if (events.some((e) => e.type === 'shot')) break;
  }
  if (!events.some((e) => e.type === 'shot')) {
    events.push(...engine.step(slotInput(0, { shootReleased: true, moveX, moveZ }), DT).events);
  }
  return events.find((e) => e.type === 'shot');
}

describe('shooting skill', () => {
  it('aims for the corner the stick leans toward', () => {
    for (const lean of [1, -1]) {
      const engine = createSimulationEngine({ seed: 2, mode: '1p_ai', keepers: false });
      engine.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0 });
      carrierAt(engine, 4.5, 0);
      holdAndShoot(engine, 10, 0.8, 0.6 * lean);
      const ball = engine.getState().ball;
      const zAtLine = ball.pos.z + (ball.vel.z / ball.vel.x) * (PITCH.HALF_LENGTH - ball.pos.x);
      expect(zAtLine * lean).toBeGreaterThan(PITCH.GOAL_HALF_WIDTH - SHOT.CORNER_INSET - 0.15);
      expect(zAtLine * lean).toBeLessThan(PITCH.GOAL_HALF_WIDTH);
    }
  });

  it('keeps a straight stick near the middle of the goal', () => {
    const engine = createSimulationEngine({ seed: 2, mode: '1p_ai', keepers: false });
    engine.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0 });
    carrierAt(engine, 4.5, 0);
    holdAndShoot(engine, 10, 1, 0);
    const ball = engine.getState().ball;
    const zAtLine = ball.pos.z + (ball.vel.z / ball.vel.x) * (PITCH.HALF_LENGTH - ball.pos.x);
    expect(Math.abs(zAtLine)).toBeLessThan(0.5);
  });

  it('flags a release inside the perfect window as a faster perfect strike', () => {
    expect(isPerfectRelease(0.87)).toBe(true);
    expect(isPerfectRelease(0.5)).toBe(false);
    expect(isPerfectRelease(1)).toBe(false);

    const engine = createSimulationEngine({ seed: 2, mode: '1p_ai', keepers: false });
    engine.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0, shotChargeTime: 0.6 });
    carrierAt(engine, 0, 0);
    // 0.6s charge at 60 Hz is 36 ticks; 31 ticks lands at ~0.86 of full charge.
    const perfect = holdAndShoot(engine, 31, 1, 0);
    expect(perfect?.perfect).toBe(true);
    expect(engine.getState().ball.perfectStrike).toBe(true);

    const early = createSimulationEngine({ seed: 2, mode: '1p_ai', keepers: false });
    early.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0, shotChargeTime: 0.6 });
    carrierAt(early, 0, 0);
    const weak = holdAndShoot(early, 20, 1, 0);
    expect(weak?.perfect).toBe(false);
    expect(early.getState().ball.perfectStrike).toBe(false);
  });
});
