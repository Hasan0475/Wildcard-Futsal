import * as THREE from 'three';
import { BALL } from '../sim/constants.ts';
import type { BallState, StadiumTheme } from '../sim/types.ts';
import { createThemeBallTexture } from './StadiumThemes.ts';

const TRAIL_POINTS = 14;

export class BallVisual {
  public readonly group = new THREE.Group();
  private readonly sphere: THREE.Mesh;
  private readonly sphereMat: THREE.MeshStandardMaterial;
  private readonly themeTextures: Record<StadiumTheme, THREE.CanvasTexture>;
  private readonly shadow: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly trailMeshes: THREE.Mesh[] = [];
  private readonly trailHistory: THREE.Vector3[] = [];
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpAxis = new THREE.Vector3();

  constructor() {
    this.themeTextures = {
      grass_jungle: createThemeBallTexture('grass_jungle'),
      fire_volcano: createThemeBallTexture('fire_volcano'),
      ice_water: createThemeBallTexture('ice_water'),
      earth_ground: createThemeBallTexture('earth_ground'),
      sky_cloud: createThemeBallTexture('sky_cloud'),
      mystic: createThemeBallTexture('mystic'),
    };

    this.sphereMat = new THREE.MeshStandardMaterial({
      map: this.themeTextures.grass_jungle,
      roughness: 0.36,
      metalness: 0.08,
    });
    this.sphere = new THREE.Mesh(
      new THREE.SphereGeometry(BALL.RADIUS, 24, 18),
      this.sphereMat,
    );
    this.sphere.castShadow = true;
    this.group.add(this.sphere);

    this.shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(BALL.RADIUS * 1.18, 20),
      this.shadowMat,
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.017;
    this.group.add(this.shadow);

    const trailGeo = new THREE.SphereGeometry(BALL.RADIUS * 0.68, 10, 8);
    for (let i = 0; i < TRAIL_POINTS; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe082,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const m = new THREE.Mesh(trailGeo, mat);
      m.visible = false;
      this.trailMeshes.push(m);
      this.trailHistory.push(new THREE.Vector3(0, BALL.RADIUS, 0));
      this.group.add(m);
    }
  }

  public applyTheme(theme: StadiumTheme): void {
    this.sphereMat.map = this.themeTextures[theme];
    // Volcano balls smoulder; on the black Mystic pitch the ball glows softly so it stays easy to track.
    this.sphereMat.emissive.setHex(theme === 'fire_volcano' ? 0x551800 : theme === 'mystic' ? 0x6a55c8 : 0x000000);
    this.sphereMat.emissiveIntensity = theme === 'fire_volcano' ? 0.38 : theme === 'mystic' ? 0.55 : 0;
    this.sphereMat.needsUpdate = true;
  }

  public resetTrail(pos: { x: number; y: number; z: number }): void {
    for (let i = 0; i < TRAIL_POINTS; i += 1) {
      this.trailHistory[i].set(pos.x, pos.y, pos.z);
      this.trailMeshes[i].visible = false;
    }
  }

  public sync(
    prev: BallState,
    curr: BallState,
    alpha: number,
    frameDt: number,
  ): void {
    const x = prev.pos.x + (curr.pos.x - prev.pos.x) * alpha;
    const y = prev.pos.y + (curr.pos.y - prev.pos.y) * alpha;
    const z = prev.pos.z + (curr.pos.z - prev.pos.z) * alpha;

    this.sphere.position.set(x, y, z);

    this.shadow.position.set(x, 0.017, z);
    const heightAboveGround = Math.max(0, y - BALL.RADIUS);
    const scale = Math.max(0.45, 1 - heightAboveGround * 0.22);
    this.shadow.scale.set(scale, scale, 1);
    this.shadowMat.opacity = Math.max(0.14, 0.44 - heightAboveGround * 0.12);

    // Visual roll rotation driven by spin
    let wx = -curr.spin.x;
    let wy = curr.spin.y;
    let wz = -curr.spin.z;
    const spinMag = Math.hypot(wx, wy, wz);
    if (spinMag < 0.05 && curr.speed > 0.15) {
      wx = curr.vel.z / BALL.RADIUS;
      wz = -curr.vel.x / BALL.RADIUS;
    }
    const omega = Math.hypot(wx, wy, wz);
    if (omega > 0.01) {
      this.tmpAxis.set(wx / omega, wy / omega, wz / omega);
      this.tmpQuat.setFromAxisAngle(this.tmpAxis, omega * frameDt);
      this.sphere.quaternion.premultiply(this.tmpQuat);
    }

    for (let i = TRAIL_POINTS - 1; i > 0; i -= 1) {
      this.trailHistory[i].copy(this.trailHistory[i - 1]);
    }
    this.trailHistory[0].set(x, y, z);

    const isHoming = Boolean(curr.homingTeam);
    const isMega = Boolean(curr.megaPower);
    const showTrail =
      (curr.speed > 14.0 || isHoming || isMega) && curr.ownerId === null;

    const trailHex = isHoming ? 0xff4df0 : isMega ? 0xff6b35 : 0xffe082;
    const baseOpacity = isHoming ? 0.55 : isMega ? 0.42 : 0.26;

    for (let i = 0; i < TRAIL_POINTS; i += 1) {
      const mesh = this.trailMeshes[i];
      if (!showTrail) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.copy(this.trailHistory[i]);
      const t = 1 - i / TRAIL_POINTS;
      const s = (isHoming ? 0.55 : 0.35) + t * 0.7;
      mesh.scale.setScalar(s);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(trailHex);
      mat.opacity = t * baseOpacity;
    }
  }
}
