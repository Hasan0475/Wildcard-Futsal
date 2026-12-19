import { describe, expect, it } from 'vitest';
import { BALL, PITCH, PLAYER } from '../../src/sim/constants.ts';
import { createSimulationEngine } from '../../src/sim/createEngine.ts';
import { assignRoles } from '../../src/sim/ai/tactics.ts';
import { getDifficultyProfile } from '../../src/sim/ai/tactics.ts';
import { interceptRadius } from '../../src/sim/physics/actions.ts';
import { DT, input, LASER, slotInput, stepN, until, waitUntilPlaying } from './helpers.ts';

describe('possession, passing, shooting, tackling', () => {
  it('soft-tethers the ball to the dribble lead with rolling spin', () => {
    const engine = createSimulationEngine({ seed: 4, mode: '1p_ai', difficulty: 'easy' });
    waitUntilPlaying(engine);
    const state = stepN(engine, 28, slotInput(0, { moveX: 1, sprint: true }));
    const player = state.players[0];
    expect(player).toBeDefined();
    if (!player) return;
    const dx = state.ball.pos.x - player.pos.x;
    const dz = state.ball.pos.z - player.pos.z;
    const lead = Math.hypot(dx, dz);
    expect(state.ball.ownerId).toBe('blue-0');
    expect(dx).toBeGreaterThan(0.25);
    expect(lead).toBeGreaterThan(0.35);
    expect(lead).toBeLessThan(1.35);
    expect(state.ball.pos.y).toBeGreaterThan(BALL.RADIUS - 0.02);
    expect(state.ball.pos.y).toBeLessThan(BALL.RADIUS + 0.12);
    expect(state.ball.spin.z).toBeGreaterThan(0);
    expect(player.pos.x).toBeLessThanOrEqual(PITCH.HALF_LENGTH - PLAYER.RADIUS + 0.02);
    expect(Math.abs(player.pos.z)).toBeLessThanOrEqual(PITCH.HALF_WIDTH - PLAYER.RADIUS + 0.02);
  });

  it('passes to the teammate and auto-switches the human onto the receiver', () => {
    const engine = createSimulationEngine({ seed: 8, mode: '1p_ai', difficulty: 'easy' });
    engine.updateTuning({ ...LASER, passMinSpeed: 18, passMaxSpeed: 18, shotAssistWeight: 0, passAssistWeight: 1 });
    waitUntilPlaying(engine);
    const kicked = engine.step(slotInput(0, { passPressed: true, passReleased: true }), DT);
    expect(kicked.events.some((e) => e.type === 'pass' && e.playerId === 'blue-0')).toBe(true);
    expect(kicked.ball.ownerId).toBeNull();

    const received = until(engine, (s) => s.ball.ownerId === 'blue-1' || s.activeHumanPlayers[0] === 'blue-1', 180);
    expect(received.ball.ownerId).toBe('blue-1');
    expect(received.activeHumanPlayers[0]).toBe('blue-1');
    expect(received.passTargetIds[0]).toBe('blue-0');
  });

  it('switches the controlled player off the ball and ignores switch in co-op', () => {
    const versus = createSimulationEngine({ seed: 9, mode: '1p_ai', difficulty: 'easy' });
    versus.updateTuning({ ...LASER });
    waitUntilPlaying(versus);
    versus.step(slotInput(0, { passPressed: true, passReleased: true, moveX: 1 }), DT);
    const switched = versus.step(slotInput(0, { passPressed: true }), DT);
    expect(switched.events.some((e) => e.type === 'switch_player')).toBe(true);
    expect(switched.activeHumanPlayers[0]).toBe('blue-1');
    expect(switched.players.find((p) => p.id === 'blue-0')?.controlledBy).toBe('ai');
    expect(switched.players.find((p) => p.id === 'blue-1')?.controlledBy).toBe(0);

    const coop = createSimulationEngine({ seed: 10, mode: '2p_coop', difficulty: 'easy' });
    coop.updateTuning({ ...LASER });
    waitUntilPlaying(coop);
    coop.step(slotInput(0, { passPressed: true, passReleased: true, moveX: 1 }), DT);
    const stayed = coop.step(slotInput(0, { passPressed: true }), DT);
    expect(stayed.events.some((e) => e.type === 'switch_player')).toBe(false);
    expect(stayed.activeHumanPlayers[0]).toBe('blue-0');
    expect(stayed.activeHumanPlayers[1]).toBe('blue-1');
  });

  it('charges a shot up to the loft cap and auto-releases when held', () => {
    const engine = createSimulationEngine({ seed: 12, mode: '1p_ai', difficulty: 'easy' });
    engine.updateTuning({
      ...LASER,
      shotMinSpeed: 14,
      shotMaxSpeed: 22,
      shotChargeTime: 0.2,
      shotMaxLoft: 4,
      shotAssistWeight: 0,
    });
    waitUntilPlaying(engine);
    let peak = 0;
    engine.step(slotInput(0, { shootPressed: true, shootHeld: true, moveX: 1 }), DT);
    for (let i = 0; i < 8; i += 1) {
      const held = engine.step(slotInput(0, { shootHeld: true, moveX: 1 }), DT);
      peak = Math.max(peak, held.players[0]?.chargeRatio ?? 0);
    }
    expect(peak).toBeGreaterThan(0.45);
    const released = engine.step(slotInput(0, { shootReleased: true, moveX: 1 }), DT);
    expect(released.events.some((e) => e.type === 'shot' && e.playerId === 'blue-0')).toBe(true);
    expect(released.ball.ownerId).toBeNull();
    expect(released.ball.vel.x).toBeGreaterThan(14);
    expect(released.ball.vel.y).toBeGreaterThan(0);
    expect(released.ball.vel.y).toBeLessThanOrEqual(4 + 1e-4);

    const auto = createSimulationEngine({ seed: 13, mode: '1p_ai', difficulty: 'easy' });
    auto.updateTuning({
      ...LASER,
      shotMinSpeed: 16,
      shotMaxSpeed: 16,
      shotChargeTime: 0.16,
      shotMaxLoft: 3.5,
      shotAssistWeight: 0,
    });
    waitUntilPlaying(auto);
    auto.step(slotInput(0, { shootPressed: true, shootHeld: true, moveX: 1 }), DT);
    let fired = false;
    for (let i = 0; i < 20 && !fired; i += 1) {
      const frame = auto.step(slotInput(0, { shootHeld: true, moveX: 1 }), DT);
      fired = frame.events.some((e) => e.type === 'shot');
    }
    expect(fired).toBe(true);
  });

  it('wins a standing tackle, stuns the carrier, and respects steal immunity', () => {
    const engine = createSimulationEngine({ seed: 15, mode: '2p_vs', difficulty: 'easy' });
    engine.updateTuning({ tackleSpeed: 11, playerBaseSpeed: 0, playerSprintSpeed: 0 });
    waitUntilPlaying(engine);
    const state = engine.getState();
    const blue = state.players[0];
    const blueMate = state.players[1];
    const red = state.players[2];
    const redMate = state.players[3];
    expect(blue && blueMate && red && redMate).toBeTruthy();
    if (!blue || !blueMate || !red || !redMate) return;

    blue.pos.x = 0;
    blue.pos.z = 0;
    blue.vel.x = 0;
    blue.vel.z = 0;
    blue.action = 'idle';
    blue.facing = 0;
    blueMate.pos.x = -8;
    blueMate.pos.z = -5;
    red.pos.x = 0.75;
    red.pos.z = 0;
    red.vel.x = 0;
    red.vel.z = 0;
    red.action = 'idle';
    red.tackleCooldown = 0;
    red.facing = Math.PI;
    redMate.pos.x = 8;
    redMate.pos.z = 5;
    state.ball.ownerId = 'blue-0';
    state.ball.pos.x = 0.25;
    state.ball.pos.y = BALL.RADIUS;
    state.ball.pos.z = 0;
    state.ball.vel.x = 0;
    state.ball.vel.y = 0;
    state.ball.vel.z = 0;
    blue.hasBall = true;

    const won = engine.step(slotInput(1, { shootPressed: true, moveX: -1 }), DT);
    expect(won.events.some((e) => e.type === 'tackle_attempt')).toBe(true);
    expect(won.events.some((e) => e.type === 'tackle_win' && e.playerId === 'red-0')).toBe(true);
    expect(won.ball.ownerId).toBe('red-0');
    expect(won.players.find((p) => p.id === 'red-0')?.stealImmunityTimer).toBeGreaterThan(0.2);
    expect(won.players.find((p) => p.id === 'blue-0')?.action).toBe('stunned');

    const stuffed = engine.step({ humans: { 0: input({ shootPressed: true, moveX: 1 }), 1: input() } }, DT);
    expect(stuffed.events.some((e) => e.type === 'tackle_win')).toBe(false);
    expect(stuffed.ball.ownerId).toBe('red-0');

    const live = engine.getState();
    const carrier = live.players.find((p) => p.id === 'red-0');
    const challenger = live.players.find((p) => p.id === 'blue-0');
    expect(carrier && challenger).toBeTruthy();
    if (!carrier || !challenger) return;
    carrier.stealImmunityTimer = 1;
    carrier.pos.x = 0;
    carrier.pos.z = 0;
    carrier.action = 'idle';
    challenger.action = 'idle';
    challenger.recoveryTimer = 0;
    challenger.tackleCooldown = 0;
    challenger.pos.x = -0.7;
    challenger.pos.z = 0;
    challenger.facing = 0;
    live.ball.ownerId = 'red-0';
    live.ball.pos.x = 0.2;
    live.ball.pos.y = BALL.RADIUS;
    live.ball.pos.z = 0;

    const immune = engine.step(slotInput(0, { shootPressed: true, moveX: 1 }), DT);
    expect(immune.events.some((e) => e.type === 'tackle_win')).toBe(false);
    expect(immune.ball.ownerId).toBe('red-0');
    expect(immune.players.find((p) => p.id === 'red-0')?.stealImmunityTimer).toBeGreaterThan(0.5);
  });

  it('pokes the ball loose from the side and fouls from behind', () => {
    const setUp = (tx: number, tz: number, facing: number) => {
      const engine = createSimulationEngine({ seed: 15, mode: '2p_vs', difficulty: 'easy', keepers: false });
      engine.updateTuning({ playerBaseSpeed: 0, playerSprintSpeed: 0 });
      waitUntilPlaying(engine);
      const state = engine.getState();
      const [blue, blueMate, red, redMate] = state.players;
      if (!blue || !blueMate || !red || !redMate) throw new Error('roster');
      Object.assign(blue.pos, { x: 0, z: 0 });
      Object.assign(blue.vel, { x: 0, z: 0 });
      blue.action = 'idle';
      blue.facing = 0;
      blue.hasBall = true;
      blue.stealImmunityTimer = 0;
      Object.assign(blueMate.pos, { x: -8, z: -5 });
      Object.assign(redMate.pos, { x: 8, z: 5 });
      Object.assign(red.pos, { x: tx, z: tz });
      Object.assign(red.vel, { x: 0, z: 0 });
      red.action = 'idle';
      red.tackleCooldown = 0;
      red.facing = facing;
      state.ball.ownerId = 'blue-0';
      Object.assign(state.ball.pos, { x: 0.25, y: BALL.RADIUS, z: 0 });
      Object.assign(state.ball.vel, { x: 0, y: 0, z: 0 });
      return engine;
    };

    const side = setUp(0, 0.75, -Math.PI / 2);
    const poked = side.step(slotInput(1, { shootPressed: true, moveZ: -1 }), DT);
    expect(poked.events.some((e) => e.type === 'tackle_win' && e.playerId === 'red-0')).toBe(true);
    expect(poked.ball.ownerId).toBeNull();
    expect(Math.hypot(poked.ball.vel.x, poked.ball.vel.z)).toBeGreaterThan(2);
    expect(poked.players.find((p) => p.id === 'blue-0')?.action).not.toBe('stunned');

    const behind = setUp(-0.75, 0, 0);
    const fouled = behind.step(slotInput(1, { shootPressed: true, moveX: 1 }), DT);
    expect(fouled.events.some((e) => e.type === 'tackle_foul' && e.playerId === 'red-0')).toBe(true);
    expect(fouled.ball.ownerId).toBe('blue-0');
    expect(fouled.players.find((p) => p.id === 'red-0')?.action).toBe('stunned');
  });

  it('lets a firm pass slip past an opponent who would grab a slow one', () => {
    const player = { team: 'red' } as Parameters<typeof interceptRadius>[0];
    const ball = { lastTouchTeam: 'blue' } as Parameters<typeof interceptRadius>[1];
    const mate = { team: 'blue' } as Parameters<typeof interceptRadius>[0];
    expect(interceptRadius(player, ball, 2)).toBeCloseTo(PLAYER.POSSESSION_RADIUS, 5);
    expect(interceptRadius(player, ball, 17)).toBeLessThan(PLAYER.POSSESSION_RADIUS * 0.6);
    expect(interceptRadius(mate, ball, 17)).toBeCloseTo(PLAYER.POSSESSION_RADIUS, 5);
  });

  it('splits attack into carrier/support and defense into chaser/defender', () => {
    const engine = createSimulationEngine({ seed: 5, mode: '1p_ai' });
    const state = engine.step({ humans: {} }, DT);
    assignRoles(state);
    const blue0 = state.players.find((p) => p.id === 'blue-0');
    const blue1 = state.players.find((p) => p.id === 'blue-1');
    const red0 = state.players.find((p) => p.id === 'red-0');
    const red1 = state.players.find((p) => p.id === 'red-1');
    expect(blue0?.aiRole).toBe('carrier');
    expect(blue1?.aiRole).toBe('support');
    expect(red0?.aiRole).toBe('chaser');
    expect(red1?.aiRole).toBe('defender');
    expect(state.passTargetIds[0]).toBe('blue-1');

    const easy = getDifficultyProfile('easy');
    const hard = getDifficultyProfile('hard');
    expect(hard.speed).toBeGreaterThan(easy.speed);
    expect(hard.reaction).toBeLessThan(easy.reaction);
    expect(hard.shotAccuracy).toBeGreaterThan(easy.shotAccuracy);
    expect(hard.passAccuracy).toBeGreaterThan(easy.passAccuracy);
  });
});
