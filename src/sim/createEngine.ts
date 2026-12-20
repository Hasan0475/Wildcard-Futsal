import {
  BALL,
  createEmptyInput,
  DEFAULT_CONFIG,
  DEFAULT_TUNING,
  halfDurationForFormat,
  isWildcardFormat,
  MATCH,
  ROSTER,
} from './constants.ts';
import {
  assignRoles,
  decideAiInput,
  freshAiMemory,
  getDifficultyProfile,
  resetAiMemory,
  type AiMemory,
} from './ai/tactics.ts';
import {
  clearCharges,
  decayActionTimers,
  emptyLocks,
  resolveBallActions,
  resolveTackleContacts,
  finishMissedTackles,
  tryPickup,
  tryStartTackle,
  awardGoal,
  type PlayerLocks,
} from './physics/actions.ts';
import { listBalls, resolveGround, resolveNetContainment, simulateFreeBall, syncBallSpeed, tetherBall, updateBallSpin } from './physics/ball.ts';
import { createRng, type Rng } from './physics/math.ts';
import { integratePlayerMotion, separatePlayers } from './physics/players.ts';
import {
  activeHumansFromPlayers,
  advanceClock,
  applyCornerFailsafe,
  celebrationOutcome,
  concededTeam,
  endMatch,
  initialClock,
  placeKickoff,
  regulationWinner,
  startHalftime,
  startOvertime,
  switchToTeammate,
  switchHumanTo,
  updatePassTargets,
  type CornerMemory,
} from './rules/flow.ts';
import { resolveIceCrackCollisions } from './rules/weather.ts';
import {
  createKeeperRuntime,
  createKeepers,
  keeperHeldBall,
  resetKeeperRuntime,
  separateFromKeepers,
  updateKeepers,
  type KeeperRuntime,
} from './rules/keeper.ts';
import {
  createWildcardCounters,
  pickRandomTheme,
  playerHasInfiniteStamina,
  playerWildcardSpeedMult,
  recomputeGoalScale,
  rollNextThemeShiftDelay,
  rollNextWildcardDelay,
  spawnWildcardCard,
  leaveMysticIfActive,
  tickWildcardSystem,
  triggerThemeShiftNow,
  type WildcardCounters,
} from './rules/wildcard.ts';
import type {
  BallState,
  HumanInput,
  HumanSlot,
  MatchConfig,
  MatchState,
  PlayerId,
  PlayerState,
  SimulationEngine,
  StadiumTheme,
  StepInputs,
  TeamId,
  TuningParams,
  WildcardAbility,
  WildcardSpawnOptions,
} from './types.ts';

interface LivePass {
  fromId: PlayerId;
  slot: HumanSlot;
  team: TeamId;
  expire: number;
}

function buildPlayers(config: MatchConfig): PlayerState[] {
  return ROSTER.map((slot) => {
    let controlledBy: HumanSlot | 'ai' = 'ai';
    if (config.mode === '1p_ai' && slot.id === 'blue-0') controlledBy = 0;
    if (config.mode === '2p_vs') {
      if (slot.id === 'blue-0') controlledBy = 0;
      if (slot.id === 'red-0') controlledBy = 1;
    }
    if (config.mode === '2p_coop') {
      if (slot.id === 'blue-0') controlledBy = 0;
      if (slot.id === 'blue-1') controlledBy = 1;
    }
    const pos = slot.team === 'blue' ? slot.kickoffAttackingPos : slot.kickoffDefendingPos;
    return {
      id: slot.id,
      team: slot.team,
      slotIndex: slot.slotIndex,
      jerseyNumber: slot.jerseyNumber,
      pos: { x: pos.x, y: 0, z: pos.z },
      vel: { x: 0, y: 0, z: 0 },
      facing: slot.team === 'blue' ? 0 : Math.PI,
      stamina: 1,
      hasBall: false,
      action: 'idle',
      chargeType: 'none',
      chargeRatio: 0,
      tackleTimer: 0,
      tackleCooldown: 0,
      recoveryTimer: 0,
      stealImmunityTimer: 0,
      controlledBy,
      aiRole: slot.slotIndex === 0 ? 'chaser' : 'support',
      stridePhase: 0,
    };
  });
}

function normalizeInput(raw: HumanInput | undefined): HumanInput {
  const base = createEmptyInput();
  if (!raw) return base;
  return {
    moveX: Number.isFinite(raw.moveX) ? raw.moveX : 0,
    moveZ: Number.isFinite(raw.moveZ) ? raw.moveZ : 0,
    sprint: Boolean(raw.sprint),
    passPressed: Boolean(raw.passPressed),
    passHeld: Boolean(raw.passHeld),
    passReleased: Boolean(raw.passReleased),
    shootPressed: Boolean(raw.shootPressed),
    shootHeld: Boolean(raw.shootHeld),
    shootReleased: Boolean(raw.shootReleased),
  };
}

function mergeSetup(
  prev: MatchConfig | undefined,
  partial?: Partial<MatchConfig>,
): { config: MatchConfig; tuning: TuningParams; seed: number } {
  const mode = partial?.mode ?? prev?.mode ?? DEFAULT_CONFIG.mode;
  const difficulty = partial?.difficulty ?? prev?.difficulty ?? DEFAULT_CONFIG.difficulty;
  const format = partial?.format ?? prev?.format ?? DEFAULT_CONFIG.format;
  const theme = partial?.theme ?? prev?.theme ?? DEFAULT_CONFIG.theme;
  let seed = 1337;
  if (partial && Object.prototype.hasOwnProperty.call(partial, 'seed') && partial.seed !== undefined) seed = partial.seed;
  else if (prev?.seed !== undefined) seed = prev.seed;
  const tuning: TuningParams = {
    ...DEFAULT_TUNING,
    ...(prev?.tuning ?? {}),
    ...(partial?.tuning ?? {}),
  };
  const keepers = partial?.keepers ?? prev?.keepers ?? true;
  const config: MatchConfig = { mode, difficulty, format, theme, seed, tuning, keepers };
  return { config, tuning, seed };
}

/**
 * Deterministic 60 Hz cage match: physics, rules, and 2v2 tactical AI.
 */
export function createSimulationEngine(initialConfig?: Partial<MatchConfig>): SimulationEngine {
  let merged = mergeSetup(undefined, { ...DEFAULT_CONFIG, ...initialConfig, tuning: initialConfig?.tuning });
  let config = merged.config;
  let tuning = merged.tuning;
  let seed = merged.seed;
  const rng: Rng = createRng(seed);
  let locks: PlayerLocks = emptyLocks();
  let livePass: LivePass | null = null;
  let opened = false;
  let wildcardCounters: WildcardCounters = createWildcardCounters();
  const corner: CornerMemory = { timer: 0 };
  const keeperRt: KeeperRuntime = createKeeperRuntime();
  const aiMem = new Map<PlayerId, AiMemory>();
  let state = createState();

  function createState(): MatchState {
    const players = buildPlayers(config);
    const isWildcard = isWildcardFormat(config.format);
    const initialTheme: StadiumTheme = isWildcard
      ? pickRandomTheme(rng)
      : (config.theme ?? 'grass_jungle');
    const next: MatchState = {
      tick: 0,
      simTime: 0,
      phase: 'kickoff',
      phaseTimer: MATCH.KICKOFF_DURATION,
      half: 1,
      sidesSwapped: false,
      clockRemaining: initialClock(config.format),
      isOvertime: false,
      theme: initialTheme,
      score: { blue: 0, red: 0 },
      lastScoringTeam: null,
      lastScorerId: null,
      winner: null,
      kickoffTeam: 'blue',
      players,
      ball: {
        pos: { x: 0, y: BALL.RADIUS, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        spin: { x: 0, y: 0, z: 0 },
        ownerId: null,
        lastTouchPlayerId: null,
        lastTouchTeam: null,
        speed: 0,
        homingTeam: null,
        megaPower: false,
      },
      extraBalls: [],
      keepers: config.keepers === false ? [] : createKeepers(),
      goalScale: { left: 1, right: 1 },
      activeHumanPlayers: {},
      passTargetIds: {},
      wildcardCard: null,
      wildcardCards: [],
      activeWildcards: [],
      activeWeather: null,
      nextWildcardIn: isWildcard ? rollNextWildcardDelay(rng, true) : 0,
      nextThemeShiftIn: isWildcard ? rollNextThemeShiftDelay(rng) : 0,
      mysticRemaining: 0,
      mysticUsed: false,
      events: [],
      config,
      tuning,
    };
    activeHumansFromPlayers(next);
    placeKickoff(next, 'blue');
    next.events = [];
    updatePassTargets(next);
    return next;
  }

  function bootMemory(): void {
    aiMem.clear();
    for (const p of state.players) aiMem.set(p.id, freshAiMemory(p));
    locks = emptyLocks();
    livePass = null;
    wildcardCounters = createWildcardCounters();
    corner.timer = 0;
    resetKeeperRuntime(keeperRt);
    opened = false;
  }

  bootMemory();

  function clearAiPending(id: PlayerId | undefined): void {
    if (!id) return;
    const mem = aiMem.get(id);
    if (!mem) return;
    mem.pending = 'none';
    mem.sentPress = false;
    mem.pendingHeld = 0;
  }

  function syncOwnership(): void {
    for (const p of state.players) {
      p.hasBall = state.ball.ownerId === p.id || state.extraBalls.some((b) => b.ownerId === p.id);
    }
    syncBallSpeed(state.ball);
    for (const ball of state.extraBalls) syncBallSpeed(ball);
    recomputeGoalScale(state);
  }

  function relax(dt: number): void {
    for (const p of state.players) {
      p.vel.x *= Math.exp(-4 * dt);
      p.vel.z *= Math.exp(-4 * dt);
      p.pos.x += p.vel.x * dt;
      p.pos.z += p.vel.z * dt;
      p.vel.y = 0;
      p.pos.y = 0;
      const dx = state.ball.pos.x - p.pos.x;
      const dz = state.ball.pos.z - p.pos.z;
      const mag = Math.hypot(dx, dz);
      if (mag > 0.25) {
        const target = Math.atan2(dz, dx);
        let delta = target - p.facing;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        const maxTurn = 1.8 * dt;
        if (delta > maxTurn) delta = maxTurn;
        if (delta < -maxTurn) delta = -maxTurn;
        p.facing += delta;
      }
    }
    separatePlayers(state.players);
    resolveIceCrackCollisions(state);
    const ball = state.ball;
    ball.vel.y -= BALL.GRAVITY * dt;
    ball.vel.x *= Math.exp(-2.4 * dt);
    ball.vel.z *= Math.exp(-2.4 * dt);
    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;
    ball.pos.z += ball.vel.z * dt;
    resolveGround(ball, tuning, dt);
    if (state.phase === 'goal_scored' || state.phase === 'full_time') resolveNetContainment(ball, state.goalScale);
    updateBallSpin(ball, dt);
    syncBallSpeed(ball);
  }

  function finishCelebration(): void {
    const outcome = celebrationOutcome(state);
    const scoring = state.lastScoringTeam;
    const kicking = scoring ? concededTeam(scoring) : state.kickoffTeam;
    if (outcome === 'full_time') {
      endMatch(state, regulationWinner(state));
      return;
    }
    if (outcome === 'halftime') {
      startHalftime(state);
      leaveMysticIfActive(state, rng);
      return;
    }
    if (outcome === 'overtime_kickoff') {
      startOvertime(state);
      leaveMysticIfActive(state, rng);
    }
    placeKickoff(state, kicking);
    clearCharges(state, locks);
    livePass = null;
    corner.timer = 0;
    for (const p of state.players) {
      const mem = aiMem.get(p.id);
      if (mem) resetAiMemory(mem, p);
    }
  }

  function finishHalftime(): void {
    state.half = 2;
    state.sidesSwapped = true;
    state.clockRemaining = halfDurationForFormat(state.config.format);
    placeKickoff(state, 'red');
    clearCharges(state, locks);
    livePass = null;
    corner.timer = 0;
    for (const p of state.players) {
      const mem = aiMem.get(p.id);
      if (mem) resetAiMemory(mem, p);
    }
  }

  function resolveReceive(picker: PlayerState): void {
    if (!livePass) return;
    if (state.simTime > livePass.expire || picker.team !== livePass.team || picker.id === livePass.fromId) {
      livePass = null;
      return;
    }
    if (picker.controlledBy !== 'ai') {
      livePass = null;
      return;
    }
    const from = state.players.find((p) => p.id === livePass?.fromId);
    if (from && livePass && from.controlledBy === livePass.slot) {
      const slot = livePass.slot;
      if (switchHumanTo(state, slot, picker.id)) {
        clearAiPending(from.id);
        clearAiPending(picker.id);
      }
    }
    livePass = null;
  }

  return {
    step(inputs: StepInputs, dt: number): MatchState {
      const hdt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : dt === 0 ? 0 : MATCH.FIXED_DT;
      state.events = [];
      state.tick += 1;
      state.simTime += hdt;
      state.tuning = tuning;
      state.config = config;
      for (const player of state.players) {
        player.burnTimer = Math.max(0, (player.burnTimer ?? 0) - hdt);
      }

      if (!opened && state.phase === 'kickoff') {
        state.events.push({
          type: 'kickoff',
          time: state.simTime,
          pos: { x: state.ball.pos.x, y: state.ball.pos.y, z: state.ball.pos.z },
          team: state.kickoffTeam,
          playerId: state.ball.ownerId ?? undefined,
          intensity: 0.45,
        });
        opened = true;
      }

      if (state.phase === 'full_time') {
        relax(hdt);
        updatePassTargets(state);
        syncOwnership();
        return state;
      }

      if (state.phase === 'goal_scored') {
        relax(hdt);
        // Keep the match timer running during goal celebrations (no pause)
        if (!state.isOvertime) {
          if (state.config.format === 'first_to_5') {
            state.clockRemaining += hdt;
          } else {
            state.clockRemaining = Math.max(0, state.clockRemaining - hdt);
          }
        } else {
          state.clockRemaining += hdt;
        }
        state.phaseTimer = Math.max(0, state.phaseTimer - hdt);
        if (state.phaseTimer <= 0) finishCelebration();
        updatePassTargets(state);
        syncOwnership();
        return state;
      }

      if (state.phase === 'halftime') {
        relax(hdt);
        state.phaseTimer = Math.max(0, state.phaseTimer - hdt);
        if (state.phaseTimer <= 0) finishHalftime();
        updatePassTargets(state);
        syncOwnership();
        return state;
      }

      decayActionTimers(state, locks, hdt);
      assignRoles(state);
      if (livePass && state.simTime > livePass.expire) livePass = null;

      const allowStrikes = state.phase === 'playing' || state.phase === 'overtime';
      const profile = getDifficultyProfile(config.difficulty);
      const frameInputs: HumanInput[] = [];
      for (const player of state.players) {
        if (player.controlledBy === 'ai') {
          let mem = aiMem.get(player.id);
          if (!mem) {
            mem = freshAiMemory(player);
            aiMem.set(player.id, mem);
          }
          frameInputs.push(decideAiInput(player, state, mem, rng, hdt, profile));
        } else if (!allowStrikes) {
          // Hold humans at kickoff positions until kickoff whistle so they can't jump the AI
          const raw = normalizeInput(inputs.humans[player.controlledBy]);
          const locked = createEmptyInput();
          locked.passPressed = raw.passPressed;
          frameInputs.push(locked);
        } else {
          frameInputs.push(normalizeInput(inputs.humans[player.controlledBy]));
        }
      }

      // A human pressing pass while their keeper holds the ball calls for the throw.
      if (allowStrikes && state.keepers.length > 0) {
        for (let i = 0; i < state.players.length; i += 1) {
          const player = state.players[i];
          const input = frameInputs[i];
          if (!player || !input || player.controlledBy === 'ai' || !input.passPressed) continue;
          if (!keeperHeldBall(state, player.team)) continue;
          keeperRt.throwRequest[player.team] = player.id;
          input.passPressed = false;
          input.passHeld = false;
        }
      }

      for (let i = 0; i < state.players.length; i += 1) {
        const player = state.players[i];
        const input = frameInputs[i];
        if (!player || !input) continue;
        const hadBall =
          state.ball.ownerId === player.id || state.extraBalls.some((b) => b.ownerId === player.id);
        resolveBallActions(state, player, input, locks, hdt, {
          onHumanPass(kicker) {
            if (kicker.controlledBy === 'ai' || config.mode === '2p_coop') return;
            livePass = {
              fromId: kicker.id,
              slot: kicker.controlledBy,
              team: kicker.team,
              expire: state.simTime + 2.6,
            };
          },
        }, allowStrikes);
        if (!hadBall && input.passPressed && player.controlledBy !== 'ai') {
          const before = state.activeHumanPlayers[player.controlledBy];
          if (switchToTeammate(state, player.controlledBy)) {
            clearAiPending(before);
            clearAiPending(state.activeHumanPlayers[player.controlledBy]);
          }
        }
        if (!hadBall) tryStartTackle(state, player, input, allowStrikes);
      }

      for (let i = 0; i < state.players.length; i += 1) {
        const player = state.players[i];
        const input = frameInputs[i];
        if (!player || !input) continue;
        const baseScale = player.controlledBy === 'ai' ? profile.speed : 1;
        const speedScale = baseScale * playerWildcardSpeedMult(state, player);
        const infiniteStamina = playerHasInfiniteStamina(state, player);
        integratePlayerMotion(
          player,
          { moveX: input.moveX, moveZ: input.moveZ, sprint: input.sprint, speedScale, infiniteStamina },
          tuning,
          hdt,
        );
      }
      separatePlayers(state.players);
      separateFromKeepers(state);
      resolveIceCrackCollisions(state);
      if (allowStrikes) {
        resolveTackleContacts(state, locks);
        finishMissedTackles(state);
      }
      if (state.keepers.length > 0) updateKeepers(state, keeperRt, rng, hdt, allowStrikes);

      const hooks = { events: state.events, time: state.simTime };
      let scored: TeamId | null = null;
      let scoringBall: BallState | null = null;
      const simulateOwnedOrFree = (ball: BallState): TeamId | null => {
        if (ball.keeperTeam) return null;
        if (ball.ownerId) {
          const carrier = state.players.find((p) => p.id === ball.ownerId);
          if (carrier && (carrier.action === 'stunned' || carrier.action === 'recovering')) {
            ball.ownerId = null;
            carrier.hasBall = false;
          }
        }
        const holder = ball.ownerId ? state.players.find((p) => p.id === ball.ownerId) : undefined;
        if (holder) {
          tetherBall(
            ball,
            holder.pos.x,
            holder.pos.z,
            holder.vel.x,
            holder.vel.z,
            holder.facing,
            holder.stridePhase,
            holder.action === 'sprinting',
            tuning,
            hdt,
            state.simTime,
          );
          return null;
        }
        return simulateFreeBall(ball, tuning, hdt, hooks, allowStrikes, state.sidesSwapped, state.goalScale).scored;
      };

      for (const ball of listBalls(state)) {
        const team = simulateOwnedOrFree(ball);
        if (team && !scored) {
          scored = team;
          scoringBall = ball;
        }
      }

      if (scored) {
        advanceClock(state, hdt);
        awardGoal(state, scored, scoringBall ?? undefined);
        livePass = null;
        for (const p of state.players) locks.chargeElapsed[p.id] = 0;
        updatePassTargets(state);
        syncOwnership();
        return state;
      }

      if (state.phase === 'kickoff') {
        state.phaseTimer = Math.max(0, state.phaseTimer - hdt);
        if (state.phaseTimer <= 1e-6) {
          state.phaseTimer = 0;
          state.phase = state.isOvertime ? 'overtime' : 'playing';
        }
      } else if (state.phase === 'playing' || state.phase === 'overtime') {
        const hint = advanceClock(state, hdt);
        tickWildcardSystem(state, rng, hdt, wildcardCounters);
        // Ensure AI memory exists for any newly spawned extra wildcard teammate
        for (const p of state.players) {
          if (!aiMem.has(p.id)) aiMem.set(p.id, freshAiMemory(p));
        }

        const prevOwner = state.ball.ownerId;
        const popped = applyCornerFailsafe(state.ball, hdt, corner);
        if (popped) {
          if (prevOwner) {
            locks.pickupLock[prevOwner] = 0.45;
            const stuck = state.players.find((p) => p.id === prevOwner);
            if (stuck) {
              stuck.hasBall = false;
              stuck.pos.x += Math.sign(state.ball.vel.x) * 0.35;
              stuck.pos.z += Math.sign(state.ball.vel.z) * 0.35;
            }
          }
          separatePlayers(state.players);
          resolveIceCrackCollisions(state);
        } else {
          const picker = tryPickup(state, locks);
          if (picker) resolveReceive(picker);
        }
        if (hint === 'halftime') {
          startHalftime(state);
          leaveMysticIfActive(state, rng);
        } else if (hint === 'full_time') {
          endMatch(state, regulationWinner(state));
        } else if (hint === 'overtime') {
          startOvertime(state);
          leaveMysticIfActive(state, rng);
        }
      }

      updatePassTargets(state);
      syncOwnership();
      return state;
    },

    reset(nextConfig?: Partial<MatchConfig>): MatchState {
      merged = mergeSetup(config, nextConfig);
      config = merged.config;
      tuning = merged.tuning;
      seed = merged.seed;
      rng.reset(seed);
      state = createState();
      bootMemory();
      return state;
    },

    updateTuning(patch: Partial<TuningParams>): void {
      Object.assign(tuning, patch);
      state.tuning = tuning;
      config.tuning = tuning;
    },

    getState(): MatchState {
      return state;
    },

    triggerWildcardSpawn(abilityOrOpts?: WildcardAbility | WildcardSpawnOptions): void {
      if (typeof abilityOrOpts === 'string') {
        spawnWildcardCard(state, rng, wildcardCounters, { kind: 'gold', ability: abilityOrOpts, count: 1 });
      } else {
        spawnWildcardCard(state, rng, wildcardCounters, abilityOrOpts);
      }
      state.nextWildcardIn = rollNextWildcardDelay(rng, false);
    },

    triggerThemeShift(theme?: StadiumTheme): void {
      triggerThemeShiftNow(state, rng, theme);
    },
  };
}
