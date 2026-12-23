import * as CANNON from 'cannon-es';

export class PhysicsWorld {
  readonly world: CANNON.World;
  readonly groundMat: CANNON.Material;
  readonly blockMat: CANNON.Material;
  readonly birdMat: CANNON.Material;
  readonly pigMat: CANNON.Material;

  private accumulator = 0;
  private readonly fixedStep = 1 / 60;
  private pendingRemovals = new Set<CANNON.Body>();
  private inStep = false;

  constructor() {
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -16.5, 0),
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;
    (this.world.solver as CANNON.GSSolver).iterations = 14;
    (this.world.solver as CANNON.GSSolver).tolerance = 0.001;

    this.groundMat = new CANNON.Material('ground');
    this.blockMat = new CANNON.Material('block');
    this.birdMat = new CANNON.Material('bird');
    this.pigMat = new CANNON.Material('pig');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.groundMat, this.blockMat, {
        friction: 0.65,
        restitution: 0.08,
        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 4,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.blockMat, this.blockMat, {
        friction: 0.62,
        restitution: 0.06,
        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 4,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.groundMat, this.pigMat, {
        friction: 0.52,
        restitution: 0.16,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.blockMat, this.pigMat, {
        friction: 0.45,
        restitution: 0.14,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.birdMat, this.blockMat, {
        friction: 0.35,
        restitution: 0.28,
        contactEquationStiffness: 2e7,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.birdMat, this.pigMat, {
        friction: 0.3,
        restitution: 0.24,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.birdMat, this.groundMat, {
        friction: 0.55,
        restitution: 0.34,
      }),
    );

    // Infinite ground plane at y = 0
    const groundBody = new CANNON.Body({
      mass: 0,
      material: this.groundMat,
      shape: new CANNON.Plane(),
    });
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(groundBody);
  }

  getGravityY(): number {
    return this.world.gravity.y;
  }

  addBody(body: CANNON.Body): void {
    this.world.addBody(body);
  }

  removeBody(body: CANNON.Body): void {
    // Never mutate world.bodies mid-narrowphase (prevents cannon-es wakeUpAfterNarrowphase TypeError)
    if (this.inStep) {
      this.pendingRemovals.add(body);
      return;
    }
    this.world.removeBody(body);
  }

  private flushRemovals(): void {
    if (this.pendingRemovals.size === 0) return;
    for (const body of this.pendingRemovals) {
      this.world.removeBody(body);
    }
    this.pendingRemovals.clear();
  }

  step(dt: number): void {
    const clamped = Math.min(dt, 0.05);
    this.accumulator += clamped;
    while (this.accumulator >= this.fixedStep) {
      this.inStep = true;
      this.world.step(this.fixedStep);
      this.inStep = false;
      this.flushRemovals();
      this.accumulator -= this.fixedStep;
    }
  }

  applyExplosion(
    origin: CANNON.Vec3,
    radius: number,
    strength: number,
    bodies: CANNON.Body[],
  ): void {
    for (const b of bodies) {
      if (b.mass === 0) continue;
      const diff = new CANNON.Vec3();
      b.position.vsub(origin, diff);
      const dist = diff.length();
      if (dist > radius || dist < 0.0001) continue;
      b.wakeUp();
      const falloff = Math.pow(1 - dist / radius, 1.3);
      diff.scale(1 / dist, diff);
      // Slight upward kick so castles pop dramatically into the air
      diff.y += 0.55;
      diff.normalize();
      const impulseMag = strength * falloff * Math.min(b.mass * 0.4 + 0.8, 3.2);
      b.applyImpulse(diff.scale(impulseMag));
    }
  }
}
