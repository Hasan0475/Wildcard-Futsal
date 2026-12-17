import { createEmptyInput } from '../sim/constants.ts';
import type { GameMode, HumanInput, HumanSlot, StepInputs } from '../sim/types.ts';

interface ButtonLatch {
  held: boolean;
  prevHeld: boolean;
  latchedPress: boolean;
  latchedRelease: boolean;
}

interface SlotTracker {
  pass: ButtonLatch;
  shoot: ButtonLatch;
}

const GAMEPAD_DEADZONE = 0.18;

const GAME_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ShiftLeft',
  'Space',
  'KeyJ',
  'KeyK',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftRight',
  'Numpad0',
  'Numpad1',
  'Numpad2',
  'Slash',
  'Period',
]);

function makeLatch(): ButtonLatch {
  return {
    held: false,
    prevHeld: false,
    latchedPress: false,
    latchedRelease: false,
  };
}

/**
 * Unified Keyboard (P1 + P2) and Gamepad API input manager with per-tick edge latching.
 */
export class InputManager {
  private readonly keysDown = new Set<string>();
  private readonly trackers: Record<HumanSlot, SlotTracker> = {
    0: { pass: makeLatch(), shoot: makeLatch() },
    1: { pass: makeLatch(), shoot: makeLatch() },
  };
  private pauseRequested = false;
  private tuningToggleRequested = false;
  private prevGamepadPause = false;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;

  constructor() {
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onBlurBound = () => this.clearAll();

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
  }

  public clearAll(): void {
    this.keysDown.clear();
    for (const slot of [0, 1] as const) {
      this.trackers[slot].pass = makeLatch();
      this.trackers[slot].shoot = makeLatch();
    }
  }

  public consumePauseRequest(): boolean {
    const pads = this.getConnectedGamepads();
    const padStart = pads.some((gp) => Boolean(gp.buttons[9]?.pressed));
    if (padStart && !this.prevGamepadPause) {
      this.pauseRequested = true;
    }
    this.prevGamepadPause = padStart;

    const req = this.pauseRequested;
    this.pauseRequested = false;
    return req;
  }

  public consumeTuningToggleRequest(): boolean {
    const req = this.tuningToggleRequested;
    this.tuningToggleRequested = false;
    return req;
  }

  public getConnectedGamepadCount(): number {
    return this.getConnectedGamepads().length;
  }

  public pollStepInputs(mode: GameMode): StepInputs {
    const pads = this.getConnectedGamepads();
    const humans: Partial<Record<HumanSlot, HumanInput>> = {};

    if (mode === '1p_ai') {
      humans[0] = this.sampleSlot(0, mode, pads);
    } else {
      humans[0] = this.sampleSlot(0, mode, pads);
      humans[1] = this.sampleSlot(1, mode, pads);
    }

    return { humans };
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Escape' && !e.repeat) {
      this.pauseRequested = true;
      return;
    }
    if (e.code === 'Backquote' && !e.repeat) {
      this.tuningToggleRequested = true;
      return;
    }

    if (GAME_KEYS.has(e.code)) {
      e.preventDefault();
    }

    if (!this.keysDown.has(e.code)) {
      this.keysDown.add(e.code);
      this.latchKeyboardEdge(e.code, true);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    if (this.keysDown.has(e.code)) {
      this.keysDown.delete(e.code);
      this.latchKeyboardEdge(e.code, false);
    }
  }

  private latchKeyboardEdge(code: string, isDown: boolean): void {
    // P1 pass / shoot
    if (code === 'Space' || code === 'KeyJ') {
      if (isDown) this.trackers[0].pass.latchedPress = true;
      else this.trackers[0].pass.latchedRelease = true;
    }
    if (code === 'KeyK') {
      if (isDown) this.trackers[0].shoot.latchedPress = true;
      else this.trackers[0].shoot.latchedRelease = true;
    }
    // P2 pass / shoot
    if (code === 'Numpad1' || code === 'Slash') {
      if (isDown) this.trackers[1].pass.latchedPress = true;
      else this.trackers[1].pass.latchedRelease = true;
    }
    if (code === 'Numpad2' || code === 'Period') {
      if (isDown) this.trackers[1].shoot.latchedPress = true;
      else this.trackers[1].shoot.latchedRelease = true;
    }
  }

  private getConnectedGamepads(): Gamepad[] {
    if (!navigator.getGamepads) return [];
    const list = navigator.getGamepads();
    const out: Gamepad[] = [];
    for (const gp of list) {
      if (gp && gp.connected) out.push(gp);
    }
    return out;
  }

  private sampleSlot(
    slot: HumanSlot,
    mode: GameMode,
    pads: Gamepad[],
  ): HumanInput {
    const inp = createEmptyInput();

    // 1) Keyboard input
    let kx = 0;
    let kz = 0;
    let kSprint = false;
    let kPass = false;
    let kShoot = false;

    if (slot === 0) {
      if (this.keysDown.has('KeyA')) kx -= 1;
      if (this.keysDown.has('KeyD')) kx += 1;
      if (this.keysDown.has('KeyW')) kz -= 1;
      if (this.keysDown.has('KeyS')) kz += 1;
      kSprint = this.keysDown.has('ShiftLeft');
      kPass = this.keysDown.has('Space') || this.keysDown.has('KeyJ');
      kShoot = this.keysDown.has('KeyK');

      // In 1P mode, also let arrow keys move P1 seamlessly.
      if (mode === '1p_ai') {
        if (this.keysDown.has('ArrowLeft')) kx -= 1;
        if (this.keysDown.has('ArrowRight')) kx += 1;
        if (this.keysDown.has('ArrowUp')) kz -= 1;
        if (this.keysDown.has('ArrowDown')) kz += 1;
        kSprint = kSprint || this.keysDown.has('ShiftRight');
      }
    } else {
      if (this.keysDown.has('ArrowLeft')) kx -= 1;
      if (this.keysDown.has('ArrowRight')) kx += 1;
      if (this.keysDown.has('ArrowUp')) kz -= 1;
      if (this.keysDown.has('ArrowDown')) kz += 1;
      kSprint =
        this.keysDown.has('ShiftRight') || this.keysDown.has('Numpad0');
      kPass = this.keysDown.has('Numpad1') || this.keysDown.has('Slash');
      kShoot = this.keysDown.has('Numpad2') || this.keysDown.has('Period');
    }

    // 2) Gamepad routing:
    // - 1p_ai: Pad 0 drives P1
    // - 2p modes with 1 pad: P1 uses WASD, Pad 0 drives P2 (zero conflict!)
    // - 2p modes with 2+ pads: Pad 0 -> P1, Pad 1 -> P2
    let gp: Gamepad | null = null;
    if (mode === '1p_ai') {
      gp = slot === 0 ? (pads[0] ?? null) : null;
    } else if (pads.length >= 2) {
      gp = pads[slot] ?? null;
    } else if (pads.length === 1) {
      gp = slot === 1 ? pads[0] : null;
    }

    let gx = 0;
    let gz = 0;
    let gSprint = false;
    let gPass = false;
    let gShoot = false;

    if (gp) {
      const rawX = gp.axes[0] ?? 0;
      const rawZ = gp.axes[1] ?? 0;
      const mag = Math.hypot(rawX, rawZ);
      if (mag > GAMEPAD_DEADZONE) {
        const scaled = (mag - GAMEPAD_DEADZONE) / (1 - GAMEPAD_DEADZONE);
        gx = (rawX / mag) * Math.min(1, scaled);
        gz = (rawZ / mag) * Math.min(1, scaled);
      } else {
        // D-pad fallback
        if (gp.buttons[14]?.pressed) gx -= 1;
        if (gp.buttons[15]?.pressed) gx += 1;
        if (gp.buttons[12]?.pressed) gz -= 1;
        if (gp.buttons[13]?.pressed) gz += 1;
      }

      const rtVal = gp.buttons[7]?.value ?? 0;
      gSprint = rtVal > 0.25 || Boolean(gp.buttons[5]?.pressed);
      gPass = Boolean(gp.buttons[0]?.pressed);
      gShoot = Boolean(gp.buttons[1]?.pressed || gp.buttons[2]?.pressed);
    }

    // Merge axes (prefer analog gamepad when active, otherwise normalized keyboard)
    let mx = Math.hypot(gx, gz) > 0.05 ? gx : kx;
    let mz = Math.hypot(gx, gz) > 0.05 ? gz : kz;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }

    inp.moveX = mx;
    inp.moveZ = mz;
    inp.sprint = kSprint || gSprint;

    // Resolve latched button edges
    const tracker = this.trackers[slot];
    this.resolveButton(tracker.pass, kPass || gPass, (p, h, r) => {
      inp.passPressed = p;
      inp.passHeld = h;
      inp.passReleased = r;
    });
    this.resolveButton(tracker.shoot, kShoot || gShoot, (p, h, r) => {
      inp.shootPressed = p;
      inp.shootHeld = h;
      inp.shootReleased = r;
    });

    return inp;
  }

  private resolveButton(
    latch: ButtonLatch,
    isHeldNow: boolean,
    assign: (pressed: boolean, held: boolean, released: boolean) => void,
  ): void {
    const pressed = latch.latchedPress || (isHeldNow && !latch.prevHeld);
    const released = latch.latchedRelease || (!isHeldNow && latch.prevHeld);

    latch.held = isHeldNow;
    latch.prevHeld = isHeldNow;
    latch.latchedPress = false;
    latch.latchedRelease = false;

    assign(pressed, isHeldNow, released);
  }
}
