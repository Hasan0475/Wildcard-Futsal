import {
  DEFAULT_TUNING,
  isPerfectRelease,
  isTwoHalfFormat,
  isWildcardFormat,
  MATCH,
  STADIUM_THEME_META,
  WEATHER_META,
  WILDCARD_META,
} from '../sim/constants.ts';
import type {
  Difficulty,
  GameMode,
  MatchConfig,
  MatchEvent,
  MatchFormat,
  MatchState,
  StadiumTheme,
  TuningParams,
} from '../sim/types.ts';

export interface HudCallbacks {
  onStartMatch: (config: MatchConfig) => void;
  onPreviewTheme: (theme: StadiumTheme) => void;
  onResume: () => void;
  onRestart: () => void;
  onOpenMenu: () => void;
  onTogglePause: () => void;
  onToggleMute: () => boolean;
  onToggleMusic: () => boolean;
  onUpdateTuning: (patch: Partial<TuningParams>) => void;
  onResetTuning: () => void;
  onTriggerWildcardNow: () => void;
  onTriggerWeatherNow: () => void;
  onTriggerThemeShiftNow: () => void;
}

interface TuningSliderDef {
  key: keyof TuningParams;
  label: string;
  min: number;
  max: number;
  step: number;
}

const TUNING_SLIDERS: readonly TuningSliderDef[] = [
  { key: 'playerBaseSpeed', label: 'Run Speed', min: 4.0, max: 9.0, step: 0.1 },
  { key: 'playerSprintSpeed', label: 'Sprint Speed', min: 6.0, max: 12.0, step: 0.1 },
  { key: 'dribbleLeadDist', label: 'Dribble Touch Dist', min: 0.4, max: 1.0, step: 0.02 },
  { key: 'passMaxSpeed', label: 'Pass Power', min: 10.0, max: 24.0, step: 0.5 },
  { key: 'shotMaxSpeed', label: 'Max Shot Power', min: 16.0, max: 32.0, step: 0.5 },
  { key: 'wallRestitution', label: 'Wall Bounce', min: 0.4, max: 0.95, step: 0.02 },
  { key: 'passAssistWeight', label: 'Pass Assist', min: 0.0, max: 0.9, step: 0.05 },
  { key: 'shotAssistWeight', label: 'Shot Assist', min: 0.0, max: 0.75, step: 0.05 },
];

function formatClock(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export class HudController {
  private readonly callbacks: HudCallbacks;

  private selectedMode: GameMode = '1p_ai';
  private selectedDifficulty: Difficulty = 'medium';
  private selectedRuleSet: 'wildcard' | 'classic' = 'wildcard';
  private selectedWildcardFormat: 'wildcard' | 'wildcard_6m' = 'wildcard';
  private selectedClassicFormat: 'classic_2x3m' | 'timed_3m' | 'first_to_5' = 'classic_2x3m';
  private selectedTheme: StadiumTheme = 'grass_jungle';

  private readonly blueScoreEl: HTMLElement;
  private readonly redScoreEl: HTMLElement;
  private readonly blueMultEl: HTMLElement;
  private readonly redMultEl: HTMLElement;
  private readonly clockTimeEl: HTMLElement;
  private readonly clockTagEl: HTMLElement;
  private readonly p1CardEl: HTMLElement;
  private readonly p2CardEl: HTMLElement;
  private readonly p1HeaderEl: HTMLElement;
  private readonly p2HeaderEl: HTMLElement;
  private readonly p1StaminaEl: HTMLElement;
  private readonly p2StaminaEl: HTMLElement;
  private readonly p1PowerEl: HTMLElement;
  private readonly p2PowerEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly bannerTitleEl: HTMLElement;
  private readonly bannerSubEl: HTMLElement;
  private readonly controlsHintEl: HTMLElement;
  private readonly gamepadToastEl: HTMLElement;
  private readonly muteBtnEl: HTMLButtonElement;
  private readonly musicBtnEl: HTMLButtonElement;
  private readonly wildcardBarEl: HTMLElement;
  private readonly eventToastEl: HTMLElement;
  private readonly eventToastTitleEl: HTMLElement;
  private readonly eventToastSubEl: HTMLElement;
  private readonly blackoutEl: HTMLElement;
  private readonly acidOverlayEl: HTMLElement;
  private readonly fogOverlayEl: HTMLElement;
  private readonly wildcardFormatsEl: HTMLElement;
  private readonly classicFormatsEl: HTMLElement;
  private readonly themeSegEl: HTMLElement;
  private readonly themeLockedNoteEl: HTMLElement;

  private readonly startModalEl: HTMLElement;
  private readonly pauseModalEl: HTMLElement;
  private readonly fullTimeModalEl: HTMLElement;
  private readonly fullTimeTitleEl: HTMLElement;
  private readonly fullTimeBlueEl: HTMLElement;
  private readonly fullTimeRedEl: HTMLElement;
  private readonly tuningDrawerEl: HTMLElement;

  private readonly tuningInputs = new Map<
    keyof TuningParams,
    { input: HTMLInputElement; valueEl: HTMLElement }
  >();

  private lastGamepadCount = -1;
  private lastP1Header = '';
  private lastP2Header = '';
  private lastHintMode: GameMode | null = null;
  private lastWildcardSig = '';
  private lastThemeLabel = '';
  private toastTimerId: number | null = null;
  private calloutEl: HTMLElement | null = null;
  private calloutTextEl: HTMLElement | null = null;
  private calloutTimerId: number | null = null;
  private calloutPriority = 0;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    root.innerHTML = `
      <div id="weather-overlay-acid"></div>
      <div id="weather-overlay-fog"></div>
      <div id="theme-blackout"></div>
      <div class="gamepad-toast" id="gamepad-toast">Keyboard Ready · Jungle Turf</div>

      <div class="scoreboard">
        <div class="sb-team blue">
          <span>BLU</span>
          <span class="sb-mult hidden" id="sb-blue-mult">2X</span>
          <span class="sb-score" id="sb-blue">0</span>
        </div>
        <div class="sb-clock">
          <div class="sb-clock-time" id="sb-clock">5:00</div>
          <div class="sb-clock-tag" id="sb-tag">WILDCARD · 1ST</div>
        </div>
        <div class="sb-team red">
          <span class="sb-score" id="sb-red">0</span>
          <span class="sb-mult hidden" id="sb-red-mult">2X</span>
          <span>RED</span>
        </div>
      </div>

      <div class="wildcard-bar" id="wildcard-bar"></div>

      <div class="event-toast" id="event-toast">
        <div class="event-toast-title" id="event-toast-title"></div>
        <div class="event-toast-sub" id="event-toast-sub"></div>
      </div>

      <div class="hud-actions">
        <button class="hud-btn" id="btn-music" type="button">Music: ON</button>
        <button class="hud-btn" id="btn-mute" type="button">SFX: ON</button>
        <button class="hud-btn" id="btn-tune" type="button">Tune (\`)</button>
        <button class="hud-btn" id="btn-pause" type="button">Pause</button>
      </div>

      <div class="callout" id="callout"><span id="callout-text"></span></div>

      <div class="center-banner" id="center-banner">
        <div class="banner-title neutral" id="banner-title">KICKOFF</div>
        <div class="banner-sub" id="banner-sub">BLUE BALL</div>
      </div>

      <div class="player-cards">
        <div class="player-card" id="p1-card">
          <div class="player-card-header" id="p1-header"></div>
          <div class="meter-row">
            <span class="meter-label">STAM</span>
            <div class="meter-track"><div class="meter-fill stamina" id="p1-stamina"></div></div>
          </div>
          <div class="meter-row">
            <span class="meter-label">POWER</span>
            <div class="meter-track"><div class="perfect-zone"></div><div class="meter-fill power" id="p1-power"></div></div>
          </div>
        </div>

        <div class="player-card hidden" id="p2-card">
          <div class="player-card-header" id="p2-header"></div>
          <div class="meter-row">
            <span class="meter-label">STAM</span>
            <div class="meter-track"><div class="meter-fill stamina" id="p2-stamina"></div></div>
          </div>
          <div class="meter-row">
            <span class="meter-label">POWER</span>
            <div class="meter-track"><div class="perfect-zone"></div><div class="meter-fill power" id="p2-power"></div></div>
          </div>
        </div>
      </div>

      <div class="controls-hint" id="controls-hint">
        <b>WASD</b> Move · <b>Shift</b> Sprint · <b>Space/J</b> Pass / Switch · <b>K</b> Shoot (Hold) / Tackle · <b>Esc</b> Pause
      </div>

      <!-- Live Feel-Tuning Drawer -->
      <div class="tuning-drawer hidden" id="tuning-drawer">
        <div class="tuning-header">
          <span>Feel Tuning</span>
          <button class="hud-btn" id="btn-tuning-reset" type="button">Reset</button>
        </div>
        <div id="tuning-sliders"></div>
        <div class="tuning-actions">
          <button class="hud-btn" id="btn-spawn-card" type="button">Gold Card</button>
          <button class="hud-btn" id="btn-spawn-weather" type="button">Weather</button>
          <button class="hud-btn" id="btn-shift-theme" type="button">Shift</button>
        </div>
      </div>

      <!-- Start Menu Modal -->
      <div class="modal-backdrop" id="modal-start">
        <div class="modal-card">
          <div class="modal-kicker">2v2 Arcade Futsal · Wildcards & Weather</div>
          <div class="modal-title">WILDCARD FUTSAL</div>
          <div class="modal-subtitle">
            Fast 2v2 indoor futsal with mystery Gold Powerups, stadium Weather Cards, and unpredictable mid-match arena shifts—or switch to Classic for pure futsal.
          </div>

          <div class="option-group">
            <span class="option-label">Game Mode</span>
            <div class="segmented cols-2" data-group="ruleset">
              <button class="seg-btn wildcard-btn active" data-val="wildcard" type="button">Wildcard</button>
              <button class="seg-btn" data-val="classic" type="button">Classic</button>
            </div>
          </div>

          <div class="option-group">
            <span class="option-label">Match Length</span>
            <div class="segmented cols-2" data-group="wildcard-format" id="wildcard-formats">
              <button class="seg-btn wildcard-btn active" data-val="wildcard" type="button">10 Min (2×5m + GG)</button>
              <button class="seg-btn wildcard-btn" data-val="wildcard_6m" type="button">6 Min (2×3m + GG)</button>
            </div>
            <div class="segmented hidden" data-group="classic-format" id="classic-formats">
              <button class="seg-btn active" data-val="classic_2x3m" type="button">2×3 Min + GG</button>
              <button class="seg-btn" data-val="timed_3m" type="button">3 Min + GG</button>
              <button class="seg-btn" data-val="first_to_5" type="button">First to 5</button>
            </div>
          </div>

          <div class="option-group">
            <span class="option-label">Players & AI Difficulty</span>
            <div class="segmented" data-group="mode" style="margin-bottom:8px;">
              <button class="seg-btn active" data-val="1p_ai" type="button">1P vs AI</button>
              <button class="seg-btn" data-val="2p_vs" type="button">2P Versus</button>
              <button class="seg-btn" data-val="2p_coop" type="button">2P Co-op</button>
            </div>
            <div class="segmented" data-group="difficulty">
              <button class="seg-btn" data-val="easy" type="button">Easy</button>
              <button class="seg-btn active" data-val="medium" type="button">Medium</button>
              <button class="seg-btn" data-val="hard" type="button">Hard</button>
            </div>
          </div>

          <div class="option-group">
            <span class="option-label">Stadium Theme & Soundtrack</span>
            <div class="segmented cols-5 hidden" data-group="theme" id="theme-segmented">
              <button class="seg-btn active" data-val="grass_jungle" type="button">Jungle</button>
              <button class="seg-btn" data-val="fire_volcano" type="button">Volcano</button>
              <button class="seg-btn" data-val="ice_water" type="button">Ice</button>
              <button class="seg-btn" data-val="earth_ground" type="button">Earth</button>
              <button class="seg-btn" data-val="sky_cloud" type="button">Sky</button>
            </div>
            <div class="theme-locked-note" id="theme-locked-note">
              Wildcard Mode: Randomly shifts between all 5 stadiums & soundtracks mid-match!
            </div>
          </div>

          <div class="controls-grid">
            <div>
              <h4>P1 (Keyboard / Pad 1)</h4>
              <div><kbd>WASD</kbd> / Stick: Move</div>
              <div><kbd>L-Shift</kbd> / <kbd>RT</kbd>: Sprint</div>
              <div><kbd>Space</kbd> or <kbd>J</kbd> / <kbd>A</kbd>: Pass · Switch</div>
              <div><kbd>K</kbd> / <kbd>B</kbd>: Shoot · Tackle</div>
            </div>
            <div>
              <h4>P2 (Keyboard / Pad 2)</h4>
              <div><kbd>Arrows</kbd> / Stick: Move</div>
              <div><kbd>R-Shift</kbd> / <kbd>RT</kbd>: Sprint</div>
              <div><kbd>Num1</kbd> or <kbd>/</kbd> / <kbd>A</kbd>: Pass · Switch</div>
              <div><kbd>Num2</kbd> or <kbd>.</kbd> / <kbd>B</kbd>: Shoot · Tackle</div>
            </div>
          </div>

          <button class="primary-btn" id="btn-kickoff" type="button">Kick Off</button>
        </div>
      </div>

      <!-- Pause Modal -->
      <div class="modal-backdrop hidden" id="modal-pause">
        <div class="modal-card">
          <div class="modal-kicker">Match Paused</div>
          <div class="modal-title">PAUSED</div>
          <div class="modal-subtitle">Catch your breath or adjust pitch feel live with the Tune drawer (\`).</div>
          <button class="primary-btn" id="btn-resume" type="button">Resume Match</button>
          <div class="secondary-row">
            <button class="secondary-btn" id="btn-pause-restart" type="button">Restart</button>
            <button class="secondary-btn" id="btn-pause-menu" type="button">Match Setup</button>
          </div>
        </div>
      </div>

      <!-- Full Time Modal -->
      <div class="modal-backdrop hidden" id="modal-fulltime">
        <div class="modal-card">
          <div class="modal-kicker">Full Time</div>
          <div class="modal-title" id="ft-title">BLUE WINS!</div>
          <div class="final-score-box">
            <div class="final-team blue">
              <div class="final-team-name">BLUE</div>
              <div class="final-team-score" id="ft-blue">0</div>
            </div>
            <div class="final-dash">-</div>
            <div class="final-team red">
              <div class="final-team-name">RED</div>
              <div class="final-team-score" id="ft-red">0</div>
            </div>
          </div>
          <button class="primary-btn" id="btn-rematch" type="button">Instant Rematch</button>
          <div class="secondary-row">
            <button class="secondary-btn" id="btn-ft-menu" type="button">Change Setup</button>
          </div>
        </div>
      </div>
    `;

    this.blueScoreEl = root.querySelector('#sb-blue')!;
    this.redScoreEl = root.querySelector('#sb-red')!;
    this.blueMultEl = root.querySelector('#sb-blue-mult')!;
    this.redMultEl = root.querySelector('#sb-red-mult')!;
    this.clockTimeEl = root.querySelector('#sb-clock')!;
    this.clockTagEl = root.querySelector('#sb-tag')!;
    this.p1CardEl = root.querySelector('#p1-card')!;
    this.p2CardEl = root.querySelector('#p2-card')!;
    this.p1HeaderEl = root.querySelector('#p1-header')!;
    this.p2HeaderEl = root.querySelector('#p2-header')!;
    this.p1StaminaEl = root.querySelector('#p1-stamina')!;
    this.p2StaminaEl = root.querySelector('#p2-stamina')!;
    this.p1PowerEl = root.querySelector('#p1-power')!;
    this.p2PowerEl = root.querySelector('#p2-power')!;
    this.calloutEl = root.querySelector('#callout');
    this.calloutTextEl = root.querySelector('#callout-text');
    this.bannerEl = root.querySelector('#center-banner')!;
    this.bannerTitleEl = root.querySelector('#banner-title')!;
    this.bannerSubEl = root.querySelector('#banner-sub')!;
    this.controlsHintEl = root.querySelector('#controls-hint')!;
    this.gamepadToastEl = root.querySelector('#gamepad-toast')!;
    this.muteBtnEl = root.querySelector('#btn-mute')!;
    this.musicBtnEl = root.querySelector('#btn-music')!;
    this.wildcardBarEl = root.querySelector('#wildcard-bar')!;
    this.eventToastEl = root.querySelector('#event-toast')!;
    this.eventToastTitleEl = root.querySelector('#event-toast-title')!;
    this.eventToastSubEl = root.querySelector('#event-toast-sub')!;
    this.blackoutEl = root.querySelector('#theme-blackout')!;
    this.acidOverlayEl = root.querySelector('#weather-overlay-acid')!;
    this.fogOverlayEl = root.querySelector('#weather-overlay-fog')!;
    this.wildcardFormatsEl = root.querySelector('#wildcard-formats')!;
    this.classicFormatsEl = root.querySelector('#classic-formats')!;
    this.themeSegEl = root.querySelector('#theme-segmented')!;
    this.themeLockedNoteEl = root.querySelector('#theme-locked-note')!;

    this.startModalEl = root.querySelector('#modal-start')!;
    this.pauseModalEl = root.querySelector('#modal-pause')!;
    this.fullTimeModalEl = root.querySelector('#modal-fulltime')!;
    this.fullTimeTitleEl = root.querySelector('#ft-title')!;
    this.fullTimeBlueEl = root.querySelector('#ft-blue')!;
    this.fullTimeRedEl = root.querySelector('#ft-red')!;
    this.tuningDrawerEl = root.querySelector('#tuning-drawer')!;

    this.bindMenuControls(root);
    this.buildTuningSliders(root.querySelector('#tuning-sliders')!);
  }

  public setBlackoutOpacity(opacity: number): void {
    this.blackoutEl.style.opacity = String(Math.max(0, Math.min(1, opacity)));
  }

  public setWeatherOverlay(acidOpacity: number, fogOpacity: number): void {
    this.acidOverlayEl.style.opacity = String(Math.max(0, Math.min(1, acidOpacity)));
    this.fogOverlayEl.style.opacity = String(Math.max(0, Math.min(1, fogOpacity)));
  }

  public showEventToast(title: string, sub: string, durationMs = 3000): void {
    this.eventToastTitleEl.textContent = title;
    this.eventToastSubEl.textContent = sub;
    this.eventToastEl.classList.add('visible');
    if (this.toastTimerId !== null) clearTimeout(this.toastTimerId);
    this.toastTimerId = window.setTimeout(() => {
      this.eventToastEl.classList.remove('visible');
      this.toastTimerId = null;
    }, durationMs);
  }

  /** Short punchy pop-up for big moments. Higher priority replaces a showing callout. */
  public showCallout(text: string, tone: 'blue' | 'red' | 'gold' | 'cyan' | 'rainbow', priority = 1, durationMs = 1100): void {
    if (!this.calloutEl || !this.calloutTextEl) return;
    if (this.calloutTimerId !== null && priority < this.calloutPriority) return;
    this.calloutPriority = priority;
    this.calloutTextEl.textContent = text;
    this.calloutEl.className = `callout ${tone}`;
    // Restart the pop animation.
    void this.calloutEl.offsetWidth;
    this.calloutEl.classList.add('visible');
    if (this.calloutTimerId !== null) clearTimeout(this.calloutTimerId);
    this.calloutTimerId = window.setTimeout(() => {
      this.calloutEl?.classList.remove('visible');
      this.calloutTimerId = null;
      this.calloutPriority = 0;
    }, durationMs);
  }

  public handleEvents(events: readonly MatchEvent[], state: MatchState): void {
    for (const ev of events) {
      if (ev.type === 'keeper_save') {
        this.showCallout((ev.intensity ?? 0) > 0.75 ? 'WORLD-CLASS SAVE!' : 'GREAT SAVE!', ev.team ?? 'gold', 3);
      } else if (ev.type === 'post_hit' && (ev.intensity ?? 0) > 0.35 && state.phase !== 'goal_scored') {
        this.showCallout('OFF THE POST!', 'gold', 2);
      } else if (ev.type === 'shot' && ev.perfect) {
        this.showCallout('PERFECT STRIKE!', 'cyan', 2, 900);
      } else if (ev.type === 'tackle_foul') {
        this.showCallout('FOUL!', 'gold', 1, 800);
      } else if (ev.type === 'goal') {
        if (this.calloutTimerId !== null) clearTimeout(this.calloutTimerId);
        this.calloutTimerId = null;
        this.calloutPriority = 0;
        this.calloutEl?.classList.remove('visible');
      }
      if (ev.type === 'wildcard_spawn') {
        const isWeather = ev.cardKind === 'weather';
        this.showEventToast(
          isWeather ? 'WEATHER CARD SPAWNED!' : 'WILDCARD SPAWNED!',
          isWeather
            ? 'Touch the lightning card to unleash stadium weather!'
            : 'Race to the glowing card for a surprise wild ability!',
          2800,
        );
      } else if (ev.type === 'wildcard_pickup' && ev.ability) {
        const meta = WILDCARD_META[ev.ability];
        const teamName = (ev.team ?? 'blue').toUpperCase();
        const player = state.players.find((p) => p.id === ev.playerId);
        const tag = player ? `${teamName} #${player.jerseyNumber}` : teamName;
        this.showEventToast(
          `${tag}: ${meta.name}!`,
          meta.desc,
          3600,
        );
      } else if (ev.type === 'weather_start' && ev.weather) {
        const meta = WEATHER_META[ev.weather];
        this.showEventToast(
          `WEATHER ALERT: ${meta.name}!`,
          meta.desc,
          3800,
        );
      } else if (ev.type === 'theme_shift' && ev.theme === 'mystic') {
        this.showCallout('MYSTIC REALM!', 'rainbow', 4, 2600);
        this.showEventToast(
          'SECRET STADIUM UNLOCKED: MYSTIC REALM!',
          'Every goal counts double, everyone is faster with unlimited stamina. 90 seconds!',
          4200,
        );
      } else if (ev.type === 'theme_shift' && ev.theme) {
        const meta = STADIUM_THEME_META[ev.theme];
        this.showEventToast(
          `STADIUM SHIFT: ${meta.label.toUpperCase()}!`,
          'New pitch, ball & soundtrack activated!',
          3200,
        );
      }
    }
  }

  public showStartMenu(): void {
    this.startModalEl.classList.remove('hidden');
    this.pauseModalEl.classList.add('hidden');
    this.fullTimeModalEl.classList.add('hidden');
  }

  public hideAllModals(): void {
    this.startModalEl.classList.add('hidden');
    this.pauseModalEl.classList.add('hidden');
    this.fullTimeModalEl.classList.add('hidden');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  public setPaused(paused: boolean): void {
    this.pauseModalEl.classList.toggle('hidden', !paused);
    if (!paused && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  public toggleTuningDrawer(): void {
    this.tuningDrawerEl.classList.toggle('hidden');
  }

  public syncTuningValues(tuning: TuningParams): void {
    for (const def of TUNING_SLIDERS) {
      const entry = this.tuningInputs.get(def.key);
      if (!entry) continue;
      const val = tuning[def.key];
      entry.input.value = String(val);
      entry.valueEl.textContent = val.toFixed(2);
    }
  }

  public syncState(state: MatchState, gamepadCount: number): void {
    this.clockTagEl.classList.toggle('mystic', state.theme === 'mystic' && state.phase !== 'halftime');
    this.blueScoreEl.textContent = String(state.score.blue);
    this.redScoreEl.textContent = String(state.score.red);

    if (state.isOvertime) {
      this.clockTimeEl.textContent = formatClock(state.clockRemaining);
      this.clockTagEl.textContent = 'GOLDEN GOAL';
    } else if (isWildcardFormat(state.config.format)) {
      this.clockTimeEl.textContent = formatClock(state.clockRemaining);
      this.clockTagEl.textContent =
        state.phase === 'halftime'
          ? 'HALF TIME'
          : state.theme === 'mystic'
            ? `MYSTIC · ${formatClock(Math.max(0, state.mysticRemaining))}`
            : state.half === 1
              ? 'WILDCARD · 1ST'
              : 'WILDCARD · 2ND';
    } else if (state.config.format === 'classic_2x3m') {
      this.clockTimeEl.textContent = formatClock(state.clockRemaining);
      this.clockTagEl.textContent =
        state.phase === 'halftime'
          ? 'HALF TIME'
          : state.half === 1
            ? 'CLASSIC · 1ST'
            : 'CLASSIC · 2ND';
    } else if (state.config.format === 'first_to_5') {
      this.clockTimeEl.textContent = formatClock(state.clockRemaining);
      this.clockTagEl.textContent = `FIRST TO ${MATCH.FIRST_TO_GOALS}`;
    } else {
      this.clockTimeEl.textContent = formatClock(state.clockRemaining);
      this.clockTagEl.textContent = 'CLASSIC 3M';
    }

    // Double-points 2X scoreboard indicators
    const blue2x = state.activeWildcards.some(
      (e) => e.team === 'blue' && e.ability === 'double_points',
    );
    const red2x = state.activeWildcards.some(
      (e) => e.team === 'red' && e.ability === 'double_points',
    );
    // The Mystic stadium doubles every goal on top of the Double Goals wildcard.
    const mysticMult = state.theme === 'mystic' ? 2 : 1;
    const blueMult = (blue2x ? 2 : 1) * mysticMult;
    const redMult = (red2x ? 2 : 1) * mysticMult;
    this.blueMultEl.textContent = `${blueMult}X`;
    this.redMultEl.textContent = `${redMult}X`;
    this.blueMultEl.classList.toggle('hidden', blueMult < 2);
    this.redMultEl.classList.toggle('hidden', redMult < 2);

    // Active wildcard & weather buff pills
    const weatherSig = state.activeWeather
      ? `W:${state.activeWeather.type}:${Math.ceil(state.activeWeather.remaining)}`
      : '';
    const sig =
      weatherSig +
      '|' +
      state.activeWildcards
        .map((e) => `${e.id}:${Math.ceil(e.remaining)}`)
        .join('|');
    if (sig !== this.lastWildcardSig) {
      this.lastWildcardSig = sig;
      const pills: string[] = [];
      if (state.activeWeather) {
        const wMeta = WEATHER_META[state.activeWeather.type];
        const wSec = Math.max(1, Math.ceil(state.activeWeather.remaining));
        pills.push(
          `<div class="wc-pill weather-pill" style="border-color:${wMeta.color}">
            <span style="color:${wMeta.color}">⚡ ${wMeta.name}</span>
            <span>${wSec}s</span>
          </div>`,
        );
      }
      for (const e of state.activeWildcards) {
        const meta = WILDCARD_META[e.ability];
        const sec = Math.max(1, Math.ceil(e.remaining));
        pills.push(
          `<div class="wc-pill" style="border-color:${meta.color}">
            <span class="wc-pill-team ${e.team}">${e.team.toUpperCase()}</span>
            <span style="color:${meta.color}">${meta.name}</span>
            <span>${sec}s</span>
          </div>`,
        );
      }
      this.wildcardBarEl.innerHTML = pills.join('');
    }

    const p1Id = state.activeHumanPlayers[0];
    const p2Id = state.activeHumanPlayers[1];
    const p1 = state.players.find((p) => p.id === p1Id);
    const p2 = state.players.find((p) => p.id === p2Id);

    if (p1) {
      this.p1CardEl.classList.remove('hidden');
      const h1 = `<span class="player-badge"><span class="team-dot ${p1.team}"></span>P1 · #${p1.jerseyNumber}</span><span>${p1.hasBall ? 'ON BALL' : 'DEFEND'}</span>`;
      if (h1 !== this.lastP1Header) {
        this.lastP1Header = h1;
        this.p1HeaderEl.innerHTML = h1;
      }
      this.p1StaminaEl.style.width = `${Math.round(p1.stamina * 100)}%`;
      this.p1PowerEl.style.width = `${Math.round(p1.chargeRatio * 100)}%`;
      this.p1PowerEl.classList.toggle('perfect', p1.chargeType === 'shot' && isPerfectRelease(p1.chargeRatio));
    } else {
      this.p1CardEl.classList.add('hidden');
    }

    if (p2) {
      this.p2CardEl.classList.remove('hidden');
      const h2 = `<span class="player-badge"><span class="team-dot ${p2.team}"></span>P2 · #${p2.jerseyNumber}</span><span>${p2.hasBall ? 'ON BALL' : 'DEFEND'}</span>`;
      if (h2 !== this.lastP2Header) {
        this.lastP2Header = h2;
        this.p2HeaderEl.innerHTML = h2;
      }
      this.p2StaminaEl.style.width = `${Math.round(p2.stamina * 100)}%`;
      this.p2PowerEl.style.width = `${Math.round(p2.chargeRatio * 100)}%`;
      this.p2PowerEl.classList.toggle('perfect', p2.chargeType === 'shot' && isPerfectRelease(p2.chargeRatio));
    } else {
      this.p2CardEl.classList.add('hidden');
    }

    // Center Phase Banner
    if (state.phase === 'goal_scored') {
      this.bannerEl.classList.add('visible');
      const goalPoints = state.lastGoalPoints ?? 1;
      this.bannerTitleEl.textContent = goalPoints >= 2 ? `${goalPoints}X GOAL!` : 'GOAL!';
      this.bannerTitleEl.className = `banner-title ${state.lastScoringTeam ?? 'neutral'}`;
      const scorer = state.players.find((p) => p.id === state.lastScorerId);
      const teamLabel = (state.lastScoringTeam ?? 'blue').toUpperCase();
      const ptsSuffix = goalPoints >= 2 ? ` (+${goalPoints} PTS!)` : ' SCORES!';
      this.bannerSubEl.textContent = scorer
        ? `${teamLabel} #${scorer.jerseyNumber}${ptsSuffix}`
        : `${teamLabel}${ptsSuffix}`;
    } else if (state.phase === 'halftime') {
      this.bannerEl.classList.add('visible');
      this.bannerTitleEl.textContent = 'HALF TIME';
      this.bannerTitleEl.className = 'banner-title neutral';
      this.bannerSubEl.textContent = 'SWAPPING SIDES · 2ND HALF STARTING SOON';
    } else if (state.phase === 'kickoff') {
      this.bannerEl.classList.add('visible');
      this.bannerTitleEl.textContent = state.isOvertime
        ? 'GOLDEN GOAL'
        : isTwoHalfFormat(state.config.format) && state.half === 2
          ? '2ND HALF'
          : 'KICKOFF';
      this.bannerTitleEl.className = 'banner-title neutral';
      this.bannerSubEl.textContent = state.sidesSwapped
        ? `${state.kickoffTeam.toUpperCase()} BALL · SIDES SWAPPED`
        : `${state.kickoffTeam.toUpperCase()} BALL`;
    } else {
      this.bannerEl.classList.remove('visible');
    }

    // The finished match stays loaded behind the start menu, so don't cover that menu.
    if (state.phase === 'full_time' && this.startModalEl.classList.contains('hidden')) {
      this.fullTimeModalEl.classList.remove('hidden');
      this.fullTimeBlueEl.textContent = String(state.score.blue);
      this.fullTimeRedEl.textContent = String(state.score.red);
      if (state.winner === 'blue') this.fullTimeTitleEl.textContent = 'BLUE TEAM WINS!';
      else if (state.winner === 'red') this.fullTimeTitleEl.textContent = 'RED TEAM WINS!';
      else this.fullTimeTitleEl.textContent = 'DRAW!';
    } else {
      this.fullTimeModalEl.classList.add('hidden');
    }

    // Top-left status pill (gamepad + current stadium theme)
    const themeLabel = STADIUM_THEME_META[state.theme].label;
    if (gamepadCount !== this.lastGamepadCount || themeLabel !== this.lastThemeLabel) {
      this.lastGamepadCount = gamepadCount;
      this.lastThemeLabel = themeLabel;
      const padText =
        gamepadCount === 0
          ? 'Keyboard'
          : gamepadCount === 1
            ? '1 Gamepad'
            : `${gamepadCount} Gamepads`;
      this.gamepadToastEl.textContent = `${padText} · ${themeLabel}`;
    }

    if (state.config.mode !== this.lastHintMode) {
      this.lastHintMode = state.config.mode;
      if (state.config.mode === '1p_ai') {
        this.controlsHintEl.innerHTML =
          '<b>WASD/Arrows</b> Move · <b>Shift</b> Sprint · <b>Space/J</b> Pass / Switch · <b>K</b> Shoot (Hold) / Tackle';
      } else {
        this.controlsHintEl.innerHTML =
          '<b>P1:</b> WASD + Shift + Space/J + K &nbsp;|&nbsp; <b>P2:</b> Arrows + RShift + Num1(/) + Num2(.) or Gamepad';
      }
    }
  }

  private bindMenuControls(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>('.segmented').forEach((group) => {
      const kind = group.dataset.group;
      group.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          group.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const val = btn.dataset.val!;
          if (kind === 'mode') this.selectedMode = val as GameMode;
          if (kind === 'difficulty') this.selectedDifficulty = val as Difficulty;
          if (kind === 'ruleset') {
            this.selectedRuleSet = val as 'wildcard' | 'classic';
            const isWildcard = this.selectedRuleSet === 'wildcard';
            this.wildcardFormatsEl.classList.toggle('hidden', !isWildcard);
            this.classicFormatsEl.classList.toggle('hidden', isWildcard);
            this.themeSegEl.classList.toggle('hidden', isWildcard);
            this.themeLockedNoteEl.classList.toggle('hidden', !isWildcard);
          }
          if (kind === 'wildcard-format') {
            this.selectedWildcardFormat = val as 'wildcard' | 'wildcard_6m';
          }
          if (kind === 'classic-format') {
            this.selectedClassicFormat = val as 'classic_2x3m' | 'timed_3m' | 'first_to_5';
          }
          if (kind === 'theme') {
            this.selectedTheme = val as StadiumTheme;
            this.callbacks.onPreviewTheme(this.selectedTheme);
          }
        });
      });
    });

    root.querySelector('#btn-kickoff')!.addEventListener('click', () => {
      const format: MatchFormat =
        this.selectedRuleSet === 'wildcard'
          ? this.selectedWildcardFormat
          : this.selectedClassicFormat;
      this.callbacks.onStartMatch({
        mode: this.selectedMode,
        difficulty: this.selectedDifficulty,
        format,
        theme: this.selectedTheme,
      });
    });

    root.querySelector('#btn-resume')!.addEventListener('click', () => {
      this.callbacks.onResume();
    });

    root.querySelector('#btn-pause-restart')!.addEventListener('click', () => {
      this.callbacks.onRestart();
    });

    root.querySelector('#btn-pause-menu')!.addEventListener('click', () => {
      this.callbacks.onOpenMenu();
    });

    root.querySelector('#btn-rematch')!.addEventListener('click', () => {
      this.callbacks.onRestart();
    });

    root.querySelector('#btn-ft-menu')!.addEventListener('click', () => {
      this.callbacks.onOpenMenu();
    });

    root.querySelector('#btn-pause')!.addEventListener('click', () => {
      this.callbacks.onTogglePause();
    });

    root.querySelector('#btn-tune')!.addEventListener('click', () => {
      this.toggleTuningDrawer();
    });

    this.muteBtnEl.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMute();
      this.muteBtnEl.textContent = muted ? 'SFX: OFF' : 'SFX: ON';
    });

    this.musicBtnEl.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMusic();
      this.musicBtnEl.textContent = muted ? 'Music: OFF' : 'Music: ON';
    });

    root.querySelector('#btn-tuning-reset')!.addEventListener('click', () => {
      this.callbacks.onResetTuning();
    });

    root.querySelector('#btn-spawn-card')!.addEventListener('click', () => {
      this.callbacks.onTriggerWildcardNow();
    });

    root.querySelector('#btn-spawn-weather')!.addEventListener('click', () => {
      this.callbacks.onTriggerWeatherNow();
    });

    root.querySelector('#btn-shift-theme')!.addEventListener('click', () => {
      this.callbacks.onTriggerThemeShiftNow();
    });
  }

  private buildTuningSliders(container: HTMLElement): void {
    for (const def of TUNING_SLIDERS) {
      const row = document.createElement('div');
      row.className = 'tuning-row';

      const top = document.createElement('div');
      top.className = 'tuning-row-top';
      const labelEl = document.createElement('span');
      labelEl.textContent = def.label;
      const valueEl = document.createElement('span');
      valueEl.textContent = DEFAULT_TUNING[def.key].toFixed(2);
      top.append(labelEl, valueEl);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step);
      input.value = String(DEFAULT_TUNING[def.key]);

      input.addEventListener('input', () => {
        const num = Number(input.value);
        valueEl.textContent = num.toFixed(2);
        this.callbacks.onUpdateTuning({ [def.key]: num });
      });

      row.append(top, input);
      container.appendChild(row);
      this.tuningInputs.set(def.key, { input, valueEl });
    }
  }
}
