import { createEmptyInput, MATCH } from '../../src/sim/constants.ts';
import type { HumanInput, HumanSlot, MatchEvent, MatchEventType, MatchState, SimulationEngine, StepInputs } from '../../src/sim/types.ts';

export const DT = MATCH.FIXED_DT;

export function input(partial: Partial<HumanInput> = {}): HumanInput {
  return { ...createEmptyInput(), ...partial };
}

export function stepN(engine: SimulationEngine, frames: number, inputs: StepInputs = { humans: {} }): MatchState {
  let state = engine.getState();
  for (let i = 0; i < frames; i += 1) state = engine.step(inputs, DT);
  return state;
}

export function until(
  engine: SimulationEngine,
  pred: (state: MatchState) => boolean,
  maxFrames: number,
  inputs: StepInputs = { humans: {} },
): MatchState {
  let state = engine.getState();
  for (let i = 0; i < maxFrames && !pred(state); i += 1) state = engine.step(inputs, DT);
  return state;
}

export function collect(
  engine: SimulationEngine,
  frames: number,
  inputs: StepInputs = { humans: {} },
): { state: MatchState; events: MatchEvent[] } {
  const events: MatchEvent[] = [];
  let state = engine.getState();
  for (let i = 0; i < frames; i += 1) {
    state = engine.step(inputs, DT);
    events.push(...state.events);
  }
  return { state, events };
}

export function hasEvent(events: readonly MatchEvent[], type: MatchEventType): boolean {
  return events.some((e) => e.type === type);
}

export function slotInput(slot: HumanSlot, partial: Partial<HumanInput>): StepInputs {
  return { humans: { [slot]: input(partial) } };
}

/** Flat, fast, unassisted kicks so rule tests are about the match, not the defense. */
export const LASER = {
  playerBaseSpeed: 0,
  playerSprintSpeed: 0,
  tackleSpeed: 0,
  turfFriction: 0,
  airDrag: 0,
  groundRestitution: 0,
  shotMinSpeed: 28,
  shotMaxSpeed: 28,
  shotChargeTime: 0.08,
  shotMaxLoft: 0.35,
  shotAssistWeight: 0,
  passAssistWeight: 0,
  passMinSpeed: 20,
  passMaxSpeed: 20,
} as const;

export function waitUntilPlaying(engine: SimulationEngine): MatchState {
  return until(engine, (s) => s.phase === 'playing' || s.phase === 'overtime', 180);
}

/** Hold shoot for a few frames, then release along +X (or a custom aim). */
export function fireShot(engine: SimulationEngine, slot: HumanSlot, aimX = 1, aimZ = 0): MatchEvent[] {
  const events: MatchEvent[] = [];
  const press = engine.step(slotInput(slot, { shootPressed: true, shootHeld: true, moveX: aimX, moveZ: aimZ }), DT);
  events.push(...press.events);
  for (let i = 0; i < 4; i += 1) {
    const held = engine.step(slotInput(slot, { shootHeld: true, moveX: aimX, moveZ: aimZ }), DT);
    events.push(...held.events);
  }
  const released = engine.step(slotInput(slot, { shootReleased: true, moveX: aimX, moveZ: aimZ }), DT);
  events.push(...released.events);
  return events;
}
