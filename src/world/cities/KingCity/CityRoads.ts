import * as THREE from 'three';
import type { ResourceTracker } from '../../../core/ResourceTracker';
import type { GroundCircle } from '../../../vehicle/WorldColliders';
import { rectOverlap } from './CityBlocks';
import { colored, cylinder, groundQuad, labelTexture, worldBox } from './CityGeometry';
import type { PartBin } from './PartBin';
import { ROAD_Y, stripRect, type CityPlan, type RoadStrip } from './CityLayout';

const PAINT_Y = 0.03;
const WHITE = '#f4f4f0';
const YELLOW = '#f2c230';
const CONCRETE = '#a8a6a0';
const GRASS = '#4f7a3a';
const POLE = '#2f343b';

export interface RoadDetail {
  /** Roundabout islands: solid circles for the vehicle. */
  islands: GroundCircle[];
  /** Flat text boards (name signs, highway signs). Added to the scene as separate meshes. */
  labels: THREE.Mesh[];
}

/** Sub-intervals of [from, to] not covered by any of the excluded intervals. */
function complement(from: number, to: number, cuts: [number, number][]): [number, number][] {
  const sorted = cuts
    .map(([a, b]) => [Math.max(a, from), Math.min(b, to)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  let cur = from;
  for (const [a, b] of sorted) {
    if (a > cur) out.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (cur < to) out.push([cur, to]);
  return out;
}

/**
 * Along-road extent of the other road surfaces that cross this strip. Lane markings stop
 * at those edges, so painted lines never run through an intersection.
 */
function crossingCuts(plan: CityPlan, strip: RoadStrip): [number, number][] {
  const s = stripRect(strip);
  const cuts: [number, number][] = [];
  for (const raw of plan.rawRoads) {
    if (raw.kind === 'strip' && raw.ref === strip.id) continue;
    if (!rectOverlap(raw.rect, s)) continue;
    // The road crosses this one: exclude its extent along the strip.
    cuts.push(strip.axis === 'ns' ? [raw.rect.z0, raw.rect.z1] : [raw.rect.x0, raw.rect.x1]);
  }
  return cuts;
}

/** Thin painted rectangle along a strip at a fixed offset from its centre line. */
function paintLine(strip: RoadStrip, offset: number, a: number, b: number, width: number, color: string): THREE.BufferGeometry {
  const len = b - a;
  const mid = (a + b) / 2;
  const geo =
    strip.axis === 'ns'
      ? new THREE.PlaneGeometry(width, len).rotateX(-Math.PI / 2).translate(strip.c + offset, PAINT_Y, mid)
      : new THREE.PlaneGeometry(len, width).rotateX(-Math.PI / 2).translate(mid, PAINT_Y, strip.c + offset);
  return colored(geo, color);
}

function markStrips(plan: CityPlan, bin: PartBin): void {
  for (const strip of plan.strips) {
    const cuts = crossingCuts(plan, strip);
    const free = complement(strip.from, strip.to, cuts);
    const at = (a: number, b: number, geo: THREE.BufferGeometry): void => {
      const x = strip.axis === 'ns' ? strip.c : (a + b) / 2;
      const z = strip.axis === 'ns' ? (a + b) / 2 : strip.c;
      bin.add('paint', x, z, geo);
    };
    for (const [a, b] of free) {
      // Double yellow centre line (two thin lines) and solid white edge lines.
      at(a, b, paintLine(strip, -0.18, a, b, 0.14, YELLOW));
      at(a, b, paintLine(strip, 0.18, a, b, 0.14, YELLOW));
      at(a, b, paintLine(strip, -(strip.hw - 0.5), a, b, 0.16, WHITE));
      at(a, b, paintLine(strip, strip.hw - 0.5, a, b, 0.16, WHITE));
      // Dashed lane dividers every 9 m (3 m dash).
      for (const side of [-1, 1]) {
        for (let p = a + 1; p + 3 <= b - 1; p += 9) {
          at(p, p + 3, paintLine(strip, side * (strip.hw / 2), p, p + 3, 0.14, WHITE));
        }
      }
    }
  }
}

/** Zebra crossings on the four approaches of every intersection (not roundabouts). */
function markCrosswalks(plan: CityPlan, bin: PartBin): void {
  const ns = plan.strips.filter((s) => s.axis === 'ns');
  const ew = plan.strips.filter((s) => s.axis === 'ew');
  for (const a of ns) {
    for (const b of ew) {
      // Skip where a roundabout plaza covers the junction.
      const inPlaza = plan.roundabouts.some(
        (r) => Math.abs(r.x - a.c) < r.plazaHalf + 1 && Math.abs(r.z - b.c) < r.plazaHalf + 1,
      );
      if (inPlaza) continue;
      const band = 3;
      const gap = 1.6;
      // Crossing the NS road: bars along z, stepped across x, on the north and south approaches.
      for (const sz of [-1, 1]) {
        const z0 = sz > 0 ? b.c + b.hw + 0.6 : b.c - b.hw - 0.6 - band;
        const z1 = z0 + band;
        for (let x = a.c - a.hw + 1.2; x <= a.c + a.hw - 1.2; x += gap) {
          bin.add('paint', x, (z0 + z1) / 2, colored(new THREE.PlaneGeometry(0.6, band).rotateX(-Math.PI / 2).translate(x, PAINT_Y, (z0 + z1) / 2), WHITE));
        }
      }
      // Crossing the EW road: bars along x, stepped across z, on the east and west approaches.
      for (const sx of [-1, 1]) {
        const x0 = sx > 0 ? a.c + a.hw + 0.6 : a.c - a.hw - 0.6 - band;
        const x1 = x0 + band;
        for (let z = b.c - b.hw + 1.2; z <= b.c + b.hw - 1.2; z += gap) {
          bin.add('paint', (x0 + x1) / 2, z, colored(new THREE.PlaneGeometry(band, 0.6).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, PAINT_Y, z), WHITE));
        }
      }
    }
  }
}

/** Painted parking bays inside the drivable car parks. */
function markLots(plan: CityPlan, bin: PartBin): void {
  for (const lot of plan.lots) {
    const r = lot.rect;
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    const along = w >= d; // bays run across the longer side
    const count = Math.floor((along ? w : d) / 2.6);
    for (let k = 0; k <= count; k++) {
      if (along) {
        const x = r.x0 + k * 2.6;
        bin.add('paint', x, (r.z0 + r.z1) / 2, colored(new THREE.PlaneGeometry(0.12, d - 1.5).rotateX(-Math.PI / 2).translate(x, PAINT_Y, (r.z0 + r.z1) / 2), WHITE));
      } else {
        const z = r.z0 + k * 2.6;
        bin.add('paint', (r.x0 + r.x1) / 2, z, colored(new THREE.PlaneGeometry(w - 1.5, 0.12).rotateX(-Math.PI / 2).translate((r.x0 + r.x1) / 2, PAINT_Y, z), WHITE));
      }
    }
  }
}

function roadSurfaces(plan: CityPlan, bin: PartBin): void {
  for (const r of plan.roads) {
    bin.add('asphalt', (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, groundQuad(r, ROAD_Y, '#ffffff', 10));
  }
}

function roundabouts(plan: CityPlan, bin: PartBin, islands: GroundCircle[]): void {
  for (const rb of plan.roundabouts) {
    // Kerb ring and grassy island; the island is also a solid circle for the car.
    bin.add(
      'plain',
      rb.x,
      rb.z,
      cylinder(rb.x, rb.z, rb.islandR + 0.35, rb.islandR + 0.35, ROAD_Y, 0.16, 40, CONCRETE),
    );
    bin.add('plain', rb.x, rb.z, cylinder(rb.x, rb.z, rb.islandR, rb.islandR, 0.1, 0.2, 40, GRASS));
    // Centre feature: a low planter.
    bin.add('plain', rb.x, rb.z, cylinder(rb.x, rb.z, 2.4, 2.4, 0.2, 0.7, 12, '#7d8a6a'));
    islands.push({ cx: rb.x, cz: rb.z, r: rb.islandR + 0.3, top: 0.2 });
  }
}

/** Traffic signals at every corner of a standard intersection, plus speed signs. */
function signals(plan: CityPlan, bin: PartBin): void {
  for (const a of plan.strips.filter((s) => s.axis === 'ns')) {
    for (const b of plan.strips.filter((s) => s.axis === 'ew')) {
      const inPlaza = plan.roundabouts.some(
        (r) => Math.abs(r.x - a.c) < r.plazaHalf + 1 && Math.abs(r.z - b.c) < r.plazaHalf + 1,
      );
      if (inPlaza) continue;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const px = a.c + sx * (a.hw + 1.0);
          const pz = b.c + sz * (b.hw + 1.0);
          bin.add('plain', px, pz, cylinder(px, pz, 0.09, 0.11, 0, 4.8, 6, POLE));
          bin.add('plain', px, pz, worldBox(px - 0.2, px + 0.2, 4.0, 4.9, pz - 0.18, pz + 0.18, '#1d2126'));
          const lit = (Math.round(px) + Math.round(pz)) % 2 === 0 ? '#c62828' : '#2e7d32';
          bin.add('plain', px, pz, worldBox(px - 0.13, px + 0.13, 3.3, 3.9, pz - 0.18, pz + 0.18, lit));
        }
      }
      // Speed sign on the north-east corner, facing the north-south traffic.
      const sx = a.c + a.hw + 1.0;
      const sz = b.c - b.hw - 1.0;
      bin.add('plain', sx, sz, cylinder(sx, sz, 0.05, 0.05, 0, 2.6, 6, POLE));
      bin.add('plain', sx, sz, colored(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 20).rotateX(Math.PI / 2).translate(sx, 2.6, sz - 0.04), '#c62828'));
      bin.add('plain', sx, sz, colored(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 20).rotateX(Math.PI / 2).translate(sx, 2.6, sz - 0.06), '#f5f5f2'));
    }
  }
}

function nameBoards(plan: CityPlan, tracker: ResourceTracker, aniso: number, labels: THREE.Mesh[]): void {
  const cache = new Map<string, THREE.CanvasTexture>();
  const texFor = (text: string, bg: string, fg: string): THREE.CanvasTexture => {
    const key = `${text}|${bg}|${fg}`;
    let t = cache.get(key);
    if (!t) {
      t = labelTexture(tracker, text, bg, fg, aniso, 512, 128);
      cache.set(key, t);
    }
    return t;
  };
  for (const a of plan.strips.filter((s) => s.axis === 'ns' && s.c % 300 === 0)) {
    for (const b of plan.strips.filter((s) => s.axis === 'ew' && s.c % 300 === 0)) {
      const x = a.c - a.hw - 1.0;
      const z = b.c - b.hw - 1.0;
      const geo = tracker.track(new THREE.PlaneGeometry(2.6, 0.65));
      const mat = tracker.track(new THREE.MeshStandardMaterial({ map: texFor(a.name.toUpperCase(), '#1f3d2b', '#f4f4ec'), roughness: 0.7 }));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, 4.3, z);
      mesh.rotation.y = 0;
      labels.push(mesh);
    }
  }
}

/** Highway connection signs and chevron barriers at the ends of the centre roads. */
function highwayEnds(plan: CityPlan, tracker: ResourceTracker, aniso: number, bin: PartBin, labels: THREE.Mesh[]): void {
  const tex = labelTexture(tracker, 'HIGHWAY CONNECTION', '#1c6b3a', '#ffffff', aniso, 512, 128);
  for (const s of plan.strips.filter((st) => st.kind === 'highway')) {
    const end = s.to;
    const start = s.from;
    for (const e of [start, end]) {
      const outward = e > 0 ? 1 : -1;
      if (s.axis === 'ns') {
        const z = e - outward * 26; // sign stands just inside the barrier
        bin.add('plain', s.c + s.hw + 2, z, cylinder(s.c + s.hw + 2, z, 0.1, 0.1, 0, 5.2, 6, POLE));
        bin.add('plain', s.c + s.hw + 2, z, worldBox(s.c + s.hw + 2 - 2.6, s.c + s.hw + 2 + 2.6, 4.2, 5.8, z - 0.08, z + 0.08, '#1c6b3a'));
        const mesh = new THREE.Mesh(
          tracker.track(new THREE.PlaneGeometry(4.8, 1.05)),
          tracker.track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 })),
        );
        mesh.position.set(s.c + s.hw + 2, 5.0, z - outward * 0.1);
        mesh.rotation.y = outward > 0 ? Math.PI : 0; // readable from inside the city
        labels.push(mesh);
      } else {
        const x = e - outward * 26;
        bin.add('plain', x, s.c + s.hw + 2, cylinder(x, s.c + s.hw + 2, 0.1, 0.1, 0, 5.2, 6, POLE));
        bin.add('plain', x, s.c + s.hw + 2, worldBox(x - 0.08, x + 0.08, 4.2, 5.8, s.c + s.hw + 2 - 2.6, s.c + s.hw + 2 + 2.6, '#1c6b3a'));
        const mesh = new THREE.Mesh(
          tracker.track(new THREE.PlaneGeometry(4.8, 1.05)),
          tracker.track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 })),
        );
        mesh.position.set(x - outward * 0.1, 5.0, s.c + s.hw + 2);
        mesh.rotation.y = outward > 0 ? -Math.PI / 2 : Math.PI / 2;
        labels.push(mesh);
      }
    }
  }
}

/** Yellow/black chevron stripes on the city side of the perimeter wall at each highway end. */
function barriers(plan: CityPlan, bin: PartBin): void {
  for (const s of plan.strips.filter((st) => st.kind === 'highway')) {
    for (const e of [s.from, s.to]) {
      const outward = e > 0 ? 1 : -1;
      const face = outward * 599.6; // just inside the wall (wall starts at ±600)
      for (let k = -2; k <= 2; k++) {
        const colour = k % 2 ? '#f2c230' : '#1d1f22';
        const along = s.c - 9 + k * 4.5;
        if (s.axis === 'ns') {
          const z0 = Math.min(face, face + outward * 0.35);
          const z1 = Math.max(face, face + outward * 0.35);
          bin.add('plain', along, face, worldBox(along - 1.4, along + 1.4, 0.8, 1.4, z0, z1, colour));
        } else {
          const x0 = Math.min(face, face + outward * 0.35);
          const x1 = Math.max(face, face + outward * 0.35);
          bin.add('plain', face, along, worldBox(x0, x1, 0.8, 1.4, along - 1.4, along + 1.4, colour));
        }
      }
    }
  }
}

/** Road network: asphalt, painted markings, roundabouts, signals, name and highway signs. */
export function buildRoads(plan: CityPlan, bin: PartBin, tracker: ResourceTracker, aniso: number): RoadDetail {
  const islands: GroundCircle[] = [];
  const labels: THREE.Mesh[] = [];
  roadSurfaces(plan, bin);
  markStrips(plan, bin);
  markCrosswalks(plan, bin);
  markLots(plan, bin);
  roundabouts(plan, bin, islands);
  signals(plan, bin);
  nameBoards(plan, tracker, aniso, labels);
  highwayEnds(plan, tracker, aniso, bin, labels);
  barriers(plan, bin);
  return { islands, labels };
}

