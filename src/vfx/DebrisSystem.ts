import * as THREE from 'three';
import type { AssetManager, ModelName } from '../assets/AssetManager';
import type { BlockMaterialType } from '../game/types';

interface DebrisPiece {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  age: number;
  life: number;
  gravityScale: number;
  drag: number;
  bounciness: number;
  baseScale: number;
  isSmoke?: boolean;
  isShockwave?: boolean;
  growSpeed?: number;
}

interface FlashLight {
  light: THREE.PointLight;
  age: number;
  life: number;
}

export class DebrisSystem {
  private readonly scene: THREE.Scene;
  private readonly assets: AssetManager;
  private pieces: DebrisPiece[] = [];
  private flashes: FlashLight[] = [];
  private trailDots: THREE.Mesh[] = [];
  private prevTrailDots: THREE.Mesh[] = [];

  private readonly smokeGeo = new THREE.SphereGeometry(0.45, 10, 8);
  private readonly sparkGeo = new THREE.SphereGeometry(0.16, 8, 6);
  private readonly starGeo = new THREE.OctahedronGeometry(0.22, 0);
  private readonly shockGeo = new THREE.SphereGeometry(0.6, 22, 16);
  private readonly trailGeo = new THREE.SphereGeometry(0.13, 10, 8);

  constructor(scene: THREE.Scene, assets: AssetManager) {
    this.scene = scene;
    this.assets = assets;
  }

  private rand(min: number, max: number): number {
    return min + Math.random() * (max - min);
  }

  /** Burst real Blender-modeled 3D debris shards (wood, ice, stone, or TNT planks) */
  spawnBlockShards(
    pos: THREE.Vector3,
    material: BlockMaterialType,
    inheritVel: THREE.Vector3,
    count = 14,
  ): void {
    const modelName: ModelName =
      material === 'ice'
        ? 'debris_ice'
        : material === 'stone'
          ? 'debris_stone'
          : 'debris_wood';

    for (let i = 0; i < count; i++) {
      const piece = this.assets.clone(modelName, material === 'tnt');
      if (material === 'tnt') {
        piece.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.color.setHex(i % 2 === 0 ? 0xcc2b21 : 0x5c361d);
          }
        });
      }
      const s = this.rand(0.55, 1.35);
      piece.position.set(
        pos.x + this.rand(-0.35, 0.35),
        pos.y + this.rand(-0.25, 0.25),
        pos.z + this.rand(-0.35, 0.35),
      );
      piece.rotation.set(this.rand(0, 6.28), this.rand(0, 6.28), this.rand(0, 6.28));
      piece.scale.setScalar(s);
      this.scene.add(piece);

      const dir = new THREE.Vector3(
        this.rand(-1, 1),
        this.rand(0.35, 1.45),
        this.rand(-1, 1),
      ).normalize();
      const speed = this.rand(4.5, 12.5);
      const vel = dir.multiplyScalar(speed).addScaledVector(inheritVel, 0.35);

      this.pieces.push({
        mesh: piece,
        vel,
        angVel: new THREE.Vector3(this.rand(-11, 11), this.rand(-11, 11), this.rand(-11, 11)),
        age: 0,
        life: this.rand(2.3, 3.6),
        gravityScale: material === 'ice' ? 1.05 : 1.15,
        drag: 0.4,
        bounciness: material === 'ice' ? 0.42 : 0.32,
        baseScale: s,
      });
    }

    // Add fine dust puff accompanying break
    this.spawnDustBurst(pos, material === 'ice' ? 0xd8f5ff : material === 'stone' ? 0xb4b8bc : 0xdcb482, 6, 0.65);
  }

  /** Small splinter/dust chip burst on non-lethal heavy hit */
  spawnChipHit(pos: THREE.Vector3, material: BlockMaterialType, count = 4): void {
    const modelName: ModelName =
      material === 'ice'
        ? 'debris_ice'
        : material === 'stone'
          ? 'debris_stone'
          : 'debris_wood';
    for (let i = 0; i < count; i++) {
      const piece = this.assets.clone(modelName);
      const s = this.rand(0.32, 0.65);
      piece.position.copy(pos);
      piece.rotation.set(this.rand(0, 6.28), this.rand(0, 6.28), this.rand(0, 6.28));
      piece.scale.setScalar(s);
      this.scene.add(piece);

      this.pieces.push({
        mesh: piece,
        vel: new THREE.Vector3(this.rand(-5, 5), this.rand(2, 7), this.rand(-5, 5)),
        angVel: new THREE.Vector3(this.rand(-9, 9), this.rand(-9, 9), this.rand(-9, 9)),
        age: 0,
        life: this.rand(1.1, 1.8),
        gravityScale: 1.0,
        drag: 0.3,
        bounciness: 0.35,
        baseScale: s,
      });
    }
  }

  /** Burst colored Blender 3D feathers swirling outward on bird impact */
  spawnFeathers(pos: THREE.Vector3, colorHex: string, count = 14): void {
    const col = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      const f = this.assets.clone('debris_feather', true);
      f.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          obj.material.color.copy(col);
          obj.material.roughness = 0.52;
        }
      });
      const s = this.rand(0.75, 1.35);
      f.position.copy(pos);
      f.rotation.set(this.rand(0, 6.28), this.rand(0, 6.28), this.rand(0, 6.28));
      f.scale.setScalar(s);
      this.scene.add(f);

      this.pieces.push({
        mesh: f,
        vel: new THREE.Vector3(this.rand(-6.5, 6.5), this.rand(2.5, 8.0), this.rand(-6.5, 6.5)),
        angVel: new THREE.Vector3(this.rand(-7, 7), this.rand(-7, 7), this.rand(-7, 7)),
        age: 0,
        life: this.rand(2.0, 3.2),
        gravityScale: 0.24, // flutter gently!
        drag: 2.3,
        bounciness: 0.15,
        baseScale: s,
      });
    }
  }

  /** Classic green-white smoke pop + golden stars when a pig is eliminated */
  spawnPigPop(pos: THREE.Vector3): void {
    this.spawnDustBurst(pos, 0x89f062, 7, 1.15);
    this.spawnDustBurst(pos, 0xffffff, 8, 0.95);

    const starMat = new THREE.MeshBasicMaterial({ color: 0xffdf42 });
    for (let i = 0; i < 8; i++) {
      const star = new THREE.Mesh(this.starGeo, starMat.clone());
      star.position.copy(pos);
      this.scene.add(star);
      const a = (i / 8) * Math.PI * 2;
      this.pieces.push({
        mesh: star,
        vel: new THREE.Vector3(Math.cos(a) * 6.2, this.rand(3.5, 7.5), Math.sin(a) * 6.2),
        angVel: new THREE.Vector3(6, 9, 5),
        age: 0,
        life: this.rand(0.9, 1.3),
        gravityScale: 0.55,
        drag: 1.0,
        bounciness: 0.2,
        baseScale: 1.0,
      });
    }
  }

  /** Launch a detached helmet mesh spinning into the air */
  spawnDetachedProp(obj: THREE.Object3D, worldPos: THREE.Vector3): void {
    obj.position.copy(worldPos);
    this.scene.add(obj);
    this.pieces.push({
      mesh: obj,
      vel: new THREE.Vector3(this.rand(-4.5, 5.5), this.rand(7.5, 11.0), this.rand(-4.5, 4.5)),
      angVel: new THREE.Vector3(this.rand(-10, 10), this.rand(-8, 8), this.rand(-10, 10)),
      age: 0,
      life: 2.8,
      gravityScale: 1.05,
      drag: 0.25,
      bounciness: 0.45,
      baseScale: obj.scale.x,
    });
  }

  /** Dramatic Bomb bird & TNT explosion: shockwave + fireballs + thick smoke + flash light */
  spawnExplosion(pos: THREE.Vector3): void {
    // Expanding translucent shockwave ring sphere
    const swMat = new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const sw = new THREE.Mesh(this.shockGeo, swMat);
    sw.position.copy(pos);
    this.scene.add(sw);
    this.pieces.push({
      mesh: sw,
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
      age: 0,
      life: 0.42,
      gravityScale: 0,
      drag: 0,
      bounciness: 0,
      baseScale: 1.0,
      isShockwave: true,
      growSpeed: 18.0,
    });

    // Fireball sparks
    const fireCols = [0xfff08a, 0xff9e1b, 0xff4511];
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: fireCols[i % fireCols.length],
        transparent: true,
        opacity: 1,
      });
      const m = new THREE.Mesh(this.sparkGeo, mat);
      const s = this.rand(0.9, 2.2);
      m.position.copy(pos);
      m.scale.setScalar(s);
      this.scene.add(m);
      const dir = new THREE.Vector3(this.rand(-1, 1), this.rand(-0.2, 1.3), this.rand(-1, 1)).normalize();
      this.pieces.push({
        mesh: m,
        vel: dir.multiplyScalar(this.rand(5, 16)),
        angVel: new THREE.Vector3(),
        age: 0,
        life: this.rand(0.45, 0.9),
        gravityScale: 0.25,
        drag: 2.2,
        bounciness: 0,
        baseScale: s,
        isSmoke: true,
      });
    }

    // Thick billowing smoke clouds
    this.spawnDustBurst(pos, 0x3a3a3e, 10, 1.85);
    this.spawnDustBurst(pos, 0xffb347, 7, 1.25);

    // Dynamic point light flash
    const light = new THREE.PointLight(0xffa940, 26, 22, 1.5);
    light.position.copy(pos).add(new THREE.Vector3(0, 1.2, 0));
    this.scene.add(light);
    this.flashes.push({ light, age: 0, life: 0.45 });
  }

  /** Speed boost golden ring puff for Yellow bird */
  spawnBoostBurst(pos: THREE.Vector3): void {
    this.spawnDustBurst(pos, 0xffe45e, 9, 0.85);
  }

  private spawnDustBurst(
    pos: THREE.Vector3,
    colorHex: number,
    count: number,
    scaleMul: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.smokeGeo, mat);
      const s = this.rand(0.65, 1.35) * scaleMul;
      m.position.set(
        pos.x + this.rand(-0.35, 0.35),
        pos.y + this.rand(-0.2, 0.35),
        pos.z + this.rand(-0.35, 0.35),
      );
      m.scale.setScalar(s);
      this.scene.add(m);

      this.pieces.push({
        mesh: m,
        vel: new THREE.Vector3(this.rand(-4.5, 4.5), this.rand(1.2, 5.2), this.rand(-4.5, 4.5)),
        angVel: new THREE.Vector3(),
        age: 0,
        life: this.rand(0.55, 1.1),
        gravityScale: -0.14,
        drag: 2.8,
        bounciness: 0,
        baseScale: s,
        isSmoke: true,
        growSpeed: 1.6,
      });
    }
  }

  /** Record a crisp white trajectory breadcrumb behind flying bird */
  addTrailDot(pos: THREE.Vector3, accent = false): void {
    const mat = new THREE.MeshBasicMaterial({
      color: accent ? 0xffe066 : 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const dot = new THREE.Mesh(this.trailGeo, mat);
    dot.position.copy(pos);
    dot.scale.setScalar(accent ? 1.35 : this.rand(0.85, 1.15));
    this.scene.add(dot);
    this.trailDots.push(dot);
  }

  /** Keep last shot's trail faint so players can dial in the next shot */
  rotateTrailHistory(): void {
    for (const d of this.prevTrailDots) {
      this.scene.remove(d);
      (d.material as THREE.Material).dispose();
    }
    this.prevTrailDots = this.trailDots;
    for (const d of this.prevTrailDots) {
      const m = d.material as THREE.MeshBasicMaterial;
      m.opacity = 0.34;
    }
    this.trailDots = [];
  }

  clearTrails(): void {
    for (const d of [...this.trailDots, ...this.prevTrailDots]) {
      this.scene.remove(d);
      (d.material as THREE.Material).dispose();
    }
    this.trailDots = [];
    this.prevTrailDots = [];
  }

  update(dt: number): void {
    const gravity = -16.5;

    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.scene.remove(p.mesh);
        this.pieces.splice(i, 1);
        continue;
      }

      const t = p.age / p.life;

      if (p.isShockwave) {
        const s = p.baseScale + p.age * (p.growSpeed ?? 16);
        p.mesh.scale.setScalar(s);
        if (p.mesh instanceof THREE.Mesh && p.mesh.material instanceof THREE.MeshBasicMaterial) {
          p.mesh.material.opacity = (1 - t) * 0.65;
        }
        continue;
      }

      p.vel.y += gravity * p.gravityScale * dt;
      const damp = Math.max(0, 1 - p.drag * dt);
      p.vel.multiplyScalar(damp);
      p.mesh.position.addScaledVector(p.vel, dt);

      p.mesh.rotation.x += p.angVel.x * dt;
      p.mesh.rotation.y += p.angVel.y * dt;
      p.mesh.rotation.z += p.angVel.z * dt;

      if (p.mesh.position.y < 0.08 && p.vel.y < 0 && !p.isSmoke) {
        p.mesh.position.y = 0.08;
        p.vel.y = -p.vel.y * p.bounciness;
        p.vel.x *= 0.72;
        p.vel.z *= 0.72;
        p.angVel.multiplyScalar(0.68);
      }

      if (p.isSmoke) {
        const grow = 1 + t * (p.growSpeed ?? 1.2);
        p.mesh.scale.setScalar(p.baseScale * grow);
        if (p.mesh instanceof THREE.Mesh && p.mesh.material instanceof THREE.MeshBasicMaterial) {
          p.mesh.material.opacity = (1 - t) * 0.85;
        }
      } else if (t > 0.72) {
        const fade = 1 - (t - 0.72) / 0.28;
        p.mesh.scale.setScalar(p.baseScale * Math.max(0.01, fade));
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const fl = this.flashes[i];
      fl.age += dt;
      if (fl.age >= fl.life) {
        this.scene.remove(fl.light);
        this.flashes.splice(i, 1);
      } else {
        const t = fl.age / fl.life;
        fl.light.intensity = 26 * (1 - t) * (1 - t);
      }
    }
  }

  clearAll(): void {
    for (const p of this.pieces) this.scene.remove(p.mesh);
    this.pieces = [];
    for (const fl of this.flashes) this.scene.remove(fl.light);
    this.flashes = [];
    this.clearTrails();
  }
}
