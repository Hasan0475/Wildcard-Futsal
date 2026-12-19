import { BALL, PITCH, PLAYER, teamAttackSign } from '../constants.ts';
import type { BallState, Difficulty, KeeperState, MatchEvent, MatchState, PlayerId, TeamId } from '../types.ts';
import { goalMouthDims, listBalls, syncBallSpeed } from '../physics/ball.ts';
import { clamp, type Rng } from '../physics/math.ts';
import { clampPlayerToPitch } from '../physics/players.ts';

/**
 * Auto goalkeepers: one per team, confined to its own penalty box.
 * They narrow the angle, react to on-target shots after a skill-based delay,
 * dive for wide shots, catch soft ones, parry hard ones into rebounds, and
 * throw the ball out to the best-placed teammate.
 */

export interface KeeperSkill {
  /** Seconds before the keeper starts tracking a shot's predicted line. */
  reaction: number;
  moveSpeed: number;
  diveSpeed: number;
  /** Base save probability for a centred, medium-pace shot inside reach. */
  save: number;
  /** Seconds the keeper holds a caught ball before throwing it out. */
  holdTime: number;
}

const KEEPER_SKILLS: Record<Difficulty, KeeperSkill> = {
  easy: { reaction: 0.2, moveSpeed: 3.4, diveSpeed: 6.2, save: 0.62, holdTime: 1.1 },
  medium: { reaction: 0.12, moveSpeed: 4.2, diveSpeed: 7.2, save: 0.75, holdTime: 0.95 },
  hard: { reaction: 0.07, moveSpeed: 4.9, diveSpeed: 8.0, save: 0.86, holdTime: 0.8 },
};

export const KEEPER = {
  RADIUS: 0.42,
  STAND_REACH: 0.62,
  DIVE_REACH: 1.08,
  STAND_HEIGHT: 1.95,
  DIVE_HEIGHT: 1.45,
  DIVE_TIME: 0.42,
  RECOVER_TIME: 0.34,
  CATCH_SPEED: 15,
  CLAIM_RADIUS: 0.62,
  SMOTHER_RADIUS: 0.55,
  MIN_DEPTH: 0.32,
  BOX_DEPTH: PITCH.PENALTY_BOX_DEPTH,
  BOX_HALF_WIDTH: PITCH.PENALTY_BOX_WIDTH / 2,
} as const;

export interface KeeperRuntime {
  /** A ball that beat (or was just released by) a keeper is ignored until this sim time. */
  ignoreUntil: Map<BallState, number>;
  /** Seconds an on-target shot has been tracked, per keeper. */
  react: Record<TeamId, number>;
  /** Human teammate that asked for the ball while the keeper holds it. */
  throwRequest: Partial<Record<TeamId, PlayerId>>;
}

export function createKeeperRuntime(): KeeperRuntime {
  return { ignoreUntil: new Map(), react: { blue: 0, red: 0 }, throwRequest: {} };
}

export function resetKeeperRuntime(rt: KeeperRuntime): void {
  rt.ignoreUntil.clear();
  rt.react.blue = 0;
  rt.react.red = 0;
  rt.throwRequest = {};
}

/** X sign of the goal this team's keeper defends. */
export function keeperGoalSign(team: TeamId, sidesSwapped: boolean): 1 | -1 {
  return teamAttackSign(team, sidesSwapped) === 1 ? -1 : 1;
}

function goalSide(sign: 1 | -1): 'left' | 'right' {
  return sign < 0 ? 'left' : 'right';
}

export function createKeepers(): KeeperState[] {
  const teams: TeamId[] = ['blue', 'red'];
  return teams.map((team) => ({
    team,
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    facing: 0,
    action: 'set',
    actionTimer: 0,
    diveDirZ: 1,
    stridePhase: 0,
  }));
}

/** Stand both keepers on their goal line and drop any held ball. */
export function resetKeepers(state: MatchState): void {
  for (const k of state.keepers) {
    const sign = keeperGoalSign(k.team, state.sidesSwapped);
    k.pos.x = sign * (PITCH.HALF_LENGTH - 0.6);
    k.pos.y = 0;
    k.pos.z = 0;
    k.vel.x = 0;
    k.vel.y = 0;
    k.vel.z = 0;
    k.facing = sign > 0 ? Math.PI : 0;
    k.action = 'set';
    k.actionTimer = 0;
  }
  for (const ball of listBalls(state)) ball.keeperTeam = null;
}

export function keeperHeldBall(state: MatchState, team: TeamId): BallState | undefined {
  return listBalls(state).find((b) => b.keeperTeam === team);
}

/** Teams with a human get a fair medium keeper; AI-only teams follow the match difficulty. */
export function keeperSkillForTeam(state: MatchState, team: TeamId): KeeperSkill {
  const hasHuman = state.players.some((p) => p.team === team && p.controlledBy !== 'ai');
  return KEEPER_SKILLS[hasHuman ? 'medium' : state.config.difficulty];
}

function emit(state: MatchState, type: MatchEvent['type'], pos: { x: number; y: number; z: number }, extra: Partial<MatchEvent>): void {
  state.events.push({ type, time: state.simTime, pos: { x: pos.x, y: pos.y, z: pos.z }, ...extra });
}

function ignored(rt: KeeperRuntime, ball: BallState, now: number): boolean {
  const until = rt.ignoreUntil.get(ball);
  return until !== undefined && now < until;
}

function inOwnBox(x: number, z: number, sign: 1 | -1): boolean {
  const depth = (sign * PITCH.HALF_LENGTH - x) * sign;
  return depth >= -0.2 && depth <= KEEPER.BOX_DEPTH && Math.abs(z) <= KEEPER.BOX_HALF_WIDTH;
}

interface Threat {
  ball: BallState;
  zc: number;
  t: number;
}

/** Most urgent free ball predicted to cross this keeper's goal line inside (or near) the mouth. */
function findThreat(state: MatchState, k: KeeperState, sign: 1 | -1, rt: KeeperRuntime): Threat | null {
  const goalX = sign * PITCH.HALF_LENGTH;
  const mouth = goalMouthDims(goalSide(sign), state.goalScale);
  let best: Threat | null = null;
  for (const b of listBalls(state)) {
    if (b.ownerId || b.keeperTeam || b.homingTeam) continue;
    if (ignored(rt, b, state.simTime)) continue;
    if (b.vel.x * sign < 3) continue;
    if ((b.pos.x - k.pos.x) * sign > 0.3) continue;
    const t = (goalX - b.pos.x) / b.vel.x;
    if (!(t > 0) || t > 1.3) continue;
    const zc = b.pos.z + b.vel.z * t;
    let yc = b.pos.y + b.vel.y * t - 0.5 * BALL.GRAVITY * t * t;
    if (yc < BALL.RADIUS) yc = BALL.RADIUS;
    if (Math.abs(zc) > mouth.halfW + 0.35 || yc > mouth.height + 0.3) continue;
    if (!best || t < best.t) best = { ball: b, zc, t };
  }
  return best;
}

function catchBall(state: MatchState, k: KeeperState, ball: BallState, skill: KeeperSkill): void {
  if (ball.ownerId) {
    const carrier = state.players.find((p) => p.id === ball.ownerId);
    if (carrier) {
      carrier.hasBall = false;
      carrier.chargeType = 'none';
      carrier.chargeRatio = 0;
    }
  }
  ball.ownerId = null;
  ball.keeperTeam = k.team;
  ball.homingTeam = null;
  ball.megaPower = false;
  ball.perfectStrike = false;
  ball.lastTouchTeam = k.team;
  ball.lastTouchPlayerId = null;
  ball.vel.x = 0;
  ball.vel.y = 0;
  ball.vel.z = 0;
  syncBallSpeed(ball);
  k.action = 'holding';
  k.actionTimer = skill.holdTime;
  k.vel.x *= 0.2;
  k.vel.z *= 0.2;
  emit(state, 'keeper_catch', ball.pos, { team: k.team, intensity: 0.6 });
}

function parryBall(state: MatchState, k: KeeperState, ball: BallState, sign: 1 | -1, rng: Rng, rt: KeeperRuntime): void {
  const speed = Math.hypot(ball.vel.x, ball.vel.z);
  const away = Math.sign(ball.pos.z - k.pos.z) || (rng.next() < 0.5 ? -1 : 1);
  ball.vel.x = -sign * Math.max(2.5, Math.abs(ball.vel.x) * 0.3);
  ball.vel.z = ball.vel.z * 0.25 + away * (3 + rng.next() * 3.5);
  ball.vel.y = 2.2 + rng.next() * 2.2;
  ball.pos.x = k.pos.x - sign * 0.35;
  ball.homingTeam = null;
  ball.megaPower = false;
  ball.perfectStrike = false;
  ball.lastTouchTeam = k.team;
  ball.lastTouchPlayerId = null;
  syncBallSpeed(ball);
  rt.ignoreUntil.set(ball, state.simTime + 0.35);
  emit(state, 'keeper_save', ball.pos, { team: k.team, intensity: clamp(speed / 26, 0.4, 1) });
}

/** Probability the keeper gets a firm hand to a shot it can physically reach. */
function saveChance(skill: KeeperSkill, ball: BallState, lateral: number, reach: number): number {
  const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
  const speedF = clamp(1.25 - (speed - 12) / 28, 0.5, 1.2);
  const off = clamp(lateral / Math.max(0.1, reach), 0, 1);
  const placeF = 1 - 0.45 * off * off;
  const perfectF = ball.perfectStrike ? 0.62 : 1;
  const megaF = ball.megaPower ? 0.6 : 1;
  return clamp(skill.save * speedF * placeF * perfectF * megaF, 0.04, 0.95);
}

function throwOut(state: MatchState, k: KeeperState, ball: BallState, sign: 1 | -1, rt: KeeperRuntime): void {
  const mates = state.players.filter((p) => p.team === k.team && p.action !== 'stunned');
  const opponents = state.players.filter((p) => p.team !== k.team);
  const requested = rt.throwRequest[k.team];
  let target = requested ? mates.find((p) => p.id === requested) : undefined;
  if (!target) {
    let bestScore = -Infinity;
    for (const m of mates) {
      const space = opponents.reduce(
        (min, o) => Math.min(min, Math.hypot(o.pos.x - m.pos.x, o.pos.z - m.pos.z)),
        9,
      );
      const dist = Math.hypot(m.pos.x - k.pos.x, m.pos.z - k.pos.z);
      const score = space - dist * 0.12;
      if (score > bestScore) {
        bestScore = score;
        target = m;
      }
    }
  }
  rt.throwRequest[k.team] = undefined;

  let dirX = -sign;
  let dirZ = 0;
  let dist = 6;
  if (target) {
    const tx = target.pos.x + target.vel.x * 0.35;
    const tz = target.pos.z + target.vel.z * 0.35;
    const dx = tx - k.pos.x;
    const dz = tz - k.pos.z;
    dist = Math.hypot(dx, dz) || 1;
    dirX = dx / dist;
    dirZ = dz / dist;
  }
  const hSpeed = clamp(5 + dist * 1.1, 8, 15);
  ball.keeperTeam = null;
  ball.ownerId = null;
  ball.pos.x = k.pos.x + dirX * 0.45;
  ball.pos.z = k.pos.z + dirZ * 0.45;
  ball.pos.y = 0.95;
  ball.vel.x = dirX * hSpeed;
  ball.vel.z = dirZ * hSpeed;
  ball.vel.y = clamp(1.2 + dist * 0.18, 1.5, 3.2);
  ball.lastTouchTeam = k.team;
  ball.lastTouchPlayerId = null;
  syncBallSpeed(ball);
  rt.ignoreUntil.set(ball, state.simTime + 0.7);
  k.action = 'set';
  k.actionTimer = 0;
  emit(state, 'keeper_throw', ball.pos, { team: k.team, playerId: target?.id, intensity: 0.45 });
}

/** Ball nearest this keeper's goal, used for positioning. */
function referenceBall(state: MatchState, goalX: number): BallState {
  let best = state.ball;
  let bestD = Math.abs(state.ball.pos.x - goalX);
  for (const b of state.extraBalls) {
    const d = Math.abs(b.pos.x - goalX);
    if (d < bestD) {
      best = b;
      bestD = d;
    }
  }
  return best;
}

/**
 * Advance both keepers by one tick. With `allowSaves` false (kickoff) they only
 * walk back into position.
 */
export function updateKeepers(state: MatchState, rt: KeeperRuntime, rng: Rng, dt: number, allowSaves: boolean): void {
  for (const k of state.keepers) {
    const skill = keeperSkillForTeam(state, k.team);
    const sign = keeperGoalSign(k.team, state.sidesSwapped);
    const goalX = sign * PITCH.HALF_LENGTH;
    const mouth = goalMouthDims(goalSide(sign), state.goalScale);

    if (k.action === 'diving' || k.action === 'recovering') {
      k.actionTimer -= dt;
      if (k.actionTimer <= 0) {
        if (k.action === 'diving') {
          k.action = 'recovering';
          k.actionTimer = KEEPER.RECOVER_TIME;
        } else {
          k.action = 'set';
          k.actionTimer = 0;
        }
      }
    }

    const held = keeperHeldBall(state, k.team);
    if (held) {
      k.vel.x *= Math.exp(-8 * dt);
      k.vel.z *= Math.exp(-8 * dt);
      k.facing = sign > 0 ? Math.PI : 0;
      held.pos.x = k.pos.x + Math.cos(k.facing) * 0.32;
      held.pos.z = k.pos.z + Math.sin(k.facing) * 0.32;
      held.pos.y = 0.95;
      held.vel.x = 0;
      held.vel.y = 0;
      held.vel.z = 0;
      syncBallSpeed(held);
      k.actionTimer -= dt;
      if (allowSaves && (k.actionTimer <= 0 || rt.throwRequest[k.team])) throwOut(state, k, held, sign, rt);
      continue;
    }
    if (k.action === 'holding') k.action = 'set';

    const ref = referenceBall(state, goalX);
    const threat = allowSaves ? findThreat(state, k, sign, rt) : null;
    rt.react[k.team] = threat ? rt.react[k.team] + dt : 0;
    const tracking = threat !== null && rt.react[k.team] >= skill.reaction;

    // Default: stand on the line from goal centre to the ball, stepping out as it nears.
    const toBallX = Math.abs(ref.pos.x - goalX);
    const dBall = Math.hypot(toBallX, ref.pos.z);
    const depth = 0.5 + clamp((12 - dBall) / 12, 0, 1) * 0.75;
    let tx = goalX - sign * depth;
    let tz = clamp(ref.pos.z * (depth / Math.max(0.5, toBallX)), -(mouth.halfW - 0.3), mouth.halfW - 0.3);
    let rushSpeed = 1;

    const opponents = state.players.filter((p) => p.team !== k.team);
    if (allowSaves && tracking && threat) {
      tz = clamp(threat.zc, -(mouth.halfW + 0.2), mouth.halfW + 0.2);
      if (k.action === 'set' && Math.abs(threat.zc - k.pos.z) > 0.42 && threat.t < 0.38) {
        k.action = 'diving';
        k.actionTimer = KEEPER.DIVE_TIME;
        k.diveDirZ = Math.sign(threat.zc - k.pos.z) || 1;
        k.vel.z = k.diveDirZ * skill.diveSpeed;
        k.vel.x = 0;
      }
    } else if (allowSaves) {
      const owner = ref.ownerId ? state.players.find((p) => p.id === ref.ownerId) : undefined;
      const looseInBox = !ref.ownerId && !ref.keeperTeam && ref.speed < 7 && ref.pos.y < 1.3 && inOwnBox(ref.pos.x, ref.pos.z, sign);
      if (looseInBox && !ignored(rt, ref, state.simTime)) {
        const myD = Math.hypot(ref.pos.x - k.pos.x, ref.pos.z - k.pos.z);
        const oppD = opponents.reduce((m, o) => Math.min(m, Math.hypot(o.pos.x - ref.pos.x, o.pos.z - ref.pos.z)), 99);
        if (myD < oppD + 0.4) {
          tx = ref.pos.x;
          tz = ref.pos.z;
          rushSpeed = 1.25;
        }
      } else if (owner && owner.team !== k.team && inOwnBox(ref.pos.x, ref.pos.z, sign)) {
        const myD = Math.hypot(ref.pos.x - k.pos.x, ref.pos.z - k.pos.z);
        if (myD < 2.2) {
          tx = ref.pos.x;
          tz = ref.pos.z;
          rushSpeed = 1.15;
        }
      }
    }

    // Integrate motion
    if (k.action === 'diving') {
      k.vel.z *= Math.exp(-2.5 * dt);
      k.vel.x *= Math.exp(-6 * dt);
    } else {
      const top = skill.moveSpeed * rushSpeed * (k.action === 'recovering' ? 0.4 : 1);
      const dx = tx - k.pos.x;
      const dz = tz - k.pos.z;
      const d = Math.hypot(dx, dz);
      const want = d < 0.04 ? 0 : Math.min(top, d * 8);
      const desX = d > 1e-6 ? (dx / d) * want : 0;
      const desZ = d > 1e-6 ? (dz / d) * want : 0;
      let dvx = desX - k.vel.x;
      let dvz = desZ - k.vel.z;
      const dv = Math.hypot(dvx, dvz);
      const maxDv = 30 * dt;
      if (dv > maxDv) {
        dvx *= maxDv / dv;
        dvz *= maxDv / dv;
      }
      k.vel.x += dvx;
      k.vel.z += dvz;
    }
    k.pos.x += k.vel.x * dt;
    k.pos.z += k.vel.z * dt;
    const minDepth = KEEPER.MIN_DEPTH;
    const nearX = goalX - sign * minDepth;
    const farX = goalX - sign * KEEPER.BOX_DEPTH;
    k.pos.x = clamp(k.pos.x, Math.min(nearX, farX), Math.max(nearX, farX));
    k.pos.z = clamp(k.pos.z, -KEEPER.BOX_HALF_WIDTH, KEEPER.BOX_HALF_WIDTH);
    const spd = Math.hypot(k.vel.x, k.vel.z);
    if (spd > 0.2) k.stridePhase += spd * dt * 2.2;
    if (k.action !== 'diving') k.facing = Math.atan2(ref.pos.z - k.pos.z, ref.pos.x - k.pos.x);

    if (!allowSaves) continue;

    // Resolve contact with every live ball this tick.
    for (const b of listBalls(state)) {
      if (b.keeperTeam || b.homingTeam) continue;
      if (ignored(rt, b, state.simTime)) continue;
      if (b.ownerId) {
        const carrier = state.players.find((p) => p.id === b.ownerId);
        if (!carrier || carrier.team === k.team || carrier.stealImmunityTimer > 0) continue;
        if (k.action === 'recovering') continue;
        if (Math.hypot(b.pos.x - k.pos.x, b.pos.z - k.pos.z) <= KEEPER.SMOTHER_RADIUS) {
          catchBall(state, k, b, skill);
          break;
        }
        continue;
      }

      const flatD = Math.hypot(b.pos.x - k.pos.x, b.pos.z - k.pos.z);
      if (b.speed < 6.5 && b.pos.y < 1.3 && flatD <= KEEPER.CLAIM_RADIUS && inOwnBox(b.pos.x, b.pos.z, sign)) {
        catchBall(state, k, b, skill);
        break;
      }

      if (b.vel.x * sign <= 1) continue;
      // Does the ball cross the keeper's plane during this tick (or sit inside the body)?
      const s = (k.pos.x - b.pos.x) / b.vel.x;
      const inBody = Math.abs(b.pos.x - k.pos.x) < 0.3;
      if (!(s >= 0 && s <= dt) && !inBody) continue;
      const tc = Math.max(0, s);
      const zc = b.pos.z + b.vel.z * tc;
      const yc = b.pos.y + b.vel.y * tc;
      const diving = k.action === 'diving';
      const reach = diving ? KEEPER.DIVE_REACH : KEEPER.STAND_REACH;
      const height = diving ? KEEPER.DIVE_HEIGHT : KEEPER.STAND_HEIGHT;
      const lateral = Math.abs(zc - k.pos.z);
      if (lateral > reach + BALL.RADIUS || yc > height + BALL.RADIUS) continue;
      if (k.action === 'recovering' && lateral > KEEPER.STAND_REACH * 0.6) continue;

      const chance = saveChance(skill, b, lateral, reach);
      if (rng.next() < chance) {
        const catchable = b.speed < KEEPER.CATCH_SPEED && lateral < 0.5 && !diving;
        if (catchable) catchBall(state, k, b, skill);
        else parryBall(state, k, b, sign, rng, rt);
      } else {
        rt.ignoreUntil.set(b, state.simTime + 0.5);
      }
      break;
    }
  }
}

/** Field players cannot run through a keeper. */
export function separateFromKeepers(state: MatchState): void {
  const minDist = PLAYER.RADIUS + KEEPER.RADIUS;
  for (const k of state.keepers) {
    for (const p of state.players) {
      let dx = p.pos.x - k.pos.x;
      let dz = p.pos.z - k.pos.z;
      let d = Math.hypot(dx, dz);
      if (d >= minDist) continue;
      if (d < 1e-6) {
        dx = -keeperGoalSign(k.team, state.sidesSwapped);
        dz = 0;
        d = 1;
      }
      p.pos.x = k.pos.x + (dx / d) * minDist;
      p.pos.z = k.pos.z + (dz / d) * minDist;
      clampPlayerToPitch(p);
    }
  }
}
