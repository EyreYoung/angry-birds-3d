import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type ModelName =
  | 'bird_red'
  | 'bird_yellow'
  | 'bird_black'
  | 'pig_minion'
  | 'pig_helmet'
  | 'pig_king'
  | 'slingshot'
  | 'slingshot_pouch'
  | 'block_wood_plank'
  | 'block_wood_pillar'
  | 'block_wood_cube'
  | 'block_ice_plank'
  | 'block_ice_cube'
  | 'block_stone_plank'
  | 'block_stone_pillar'
  | 'block_stone_cube'
  | 'block_tnt'
  | 'prop_tree_pine'
  | 'prop_tree_round'
  | 'prop_rock'
  | 'prop_cloud'
  | 'prop_fence'
  | 'prop_flower_tuft'
  | 'debris_wood'
  | 'debris_ice'
  | 'debris_stone'
  | 'debris_feather';

const ALL_MODELS: ModelName[] = [
  'bird_red',
  'bird_yellow',
  'bird_black',
  'pig_minion',
  'pig_helmet',
  'pig_king',
  'slingshot',
  'slingshot_pouch',
  'block_wood_plank',
  'block_wood_pillar',
  'block_wood_cube',
  'block_ice_plank',
  'block_ice_cube',
  'block_stone_plank',
  'block_stone_pillar',
  'block_stone_cube',
  'block_tnt',
  'prop_tree_pine',
  'prop_tree_round',
  'prop_rock',
  'prop_cloud',
  'prop_fence',
  'prop_flower_tuft',
  'debris_wood',
  'debris_ice',
  'debris_stone',
  'debris_feather',
];

export class AssetManager {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<ModelName, THREE.Group>();

  async loadAll(onProgress?: (loaded: number, total: number, current: string) => void): Promise<void> {
    let loaded = 0;
    const total = ALL_MODELS.length;

    await Promise.all(
      ALL_MODELS.map(async (name) => {
        const gltf = await this.loader.loadAsync(`/models/${name}.glb`);
        const root = gltf.scene;
        this.enhanceModel(name, root);
        this.cache.set(name, root);
        loaded++;
        onProgress?.(loaded, total, name);
      }),
    );
  }

  private enhanceModel(name: ModelName, root: THREE.Group): void {
    const isIce = name.includes('ice');
    const isCloud = name === 'prop_cloud';

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = !isCloud;
      obj.receiveShadow = !isCloud;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const enhanced = mats.map((raw) => {
        if (isIce && raw instanceof THREE.MeshStandardMaterial) {
          return new THREE.MeshPhysicalMaterial({
            name: raw.name,
            map: raw.map,
            color: raw.color.clone().lerp(new THREE.Color(0x88dcff), 0.22),
            roughness: 0.08,
            roughnessMap: raw.roughnessMap,
            metalness: 0.06,
            transparent: true,
            opacity: 0.76,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.15,
            side: THREE.FrontSide,
            depthWrite: true,
          });
        }
        if (raw instanceof THREE.MeshStandardMaterial) {
          // Strip Blender 5.3 glTF-exported raw grayscale bump masquerading as tangent normalMap
          raw.normalMap = null;
          raw.normalScale.set(1, 1);

          const isMetallic = raw.metalness > 0.35;
          raw.envMapIntensity = isCloud
            ? 0.25
            : isMetallic
              ? 1.05
              : name.startsWith('bird_') || name.startsWith('pig_')
                ? 0.62
                : 0.38;
          if (raw.map) {
            raw.map.anisotropy = 4;
          }
          if (name === 'block_tnt' && raw.name === 'TNTCrate') {
            raw.roughness = 0.56;
          }
        }
        return raw;
      });
      obj.material = Array.isArray(obj.material) ? enhanced : enhanced[0];
    });
  }

  /**
   * Clones a loaded GLB with independent material instances so damage tinting
   * on one block or pig never leaks to siblings.
   */
  clone(name: ModelName, uniqueMaterials = false): THREE.Group {
    const proto = this.cache.get(name);
    if (!proto) {
      throw new Error(`Model not loaded: ${name}`);
    }
    const copy = proto.clone(true);
    if (uniqueMaterials) {
      copy.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => m.clone());
        } else {
          obj.material = obj.material.clone();
        }
      });
    }
    return copy;
  }
}
