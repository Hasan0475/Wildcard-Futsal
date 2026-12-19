import { createEmptyInput, PITCH, teamAttackSign } from '../constants.ts';
import type { BallState, Difficulty, HumanInput, MatchState, PlayerState, TeamId, Vec2, WildcardPickup } from '../types.ts';
import type { Rng } from '../physics/math.ts';
import { clamp, safeNorm } from '../physics/math.ts';
import { TACKLE_FRONT_DOT, tackleApproachDot } from '../physics/actions.ts';

export interface DiffProfile {
  speed: number;
  reaction: number;
  passAccuracy: number;
  shotAccuracy: number;
  tackleRange: number;
  shootRange: number;
  passBias: number;
  decisionJitter: number;
  /** Chance to hold position instead of lunging at a carrier from a bad angle. */
  tacklePatience: number;
  /** Seconds spent containing a carrier before committing to a front tackle. */
  jockeyDelay: number;
}

const PROFILES: Record<Difficulty, DiffProfile> = {
  easy: {
    speed: 0.76,
    reaction: 0.42,
    passAccuracy: 0.42,
    shotAccuracy: 0.4,
    tackleRange: 0.84,
    shootRange: 6.4,
    passBias: 0.34,
    decisionJitter: 0.55,
    tacklePatience: 0.35,
    jockeyDelay: 0.15,
  },
  medium: {
    speed: 0.9,
    reaction: 0.22,
    passAccuracy: 0.74,
    shotAccuracy: 0.7,
    tackleRange: 1,
    shootRange: 8.1,
    passBias: 0.52,
    decisionJitter: 0.28,
    tacklePatience: 0.7,
    jockeyDelay: 0.45,
  },
  hard: {
    speed: 1,
    reaction: 0.11,
    passAccuracy: 0.93,
    shotAccuracy: 0.9,
    tackleRange: 1.08,
    shootRange: 9.6,
    passBias: 0.64,
    decisionJitter: 0.1,
    tacklePatience: 0.9,
    jockeyDelay: 0.6,
  },
};

export function getDifficultyProfile(difficulty: Difficulty): DiffProfile {
  return PROFILES[difficulty];
}

export interface AiMemory {
  timer: number;
  tx: number;
  tz: number;
  sprint: boolean;
  pending: 'none' | 'pass' | 'shot' | 'tackle';
  pendingTime: number;
  pendingHeld: number;
  sentPress: boolean;
  aimX: number;
  aimZ: number;
  /** Seconds this defender has been closely containing the carrier. */
  jockeyTime: number;
}

export function freshAiMemory(player: PlayerState): AiMemory {
  return {
    timer: 0,
    tx: player.pos.x,
    tz: player.pos.z,
    sprint: false,
    pending: 'none',
    pendingTime: 0,
    pendingHeld: 0,
    sentPress: false,
    aimX: 0,
    aimZ: 0,
    jockeyTime: 0,
  };
}

/** Chasers follow whichever live ball is closer once a multi-ball is in play. */
function closestBall(player: PlayerState, state: MatchState): BallState {
  if (state.extraBalls.length === 0) return state.ball;
  let best = state.ball;
  let bestD = Math.hypot(player.pos.x - state.ball.pos.x, player.pos.z - state.ball.pos.z);
  for (const ball of state.extraBalls) {
    const d = Math.hypot(player.pos.x - ball.pos.x, player.pos.z - ball.pos.z);
    if (d < bestD) {
      best = ball;
      bestD = d;
    }
  }
  return best;
}

function distToBall(player: PlayerState, state: MatchState): number {
  const ball = closestBall(player, state);
  return Math.hypot(player.pos.x - ball.pos.x, player.pos.z - ball.pos.z);
}

function nearestWildcardCard(player: PlayerState, state: MatchState): WildcardPickup | null {
  if (state.wildcardCards.length <= 1) return state.wildcardCard;
  let best: WildcardPickup | null = null;
  let bestD = Infinity;
  for (const card of state.wildcardCards) {
    const d = Math.hypot(card.pos.x - player.pos.x, card.pos.z - player.pos.z);
    if (d < bestD) {
      best = card;
      bestD = d;
    }
  }
  return best;
}

/** Carrier/support on attack, chaser/defender on defense. Supports 2v2 and 3v2 wildcard backup. */
export function assignRoles(state: MatchState): void {
  const teams: TeamId[] = ['blue', 'red'];
  for (const team of teams) {
    const members = state.players.filter((p) => p.team === team);
    if (members.length < 2) continue;
    const owner =
      state.extraBalls.length === 0
        ? state.ball.ownerId
          ? state.players.find((p) => p.id === state.ball.ownerId)
          : undefined
        : state.players.find(
            (p) =>
              p.team === team &&
              (state.ball.ownerId === p.id || state.extraBalls.some((b) => b.ownerId === p.id)),
          );
    if (owner && owner.team === team) {
      for (const m of members) {
        m.aiRole = m.id === owner.id ? 'carrier' : 'support';
      }
      continue;
    }
    // Our keeper has the ball: everyone spreads out to offer a throw.
    if (!owner && state.ball.keeperTeam === team) {
      for (const m of members) m.aiRole = 'support';
      continue;
    }
    const sorted = members
      .map((p) => ({ p, d: distToBall(p, state) }))
      .sort((x, y) => x.d - y.d);
    const chaser = sorted[0]!.p;
    const looseCounter = !owner && state.ball.lastTouchTeam === team;
    chaser.aiRole = 'chaser';
    for (let i = 1; i < sorted.length; i += 1) {
      const m = sorted[i]!.p;
      if (i === sorted.length - 1) {
        m.aiRole = looseCounter ? 'support' : 'defender';
      } else {
        m.aiRole = 'support';
      }
    }
  }
}

function attackSign(team: TeamId, state: MatchState): number {
  return teamAttackSign(team, state.sidesSwapped);
}

function ownGoalX(team: TeamId, state: MatchState): number {
  return -teamAttackSign(team, state.sidesSwapped) * PITCH.HALF_LENGTH;
}

function laneBlocked(from: Vec2, to: Vec2, opponents: PlayerState[]): boolean {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 0.04) return false;
  for (const o of opponents) {
    const px = o.pos.x - from.x;
    const pz = o.pos.z - from.z;
    let t = (px * dx + pz * dz) / len2;
    t = clamp(t, 0, 1);
    const cx = from.x + dx * t;
    const cz = from.z + dz * t;
    if (Math.hypot(o.pos.x - cx, o.pos.z - cz) < 0.82) return true;
  }
  return false;
}

function supportTarget(player: PlayerState, state: MatchState): Vec2 {
  const sign = attackSign(player.team, state);
  const carrier = state.players.find((p) => p.team === player.team && p.aiRole === 'carrier');
  const ballZ = state.ball.pos.z;
  let tz = clamp(-ballZ * 1.2, -4.1, 4.1);
  if (Math.abs(tz) < 1.1) tz = ballZ >= 0 ? -2.5 : 2.5;
  let tx = state.ball.pos.x + sign * 3.6;
  tx = clamp(tx, -9.4, 9.4);
  if (carrier) {
    const d = Math.hypot(tx - carrier.pos.x, tz - carrier.pos.z);
    if (d < 3) {
      tx += sign * (3 - d);
      tz += tz >= carrier.pos.z ? 1.4 : -1.4;
    }
  }
  return { x: clamp(tx, -9.6, 9.6), z: clamp(tz, -5.4, 5.4) };
}

function defenderTarget(player: PlayerState, state: MatchState): Vec2 {
  const sign = attackSign(player.team, state);
  const ownX = ownGoalX(player.team, state);
  const ball = state.ball.pos;
  let tx = ball.x + (ownX - ball.x) * 0.4;
  const danger = Math.abs(ball.x - ownX) < 6.5;
  if (danger) tx = ownX + sign * 2.15;
  if (sign > 0) tx = clamp(tx, -10.2, -0.35);
  else tx = clamp(tx, 0.35, 10.2);
  const tz = clamp(ball.z * 0.62, -2.15, 2.15);
  return { x: tx, z: tz };
}

function chaserTarget(player: PlayerState, state: MatchState): Vec2 {
  const ball = closestBall(player, state);
  if (ball.keeperTeam && ball.keeperTeam !== player.team) {
    // Opposing keeper holds it: drop off and screen the likely throw lane.
    const goalSign = -teamAttackSign(ball.keeperTeam, state.sidesSwapped);
    return {
      x: clamp(goalSign * (PITCH.HALF_LENGTH - 4.4), -10.2, 10.2),
      z: clamp(ball.pos.z * 0.5, -5.6, 5.6),
    };
  }
  const owner = ball.ownerId ? state.players.find((p) => p.id === ball.ownerId) : undefined;
  if (owner && owner.team !== player.team) {
    // Jockey goal-side of the carrier instead of running straight at the ball.
    const ownX = ownGoalX(player.team, state);
    const g = safeNorm(ownX - owner.pos.x, -owner.pos.z * 0.6, attackSign(owner.team, state), 0);
    const gap = 1.05;
    return {
      x: clamp(owner.pos.x + g.x * gap + owner.vel.x * 0.18, -10.2, 10.2),
      z: clamp(owner.pos.z + g.z * gap + owner.vel.z * 0.18, -5.6, 5.6),
    };
  }
  return {
    x: clamp(ball.pos.x + ball.vel.x * 0.16, -10.2, 10.2),
    z: clamp(ball.pos.z + ball.vel.z * 0.16, -5.6, 5.6),
  };
}

function carrierTarget(player: PlayerState, state: MatchState, rng: Rng, profile: DiffProfile): Vec2 {
  const sign = attackSign(player.team, state);
  const opponents = state.players.filter((p) => p.team !== player.team);
  let tx = player.pos.x + sign * 4.2;
  let tz = player.pos.z * 0.35;
  const nearest = opponents
    .map((o) => ({ o, d: Math.hypot(o.pos.x - player.pos.x, o.pos.z - player.pos.z) }))
    .sort((a, b) => a.d - b.d)[0];
  if (nearest && nearest.d < 2.5) {
    const side = nearest.o.pos.z >= player.pos.z ? -1 : 1;
    tz += side * 2.1;
  }
  if (Math.abs(player.pos.z) > 5) tz = 0;
  if (Math.abs(player.pos.x) > 8.8 && Math.abs(player.pos.z) > 4.2) {
    tx = player.pos.x - sign * 0.4;
    tz = 0;
  }
  tz += rng.nextSigned() * profile.decisionJitter * 0.45;
  return { x: clamp(tx, -9.8, 9.8), z: clamp(tz, -5.5, 5.5) };
}

function aimNoise(profileAccuracy: number, rng: Rng): Vec2 {
  const spread = (1 - profileAccuracy) * 0.85;
  return { x: rng.nextSigned() * spread, z: rng.nextSigned() * spread };
}

function aimInput(mem: AiMemory): HumanInput {
  const input = createEmptyInput();
  input.moveX = mem.aimX;
  input.moveZ = mem.aimZ;
  input.sprint = mem.sprint;
  return input;
}

function steerInto(mem: AiMemory, from: PlayerState): void {
  const dir = safeNorm(mem.tx - from.pos.x, mem.tz - from.pos.z, Math.cos(from.facing), Math.sin(from.facing));
  const d = Math.hypot(mem.tx - from.pos.x, mem.tz - from.pos.z);
  if (d < 0.22) {
    mem.aimX = 0;
    mem.aimZ = 0;
    mem.sprint = false;
    return;
  }
  mem.aimX = dir.x;
  mem.aimZ = dir.z;
  mem.sprint = d > 1.15 && mem.sprint;
}

export function decideAiInput(
  player: PlayerState,
  state: MatchState,
  mem: AiMemory,
  rng: Rng,
  dt: number,
  profile: DiffProfile,
): HumanInput {
  if (state.phase !== 'playing' && state.phase !== 'overtime') {
    mem.pending = 'none';
    return createEmptyInput();
  }

  if (mem.pending === 'pass' || mem.pending === 'shot') {
    mem.pendingHeld += dt;
    const input = createEmptyInput();
    input.moveX = mem.aimX;
    input.moveZ = mem.aimZ;
    input.sprint = mem.sprint;
    if (!mem.sentPress) {
      mem.sentPress = true;
      if (mem.pending === 'pass') {
        input.passPressed = true;
        input.passHeld = true;
      } else {
        input.shootPressed = true;
        input.shootHeld = true;
      }
      return input;
    }
    if (mem.pendingHeld >= mem.pendingTime) {
      if (mem.pending === 'pass') input.passReleased = true;
      else input.shootReleased = true;
      mem.pending = 'none';
      mem.sentPress = false;
      return input;
    }
    if (mem.pending === 'pass') input.passHeld = true;
    else input.shootHeld = true;
    return input;
  }

  // Track how long this defender has been containing an opposing carrier up close.
  {
    const ball = closestBall(player, state);
    const owner = ball.ownerId ? state.players.find((p) => p.id === ball.ownerId) : undefined;
    const close =
      player.aiRole === 'chaser' &&
      owner !== undefined &&
      owner.team !== player.team &&
      Math.hypot(owner.pos.x - player.pos.x, owner.pos.z - player.pos.z) < 1.9;
    mem.jockeyTime = close ? mem.jockeyTime + dt : 0;
  }

  mem.timer -= dt;
  const ready = mem.timer <= 0;
  if (ready) {
    mem.timer = profile.reaction * (0.82 + rng.next() * 0.36);
    const mates = state.players.find((p) => p.team === player.team && p.id !== player.id);
    const opponents = state.players.filter((p) => p.team !== player.team);
    if (player.aiRole === 'carrier') {
      const sign = attackSign(player.team, state);
      const goalX = sign * PITCH.HALF_LENGTH;
      const goalDist = Math.abs(goalX - player.pos.x);
      const centered = Math.abs(player.pos.z) < 3.1;
      const matePoint = mates ? { x: mates.pos.x, z: mates.pos.z } : { x: player.pos.x, z: player.pos.z };
      const blocked = mates ? laneBlocked(player.pos, matePoint, opponents) : false;
      const wantShot = goalDist < profile.shootRange && centered && Math.abs(player.pos.z) < PITCH.GOAL_HALF_WIDTH + 2.2;
      const underPressure = opponents.some(
        (o) => Math.hypot(o.pos.x - player.pos.x, o.pos.z - player.pos.z) < 2.15,
      );
      // Never thread a pass straight into a defender; bank it off the wall from a wing instead.
      const canBank = blocked && Math.abs(player.pos.z) > 2.4;
      const laneOk = !blocked || canBank;
      const wantPass =
        Boolean(mates) &&
        laneOk &&
        (underPressure || canBank || rng.next() < profile.passBias * 0.55) &&
        goalDist > 5.5;
      if (wantShot && rng.next() < 0.45 + profile.shotAccuracy * 0.5) {
        mem.pending = 'shot';
        mem.pendingHeld = 0;
        mem.sentPress = false;
        mem.pendingTime = 0.12 + clamp(goalDist / 18, 0, 0.28);
        // Skilled shooters sometimes time a perfect release.
        if (rng.next() < clamp(profile.shotAccuracy - 0.6, 0, 0.35)) {
          mem.pendingTime = state.tuning.shotChargeTime * 0.87;
        }
        const noise = aimNoise(profile.shotAccuracy, rng);
        // Pick the corner away from the keeper (or the open side of the goal).
        const keeper = state.keepers.find((k) => k.team !== player.team);
        const goalScale = goalX > 0 ? state.goalScale.right : state.goalScale.left;
        const cornerZ = PITCH.GOAL_HALF_WIDTH * goalScale - 0.45;
        const side = keeper
          ? keeper.pos.z > player.pos.z * 0.15
            ? -1
            : 1
          : rng.next() < 0.5
            ? -1
            : 1;
        const aim = safeNorm(goalX - player.pos.x + noise.x, side * cornerZ - player.pos.z + noise.z, sign, 0);
        mem.aimX = aim.x;
        mem.aimZ = aim.z;
        mem.sprint = false;
      } else if (wantPass && mates) {
        mem.pending = 'pass';
        mem.pendingHeld = 0;
        mem.sentPress = false;
        mem.pendingTime = 0.06 + (1 - profile.passAccuracy) * 0.12;
        const nearWing = Math.abs(player.pos.z) > 2.4;
        if (blocked && nearWing) {
          const wallZ = Math.sign(player.pos.z || 1) * (PITCH.HALF_WIDTH - 1.05);
          const bank = safeNorm(
            sign * 3.2,
            wallZ - player.pos.z,
            0,
            Math.sign(player.pos.z || 1),
          );
          mem.aimX = bank.x;
          mem.aimZ = bank.z;
        } else if (profile.passAccuracy > 0.85) {
          mem.aimX = 0;
          mem.aimZ = 0;
        } else {
          const noise = aimNoise(profile.passAccuracy, rng);
          const aim = safeNorm(mates.pos.x - player.pos.x + noise.x, mates.pos.z - player.pos.z + noise.z, 1, 0);
          mem.aimX = aim.x;
          mem.aimZ = aim.z;
        }
        mem.sprint = false;
      } else {
        const target = carrierTarget(player, state, rng, profile);
        mem.tx = target.x;
        mem.tz = target.z;
        mem.sprint = true;
        mem.pending = 'none';
      }
    } else if (player.aiRole === 'chaser') {
      const chaseBall = closestBall(player, state);
      const target = chaserTarget(player, state);
      mem.tx = target.x;
      mem.tz = target.z;
      mem.sprint = true;
      const d = Math.hypot(player.pos.x - chaseBall.pos.x, player.pos.z - chaseBall.pos.z);
      const toBall = safeNorm(chaseBall.pos.x - player.pos.x, chaseBall.pos.z - player.pos.z, Math.cos(player.facing), Math.sin(player.facing));
      const faceDot = Math.cos(player.facing) * toBall.x + Math.sin(player.facing) * toBall.z;
      const owner = chaseBall.ownerId ? state.players.find((p) => p.id === chaseBall.ownerId) : undefined;
      const enemyBall = (!owner || owner.team !== player.team) && !chaseBall.keeperTeam;
      // Against a carrier, only lunge from in front (a side or rear tackle risks a
      // poke-loose or a foul); patient defenders wait for the angle.
      let goodAngle = true;
      if (owner && owner.team !== player.team) {
        const front = tackleApproachDot(owner, player) > TACKLE_FRONT_DOT;
        // Per-decision chance scaled by decision rate so patience means the same per second.
        const rashChance = (1 - profile.tacklePatience) * profile.reaction * 1.5;
        // Pounce while the carrier winds up a kick, otherwise contain them for a moment first.
        const vulnerable = owner.chargeType !== 'none';
        const settled = mem.jockeyTime >= profile.jockeyDelay;
        goodAngle = (front && (vulnerable || settled)) || rng.next() < rashChance;
      }
      if (
        enemyBall &&
        goodAngle &&
        d < 1.32 * profile.tackleRange &&
        faceDot > 0.45 &&
        player.tackleCooldown <= 0 &&
        player.action !== 'recovering' &&
        player.action !== 'stunned'
      ) {
        mem.pending = 'tackle';
        mem.aimX = toBall.x;
        mem.aimZ = toBall.z;
      }
    } else if (player.aiRole === 'support') {
      const card = nearestWildcardCard(player, state);
      if (card) {
        const cardDist = Math.hypot(card.pos.x - player.pos.x, card.pos.z - player.pos.z);
        if (cardDist < 8.5) {
          mem.tx = card.pos.x;
          mem.tz = card.pos.z;
          mem.sprint = true;
        } else {
          const target = supportTarget(player, state);
          mem.tx = target.x;
          mem.tz = player.isExtraTeammate ? clamp(-target.z, -5.2, 5.2) : target.z;
          mem.sprint = distToBall(player, state) > 2.5;
        }
      } else {
        const target = supportTarget(player, state);
        mem.tx = target.x;
        mem.tz = player.isExtraTeammate ? clamp(-target.z, -5.2, 5.2) : target.z;
        mem.sprint = distToBall(player, state) > 2.5;
      }
    } else {
      const target = defenderTarget(player, state);
      mem.tx = target.x;
      mem.tz = target.z;
      const ownX = ownGoalX(player.team, state);
      mem.sprint = Math.abs(state.ball.pos.x - ownX) < 7 && distToBall(player, state) > 2.2;
    }
  }

  if (mem.pending === 'tackle') {
    const input = createEmptyInput();
    input.moveX = mem.aimX;
    input.moveZ = mem.aimZ;
    input.sprint = true;
    input.shootPressed = true;
    mem.pending = 'none';
    return input;
  }

  if (mem.pending === 'none') {
    steerInto(mem, player);
    const steering = aimInput(mem);
    steering.sprint = mem.sprint && player.stamina > 0.12;
    return steering;
  }

  return aimInput(mem);
}

export function resetAiMemory(mem: AiMemory, player: PlayerState): void {
  mem.timer = 0;
  mem.tx = player.pos.x;
  mem.tz = player.pos.z;
  mem.sprint = false;
  mem.pending = 'none';
  mem.pendingHeld = 0;
  mem.pendingTime = 0;
  mem.sentPress = false;
  mem.aimX = 0;
  mem.aimZ = 0;
  mem.jockeyTime = 0;
}
