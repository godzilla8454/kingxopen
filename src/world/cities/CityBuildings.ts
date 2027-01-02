import * as THREE from 'three';
import { pick, range, type Random } from '../../core/random';
import type { GroundBox } from '../../vehicle/WorldColliders';
import type { DistrictId, Rect } from './CityTypes';
import { colored, gableRoof, rectBox, worldBox } from './CityGeometry';
import { pointInRect } from './CityBlocks';
import { parcelRects, SIDEWALK_W, type CityPlan } from './CityPlan';
import type { PartBin } from './PartBin';

export type BuildingType =
  | 'tower'
  | 'office'
  | 'hotel'
  | 'shop'
  | 'restaurant'
  | 'house'
  | 'apartment'
  | 'garage'
  | 'warehouse'
  | 'cinema'
  | 'arcade'
  | 'farmhouse'
  | 'shed';

export type Side = 'n' | 's' | 'e' | 'w';

export interface Building {
  type: BuildingType;
  district: DistrictId;
  rect: Rect;
  h: number;
  front: Side;
}

/** Palettes per district. Each district has its own look. */
export interface Palette {
  walls: string[];
  glass: string[];
  roof: string[];
}

export const PALETTE: Record<DistrictId, Palette> = {
  downtown: { walls: ['#8a9aab', '#7f8fa0', '#6e7f91', '#9aa7b4'], glass: ['#5f7d91', '#4c6a7e', '#6a8ea3'], roof: ['#4b4f57', '#3d4248'] },
  commercial: { walls: ['#e8e2d4', '#d8cdb6', '#efe9dc', '#cfc5b0'], glass: ['#4e6b7a', '#5a7583'], roof: ['#6d6a64', '#5b5953'] },
  residential: { walls: ['#e6d8bd', '#c9a27a', '#b5654a', '#d9c8a8', '#a86b4f'], glass: ['#4e6b7a'], roof: ['#5a4a44', '#4b4f57', '#6b3f35'] },
  industrial: { walls: ['#8c9096', '#7b8087', '#9a9ea4', '#6f757c'], glass: ['#4d6370'], roof: ['#5b6066', '#4a4e54'] },
  entertainment: { walls: ['#3b6a92', '#8a3d4f', '#3d7a6a', '#d9c8a8', '#5c4f8a'], glass: ['#3f6b80'], roof: ['#3d4248'] },
  outskirts: { walls: ['#d7cfb8', '#c9b89a', '#b9b2a2'], glass: ['#4e6b7a'], roof: ['#6b3f35', '#5a4a44'] },
};

export const ACCENTS = ['#b23a3a', '#1f5f8b', '#d49a1c', '#2f7a57', '#7a3f8c', '#e0e0dc'];
const DOOR = '#2b2a28';
const STOREFRONT = '#2c3a45';
const PARAPET = '#5c5f65';
const AC = '#9ea4aa';

export interface DistrictRule {
  lot: [number, number];
  maxDepth: number;
  types: [BuildingType, number][];
  /** Height range for the types in this district. */
  heights: Partial<Record<BuildingType, [number, number]>>;
}

const RULES: Record<DistrictId, DistrictRule> = {
  downtown: {
    lot: [24, 34],
    maxDepth: 46,
    types: [['tower', 0.3], ['office', 0.45], ['hotel', 0.25]],
    heights: { tower: [80, 150], office: [36, 70], hotel: [45, 90] },
  },
  commercial: {
    lot: [18, 28],
    maxDepth: 32,
    types: [['shop', 0.45], ['office', 0.3], ['restaurant', 0.25]],
    heights: { shop: [6, 9], office: [16, 34], restaurant: [5.5, 7.5] },
  },
  residential: {
    lot: [14, 21],
    maxDepth: 26,
    types: [['house', 0.45], ['apartment', 0.35], ['garage', 0.2]],
    heights: { house: [6.2, 6.8], apartment: [18, 27], garage: [3.2, 3.2] },
  },
  industrial: {
    lot: [36, 52],
    maxDepth: 70,
    types: [['warehouse', 0.8], ['office', 0.2]],
    heights: { warehouse: [9, 14], office: [10, 14] },
  },
  entertainment: {
    lot: [24, 36],
    maxDepth: 50,
    types: [['cinema', 0.45], ['hotel', 0.35], ['arcade', 0.2]],
    heights: { cinema: [12, 18], hotel: [28, 48], arcade: [6, 8] },
  },
  outskirts: {
    lot: [28, 40],
    maxDepth: 40,
    types: [['farmhouse', 0.6], ['shed', 0.4]],
    heights: { farmhouse: [6, 6.5], shed: [5, 6] },
  },
};

/** Per-city look: which building types and heights each district gets, and its palette. */
export interface BuildingStyle {
  rules: Record<DistrictId, DistrictRule>;
  palette: Record<DistrictId, Palette>;
}

export const KING_BUILDING_STYLE: BuildingStyle = { rules: RULES, palette: PALETTE };

function weightedPick(rnd: Random, table: [BuildingType, number][]): BuildingType {
  const total = table.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * total;
  for (const [t, w] of table) {
    r -= w;
    if (r <= 0) return t;
  }
  return table[table.length - 1][0];
}

/** Splits a span into lots of random width in [min, max]; the remainder is folded into the last lot. */
function splitSpan(a: number, b: number, min: number, max: number, rnd: Random): [number, number][] {
  const out: [number, number][] = [];
  let cur = a;
  while (b - cur > max + min) {
    const w = range(rnd, min, max);
    out.push([cur, cur + w]);
    cur += w;
  }
  if (b - cur > 0) {
    if (out.length && b - cur < min) out[out.length - 1][1] = b;
    else out.push([cur, b]);
  }
  return out;
}

/** Which side of the footprint faces a road, so the door and shopfront point at the street. */
function frontSide(r: Rect, roads: readonly Rect[], rnd: Random): Side {
  const probe = 5;
  const mx = (r.x0 + r.x1) / 2;
  const mz = (r.z0 + r.z1) / 2;
  const sides: [Side, number, number][] = [
    ['n', mx, r.z0 - probe],
    ['s', mx, r.z1 + probe],
    ['w', r.x0 - probe, mz],
    ['e', r.x1 + probe, mz],
  ];
  const onRoad = sides.filter(([, x, z]) => roads.some((rd) => pointInRect(rd, x, z)));
  if (onRoad.length) return pick(rnd, onRoad)[0];
  return pick(rnd, ['n', 's', 'e', 'w'] as Side[]);
}

/**
 * A thin slab standing on one face of a footprint, projecting outward. `f0..f1` are
 * fractions of the face length (0 = start, 1 = end).
 */
function faceSlab(
  r: Rect,
  side: Side,
  f0: number,
  f1: number,
  y0: number,
  y1: number,
  protrude: number,
  color: string,
): THREE.BufferGeometry {
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  if (side === 'n' || side === 's') {
    const x0 = r.x0 + w * f0;
    const x1 = r.x0 + w * f1;
    const z0 = side === 'n' ? r.z0 - protrude : r.z1;
    const z1 = side === 'n' ? r.z0 : r.z1 + protrude;
    return worldBox(x0, x1, y0, y1, z0, z1, color);
  }
  const z0 = r.z0 + d * f0;
  const z1 = r.z0 + d * f1;
  const x0 = side === 'w' ? r.x0 - protrude : r.x1;
  const x1 = side === 'w' ? r.x0 : r.x1 + protrude;
  return worldBox(x0, x1, y0, y1, z0, z1, color);
}

/** Builds one building and registers its geometry and its camera occluder. */
function buildBuilding(
  pal: Palette,
  b: Building,
  bin: PartBin,
  rnd: Random,
  detail: boolean,
  occluders: GroundBox[],
): void {
  const wall = pick(rnd, pal.walls);
  const roof = pick(rnd, pal.roof);
  const accent = pick(rnd, ACCENTS);
  const r = b.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const add = (kind: 'facade' | 'plain', geo: THREE.BufferGeometry): void => bin.add(kind, cx, cz, geo);
  occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: b.h });

  switch (b.type) {
    case 'tower': {
      const glass = pick(rnd, pal.glass);
      add('facade', rectBox(r, 0, 9, '#9ba2a8'));
      const inset = range(rnd, 2, 5);
      const shaft = { x0: r.x0 + inset, x1: r.x1 - inset, z0: r.z0 + inset, z1: r.z1 - inset };
      add('facade', rectBox(shaft, 9, b.h - 7, glass));
      const crown = { x0: shaft.x0 + 3, x1: shaft.x1 - 3, z0: shaft.z0 + 3, z1: shaft.z1 - 3 };
      add('facade', rectBox(crown, b.h - 7, b.h - 2, glass));
      add('plain', rectBox(crown, b.h - 2, b.h + 0.4, roof));
      if (rnd() < 0.6) add('plain', cylinderOn(cx, cz, 0.18, b.h + 0.4, b.h + 11, wall));
      break;
    }
    case 'office': {
      add('facade', rectBox(r, 0, b.h, pick(rnd, pal.glass)));
      add('plain', rectBox(r, b.h, b.h + 0.5, roof));
      if (detail) addAcUnits(add, r, b.h + 0.5, rnd);
      break;
    }
    case 'hotel': {
      const glass = pick(rnd, pal.glass);
      add('facade', rectBox(r, 0, b.h, glass));
      // Coloured bands at the base and the roofline.
      add('plain', rectBox({ x0: r.x0 - 0.3, x1: r.x1 + 0.3, z0: r.z0 - 0.3, z1: r.z1 + 0.3 }, 0, 1.2, accent));
      add('plain', rectBox({ x0: r.x0 - 0.3, x1: r.x1 + 0.3, z0: r.z0 - 0.3, z1: r.z1 + 0.3 }, b.h - 1.2, b.h, accent));
      add('plain', rectBox(r, b.h, b.h + 0.5, roof));
      break;
    }
    case 'shop':
    case 'restaurant':
    case 'arcade': {
      const h = b.h;
      add('facade', rectBox(r, 0, h, wall));
      add('plain', faceSlab(r, b.front, 0.08, 0.92, 0.3, 3.0, 0.05, STOREFRONT));
      const awning = b.type === 'restaurant' ? accent : pick(rnd, ACCENTS);
      add('plain', faceSlab(r, b.front, 0.04, 0.96, 3.1, 3.5, 1.4, awning));
      add('plain', faceSlab(r, b.front, 0.15, 0.85, h - 1.6, h - 0.4, 0.35, accent));
      add('plain', rectBox(r, h, h + 0.45, roof));
      break;
    }
    case 'house':
    case 'farmhouse': {
      const eave = b.h - 2.6;
      add('facade', rectBox(r, 0, eave, wall));
      for (const g of gableRoof(r, eave, 2.6, roof, wall)) add('plain', g);
      add('plain', faceSlab(r, b.front, 0.35, 0.55, 0, 2.2, 0.08, DOOR));
      if (rnd() < 0.5) {
        const c = { x0: r.x1 - 2.2, x1: r.x1 - 1.2, z0: r.z0 + 2, z1: r.z0 + 3.2 };
        add('plain', rectBox(c, eave + 1.2, b.h + 1.6, '#6e5a52')); // chimney
      }
      break;
    }
    case 'apartment': {
      const h = b.h;
      add('facade', rectBox(r, 0, h, wall));
      add('plain', rectBox(r, h, h + 0.5, roof));
      if (detail) addBalconies(add, b, rnd);
      break;
    }
    case 'garage': {
      add('plain', rectBox(r, 0, b.h, wall));
      add('plain', rectBox(r, b.h, b.h + 0.3, roof));
      add('plain', faceSlab(r, b.front, 0.18, 0.82, 0.2, 2.5, 0.06, DOOR));
      break;
    }
    case 'warehouse': {
      add('plain', rectBox(r, 0, b.h, wall));
      add('plain', rectBox(r, b.h, b.h + 0.35, roof));
      // Parapet around the roof.
      const t = 0.5;
      add('plain', rectBox({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z0 + t }, b.h + 0.35, b.h + 1.1, PARAPET));
      add('plain', rectBox({ x0: r.x0, x1: r.x1, z0: r.z1 - t, z1: r.z1 }, b.h + 0.35, b.h + 1.1, PARAPET));
      add('plain', rectBox({ x0: r.x0, x1: r.x0 + t, z0: r.z0, z1: r.z1 }, b.h + 0.35, b.h + 1.1, PARAPET));
      add('plain', rectBox({ x0: r.x1 - t, x1: r.x1, z0: r.z0, z1: r.z1 }, b.h + 0.35, b.h + 1.1, PARAPET));
      // Roll-up loading doors on the front.
      add('plain', faceSlab(r, b.front, 0.12, 0.38, 0, 4.2, 0.06, '#3b4046'));
      add('plain', faceSlab(r, b.front, 0.62, 0.88, 0, 4.2, 0.06, '#3b4046'));
      break;
    }
    case 'cinema': {
      add('plain', rectBox(r, 0, b.h, wall));
      add('plain', rectBox(r, b.h, b.h + 0.4, roof));
      add('plain', faceSlab(r, b.front, 0.1, 0.9, b.h * 0.55, b.h * 0.55 + 1.8, 0.45, accent));
      add('plain', faceSlab(r, b.front, 0.3, 0.7, 0.3, 3.2, 0.1, STOREFRONT));
      break;
    }
    case 'shed': {
      add('plain', rectBox(r, 0, b.h, wall));
      add('plain', rectBox(r, b.h, b.h + 0.3, roof));
      add('plain', faceSlab(r, b.front, 0.25, 0.75, 0, 3.6, 0.06, '#4a5058'));
      break;
    }
  }
}

function cylinderOn(x: number, z: number, radius: number, y0: number, y1: number, color: string): THREE.BufferGeometry {
  return colored(new THREE.CylinderGeometry(radius, radius, y1 - y0, 6).translate(x, (y0 + y1) / 2, z), color);
}

function addAcUnits(add: (k: 'facade' | 'plain', g: THREE.BufferGeometry) => void, r: Rect, y: number, rnd: Random): void {
  const n = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const x = r.x0 + 3 + rnd() * Math.max(1, r.x1 - r.x0 - 6);
    const z = r.z0 + 3 + rnd() * Math.max(1, r.z1 - r.z0 - 6);
    add('plain', worldBox(x, x + 2.2, y, y + 1.4, z, z + 1.6, AC));
  }
}

/** Balconies on the front face of an apartment: one slab and railing per floor per bay. */
function addBalconies(add: (k: 'facade' | 'plain', g: THREE.BufferGeometry) => void, b: Building, rnd: Random): void {
  const floors = Math.floor((b.h - 2) / 3);
  const bays = Math.max(2, Math.floor((b.rect.x1 - b.rect.x0) / 5));
  for (let f = 1; f <= floors; f++) {
    const y = f * 3 + 0.2;
    for (let k = 0; k < bays; k++) {
      if (rnd() < 0.25) continue;
      const f0 = (k + 0.2) / bays;
      const f1 = (k + 0.8) / bays;
      add('plain', faceSlab(b.rect, b.front, f0, f1, y, y + 0.18, 1.2, '#cfc8bc'));
      add('plain', faceRail(b.rect, b.front, f0, f1, y));
    }
  }
}

/** Thin railing along the outer edge of a balcony (visual only). */
function faceRail(r: Rect, side: Side, f0: number, f1: number, y: number): THREE.BufferGeometry {
  return faceSlab(r, side, f0, f1, y + 0.18, y + 1.0, 1.25, '#7f8790');
}

/**
 * Splits each parcel (block minus landmark sites) into lots along its long side, and
 * places one building per lot. Occasional empty lots keep the streets varied.
 * Returns the buildings (for the camera occluders and the tests).
 */
export function buildParcels(
  plan: CityPlan,
  bin: PartBin,
  rnd: Random,
  detail: boolean,
  occluders: GroundBox[],
  style: BuildingStyle = KING_BUILDING_STYLE,
): Building[] {
  const buildings: Building[] = [];
  const roadRects = plan.roads;

  for (const { block, parts } of parcelRects(plan)) {
    for (const part of parts) {
      const inner: Rect = {
        x0: part.x0 + SIDEWALK_W,
        x1: part.x1 - SIDEWALK_W,
        z0: part.z0 + SIDEWALK_W,
        z1: part.z1 - SIDEWALK_W,
      };
      if (inner.x1 - inner.x0 < 8 || inner.z1 - inner.z0 < 8) continue;
      const district = plan.districtOf((block.x0 + block.x1) / 2, (block.z0 + block.z1) / 2);
      const rule = style.rules[district];
      const alongX = inner.x1 - inner.x0 >= inner.z1 - inner.z0;
      const long = alongX ? [inner.x0, inner.x1] : [inner.z0, inner.z1];
      const short = alongX ? [inner.z0, inner.z1] : [inner.x0, inner.x1];
      const depth = short[1] - short[0];
      const rows = Math.max(1, Math.ceil(depth / rule.maxDepth));
      const rowDepth = (depth - (rows - 1) * 3) / rows;

      for (const [a, b] of splitSpan(long[0], long[1], rule.lot[0], rule.lot[1], rnd)) {
        for (let row = 0; row < rows; row++) {
          const s0 = short[0] + row * (rowDepth + 3);
          const s1 = s0 + rowDepth;
          if (rnd() < 0.08) continue; // empty lot: car park, garden
          const gap = 1 + rnd() * 1.5;
          const lot: Rect = alongX
            ? { x0: a + gap, x1: b - gap, z0: s0 + gap, z1: s1 - gap }
            : { x0: s0 + gap, x1: s1 - gap, z0: a + gap, z1: b - gap };
          if (lot.x1 - lot.x0 < 6 || lot.z1 - lot.z0 < 6) continue;

          const type = weightedPick(rnd, rule.types);
          const [hMin, hMax] = rule.heights[type] ?? [6, 8];
          const h = range(rnd, hMin, hMax);
          const front = frontSide(lot, roadRects, rnd);
          const building: Building = { type, district, rect: lot, h, front };
          buildBuilding(style.palette[district], building, bin, rnd, detail, occluders);
          buildings.push(building);
        }
      }
    }
  }
  return buildings;
}
