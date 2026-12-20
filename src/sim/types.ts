export type TeamId = 'blue' | 'red';

export type PlayerId =
  | 'blue-0'
  | 'blue-1'
  | 'blue-2'
  | 'red-0'
  | 'red-1'
  | 'red-2';

export type HumanSlot = 0 | 1;

export type GameMode = '1p_ai' | '2p_vs' | '2p_coop';

export type Difficulty = 'easy' | 'medium' | 'hard';

export type MatchFormat =
  | 'wildcard'
  | 'wildcard_6m'
  | 'classic_2x3m'
  | 'timed_3m'
  | 'first_to_5'
  | 'timed_2m';

/** The five regular stadiums, each tied to one weather effect. */
export type BaseStadiumTheme =
  | 'grass_jungle'
  | 'fire_volcano'
  | 'ice_water'
  | 'earth_ground'
  | 'sky_cloud';

/** 'mystic' is the secret 6th stadium, only reachable from a rare weather-card roll. */
export type StadiumTheme = BaseStadiumTheme | 'mystic';

export type WildcardCardKind = 'gold' | 'weather';

export type WildcardAbility =
  | 'turbo_speed'
  | 'homing_shot'
  | 'invincible_shield'
  | 'extra_teammate'
  | 'mega_kick'
  | 'freeze_opponents'
  | 'extra_ball'
  | 'double_points'
  | 'big_goal'
  | 'invert_colors';

export type WeatherEffectType =
  | 'acid_rain'
  | 'volcano_eruption'
  | 'ice_cracks'
  | 'earthquake'
  | 'sky_fog';

export type MatchPhase =
  | 'kickoff'
  | 'playing'
  | 'goal_scored'
  | 'halftime'
  | 'overtime'
  | 'full_time';

export type PlayerActionState =
  | 'idle'
  | 'running'
  | 'sprinting'
  | 'charging_pass'
  | 'charging_shot'
  | 'tackling'
  | 'recovering'
  | 'stunned';

export type AiRole = 'carrier' | 'chaser' | 'support' | 'defender';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface HumanInput {
  /** Normalized movement on pitch X axis (-1 = left/-X, +1 = right/+X). */
  moveX: number;
  /** Normalized movement on pitch Z axis (-1 = up/-Z, +1 = down/+Z). */
  moveZ: number;
  sprint: boolean;
  /** Rising edge on this fixed tick. */
  passPressed: boolean;
  /** Held continuously for firmer driven pass. */
  passHeld: boolean;
  /** Falling edge on this fixed tick. */
  passReleased: boolean;
  /** Rising edge on this fixed tick (begins shot charge on-ball, or lunges off-ball). */
  shootPressed: boolean;
  /** Held continuously while charging shot. */
  shootHeld: boolean;
  /** Falling edge on this fixed tick (releases charged shot). */
  shootReleased: boolean;
}

export interface StepInputs {
  humans: Partial<Record<HumanSlot, HumanInput>>;
}

export interface TuningParams {
  playerBaseSpeed: number;
  playerSprintSpeed: number;
  playerAccel: number;
  playerTurnRate: number;
  staminaDrainRate: number;
  staminaRegenRate: number;
  dribbleLeadDist: number;
  dribbleSprintLeadDist: number;
  dribbleStiffness: number;
  passMinSpeed: number;
  passMaxSpeed: number;
  passChargeTime: number;
  shotMinSpeed: number;
  shotMaxSpeed: number;
  shotChargeTime: number;
  shotMaxLoft: number;
  wallRestitution: number;
  postRestitution: number;
  groundRestitution: number;
  turfFriction: number;
  airDrag: number;
  tackleSpeed: number;
  tackleDuration: number;
  tackleCooldown: number;
  tackleRecovery: number;
  stealImmunityDuration: number;
  passAssistWeight: number;
  shotAssistWeight: number;
}

export interface MatchConfig {
  mode: GameMode;
  difficulty: Difficulty;
  format: MatchFormat;
  theme?: StadiumTheme;
  seed?: number;
  tuning?: Partial<TuningParams>;
  /** Auto goalkeepers guard both goals (default true). */
  keepers?: boolean;
}

export type KeeperAction = 'set' | 'diving' | 'holding' | 'recovering';

/** Non-controllable auto goalkeeper confined to its own penalty box. */
export interface KeeperState {
  team: TeamId;
  pos: Vec3;
  vel: Vec3;
  facing: number;
  action: KeeperAction;
  /** Seconds left in the current dive / hold / recovery. */
  actionTimer: number;
  /** -1 or +1 lateral (Z) direction of the current dive. */
  diveDirZ: number;
  stridePhase: number;
}

export interface WildcardPickup {
  id: number;
  kind: WildcardCardKind;
  pos: Vec3;
  spawnedAt: number;
}

export interface ActiveWildcardEffect {
  id: number;
  ability: WildcardAbility;
  team: TeamId;
  playerId: PlayerId;
  remaining: number;
  duration: number;
}

export interface VolcanoFireball {
  id: number;
  startPos: Vec3;
  targetPos: Vec2;
  pos: Vec3;
  elapsed: number;
  flightDuration: number;
  impactRadius: number;
}

export interface LavaZone {
  id: number;
  x: number;
  z: number;
  radius: number;
  remaining: number;
  duration: number;
}

export interface IceCrackPolygon {
  id: number;
  center: Vec2;
  /** Irregular polygon vertices in XZ plane ordered around center. */
  vertices: Vec2[];
  boundingRadius: number;
}

export interface ActiveWeatherState {
  type: WeatherEffectType;
  theme: StadiumTheme;
  triggeredByTeam: TeamId;
  triggeredByPlayerId: PlayerId;
  remaining: number;
  duration: number;
  fireballs: VolcanoFireball[];
  lavaZones: LavaZone[];
  iceCracks: IceCrackPolygon[];
}

export interface GoalScaleState {
  /** Multiplier for left (-X) goal mouth width (1.0 normal, >1.0 enlarged). */
  left: number;
  /** Multiplier for right (+X) goal mouth width (1.0 normal, >1.0 enlarged). */
  right: number;
}

export interface PlayerState {
  id: PlayerId;
  team: TeamId;
  slotIndex: 0 | 1 | 2;
  jerseyNumber: number;
  pos: Vec3;
  vel: Vec3;
  /** Radians in XZ plane: 0 = +X, Math.PI/2 = +Z, Math.PI = -X, -Math.PI/2 = -Z */
  facing: number;
  /** 0..1 */
  stamina: number;
  hasBall: boolean;
  action: PlayerActionState;
  chargeType: 'none' | 'pass' | 'shot';
  /** 0..1 */
  chargeRatio: number;
  tackleTimer: number;
  tackleCooldown: number;
  recoveryTimer: number;
  stealImmunityTimer: number;
  /** Counts down from 1.0s when burned/pushed back by a volcano lava circle. */
  burnTimer?: number;
  controlledBy: HumanSlot | 'ai';
  aiRole: AiRole;
  /** Continuously increases with movement distance for procedural running animation. */
  stridePhase: number;
  /** True for temporary 3rd AI teammate spawned by the extra_teammate wildcard. */
  isExtraTeammate?: boolean;
}

export interface BallState {
  pos: Vec3;
  vel: Vec3;
  /** Angular velocity (rad/s) around X, Y, Z axes for realistic visual roll & spin. */
  spin: Vec3;
  ownerId: PlayerId | null;
  lastTouchPlayerId: PlayerId | null;
  lastTouchTeam: TeamId | null;
  speed: number;
  /** Set when a Never-Missable Shot wildcard shot is in flight. */
  homingTeam?: TeamId | null;
  /** True when launched with Thunder Strike (mega_kick). */
  megaPower?: boolean;
  /** Team whose goalkeeper is currently holding this ball. */
  keeperTeam?: TeamId | null;
  /** True while a perfectly-timed release is in flight (harder to save). */
  perfectStrike?: boolean;
}

export type MatchEventType =
  | 'kickoff'
  | 'pass'
  | 'shot'
  | 'tackle_attempt'
  | 'tackle_win'
  | 'wall_hit'
  | 'post_hit'
  | 'goal'
  | 'switch_player'
  | 'halftime'
  | 'overtime_start'
  | 'full_time'
  | 'wildcard_spawn'
  | 'wildcard_pickup'
  | 'wildcard_expire'
  | 'shield_push'
  | 'theme_shift'
  | 'weather_start'
  | 'weather_end'
  | 'fireball_impact'
  | 'lava_burn'
  | 'ball_splash'
  | 'ball_burn'
  | 'extra_ball_spawn'
  | 'keeper_save'
  | 'keeper_catch'
  | 'keeper_throw'
  | 'tackle_foul';

export interface MatchEvent {
  type: MatchEventType;
  time: number;
  pos: Vec3;
  team?: TeamId;
  playerId?: PlayerId;
  ability?: WildcardAbility;
  cardKind?: WildcardCardKind;
  weather?: WeatherEffectType;
  theme?: StadiumTheme;
  pointsAwarded?: number;
  /** Normalized 0..1 intensity for audio gain & camera feedback. */
  intensity?: number;
  /** Shot released inside the perfect-timing window. */
  perfect?: boolean;
}

export interface MatchState {
  tick: number;
  simTime: number;
  phase: MatchPhase;
  phaseTimer: number;
  /** 1 for standard formats; 1 then 2 for 2x5m wildcard halves. */
  half: 1 | 2;
  /** True after halftime in wildcard mode when Blue & Red swap sides/goals. */
  sidesSwapped: boolean;
  /** Remaining seconds for timed/wildcard formats, or elapsed seconds in first_to_5 / overtime. */
  clockRemaining: number;
  isOvertime: boolean;
  theme: StadiumTheme;
  score: {
    blue: number;
    red: number;
  };
  lastScoringTeam: TeamId | null;
  lastScorerId: PlayerId | null;
  lastGoalPoints?: number;
  winner: TeamId | null;
  kickoffTeam: TeamId;
  /** 4 base players (blue-0, blue-1, red-0, red-1) plus optional blue-2/red-2 wildcard backups. */
  players: PlayerState[];
  ball: BallState;
  /** Additional live soccer balls spawned by the extra_ball wildcard. */
  extraBalls: BallState[];
  /** One auto goalkeeper per team (empty when keepers are disabled). */
  keepers: KeeperState[];
  /** Live goal-width multipliers (left = -X goal, right = +X goal). */
  goalScale: GoalScaleState;
  activeHumanPlayers: Partial<Record<HumanSlot, PlayerId>>;
  passTargetIds: Partial<Record<HumanSlot, PlayerId | null>>;
  /** First active card (backward compatibility alias for wildcardCards[0] ?? null). */
  wildcardCard: WildcardPickup | null;
  /** All currently uncollected gold & weather cards on the pitch (1..4). */
  wildcardCards: WildcardPickup[];
  activeWildcards: ActiveWildcardEffect[];
  activeWeather: ActiveWeatherState | null;
  nextWildcardIn: number;
  nextThemeShiftIn: number;
  /** Match-clock seconds left in the Mystic stadium (0 when not there). */
  mysticRemaining: number;
  /** Mystic can only happen once per match. */
  mysticUsed: boolean;
  /** Events emitted during the most recent step() call. */
  events: MatchEvent[];
  config: MatchConfig;
  tuning: TuningParams;
}

export interface WildcardSpawnOptions {
  kind?: WildcardCardKind;
  ability?: WildcardAbility;
  count?: number;
}

export interface SimulationEngine {
  step(inputs: StepInputs, dt: number): MatchState;
  reset(config?: Partial<MatchConfig>): MatchState;
  updateTuning(patch: Partial<TuningParams>): void;
  getState(): MatchState;
  triggerWildcardSpawn?(abilityOrOpts?: WildcardAbility | WildcardSpawnOptions): void;
  triggerThemeShift?(theme?: StadiumTheme): void;
}
