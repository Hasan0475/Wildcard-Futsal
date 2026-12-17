import { describe, expect, it } from 'vitest';
import { BALL, DEFAULT_TUNING, PITCH } from '../../src/sim/constants.ts';
import { createSimulationEngine } from '../../src/sim/createEngine.ts';
import { applyCornerFailsafe } from '../../src/sim/rules/flow.ts';
import {
  resolvePostsAndCrossbar,
  resolveWalls,
  scoringTeamForBall,
  syncBallSpeed,
} from '../../src/sim/physics/ball.ts';
import { shotVerticalSpeed } from '../../src/sim/physics/math.ts';
import type { BallState, MatchEvent } from '../../src/sim/types.ts';
import { collect, DT, LASER, slotInput, waitUntilPlaying } from './helpers.ts';

function ball(partial: Partial<BallState> = {}): BallState {
  const base: BallState = {
    pos: { x: 0, y: BALL.RADIUS, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    spin: { x: 0, y: 0, z: 0 },
    ownerId: null,
    lastTouchPlayerId: null,
    lastTouchTeam: null,
    speed: 0,
  };
  return {
    ...base,
    ...partial,
    pos: { ...base.pos, ...partial.pos },
    vel: { ...base.vel, ...partial.vel },
    spin: { ...base.spin, ...partial.spin },
  };
}

describe('cage collisions', () => {
  it('reflects the sideline with wall restitution and a wall_hit', () => {
    const events: MatchEvent[] = [];
    const sample = ball({ pos: { x: 0, y: BALL.RADIUS, z: 6.4 }, vel: { x: 0, y: 0, z: 10 } });
    resolveWalls(sample, DEFAULT_TUNING, { events, time: 0 });
    expect(sample.pos.z).toBeCloseTo(PITCH.HALF_WIDTH - BALL.RADIUS, 5);
    expect(sample.vel.z).toBeCloseTo(-10 * DEFAULT_TUNING.wallRestitution, 5);
    expect(events.map((e) => e.type)).toEqual(['wall_hit']);
    const hit = events[0];
    expect(hit?.intensity).toBeGreaterThan(0);
    expect(hit?.intensity).toBeLessThanOrEqual(1);
  });

  it('bounces the end wall outside the goal mouth and leaves the mouth open', () => {
    const events: MatchEvent[] = [];
    const blocked = ball({ pos: { x: 10.95, y: 0.4, z: 4 }, vel: { x: 8, y: 0, z: 0 } });
    resolveWalls(blocked, DEFAULT_TUNING, { events, time: 1 });
    expect(blocked.vel.x).toBeCloseTo(-8 * DEFAULT_TUNING.wallRestitution, 5);
    expect(events.some((e) => e.type === 'wall_hit')).toBe(true);

    const mouthEvents: MatchEvent[] = [];
    const through = ball({ pos: { x: 11.3, y: 0.4, z: 0.2 }, vel: { x: 8, y: 0, z: 0 } });
    resolveWalls(through, DEFAULT_TUNING, { events: mouthEvents, time: 1 });
    expect(through.vel.x).toBeCloseTo(8, 5);
    expect(mouthEvents).toHaveLength(0);
    expect(scoringTeamForBall(through)).toBe('blue');
  });

  it('reflects a vertical post with post restitution and post_hit', () => {
    const events: MatchEvent[] = [];
    const sample = ball({
      pos: { x: -10.8, y: 0.4, z: -PITCH.GOAL_HALF_WIDTH },
      vel: { x: -8, y: 0, z: 0 },
    });
    resolvePostsAndCrossbar(sample, DEFAULT_TUNING, { events, time: 2 });
    expect(sample.vel.x).toBeCloseTo(8 * DEFAULT_TUNING.postRestitution, 4);
    expect(sample.pos.x).toBeGreaterThan(-10.8);
    expect(events.some((e) => e.type === 'post_hit')).toBe(true);
    const intensity = events.find((e) => e.type === 'post_hit')?.intensity ?? -1;
    expect(intensity).toBeGreaterThan(0);
    expect(intensity).toBeLessThanOrEqual(1);
  });

  it('reflects the crossbar geometrically', () => {
    const events: MatchEvent[] = [];
    const sample = ball({ pos: { x: 10.75, y: PITCH.GOAL_HEIGHT, z: 0 }, vel: { x: 9, y: 0, z: 0 } });
    resolvePostsAndCrossbar(sample, DEFAULT_TUNING, { events, time: 3 });
    expect(sample.vel.x).toBeCloseTo(-9 * DEFAULT_TUNING.postRestitution, 4);
    expect(sample.vel.x).toBeLessThan(0);
    expect(events.some((e) => e.type === 'post_hit')).toBe(true);
  });

  it('awards the attacking team only inside the goal mouth', () => {
    expect(scoringTeamForBall(ball({ pos: { x: -11.4, y: 0.4, z: 0.2 } }))).toBe('red');
    expect(scoringTeamForBall(ball({ pos: { x: 11.4, y: 0.4, z: -0.4 } }))).toBe('blue');
    expect(scoringTeamForBall(ball({ pos: { x: 11.4, y: 0.4, z: 2.4 } }))).toBeNull();
    expect(scoringTeamForBall(ball({ pos: { x: 11.4, y: 1.7, z: 0 } }))).toBeNull();
    expect(scoringTeamForBall(ball({ pos: { x: 10.2, y: 0.3, z: 0 } }))).toBeNull();
  });

  it('keeps medium shot loft under the crossbar and lets only a hot overcharge threaten it', () => {
    const medium = shotVerticalSpeed(0.5, DEFAULT_TUNING.shotMaxLoft);
    const over = shotVerticalSpeed(1.2, DEFAULT_TUNING.shotMaxLoft);
    expect(medium).toBeLessThan(over);
    expect(over).toBeLessThanOrEqual(DEFAULT_TUNING.shotMaxLoft + 1e-6);
    expect(shotVerticalSpeed(4, 5.2)).toBeLessThanOrEqual(5.2);

    const apex = (vy: number) => BALL.RADIUS + (vy * vy) / (2 * BALL.GRAVITY);
    expect(apex(medium)).toBeLessThan(PITCH.GOAL_HEIGHT);
    expect(apex(over)).toBeLessThan(PITCH.GOAL_HEIGHT);

    const hot = 12;
    expect(apex(shotVerticalSpeed(0.5, hot))).toBeLessThan(PITCH.GOAL_HEIGHT);
    expect(apex(shotVerticalSpeed(1.2, hot))).toBeGreaterThan(PITCH.GOAL_HEIGHT);
  });

  it('pops a dead corner ball back toward the middle', () => {
    const sample = ball({ pos: { x: 10.1, y: BALL.RADIUS, z: 5.8 }, vel: { x: 0.1, y: 0, z: 0.05 }, speed: 0.11 });
    syncBallSpeed(sample);
    sample.speed = 0.11;
    const fired = applyCornerFailsafe(sample, 1.2, { timer: 0 });
    expect(fired).toBe(true);
    expect(sample.ownerId).toBeNull();
    expect(sample.vel.x).toBeLessThan(0);
    expect(sample.vel.z).toBeLessThan(0);
    expect(Math.hypot(sample.vel.x, sample.vel.z)).toBeGreaterThan(8);
  });

  it('rebounds a driven pass off the live cage wall', () => {
    const engine = createSimulationEngine({ seed: 3, mode: '1p_ai', difficulty: 'easy' });
    engine.updateTuning({ ...LASER, passMinSpeed: 22, passMaxSpeed: 22 });
    waitUntilPlaying(engine);
    const { events, state } = collect(engine, 90, slotInput(0, { passPressed: true, passHeld: true, passReleased: true, moveZ: 1 }));
    // The press+release on the first collected frame may only start the charge.
    // Keep feeding a +Z pass until the wall answers or the window closes.
    let saw = events.some((e) => e.type === 'wall_hit');
    let latest = state;
    if (!saw) {
      const more = collect(engine, 20, slotInput(0, { passHeld: true, moveZ: 1 }));
      saw = more.events.some((e) => e.type === 'wall_hit');
      latest = more.state;
      if (!saw) {
        const released = collect(engine, 80, slotInput(0, { passReleased: true, moveZ: 1 }));
        saw = released.events.some((e) => e.type === 'wall_hit') || saw;
        latest = released.state;
      }
    }
    expect(saw || latest.events.some((e) => e.type === 'wall_hit')).toBe(true);
    expect(Math.abs(latest.ball.pos.z)).toBeLessThanOrEqual(PITCH.HALF_WIDTH + 0.05);
    expect(DT).toBeGreaterThan(0);
  });
});
