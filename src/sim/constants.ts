import type {
  BaseStadiumTheme,
  MatchConfig,
  MatchFormat,
  PlayerId,
  StadiumTheme,
  TeamId,
  TuningParams,
  WeatherEffectType,
  WildcardAbility,
} from './types.ts';

/**
 * Coordinate Convention (Three.js right-handed Y-up, meters):
 * - X axis: Pitch length (-HALF_LENGTH = Blue goal line in 1st half, +HALF_LENGTH = Red goal line in 1st half)
 * - Z axis: Pitch width (-HALF_WIDTH = far sideline / top of screen, +HALF_WIDTH = near sideline / bottom of screen)
 * - Y axis: Height above turf (0 = ground surface)
 */
export const PITCH = {
  LENGTH: 22,
  WIDTH: 13,
  HALF_LENGTH: 11,
  HALF_WIDTH: 6.5,
  WALL_HEIGHT: 1.25,
  GOAL_WIDTH: 3.2,
  GOAL_HALF_WIDTH: 1.6,
  GOAL_HEIGHT: 1.6,
  GOAL_DEPTH: 1.25,
  POST_RADIUS: 0.08,
  CENTER_CIRCLE_RADIUS: 2.2,
  PENALTY_BOX_DEPTH: 3.2,
  PENALTY_BOX_WIDTH: 6.6,
} as const;

export const BALL = {
  RADIUS: 0.22,
  GRAVITY: 22.0,
  MAX_SPEED: 30.0,
  MEGA_MAX_SPEED: 37.0,
  STOP_THRESHOLD: 0.08,
} as const;

export const PLAYER = {
  RADIUS: 0.42,
  HEIGHT: 1.65,
  POSSESSION_RADIUS: 0.92,
  TACKLE_REACH: 1.0,
  TACKLE_ARC_COS: 0.25,
} as const;

/** Shot skill: a release inside the perfect window is faster and harder to save. */
export const SHOT = {
  PERFECT_MIN: 0.8,
  PERFECT_MAX: 0.95,
  PERFECT_SPEED_MULT: 1.08,
  /** How far inside the post a corner-aimed shot targets. */
  CORNER_INSET: 0.38,
  /** Stick must point at least this much sideways (of its length) to pick a corner. */
  CORNER_STICK_RATIO: 0.38,
} as const;

export function isPerfectRelease(chargeRatio: number): boolean {
  return chargeRatio >= SHOT.PERFECT_MIN && chargeRatio <= SHOT.PERFECT_MAX;
}

export const MATCH = {
  FIXED_DT: 1 / 60,
  KICKOFF_DURATION: 1.0,
  GOAL_CELEBRATION_DURATION: 1.85,
  HALFTIME_DURATION: 2.8,
  TIMED_2M_SECONDS: 120,
  TIMED_3M_SECONDS: 180,
  WILDCARD_HALF_SECONDS: 300, // 5 minutes per half (10 minutes total)
  FIRST_TO_GOALS: 5,
} as const;

export const WILDCARD = {
  FIRST_SPAWN_MIN: 14,
  FIRST_SPAWN_MAX: 22,
  SPAWN_INTERVAL_MIN: 24,
  SPAWN_INTERVAL_MAX: 38,
  MAX_CARDS_ON_PITCH: 4,
  WEATHER_CARD_CHANCE: 0.2,
  PICKUP_RADIUS: 1.05,
  THEME_SHIFT_MIN: 38,
  THEME_SHIFT_MAX: 88,
  SHIELD_PUSH_RADIUS: 1.38,
  SHIELD_PUSH_SPEED: 13.5,
  SHIELD_STUN_DURATION: 0.55,
  LAVA_PUSH_SPEED: 12.2,
  LAVA_STUN_DURATION: 0.42,
  LAVA_BURN_GLOW_DURATION: 1.0,
  LAVA_ZONE_RADIUS: 1.35,
  LAVA_ZONE_DURATION: 7.5,
  BIG_GOAL_WIDTH_SCALE: 1.75,
  BIG_GOAL_HEIGHT_SCALE: 1.28,
  TURBO_SPEED_MULT: 1.48,
  FREEZE_SPEED_MULT: 0.54,
  MEGA_KICK_MULT: 1.42,
  WEATHER_DURATION: 18,
} as const;

/** The secret 6th stadium: rare roll on a weather card, fixed stay, no weather. */
export const MYSTIC = {
  /** Chance a weather card opens the Mystic stadium instead of its weather (once per match). */
  CHANCE: 0.1,
  /** Match-clock seconds spent there before shifting back to a regular stadium. */
  DURATION: 90,
  /** Every goal scored there counts double (stacks with Double Goals to 4). */
  GOAL_MULT: 2,
  /** Walk and sprint speed boost for every player there (stamina is unlimited too). */
  SPEED_MULT: 1.22,
} as const;

export const ALL_STADIUM_THEMES: readonly BaseStadiumTheme[] = [
  'grass_jungle',
  'fire_volcano',
  'ice_water',
  'earth_ground',
  'sky_cloud',
] as const;

export const STADIUM_THEME_META: Record<
  StadiumTheme,
  { label: string; shortLabel: string; accent: string }
> = {
  grass_jungle: { label: 'Jungle Turf', shortLabel: 'Jungle', accent: '#2ed573' },
  fire_volcano: { label: 'Volcano Arena', shortLabel: 'Volcano', accent: '#ff6b35' },
  ice_water: { label: 'Glacier Rink', shortLabel: 'Ice', accent: '#38d9f5' },
  earth_ground: { label: 'Canyon Earth', shortLabel: 'Earth', accent: '#e09f54' },
  sky_cloud: { label: 'Sky Sanctuary', shortLabel: 'Sky', accent: '#90c8ff' },
  mystic: { label: 'Mystic Realm', shortLabel: 'Mystic', accent: '#c58bff' },
};

export const THEME_TO_WEATHER: Record<BaseStadiumTheme, WeatherEffectType> = {
  grass_jungle: 'acid_rain',
  fire_volcano: 'volcano_eruption',
  ice_water: 'ice_cracks',
  earth_ground: 'earthquake',
  sky_cloud: 'sky_fog',
};

export const WEATHER_META: Record<
  WeatherEffectType,
  { name: string; desc: string; duration: number; color: string }
> = {
  acid_rain: {
    name: 'ACID RAIN',
    desc: 'Heavy purple acid rain obscures the pitch!',
    duration: 18,
    color: '#c084fc',
  },
  volcano_eruption: {
    name: 'VOLCANO ERUPTION',
    desc: 'Dodge incoming fireballs & glowing lava pools!',
    duration: 20,
    color: '#ff6b1a',
  },
  ice_cracks: {
    name: 'LAKE CRACKS',
    desc: 'Ice fractures into impassable water chasms!',
    duration: 20,
    color: '#38d9f5',
  },
  earthquake: {
    name: 'EARTHQUAKE',
    desc: 'Violent tremors shake the canyon stadium!',
    duration: 16,
    color: '#f59e0b',
  },
  sky_fog: {
    name: 'DENSE CLOUD FOG',
    desc: 'Thick sky mist blinds the entire arena!',
    duration: 18,
    color: '#e2f1ff',
  },
};

export const ALL_WILDCARD_ABILITIES: readonly WildcardAbility[] = [
  'turbo_speed',
  'homing_shot',
  'invincible_shield',
  'extra_teammate',
  'mega_kick',
  'freeze_opponents',
  'extra_ball',
  'double_points',
  'big_goal',
  'invert_colors',
] as const;

export const WILDCARD_META: Record<
  WildcardAbility,
  { name: string; desc: string; duration: number; color: string }
> = {
  turbo_speed: {
    name: 'TURBO BOOST',
    desc: 'Blazing sprint speed & infinite stamina!',
    duration: 22,
    color: '#ffd166',
  },
  homing_shot: {
    name: 'UNMISSABLE SHOT',
    desc: 'Next shot curves directly into the net!',
    duration: 25,
    color: '#ff52d9',
  },
  invincible_shield: {
    name: 'INVINCIBLE AURA',
    desc: 'Glowing forcefield blasts opponents away!',
    duration: 20,
    color: '#ffe066',
  },
  extra_teammate: {
    name: '3V2 BACKUP',
    desc: 'Bonus AI teammate joins the pitch!',
    duration: 30,
    color: '#2ed573',
  },
  mega_kick: {
    name: 'THUNDER STRIKE',
    desc: 'Supercharged rocket shots & passes!',
    duration: 22,
    color: '#ff6b35',
  },
  freeze_opponents: {
    name: 'FROST SHOCK',
    desc: 'Opponents chilled to half speed!',
    duration: 14,
    color: '#38d9f5',
  },
  extra_ball: {
    name: 'MULTI-BALL',
    desc: 'A 2nd live soccer ball enters play—score with either!',
    duration: 26,
    color: '#facc15',
  },
  double_points: {
    name: 'DOUBLE GOALS 2X',
    desc: 'Every goal your team scores counts for 2!',
    duration: 28,
    color: '#fbbf24',
  },
  big_goal: {
    name: 'GIANT GOAL',
    desc: "Opposing team's goal posts expand massively!",
    duration: 24,
    color: '#f43f5e',
  },
  invert_colors: {
    name: 'INVERSE COLORS',
    desc: 'All colors flip into inverted negative vision!',
    duration: 18,
    color: '#00f5d4',
  },
};

export const DEFAULT_TUNING: TuningParams = {
  playerBaseSpeed: 6.1,
  playerSprintSpeed: 8.6,
  playerAccel: 28.0,
  playerTurnRate: 14.0,
  staminaDrainRate: 0.34,
  staminaRegenRate: 0.24,
  dribbleLeadDist: 0.62,
  dribbleSprintLeadDist: 0.86,
  dribbleStiffness: 18.0,
  passMinSpeed: 11.5,
  passMaxSpeed: 17.5,
  passChargeTime: 0.45,
  shotMinSpeed: 13.5,
  shotMaxSpeed: 24.5,
  shotChargeTime: 0.62,
  shotMaxLoft: 5.2,
  wallRestitution: 0.78,
  postRestitution: 0.84,
  groundRestitution: 0.56,
  turfFriction: 1.85,
  airDrag: 0.22,
  tackleSpeed: 9.6,
  tackleDuration: 0.22,
  tackleCooldown: 1.0,
  tackleRecovery: 0.5,
  stealImmunityDuration: 0.8,
  passAssistWeight: 0.55,
  shotAssistWeight: 0.35,
};

export const DEFAULT_CONFIG: MatchConfig = {
  mode: '1p_ai',
  difficulty: 'medium',
  format: 'timed_2m',
  theme: 'grass_jungle',
};

export interface RosterSlot {
  id: PlayerId;
  team: TeamId;
  slotIndex: 0 | 1;
  jerseyNumber: number;
  kickoffAttackingPos: { x: number; z: number };
  kickoffDefendingPos: { x: number; z: number };
}

export const ROSTER: readonly RosterSlot[] = [
  {
    id: 'blue-0',
    team: 'blue',
    slotIndex: 0,
    jerseyNumber: 10,
    kickoffAttackingPos: { x: -1.4, z: -0.5 },
    kickoffDefendingPos: { x: -3.4, z: -1.4 },
  },
  {
    id: 'blue-1',
    team: 'blue',
    slotIndex: 1,
    jerseyNumber: 7,
    kickoffAttackingPos: { x: -4.4, z: 1.6 },
    kickoffDefendingPos: { x: -5.8, z: 1.5 },
  },
  {
    id: 'red-0',
    team: 'red',
    slotIndex: 0,
    jerseyNumber: 9,
    kickoffAttackingPos: { x: 1.4, z: 0.5 },
    kickoffDefendingPos: { x: 3.4, z: 1.4 },
  },
  {
    id: 'red-1',
    team: 'red',
    slotIndex: 1,
    jerseyNumber: 11,
    kickoffAttackingPos: { x: 4.4, z: -1.6 },
    kickoffDefendingPos: { x: 5.8, z: -1.5 },
  },
] as const;

export function isWildcardFormat(format: MatchFormat): boolean {
  return format === 'wildcard' || format === 'wildcard_6m';
}

export function isTwoHalfFormat(format: MatchFormat): boolean {
  return format === 'wildcard' || format === 'wildcard_6m' || format === 'classic_2x3m';
}

export function halfDurationForFormat(format: MatchFormat): number {
  if (format === 'wildcard') return MATCH.WILDCARD_HALF_SECONDS;
  if (format === 'wildcard_6m' || format === 'classic_2x3m' || format === 'timed_3m') {
    return MATCH.TIMED_3M_SECONDS;
  }
  if (format === 'first_to_5') return 0;
  return MATCH.TIMED_2M_SECONDS;
}

export function teamAttackSign(team: TeamId, sidesSwapped = false): 1 | -1 {
  const base: 1 | -1 = team === 'blue' ? 1 : -1;
  return sidesSwapped ? (base === 1 ? -1 : 1) : base;
}

export function createEmptyInput() {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    passPressed: false,
    passHeld: false,
    passReleased: false,
    shootPressed: false,
    shootHeld: false,
    shootReleased: false,
  };
}
