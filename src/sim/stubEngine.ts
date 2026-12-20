import {
  BALL,
  DEFAULT_CONFIG,
  DEFAULT_TUNING,
  halfDurationForFormat,
  PITCH,
  ROSTER,
} from './constants.ts';
import type {
  HumanSlot,
  MatchConfig,
  MatchState,
  PlayerId,
  PlayerState,
  SimulationEngine,
  StepInputs,
  TuningParams,
} from './types.ts';

function buildInitialPlayers(config: MatchConfig): PlayerState[] {
  return ROSTER.map((slot) => {
    const pos2 =
      slot.team === 'blue' ? slot.kickoffAttackingPos : slot.kickoffDefendingPos;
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
    return {
      id: slot.id,
      team: slot.team,
      slotIndex: slot.slotIndex,
      jerseyNumber: slot.jerseyNumber,
      pos: { x: pos2.x, y: 0, z: pos2.z },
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

function initialClock(format: MatchConfig['format']): number {
  return halfDurationForFormat(format);
}

/**
 * Lightweight preview stub used only while the full physics/AI engine is built in parallel.
 */
export function createStubEngine(initialConfig?: Partial<MatchConfig>): SimulationEngine {
  let config: MatchConfig = { ...DEFAULT_CONFIG, ...initialConfig };
  let tuning: TuningParams = { ...DEFAULT_TUNING, ...config.tuning };
  let state = createInitialState(config, tuning);

  function createInitialState(cfg: MatchConfig, tun: TuningParams): MatchState {
    const players = buildInitialPlayers(cfg);
    const activeHumanPlayers: Partial<Record<HumanSlot, PlayerId>> = {};
    for (const p of players) {
      if (p.controlledBy !== 'ai') activeHumanPlayers[p.controlledBy] = p.id;
    }
    return {
      tick: 0,
      simTime: 0,
      phase: 'playing',
      phaseTimer: 0,
      half: 1,
      sidesSwapped: false,
      clockRemaining: initialClock(cfg.format),
      isOvertime: false,
      theme: cfg.theme ?? 'grass_jungle',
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
      keepers: [],
      goalScale: { left: 1, right: 1 },
      activeHumanPlayers,
      passTargetIds: { 0: 'blue-1' },
      wildcardCard: null,
      wildcardCards: [],
      activeWildcards: [],
      activeWeather: null,
      nextWildcardIn: 0,
      nextThemeShiftIn: 0,
      mysticRemaining: 0,
      mysticUsed: false,
      events: [],
      config: { ...cfg },
      tuning: { ...tun },
    };
  }

  return {
    step(inputs: StepInputs, dt: number): MatchState {
      state.tick += 1;
      state.simTime += dt;
      state.events = [];
      for (const p of state.players) {
        if (p.controlledBy !== 'ai') {
          const inp = inputs.humans[p.controlledBy];
          if (inp) {
            const spd = inp.sprint ? tuning.playerSprintSpeed : tuning.playerBaseSpeed;
            p.vel.x = inp.moveX * spd;
            p.vel.z = inp.moveZ * spd;
            p.pos.x = Math.max(-PITCH.HALF_LENGTH + 0.5, Math.min(PITCH.HALF_LENGTH - 0.5, p.pos.x + p.vel.x * dt));
            p.pos.z = Math.max(-PITCH.HALF_WIDTH + 0.5, Math.min(PITCH.HALF_WIDTH - 0.5, p.pos.z + p.vel.z * dt));
            const mag = Math.hypot(p.vel.x, p.vel.z);
            if (mag > 0.1) {
              p.facing = Math.atan2(p.vel.z, p.vel.x);
              p.stridePhase += mag * dt * 2.4;
              p.action = inp.sprint ? 'sprinting' : 'running';
            } else {
              p.action = 'idle';
            }
          }
        }
      }
      return state;
    },
    reset(nextConfig?: Partial<MatchConfig>): MatchState {
      if (nextConfig) {
        config = { ...config, ...nextConfig };
        tuning = { ...tuning, ...nextConfig.tuning };
      }
      state = createInitialState(config, tuning);
      return state;
    },
    updateTuning(patch: Partial<TuningParams>): void {
      tuning = { ...tuning, ...patch };
      state.tuning = { ...tuning };
    },
    getState(): MatchState {
      return state;
    },
  };
}
