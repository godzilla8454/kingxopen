import * as THREE from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import type { GroundBox } from '../../vehicle/WorldColliders';
import type { Rect } from './CityTypes';
import { colored, cylinder, labelTexture, rectBox, worldBox } from './CityGeometry';
import type { PartBin } from './PartBin';
import { BLOCK_TOP, type Site, type SiteKind } from './CityPlan';

export interface LandmarkDetail {
  labels: THREE.Mesh[];
  occluders: GroundBox[];
}

/** Flat sign facing a direction (0 = +z, π = −z). */
export function signMesh(
  tracker: ResourceTracker,
  aniso: number,
  text: string,
  bg: string,
  fg: string,
  x: number,
  y: number,
  z: number,
  rotY: number,
  w: number,
  h: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    tracker.track(new THREE.PlaneGeometry(w, h)),
    tracker.track(
      new THREE.MeshStandardMaterial({ map: labelTexture(tracker, text, bg, fg, aniso, 512, 128), roughness: 0.6 }),
    ),
  );
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  return mesh;
}

/** Ellipse-scaled open cylinder (stadium shells and tiers). */
export function ellipseCylinder(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  y0: number,
  y1: number,
  seg: number,
  color: string,
  open: boolean,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rx, rx, Math.max(y1 - y0, 1e-3), seg, 1, open);
  geo.scale(1, 1, rz / rx);
  geo.translate(cx, (y0 + y1) / 2, cz);
  return colored(geo, color);
}

/** Flat ring (annulus) with an elliptical outline, leaving the pitch open. */
export function ellipseRing(cx: number, cz: number, rx: number, rz: number, innerFactor: number, y: number, color: string): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(innerFactor, 1, 48).rotateX(-Math.PI / 2);
  geo.scale(rx, 1, rz);
  geo.translate(cx, y, cz);
  return colored(geo, color);
}

export function ellipseDisc(cx: number, cz: number, rx: number, rz: number, y: number, color: string): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  geo.scale(rx, 1, rz);
  geo.translate(cx, y, cz);
  return colored(geo, color);
}

/** Simple post-and-rail fence around a rectangle, with a gap on the road side. */
export function fence(bin: PartBin, r: Rect, color: string, gapSide?: 'n' | 's' | 'e' | 'w'): void {
  const step = 4;
  const post = (x: number, z: number): void => bin.add('plain', x, z, worldBox(x - 0.06, x + 0.06, 0, 1.3, z - 0.06, z + 0.06, color));
  const rail = (x0: number, x1: number, z0: number, z1: number, y: number): void =>
    bin.add('plain', (x0 + x1) / 2, (z0 + z1) / 2, worldBox(x0, x1, y, y + 0.08, z0, z1, color));
  const sides: { side: 'n' | 's' | 'e' | 'w'; a: number; b: number; fixed: number; axis: 'x' | 'z' }[] = [
    { side: 'n', a: r.x0, b: r.x1, fixed: r.z0, axis: 'x' },
    { side: 's', a: r.x0, b: r.x1, fixed: r.z1, axis: 'x' },
    { side: 'w', a: r.z0, b: r.z1, fixed: r.x0, axis: 'z' },
    { side: 'e', a: r.z0, b: r.z1, fixed: r.x1, axis: 'z' },
  ];
  for (const s of sides) {
    const gap = s.side === gapSide ? 6 : 0;
    const mid = (s.a + s.b) / 2;
    const from = gap ? mid - gap / 2 : s.a;
    const to = gap ? mid + gap / 2 : s.b;
    if (s.axis === 'x') {
      for (let x = s.a; x <= s.b + 1e-6; x += step) post(x, s.fixed);
      if (gap) {
        rail(s.a, from, s.fixed - 0.04, s.fixed + 0.04, 1.0);
        rail(to, s.b, s.fixed - 0.04, s.fixed + 0.04, 1.0);
      } else rail(s.a, s.b, s.fixed - 0.04, s.fixed + 0.04, 1.0);
    } else {
      for (let z = s.a; z <= s.b + 1e-6; z += step) post(s.fixed, z);
      if (gap) {
        rail(s.fixed - 0.04, s.fixed + 0.04, s.a, from, 1.0);
        rail(s.fixed - 0.04, s.fixed + 0.04, to, s.b, 1.0);
      } else rail(s.fixed - 0.04, s.fixed + 0.04, s.a, s.b, 1.0);
    }
  }
}

export function tower(site: Site, bin: PartBin, tracker: ResourceTracker, aniso: number, out: LandmarkDetail): void {
  const r = site.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  const inset = (n: number): Rect => ({ x0: r.x0 + n, x1: r.x1 - n, z0: r.z0 + n, z1: r.z1 - n });

  add('facade', rectBox(r, 0, 10, '#9aa0a6')); // stone podium
  add('facade', rectBox(inset(12), 10, 110, '#3d5a70')); // dark glass shaft
  add('facade', rectBox(inset(26), 110, 172, '#5e7f93')); // lighter upper shaft
  add('plain', rectBox(inset(32), 172, 186, '#4d5560')); // crown
  add('plain', rectBox(inset(32), 186, 188, '#2f343b')); // roof
  add('plain', cylinder(cx, cz, 0.5, 0.5, 188, 230, 8, '#b9c0c6')); // spire
  add('plain', worldBox(cx - 0.5, cx + 0.5, 229, 231, cz - 0.5, cz + 0.5, '#c62828')); // beacon

  // Signs on the road-facing side of the shaft.
  out.labels.push(signMesh(tracker, aniso, site.name, '#1b2530', '#f2c230', cx, 40, inset(12).z0 - 0.2, Math.PI, 22, 5.5));
  out.labels.push(signMesh(tracker, aniso, site.name, '#1b2530', '#f2c230', cx, 40, inset(12).z1 + 0.2, 0, 22, 5.5));
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 190 });
}

export function mall(site: Site, bin: PartBin, tracker: ResourceTracker, aniso: number, out: LandmarkDetail): void {
  const r = site.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);

  add('plain', rectBox(r, 0, 16, '#e9edf0')); // white body
  add('facade', worldBox(r.x0 + 2, r.x1 - 2, 2, 14, r.z1, r.z1 + 0.15, '#7f9fb2')); // glazed entrance front
  add('plain', rectBox(r, 16, 16.6, '#cfd5da')); // roof slab
  add('plain', cylinder(cx, cz, 10, 10, 16.6, 19.5, 20, '#7aa3b8')); // glass atrium dome
  // Entrance canopy with coloured fascia.
  add('plain', worldBox(r.x0 + 30, r.x1 - 30, 7.5, 8.2, r.z1, r.z1 + 7, '#b23a3a'));
  for (const x of [r.x0 + 32, r.x1 - 32]) {
    add('plain', worldBox(x - 0.25, x + 0.25, 0, 7.5, r.z1 + 6.5, r.z1 + 7, '#5a5f66'));
  }
  out.labels.push(signMesh(tracker, aniso, site.name, '#b23a3a', '#ffffff', cx, 12.5, r.z1 + 0.18, 0, 36, 7));
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 19.5 });
}

export function stadium(site: Site, bin: PartBin, tracker: ResourceTracker, aniso: number, out: LandmarkDetail): void {
  const r = site.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const rx = (r.x1 - r.x0) / 2;
  const rz = (r.z1 - r.z0) / 2;
  const add = (kind: 'facade' | 'plain' | 'plainDouble', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);

  add('plain', ellipseCylinder(cx, cz, rx, rz, 0, 24, 48, '#b9bec4', true)); // outer shell
  add('plain', ellipseRing(cx, cz, rx + 3, rz + 3, 0.86, 24.2, '#8f969e')); // open roof ring
  // Stepped seating tiers, double-sided because the bowl is seen from inside.
  const seats = ['#2f6fb2', '#c8cdd2', '#c62828', '#2f6fb2', '#d8dde2'];
  for (let k = 0; k < seats.length; k++) {
    const rxT = rx - 22 + k * 4.5;
    const rzT = rz - 22 + k * 4.0;
    add('plainDouble', ellipseCylinder(cx, cz, rxT, rzT, 2 + k * 4, 6 + k * 4, 48, seats[k], true));
  }
  add('plain', ellipseDisc(cx, cz, rx - 24, rz - 24, 0.3, '#4f7a3a')); // pitch
  for (const [x, z] of [
    [r.x0 + 3, r.z0 + 3],
    [r.x1 - 3, r.z0 + 3],
    [r.x0 + 3, r.z1 - 3],
    [r.x1 - 3, r.z1 - 3],
  ] as [number, number][]) {
    add('plain', cylinder(x, z, 0.6, 0.6, 0, 38, 8, '#5a6068'));
    add('plain', worldBox(x - 2, x + 2, 36, 37.5, z - 0.3, z + 0.3, '#d6dbe0'));
  }
  out.labels.push(signMesh(tracker, aniso, site.name, '#1c2a3a', '#ffffff', cx, 30, r.z0 - 0.4, Math.PI, 30, 6));
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 26 });
}

export function park(site: Site, bin: PartBin, tracker: ResourceTracker, aniso: number, out: LandmarkDetail): void {
  const r = site.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);

  // Grass lawn on top of the block slab, with a pond and two crossing paths.
  add('plain', rectBox(r, 0, BLOCK_TOP + 0.02, '#4f7a3a'));
  add('plain', cylinder(cx, cz, 9.6, 9.6, 0, BLOCK_TOP + 0.06, 32, '#a8a6a0'));
  add('plain', cylinder(cx, cz, 9, 9, 0, BLOCK_TOP + 0.1, 32, '#3e7aa0'));
  add('plain', worldBox(r.x0, r.x1, BLOCK_TOP, BLOCK_TOP + 0.05, cz - 1.5, cz + 1.5, '#b3b0a8'));
  add('plain', worldBox(cx - 1.5, cx + 1.5, BLOCK_TOP, BLOCK_TOP + 0.05, r.z0, r.z1, '#b3b0a8'));
  fence(bin, r, '#2e4a30', 's');
  out.labels.push(signMesh(tracker, aniso, site.name, '#2e4a30', '#f4f4ec', cx, 2.6, r.z0 + 0.6, Math.PI, 7, 1.8));
  // Name sign stands on a small post.
  bin.add('plain', cx, r.z0 + 0.6, cylinder(cx, r.z0 + 0.6, 0.06, 0.06, 0, 2.6, 6, '#2f343b'));
}

export function fuel(site: Site, bin: PartBin, tracker: ResourceTracker, aniso: number, out: LandmarkDetail): void {
  const r = site.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry, x: number, z: number): void => bin.add(kind, x, z, g);

  // Canopy over the pumps.
  const canopy = { x0: cx - 26, x1: cx + 26, z0: cz - 12, z1: cz + 12 };
  add('plain', rectBox(canopy, 6, 6.6, '#f4f4f0'), cx, cz);
  add('plain', rectBox({ x0: canopy.x0 - 0.2, x1: canopy.x1 + 0.2, z0: canopy.z0 - 0.2, z1: canopy.z0 + 0.6 }, 5.7, 6.6, '#c62828'), cx, cz);
  for (const [x, z] of [
    [canopy.x0 + 1, canopy.z0 + 1],
    [canopy.x1 - 1, canopy.z0 + 1],
    [canopy.x0 + 1, canopy.z1 - 1],
    [canopy.x1 - 1, canopy.z1 - 1],
  ] as [number, number][]) {
    add('plain', cylinder(x, z, 0.35, 0.35, 0, 6, 8, '#7d848c'), x, z);
  }
  // Pump islands.
  for (let x = canopy.x0 + 5; x <= canopy.x1 - 5; x += 8) {
    for (const z of [cz - 5, cz + 5]) {
      add('plain', worldBox(x - 0.35, x + 0.35, 0, 1.3, z - 0.25, z + 0.25, '#c62828'), x, z);
    }
    add('plain', worldBox(x - 1.1, x + 1.1, 0, 0.15, cz - 8, cz + 8, '#9ea4aa'), x, cz);
  }
  // Kiosk.
  const kiosk = { x0: r.x0 + 6, x1: r.x0 + 20, z0: r.z0 + 6, z1: r.z0 + 16 };
  add('plain', rectBox(kiosk, 0, 3.4, '#e6e8eb'), (kiosk.x0 + kiosk.x1) / 2, (kiosk.z0 + kiosk.z1) / 2);
  add('facade', worldBox(kiosk.x0 + 1, kiosk.x1 - 1, 0.6, 2.6, kiosk.z1, kiosk.z1 + 0.1, '#5d7a8c'), (kiosk.x0 + kiosk.x1) / 2, kiosk.z1);
  // Tall pole sign.
  const px = r.x1 - 6;
  const pz = r.z0 + 6;
  add('plain', cylinder(px, pz, 0.18, 0.18, 0, 9, 8, '#7d848c'), px, pz);
  add('plain', worldBox(px - 2.6, px + 2.6, 7.0, 9.0, pz - 0.1, pz + 0.1, '#f4f4f0'), px, pz);
  out.labels.push(signMesh(tracker, aniso, site.name, '#c62828', '#ffffff', px, 8, pz + 0.2, 0, 5.0, 1.6));
  out.occluders.push({ minX: canopy.x0, maxX: canopy.x1, minZ: canopy.z0, maxZ: canopy.z1, top: 6.6 });
  out.occluders.push({ minX: kiosk.x0, maxX: kiosk.x1, minZ: kiosk.z0, maxZ: kiosk.z1, top: 3.4 });
}

/** Builds one landmark footprint. `out` collects its signs and camera occluders. */
export type SiteBuilder = (
  site: Site,
  bin: PartBin,
  tracker: ResourceTracker,
  aniso: number,
  out: LandmarkDetail,
) => void;

/** KING CITY's landmark styles. Other cities pass their own map to buildLandmarks. */
export const KING_SITE_BUILDERS: Partial<Record<SiteKind, SiteBuilder>> = {
  tower,
  mall,
  stadium,
  park,
  fuel,
};

/** Builds every landmark site of a city with the given styles. */
export function buildLandmarks(
  sites: readonly Site[],
  bin: PartBin,
  tracker: ResourceTracker,
  aniso: number,
  builders: Partial<Record<SiteKind, SiteBuilder>> = KING_SITE_BUILDERS,
): LandmarkDetail {
  const out: LandmarkDetail = { labels: [], occluders: [] };
  for (const site of sites) {
    const build = builders[site.kind];
    if (build) build(site, bin, tracker, aniso, out);
  }
  return out;
}
