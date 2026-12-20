import { BALL, isPerfectRelease, MATCH, PITCH, PLAYER, SHOT, MYSTIC, teamAttackSign, WILDCARD } from '../constants.ts';
import type {
  BallState,
  HumanInput,
  MatchEvent,
  MatchState,
  PlayerId,
  PlayerState,
} from '../types.ts';
import { consumeTeamHomingShot, hasTeamEffect, hasTeamMegaKick } from '../rules/wildcard.ts';
import { ballOwnedBy, dampBallInNet, listBalls, syncBallSpeed } from './ball.ts';
import { blendAim, capVec3, clamp, lerp, shotVerticalSpeed } from './math.ts';
import { inFrontArc } from './players.ts';

export const PASS_SELF_PICKUP_LOCK = 0.22;
export const TACKLE_STUN_DURATION = 0.32;

export interface PlayerLocks {
  pickupLock: Record<PlayerId, number>;
  chargeElapsed: Record<PlayerId, number>;
}

export function emptyLocks(): PlayerLocks {
  return {
    pickupLock: { 'blue-0': 0, 'blue-1': 0, 'blue-2': 0, 'red-0': 0, 'red-1': 0, 'red-2': 0 },
    chargeElapsed: { 'blue-0': 0, 'blue-1': 0, 'blue-2': 0, 'red-0': 0, 'red-1': 0, 'red-2': 0 },
  };
}

function teammateOf(state: MatchState, player: PlayerState): PlayerState | undefined {
  return state.players.find((p) => p.team === player.team && p.id !== player.id);
}

function emit(
  state: MatchState,
  type: MatchEvent['type'],
  pos: { x: number; y: number; z: number },
  extra: Partial<MatchEvent> = {},
): void {
  state.events.push({
    type,
    time: state.simTime,
    pos: { x: pos.x, y: pos.y, z: pos.z },
    ...extra,
  });
}

export interface KickHooks {
  /** Human slot that kicked, when the kicker is human. */
  onHumanPass?: (player: PlayerState) => void;
}

function releaseBall(
  state: MatchState,
  player: PlayerState,
  ball: BallState,
  locks: PlayerLocks,
  velX: number,
  velY: number,
  velZ: number,
  spinY: number,
): void {
  ball.ownerId = null;
  player.hasBall = listBalls(state).some((b) => b.ownerId === player.id);
  ball.vel.x = velX;
  ball.vel.y = velY;
  ball.vel.z = velZ;
  const cap = ball.megaPower || ball.homingTeam ? BALL.MEGA_MAX_SPEED : BALL.MAX_SPEED;
  capVec3(ball.vel, cap);
  ball.pos.y = Math.max(ball.pos.y, BALL.RADIUS);
  ball.lastTouchPlayerId = player.id;
  ball.lastTouchTeam = player.team;
  ball.spin.x = -ball.vel.z / BALL.RADIUS;
  ball.spin.z = ball.vel.x / BALL.RADIUS;
  ball.spin.y = spinY;
  syncBallSpeed(ball);
  locks.pickupLock[player.id] = PASS_SELF_PICKUP_LOCK;
  player.chargeType = 'none';
  player.chargeRatio = 0;
  locks.chargeElapsed[player.id] = 0;
}

export function firePass(
  state: MatchState,
  player: PlayerState,
  input: HumanInput,
  locks: PlayerLocks,
  hooks: KickHooks,
): void {
  const tuning = state.tuning;
  const ratio = clamp(player.chargeRatio, 0, 1);
  const mega = hasTeamMegaKick(state, player.team);
  const speed = lerp(tuning.passMinSpeed, tuning.passMaxSpeed, ratio) * (mega ? WILDCARD.MEGA_KICK_MULT : 1);
  const mate = teammateOf(state, player);
  let targetX = Math.cos(player.facing);
  let targetZ = Math.sin(player.facing);
  if (mate) {
    const dx = mate.pos.x - player.pos.x;
    const dz = mate.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    const leadT = clamp(dist / Math.max(4, speed), 0, 0.95);
    targetX = dx + mate.vel.x * leadT;
    targetZ = dz + mate.vel.z * leadT;
  }
  const aim = blendAim(input.moveX, input.moveZ, player.facing, targetX, targetZ, tuning.passAssistWeight);
  const ball = ballOwnedBy(state, player.id) ?? state.ball;
  const side = aim.x * Math.sin(player.facing) - aim.z * Math.cos(player.facing);
  ball.homingTeam = null;
  ball.megaPower = mega;
  releaseBall(state, player, ball, locks, aim.x * speed, 0.35, aim.z * speed, side * 4.5);
  emit(state, 'pass', ball.pos, {
    team: player.team,
    playerId: player.id,
    intensity: 0.35 + 0.6 * ratio,
  });
  if (player.controlledBy !== 'ai') hooks.onHumanPass?.(player);
}

export function fireShot(
  state: MatchState,
  player: PlayerState,
  input: HumanInput,
  locks: PlayerLocks,
): void {
  const tuning = state.tuning;
  const ratio = clamp(player.chargeRatio, 0, 1);
  const heldFraction = tuning.shotChargeTime > 0.001 ? locks.chargeElapsed[player.id] / tuning.shotChargeTime : 1;
  const isHoming = consumeTeamHomingShot(state, player.team);
  const mega = hasTeamMegaKick(state, player.team);
  const attack = teamAttackSign(player.team, state.sidesSwapped);
  const mouthX = attack * (PITCH.HALF_LENGTH - 0.12);
  const mouthZ = clamp(player.pos.z * 0.12, -0.85, 0.85);

  const ball = ballOwnedBy(state, player.id) ?? state.ball;
  if (isHoming) {
    const dx = mouthX - player.pos.x;
    const dz = mouthZ - player.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const homingSpeed = Math.max(24.5, tuning.shotMaxSpeed * 1.12);
    ball.homingTeam = player.team;
    ball.megaPower = true;
    releaseBall(state, player, ball, locks, (dx / dist) * homingSpeed, 1.4, (dz / dist) * homingSpeed, 8);
    emit(state, 'shot', ball.pos, {
      team: player.team,
      playerId: player.id,
      ability: 'homing_shot',
      intensity: 1,
    });
    return;
  }

  const perfect = isPerfectRelease(ratio);
  const speed =
    lerp(tuning.shotMinSpeed, tuning.shotMaxSpeed, ratio) *
    (mega ? WILDCARD.MEGA_KICK_MULT : 1) *
    (perfect ? SHOT.PERFECT_SPEED_MULT : 1);
  const loft = shotVerticalSpeed(heldFraction, tuning.shotMaxLoft);
  const aim = shotAim(state, player, input, mouthX, mouthZ, attack);
  const side = aim.x * Math.sin(player.facing) - aim.z * Math.cos(player.facing);
  ball.homingTeam = null;
  ball.megaPower = mega;
  releaseBall(state, player, ball, locks, aim.x * speed, loft, aim.z * speed, side * 6);
  ball.perfectStrike = perfect;
  emit(state, 'shot', ball.pos, {
    team: player.team,
    playerId: player.id,
    intensity: 0.55 + 0.45 * ratio,
    perfect,
  });
}

/**
 * Shot direction. Pushing the stick toward goal with a sideways lean picks that
 * corner (just inside the post); a straight or neutral stick aims near the
 * middle. A stick pointed away from goal keeps the player's own aim, and an
 * assist weight of 0 means raw stick aim.
 */
function shotAim(
  state: MatchState,
  player: PlayerState,
  input: HumanInput,
  mouthX: number,
  mouthZ: number,
  attack: 1 | -1,
): { x: number; z: number } {
  const assist = state.tuning.shotAssistWeight;
  const stickMag = Math.hypot(input.moveX, input.moveZ);
  // AI shooters choose (and miss) their own target, so their stick is taken as-is.
  if (assist <= 0 || player.controlledBy === 'ai') {
    return blendAim(input.moveX, input.moveZ, player.facing, mouthX - player.pos.x, mouthZ - player.pos.z, 0);
  }
  const towardGoal = stickMag < 0.18 || input.moveX * attack > -0.2 * stickMag;
  if (!towardGoal) {
    return blendAim(input.moveX, input.moveZ, player.facing, mouthX - player.pos.x, mouthZ - player.pos.z, assist);
  }
  const scale = attack > 0 ? state.goalScale.right : state.goalScale.left;
  const halfW = PITCH.GOAL_HALF_WIDTH * scale;
  let targetZ = mouthZ;
  if (stickMag >= 0.18 && Math.abs(input.moveZ) / stickMag >= SHOT.CORNER_STICK_RATIO) {
    targetZ = Math.sign(input.moveZ) * (halfW - SHOT.CORNER_INSET);
  }
  const dx = mouthX - player.pos.x;
  const dz = targetZ - player.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  return { x: dx / d, z: dz / d };
}

function beginCharge(player: PlayerState, locks: PlayerLocks, kind: 'pass' | 'shot'): void {
  player.chargeType = kind;
  player.chargeRatio = 0;
  locks.chargeElapsed[player.id] = 0;
  player.action = kind === 'pass' ? 'charging_pass' : 'charging_shot';
}

function tickCharge(player: PlayerState, locks: PlayerLocks, dt: number, chargeTime: number): void {
  const elapsed = locks.chargeElapsed[player.id] + dt;
  locks.chargeElapsed[player.id] = elapsed;
  const safe = Math.max(0.05, chargeTime);
  player.chargeRatio = clamp(elapsed / safe, 0, 1);
}

/** Button edges for the player who currently owns (or is challenging for) the ball. */
export function resolveBallActions(
  state: MatchState,
  player: PlayerState,
  input: HumanInput,
  locks: PlayerLocks,
  dt: number,
  hooks: KickHooks,
  allowStrikes: boolean,
): void {
  const tuning = state.tuning;
  const owned = ballOwnedBy(state, player.id);
  const hasBall = Boolean(owned);
  if (!hasBall || !allowStrikes) {
    if (!hasBall && player.chargeType !== 'none') {
      player.chargeType = 'none';
      player.chargeRatio = 0;
      locks.chargeElapsed[player.id] = 0;
    }
    return;
  }

  if (player.action === 'stunned' || player.action === 'recovering' || player.action === 'tackling') return;

  if (player.chargeType === 'none') {
    if (input.shootPressed) beginCharge(player, locks, 'shot');
    else if (input.passPressed) beginCharge(player, locks, 'pass');
  }

  if (player.chargeType === 'shot' && (input.shootHeld || input.shootPressed)) {
    tickCharge(player, locks, dt, tuning.shotChargeTime);
  } else if (player.chargeType === 'pass' && (input.passHeld || input.passPressed)) {
    tickCharge(player, locks, dt, tuning.passChargeTime);
  }

  const shotAuto =
    player.chargeType === 'shot' && locks.chargeElapsed[player.id] >= Math.max(0.05, tuning.shotChargeTime) * 1.2;
  const passAuto =
    player.chargeType === 'pass' &&
    locks.chargeElapsed[player.id] >= Math.max(0.05, tuning.passChargeTime) + 0.15;

  if (player.chargeType === 'shot' && (input.shootReleased || shotAuto)) {
    fireShot(state, player, input, locks);
    return;
  }
  if (player.chargeType === 'pass' && (input.passReleased || passAuto)) {
    firePass(state, player, input, locks, hooks);
  }
}

export function tryStartTackle(
  state: MatchState,
  player: PlayerState,
  input: HumanInput,
  allowStrikes: boolean,
): void {
  if (!allowStrikes) return;
  if (ballOwnedBy(state, player.id)) return;
  if (!input.shootPressed) return;
  if (player.tackleCooldown > 0) return;
  if (player.action === 'tackling' || player.action === 'recovering' || player.action === 'stunned') return;
  if (player.chargeType !== 'none') return;

  const mag = Math.hypot(input.moveX, input.moveZ);
  const dirX = mag > 0.2 ? input.moveX / mag : Math.cos(player.facing);
  const dirZ = mag > 0.2 ? input.moveZ / mag : Math.sin(player.facing);
  player.action = 'tackling';
  player.tackleTimer = state.tuning.tackleDuration;
  player.facing = Math.atan2(dirZ, dirX);
  player.vel.x = dirX * state.tuning.tackleSpeed;
  player.vel.z = dirZ * state.tuning.tackleSpeed;
  player.vel.y = 0;
  player.chargeType = 'none';
  player.chargeRatio = 0;
  emit(state, 'tackle_attempt', player.pos, {
    team: player.team,
    playerId: player.id,
    intensity: 0.55,
  });
}

function grantPossession(state: MatchState, winner: PlayerState, ball: BallState): void {
  for (const other of listBalls(state)) {
    if (other !== ball && other.ownerId === winner.id) other.ownerId = null;
  }
  ball.ownerId = winner.id;
  ball.homingTeam = null;
  ball.megaPower = false;
  ball.perfectStrike = false;
  ball.lastTouchPlayerId = winner.id;
  ball.lastTouchTeam = winner.team;
  ball.vel.x *= 0.25;
  ball.vel.z *= 0.25;
  ball.vel.y = 0;
  syncBallSpeed(ball);
  for (const p of state.players) {
    p.hasBall = Boolean(ballOwnedBy(state, p.id));
  }
}

/** Carrier facing vs. direction to the tackler: >0 in front, <0 behind. */
export function tackleApproachDot(carrier: PlayerState, tackler: PlayerState): number {
  const dx = tackler.pos.x - carrier.pos.x;
  const dz = tackler.pos.z - carrier.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return 1;
  return (dx * Math.cos(carrier.facing) + dz * Math.sin(carrier.facing)) / d;
}

export const TACKLE_FRONT_DOT = 0.3;
export const TACKLE_BEHIND_DOT = -0.35;
export const TACKLE_FOUL_STUMBLE = 0.6;
export const TACKLE_POKE_SPEED = 5.2;

/**
 * Resolve an in-progress lunge against any live ball or an un-immune carrier.
 * Against a carrier the approach angle matters: from the front the ball is won
 * cleanly, from the side it is poked loose, and from behind it is a foul — the
 * tackler stumbles and the carrier keeps the ball.
 */
export function resolveTackleContacts(state: MatchState, locks?: PlayerLocks): void {
  for (const tackler of state.players) {
    if (tackler.action !== 'tackling') continue;
    const reach = PLAYER.TACKLE_REACH;
    let wonBall: BallState | undefined;
    let victim: PlayerState | undefined;
    let bestD = Infinity;

    for (const ball of listBalls(state)) {
      if (ball.keeperTeam) continue;
      const owner = ball.ownerId ? state.players.find((p) => p.id === ball.ownerId) : undefined;
      let won = false;
      let nextVictim: PlayerState | undefined;
      if (owner && owner.team !== tackler.team && owner.stealImmunityTimer <= 0) {
        if (inFrontArc(tackler.facing, tackler.pos.x, tackler.pos.z, owner.pos.x, owner.pos.z, reach)) {
          won = true;
          nextVictim = owner;
        }
      }
      if (!won && inFrontArc(tackler.facing, tackler.pos.x, tackler.pos.z, ball.pos.x, ball.pos.z, reach)) {
        if (!owner) won = true;
        else if (owner.team !== tackler.team && owner.stealImmunityTimer <= 0) {
          won = true;
          nextVictim = owner;
        }
      }
      if (!won) continue;
      const d = Math.hypot(tackler.pos.x - ball.pos.x, tackler.pos.z - ball.pos.z);
      if (d < bestD) {
        bestD = d;
        wonBall = ball;
        victim = nextVictim;
      }
    }

    if (!wonBall) continue;

    if (victim) {
      const dot = tackleApproachDot(victim, tackler);
      if (dot < TACKLE_BEHIND_DOT) {
        // Foul from behind: tackler goes down, carrier rides it and keeps the ball.
        tackler.action = 'stunned';
        tackler.recoveryTimer = TACKLE_FOUL_STUMBLE;
        tackler.tackleTimer = 0;
        tackler.tackleCooldown = state.tuning.tackleCooldown;
        tackler.vel.x *= 0.2;
        tackler.vel.z *= 0.2;
        victim.stealImmunityTimer = Math.max(victim.stealImmunityTimer, state.tuning.stealImmunityDuration * 0.6);
        emit(state, 'tackle_foul', victim.pos, { team: tackler.team, playerId: tackler.id, intensity: 0.6 });
        continue;
      }
      if (dot < TACKLE_FRONT_DOT) {
        // Side challenge: the ball is poked loose into a 50/50 scramble.
        const dirX = Math.cos(tackler.facing);
        const dirZ = Math.sin(tackler.facing);
        wonBall.ownerId = null;
        wonBall.vel.x = dirX * TACKLE_POKE_SPEED + victim.vel.x * 0.4;
        wonBall.vel.z = dirZ * TACKLE_POKE_SPEED + victim.vel.z * 0.4;
        wonBall.vel.y = 0.8;
        wonBall.lastTouchPlayerId = tackler.id;
        wonBall.lastTouchTeam = tackler.team;
        syncBallSpeed(wonBall);
        victim.hasBall = listBalls(state).some((b) => b.ownerId === victim.id);
        victim.chargeType = 'none';
        victim.chargeRatio = 0;
        if (locks) {
          locks.pickupLock[victim.id] = 0.3;
          locks.pickupLock[tackler.id] = 0.12;
          locks.chargeElapsed[victim.id] = 0;
        }
        tackler.action = 'recovering';
        tackler.recoveryTimer = state.tuning.tackleRecovery * 0.5;
        tackler.tackleTimer = 0;
        tackler.tackleCooldown = state.tuning.tackleCooldown;
        tackler.vel.x *= 0.4;
        tackler.vel.z *= 0.4;
        emit(state, 'tackle_win', wonBall.pos, { team: tackler.team, playerId: tackler.id, intensity: 0.45 });
        continue;
      }

      victim.hasBall = false;
      victim.action = 'stunned';
      victim.recoveryTimer = TACKLE_STUN_DURATION;
      victim.chargeType = 'none';
      victim.chargeRatio = 0;
      victim.tackleTimer = 0;
      victim.vel.x *= 0.15;
      victim.vel.z *= 0.15;
    }
    tackler.action = 'idle';
    tackler.tackleTimer = 0;
    tackler.tackleCooldown = state.tuning.tackleCooldown;
    tackler.stealImmunityTimer = state.tuning.stealImmunityDuration;
    grantPossession(state, tackler, wonBall);
    emit(state, 'tackle_win', wonBall.pos, {
      team: tackler.team,
      playerId: tackler.id,
      intensity: 0.7,
    });
  }
}

export function finishMissedTackles(state: MatchState): void {
  for (const p of state.players) {
    if (p.action !== 'tackling') continue;
    if (p.tackleTimer > 0) continue;
    p.action = 'recovering';
    p.recoveryTimer = state.tuning.tackleRecovery;
    p.tackleCooldown = state.tuning.tackleCooldown;
    p.vel.x *= 0.35;
    p.vel.z *= 0.35;
  }
}

export function decayActionTimers(state: MatchState, locks: PlayerLocks, dt: number): void {
  const ids: PlayerId[] = ['blue-0', 'blue-1', 'blue-2', 'red-0', 'red-1', 'red-2'];
  for (const id of ids) {
    locks.pickupLock[id] = Math.max(0, locks.pickupLock[id] - dt);
  }
  for (const p of state.players) {
    if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
    if (p.stealImmunityTimer > 0) p.stealImmunityTimer = Math.max(0, p.stealImmunityTimer - dt);
    if (p.action === 'stunned' || p.action === 'recovering') {
      p.recoveryTimer = Math.max(0, p.recoveryTimer - dt);
      if (p.recoveryTimer <= 0) {
        p.recoveryTimer = 0;
        p.action = 'idle';
      }
    }
    if (p.action === 'tackling') {
      p.tackleTimer = Math.max(0, p.tackleTimer - dt);
    }
    if (p.action === 'stunned' || p.action === 'recovering') {
      if (state.ball.ownerId === p.id) state.ball.ownerId = null;
      for (const ball of state.extraBalls) {
        if (ball.ownerId === p.id) ball.ownerId = null;
      }
      p.hasBall = false;
    }
  }
}

export function canPickup(state: MatchState, player: PlayerState, locks: PlayerLocks): boolean {
  if (player.action === 'stunned' || player.action === 'recovering' || player.action === 'tackling') return false;
  if (player.recoveryTimer > 0) return false;
  if (locks.pickupLock[player.id] > 0) return false;
  if (state.phase !== 'playing' && state.phase !== 'overtime') return false;
  return true;
}

/**
 * Control radius for a loose ball. The kicking team's players keep the full
 * radius (so passes are received cleanly) while opponents need to be closer to
 * cut out a firmly struck ball — a crisp pass beats a lazy defender.
 */
export function interceptRadius(player: PlayerState, ball: BallState, flatSpeed: number): number {
  if (!ball.lastTouchTeam || player.team === ball.lastTouchTeam) return PLAYER.POSSESSION_RADIUS;
  return PLAYER.POSSESSION_RADIUS * clamp(1.15 - flatSpeed / 22, 0.5, 1);
}

export function tryPickup(state: MatchState, locks: PlayerLocks): PlayerState | null {
  if (state.phase !== 'playing' && state.phase !== 'overtime') return null;
  const held = new Set<PlayerId>();
  for (const p of state.players) {
    if (ballOwnedBy(state, p.id)) held.add(p.id);
  }
  let mainPicker: PlayerState | null = null;
  let anyPicker: PlayerState | null = null;
  for (const ball of listBalls(state)) {
    if (ball.ownerId || ball.keeperTeam) continue;
    // Unmissable homing shots cannot be casually intercepted mid-flight
    if (ball.homingTeam) continue;
    if (ball.pos.y >= 1.15) continue;
    let best: PlayerState | null = null;
    let bestD: number = PLAYER.POSSESSION_RADIUS;
    const flatSpeed = Math.hypot(ball.vel.x, ball.vel.z);
    for (const p of state.players) {
      if (held.has(p.id)) continue;
      if (!canPickup(state, p, locks)) continue;
      const d = Math.hypot(p.pos.x - ball.pos.x, p.pos.z - ball.pos.z);
      if (d >= interceptRadius(p, ball, flatSpeed)) continue;
      if (d < bestD - 1e-5 || (best && Math.abs(d - bestD) <= 1e-5 && p.id < best.id)) {
        best = p;
        bestD = d;
      }
    }
    if (!best) continue;
    grantPossession(state, best, ball);
    held.add(best.id);
    if (!anyPicker) anyPicker = best;
    if (ball === state.ball) mainPicker = best;
  }
  return mainPicker ?? anyPicker;
}

export function awardGoal(state: MatchState, scoringTeam: 'blue' | 'red', scoringBall?: BallState): void {
  const ball = scoringBall ?? state.ball;
  // Double Goals wildcard and the Mystic stadium each double the goal (stacking to 4).
  let points = hasTeamEffect(state, scoringTeam, 'double_points') ? 2 : 1;
  if (state.theme === 'mystic') points *= MYSTIC.GOAL_MULT;
  state.score[scoringTeam] += points;
  state.lastGoalPoints = points;
  state.lastScoringTeam = scoringTeam;
  const touch = ball.lastTouchPlayerId;
  const fallback: PlayerId = scoringTeam === 'blue' ? 'blue-0' : 'red-0';
  state.lastScorerId = touch ?? ball.ownerId ?? state.ball.ownerId ?? fallback;
  state.phase = 'goal_scored';
  state.phaseTimer = MATCH.GOAL_CELEBRATION_DURATION;
  const goalPos = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
  state.ball.ownerId = null;
  state.extraBalls = [];
  for (const p of state.players) {
    p.hasBall = false;
    p.chargeType = 'none';
    p.chargeRatio = 0;
    if (p.action === 'tackling') {
      p.action = 'idle';
      p.tackleTimer = 0;
    }
  }
  if (ball === state.ball) dampBallInNet(state.ball, scoringTeam, state.sidesSwapped, state.goalScale);
  emit(state, 'goal', goalPos, {
    team: scoringTeam,
    playerId: state.lastScorerId ?? undefined,
    pointsAwarded: points,
    intensity: 1,
  });
}

export function clearCharges(state: MatchState, locks: PlayerLocks): void {
  for (const p of state.players) {
    p.chargeType = 'none';
    p.chargeRatio = 0;
    locks.chargeElapsed[p.id] = 0;
    locks.pickupLock[p.id] = 0;
  }
}
