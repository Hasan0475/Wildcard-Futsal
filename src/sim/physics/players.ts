import { PITCH, PLAYER } from '../constants.ts';
import type { PlayerState, TuningParams } from '../types.ts';
import { clamp, shortestAngle } from './math.ts';

export function clampPlayerToPitch(player: PlayerState): void {
  const xInset = PLAYER.RADIUS;
  const zInset = PLAYER.RADIUS;
  player.pos.x = clamp(player.pos.x, -PITCH.HALF_LENGTH + xInset, PITCH.HALF_LENGTH - xInset);
  player.pos.z = clamp(player.pos.z, -PITCH.HALF_WIDTH + zInset, PITCH.HALF_WIDTH - zInset);
  player.pos.y = 0;
}

/** Push overlapping players apart. Two passes keeps stacks stable without jitter. */
export function separatePlayers(players: PlayerState[]): void {
  const minDist = PLAYER.RADIUS * 2;
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < players.length; i += 1) {
      for (let j = i + 1; j < players.length; j += 1) {
        const a = players[i];
        const b = players[j];
        if (!a || !b) continue;
        let dx = b.pos.x - a.pos.x;
        let dz = b.pos.z - a.pos.z;
        let dist = Math.hypot(dx, dz);
        if (dist < 1e-6) {
          dx = (j - i) * 0.01;
          dz = 0.01;
          dist = Math.hypot(dx, dz);
        }
        if (dist >= minDist) continue;
        const push = (minDist - dist) * 0.5;
        const nx = dx / dist;
        const nz = dz / dist;
        a.pos.x -= nx * push;
        a.pos.z -= nz * push;
        b.pos.x += nx * push;
        b.pos.z += nz * push;
      }
    }
  }
  for (const p of players) clampPlayerToPitch(p);
}

export interface MotionInput {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  speedScale: number;
  infiniteStamina?: boolean;
}

/**
 * Accelerate toward the desired ground velocity, turn to face movement,
 * and drain or restore stamina. Tackling players keep their lunge velocity.
 */
export function integratePlayerMotion(
  player: PlayerState,
  motion: MotionInput,
  tuning: TuningParams,
  dt: number,
): void {
  if (player.action === 'tackling' && player.tackleTimer > 0) {
    player.pos.x += player.vel.x * dt;
    player.pos.z += player.vel.z * dt;
    player.vel.y = 0;
    player.pos.y = 0;
    const spd = Math.hypot(player.vel.x, player.vel.z);
    if (spd > 0.2) player.stridePhase += spd * dt * 2.2;
    return;
  }

  if (player.action === 'stunned') {
    player.vel.x *= Math.exp(-6 * dt);
    player.vel.z *= Math.exp(-6 * dt);
    player.pos.x += player.vel.x * dt;
    player.pos.z += player.vel.z * dt;
    player.vel.y = 0;
    player.pos.y = 0;
    return;
  }

  let mx = Number.isFinite(motion.moveX) ? motion.moveX : 0;
  let mz = Number.isFinite(motion.moveZ) ? motion.moveZ : 0;
  const mag = Math.hypot(mx, mz);
  if (mag > 1) {
    mx /= mag;
    mz /= mag;
  }

  const recovering = player.action === 'recovering';
  const staminaOk = Boolean(motion.infiniteStamina) || player.stamina > 0.08;
  const wantSprint = motion.sprint && mag > 0.15 && staminaOk && !recovering;
  const speedScale = clamp(motion.speedScale, 0.3, 1.85);
  const top = (wantSprint ? tuning.playerSprintSpeed : tuning.playerBaseSpeed) * speedScale * (recovering ? 0.45 : 1);
  const desiredX = (mag > 0.01 ? mx : 0) * top;
  const desiredZ = (mag > 0.01 ? mz : 0) * top;
  let dvx = desiredX - player.vel.x;
  let dvz = desiredZ - player.vel.z;
  const dv = Math.hypot(dvx, dvz);
  const maxDv = tuning.playerAccel * dt;
  if (dv > maxDv && dv > 0) {
    dvx *= maxDv / dv;
    dvz *= maxDv / dv;
  }
  player.vel.x += dvx;
  player.vel.z += dvz;
  player.vel.y = 0;

  if (motion.infiniteStamina) player.stamina = 1;
  else if (wantSprint) player.stamina = Math.max(0, player.stamina - tuning.staminaDrainRate * dt);
  else player.stamina = Math.min(1, player.stamina + tuning.staminaRegenRate * dt);

  if (mag > 0.12) {
    const targetFacing = Math.atan2(mz, mx);
    const delta = shortestAngle(player.facing, targetFacing);
    const maxTurn = tuning.playerTurnRate * dt;
    player.facing += clamp(delta, -maxTurn, maxTurn);
  }

  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  player.pos.y = 0;
  const spd = Math.hypot(player.vel.x, player.vel.z);
  if (spd > 0.2) player.stridePhase += spd * dt * 2.2;

  const moving = spd > 0.45;
  if (player.chargeType === 'pass') player.action = 'charging_pass';
  else if (player.chargeType === 'shot') player.action = 'charging_shot';
  else if (player.recoveryTimer > 0) player.action = 'recovering';
  else if (moving && wantSprint) player.action = 'sprinting';
  else if (moving) player.action = 'running';
  else player.action = 'idle';
}

export function inFrontArc(facing: number, fromX: number, fromZ: number, toX: number, toZ: number, reach: number): boolean {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);
  if (dist > reach || dist < 1e-6) return false;
  const dot = (dx * Math.cos(facing) + dz * Math.sin(facing)) / dist;
  return dot >= PLAYER.TACKLE_ARC_COS;
}
