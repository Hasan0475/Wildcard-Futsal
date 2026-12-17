import { BALL, PITCH, teamAttackSign, WILDCARD } from '../constants.ts';
import type { BallState, GoalScaleState, MatchEvent, MatchState, TeamId, TuningParams, Vec3 } from '../types.ts';
import { capVec3, clamp, hypot3 } from './math.ts';

export const DEFAULT_GOAL_SCALE: GoalScaleState = { left: 1, right: 1 };

interface GoalMouthDims {
  halfW: number;
  height: number;
}

/** Left goal is -X, right goal is +X. Scale > 1 also raises the crossbar. */
export function goalMouthDims(side: 'left' | 'right', goalScale: GoalScaleState = DEFAULT_GOAL_SCALE): GoalMouthDims {
  const scale = side === 'left' ? goalScale.left : goalScale.right;
  return {
    halfW: PITCH.GOAL_HALF_WIDTH * scale,
    height: PITCH.GOAL_HEIGHT * (scale > 1 ? WILDCARD.BIG_GOAL_HEIGHT_SCALE : 1),
  };
}

function mouthAtX(x: number, goalScale: GoalScaleState): GoalMouthDims {
  return goalMouthDims(x < 0 ? 'left' : 'right', goalScale);
}

export function listBalls(state: Pick<MatchState, 'ball' | 'extraBalls'>): BallState[] {
  return [state.ball, ...state.extraBalls];
}

export function ballOwnedBy(state: Pick<MatchState, 'ball' | 'extraBalls'>, playerId: string): BallState | undefined {
  if (state.ball.ownerId === playerId) return state.ball;
  return state.extraBalls.find((b) => b.ownerId === playerId);
}

export interface CollisionHooks {
  events: MatchEvent[];
  time: number;
}

function clonePos(p: Vec3): Vec3 {
  return { x: p.x, y: p.y, z: p.z };
}

function pushEvent(
  hooks: CollisionHooks,
  type: MatchEvent['type'],
  pos: Vec3,
  intensity: number,
  extra?: Partial<MatchEvent>,
): void {
  hooks.events.push({
    type,
    time: hooks.time,
    pos: clonePos(pos),
    intensity: clamp(intensity, 0, 1),
    ...extra,
  });
}

/** True when the ball center is inside the recessed goal mouth (may travel past the goal line). */
export function isInGoalMouth(ball: BallState, goalScale: GoalScaleState = DEFAULT_GOAL_SCALE): boolean {
  const mouth = mouthAtX(ball.pos.x, goalScale);
  return (
    Math.abs(ball.pos.z) < mouth.halfW - PITCH.POST_RADIUS * 0.15 &&
    ball.pos.y < mouth.height - PITCH.POST_RADIUS * 0.15
  );
}

/**
 * Scoring predicate.
 * Normal sides: Blue attacks +X, Red attacks -X.
 * Swapped sides (Wildcard 2nd half): Red attacks +X, Blue attacks -X.
 * Enlarged goals use per-side width and (when scale > 1) crossbar height.
 */
export function scoringTeamForBall(
  ball: BallState,
  sidesSwapped = false,
  goalScale: GoalScaleState = DEFAULT_GOAL_SCALE,
): TeamId | null {
  const xLimit = PITCH.HALF_LENGTH + BALL.RADIUS * 0.45;
  if (ball.pos.x > xLimit) {
    const mouth = goalMouthDims('right', goalScale);
    const zLimit = mouth.halfW - BALL.RADIUS * 0.15;
    if (!(ball.pos.y < mouth.height)) return null;
    if (!(Math.abs(ball.pos.z) < zLimit)) return null;
    return sidesSwapped ? 'red' : 'blue';
  }
  if (ball.pos.x < -xLimit) {
    const mouth = goalMouthDims('left', goalScale);
    const zLimit = mouth.halfW - BALL.RADIUS * 0.15;
    if (!(ball.pos.y < mouth.height)) return null;
    if (!(Math.abs(ball.pos.z) < zLimit)) return null;
    return sidesSwapped ? 'blue' : 'red';
  }
  return null;
}

export function syncBallSpeed(ball: BallState): void {
  ball.speed = hypot3(ball.vel);
}

export function updateBallSpin(ball: BallState, dt: number): void {
  const r = BALL.RADIUS;
  const targetX = -ball.vel.z / r;
  const targetZ = ball.vel.x / r;
  const blend = 1 - Math.exp(-10 * dt);
  ball.spin.x += (targetX - ball.spin.x) * blend;
  ball.spin.z += (targetZ - ball.spin.z) * blend;
  ball.spin.y *= Math.exp(-1.6 * dt);
  if (ball.spin.y > 8) ball.spin.y = 8;
  if (ball.spin.y < -8) ball.spin.y = -8;
}

function reflectVelocity(ball: BallState, nx: number, ny: number, nz: number, restitution: number): number {
  const vn = ball.vel.x * nx + ball.vel.y * ny + ball.vel.z * nz;
  if (vn >= -0.05) return 0;
  const scale = (1 + restitution) * vn;
  ball.vel.x -= scale * nx;
  ball.vel.y -= scale * ny;
  ball.vel.z -= scale * nz;
  return -vn;
}

interface SegmentHit {
  dist: number;
  nx: number;
  ny: number;
  nz: number;
}

function closestOnSegment(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): SegmentHit | null {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const abLen2 = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (abLen2 > 1e-10) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLen2;
    t = clamp(t, 0, 1);
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-8) return null;
  return { dist, nx: dx / dist, ny: dy / dist, nz: dz / dist };
}

/**
 * Geometric reflection off the four goal posts (vertical capsules) and both crossbars.
 * Emits `post_hit` with intensity from the incoming normal speed.
 */
export function resolvePostsAndCrossbar(
  ball: BallState,
  tuning: TuningParams,
  hooks: CollisionHooks,
  goalScale: GoalScaleState = DEFAULT_GOAL_SCALE,
): boolean {
  const hitR = PITCH.POST_RADIUS + BALL.RADIUS;
  const e = tuning.postRestitution;
  let any = false;
  const left = goalMouthDims('left', goalScale);
  const right = goalMouthDims('right', goalScale);
  const posts: Array<{ x: number; z: number; height: number }> = [
    { x: -PITCH.HALF_LENGTH, z: -left.halfW, height: left.height },
    { x: -PITCH.HALF_LENGTH, z: left.halfW, height: left.height },
    { x: PITCH.HALF_LENGTH, z: -right.halfW, height: right.height },
    { x: PITCH.HALF_LENGTH, z: right.halfW, height: right.height },
  ];

  for (const post of posts) {
    const hit = closestOnSegment(
      ball.pos.x,
      ball.pos.y,
      ball.pos.z,
      post.x,
      0,
      post.z,
      post.x,
      post.height,
      post.z,
    );
    if (!hit || hit.dist >= hitR) continue;
    const pen = hitR - hit.dist;
    ball.pos.x += hit.nx * pen;
    ball.pos.y += hit.ny * pen;
    ball.pos.z += hit.nz * pen;
    const impact = reflectVelocity(ball, hit.nx, hit.ny, hit.nz, e);
    if (impact > 0.25) {
      pushEvent(hooks, 'post_hit', ball.pos, impact / 16);
      any = true;
    }
  }

  const bars: Array<{ x: number; y: number; halfW: number }> = [
    { x: -PITCH.HALF_LENGTH, y: left.height, halfW: left.halfW },
    { x: PITCH.HALF_LENGTH, y: right.height, halfW: right.halfW },
  ];
  for (const bar of bars) {
    const hit = closestOnSegment(
      ball.pos.x,
      ball.pos.y,
      ball.pos.z,
      bar.x,
      bar.y,
      -bar.halfW,
      bar.x,
      bar.y,
      bar.halfW,
    );
    if (!hit || hit.dist >= hitR) continue;
    const pen = hitR - hit.dist;
    ball.pos.x += hit.nx * pen;
    ball.pos.y += hit.ny * pen;
    ball.pos.z += hit.nz * pen;
    const impact = reflectVelocity(ball, hit.nx, hit.ny, hit.nz, e);
    if (impact > 0.25) {
      pushEvent(hooks, 'post_hit', ball.pos, impact / 16);
      any = true;
    }
  }

  if (ball.pos.y < BALL.RADIUS) {
    ball.pos.y = BALL.RADIUS;
    if (ball.vel.y < 0) ball.vel.y = 0;
  }
  return any;
}

function bounceAxis(
  ball: BallState,
  axis: 'x' | 'z',
  limit: number,
  side: 1 | -1,
  restitution: number,
  hooks: CollisionHooks,
): void {
  const pos = ball.pos[axis];
  const vel = ball.vel[axis];
  const past = side === 1 ? pos > limit : pos < limit;
  if (!past) return;
  ball.pos[axis] = limit;
  const into = side === 1 ? vel > 0.2 : vel < -0.2;
  if (!into) {
    if (side === 1 && vel > 0) ball.vel[axis] = 0;
    if (side === -1 && vel < 0) ball.vel[axis] = 0;
    return;
  }
  const impact = Math.abs(vel);
  ball.vel[axis] = -vel * restitution;
  pushEvent(hooks, 'wall_hit', ball.pos, impact / 16);
}

/** Rebound-cage walls on Z = ±halfWidth and X = ±halfLength outside the goal opening. */
export function resolveWalls(
  ball: BallState,
  tuning: TuningParams,
  hooks: CollisionHooks,
  goalScale: GoalScaleState = DEFAULT_GOAL_SCALE,
): void {
  const r = BALL.RADIUS;
  const e = tuning.wallRestitution;
  const zMax = PITCH.HALF_WIDTH - r;
  bounceAxis(ball, 'z', zMax, 1, e, hooks);
  bounceAxis(ball, 'z', -zMax, -1, e, hooks);

  if (!isInGoalMouth(ball, goalScale)) {
    const xMax = PITCH.HALF_LENGTH - r;
    bounceAxis(ball, 'x', xMax, 1, e, hooks);
    bounceAxis(ball, 'x', -xMax, -1, e, hooks);
  }
}

/** Keep a ball that has entered the net from escaping through the back or side netting. */
export function resolveNetContainment(ball: BallState, goalScale: GoalScaleState = DEFAULT_GOAL_SCALE): void {
  if (Math.abs(ball.pos.x) <= PITCH.HALF_LENGTH) return;
  const mouth = mouthAtX(ball.pos.x, goalScale);
  if (Math.abs(ball.pos.z) > mouth.halfW + BALL.RADIUS) return;
  if (ball.pos.y > mouth.height + BALL.RADIUS) return;

  const sign = ball.pos.x >= 0 ? 1 : -1;
  const back = sign * (PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH - BALL.RADIUS);
  const side = mouth.halfW - BALL.RADIUS * 0.35;
  if (sign > 0 && ball.pos.x > back) {
    ball.pos.x = back;
    if (ball.vel.x > 0) ball.vel.x *= -0.25;
  } else if (sign < 0 && ball.pos.x < back) {
    ball.pos.x = back;
    if (ball.vel.x < 0) ball.vel.x *= -0.25;
  }
  if (ball.pos.z > side) {
    ball.pos.z = side;
    if (ball.vel.z > 0) ball.vel.z *= -0.3;
  } else if (ball.pos.z < -side) {
    ball.pos.z = -side;
    if (ball.vel.z < 0) ball.vel.z *= -0.3;
  }
  const yMax = mouth.height - BALL.RADIUS * 0.25;
  if (ball.pos.y > yMax) {
    ball.pos.y = yMax;
    if (ball.vel.y > 0) ball.vel.y *= -0.2;
  }
}

export function resolveGround(ball: BallState, tuning: TuningParams, dt: number): void {
  if (ball.pos.y > BALL.RADIUS) return;
  ball.pos.y = BALL.RADIUS;
  if (ball.vel.y < 0) {
    ball.vel.y = -ball.vel.y * tuning.groundRestitution;
    if (ball.vel.y < 0.35) ball.vel.y = 0;
  }
  const h = Math.hypot(ball.vel.x, ball.vel.z);
  if (h <= 0) return;
  const nh = Math.max(0, h - tuning.turfFriction * dt);
  if (nh < BALL.STOP_THRESHOLD) {
    ball.vel.x = 0;
    ball.vel.z = 0;
  } else {
    const s = nh / h;
    ball.vel.x *= s;
    ball.vel.z *= s;
  }
}

function integrateAir(ball: BallState, tuning: TuningParams, dt: number, sidesSwapped = false): void {
  if (ball.homingTeam) {
    // Unmissable homing rocket steers directly toward the opponent's goal mouth
    const attack = teamAttackSign(ball.homingTeam, sidesSwapped);
    const targetX = attack * (PITCH.HALF_LENGTH + BALL.RADIUS * 1.4);
    const targetY = 0.55;
    // Slight corner offset to curve cleanly inside the posts
    const targetZ = clamp(ball.pos.z * 0.25, -0.85, 0.85);
    const dx = targetX - ball.pos.x;
    const dy = targetY - ball.pos.y;
    const dz = targetZ - ball.pos.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const desiredSpeed = Math.max(24.5, hypot3(ball.vel));
    const dvx = (dx / dist) * desiredSpeed;
    const dvy = (dy / dist) * desiredSpeed;
    const dvz = (dz / dist) * desiredSpeed;
    const steer = 1 - Math.exp(-14 * dt);
    ball.vel.x += (dvx - ball.vel.x) * steer;
    ball.vel.y += (dvy - ball.vel.y) * steer;
    ball.vel.z += (dvz - ball.vel.z) * steer;
    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;
    ball.pos.z += ball.vel.z * dt;
    return;
  }

  const airborne = ball.pos.y > BALL.RADIUS + 0.03;
  const drag = airborne ? tuning.airDrag : tuning.airDrag * 0.12;
  const dragMul = Math.exp(-drag * dt);
  ball.vel.x *= dragMul;
  ball.vel.y *= dragMul;
  ball.vel.z *= dragMul;
  ball.vel.y -= BALL.GRAVITY * dt;
  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;
}

export interface FreeBallResult {
  scored: TeamId | null;
}

/**
 * Substep a loose ball: gravity, drag, posts, crossbar, cage walls, net, ground.
 * Goal checks run per substep so a fast shot cannot tunnel through the mouth.
 */
export function simulateFreeBall(
  ball: BallState,
  tuning: TuningParams,
  dt: number,
  hooks: CollisionHooks,
  allowGoal: boolean,
  sidesSwapped = false,
  goalScale: GoalScaleState = DEFAULT_GOAL_SCALE,
): FreeBallResult {
  if (dt <= 0) {
    syncBallSpeed(ball);
    return { scored: null };
  }
  const speed = Math.max(4, hypot3(ball.vel));
  const slices = Math.min(12, Math.max(1, Math.ceil((speed * dt) / 0.1)));
  const slice = dt / slices;
  for (let i = 0; i < slices; i += 1) {
    integrateAir(ball, tuning, slice, sidesSwapped);
    resolvePostsAndCrossbar(ball, tuning, hooks, goalScale);
    resolveWalls(ball, tuning, hooks, goalScale);
    resolveNetContainment(ball, goalScale);
    resolveGround(ball, tuning, slice);
    const maxBallSpeed = ball.megaPower || ball.homingTeam ? BALL.MEGA_MAX_SPEED : BALL.MAX_SPEED;
    capVec3(ball.vel, maxBallSpeed);
    if (allowGoal) {
      const team = scoringTeamForBall(ball, sidesSwapped, goalScale);
      if (team) {
        ball.homingTeam = null;
        ball.megaPower = false;
        updateBallSpin(ball, dt);
        syncBallSpeed(ball);
        return { scored: team };
      }
    }
  }
  // Safety: never leave the cage volume.
  const xCap = PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH + 0.05;
  if (ball.pos.x > xCap) ball.pos.x = xCap;
  if (ball.pos.x < -xCap) ball.pos.x = -xCap;
  const zCap = PITCH.HALF_WIDTH + 0.02;
  if (ball.pos.z > zCap) ball.pos.z = zCap;
  if (ball.pos.z < -zCap) ball.pos.z = -zCap;
  if (ball.pos.y < BALL.RADIUS) ball.pos.y = BALL.RADIUS;
  updateBallSpin(ball, dt);
  syncBallSpeed(ball);
  return { scored: null };
}

/** Pull the owned ball to the dribble lead point with a damped spring and a light touch rhythm. */
export function tetherBall(
  ball: BallState,
  ownerX: number,
  ownerZ: number,
  ownerVelX: number,
  ownerVelZ: number,
  facing: number,
  stridePhase: number,
  sprinting: boolean,
  tuning: TuningParams,
  dt: number,
  simTime: number,
): void {
  const lead = sprinting ? tuning.dribbleSprintLeadDist : tuning.dribbleLeadDist;
  const rhythm = Math.sin(simTime * 13 + stridePhase * 0.5) * 0.028;
  const tx = ownerX + Math.cos(facing) * (lead + rhythm);
  const tz = ownerZ + Math.sin(facing) * (lead + rhythm);
  const inset = BALL.RADIUS;
  const cx = clamp(tx, -PITCH.HALF_LENGTH + inset, PITCH.HALF_LENGTH - inset);
  const cz = clamp(tz, -PITCH.HALF_WIDTH + inset, PITCH.HALF_WIDTH - inset);
  const bob = Math.abs(Math.sin(simTime * 13 + stridePhase)) * 0.012;
  const ty = BALL.RADIUS + bob;
  const dx = cx - ball.pos.x;
  const dy = ty - ball.pos.y;
  const dz = cz - ball.pos.z;
  const dist = Math.hypot(dx, dy, dz);
  const k = tuning.dribbleStiffness * (dist > 0.75 ? 2.6 : 1);
  const damp = 2 * Math.sqrt(Math.max(0.001, k)) * 0.85;
  // Damp relative to the carrier so a sprint keeps the ball on the lead point
  // instead of dragging a full stride behind.
  ball.vel.x += (dx * k - (ball.vel.x - ownerVelX) * damp) * dt;
  ball.vel.y += (dy * k - ball.vel.y * damp) * dt;
  ball.vel.z += (dz * k - (ball.vel.z - ownerVelZ) * damp) * dt;
  capVec3(ball.vel, BALL.MAX_SPEED);
  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;

  const minX = -PITCH.HALF_LENGTH + inset;
  const maxX = PITCH.HALF_LENGTH - inset;
  const minZ = -PITCH.HALF_WIDTH + inset;
  const maxZ = PITCH.HALF_WIDTH - inset;
  if (ball.pos.x < minX) {
    ball.pos.x = minX;
    if (ball.vel.x < 0) ball.vel.x = 0;
  } else if (ball.pos.x > maxX) {
    ball.pos.x = maxX;
    if (ball.vel.x > 0) ball.vel.x = 0;
  }
  if (ball.pos.z < minZ) {
    ball.pos.z = minZ;
    if (ball.vel.z < 0) ball.vel.z = 0;
  } else if (ball.pos.z > maxZ) {
    ball.pos.z = maxZ;
    if (ball.vel.z > 0) ball.vel.z = 0;
  }
  if (ball.pos.y < BALL.RADIUS) {
    ball.pos.y = BALL.RADIUS;
    if (ball.vel.y < 0) ball.vel.y = 0;
  }
  updateBallSpin(ball, dt);
  // A little toe-poke yaw so the ball visibly rolls rather than sliding frozen.
  ball.spin.y += Math.sin(simTime * 9.5) * 1.4 * dt;
  if (ball.spin.y > 6) ball.spin.y = 6;
  if (ball.spin.y < -6) ball.spin.y = -6;
  syncBallSpeed(ball);
}

/** After a goal, park the ball inside the net and kill most of its pace. */
export function dampBallInNet(
  ball: BallState,
  scoringTeam: TeamId,
  sidesSwapped = false,
  goalScale: GoalScaleState = DEFAULT_GOAL_SCALE,
): void {
  const sign = teamAttackSign(scoringTeam, sidesSwapped);
  const dims = goalMouthDims(sign > 0 ? 'right' : 'left', goalScale);
  const back = sign * (PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH - BALL.RADIUS);
  const mouthX = sign * (PITCH.HALF_LENGTH + BALL.RADIUS * 0.7);
  if (sign > 0) {
    ball.pos.x = clamp(ball.pos.x, mouthX, back);
  } else {
    ball.pos.x = clamp(ball.pos.x, back, mouthX);
  }
  const side = dims.halfW - BALL.RADIUS * 0.5;
  ball.pos.z = clamp(ball.pos.z, -side, side);
  ball.pos.y = clamp(ball.pos.y, BALL.RADIUS, dims.height - BALL.RADIUS * 0.4);
  ball.vel.x *= 0.12;
  ball.vel.y *= 0.12;
  ball.vel.z *= 0.12;
  syncBallSpeed(ball);
}
