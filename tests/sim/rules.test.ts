import { describe, expect, it } from 'vitest';
import { createEmptyInput, MATCH, PITCH } from '../../src/sim/constants.ts';
import { createSimulationEngine } from '../../src/sim/createEngine.ts';
import { DT, fireShot, LASER, until, waitUntilPlaying } from './helpers.ts';

describe('match rules', () => {
  it('scores for the attacking team and restarts with the conceded kickoff', () => {
    const engine = createSimulationEngine({
      seed: 11,
      keepers: false,
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'first_to_5',
    });
    engine.updateTuning({ ...LASER });
    const playing = waitUntilPlaying(engine);
    expect(playing.phase).toBe('playing');
    expect(playing.ball.ownerId).toBe('blue-0');

    fireShot(engine, 0, 1, 0);
    const scored = until(engine, (s) => s.phase === 'goal_scored', 180);
    expect(scored.phase).toBe('goal_scored');
    expect(scored.score).toEqual({ blue: 1, red: 0 });
    expect(scored.lastScoringTeam).toBe('blue');
    expect(scored.lastScorerId).toBe('blue-0');
    expect(scored.events.some((e) => e.type === 'goal' && e.team === 'blue')).toBe(true);
    expect(Math.abs(scored.ball.pos.x)).toBeLessThanOrEqual(PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH);
    expect(Math.abs(scored.ball.pos.x)).toBeGreaterThan(10.5);
    expect(Math.abs(scored.ball.pos.z)).toBeLessThan(1.7);

    const kickoff = until(engine, (s) => s.phase === 'kickoff', 200);
    expect(kickoff.phase).toBe('kickoff');
    expect(kickoff.kickoffTeam).toBe('red');
    expect(kickoff.ball.ownerId).toBe('red-0');
    expect(kickoff.score.blue).toBe(1);
    expect(kickoff.events.some((e) => e.type === 'kickoff' && e.team === 'red')).toBe(true);
  });

  it('goes to overtime on a timed draw and ends on the golden goal', () => {
    const engine = createSimulationEngine({
      seed: 19,
      keepers: false,
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_2m',
    });
    engine.updateTuning({ ...LASER });
    const before = engine.getState();
    expect(before.clockRemaining).toBe(MATCH.TIMED_2M_SECONDS);

    const overtime = until(engine, (s) => s.phase === 'overtime', 9000);
    expect(overtime.phase).toBe('overtime');
    expect(overtime.isOvertime).toBe(true);
    expect(overtime.score).toEqual({ blue: 0, red: 0 });
    expect(overtime.clockRemaining).toBe(0);

    fireShot(engine, 0, 1, 0);
    const scored = until(engine, (s) => s.phase === 'goal_scored', 180);
    expect(scored.score.blue).toBe(1);
    expect(scored.events.some((e) => e.type === 'goal')).toBe(true);

    const full = until(engine, (s) => s.phase === 'full_time', 200);
    expect(full.phase).toBe('full_time');
    expect(full.winner).toBe('blue');
    expect(full.isOvertime).toBe(true);
    expect(full.events.some((e) => e.type === 'full_time')).toBe(true);
    expect(full.score).toEqual({ blue: 1, red: 0 });
  });

  it('ends first-to-5 after the fifth blue goal celebration', () => {
    const engine = createSimulationEngine({
      seed: 23,
      keepers: false,
      mode: '2p_vs',
      difficulty: 'easy',
      format: 'first_to_5',
    });
    engine.updateTuning({ ...LASER });
    expect(engine.getState().clockRemaining).toBe(0);

    for (let goal = 1; goal <= 5; goal += 1) {
      const live = until(engine, (s) => s.phase === 'playing' || s.phase === 'full_time', 200);
      expect(live.phase).toBe('playing');
      const slot = goal === 1 ? 0 : 1;
      fireShot(engine, slot, 1, 0);
      const scored = until(engine, (s) => s.phase === 'goal_scored' || s.phase === 'full_time', 180);
      expect(scored.score.blue).toBe(goal);
      if (goal < 5) {
        const next = until(engine, (s) => s.phase === 'kickoff', 200);
        expect(next.kickoffTeam).toBe('red');
        expect(next.ball.ownerId).toBe('red-0');
      }
    }

    const full = until(engine, (s) => s.phase === 'full_time', 220);
    expect(full.phase).toBe('full_time');
    expect(full.winner).toBe('blue');
    expect(full.score).toEqual({ blue: 5, red: 0 });
    expect(full.events.some((e) => e.type === 'full_time')).toBe(true);
  });

  it('ticks the timed clock only in play and keeps first-to-5 elapsed time', () => {
    const timed = createSimulationEngine({ format: 'timed_3m', seed: 1 });
    expect(timed.getState().clockRemaining).toBe(MATCH.TIMED_3M_SECONDS);
    const kickoffClock = timed.getState().clockRemaining;
    until(timed, (s) => s.phase === 'playing', 90);
    const atWhistle = timed.getState().clockRemaining;
    expect(atWhistle).toBeCloseTo(kickoffClock, 5);
    timed.step({ humans: {} }, DT);
    expect(timed.getState().clockRemaining).toBeLessThan(atWhistle);

    const race = createSimulationEngine({ format: 'first_to_5', seed: 2 });
    until(race, (s) => s.phase === 'playing', 90);
    const start = race.getState().clockRemaining;
    for (let i = 0; i < 30; i += 1) race.step({ humans: {} }, DT);
    expect(race.getState().clockRemaining).toBeGreaterThan(start);
  });

  it('keeps the match clock running during goal celebrations and locks human movement during kickoff', () => {
    const engine = createSimulationEngine({
      seed: 14,
      mode: '1p_ai',
      difficulty: 'easy',
      format: 'timed_3m',
    });
    engine.updateTuning({ ...LASER });

    // During initial kickoff countdown, holding sprint/move must NOT let human jump ahead of AI
    const kickoffStart = engine.getState().players.find((p) => p.id === 'blue-0')!;
    const startX = kickoffStart.pos.x;
    const startZ = kickoffStart.pos.z;
    const rush = { ...createEmptyInput(), moveX: 1, sprint: true };
    for (let i = 0; i < 20; i += 1) {
      const s = engine.step({ humans: { 0: rush } }, DT);
      expect(s.phase).toBe('kickoff');
      const b0 = s.players.find((p) => p.id === 'blue-0')!;
      expect(b0.pos.x).toBeCloseTo(startX, 4);
      expect(b0.pos.z).toBeCloseTo(startZ, 4);
    }

    // Score a goal and verify the timer keeps counting down during goal_scored
    waitUntilPlaying(engine);
    fireShot(engine, 0, 1, 0);
    const scored = until(engine, (s) => s.phase === 'goal_scored', 180);
    const clockAtGoal = scored.clockRemaining;
    for (let i = 0; i < 30; i += 1) {
      engine.step({ humans: {} }, DT);
    }
    expect(engine.getState().phase).toBe('goal_scored');
    expect(engine.getState().clockRemaining).toBeLessThan(clockAtGoal - 0.4);

    // After celebration resets to post-goal kickoff, human is again locked until kickoff ends
    const postGoalKickoff = until(engine, (s) => s.phase === 'kickoff', 200);
    const b0Kickoff = postGoalKickoff.players.find((p) => p.id === 'blue-0')!;
    const postX = b0Kickoff.pos.x;
    for (let i = 0; i < 20; i += 1) {
      const s = engine.step({ humans: { 0: rush } }, DT);
      expect(s.phase).toBe('kickoff');
      expect(s.players.find((p) => p.id === 'blue-0')!.pos.x).toBeCloseTo(postX, 4);
    }
  });
});
