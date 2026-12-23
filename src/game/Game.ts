import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { AssetManager, type ModelName } from '../assets/AssetManager';
import { SoundEngine } from '../audio/SoundEngine';
import { DebrisSystem } from '../vfx/DebrisSystem';
import { Environment } from './Environment';
import { PhysicsWorld } from './PhysicsWorld';
import { Slingshot } from './Slingshot';
import { LEVELS } from './levels';
import {
  BIRD_STATS,
  BLOCK_SIZES,
  BLOCK_STATS,
  CASTLE_CENTER_X,
  PIG_STATS,
  SLINGSHOT_ANCHOR,
  type BirdType,
  type BlockMaterialType,
  type CameraPreset,
  type GameState,
  type LevelSpec,
  type PigType,
} from './types';

interface BlockEntity {
  id: number;
  material: BlockMaterialType;
  mesh: THREE.Group;
  body: CANNON.Body;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  damagedOnce: boolean;
  lastHitSound: number;
}

interface PigEntity {
  id: number;
  type: PigType;
  mesh: THREE.Group;
  helmetMesh: THREE.Object3D | null;
  helmetDropped: boolean;
  body: CANNON.Body;
  hp: number;
  maxHp: number;
  alive: boolean;
  bobPhase: number;
}

interface BirdEntity {
  type: BirdType;
  mesh: THREE.Group;
  body: CANNON.Body | null;
  active: boolean;
  skillUsed: boolean;
  hitOnce: boolean;
  bombFuseTimer: number; // > 0 counts down to auto-detonate
  queueIndex: number;
  hopPhase: number;
}

export interface HudSnapshot {
  state: GameState;
  level: LevelSpec;
  levelCount: number;
  score: number;
  stars: number;
  pigsLeft: number;
  pigsTotal: number;
  birdsRemaining: BirdType[];
  currentBird: BirdType | null;
  yawDeg: number;
  cameraPreset: CameraPreset;
  muted: boolean;
  canTriggerSkill: boolean;
}

export interface GameCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onFloatingText: (screenX: number, screenY: number, text: string, color: string, size?: 'sm' | 'md' | 'lg') => void;
  onLoadProgress: (loaded: number, total: number, current: string) => void;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  slingshot: {
    pos: new THREE.Vector3(-8.8, 8.8, 25.0),
    target: new THREE.Vector3(-0.4, 3.0, 0.0),
  },
  overview: {
    pos: new THREE.Vector3(0.5, 20.5, 30.0),
    target: new THREE.Vector3(0.0, 2.2, 0.0),
  },
  castle: {
    pos: new THREE.Vector3(CASTLE_CENTER_X + 0.5, 6.4, 19.6),
    target: new THREE.Vector3(CASTLE_CENTER_X, 4.3, 0.0),
  },
};

export class AngryBirdsGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly assets = new AssetManager();
  private readonly sound = new SoundEngine();
  private readonly physics = new PhysicsWorld();
  private readonly callbacks: GameCallbacks;

  private environment: Environment | null = null;
  private debris: DebrisSystem | null = null;
  private slingshot: Slingshot | null = null;

  private state: GameState = 'LOADING';
  private levelIndex = 0;
  private score = 0;
  private blocks: BlockEntity[] = [];
  private pigs: PigEntity[] = [];
  private queueBirds: BirdEntity[] = [];
  private launchedBirds: BirdEntity[] = [];
  private activeBird: BirdEntity | null = null;
  private nextEntityId = 1;

  private hasFiredAnyBird = false;
  private levelGraceTimer = 0;
  private flightTimer = 0;
  private settleTimer = 0;
  private trailTimer = 0;
  private shakeIntensity = 0;
  private lastCollisionBlockMap = new WeakMap<CANNON.Body, BlockEntity>();
  private lastCollisionPigMap = new WeakMap<CANNON.Body, PigEntity>();
  private pendingExplosions: Array<{ pos: THREE.Vector3; radius: number; strength: number; delay: number }> = [];

  private cameraPreset: CameraPreset = 'slingshot';
  private camGoalPos = CAMERA_PRESETS.slingshot.pos.clone();
  private camGoalTarget = CAMERA_PRESETS.slingshot.target.clone();
  private autoCameraActive = false;
  private userOrbiting = false;

  private keys = new Set<string>();
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private lastHudEmit = 0;

  constructor(container: HTMLElement, callbacks: GameCallbacks) {
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      46,
      container.clientWidth / container.clientHeight,
      0.2,
      450,
    );
    this.camera.position.copy(CAMERA_PRESETS.slingshot.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(CAMERA_PRESETS.slingshot.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 48;
    this.controls.maxPolarAngle = Math.PI * 0.475;
    this.controls.addEventListener('start', () => {
      this.userOrbiting = true;
      this.autoCameraActive = false;
    });
    this.controls.addEventListener('end', () => {
      this.userOrbiting = false;
    });

    this.controls.update();
    this.bindInputs();
  }

  async init(): Promise<void> {
    await this.assets.loadAll((loaded, total, current) => {
      this.callbacks.onLoadProgress(loaded, total, current);
    });

    this.environment = new Environment(this.scene, this.renderer, this.assets);
    this.debris = new DebrisSystem(this.scene, this.assets);

    this.slingshot = new Slingshot(
      this.scene,
      this.assets,
      this.camera,
      this.renderer.domElement,
      this.physics.getGravityY(),
      {
        onDragStart: () => {
          this.sound.unlock();
          this.controls.enabled = false;
          this.autoCameraActive = false;
        },
        onDragStretch: (ratio) => {
          this.sound.playStretch(ratio);
        },
        onLaunch: (vel) => {
          this.controls.enabled = true;
          this.launchCurrentBird(vel);
        },
        onDragCancel: () => {
          this.controls.enabled = true;
        },
      },
    );

    this.loadLevel(0);
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private bindInputs(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.addEventListener('pointerdown', this.handleCanvasClickForSkill);
  }

  private handleResize = (): void => {
    const parent = this.renderer.domElement.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.keys.add(e.code);
    if (e.code === 'Space' && this.state === 'FLYING' && this.flightTimer > 0.14) {
      e.preventDefault();
      this.triggerBirdSkill();
    } else if (e.code === 'KeyR') {
      this.restartLevel();
    } else if (e.code === 'Digit1') {
      this.setCameraPreset('slingshot');
    } else if (e.code === 'Digit2') {
      this.setCameraPreset('overview');
    } else if (e.code === 'Digit3') {
      this.setCameraPreset('castle');
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleCanvasClickForSkill = (): void => {
    this.sound.unlock();
    if (this.state === 'FLYING' && this.flightTimer > 0.16) {
      this.triggerBirdSkill();
    }
  };

  // --- Public UI controls ---

  loadLevel(index: number): void {
    this.clearLevelEntities();
    this.levelIndex = ((index % LEVELS.length) + LEVELS.length) % LEVELS.length;
    const spec = LEVELS[this.levelIndex];

    this.score = 0;
    this.hasFiredAnyBird = false;
    this.levelGraceTimer = 1.05;
    this.flightTimer = 0;
    this.settleTimer = 0;
    this.pendingExplosions = [];
    this.debris?.clearAll();

    // Spawn blocks with exact grounded positions
    for (const bs of spec.blocks) {
      this.spawnBlock(bs.model, bs.material, bs.pos, bs.rotY ?? 0, bs.size);
    }

    // Spawn pigs
    for (const ps of spec.pigs) {
      this.spawnPig(ps.type, ps.pos, ps.rotY ?? 0);
    }

    // Spawn birds queue behind slingshot
    spec.birds.forEach((bType, idx) => {
      const bird = this.spawnQueuedBird(bType, idx);
      this.queueBirds.push(bird);
    });

    this.slingshot?.setYawDeg(0);
    this.loadNextBirdToSlingshot();
    this.setCameraPreset('slingshot');
    this.state = 'AIMING';
    this.emitHud(true);
  }

  restartLevel(): void {
    this.loadLevel(this.levelIndex);
  }

  nextLevel(): void {
    this.loadLevel((this.levelIndex + 1) % LEVELS.length);
  }

  setYawDeg(deg: number): void {
    this.slingshot?.setYawDeg(deg);
    this.emitHud(true);
  }

  setCameraPreset(preset: CameraPreset): void {
    this.cameraPreset = preset;
    this.camGoalPos.copy(CAMERA_PRESETS[preset].pos);
    this.camGoalTarget.copy(CAMERA_PRESETS[preset].target);
    this.autoCameraActive = true;
    this.emitHud(true);
  }

  toggleMute(): boolean {
    const m = this.sound.toggleMute();
    this.emitHud(true);
    return m;
  }

  triggerBirdSkill(): void {
    if (!this.activeBird || !this.activeBird.body || this.activeBird.skillUsed) return;
    if (this.activeBird.type === 'yellow') {
      this.activeBird.skillUsed = true;
      const v = this.activeBird.body.velocity;
      const speed = v.length();
      const boostDir = speed > 0.5 ? v.clone().unit() : new CANNON.Vec3(1, -0.1, 0);
      const targetSpeed = Math.max(speed * 2.15, 34);
      v.set(boostDir.x * targetSpeed, boostDir.y * targetSpeed - 1.2, boostDir.z * targetSpeed);
      this.sound.playBoost();
      this.debris?.spawnBoostBurst(this.activeBird.mesh.position);
      this.floatAt(this.activeBird.mesh.position, '极速冲刺!', '#ffe066', 'md');
      this.emitHud(true);
    } else if (this.activeBird.type === 'black') {
      this.activeBird.skillUsed = true;
      this.activeBird.bombFuseTimer = 0;
      const pos = this.activeBird.mesh.position.clone();
      this.detonateAt(pos, 7.6, 46);
      this.removeBirdEntity(this.activeBird);
      this.activeBird = null;
      this.state = 'SETTLING';
      this.settleTimer = 2.6;
      this.emitHud(true);
    }
  }

  // --- Entity Spawners ---

  private clearLevelEntities(): void {
    for (const bl of this.blocks) {
      this.scene.remove(bl.mesh);
      this.physics.removeBody(bl.body);
    }
    this.blocks = [];

    for (const p of this.pigs) {
      this.scene.remove(p.mesh);
      this.physics.removeBody(p.body);
    }
    this.pigs = [];

    for (const b of [...this.queueBirds, ...this.launchedBirds]) {
      this.scene.remove(b.mesh);
      if (b.body) this.physics.removeBody(b.body);
    }
    if (this.activeBird) {
      this.scene.remove(this.activeBird.mesh);
      if (this.activeBird.body) this.physics.removeBody(this.activeBird.body);
    }
    this.queueBirds = [];
    this.launchedBirds = [];
    this.activeBird = null;
  }

  private spawnBlock(
    model: ModelName,
    material: BlockMaterialType,
    pos: [number, number, number],
    rotY: number,
    sizeOverride?: [number, number, number],
  ): void {
    const size = sizeOverride ?? BLOCK_SIZES[model as keyof typeof BLOCK_SIZES];
    const [w, h, d] = size;
    const stats = BLOCK_STATS[material];
    const mesh = this.assets.clone(model, true);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.y = rotY;
    this.scene.add(mesh);

    const mass = Math.max(0.8, w * h * d * stats.density * 2.2);
    const body = new CANNON.Body({
      mass,
      material: this.physics.blockMat,
      shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)),
      position: new CANNON.Vec3(pos[0], pos[1], pos[2]),
      linearDamping: 0.08,
      angularDamping: 0.14,
      sleepSpeedLimit: 0.18,
      sleepTimeLimit: 0.45,
    });
    body.quaternion.setFromEuler(0, rotY, 0);
    body.sleep(); // rock-solid until struck or disturbed!

    const entity: BlockEntity = {
      id: this.nextEntityId++,
      material,
      mesh,
      body,
      hp: stats.hp,
      maxHp: stats.hp,
      destroyed: false,
      damagedOnce: false,
      lastHitSound: 0,
    };

    body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation; body: CANNON.Body }) => {
      if (entity.destroyed || !this.hasFiredAnyBird || this.levelGraceTimer > 0) return;
      const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impact < 2.2) return;

      const isBirdHit = this.launchedBirds.some((b) => b.body === ev.body) || this.activeBird?.body === ev.body;
      const dmg = impact * (isBirdHit ? 2.45 : 1.08);
      if (impact > 3.2 && performance.now() - entity.lastHitSound > 90) {
        entity.lastHitSound = performance.now();
        this.sound.playImpact(entity.material, impact);
      }
      this.damageBlock(entity, dmg, impact, isBirdHit);
    });

    this.physics.addBody(body);
    this.lastCollisionBlockMap.set(body, entity);
    this.blocks.push(entity);
  }

  private spawnPig(type: PigType, pos: [number, number, number], rotY: number): void {
    const stats = PIG_STATS[type];
    const modelName: ModelName = `pig_${type}` as ModelName;
    const mesh = this.assets.clone(modelName, true);
    mesh.position.set(pos[0], pos[1], pos[2]);
    // Face left toward slingshot (-X) and angle slightly toward camera (+Z) for charming profile
    const facingYaw = Math.PI + 0.34 + rotY;
    mesh.rotation.y = facingYaw;
    this.scene.add(mesh);

    let helmetMesh: THREE.Object3D | null = null;
    if (type === 'helmet') {
      helmetMesh = mesh.getObjectByName('HelmetMesh') ?? null;
    }

    const body = new CANNON.Body({
      mass: stats.mass,
      material: this.physics.pigMat,
      shape: new CANNON.Sphere(stats.radius),
      position: new CANNON.Vec3(pos[0], pos[1], pos[2]),
      linearDamping: 0.12,
      angularDamping: 0.25,
      sleepSpeedLimit: 0.18,
      sleepTimeLimit: 0.45,
    });
    body.quaternion.setFromEuler(0, facingYaw, 0);
    body.sleep();

    const entity: PigEntity = {
      id: this.nextEntityId++,
      type,
      mesh,
      helmetMesh,
      helmetDropped: false,
      body,
      hp: stats.hp,
      maxHp: stats.hp,
      alive: true,
      bobPhase: Math.random() * Math.PI * 2,
    };

    body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation; body: CANNON.Body }) => {
      if (!entity.alive || !this.hasFiredAnyBird || this.levelGraceTimer > 0) return;
      const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impact < 1.8) return;
      const isBirdHit = this.launchedBirds.some((b) => b.body === ev.body) || this.activeBird?.body === ev.body;
      this.damagePig(entity, impact * (isBirdHit ? 3.2 : 1.7));
    });

    this.physics.addBody(body);
    this.lastCollisionPigMap.set(body, entity);
    this.pigs.push(entity);
  }

  private spawnQueuedBird(type: BirdType, queueIndex: number): BirdEntity {
    const modelName: ModelName = `bird_${type}` as ModelName;
    const mesh = this.assets.clone(modelName, true);
    const r = BIRD_STATS[type].radius;
    mesh.position.set(
      SLINGSHOT_ANCHOR.x - 2.4 - queueIndex * 1.65,
      r,
      (queueIndex % 2 === 0 ? -0.35 : 0.42),
    );
    this.scene.add(mesh);

    return {
      type,
      mesh,
      body: null,
      active: false,
      skillUsed: false,
      hitOnce: false,
      bombFuseTimer: 0,
      queueIndex,
      hopPhase: queueIndex * 1.4,
    };
  }

  private loadNextBirdToSlingshot(): void {
    const next = this.queueBirds.shift();
    if (!next) {
      this.activeBird = null;
      this.slingshot?.attachBird(null, 0.55);
      this.slingshot?.setEnabled(false);
      return;
    }

    // Re-index waiting birds so they shuffle forward cleanly
    this.queueBirds.forEach((b, i) => {
      b.queueIndex = i;
    });

    this.activeBird = next;
    this.slingshot?.attachBird(next.mesh, BIRD_STATS[next.type].radius);
    this.slingshot?.setEnabled(true);
    this.state = 'AIMING';
    this.autoCameraActive = true;
    this.camGoalPos.copy(CAMERA_PRESETS.slingshot.pos);
    this.camGoalTarget.copy(CAMERA_PRESETS.slingshot.target);
    this.cameraPreset = 'slingshot';
    this.emitHud(true);
  }

  private launchCurrentBird(velocity: THREE.Vector3): void {
    const bird = this.activeBird;
    if (!bird) return;

    this.debris?.rotateTrailHistory();
    this.hasFiredAnyBird = true;
    this.slingshot?.setEnabled(false);

    // Wake up castle subtly when first shot flies toward it
    const stats = BIRD_STATS[bird.type];
    const startPos = bird.mesh.position.clone();
    const body = new CANNON.Body({
      mass: stats.mass,
      material: this.physics.birdMat,
      shape: new CANNON.Sphere(stats.radius),
      position: new CANNON.Vec3(startPos.x, startPos.y, startPos.z),
      velocity: new CANNON.Vec3(velocity.x, velocity.y, velocity.z),
      linearDamping: 0.03,
      angularDamping: 0.22,
    });
    body.angularVelocity.set(0, 0, -4.5);

    body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation }) => {
      const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impact > 4.2 && !bird.hitOnce) {
        bird.hitOnce = true;
        this.debris?.spawnFeathers(bird.mesh.position, stats.color, 14);
        this.shakeIntensity = Math.max(this.shakeIntensity, Math.min(0.45, impact * 0.025));
        if (bird.type === 'black' && !bird.skillUsed && bird.bombFuseTimer === 0) {
          bird.bombFuseTimer = 1.05;
          this.floatAt(bird.mesh.position, '即将引爆!', '#ff7043', 'md');
        }
      }
    });

    this.physics.addBody(body);
    bird.body = body;
    bird.active = true;
    this.launchedBirds.push(bird);

    this.sound.playLaunch();
    this.flightTimer = 0;
    this.trailTimer = 0;
    this.state = 'FLYING';
    this.emitHud(true);
  }

  private removeBirdEntity(bird: BirdEntity): void {
    this.scene.remove(bird.mesh);
    if (bird.body) this.physics.removeBody(bird.body);
    const idx = this.launchedBirds.indexOf(bird);
    if (idx !== -1) this.launchedBirds.splice(idx, 1);
  }

  // --- Combat, Damage, Explosions ---

  private damageBlock(block: BlockEntity, amount: number, impactVel: number, isBirdHit: boolean): void {
    if (block.destroyed) return;
    block.hp -= amount;
    const pos = new THREE.Vector3(block.body.position.x, block.body.position.y, block.body.position.z);

    if (block.hp <= 0) {
      this.destroyBlock(block, pos);
      return;
    }

    if (impactVel > 4.2 || isBirdHit) {
      this.debris?.spawnChipHit(pos, block.material, isBirdHit ? 5 : 3);
    }

    // Visually darken/tint block once below 60% HP
    if (!block.damagedOnce && block.hp < block.maxHp * 0.62) {
      block.damagedOnce = true;
      const tint = new THREE.Color(BLOCK_STATS[block.material].damageColor);
      block.mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          obj.material.color.lerp(tint, 0.42);
        }
      });
    }
  }

  private destroyBlock(block: BlockEntity, pos: THREE.Vector3): void {
    if (block.destroyed) return;
    block.destroyed = true;
    this.scene.remove(block.mesh);
    this.physics.removeBody(block.body);

    const vel = new THREE.Vector3(block.body.velocity.x, block.body.velocity.y, block.body.velocity.z);
    const stats = BLOCK_STATS[block.material];
    this.addScore(stats.score, pos, `#fff6d1`, 'sm');

    if (block.material === 'tnt') {
      this.pendingExplosions.push({ pos: pos.clone(), radius: 7.4, strength: 44, delay: 0.04 });
      this.debris?.spawnBlockShards(pos, 'tnt', vel, 16);
    } else {
      this.sound.playBreak(block.material);
      const count = block.material === 'ice' ? 16 : 13;
      this.debris?.spawnBlockShards(pos, block.material, vel, count);
    }
  }

  private damagePig(pig: PigEntity, amount: number): void {
    if (!pig.alive) return;
    pig.hp -= amount;
    const pos = new THREE.Vector3(pig.body.position.x, pig.body.position.y, pig.body.position.z);

    // Pop Helmet Pig's steel helmet flying off at half health!
    if (pig.type === 'helmet' && !pig.helmetDropped && pig.hp < pig.maxHp * 0.6 && pig.helmetMesh) {
      pig.helmetDropped = true;
      const worldHelmet = new THREE.Vector3();
      pig.helmetMesh.getWorldPosition(worldHelmet);
      const cloneHelmet = pig.helmetMesh.clone(true);
      pig.helmetMesh.visible = false;
      this.debris?.spawnDetachedProp(cloneHelmet, worldHelmet);
      this.sound.playImpact('stone', 12);
    }

    if (pig.hp <= 0) {
      pig.alive = false;
      this.scene.remove(pig.mesh);
      this.physics.removeBody(pig.body);
      this.debris?.spawnPigPop(pos);
      this.sound.playPigPop();
      this.addScore(PIG_STATS[pig.type].score, pos, '#9dff70', 'lg');
      this.emitHud(true);
    }
  }

  private detonateAt(pos: THREE.Vector3, radius: number, strength: number): void {
    this.sound.playExplosion();
    this.debris?.spawnExplosion(pos);
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.95);
    this.floatAt(pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 'BOOM!', '#ffab40', 'lg');

    const origin = new CANNON.Vec3(pos.x, pos.y, pos.z);
    const dynamicBodies: CANNON.Body[] = [
      ...this.blocks.filter((b) => !b.destroyed).map((b) => b.body),
      ...this.pigs.filter((p) => p.alive).map((p) => p.body),
      ...this.launchedBirds.map((b) => b.body).filter((b): b is CANNON.Body => b !== null),
    ];
    this.physics.applyExplosion(origin, radius, strength, dynamicBodies);

    // Blast damage to blocks (with chain TNT delay!)
    for (const b of [...this.blocks]) {
      if (b.destroyed) continue;
      const bp = new THREE.Vector3(b.body.position.x, b.body.position.y, b.body.position.z);
      const dist = bp.distanceTo(pos);
      if (dist > radius) continue;
      const falloff = 1 - dist / radius;
      const dmg = 95 * falloff;
      if (b.material === 'tnt' && dmg > 10) {
        b.destroyed = true;
        this.scene.remove(b.mesh);
        this.physics.removeBody(b.body);
        this.addScore(BLOCK_STATS.tnt.score, bp, '#ffab40', 'sm');
        this.pendingExplosions.push({ pos: bp, radius: 7.2, strength: 40, delay: 0.14 });
      } else {
        this.damageBlock(b, dmg, 14, true);
      }
    }

    // Blast damage to pigs
    for (const p of [...this.pigs]) {
      if (!p.alive) continue;
      const pp = new THREE.Vector3(p.body.position.x, p.body.position.y, p.body.position.z);
      const dist = pp.distanceTo(pos);
      if (dist > radius) continue;
      const falloff = 1 - dist / radius;
      this.damagePig(p, 90 * falloff);
    }
  }

  private addScore(points: number, worldPos: THREE.Vector3, color: string, size: 'sm' | 'md' | 'lg'): void {
    this.score += points;
    this.floatAt(worldPos, `+${points}`, color, size);
  }

  private floatAt(worldPos: THREE.Vector3, text: string, color: string, size: 'sm' | 'md' | 'lg' = 'md'): void {
    const p = worldPos.clone().project(this.camera);
    if (p.z > 1) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const sx = (p.x * 0.5 + 0.5) * rect.width;
    const sy = (-p.y * 0.5 + 0.5) * rect.height;
    this.callbacks.onFloatingText(sx, sy, text, color, size);
  }

  // --- Loop ---

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    if (this.levelGraceTimer > 0) this.levelGraceTimer -= dt;

    // Keyboard lateral yaw aim adjustment
    if (this.state === 'AIMING' && this.slingshot) {
      let dYaw = 0;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dYaw += 36 * dt;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dYaw -= 36 * dt;
      if (dYaw !== 0) {
        this.slingshot.nudgeYaw(dYaw);
      }
    }

    // Delayed chain explosions (TNT cascades)
    for (let i = this.pendingExplosions.length - 1; i >= 0; i--) {
      const ex = this.pendingExplosions[i];
      ex.delay -= dt;
      if (ex.delay <= 0) {
        this.pendingExplosions.splice(i, 1);
        this.detonateAt(ex.pos, ex.radius, ex.strength);
      }
    }

    // Physics step
    this.physics.step(dt);

    // Sync meshes
    for (const b of this.blocks) {
      if (b.destroyed) continue;
      b.mesh.position.set(b.body.position.x, b.body.position.y, b.body.position.z);
      b.mesh.quaternion.set(b.body.quaternion.x, b.body.quaternion.y, b.body.quaternion.z, b.body.quaternion.w);
    }

    for (const p of this.pigs) {
      if (!p.alive) continue;
      p.mesh.position.set(p.body.position.x, p.body.position.y, p.body.position.z);
      p.mesh.quaternion.set(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w);
      // Knock pig out if tumbled off world
      if (p.body.position.y < -2 || Math.abs(p.body.position.x) > 38) {
        this.damagePig(p, 999);
      }
    }

    // Animate waiting birds on the grass (cute hops & head turns)
    for (const b of this.queueBirds) {
      const targetX = SLINGSHOT_ANCHOR.x - 2.4 - b.queueIndex * 1.65;
      const targetZ = b.queueIndex % 2 === 0 ? -0.35 : 0.42;
      const r = BIRD_STATS[b.type].radius;
      const hop = Math.max(0, Math.sin(this.elapsed * 2.6 + b.hopPhase)) ** 8 * 0.48;
      b.mesh.position.x = THREE.MathUtils.lerp(b.mesh.position.x, targetX, Math.min(1, dt * 6));
      b.mesh.position.z = THREE.MathUtils.lerp(b.mesh.position.z, targetZ, Math.min(1, dt * 6));
      b.mesh.position.y = r + hop;
      b.mesh.rotation.y = Math.sin(this.elapsed * 0.9 + b.hopPhase) * 0.25;
    }

    // Sync launched birds & bomb auto-fuse flash
    for (const b of [...this.launchedBirds]) {
      if (!b.body) continue;
      b.mesh.position.set(b.body.position.x, b.body.position.y, b.body.position.z);
      b.mesh.quaternion.set(b.body.quaternion.x, b.body.quaternion.y, b.body.quaternion.z, b.body.quaternion.w);

      if (b.bombFuseTimer > 0) {
        b.bombFuseTimer -= dt;
        const flash = Math.sin(b.bombFuseTimer * 28) > 0;
        b.mesh.scale.setScalar(flash ? 1.15 : 1.0);
        if (b.bombFuseTimer <= 0 && !b.skillUsed) {
          b.skillUsed = true;
          this.detonateAt(b.mesh.position.clone(), 7.6, 46);
          const wasActive = this.activeBird === b;
          this.removeBirdEntity(b);
          if (wasActive) {
            this.activeBird = null;
            this.state = 'SETTLING';
            this.settleTimer = 2.4;
          }
        }
      }
    }

    // State machine progression
    this.updateStateMachine(dt);

    // Subsystems
    this.slingshot?.update();
    this.debris?.update(dt);
    this.environment?.update(dt, this.elapsed);

    // Smooth camera tracking + micro screen shake
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);

    if (now - this.lastHudEmit > 120) {
      this.emitHud(false);
      this.lastHudEmit = now;
    }
  };

  private updateStateMachine(dt: number): void {
    if (this.state === 'FLYING' && this.activeBird?.body) {
      this.flightTimer += dt;
      this.trailTimer += dt;

      if (this.trailTimer >= 0.055 && !this.activeBird.hitOnce && this.flightTimer < 3.6) {
        this.trailTimer = 0;
        this.debris?.addTrailDot(
          this.activeBird.mesh.position,
          this.activeBird.type === 'yellow' && this.activeBird.skillUsed,
        );
      }

      // Gently follow bird horizontally toward the fortress
      if (!this.userOrbiting) {
        const bx = this.activeBird.mesh.position.x;
        const by = this.activeBird.mesh.position.y;
        const followX = THREE.MathUtils.clamp(bx * 0.65, -4, CASTLE_CENTER_X - 1.5);
        this.camGoalTarget.set(THREE.MathUtils.clamp(bx + 2.5, -1, CASTLE_CENTER_X + 1), Math.max(2.5, by * 0.48), 0);
        this.camGoalPos.set(followX - 2.0, Math.max(6.8, by * 0.55 + 4.8), 19.5);
        this.autoCameraActive = true;
      }

      const speed = this.activeBird.body.velocity.length();
      const outOfBounds =
        this.activeBird.mesh.position.x > 34 ||
        this.activeBird.mesh.position.x < -28 ||
        this.activeBird.mesh.position.y < -3;

      if (outOfBounds || this.flightTimer > 5.8 || (this.flightTimer > 1.2 && speed < 0.75)) {
        this.state = 'SETTLING';
        this.settleTimer = 1.9;
        // Frame the collapsing castle clearly during settling
        if (!this.userOrbiting) {
          this.camGoalTarget.set(CASTLE_CENTER_X, 2.8, 0);
          this.camGoalPos.set(CASTLE_CENTER_X - 2.0, 6.8, 16.5);
          this.autoCameraActive = true;
        }
        this.emitHud(true);
      }
    } else if (this.state === 'SETTLING') {
      this.settleTimer -= dt;
      // If all pigs are gone, allow a dramatic extra pause then celebrate!
      const pigsAlive = this.pigs.filter((p) => p.alive).length;
      if (pigsAlive === 0 && this.settleTimer <= 0.6 && this.pendingExplosions.length === 0) {
        this.finishVictory();
        return;
      }
      if (this.settleTimer <= 0 && this.pendingExplosions.length === 0) {
        if (pigsAlive === 0) {
          this.finishVictory();
        } else if (this.queueBirds.length > 0) {
          this.loadNextBirdToSlingshot();
        } else {
          this.state = 'FAILED';
          this.emitHud(true);
        }
      }
    }
  }

  private finishVictory(): void {
    // Award 10,000 bonus points for each unused bird!
    for (const b of this.queueBirds) {
      this.addScore(10000, b.mesh.position.clone().add(new THREE.Vector3(0, 1.0, 0)), '#ffe066', 'lg');
    }
    this.sound.playVictory();
    this.state = 'VICTORY';
    this.emitHud(true);
  }

  private updateCamera(dt: number): void {
    if (this.autoCameraActive && !this.userOrbiting) {
      const k = Math.min(1, dt * 3.6);
      this.camera.position.lerp(this.camGoalPos, k);
      this.controls.target.lerp(this.camGoalTarget, k);
    }

    this.controls.update();

    if (this.shakeIntensity > 0.004) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.4);
    }
  }

  private computeStars(): number {
    const [s1, s2, s3] = LEVELS[this.levelIndex].starThresholds;
    if (this.score >= s3) return 3;
    if (this.score >= s2) return 2;
    if (this.score >= s1) return 1;
    return this.pigs.every((p) => !p.alive) ? 1 : 0;
  }

  private emitHud(force: boolean): void {
    if (!force && this.state === 'LOADING') return;
    const spec = LEVELS[this.levelIndex];
    const pigsLeft = this.pigs.filter((p) => p.alive).length;
    const canSkill =
      this.state === 'FLYING' &&
      this.activeBird !== null &&
      !this.activeBird.skillUsed &&
      (this.activeBird.type === 'yellow' || this.activeBird.type === 'black');

    this.callbacks.onHudUpdate({
      state: this.state,
      level: spec,
      levelCount: LEVELS.length,
      score: this.score,
      stars: this.computeStars(),
      pigsLeft,
      pigsTotal: spec.pigs.length,
      birdsRemaining: this.queueBirds.map((b) => b.type),
      currentBird: this.activeBird?.type ?? null,
      yawDeg: this.slingshot?.getYawDeg() ?? 0,
      cameraPreset: this.cameraPreset,
      muted: this.sound.isMuted(),
      canTriggerSkill: canSkill,
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.slingshot?.dispose();
    this.environment?.dispose();
    this.renderer.dispose();
  }
}
