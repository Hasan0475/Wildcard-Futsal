import { MusicEngine } from '../audio/MusicEngine.ts';
import { SoundEngine } from '../audio/SoundEngine.ts';
import { InputManager } from '../input/InputManager.ts';
import { SceneRenderer } from '../render/SceneRenderer.ts';
import { DEFAULT_CONFIG, DEFAULT_TUNING, MATCH } from '../sim/constants.ts';
import type {
  MatchConfig,
  MatchEvent,
  MatchState,
  SimulationEngine,
  StadiumTheme,
  TuningParams,
} from '../sim/types.ts';
import { HudController } from '../ui/HudController.ts';

function cloneStateSnapshot(state: MatchState): MatchState {
  return {
    ...state,
    score: { ...state.score },
    players: state.players.map((p) => ({
      ...p,
      pos: { ...p.pos },
      vel: { ...p.vel },
    })),
    ball: {
      ...state.ball,
      pos: { ...state.ball.pos },
      vel: { ...state.ball.vel },
      spin: { ...state.ball.spin },
    },
    extraBalls: state.extraBalls.map((b) => ({
      ...b,
      pos: { ...b.pos },
      vel: { ...b.vel },
      spin: { ...b.spin },
    })),
    keepers: (state.keepers ?? []).map((k) => ({
      ...k,
      pos: { ...k.pos },
      vel: { ...k.vel },
    })),
    goalScale: { ...state.goalScale },
    activeHumanPlayers: { ...state.activeHumanPlayers },
    passTargetIds: { ...state.passTargetIds },
    wildcardCard: state.wildcardCard
      ? { ...state.wildcardCard, pos: { ...state.wildcardCard.pos } }
      : null,
    wildcardCards: state.wildcardCards.map((c) => ({
      ...c,
      pos: { ...c.pos },
    })),
    activeWildcards: state.activeWildcards.map((e) => ({ ...e })),
    activeWeather: state.activeWeather
      ? {
          ...state.activeWeather,
          fireballs: state.activeWeather.fireballs.map((f) => ({
            ...f,
            startPos: { ...f.startPos },
            targetPos: { ...f.targetPos },
            pos: { ...f.pos },
          })),
          lavaZones: state.activeWeather.lavaZones.map((z) => ({ ...z })),
          iceCracks: state.activeWeather.iceCracks.map((c) => ({
            ...c,
            center: { ...c.center },
            vertices: c.vertices.map((v) => ({ ...v })),
          })),
        }
      : null,
    events: state.events.slice(),
    config: { ...state.config },
    tuning: { ...state.tuning },
  };
}

export type EngineFactory = (config?: Partial<MatchConfig>) => SimulationEngine;

export class GameApp {
  private readonly rootEl: HTMLElement;
  private readonly engine: SimulationEngine;
  private readonly renderer: SceneRenderer;
  private readonly input: InputManager;
  private readonly sound: SoundEngine;
  private readonly music: MusicEngine;
  private readonly hud: HudController;

  private activeConfig: MatchConfig = {
    ...DEFAULT_CONFIG,
    format: 'wildcard',
  };
  private prevState: MatchState;
  private currState: MatchState;

  private inMenu = true;
  private paused = false;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private accumulator = 0;
  /** Brief slow-motion pulse for big moments (real seconds remaining, sim time scale). */
  private slowMoRemaining = 0;
  private slowMoScale = 1;

  constructor(root: HTMLElement, createEngine: EngineFactory) {
    this.rootEl = root;
    root.innerHTML = '<div id="canvas-host"></div><div id="hud-layer"></div>';
    const canvasHost = root.querySelector<HTMLElement>('#canvas-host')!;
    const hudHost = root.querySelector<HTMLElement>('#hud-layer')!;

    this.engine = createEngine(this.activeConfig);
    this.currState = cloneStateSnapshot(this.engine.getState());
    this.prevState = cloneStateSnapshot(this.currState);

    this.input = new InputManager();
    this.sound = new SoundEngine();
    this.music = new MusicEngine();

    this.hud = new HudController(hudHost, {
      onStartMatch: (cfg) => this.startMatch(cfg),
      onPreviewTheme: (theme) => this.previewTheme(theme),
      onResume: () => this.setPaused(false),
      onRestart: () => this.startMatch(this.activeConfig),
      onOpenMenu: () => this.openStartMenu(),
      onTogglePause: () => this.togglePause(),
      onToggleMute: () => {
        this.sound.unlock();
        return this.sound.toggleMute();
      },
      onToggleMusic: () => {
        this.music.unlock();
        return this.music.toggleMute();
      },
      onUpdateTuning: (patch) => this.applyTuning(patch),
      onResetTuning: () => this.resetTuning(),
      onTriggerWildcardNow: () => this.triggerWildcardNow('gold'),
      onTriggerWeatherNow: () => this.triggerWildcardNow('weather'),
      onTriggerThemeShiftNow: () => this.triggerThemeShiftNow(),
    });

    this.renderer = new SceneRenderer(canvasHost, {
      onBlackoutOpacity: (opacity) => this.hud.setBlackoutOpacity(opacity),
      onThemeSwapped: (theme) => this.music.setTheme(theme),
      onWeatherOverlay: (acid, fog) => this.hud.setWeatherOverlay(acid, fog),
    });

    this.hud.syncTuningValues(this.currState.tuning);
    this.hud.showStartMenu();
    this.hud.syncState(this.currState, 0);
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      this.loop(nowMs);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.input.dispose();
    this.music.dispose();
    this.renderer.dispose();
  }

  private previewTheme(theme: StadiumTheme): void {
    this.currState.theme = theme;
    this.prevState.theme = theme;
    this.renderer.applyThemeImmediate(theme);
    this.music.setTheme(theme);
  }

  private triggerWildcardNow(kind: 'gold' | 'weather'): void {
    if (this.inMenu || this.paused) return;
    this.engine.triggerWildcardSpawn?.({ kind, count: 1 });
    const snap = cloneStateSnapshot(this.engine.getState());
    this.currState = snap;
    if (snap.events.length > 0) {
      this.sound.handleEvents(snap.events);
      this.renderer.handleEvents(snap.events);
      this.hud.handleEvents(snap.events, snap);
    }
  }

  private triggerThemeShiftNow(): void {
    if (this.inMenu || this.paused) return;
    this.engine.triggerThemeShift?.();
    const snap = cloneStateSnapshot(this.engine.getState());
    this.currState = snap;
    if (snap.events.length > 0) {
      this.sound.handleEvents(snap.events);
      this.renderer.handleEvents(snap.events);
      this.hud.handleEvents(snap.events, snap);
    }
  }

  private startMatch(cfg: MatchConfig): void {
    this.sound.unlock();
    const matchSeed = Math.floor(Date.now() % 1_000_000);
    this.activeConfig = {
      ...cfg,
      seed: matchSeed,
      tuning: { ...this.currState.tuning },
    };
    const next = this.engine.reset(this.activeConfig);
    this.currState = cloneStateSnapshot(next);
    this.prevState = cloneStateSnapshot(next);
    this.accumulator = 0;
    this.slowMoRemaining = 0;
    this.slowMoScale = 1;
    this.inMenu = false;
    this.paused = false;
    this.input.clearAll();
    this.rootEl.classList.remove('colors-inverted');
    this.renderer.randomizePlayerAppearances(matchSeed);
    this.renderer.applyThemeImmediate(this.currState.theme);
    this.music.start(this.currState.theme);
    this.music.setDucked(false);
    this.hud.hideAllModals();
    this.hud.syncState(this.currState, this.input.getConnectedGamepadCount());
  }

  private openStartMenu(): void {
    this.inMenu = true;
    this.paused = false;
    this.input.clearAll();
    this.rootEl.classList.remove('colors-inverted');
    this.sound.setEarthquakeActive(false);
    this.sound.setRainActive(false);
    this.music.setDucked(true);
    this.hud.showStartMenu();
  }

  private togglePause(): void {
    if (this.inMenu || this.currState.phase === 'full_time') return;
    this.setPaused(!this.paused);
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.sound.setEarthquakeActive(false);
      this.sound.setRainActive(false);
    }
    this.music.setDucked(paused);
    this.hud.setPaused(paused);
    if (paused) this.input.clearAll();
  }

  private applyTuning(patch: Partial<TuningParams>): void {
    this.engine.updateTuning(patch);
    this.currState.tuning = { ...this.currState.tuning, ...patch };
  }

  private resetTuning(): void {
    this.engine.updateTuning({ ...DEFAULT_TUNING });
    this.currState.tuning = { ...DEFAULT_TUNING };
    this.hud.syncTuningValues(DEFAULT_TUNING);
  }

  private triggerSlowMo(events: readonly MatchEvent[]): void {
    for (const ev of events) {
      let scale = 1;
      let duration = 0;
      if (ev.type === 'keeper_save') {
        scale = 0.3;
        duration = 0.45;
      } else if (ev.type === 'post_hit' && (ev.intensity ?? 0) > 0.35) {
        scale = 0.45;
        duration = 0.3;
      } else if (ev.type === 'shot' && ev.perfect) {
        scale = 0.55;
        duration = 0.2;
      }
      if (duration > 0 && (scale < this.slowMoScale || this.slowMoRemaining <= 0)) {
        this.slowMoScale = scale;
        this.slowMoRemaining = duration;
      }
    }
  }

  private loop(nowMs: number): void {
    const rawDt = Math.min(0.05, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.input.consumeTuningToggleRequest()) {
      this.hud.toggleTuningDrawer();
    }
    if (
      this.input.consumePauseRequest() &&
      !this.inMenu &&
      this.currState.phase !== 'full_time'
    ) {
      this.togglePause();
    }

    const shouldSimulate =
      !this.inMenu && !this.paused && this.currState.phase !== 'full_time';

    if (shouldSimulate) {
      const goalScale =
        this.currState.phase === 'goal_scored' &&
        this.currState.phaseTimer > MATCH.GOAL_CELEBRATION_DURATION - 0.72
          ? 0.42
          : 1.0;
      let pulseScale = 1;
      if (this.slowMoRemaining > 0) {
        this.slowMoRemaining = Math.max(0, this.slowMoRemaining - rawDt);
        // Ease back to full speed over the pulse's last third.
        pulseScale = this.slowMoScale + (1 - this.slowMoScale) * Math.max(0, 1 - this.slowMoRemaining * 3);
      }
      const timeScale = Math.min(goalScale, pulseScale);

      this.accumulator += rawDt * timeScale;

      let steps = 0;
      while (this.accumulator >= MATCH.FIXED_DT && steps < 4) {
        this.prevState = this.currState;
        const stepInputs = this.input.pollStepInputs(this.activeConfig.mode);
        const next = this.engine.step(stepInputs, MATCH.FIXED_DT);
        this.currState = cloneStateSnapshot(next);

        if (this.currState.events.length > 0) {
          this.sound.handleEvents(this.currState.events);
          this.renderer.handleEvents(this.currState.events);
          this.hud.handleEvents(this.currState.events, this.currState);
          this.triggerSlowMo(this.currState.events);
        }

        this.accumulator -= MATCH.FIXED_DT;
        steps += 1;
      }
    }

    const quakeActive =
      shouldSimulate && this.currState.activeWeather?.type === 'earthquake';
    this.sound.setEarthquakeActive(quakeActive);

    const rainActive =
      shouldSimulate && this.currState.activeWeather?.type === 'acid_rain';
    this.sound.setRainActive(rainActive);

    const invertedActive =
      !this.inMenu &&
      this.currState.activeWildcards.some((e) => e.ability === 'invert_colors');
    this.rootEl.classList.toggle('colors-inverted', invertedActive);

    const alpha = shouldSimulate
      ? Math.max(0, Math.min(1, this.accumulator / MATCH.FIXED_DT))
      : 1;

    this.renderer.render(this.prevState, this.currState, alpha, rawDt);
    this.hud.syncState(this.currState, this.input.getConnectedGamepadCount());
  }
}
