import * as THREE from 'three';
import type { WildcardCardKind, WildcardPickup } from '../sim/types.ts';

function createCardFaceTexture(kind: WildcardCardKind | 'rainbow'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 192, 256);
  if (kind === 'rainbow') {
    ['#ff4d6d', '#ffb347', '#ffe066', '#5cff8f', '#4dd8ff', '#8b6dff', '#ff6bd6'].forEach((c, i, all) =>
      grad.addColorStop(i / (all.length - 1), c),
    );
  } else if (kind === 'weather') {
    grad.addColorStop(0, '#38d9f5');
    grad.addColorStop(0.5, '#8b5cf6');
    grad.addColorStop(1, '#ec4899');
  } else {
    grad.addColorStop(0, '#ffe066');
    grad.addColorStop(0.5, '#ff8e3c');
    grad.addColorStop(1, '#d946ef');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 192, 256);

  ctx.fillStyle = kind === 'weather' ? '#0c162b' : '#121829';
  ctx.beginPath();
  ctx.roundRect(14, 14, 164, 228, 16);
  ctx.fill();

  const accent = kind === 'weather' ? '#5eead4' : kind === 'rainbow' ? '#ffffff' : '#ffe066';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.stroke();

  if (kind === 'weather') {
    // Bold lightning bolt emblem
    ctx.fillStyle = '#5eead4';
    ctx.beginPath();
    ctx.moveTo(114, 42);
    ctx.lineTo(58, 128);
    ctx.lineTo(98, 128);
    ctx.lineTo(78, 188);
    ctx.lineTo(138, 104);
    ctx.lineTo(98, 104);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'rainbow') {
    const qGrad = ctx.createLinearGradient(40, 50, 150, 190);
    ['#ff4d6d', '#ffe066', '#5cff8f', '#4dd8ff', '#c58bff'].forEach((c, i, all) => qGrad.addColorStop(i / (all.length - 1), c));
    ctx.fillStyle = qGrad;
    ctx.font = '900 132px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 96, 124);
  } else {
    ctx.fillStyle = '#ffe066';
    ctx.font = '900 132px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 96, 124);
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(kind === 'weather' ? 'WEATHER' : 'WILDCARD', 96, 214);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface CardSlotVisual {
  group: THREE.Group;
  cardMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  beamMesh: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  /** Which material set the slot currently shows ('rainbow' = gold card in the Mystic stadium). */
  look: WildcardCardKind | 'rainbow';
}

const MAX_POOL = 5;

/**
 * Pool of spinning 3D Gold Wildcard (?) and Weather (⚡) pickup cards.
 */
export class WildcardVisual {
  public readonly root = new THREE.Group();
  private readonly goldMats: THREE.Material[];
  private readonly weatherMats: THREE.Material[];
  private readonly rainbowMats: THREE.Material[];
  private readonly rainbowEdge: THREE.MeshStandardMaterial;
  private rainbow = false;
  private readonly pool: CardSlotVisual[] = [];

  constructor() {
    const goldEdge = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xff9f1c,
      emissiveIntensity: 0.7,
      roughness: 0.25,
      metalness: 0.7,
    });
    const goldFace = new THREE.MeshStandardMaterial({
      map: createCardFaceTexture('gold'),
      emissive: 0xffc857,
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.35,
    });
    this.goldMats = [goldEdge, goldEdge, goldEdge, goldEdge, goldFace, goldFace];

    const weatherEdge = new THREE.MeshStandardMaterial({
      color: 0x38d9f5,
      emissive: 0x8b5cf6,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.75,
    });
    const weatherFace = new THREE.MeshStandardMaterial({
      map: createCardFaceTexture('weather'),
      emissive: 0x38d9f5,
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.4,
    });
    this.weatherMats = [
      weatherEdge,
      weatherEdge,
      weatherEdge,
      weatherEdge,
      weatherFace,
      weatherFace,
    ];

    this.rainbowEdge = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xff66cc,
      emissiveIntensity: 1.0,
      roughness: 0.2,
      metalness: 0.6,
    });
    const rainbowTex = createCardFaceTexture('rainbow');
    const rainbowFace = new THREE.MeshStandardMaterial({
      map: rainbowTex,
      emissiveMap: rainbowTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.3,
    });
    const re = this.rainbowEdge;
    this.rainbowMats = [re, re, re, re, rainbowFace, rainbowFace];

    const cardGeo = new THREE.BoxGeometry(0.68, 0.94, 0.08);
    const ringGeo = new THREE.RingGeometry(0.68, 0.96, 32);
    const beamGeo = new THREE.CylinderGeometry(0.32, 0.52, 4.4, 16, 1, true);

    for (let i = 0; i < MAX_POOL; i += 1) {
      const group = new THREE.Group();
      const cardMesh = new THREE.Mesh(cardGeo, this.goldMats);
      cardMesh.castShadow = true;
      cardMesh.position.y = 1.05;
      group.add(cardMesh);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.03;
      group.add(ringMesh);

      const beamMat = new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beamMesh = new THREE.Mesh(beamGeo, beamMat);
      beamMesh.position.y = 2.2;
      group.add(beamMesh);

      group.visible = false;
      this.root.add(group);
      this.pool.push({
        group,
        cardMesh,
        ringMesh,
        ringMat,
        beamMesh,
        beamMat,
        look: 'gold',
      });
    }
  }

  /** In the Mystic stadium gold wildcards glow rainbow instead of yellow. */
  public setRainbow(on: boolean): void {
    this.rainbow = on;
  }

  public sync(cards: readonly WildcardPickup[], simTime: number): void {
    if (this.rainbow) this.rainbowEdge.emissive.setHSL((simTime * 0.35) % 1, 1, 0.5);
    for (let i = 0; i < this.pool.length; i += 1) {
      const slot = this.pool[i]!;
      const card = cards[i];
      if (!card) {
        slot.group.visible = false;
        continue;
      }

      slot.group.visible = true;
      slot.group.position.set(card.pos.x, 0, card.pos.z);

      const look = card.kind === 'gold' && this.rainbow ? 'rainbow' : card.kind;
      if (slot.look !== look) {
        slot.look = look;
        slot.cardMesh.material =
          look === 'weather' ? this.weatherMats : look === 'rainbow' ? this.rainbowMats : this.goldMats;
        const hex = look === 'weather' ? 0x5eead4 : 0xffe066;
        const beamHex = look === 'weather' ? 0x8b5cf6 : 0xffd166;
        slot.ringMat.color.setHex(hex);
        slot.beamMat.color.setHex(beamHex);
        slot.beamMat.opacity = look === 'rainbow' ? 0.32 : 0.2;
      }
      if (look === 'rainbow') {
        // Hue cycles around the ring and beam; each card is offset a little.
        const hue = (simTime * 0.35 + card.id * 0.17) % 1;
        // Lightness 0.5 keeps full saturation (HSL here is in linear space).
        slot.ringMat.color.setHSL(hue, 1, 0.5);
        slot.beamMat.color.setHSL((hue + 0.15) % 1, 1, 0.5);
      }

      const phase = card.id * 1.3;
      slot.cardMesh.rotation.y = simTime * 2.7 + phase;
      slot.cardMesh.rotation.z = Math.sin(simTime * 3.4 + phase) * 0.14;
      slot.cardMesh.position.y = 1.05 + Math.sin(simTime * 4.2 + phase) * 0.18;

      const pulse = 1 + Math.sin(simTime * 6.5 + phase) * 0.12;
      slot.ringMesh.scale.set(pulse, pulse, 1);
      slot.ringMesh.rotation.z = -simTime * 1.4;
      slot.beamMesh.rotation.y = simTime * 0.9;
    }
  }
}
