import * as THREE from 'three';
import type { AssetManager } from '../assets/AssetManager';
import { CASTLE_CENTER_X, FORK_HALF_SPAN_Z, SLINGSHOT_ANCHOR, SLINGSHOT_POS } from './types';

export interface SlingshotCallbacks {
  onDragStart: () => void;
  onDragStretch: (ratio: number) => void;
  onLaunch: (velocity: THREE.Vector3) => void;
  onDragCancel: () => void;
}

const MAX_PULL = 3.8;
const LAUNCH_SPEED_SCALE = 8.4; // max ~31.9 m/s -> easily spans 23m to castle
const MAX_YAW_RAD = THREE.MathUtils.degToRad(22);

export class Slingshot {
  readonly group = new THREE.Group();
  readonly pouch: THREE.Group;
  private readonly bandLeft: THREE.Mesh;
  private readonly bandRight: THREE.Mesh;
  private readonly forkLeftWorld = new THREE.Vector3(
    SLINGSHOT_ANCHOR.x,
    SLINGSHOT_ANCHOR.y,
    SLINGSHOT_ANCHOR.z - FORK_HALF_SPAN_Z,
  );
  private readonly forkRightWorld = new THREE.Vector3(
    SLINGSHOT_ANCHOR.x,
    SLINGSHOT_ANCHOR.y,
    SLINGSHOT_ANCHOR.z + FORK_HALF_SPAN_Z,
  );
  private readonly anchor = new THREE.Vector3(
    SLINGSHOT_ANCHOR.x,
    SLINGSHOT_ANCHOR.y,
    SLINGSHOT_ANCHOR.z,
  );

  // Aim trajectory dots + landing ring
  private readonly aimDots: THREE.Mesh[] = [];
  private readonly targetRing: THREE.Mesh;

  private readonly bandMat = new THREE.MeshStandardMaterial({
    color: 0x3b1f10,
    roughness: 0.72,
    metalness: 0.05,
  });

  // Interaction state
  private isDragging = false;
  private enabled = false;
  private pullOffset = new THREE.Vector3();
  private yawRad = 0; // lateral Z aim angle controlled by A/D, ArrowLeft/Right, or slider
  private lastStretchAudio = 0;
  private dragStartX = 0;
  private dragStartY = 0;
  private currentBird: THREE.Object3D | null = null;
  private birdRadius = 0.55;

  private readonly domElement: HTMLElement;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly gravityY: number;
  private readonly callbacks: SlingshotCallbacks;
  private readonly raycaster = new THREE.Raycaster();
  private readonly tmpVec = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    assets: AssetManager,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    gravityY: number,
    callbacks: SlingshotCallbacks,
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.gravityY = gravityY;
    this.callbacks = callbacks;

    // Blender slingshot model
    const slingModel = assets.clone('slingshot');
    slingModel.position.set(SLINGSHOT_POS.x, SLINGSHOT_POS.y, SLINGSHOT_POS.z);
    this.group.add(slingModel);

    // Pouch model
    this.pouch = assets.clone('slingshot_pouch');
    this.pouch.position.copy(this.anchor);
    this.group.add(this.pouch);

    // Elastic rubber bands
    const bandGeo = new THREE.CylinderGeometry(0.068, 0.068, 1, 10);
    this.bandLeft = new THREE.Mesh(bandGeo, this.bandMat);
    this.bandRight = new THREE.Mesh(bandGeo, this.bandMat);
    this.bandLeft.castShadow = true;
    this.bandRight.castShadow = true;
    this.group.add(this.bandLeft, this.bandRight);

    // Glowing aim arc dots
    const dotGeo = new THREE.SphereGeometry(0.16, 12, 10);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i < 12 ? 0xffffff : 0xffe082,
        transparent: true,
        opacity: Math.max(0.22, 1 - i * 0.045),
      });
      const dot = new THREE.Mesh(dotGeo, mat);
      dot.visible = false;
      this.group.add(dot);
      this.aimDots.push(dot);
    }

    // Castle-plane target ring on the ground
    const ringGeo = new THREE.RingGeometry(0.45, 0.72, 28);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd54f,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.targetRing = new THREE.Mesh(ringGeo, ringMat);
    this.targetRing.rotation.x = -Math.PI / 2;
    this.targetRing.visible = false;
    this.group.add(this.targetRing);

    scene.add(this.group);
    this.updateBandsAndPouch(this.anchor);
    this.bindEvents();
  }

  getAnchor(): THREE.Vector3 {
    return this.anchor.clone();
  }

  getYawDeg(): number {
    return Math.round(THREE.MathUtils.radToDeg(this.yawRad));
  }

  setYawDeg(deg: number): void {
    this.yawRad = THREE.MathUtils.clamp(
      THREE.MathUtils.degToRad(deg),
      -MAX_YAW_RAD,
      MAX_YAW_RAD,
    );
    if (this.isDragging) {
      this.applyVisualPull();
    }
  }

  nudgeYaw(deltaDeg: number): void {
    this.setYawDeg(this.getYawDeg() + deltaDeg);
  }

  attachBird(birdMesh: THREE.Object3D | null, radius: number): void {
    this.currentBird = birdMesh;
    this.birdRadius = radius;
    this.pullOffset.set(0, 0, 0);
    this.isDragging = false;
    if (birdMesh) {
      birdMesh.position.copy(this.anchor);
      birdMesh.rotation.set(0, -this.yawRad, 0);
    }
    this.updateBandsAndPouch(this.anchor);
    this.hideAimArc();
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
    if (!value && this.isDragging) {
      this.isDragging = false;
      this.hideAimArc();
      this.updateBandsAndPouch(this.anchor);
    }
  }

  isAiming(): boolean {
    return this.isDragging;
  }

  private getLaunchVelocity(): THREE.Vector3 {
    // Pull vector is negative X (pulled back), negative Y (pulled down)
    const dir = this.pullOffset.clone().negate();
    const vel = dir.multiplyScalar(LAUNCH_SPEED_SCALE);
    // Rotate horizontally by yawRad to aim left/right (Z) across the 3D fortress
    const cos = Math.cos(this.yawRad);
    const sin = Math.sin(this.yawRad);
    const vx = vel.x * cos - vel.z * sin;
    const vz = vel.x * sin + vel.z * cos;
    vel.x = vx;
    vel.z = vz;
    return vel;
  }

  private updateBandsAndPouch(pouchPos: THREE.Vector3): void {
    // Place pouch slightly behind bird center along pull direction
    this.pouch.position.copy(pouchPos);
    const towardFork = this.anchor.clone().sub(pouchPos);
    if (towardFork.lengthSq() > 0.001) {
      towardFork.normalize();
      this.pouch.position.addScaledVector(towardFork, -this.birdRadius * 0.52);
      this.pouch.rotation.y = Math.atan2(-towardFork.z, towardFork.x);
    } else {
      this.pouch.rotation.y = -this.yawRad;
    }

    const dist = pouchPos.distanceTo(this.anchor);
    const thickness = THREE.MathUtils.clamp(1.0 - dist * 0.1, 0.52, 1.0);

    const placeBand = (mesh: THREE.Mesh, from: THREE.Vector3, sideSign: number) => {
      const target = this.pouch.position
        .clone()
        .add(new THREE.Vector3(0, 0, sideSign * 0.28).applyAxisAngle(this.upVec, -this.yawRad));
      const seg = target.clone().sub(from);
      const len = Math.max(0.05, seg.length());
      mesh.position.copy(from).addScaledVector(seg, 0.5);
      mesh.scale.set(thickness, len, thickness);
      mesh.quaternion.setFromUnitVectors(this.upVec, seg.normalize());
    };

    placeBand(this.bandLeft, this.forkLeftWorld, -1);
    placeBand(this.bandRight, this.forkRightWorld, 1);
  }

  private applyVisualPull(): void {
    const rotatedPull = this.pullOffset.clone().applyAxisAngle(this.upVec, -this.yawRad);
    const worldBirdPos = this.anchor.clone().add(rotatedPull);
    if (this.currentBird) {
      this.currentBird.position.copy(worldBirdPos);
      const vel = this.getLaunchVelocity();
      if (vel.lengthSq() > 0.2) {
        this.currentBird.rotation.y = Math.atan2(-vel.z, vel.x);
        this.currentBird.rotation.z = THREE.MathUtils.clamp(vel.y * 0.025, -0.35, 0.55);
      }
    }
    this.updateBandsAndPouch(worldBirdPos);
    this.updateAimArc(worldBirdPos, this.getLaunchVelocity());
  }

  private updateAimArc(start: THREE.Vector3, vel: THREE.Vector3): void {
    if (this.pullOffset.length() < 0.35) {
      this.hideAimArc();
      return;
    }

    const dtStep = 0.085;
    let landingX = CASTLE_CENTER_X;
    let landingZ = 0;

    for (let i = 0; i < this.aimDots.length; i++) {
      const t = (i + 1) * dtStep;
      const px = start.x + vel.x * t;
      const py = start.y + vel.y * t + 0.5 * this.gravityY * t * t;
      const pz = start.z + vel.z * t;
      const dot = this.aimDots[i];
      if (py < 0.12) {
        dot.visible = false;
      } else {
        dot.visible = true;
        dot.position.set(px, py, pz);
        const pulse = 0.85 + 0.25 * (1 - i / this.aimDots.length);
        dot.scale.setScalar(pulse);
      }
    }

    // Solve ground intersection for target ring
    const a = 0.5 * this.gravityY;
    const b = vel.y;
    const c = start.y - 0.1;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const tHit = (-b - Math.sqrt(disc)) / (2 * a);
      if (tHit > 0) {
        landingX = start.x + vel.x * tHit;
        landingZ = start.z + vel.z * tHit;
        this.targetRing.position.set(landingX, 0.08, landingZ);
        this.targetRing.visible = true;
      }
    }
  }

  private hideAimArc(): void {
    for (const d of this.aimDots) d.visible = false;
    this.targetRing.visible = false;
  }

  private isPointerNearSlingshot(clientX: number, clientY: number): boolean {
    const rect = this.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    // Generous hit sphere around slingshot anchor so grabbing the bird feels effortless
    const grabSphere = new THREE.Sphere(this.anchor, 3.6);
    if (this.raycaster.ray.intersectsSphere(grabSphere)) {
      return true;
    }

    // Also allow grabbing near the projected screen position of the bird
    this.tmpVec.copy(this.anchor).project(this.camera);
    const sx = (this.tmpVec.x * 0.5 + 0.5) * rect.width + rect.left;
    const sy = (-this.tmpVec.y * 0.5 + 0.5) * rect.height + rect.top;
    return Math.hypot(clientX - sx, clientY - sy) < 115;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (!this.enabled || !this.currentBird || e.button !== 0) return;
    if (!this.isPointerNearSlingshot(e.clientX, e.clientY)) return;

    this.isDragging = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.pullOffset.set(0, 0, 0);
    this.domElement.setPointerCapture(e.pointerId);
    this.callbacks.onDragStart();
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.dragStartX;
    const dy = e.clientY - this.dragStartY;

    // Classic Angry Birds intuitive pull: drag LEFT/BACK & DOWN to fire RIGHT/FORWARD & UP
    const pullX = THREE.MathUtils.clamp(dx * 0.024, -MAX_PULL, 0.25);
    const pullY = THREE.MathUtils.clamp(-dy * 0.022, -2.6, 1.35);

    this.pullOffset.set(pullX, pullY, 0);
    const len = this.pullOffset.length();
    if (len > MAX_PULL) {
      this.pullOffset.multiplyScalar(MAX_PULL / len);
    }

    const ratio = this.pullOffset.length() / MAX_PULL;
    if (Math.abs(ratio - this.lastStretchAudio) > 0.14) {
      this.lastStretchAudio = ratio;
      this.callbacks.onDragStretch(ratio);
    }

    this.applyVisualPull();
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    this.isDragging = false;
    if (this.domElement.hasPointerCapture(e.pointerId)) {
      this.domElement.releasePointerCapture(e.pointerId);
    }
    this.hideAimArc();

    const pullMag = this.pullOffset.length();
    if (pullMag >= 0.45 && this.pullOffset.x < -0.18) {
      const vel = this.getLaunchVelocity();
      this.pullOffset.set(0, 0, 0);
      this.updateBandsAndPouch(this.anchor);
      this.callbacks.onLaunch(vel);
    } else {
      // Snap gently back
      this.pullOffset.set(0, 0, 0);
      if (this.currentBird) {
        this.currentBird.position.copy(this.anchor);
      }
      this.updateBandsAndPouch(this.anchor);
      this.callbacks.onDragCancel();
    }
  };

  private bindEvents(): void {
    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
  }

  /** Smoothly animate rubber band back to resting anchor when idle */
  update(): void {
    if (!this.isDragging && !this.currentBird) {
      this.updateBandsAndPouch(this.anchor);
    }
    if (this.targetRing.visible) {
      const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.12;
      this.targetRing.scale.setScalar(pulse);
    }
  }

  dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
  }
}
