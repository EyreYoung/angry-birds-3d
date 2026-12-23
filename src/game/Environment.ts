import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AssetManager } from '../assets/AssetManager';

interface FloatingCloud {
  mesh: THREE.Group;
  speed: number;
  baseX: number;
  span: number;
  phase: number;
  baseY: number;
}

export class Environment {
  readonly scene: THREE.Scene;
  readonly sunLight: THREE.DirectionalLight;
  private clouds: FloatingCloud[] = [];
  private envRT: THREE.WebGLRenderTarget | null = null;

  constructor(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    assets: AssetManager,
  ) {
    this.scene = scene;

    // Color management & atmospheric fog
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.88;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = this.envRT.texture;
    pmrem.dispose();

    scene.fog = new THREE.FogExp2(0xb8dcfa, 0.0062);

    // GLSL sky dome (vivid blue zenith -> soft cyan -> warm golden horizon + sun disc)
    this.buildSkyDome();

    // Lighting rig: rich golden-hour key sun + balanced sky/meadow hemisphere + subtle cool rim fill
    const hemi = new THREE.HemisphereLight(0x99ccff, 0x3b6e20, 0.48);
    scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffeec8, 2.25);
    this.sunLight.position.set(-18, 28, 22);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 95;
    const sc = 28;
    this.sunLight.shadow.camera.left = -sc;
    this.sunLight.shadow.camera.right = sc;
    this.sunLight.shadow.camera.top = sc;
    this.sunLight.shadow.camera.bottom = -sc;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);
    this.sunLight.target.position.set(1.5, 2.0, 0);

    const rim = new THREE.DirectionalLight(0x88c2ff, 0.28);
    rim.position.set(24, 14, -22);
    scene.add(rim);

    // Ground, battle lane, rolling hills
    this.buildTerrain();

    // Populate Blender-crafted scenic props
    this.buildProps(assets);
  }

  private buildSkyDome(): void {
    const geo = new THREE.SphereGeometry(220, 32, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x155cc4) },
        midColor: { value: new THREE.Color(0x59aef7) },
        horizonColor: { value: new THREE.Color(0xf8dfc0) },
        sunDir: { value: new THREE.Vector3(-0.46, 0.62, 0.63).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
          col = mix(col, topColor, smoothstep(0.24, 0.85, h));
          float sunAmt = max(dot(dir, sunDir), 0.0);
          col += vec3(1.0, 0.90, 0.66) * pow(sunAmt, 42.0) * 0.55;
          col += vec3(1.0, 0.98, 0.90) * pow(sunAmt, 360.0) * 1.1;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(geo, mat);
    this.scene.add(dome);
  }

  private makeGrassTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#3b8c22';
    ctx.fillRect(0, 0, 512, 512);
    // Subtle sunlit stripes & blades speckle
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(84, 174, 42, 0.24)' : 'rgba(34, 96, 20, 0.18)';
      ctx.fillRect(0, i * 64, 512, 64);
    }
    for (let i = 0; i < 4200; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = Math.random();
      ctx.fillStyle =
        r > 0.66
          ? 'rgba(116, 198, 56, 0.34)'
          : r > 0.33
            ? 'rgba(38, 108, 22, 0.30)'
            : 'rgba(148, 212, 76, 0.22)';
      ctx.fillRect(x, y, 3, 6);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 16);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private makePathTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#9c7344';
    ctx.fillRect(0, 0, 512, 128);
    // Soft grass edges top/bottom
    const topGrad = ctx.createLinearGradient(0, 0, 0, 22);
    topGrad.addColorStop(0, '#3f8c24');
    topGrad.addColorStop(1, 'rgba(156, 115, 68, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, 512, 22);
    const botGrad = ctx.createLinearGradient(0, 128, 0, 106);
    botGrad.addColorStop(0, '#3f8c24');
    botGrad.addColorStop(1, 'rgba(156, 115, 68, 0)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, 106, 512, 22);
    for (let i = 0; i < 1600; i++) {
      const x = Math.random() * 512;
      const y = 12 + Math.random() * 104;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(116, 82, 42, 0.35)' : 'rgba(186, 152, 100, 0.28)';
      ctx.beginPath();
      ctx.arc(x, y, 1 + Math.random() * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(4, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private buildTerrain(): void {
    const grassTex = this.makeGrassTexture();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(320, 320),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.9, metalness: 0.0 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Subtle earthen battle lane running from slingshot queue to fortress
    const lane = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 6.2),
      new THREE.MeshStandardMaterial({
        map: this.makePathTexture(),
        roughness: 0.94,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(-1.5, 0.015, 0);
    lane.receiveShadow = true;
    this.scene.add(lane);

    // Stone dais beneath the castle so blocks read crisply against ground
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(6.8, 7.25, 0.24, 32),
      new THREE.MeshStandardMaterial({ color: 0x947a4e, roughness: 0.92, envMapIntensity: 0.35 }),
    );
    pad.position.set(9.5, -0.1, 0);
    pad.receiveShadow = true;
    this.scene.add(pad);

    // Slingshot dirt mound
    const mound = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 3.2, 0.2, 24),
      new THREE.MeshStandardMaterial({ color: 0x8b6c40, roughness: 0.94, envMapIntensity: 0.35 }),
    );
    mound.position.set(-13.5, -0.08, 0);
    mound.receiveShadow = true;
    this.scene.add(mound);

    // Rolling distant green hills ringing the horizon
    const hillConfigs: Array<[number, number, number, number, number, number]> = [
      [-42, -3.5, -48, 36, 15, 22],
      [-6, -4.0, -56, 42, 18, 24],
      [34, -4.2, -46, 38, 16, 22],
      [62, -4.0, -14, 28, 14, 34],
      [-58, -4.0, -10, 26, 12, 32],
      [48, -4.5, 36, 30, 12, 26],
      [-48, -4.5, 34, 32, 13, 24],
    ];
    hillConfigs.forEach(([x, y, z, sx, sy, sz], i) => {
      const col = i % 2 === 0 ? 0x358225 : 0x42982c;
      const hill = new THREE.Mesh(
        new THREE.SphereGeometry(1, 24, 16),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.94, envMapIntensity: 0.28 }),
      );
      hill.position.set(x, y, z);
      hill.scale.set(sx, sy, sz);
      hill.receiveShadow = true;
      this.scene.add(hill);
    });
  }

  private buildProps(assets: AssetManager): void {
    // Pine trees
    const pines: Array<[number, number, number, number]> = [
      [-22, -13, 1.35, 0.4],
      [-15, -16, 1.15, 1.2],
      [-6, -18, 1.45, 2.0],
      [18, -14, 1.55, 0.7],
      [25, -8, 1.25, 1.8],
      [24, 9, 1.3, 2.6],
      [-24, 11, 1.2, 0.9],
      [-4, -28, 1.9, 0.3],
      [12, -26, 2.0, 1.5],
      [30, -24, 1.75, 2.2],
    ];
    for (const [x, z, s, r] of pines) {
      const t = assets.clone('prop_tree_pine');
      t.position.set(x, 0, z);
      t.scale.setScalar(s);
      t.rotation.y = r;
      this.scene.add(t);
    }

    // Round oak trees
    const oaks: Array<[number, number, number, number]> = [
      [-20, -7, 1.05, 0.2],
      [2, -15, 1.25, 1.4],
      [13, -12, 1.1, 2.3],
      [21, 1, 1.15, 0.9],
      [-26, 1, 1.08, 1.9],
      [14, 13, 1.0, 2.7],
    ];
    for (const [x, z, s, r] of oaks) {
      const t = assets.clone('prop_tree_round');
      t.position.set(x, 0, z);
      t.scale.setScalar(s);
      t.rotation.y = r;
      this.scene.add(t);
    }

    // Countryside wooden fence along far edge of battle lane
    for (let i = 0; i < 12; i++) {
      const f = assets.clone('prop_fence');
      f.position.set(-18 + i * 2.95, 0, -5.6);
      f.rotation.y = (Math.random() - 0.5) * 0.06;
      this.scene.add(f);
    }

    // Mossy rocks
    const rocks: Array<[number, number, number, number]> = [
      [-10.5, -4.6, 0.95, 0.4],
      [-3.2, 4.9, 0.85, 1.6],
      [4.0, -4.8, 0.72, 2.1],
      [16.2, -3.5, 1.25, 0.8],
      [17.5, 4.5, 0.95, 2.4],
      [-19.5, 5.2, 1.1, 1.1],
    ];
    for (const [x, z, s, r] of rocks) {
      const rk = assets.clone('prop_rock');
      rk.position.set(x, 0, z);
      rk.scale.setScalar(s);
      rk.rotation.y = r;
      this.scene.add(rk);
    }

    // Wildflower grass tufts framing foreground and sides
    const flowers: Array<[number, number, number]> = [
      [-17.2, 3.2, 1.3],
      [-11.8, 3.8, 1.2],
      [-6.8, -3.6, 1.35],
      [-2.5, -3.8, 1.15],
      [1.2, 4.1, 1.4],
      [5.8, 4.3, 1.25],
      [12.8, 4.2, 1.3],
      [15.4, -2.5, 1.2],
      [13.6, -4.2, 1.35],
      [-8.4, 4.5, 1.25],
    ];
    for (const [x, z, s] of flowers) {
      const fl = assets.clone('prop_flower_tuft');
      fl.position.set(x, 0, z);
      fl.scale.setScalar(s);
      fl.rotation.y = Math.random() * Math.PI * 2;
      this.scene.add(fl);
    }

    // Drifting puffy clouds
    const cloudDefs: Array<[number, number, number, number, number]> = [
      [-24, 18, -30, 1.85, 0.45],
      [-4, 21, -38, 2.35, 0.35],
      [18, 17, -28, 1.75, 0.55],
      [34, 22, -42, 2.1, 0.4],
      [-14, 15, 28, 1.65, 0.5],
      [16, 19, 32, 2.0, 0.38],
    ];
    cloudDefs.forEach(([x, y, z, s, speed], idx) => {
      const cl = assets.clone('prop_cloud');
      cl.position.set(x, y, z);
      cl.scale.setScalar(s);
      this.scene.add(cl);
      this.clouds.push({
        mesh: cl,
        speed,
        baseX: x,
        span: 46,
        phase: idx * 1.1,
        baseY: y,
      });
    });
  }

  update(dt: number, elapsed: number): void {
    for (const c of this.clouds) {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > c.baseX + c.span) {
        c.mesh.position.x = c.baseX - c.span;
      }
      c.mesh.position.y = c.baseY + Math.sin(elapsed * 0.35 + c.phase) * 0.25;
    }
  }

  dispose(): void {
    this.envRT?.dispose();
  }
}
