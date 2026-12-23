import {
  BALL,
  halfDurationForFormat,
  isTwoHalfFormat,
  MATCH,
  PITCH,
  ROSTER,
  teamAttackSign,
} from '../constants.ts';
import type { BallState, HumanSlot, MatchConfig, MatchState, PlayerId, TeamId, TuningParams } from '../types.ts';
import { syncBallSpeed } from '../physics/ball.ts';
import { resetKeepers } from './keeper.ts';

export function initialClock(format: MatchConfig['format']): number {
  return halfDurationForFormat(format);
}

export function concededTeam(scoring: TeamId): TeamId {
  return scoring === 'blue' ? 'red' : 'blue';
}

export function updatePassTargets(state: MatchState): void {
  const next: Partial<Record<HumanSlot, PlayerId | null>> = {};
  const slots: HumanSlot[] = [0, 1];
  for (const slot of slots) {
    const id = state.activeHumanPlayers[slot];
    if (!id) continue;
    const current = state.players.find((p) => p.id === id);
    if (!current) {
      next[slot] = null;
      continue;
    }
    const mate = state.players.find((p) => p.team === current.team && p.id !== current.id);
    next[slot] = mate?.id ?? null;
  }
  state.passTargetIds = next;
}

export function activeHumansFromPlayers(state: MatchState): void {
  const map: Partial<Record<HumanSlot, PlayerId>> = {};
  for (const p of state.players) {
    if (p.controlledBy !== 'ai') map[p.controlledBy] = p.id;
  }
  state.activeHumanPlayers = map;
}

/** Place both teams in kickoff shape and glue the ball to the kicking team's slot 0. */
export function placeKickoff(state: MatchState, team: TeamId): void {
  state.kickoffTeam = team;
  state.phase = 'kickoff';
  state.phaseTimer = MATCH.KICKOFF_DURATION;
  state.winner = null;
  const kicker = state.players.find((p) => p.team === team && p.slotIndex === 0);
  const swapped = state.sidesSwapped;
  for (const slot of ROSTER) {
    const player = state.players.find((p) => p.id === slot.id);
    if (!player) continue;
    const pos = slot.team === team ? slot.kickoffAttackingPos : slot.kickoffDefendingPos;
    const attack = teamAttackSign(slot.team, swapped);
    player.pos.x = swapped ? -pos.x : pos.x;
    player.pos.y = 0;
    player.pos.z = swapped ? -pos.z : pos.z;
    player.vel.x = 0;
    player.vel.y = 0;
    player.vel.z = 0;
    player.facing = attack > 0 ? 0 : Math.PI;
    player.stamina = 1;
    player.hasBall = Boolean(kicker && player.id === kicker.id);
    player.action = 'idle';
    player.chargeType = 'none';
    player.chargeRatio = 0;
    player.tackleTimer = 0;
    player.tackleCooldown = 0;
    player.recoveryTimer = 0;
    player.stealImmunityTimer = 0;
    player.aiRole = player.hasBall ? 'carrier' : player.slotIndex === 0 ? 'chaser' : 'defender';
  }
  // Place any active extra wildcard AI teammate cleanly on their half during kickoff
  for (const extra of state.players) {
    if (!extra.isExtraTeammate) continue;
    const attack = teamAttackSign(extra.team, swapped);
    extra.pos.x = -attack * 5.0;
    extra.pos.y = 0;
    extra.pos.z = -attack * 2.2;
    extra.vel.x = 0;
    extra.vel.y = 0;
    extra.vel.z = 0;
    extra.facing = attack > 0 ? 0 : Math.PI;
    extra.stamina = 1;
    extra.hasBall = false;
    extra.action = 'idle';
    extra.chargeType = 'none';
    extra.chargeRatio = 0;
    extra.tackleTimer = 0;
    extra.tackleCooldown = 0;
    extra.recoveryTimer = 0;
    extra.stealImmunityTimer = 0;
    extra.aiRole = 'support';
  }
  const lead = state.tuning.dribbleLeadDist;
  const facing = teamAttackSign(team, swapped) > 0 ? 0 : Math.PI;
  const origin = kicker ?? state.players[0];
  if (!origin) return;
  const ball: BallState = {
    pos: {
      x: origin.pos.x + Math.cos(facing) * lead,
      y: BALL.RADIUS,
      z: origin.pos.z + Math.sin(facing) * lead,
    },
    vel: { x: 0, y: 0, z: 0 },
    spin: { x: 0, y: 0, z: 0 },
    ownerId: origin.id,
    lastTouchPlayerId: origin.id,
    lastTouchTeam: team,
    speed: 0,
  };
  ball.pos.x = Math.max(-PITCH.HALF_LENGTH + BALL.RADIUS, Math.min(PITCH.HALF_LENGTH - BALL.RADIUS, ball.pos.x));
  ball.pos.z = Math.max(-PITCH.HALF_WIDTH + BALL.RADIUS, Math.min(PITCH.HALF_WIDTH - BALL.RADIUS, ball.pos.z));
  syncBallSpeed(ball);
  state.ball = ball;
  state.extraBalls = [];
  if (state.keepers) resetKeepers(state);
  state.events.push({
    type: 'kickoff',
    time: state.simTime,
    pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z },
    team,
    playerId: origin.id,
    intensity: 0.45,
  });
}

export type CelebrationOutcome = 'full_time' | 'overtime_kickoff' | 'halftime' | 'kickoff';

export function startHalftime(state: MatchState): void {
  state.phase = 'halftime';
  state.phaseTimer = MATCH.HALFTIME_DURATION;
  state.ball.ownerId = null;
  state.ball.homingTeam = null;
  state.ball.megaPower = false;
  state.extraBalls = [];
  for (const p of state.players) {
    p.hasBall = false;
    p.chargeType = 'none';
    p.chargeRatio = 0;
  }
  state.events.push({
    type: 'halftime',
    time: state.simTime,
    pos: { x: state.ball.pos.x, y: state.ball.pos.y, z: state.ball.pos.z },
    intensity: 0.85,
  });
}

export function endMatch(state: MatchState, winner: TeamId): void {
  state.phase = 'full_time';
  state.phaseTimer = 0;
  state.winner = winner;
  state.events.push({
    type: 'full_time',
    time: state.simTime,
    pos: { x: state.ball.pos.x, y: state.ball.pos.y, z: state.ball.pos.z },
    team: winner,
    intensity: 1,
  });
}

export function startOvertime(state: MatchState): void {
  state.isOvertime = true;
  state.phase = 'overtime';
  state.clockRemaining = 0;
  state.events.push({
    type: 'overtime_start',
    time: state.simTime,
    pos: { x: state.ball.pos.x, y: state.ball.pos.y, z: state.ball.pos.z },
    intensity: 0.8,
  });
}

/** Decide what follows a goal celebration. Does not move players. */
export function celebrationOutcome(state: MatchState): CelebrationOutcome {
  const { blue, red } = state.score;
  if (state.config.format === 'first_to_5' && (blue >= MATCH.FIRST_TO_GOALS || red >= MATCH.FIRST_TO_GOALS)) {
    return 'full_time';
  }
  if (state.isOvertime) return 'full_time';
  const timed = state.config.format !== 'first_to_5';
  if (timed && state.clockRemaining <= 1e-4) {
    if (isTwoHalfFormat(state.config.format) && state.half === 1) {
      return 'halftime';
    }
    if (blue !== red) return 'full_time';
    return 'overtime_kickoff';
  }
  return 'kickoff';
}

export function regulationWinner(state: MatchState): TeamId {
  if (state.lastScoringTeam && state.isOvertime) return state.lastScoringTeam;
  if (state.score.blue === state.score.red) return state.lastScoringTeam ?? 'blue';
  return state.score.blue > state.score.red ? 'blue' : 'red';
}

export function advanceClock(state: MatchState, dt: number): 'none' | 'halftime' | 'full_time' | 'overtime' {
  if (state.phase === 'playing') {
    if (state.config.format === 'first_to_5') {
      state.clockRemaining += dt;
      return 'none';
    }
    state.clockRemaining = Math.max(0, state.clockRemaining - dt);
    if (state.clockRemaining <= 1e-4) {
      state.clockRemaining = 0;
      if (isTwoHalfFormat(state.config.format) && state.half === 1) {
        return 'halftime';
      }
      if (state.score.blue === state.score.red) return 'overtime';
      return 'full_time';
    }
    return 'none';
  }
  if (state.phase === 'overtime') {
    state.clockRemaining += dt;
  }
  return 'none';
}

export interface CornerMemory {
  timer: number;
}

/**
 * If the ball sits nearly dead in a corner, pop it back toward the middle
 * so cage matches cannot stall.
 */
export function applyCornerFailsafe(ball: BallState, dt: number, memory: CornerMemory): boolean {
  const corner = Math.abs(ball.pos.x) > 8.6 && Math.abs(ball.pos.z) > 4.9;
  const slow = ball.speed < 1.35;
  if (corner && slow) memory.timer += dt;
  else memory.timer = Math.max(0, memory.timer - dt * 0.5);
  if (memory.timer <= 1.15) return false;
  const sx = ball.pos.x >= 0 ? -1 : 1;
  const sz = ball.pos.z >= 0 ? -1 : 1;
  const m = Math.hypot(sx, sz);
  ball.ownerId = null;
  ball.vel.x = (sx / m) * 9.5;
  ball.vel.z = (sz / m) * 9.5;
  ball.vel.y = 1.15;
  ball.pos.x += (sx / m) * 1.25;
  ball.pos.z += (sz / m) * 1.25;
  ball.pos.y = Math.max(ball.pos.y, BALL.RADIUS + 0.04);
  syncBallSpeed(ball);
  memory.timer = 0;
  return true;
}

export function switchHumanTo(state: MatchState, slot: HumanSlot, nextId: PlayerId): boolean {
  if (state.config.mode === '2p_coop') return false;
  const currentId = state.activeHumanPlayers[slot];
  if (!currentId || currentId === nextId) return false;
  const current = state.players.find((p) => p.id === currentId);
  const next = state.players.find((p) => p.id === nextId);
  if (!current || !next) return false;
  // The bonus teammate is removed when its card expires, which would strand the human.
  if (next.isExtraTeammate) return false;
  if (current.team !== next.team) return false;
  if (next.controlledBy !== 'ai' && next.controlledBy !== slot) return false;
  current.controlledBy = 'ai';
  next.controlledBy = slot;
  state.activeHumanPlayers[slot] = next.id;
  state.events.push({
    type: 'switch_player',
    time: state.simTime,
    pos: { x: next.pos.x, y: next.pos.y, z: next.pos.z },
    team: next.team,
    playerId: next.id,
    intensity: 0.3,
  });
  return true;
}

export function switchToTeammate(state: MatchState, slot: HumanSlot): boolean {
  if (state.config.mode === '2p_coop') return false;
  const currentId = state.activeHumanPlayers[slot];
  if (!currentId) return false;
  const current = state.players.find((p) => p.id === currentId);
  if (!current || current.controlledBy !== slot) return false;
  // Switch between base 2 players (keep bonus AI #99 as dedicated AI helper)
  const mate = state.players.find(
    (p) => p.team === current.team && p.id !== current.id && !p.isExtraTeammate,
  );
  if (!mate || mate.controlledBy !== 'ai') return false;
  return switchHumanTo(state, slot, mate.id);
}

export function tuningOrDefault(base: TuningParams, patch?: Partial<TuningParams>): TuningParams {
  return { ...base, ...patch };
}
