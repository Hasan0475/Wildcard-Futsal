import * as THREE from 'three';
import { ROSTER } from '../sim/constants.ts';
import type {
  HumanSlot,
  MatchEvent,
  MatchState,
  PlayerId,
  StadiumTheme,
  TeamId,
} from '../sim/types.ts';
import { BallVisual } from './BallMesh.ts';
import { buildPitchVisuals, type PitchVisuals } from './PitchBuilder.ts';
import { PlayerVisual, type PlayerAuraFlags } from './PlayerMesh.ts';
import { THEME_PALETTES } from './StadiumThemes.ts';
import { AmbientLife } from './AmbientLife.ts';
import { MysticVisuals, type TrailSource } from './MysticVisuals.ts';
import { WeatherVisuals } from './WeatherVisuals.ts';
import { WildcardVisual } from './WildcardVisual.ts';

interface ThemeTransitionState {
  active: boolean;
  elapsed: number;
  swapped: boolean;
  targetTheme: StadiumTheme;
}

const TRANSITION_SHAKE_IN = 0.52;
const TRANSITION_BLACK_HOLD = 0.34;
const TRANSITION_FADE_OUT = 0.48;
const TRANSITION_TOTAL =
  TRANSITION_SHAKE_IN + TRANSITION_BLACK_HOLD + TRANSITION_FADE_OUT;

export interface SceneRendererHooks {
  onBlackoutOpacity?: (opacity: number) => void;
  onThemeSwapped?: (theme: StadiumTheme) => void;
  onWeatherOverlay?: (acidRainOpacity: number, skyFogOpacity: number) => void;
}

export class SceneRenderer {
  private readonly host: HTMLElement;
  private readonly hooks: SceneRendererHooks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  /** Cosmetic background creatures and the volcano backdrop. */
  readonly ambientLife: AmbientLife;
  /** Aurora, starfall and player trails for the secret Mystic stadium. */
  readonly mysticVisuals: MysticVisuals;
  private readonly trailSources: TrailSource[] = [];
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly pitch: PitchVisuals;
  private readonly ballVisual: BallVisual;
  private readonly extraBallVisual: BallVisual;
  private readonly wildcardVisual: WildcardVisual;
  private readonly weatherVisuals: WeatherVisuals;
  private readonly playerVisuals = new Map<PlayerId, PlayerVisual>();
  private readonly keeperVisuals = new Map<TeamId, PlayerVisual>();

  private readonly camPos = new THREE.Vector3(0, 14.5, 15.2);
  private readonly camTarget = new THREE.Vector3(0, 0.3, 0);
  private shakeIntensity = 0;
  /** Camera push-in toward a big moment (goal, save, post, perfect strike), decays to 0. */
  private punch = 0;
  private readonly punchFocus = new THREE.Vector2(0, 0);
  private leftGlowPulse = 0;
  private rightGlowPulse = 0;
  private appliedTheme: StadiumTheme = 'grass_jungle';
  private appliedSidesSwapped = false;
  private appliedGoalLeft = 1;
  private appliedGoalRight = 1;

  private readonly transition: ThemeTransitionState = {
    active: false,
    elapsed: 0,
    swapped: false,
    targetTheme: 'grass_jungle',
  };

  private readonly onResizeBound: () => void;

  constructor(host: HTMLElement, hooks: SceneRendererHooks = {}) {
    this.host = host;
    this.hooks = hooks;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(
      host.clientWidth || window.innerWidth,
      host.clientHeight || window.innerHeight,
    );
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(THEME_PALETTES.grass_jungle.skyHex);
    this.scene.fog = new THREE.Fog(
      THEME_PALETTES.grass_jungle.fogHex,
      THEME_PALETTES.grass_jungle.fogNear,
      THEME_PALETTES.grass_jungle.fogFar,
    );

    const aspect =
      (host.clientWidth || window.innerWidth) /
      Math.max(1, host.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.2, 120);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);

    this.hemiLight = new THREE.HemisphereLight(0xdceeff, 0x1a3022, 0.85);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfffaf0, 1.55);
    this.keyLight.position.set(10, 22, 13);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 4;
    this.keyLight.shadow.camera.far = 55;
    this.keyLight.shadow.camera.left = -16;
    this.keyLight.shadow.camera.right = 16;
    this.keyLight.shadow.camera.top = 12;
    this.keyLight.shadow.camera.bottom = -12;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x8bbdff, 0.55);
    this.rimLight.position.set(-14, 14, -12);
    this.scene.add(this.rimLight);

    this.pitch = buildPitchVisuals();
    this.scene.add(this.pitch.group);

    this.ambientLife = new AmbientLife();
    this.scene.add(this.ambientLife.root);

    this.mysticVisuals = new MysticVisuals();
    this.scene.add(this.mysticVisuals.root);

    this.ballVisual = new BallVisual();
    this.scene.add(this.ballVisual.group);

    this.extraBallVisual = new BallVisual();
    this.extraBallVisual.group.visible = false;
    this.scene.add(this.extraBallVisual.group);

    this.wildcardVisual = new WildcardVisual();
    this.scene.add(this.wildcardVisual.root);

    this.weatherVisuals = new WeatherVisuals();
    this.scene.add(this.weatherVisuals.root);

    // Base 4 players + pre-built hidden extra wildcard backup slots (blue-2, red-2)
    ROSTER.forEach((slot, idx) => {
      const pv = new PlayerVisual(slot.team, slot.jerseyNumber, false, 101 + idx * 97);
      this.playerVisuals.set(slot.id, pv);
      this.scene.add(pv.root);
    });
    for (const [idx, extra] of [
      { id: 'blue-2' as PlayerId, team: 'blue' as const },
      { id: 'red-2' as PlayerId, team: 'red' as const },
    ].entries()) {
      const pv = new PlayerVisual(extra.team, 99, true, 701 + idx * 131);
      pv.root.visible = false;
      this.playerVisuals.set(extra.id, pv);
      this.scene.add(pv.root);
    }

    for (const [idx, team] of (['blue', 'red'] as const).entries()) {
      const kv = new PlayerVisual(team, 1, false, 911 + idx * 173, true);
      kv.root.visible = false;
      this.keeperVisuals.set(team, kv);
      this.scene.add(kv.root);
    }

    this.applyThemeImmediate('grass_jungle');

    this.onResizeBound = () => this.handleResize();
    window.addEventListener('resize', this.onResizeBound);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResizeBound);
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.host) {
      this.host.removeChild(this.renderer.domElement);
    }
  }

  public randomizePlayerAppearances(matchSeed: number): void {
    let idx = 0;
    for (const pv of this.playerVisuals.values()) {
      idx += 1;
      pv.randomizeAppearance(matchSeed + idx * 7919);
    }
    for (const kv of this.keeperVisuals.values()) {
      idx += 1;
      kv.randomizeAppearance(matchSeed + idx * 7919);
    }
  }

  public applyThemeImmediate(theme: StadiumTheme): void {
    this.transition.active = false;
    this.hooks.onBlackoutOpacity?.(0);
    this.applyThemeVisuals(theme);
  }

  public startThemeTransition(targetTheme: StadiumTheme): void {
    this.transition.active = true;
    this.transition.elapsed = 0;
    this.transition.swapped = false;
    this.transition.targetTheme = targetTheme;
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.85);
  }

  private punchIn(amount: number, x: number, z: number): void {
    if (amount < this.punch) return;
    this.punch = amount;
    this.punchFocus.set(x, z);
  }

  public handleEvents(events: readonly MatchEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'goal') this.punchIn(1, ev.pos.x, ev.pos.z);
      else if (ev.type === 'keeper_save') this.punchIn(0.75, ev.pos.x, ev.pos.z);
      else if (ev.type === 'post_hit' && (ev.intensity ?? 0) > 0.35) this.punchIn(0.5, ev.pos.x, ev.pos.z);
      else if (ev.type === 'shot' && ev.perfect) this.punchIn(0.35, ev.pos.x, ev.pos.z);

      if (ev.type === 'goal') {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.55);
        if (ev.pos.x < 0) this.leftGlowPulse = 1.0;
        else this.rightGlowPulse = 1.0;
      } else if (ev.type === 'post_hit') {
        this.shakeIntensity = Math.max(
          this.shakeIntensity,
          0.28 * (ev.intensity ?? 0.8),
        );
      } else if (ev.type === 'shot' && (ev.intensity ?? 0) > 0.7) {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.16);
      } else if (ev.type === 'keeper_save') {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.22 * (ev.intensity ?? 0.7));
      } else if (ev.type === 'shield_push') {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.34);
      } else if (ev.type === 'wildcard_pickup') {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.32);
      } else if (ev.type === 'fireball_impact') {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.44);
      } else if (ev.type === 'lava_burn') {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.35);
      } else if (ev.type === 'ball_splash') {
        this.weatherVisuals.spawnBallBurst('splash', ev.pos.x, ev.pos.z);
      } else if (ev.type === 'ball_burn') {
        this.weatherVisuals.spawnBallBurst('burn', ev.pos.x, ev.pos.z);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.26);
      } else if (ev.type === 'weather_start') {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.45);
      } else if (ev.type === 'theme_shift' && ev.theme) {
        this.startThemeTransition(ev.theme);
      } else if (ev.type === 'kickoff') {
        this.ballVisual.resetTrail({ x: 0, y: 0.22, z: 0 });
      }
    }
  }

  public render(
    prevState: MatchState,
    currState: MatchState,
    alpha: number,
    frameDt: number,
  ): void {
    // Keep non-transition theme & side-colors synced
    if (!this.transition.active && currState.theme !== this.appliedTheme) {
      this.applyThemeVisuals(currState.theme);
    }
    if (currState.sidesSwapped !== this.appliedSidesSwapped) {
      this.appliedSidesSwapped = currState.sidesSwapped;
      this.pitch.setSidesSwapped(currState.sidesSwapped);
    }

    // Smoothly animate enlarged opponent goal posts (big_goal wildcard)
    const goalSmooth = 1 - Math.exp(-8 * frameDt);
    this.appliedGoalLeft += (currState.goalScale.left - this.appliedGoalLeft) * goalSmooth;
    this.appliedGoalRight += (currState.goalScale.right - this.appliedGoalRight) * goalSmooth;
    this.pitch.setGoalScale({
      left: this.appliedGoalLeft,
      right: this.appliedGoalRight,
    });

    // Step dramatic screen-shake + blackout theme transition
    this.updateThemeTransition(frameDt);

    // Snap interpolation if match teleported (kickoff/reset)
    const ballJump = Math.hypot(
      currState.ball.pos.x - prevState.ball.pos.x,
      currState.ball.pos.z - prevState.ball.pos.z,
    );
    const enteredKickoff =
      currState.phase === 'kickoff' && prevState.phase !== 'kickoff';
    const safeAlpha = ballJump > 3.5 || enteredKickoff ? 1 : alpha;
    if (ballJump > 3.5 || enteredKickoff) {
      this.ballVisual.resetTrail(currState.ball.pos);
    }

    // Sync primary ball, optional extra multi-ball, wildcard cards, and weather
    this.ballVisual.sync(prevState.ball, currState.ball, safeAlpha, frameDt);
    const extraCurr = currState.extraBalls[0];
    if (extraCurr) {
      const extraPrev = prevState.extraBalls[0] ?? extraCurr;
      const extraJump = Math.hypot(
        extraCurr.pos.x - extraPrev.pos.x,
        extraCurr.pos.z - extraPrev.pos.z,
      );
      const extraAlpha = extraJump > 3.5 || enteredKickoff ? 1 : safeAlpha;
      if (!this.extraBallVisual.group.visible || extraJump > 3.5) {
        this.extraBallVisual.resetTrail(extraCurr.pos);
      }
      this.extraBallVisual.group.visible = true;
      this.extraBallVisual.sync(extraPrev, extraCurr, extraAlpha, frameDt);
    } else {
      this.extraBallVisual.group.visible = false;
    }

    this.wildcardVisual.sync(currState.wildcardCards, currState.simTime);
    this.pitch.updateAmbient(frameDt, currState.simTime);
    this.ambientLife.update(frameDt);
    if (this.appliedTheme === 'mystic') {
      this.trailSources.length = 0;
      for (const p of currState.players) {
        const pv = this.playerVisuals.get(p.id);
        if (!pv) continue;
        this.trailSources.push({
          id: p.id,
          team: p.team,
          x: pv.root.position.x,
          z: pv.root.position.z,
          visible: pv.root.visible,
        });
      }
    }
    this.mysticVisuals.update(frameDt, this.trailSources, currState.simTime);

    const weatherOut = this.weatherVisuals.sync(
      currState.activeWeather,
      frameDt,
      currState.simTime,
    );
    if (weatherOut.earthquakeShake > 0) {
      this.shakeIntensity = Math.max(this.shakeIntensity, weatherOut.earthquakeShake);
    }
    this.hooks.onWeatherOverlay?.(
      weatherOut.acidRainOpacity,
      weatherOut.skyFogOpacity,
    );
    this.applyWeatherFog(weatherOut.fogOverride);

    // Compute pass targets & active player visuals
    const passTargets = new Set<PlayerId>();
    for (const tid of Object.values(currState.passTargetIds)) {
      if (tid) passTargets.add(tid);
    }

    const presentIds = new Set<PlayerId>();
    for (const currP of currState.players) {
      presentIds.add(currP.id);
      const prevP = prevState.players.find((p) => p.id === currP.id) ?? currP;
      const visual = this.playerVisuals.get(currP.id);
      if (!visual) continue;
      visual.root.visible = true;

      let humanSlot: HumanSlot | null = null;
      if (currState.activeHumanPlayers[0] === currP.id) humanSlot = 0;
      else if (currState.activeHumanPlayers[1] === currP.id) humanSlot = 1;

      const oppTeam = currP.team === 'blue' ? 'red' : 'blue';
      const auras: PlayerAuraFlags = {
        invincible: currState.activeWildcards.some(
          (e) => e.ability === 'invincible_shield' && e.playerId === currP.id,
        ),
        turbo: currState.activeWildcards.some(
          (e) => e.ability === 'turbo_speed' && e.team === currP.team,
        ),
        frozen: currState.activeWildcards.some(
          (e) => e.ability === 'freeze_opponents' && e.team === oppTeam,
        ),
        homingReady: currState.activeWildcards.some(
          (e) => e.ability === 'homing_shot' && e.team === currP.team,
        ),
        burning: (currP.burnTimer ?? 0) > 0,
      };

      visual.sync(
        prevP,
        currP,
        safeAlpha,
        passTargets.has(currP.id),
        humanSlot,
        currState.simTime,
        auras,
      );
    }

    // Hide despawned extra wildcard teammates cleanly
    for (const [id, vis] of this.playerVisuals.entries()) {
      if (!presentIds.has(id)) vis.root.visible = false;
    }

    // Auto goalkeepers
    for (const [team, kv] of this.keeperVisuals.entries()) {
      const currK = (currState.keepers ?? []).find((k) => k.team === team);
      if (!currK) {
        kv.root.visible = false;
        continue;
      }
      const prevK = (prevState.keepers ?? []).find((k) => k.team === team) ?? currK;
      const jump = Math.hypot(currK.pos.x - prevK.pos.x, currK.pos.z - prevK.pos.z);
      kv.root.visible = true;
      kv.syncKeeper(prevK, currK, jump > 3 ? 1 : safeAlpha, currState.simTime);
    }

    this.leftGlowPulse = Math.max(0, this.leftGlowPulse - frameDt * 0.9);
    this.rightGlowPulse = Math.max(0, this.rightGlowPulse - frameDt * 0.9);
    this.pitch.leftGoalGlow.opacity = 0.35 + this.leftGlowPulse * 0.65;
    this.pitch.rightGoalGlow.opacity = 0.35 + this.rightGlowPulse * 0.65;

    this.updateCamera(currState, frameDt);
    this.renderer.render(this.scene, this.camera);
  }

  private applyThemeVisuals(theme: StadiumTheme): void {
    this.appliedTheme = theme;
    const pal = THEME_PALETTES[theme];
    this.scene.background = new THREE.Color(pal.skyHex);
    this.scene.fog = new THREE.Fog(pal.fogHex, pal.fogNear, pal.fogFar);

    this.hemiLight.color.setHex(pal.hemiSkyHex);
    this.hemiLight.groundColor.setHex(pal.hemiGroundHex);
    this.hemiLight.intensity = pal.hemiIntensity;

    this.keyLight.color.setHex(pal.keyLightHex);
    this.keyLight.intensity = pal.keyLightIntensity;

    this.rimLight.color.setHex(pal.rimLightHex);
    this.rimLight.intensity = pal.rimLightIntensity;

    this.pitch.applyTheme(theme);
    this.ambientLife.setTheme(theme);
    this.mysticVisuals.setActive(theme === 'mystic');
    this.wildcardVisual.setRainbow(theme === 'mystic');
    this.ballVisual.applyTheme(theme);
    this.extraBallVisual.applyTheme(theme);
    for (const pv of this.playerVisuals.values()) {
      pv.applyTheme(theme);
    }
    for (const kv of this.keeperVisuals.values()) {
      kv.applyTheme(theme);
    }
  }

  private applyWeatherFog(
    override: { color: number; near: number; far: number } | null,
  ): void {
    const fog = this.scene.fog as THREE.Fog | null;
    if (!fog) return;
    if (override) {
      fog.color.setHex(override.color);
      fog.near = override.near;
      fog.far = override.far;
    } else {
      const pal = THEME_PALETTES[this.appliedTheme];
      fog.color.setHex(pal.fogHex);
      fog.near = pal.fogNear;
      fog.far = pal.fogFar;
    }
  }

  private updateThemeTransition(dt: number): void {
    if (!this.transition.active) return;

    this.transition.elapsed += dt;
    const t = this.transition.elapsed;

    if (t < TRANSITION_SHAKE_IN) {
      const p = t / TRANSITION_SHAKE_IN;
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.45 + p * 0.65);
      // Accelerate quickly into pitch black
      this.hooks.onBlackoutOpacity?.(Math.min(1, p * p));
    } else if (t < TRANSITION_SHAKE_IN + TRANSITION_BLACK_HOLD) {
      this.hooks.onBlackoutOpacity?.(1);
      if (!this.transition.swapped) {
        this.transition.swapped = true;
        this.applyThemeVisuals(this.transition.targetTheme);
        this.hooks.onThemeSwapped?.(this.transition.targetTheme);
      }
    } else if (t < TRANSITION_TOTAL) {
      const p =
        (t - TRANSITION_SHAKE_IN - TRANSITION_BLACK_HOLD) / TRANSITION_FADE_OUT;
      this.hooks.onBlackoutOpacity?.(Math.max(0, 1 - p));
    } else {
      this.transition.active = false;
      this.hooks.onBlackoutOpacity?.(0);
    }
  }

  private updateCamera(state: MatchState, dt: number): void {
    let focusX = state.ball.pos.x;
    let focusZ = state.ball.pos.z;
    let multiZoomY = 0;
    let multiZoomZ = 0;
    let panWeightX = 0.52;
    let camWeightX = 0.44;
    let panWeightZ = 0.32;

    if (state.extraBalls.length > 0) {
      // Frame all live balls together: track midpoint when close, pan out to whole pitch when far apart
      const balls = [state.ball, ...state.extraBalls];
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const b of balls) {
        if (b.pos.x < minX) minX = b.pos.x;
        if (b.pos.x > maxX) maxX = b.pos.x;
        if (b.pos.z < minZ) minZ = b.pos.z;
        if (b.pos.z > maxZ) maxZ = b.pos.z;
      }
      focusX = (minX + maxX) * 0.5;
      focusZ = (minZ + maxZ) * 0.5;

      const spreadX = maxX - minX;
      const spreadZ = maxZ - minZ;
      const spread = Math.hypot(spreadX, spreadZ * 1.35);

      // 0 when balls are together (< 4m), ramps smoothly to 1 when separated across pitch (>= 14m)
      const wideFactor = Math.max(0, Math.min(1, (spread - 4.0) / 10.5));
      multiZoomY = wideFactor * 6.8;
      multiZoomZ = wideFactor * 8.2;

      // Gradually center the camera on the full pitch as balls separate far apart
      panWeightX = 0.52 * (1 - wideFactor * 0.78);
      camWeightX = 0.44 * (1 - wideFactor * 0.85);
      panWeightZ = 0.32 * (1 - wideFactor * 0.7);
    }

    const nearGoalFactor =
      state.extraBalls.length > 0 ? 0 : Math.min(1, Math.abs(focusX) / 11);
    const goalZoom = state.phase === 'goal_scored' ? -2.2 : -nearGoalFactor * 0.9;

    let desiredTargetX = focusX * panWeightX;
    let desiredTargetZ = focusZ * panWeightZ;
    let desiredCamX = focusX * camWeightX;
    let desiredCamY = 13.8 + goalZoom * 0.65 + multiZoomY;
    let desiredCamZ = 14.8 + focusZ * 0.25 + goalZoom * 0.75 + multiZoomZ;

    // Big-moment push-in: lean toward the action and drop the camera closer.
    if (this.punch > 0.001) {
      const p = this.punch * this.punch * (3 - 2 * this.punch);
      desiredTargetX += (this.punchFocus.x * 0.85 - desiredTargetX) * p * 0.55;
      desiredTargetZ += (this.punchFocus.y * 0.6 - desiredTargetZ) * p * 0.45;
      desiredCamX += (this.punchFocus.x * 0.7 - desiredCamX) * p * 0.4;
      desiredCamY -= p * 2.6;
      desiredCamZ -= p * 3.0;
      this.punch = Math.max(0, this.punch - dt * 0.85);
    }

    const smooth = 1 - Math.exp(-4.8 * dt);
    this.camTarget.x += (desiredTargetX - this.camTarget.x) * smooth;
    this.camTarget.y += (0.35 - this.camTarget.y) * smooth;
    this.camTarget.z += (desiredTargetZ - this.camTarget.z) * smooth;

    this.camPos.x += (desiredCamX - this.camPos.x) * smooth;
    this.camPos.y += (desiredCamY - this.camPos.y) * smooth;
    this.camPos.z += (desiredCamZ - this.camPos.z) * smooth;

    let shakeX = 0;
    let shakeY = 0;
    let shakeZ = 0;
    let shakeRoll = 0;
    if (this.shakeIntensity > 0.005) {
      shakeX = (Math.random() * 2 - 1) * this.shakeIntensity;
      shakeY = (Math.random() * 2 - 1) * this.shakeIntensity * 0.85;
      shakeZ = (Math.random() * 2 - 1) * this.shakeIntensity * 0.55;
      shakeRoll = (Math.random() * 2 - 1) * Math.min(0.045, this.shakeIntensity * 0.026);
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.45);
    }

    this.camera.position.set(
      this.camPos.x + shakeX,
      this.camPos.y + shakeY,
      this.camPos.z + shakeZ,
    );
    this.camera.lookAt(this.camTarget);
    if (shakeRoll !== 0) {
      this.camera.rotation.z += shakeRoll;
    }
  }

  private handleResize(): void {
    const w = this.host.clientWidth || window.innerWidth;
    const h = Math.max(1, this.host.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
