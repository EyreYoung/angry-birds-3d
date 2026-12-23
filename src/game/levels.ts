import type { LevelSpec } from './types';

/**
 * Mathematically grounded 3D levels — zero initial overlap, zero floating pieces.
 *
 * Exact heights:
 *   wood_pillar: 2.40   wood_plank: 0.42 (0.85 deep)   wood_cube: 0.95
 *   stone_pillar: 2.40  stone_plank: 0.50 (0.90 deep)  stone_cube: 1.00
 *   ice_plank: 0.38 (0.80 deep, 2.80 long)  ice_cube: 0.90  tnt: 1.05
 * Exact pig radii:
 *   minion: 0.52  helmet: 0.60  king: 0.78
 */

const CX = 9.5;

export const LEVELS: LevelSpec[] = [
  // -------------------------------------------------------------------------
  // Level 1: 绿野木屋 — wooden & crystal watchtower with TNT surprise
  // -------------------------------------------------------------------------
  {
    id: 1,
    name: '绿野木屋',
    subtitle: '木石哨塔 · 2 只绿猪',
    birds: ['red', 'yellow', 'red'],
    starThresholds: [14000, 22000, 30000],
    blocks: [
      // Front ice barrier
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 3.25, 0.45, 0] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 3.25, 1.35, 0] },

      // Ground pillars (base 0 -> top 2.40)
      { model: 'block_wood_pillar', material: 'wood', pos: [CX - 1.25, 1.2, -1.0] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 1.25, 1.2, -1.0] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX - 1.25, 1.2, 1.0] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 1.25, 1.2, 1.0] },

      // Deck beams (base 2.40 -> top 2.82)
      { model: 'block_wood_plank', material: 'wood', pos: [CX, 2.61, -1.0] },
      { model: 'block_wood_plank', material: 'wood', pos: [CX, 2.61, 1.0] },

      // Full glass cross-floor (rotated 90°, spans z=[-1.4, +1.4], base 2.82 -> top 3.20)
      { model: 'block_ice_plank', material: 'ice', pos: [CX - 0.95, 3.01, 0], rotY: Math.PI / 2 },
      { model: 'block_ice_plank', material: 'ice', pos: [CX, 3.01, 0], rotY: Math.PI / 2 },
      { model: 'block_ice_plank', material: 'ice', pos: [CX + 0.95, 3.01, 0], rotY: Math.PI / 2 },

      // TNT inside ground hall next to pig
      { model: 'block_tnt', material: 'tnt', pos: [CX + 0.55, 0.525, 0] },

      // Second floor lookout (base 3.20 -> top 5.60)
      { model: 'block_wood_pillar', material: 'wood', pos: [CX - 0.95, 4.4, 0] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 0.95, 4.4, 0] },
      // Roof beam (base 5.60 -> top 6.02)
      { model: 'block_wood_plank', material: 'wood', pos: [CX, 5.81, 0] },

      // Top ice battlements (base 6.02 -> top 6.92)
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 0.9, 6.47, 0] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX + 0.9, 6.47, 0] },

      // Rear stone support cubes
      { model: 'block_stone_cube', material: 'stone', pos: [CX + 2.85, 0.5, -0.75] },
      { model: 'block_stone_cube', material: 'stone', pos: [CX + 2.85, 0.5, 0.75] },
      { model: 'block_wood_cube', material: 'wood', pos: [CX + 2.85, 1.475, 0] },
    ],
    pigs: [
      { type: 'minion', pos: [CX - 0.52, 0.52, 0] },
      { type: 'minion', pos: [CX, 3.72, 0] },
    ],
  },

  // -------------------------------------------------------------------------
  // Level 2: 冰晶双塔 — twin stone/ice towers linked by bridge + Helmet Pig
  // -------------------------------------------------------------------------
  {
    id: 2,
    name: '冰晶双塔',
    subtitle: '双塔连桥 · 连锁 TNT',
    birds: ['yellow', 'red', 'black', 'red'],
    starThresholds: [22000, 34000, 44000],
    blocks: [
      // Left tower (center CX - 2.35, base 0 -> deck top 2.90)
      { model: 'block_stone_pillar', material: 'stone', pos: [CX - 3.5, 1.2, -0.95] },
      { model: 'block_stone_pillar', material: 'stone', pos: [CX - 1.2, 1.2, -0.95] },
      { model: 'block_stone_pillar', material: 'stone', pos: [CX - 3.5, 1.2, 0.95] },
      { model: 'block_stone_pillar', material: 'stone', pos: [CX - 1.2, 1.2, 0.95] },
      { model: 'block_stone_plank', material: 'stone', pos: [CX - 2.35, 2.65, -0.95] },
      { model: 'block_stone_plank', material: 'stone', pos: [CX - 2.35, 2.65, 0.95] },
      // Left cross floor (base 2.90 -> top 3.28)
      { model: 'block_ice_plank', material: 'ice', pos: [CX - 3.2, 3.09, 0], rotY: Math.PI / 2 },
      { model: 'block_ice_plank', material: 'ice', pos: [CX - 2.35, 3.09, 0], rotY: Math.PI / 2 },
      { model: 'block_ice_plank', material: 'ice', pos: [CX - 1.5, 3.09, 0], rotY: Math.PI / 2 },

      // Left upper ice cage (base 3.28)
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 3.15, 3.73, 0] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 1.55, 3.73, 0] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 3.15, 4.63, 0] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 1.55, 4.63, 0] },
      { model: 'block_ice_plank', material: 'ice', pos: [CX - 2.35, 5.27, 0] },

      // Right tower (center CX + 2.35, matching deck top 2.90 -> cross floor top 3.28)
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 1.2, 1.2, -0.95] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 3.5, 1.2, -0.95] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 1.2, 1.2, 0.95] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 3.5, 1.2, 0.95] },
      { model: 'block_stone_plank', material: 'stone', pos: [CX + 2.35, 2.65, -0.95] },
      { model: 'block_stone_plank', material: 'stone', pos: [CX + 2.35, 2.65, 0.95] },
      { model: 'block_ice_plank', material: 'ice', pos: [CX + 1.5, 3.09, 0], rotY: Math.PI / 2 },
      { model: 'block_ice_plank', material: 'ice', pos: [CX + 2.35, 3.09, 0], rotY: Math.PI / 2 },
      { model: 'block_ice_plank', material: 'ice', pos: [CX + 3.2, 3.09, 0], rotY: Math.PI / 2 },

      // Right upper wood frame (base 3.28)
      { model: 'block_wood_cube', material: 'wood', pos: [CX + 1.55, 3.755, 0] },
      { model: 'block_wood_cube', material: 'wood', pos: [CX + 3.15, 3.755, 0] },
      { model: 'block_wood_plank', material: 'wood', pos: [CX + 2.35, 4.44, 0] },

      // Ground courtyard TNT chain & central bridge (resting evenly at y = 3.28)
      { model: 'block_tnt', material: 'tnt', pos: [CX - 2.35, 0.525, 0] },
      { model: 'block_tnt', material: 'tnt', pos: [CX, 0.525, 0] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX, 1.5, 0] },
      { model: 'block_wood_plank', material: 'wood', pos: [CX, 3.49, 0] },
    ],
    pigs: [
      { type: 'minion', pos: [CX + 2.35, 0.52, 0] },
      { type: 'minion', pos: [CX - 2.35, 3.8, 0] },
      { type: 'helmet', pos: [CX, 4.3, 0] },
    ],
  },

  // -------------------------------------------------------------------------
  // Level 3: 猪王堡垒 — grand 3-tier fortress protecting King Pig
  // -------------------------------------------------------------------------
  {
    id: 3,
    name: '猪王堡垒',
    subtitle: '三层石木要塞 · 猪王亲征',
    birds: ['yellow', 'black', 'red', 'black', 'yellow'],
    starThresholds: [32000, 46000, 58000],
    blocks: [
      // Outer bastion shield wall
      { model: 'block_stone_cube', material: 'stone', pos: [CX - 4.2, 0.5, -1.2] },
      { model: 'block_stone_cube', material: 'stone', pos: [CX - 4.2, 0.5, 0.0] },
      { model: 'block_stone_cube', material: 'stone', pos: [CX - 4.2, 0.5, 1.2] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 4.2, 1.45, -0.65] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 4.2, 1.45, 0.65] },

      // Ground tier stone keep (base 0 -> top 2.40)
      { model: 'block_stone_pillar', material: 'stone', pos: [CX - 2.0, 1.2, -1.35] },
      { model: 'block_stone_pillar', material: 'stone', pos: [CX, 1.2, -1.35] },
      { model: 'block_stone_pillar', material: 'stone', pos: [CX + 2.0, 1.2, -1.35] },
      { model: 'block_stone_pillar', material: 'stone', pos: [CX - 2.0, 1.2, 1.35] },
      { model: 'block_stone_pillar', material: 'stone', pos: [CX, 1.2, 1.35] },
      { model: 'block_stone_pillar', material: 'stone', pos: [CX + 2.0, 1.2, 1.35] },

      // Ground ceiling stone slabs (zero overlap: gap 0.04 at x = CX, top 2.90)
      { model: 'block_stone_plank', material: 'stone', pos: [CX - 1.62, 2.65, -1.35] },
      { model: 'block_stone_plank', material: 'stone', pos: [CX + 1.62, 2.65, -1.35] },
      { model: 'block_stone_plank', material: 'stone', pos: [CX - 1.62, 2.65, 1.35] },
      { model: 'block_stone_plank', material: 'stone', pos: [CX + 1.62, 2.65, 1.35] },

      // Cross beams on tier 1 top (spans z=[-1.6, +1.6], base 2.90 -> top 3.32)
      { model: 'block_wood_plank', material: 'wood', pos: [CX - 1.45, 3.11, 0], rotY: Math.PI / 2 },
      { model: 'block_wood_plank', material: 'wood', pos: [CX, 3.11, 0], rotY: Math.PI / 2 },
      { model: 'block_wood_plank', material: 'wood', pos: [CX + 1.45, 3.11, 0], rotY: Math.PI / 2 },

      // Twin TNTs flanking ground minion pigs
      { model: 'block_tnt', material: 'tnt', pos: [CX - 1.0, 0.525, 0] },
      { model: 'block_tnt', material: 'tnt', pos: [CX + 1.0, 0.525, 0] },

      // Second tier wooden gallery (base 3.32 -> top 5.72)
      { model: 'block_wood_pillar', material: 'wood', pos: [CX - 1.4, 4.52, -0.75] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 1.4, 4.52, -0.75] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX - 1.4, 4.52, 0.75] },
      { model: 'block_wood_pillar', material: 'wood', pos: [CX + 1.4, 4.52, 0.75] },
      // Tier 2 roof (top 6.14)
      { model: 'block_wood_plank', material: 'wood', pos: [CX, 5.93, -0.75] },
      { model: 'block_wood_plank', material: 'wood', pos: [CX, 5.93, 0.75] },
      // Tier 2 cross ice floor (base 6.14 -> top 6.52)
      { model: 'block_ice_plank', material: 'ice', pos: [CX - 1.0, 6.33, 0], rotY: Math.PI / 2 },
      { model: 'block_ice_plank', material: 'ice', pos: [CX, 6.33, 0], rotY: Math.PI / 2 },
      { model: 'block_ice_plank', material: 'ice', pos: [CX + 1.0, 6.33, 0], rotY: Math.PI / 2 },

      // Crown pavilion holding King Pig (base 6.52 -> top 7.84)
      { model: 'block_ice_cube', material: 'ice', pos: [CX - 1.05, 6.97, 0] },
      { model: 'block_ice_cube', material: 'ice', pos: [CX + 1.05, 6.97, 0] },
      { model: 'block_wood_plank', material: 'wood', pos: [CX, 7.63, 0] },
    ],
    pigs: [
      { type: 'minion', pos: [CX, 0.52, -0.58] },
      { type: 'minion', pos: [CX, 0.52, 0.58] },
      { type: 'helmet', pos: [CX, 3.92, 0] },
      { type: 'king', pos: [CX, 8.62, 0] },
    ],
  },
];
