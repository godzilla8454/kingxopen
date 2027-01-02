import * as THREE from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import { range, type Random } from '../../core/random';
import type { QualityPreset } from '../../settings/QualityPresets';
import type { Rect } from './CityTypes';
import { pointInRect } from './CityBlocks';
import type { Building } from './CityBuildings';
import { colored, cylinder, worldBox } from './CityGeometry';
import { parcelRects, roundaboutRect, type CityPlan, type Site } from './CityPlan';
import type { PartBin } from './PartBin';

/** Distance from a block edge to the street furniture (inside the sidewalk band). */
const BAND = 0.9;
/** Distance from a block edge used for probing the road beyond it. */
const PROBE = 0.6;
const TRUNK = '#5b4634';
const CROWN_COLOURS = ['#2f6b34', '#3d7a3a', '#2a5e33', '#4a8a3f', '#356b3c'];

export interface EnvironmentDetail {
  /** Instanced trees: one trunk and one crown mesh. Both are shared by every tree. */
  trees: THREE.InstancedMesh[];
  lampCount: number;
  signalCount: number;
}

/** True when (x, z) is on a drivable road surface. */
function onRoad(plan: CityPlan, x: number, z: number): boolean {
  return plan.roads.some((r) => pointInRect(r, x, z));
}

/** True when the point is inside a landmark footprint (plus a margin). */
function inSite(sites: readonly Site[], x: number, z: number, margin: number): boolean {
  return sites.some((s) => pointInRect(grow(s.rect, margin), x, z));
}

function grow(r: Rect, m: number): Rect {
  return { x0: r.x0 - m, x1: r.x1 + m, z0: r.z0 - m, z1: r.z1 + m };
}

function inBuilding(buildings: readonly Building[], x: number, z: number, margin: number): boolean {
  return buildings.some((b) => pointInRect(grow(b.rect, margin), x, z));
}

/** Width of the road surface at (x, z), taking the smaller dimension of its rectangle. */
function roadWidthAt(plan: CityPlan, x: number, z: number): number {
  const r = plan.roads.find((rr) => pointInRect(rr, x, z));
  if (!r) return 0;
  return Math.min(r.x1 - r.x0, r.z1 - r.z0);
}

type Side = 'w' | 'e' | 'n' | 's';

interface Edge {
  side: Side;
  /** Position (x or z) of the block edge. */
  edge: number;
  /** Extent along the edge. */
  a: number;
  b: number;
  /** Outward unit direction of the edge (x or z). */
  dir: 1 | -1;
  axisX: boolean;
}

function edgesOf(block: Rect, plan: CityPlan): Edge[] {
  const mx = (block.x0 + block.x1) / 2;
  const mz = (block.z0 + block.z1) / 2;
  const list: Edge[] = [
    { side: 'w', edge: block.x0, a: block.z0, b: block.z1, dir: -1, axisX: true },
    { side: 'e', edge: block.x1, a: block.z0, b: block.z1, dir: 1, axisX: true },
    { side: 'n', edge: block.z0, a: block.x0, b: block.x1, dir: -1, axisX: false },
    { side: 's', edge: block.z1, a: block.x0, b: block.x1, dir: 1, axisX: false },
  ];
  // Keep only edges that face a road at their midpoint.
  return list.filter((e) => {
    const probe = e.axisX
      ? onRoad(plan, e.edge + e.dir * PROBE, mz)
      : onRoad(plan, mx, e.edge + e.dir * PROBE);
    return probe;
  });
}

/** Point on an edge: `t` along the edge, `d` metres inside the block. */
function edgePoint(e: Edge, t: number, d: number): { x: number; z: number } {
  const inward = -e.dir * d;
  return e.axisX ? { x: e.edge + inward, z: t } : { x: t, z: e.edge + inward };
}

function probeOutside(e: Edge, t: number): { x: number; z: number } {
  return e.axisX ? { x: e.edge + e.dir * PROBE, z: t } : { x: t, z: e.edge + e.dir * PROBE };
}

/**
 * Builds the street furniture and trees. Everything sits in the sidewalk band next to a
 * road or in a park, so nothing blocks a driving route. Trees are instanced; the rest
 * is merged into the static chunk meshes.
 */
export function buildEnvironment(
  plan: CityPlan,
  bin: PartBin,
  tracker: ResourceTracker,
  rnd: Random,
  q: QualityPreset,
  buildings: readonly Building[],
): EnvironmentDetail {
  const detail: EnvironmentDetail = { trees: [], lampCount: 0, signalCount: 0 };
  const sites = plan.sites;
  const parcels = parcelRects(plan);
  const treeSpots: { x: number; z: number }[] = [];
  const roundabouts = plan.roundabouts.map((r) => grow(roundaboutRect(r), 25));
  const inRoundabout = (x: number, z: number): boolean => roundabouts.some((r) => pointInRect(r, x, z));

  for (const block of plan.blocks) {
    const mx = (block.x0 + block.x1) / 2;
    const mz = (block.z0 + block.z1) / 2;
    const district = plan.districtOf(mx, mz);
    const edges = edgesOf(block, plan);
    const cornerMargin = 8;

    for (const e of edges) {
      const len = e.b - e.a;
      const probe = probeOutside(e, (e.a + e.b) / 2);
      const avenue = roadWidthAt(plan, probe.x, probe.z) >= 18;

      // Lamp posts along the sidewalk band.
      for (let t = e.a + cornerMargin; t <= e.b - cornerMargin; t += q.lampSpacing) {
        const tj = t + range(rnd, -1.2, 1.2);
        const p = edgePoint(e, tj, BAND);
        if (inSite(sites, p.x, p.z, 1) || inRoundabout(p.x, p.z)) continue;
        addLamp(bin, p.x, p.z, e, avenue);
        detail.lampCount++;
      }

      // Benches in the commercial and downtown districts.
      if ((district === 'downtown' || district === 'commercial') && len > 30) {
        for (let t = e.a + 14; t < e.b - 14; t += 40) {
          if (rnd() > 0.45) continue;
          const p = edgePoint(e, t, 1.4);
          if (inSite(sites, p.x, p.z, 1) || inBuilding(buildings, p.x, p.z, 1)) continue;
          addBench(bin, p.x, p.z, e);
        }
      }

      // Bus shelter on avenues in the busier districts.
      if (avenue && (district === 'downtown' || district === 'commercial' || district === 'residential') && len > 40) {
        if (rnd() < 0.35) {
          const t = e.a + len * range(rnd, 0.3, 0.7);
          const p = edgePoint(e, t, 1.6);
          if (!inSite(sites, p.x, p.z, 2) && !inBuilding(buildings, p.x, p.z, 1)) addBusShelter(bin, p.x, p.z, e);
        }
      }

      // Low post-and-rail fences on the outskirts (farm and yard edges).
      if (district === 'outskirts' && len > 20) {
        const inset = 0.6;
        const from = e.a + 4;
        const to = e.b - 4;
        for (let t = from; t <= to; t += 4) {
          const p = edgePoint(e, t, inset);
          if (inSite(sites, p.x, p.z, 1)) continue;
          addFencePost(bin, p.x, p.z);
        }
        const mid = edgePoint(e, (from + to) / 2, inset);
        if (!inSite(sites, mid.x, mid.z, 1)) addFenceRail(bin, e, from, to, inset);
      }

      // Trees on the road-facing sidewalk: about one every 9 m, with a random skip.
      if (district !== 'industrial') {
        for (let t = e.a + 6; t < e.b - 6; t += 9) {
          if (rnd() < 0.55) continue;
          const p = edgePoint(e, t + range(rnd, -1.5, 1.5), 1.8);
          if (inSite(sites, p.x, p.z, 1) || inBuilding(buildings, p.x, p.z, 1)) continue;
          treeSpots.push(p);
        }
      }
    }

    // Traffic signals at intersection corners (both cross roads present).
    const nx = edges.some((e) => e.axisX && e.dir === -1 && e.side === 'w');
    const ex = edges.some((e) => e.axisX && e.dir === 1);
    const nz = edges.some((e) => !e.axisX && e.dir === -1);
    const sz = edges.some((e) => !e.axisX && e.dir === 1);
    const crossX = nx || ex;
    const crossZ = nz || sz;
    if (crossX && crossZ && !inRoundabout(mx, mz)) {
      const wantSignal = district === 'downtown' || district === 'commercial' ? 0.75 : 0.35;
      if (rnd() < wantSignal) {
        const x = nx ? block.x0 + 1.1 : block.x1 - 1.1;
        const z = nz ? block.z0 + 1.1 : block.z1 - 1.1;
        if (!inSite(sites, x, z, 1) && !inRoundabout(x, z)) {
          addSignal(bin, x, z);
          detail.signalCount++;
        }
      }
    }
  }

  // Green areas: park lawns get trees scattered inside the lawn (away from the pond).
  for (const site of plan.sites) {
    if (site.kind !== 'park') continue;
    const r = site.rect;
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    for (let i = 0; i < 70; i++) {
      const x = range(rnd, r.x0 + 2, r.x1 - 2);
      const z = range(rnd, r.z0 + 2, r.z1 - 2);
      if (Math.hypot(x - cx, z - cz) < 11.5) continue;
      if (Math.abs(x - cx) < 2.5 || Math.abs(z - cz) < 2.5) continue;
      treeSpots.push({ x, z });
    }
  }

  // Outskirts: scattered trees away from buildings and roads.
  for (const { block, parts } of parcels) {
    if (plan.districtOf((block.x0 + block.x1) / 2, (block.z0 + block.z1) / 2) !== 'outskirts') continue;
    for (const part of parts) {
      const count = Math.floor(((part.x1 - part.x0) * (part.z1 - part.z0)) / 900);
      for (let i = 0; i < count; i++) {
        const x = range(rnd, part.x0 + 2, part.x1 - 2);
        const z = range(rnd, part.z0 + 2, part.z1 - 2);
        if (inSite(sites, x, z, 2) || inBuilding(buildings, x, z, 3) || onRoad(plan, x, z)) continue;
        treeSpots.push({ x, z });
      }
    }
  }

  // Cap the tree count by quality (the same budget as the old street).
  const budget = q.treeCount * 3;
  shuffleInPlace(treeSpots, rnd);
  const spots = treeSpots.slice(0, budget);
  detail.trees = buildTrees(spots, tracker, rnd, q);
  return detail;
}

function shuffleInPlace<T>(items: T[], rnd: Random): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}

/** Lamp post with an arm that overhangs the kerb towards the road (above traffic, never on a route). */
function addLamp(bin: PartBin, x: number, z: number, e: Edge, avenue: boolean): void {
  const h = avenue ? 9 : 7;
  const toRoad = e.dir * 1.4; // dir points outward, towards the road
  const hx = e.axisX ? x + toRoad : x;
  const hz = e.axisX ? z : z + toRoad;
  bin.add('plain', x, z, cylinder(x, z, 0.09, 0.12, 0, h, 6, '#4b5159'));
  bin.add('plain', x, z, worldBox(Math.min(x, hx) - 0.04, Math.max(x, hx) + 0.04, h - 0.25, h - 0.12, Math.min(z, hz) - 0.04, Math.max(z, hz) + 0.04, '#4b5159'));
  bin.add('plain', hx, hz, worldBox(hx - 0.35, hx + 0.35, h - 0.35, h - 0.2, hz - 0.18, hz + 0.18, '#e9e6d8'));
}

/** Traffic signal on a corner: pole, black housing and a red lamp. */
function addSignal(bin: PartBin, x: number, z: number): void {
  bin.add('plain', x, z, cylinder(x, z, 0.12, 0.14, 0, 5.2, 6, '#2f343b'));
  bin.add('plain', x, z, worldBox(x - 0.25, x + 0.25, 4.3, 5.2, z - 0.25, z + 0.25, '#1b1f24'));
  bin.add('plain', x, z, colored(new THREE.SphereGeometry(0.11, 6, 4).translate(x, 4.75, z + 0.3), '#d23b2f'));
}

function addBench(bin: PartBin, x: number, z: number, e: Edge): void {
  const len = 1.6;
  const depth = 0.5;
  const r = e.axisX
    ? { x0: x - depth / 2, x1: x + depth / 2, z0: z - len / 2, z1: z + len / 2 }
    : { x0: x - len / 2, x1: x + len / 2, z0: z - depth / 2, z1: z + depth / 2 };
  bin.add('plain', x, z, worldBox(r.x0, r.x1, 0.42, 0.5, r.z0, r.z1, '#7a5a3a'));
  bin.add('plain', x, z, worldBox(r.x0 + 0.04, r.x0 + 0.08, 0, 0.42, r.z0 + 0.1, r.z1 - 0.1, '#3a3f45'));
  bin.add('plain', x, z, worldBox(r.x1 - 0.08, r.x1 - 0.04, 0, 0.42, r.z0 + 0.1, r.z1 - 0.1, '#3a3f45'));
}

function addBusShelter(bin: PartBin, x: number, z: number, e: Edge): void {
  const w = 3.2;
  const d = 1.4;
  const r = e.axisX
    ? { x0: x - d / 2, x1: x + d / 2, z0: z - w / 2, z1: z + w / 2 }
    : { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
  // Roof slab and three glass panels plus posts.
  bin.add('plain', x, z, worldBox(r.x0, r.x1, 2.4, 2.6, r.z0, r.z1, '#d9dde2'));
  bin.add('plain', x, z, worldBox(r.x0, r.x1, 0.2, 2.4, r.z0, r.z0 + 0.05, '#8fb2c4'));
  bin.add('plain', x, z, worldBox(r.x0, r.x1, 0.2, 2.4, r.z1 - 0.05, r.z1, '#8fb2c4'));
  for (const [px, pz] of [
    [r.x0, r.z0],
    [r.x1, r.z0],
    [r.x0, r.z1],
    [r.x1, r.z1],
  ] as [number, number][]) {
    bin.add('plain', px, pz, cylinder(px, pz, 0.05, 0.05, 0, 2.6, 5, '#3a3f45'));
  }
  bin.add('plain', x, z, worldBox(r.x0 + 0.3, r.x1 - 0.3, 0.42, 0.5, r.z0 + 0.2, r.z1 - 0.2, '#6a7078'));
}

function addFencePost(bin: PartBin, x: number, z: number): void {
  bin.add('plain', x, z, worldBox(x - 0.06, x + 0.06, 0, 1.2, z - 0.06, z + 0.06, '#7a6a4f'));
}

/** Two horizontal rails between the first and last fence posts of a run. */
function addFenceRail(bin: PartBin, e: Edge, from: number, to: number, inset: number): void {
  const a = edgePoint(e, from, inset);
  const b = edgePoint(e, to, inset);
  const mid = edgePoint(e, (from + to) / 2, inset);
  const x0 = Math.min(a.x, b.x) - 0.03;
  const x1 = Math.max(a.x, b.x) + 0.03;
  const z0 = Math.min(a.z, b.z) - 0.03;
  const z1 = Math.max(a.z, b.z) + 0.03;
  for (const y of [0.45, 0.9]) {
    bin.add('plain', mid.x, mid.z, worldBox(x0, x1, y, y + 0.06, z0, z1, '#7a6a4f'));
  }
}

/** One InstancedMesh for trunks and one for crowns, regardless of tree count. */
function buildTrees(
  spots: readonly { x: number; z: number }[],
  tracker: ResourceTracker,
  rnd: Random,
  q: QualityPreset,
): THREE.InstancedMesh[] {
  if (spots.length === 0) return [];
  const trunkGeo = tracker.track(new THREE.CylinderGeometry(0.16, 0.24, 3.2, 5).translate(0, 1.6, 0));
  const crownGeo = tracker.track(new THREE.IcosahedronGeometry(2.1, q.id === 'high' ? 1 : 0).translate(0, 4.6, 0));
  const trunkMat = tracker.track(new THREE.MeshStandardMaterial({ color: TRUNK, roughness: 0.9 }));
  const crownMat = tracker.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, flatShading: true }));
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, spots.length);
  const m = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  for (let i = 0; i < spots.length; i++) {
    const { x, z } = spots[i];
    const k = range(rnd, 0.85, 1.25);
    q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    p.set(x, 0, z);
    s.set(k, k, k);
    m.compose(p, q4, s);
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
    col.set(CROWN_COLOURS[Math.floor(rnd() * CROWN_COLOURS.length)]);
    crowns.setColorAt(i, col);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  trunks.castShadow = q.shadows;
  crowns.castShadow = q.shadows;
  trunks.receiveShadow = q.shadows;
  crowns.receiveShadow = q.shadows;
  return [trunks, crowns];
}
