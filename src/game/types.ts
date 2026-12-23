export type BirdType = 'red' | 'yellow' | 'black';
export type PigType = 'minion' | 'helmet' | 'king';
export type BlockMaterialType = 'wood' | 'ice' | 'stone' | 'tnt';

export type GameState =
  | 'LOADING'
  | 'AIMING'
  | 'FLYING'
  | 'SETTLING'
  | 'VICTORY'
  | 'FAILED';

export type CameraPreset = 'slingshot' | 'overview' | 'castle';

export interface BlockSpec {
  id?: string;
  model:
    | 'block_wood_plank'
    | 'block_wood_pillar'
    | 'block_wood_cube'
    | 'block_ice_plank'
    | 'block_ice_cube'
    | 'block_stone_plank'
    | 'block_stone_pillar'
    | 'block_stone_cube'
    | 'block_tnt';
  material: BlockMaterialType;
  /** Exact world position (center of box) */
  pos: [number, number, number];
  /** Optional Y rotation in radians */
  rotY?: number;
  /** Optional size override [w, h, d]; defaults to model exact size */
  size?: [number, number, number];
}

export interface PigSpec {
  type: PigType;
  /** Exact world position (center of sphere) */
  pos: [number, number, number];
  rotY?: number;
}

export interface LevelSpec {
  id: number;
  name: string;
  subtitle: string;
  birds: BirdType[];
  blocks: BlockSpec[];
  pigs: PigSpec[];
  /** Score thresholds for 1, 2, 3 stars */
  starThresholds: [number, number, number];
}

export const BLOCK_SIZES: Record<BlockSpec['model'], [number, number, number]> = {
  block_wood_plank: [3.2, 0.42, 0.85],
  block_wood_pillar: [0.48, 2.4, 0.48],
  block_wood_cube: [0.95, 0.95, 0.95],
  block_ice_plank: [2.8, 0.38, 0.8],
  block_ice_cube: [0.9, 0.9, 0.9],
  block_stone_plank: [3.2, 0.5, 0.9],
  block_stone_pillar: [0.58, 2.4, 0.58],
  block_stone_cube: [1.0, 1.0, 1.0],
  block_tnt: [1.05, 1.05, 1.05],
};

export const BIRD_STATS: Record<
  BirdType,
  { radius: number; mass: number; label: string; skill: string; color: string }
> = {
  red: {
    radius: 0.55,
    mass: 4.6,
    label: '怒红鸟',
    skill: '均衡重击',
    color: '#e02424',
  },
  yellow: {
    radius: 0.55,
    mass: 3.4,
    label: '闪电黄',
    skill: '点击/空格 极速冲刺',
    color: '#facc15',
  },
  black: {
    radius: 0.68,
    mass: 7.5,
    label: '炸弹黑',
    skill: '点击/空格 震撼引爆',
    color: '#22262e',
  },
};

export const PIG_STATS: Record<
  PigType,
  { radius: number; mass: number; hp: number; score: number }
> = {
  minion: { radius: 0.52, mass: 2.2, hp: 18, score: 5000 },
  helmet: { radius: 0.6, mass: 3.2, hp: 38, score: 7500 },
  king: { radius: 0.78, mass: 4.8, hp: 62, score: 12000 },
};

export const BLOCK_STATS: Record<
  BlockMaterialType,
  { density: number; hp: number; score: number; damageColor: number }
> = {
  ice: { density: 0.65, hp: 14, score: 450, damageColor: 0xaedcf5 },
  wood: { density: 0.9, hp: 30, score: 650, damageColor: 0x8a5b32 },
  stone: { density: 2.1, hp: 74, score: 950, damageColor: 0x565a5e },
  tnt: { density: 0.95, hp: 9, score: 1200, damageColor: 0xff6b35 },
};

export const SLINGSHOT_POS = { x: -13.5, y: 0, z: 0 } as const;
export const SLINGSHOT_ANCHOR = { x: -13.5, y: 3.15, z: 0 } as const;
export const FORK_HALF_SPAN_Z = 0.72;
export const CASTLE_CENTER_X = 9.5;
