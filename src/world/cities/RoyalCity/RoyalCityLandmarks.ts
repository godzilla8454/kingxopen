import * as THREE from 'three';
import type { ResourceTracker } from '../../../core/ResourceTracker';
import type { Site } from '../CityPlan';
import { cylinder, rectBox, worldBox } from '../CityGeometry';
import {
  ellipseCylinder,
  ellipseRing,
  KING_SITE_BUILDERS,
  signMesh,
  type LandmarkDetail,
  type SiteBuilder,
} from '../CityLandmarks';
import type { SiteKind } from '../CityPlan';
import type { Rect } from '../CityTypes';

/* Royal City landmarks. Park and petrol station use the shared builders; the rest are
 * drawn here with a cream, gold and glass identity that differs from KING CITY's. */

const CREAM = '#ece4d2';
const GOLD = '#c8a24a';
const GLASS = '#6d8fa6';

function centre(r: Rect): { cx: number; cz: number } {
  return { cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2 };
}

/** Sign on a face (rotY 0 = facing +z, π = facing −z). */
function sign(
  site: Site,
  tracker: ResourceTracker,
  aniso: number,
  out: LandmarkDetail,
  x: number,
  y: number,
  z: number,
  rotY: number,
  w: number,
  h: number,
  bg = '#1d2a36',
  fg = '#e8cf86',
): void {
  out.labels.push(signMesh(tracker, aniso, site.name, bg, fg, x, y, z, rotY, w, h));
}

/** Royal Tower: a tiered cream and glass spire, crowned in gold. */
const spire: SiteBuilder = (site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 12, CREAM)); // stone podium
  add('facade', cylinder(cx, cz, 38, 38, 12, 92, 12, GLASS)); // tier one: glass drum
  add('plain', cylinder(cx, cz, 39, 39, 92, 94, 12, GOLD)); // band
  add('facade', cylinder(cx, cz, 30, 30, 94, 150, 12, GLASS)); // tier two
  add('plain', cylinder(cx, cz, 31, 31, 150, 152, 12, GOLD));
  add('facade', cylinder(cx, cz, 20, 20, 152, 184, 12, GLASS)); // tier three
  add('plain', cylinder(cx, cz, 9, 9, 184, 200, 12, GOLD)); // crown
  add('plain', cylinder(cx, cz, 0.4, 0.4, 200, 226, 6, GOLD)); // spire
  // Gold glow on the crown: a lit ring of emissive-looking discs at the top.
  add('plain', cylinder(cx, cz, 12, 12, 200, 201.4, 12, '#f2d98a'));
  sign(site, tracker, aniso, out, cx, 8, r.z0 - 0.3, Math.PI, 30, 5);
  sign(site, tracker, aniso, out, cx, 8, r.z1 + 0.3, 0, 30, 5);
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 226 });
};

/** Grand Shopping Mall: long cream arcade with a glass dome and gold-capped corner pavilions. */
const mall: SiteBuilder = (site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 10, CREAM));
  add('facade', worldBox(r.x0 + 4, r.x1 - 4, 1.5, 9, r.z1, r.z1 + 0.15, GLASS)); // glazed arcade front
  add('plain', rectBox({ x0: r.x0 + 2, x1: r.x1 - 2, z0: r.z0 + 2, z1: r.z1 - 2 }, 10, 10.8, '#d6cdb8')); // roof
  add('facade', cylinder(cx, cz, 16, 16, 10.8, 22, 20, GLASS)); // dome
  add('plain', cylinder(cx, cz, 17, 17, 22, 23, 20, GOLD));
  for (const [x, z] of [
    [r.x0 + 6, r.z0 + 6],
    [r.x1 - 6, r.z0 + 6],
    [r.x0 + 6, r.z1 - 6],
    [r.x1 - 6, r.z1 - 6],
  ] as [number, number][]) {
    add('plain', rectBox({ x0: x - 5, x1: x + 5, z0: z - 5, z1: z + 5 }, 10, 18, CREAM));
    add('plain', rectBox({ x0: x - 5.6, x1: x + 5.6, z0: z - 5.6, z1: z + 5.6 }, 18, 19, GOLD));
  }
  // Entrance canopy on the south side.
  add('plain', worldBox(r.x0 + 30, r.x1 - 30, 7, 7.8, r.z1, r.z1 + 6, '#b8324a'));
  sign(site, tracker, aniso, out, cx, 12, r.z1 + 0.2, 0, 44, 6, '#b8324a', '#ffffff');
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 23 });
};

/** Royal City Stadium: a white steel roof ring on columns over a blue and cream bowl. */
const stadium: SiteBuilder = (site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const rx = (r.x1 - r.x0) / 2;
  const rz = (r.z1 - r.z0) / 2;
  const add = (kind: 'facade' | 'plain' | 'plainDouble', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', ellipseCylinder(cx, cz, rx, rz, 0, 10, 48, CREAM, true)); // outer concourse
  const tiers = ['#2f6fb2', '#e7e2d6', '#2f6fb2', '#e7e2d6'];
  for (let k = 0; k < tiers.length; k++) {
    add('plainDouble', ellipseCylinder(cx, cz, rx - 20 + k * 4, rz - 20 + k * 4, 2 + k * 3, 5 + k * 3, 48, tiers[k], true));
  }
  add('plain', ellipseRing(cx, cz, rx + 2, rz + 2, 0.72, 30, '#f4f4f0')); // open steel roof ring
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x = cx + Math.cos(a) * (rx + 2) * 0.9;
    const z = cz + Math.sin(a) * (rz + 2) * 0.9;
    add('plain', cylinder(x, z, 0.5, 0.5, 10, 30, 8, '#d5d9de'));
  }
  add('plain', ellipseCylinder(cx, cz, rx - 24, rz - 24, 0, 0.3, 48, '#4f8a3f', true)); // pitch
  sign(site, tracker, aniso, out, cx, 26, r.z0 - 0.3, Math.PI, 40, 6, '#1d3f66', '#ffffff');
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 30 });
};

/** The Royal Hotel: setback tiers with terraces and gold crown. */
const hotel: SiteBuilder = (site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const inset = (n: number): Rect => ({ x0: r.x0 + n, x1: r.x1 - n, z0: r.z0 + n, z1: r.z1 - n });
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 8, CREAM));
  add('facade', rectBox(inset(6), 8, 40, GLASS));
  add('plain', rectBox(inset(5.6), 20, 21, GOLD)); // terrace
  add('facade', rectBox(inset(14), 40, 70, '#5e7f93'));
  add('plain', rectBox(inset(13.6), 52, 53, GOLD)); // terrace
  add('plain', rectBox(inset(22), 70, 76, CREAM));
  add('plain', rectBox(inset(21), 76, 78, GOLD)); // crown
  sign(site, tracker, aniso, out, cx, 5, r.z1 + 0.2, 0, 28, 4);
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 78 });
};

/** Royal Entertainment Complex: a stepped box with an LED facade and a cinema screen tower. */
const complex: SiteBuilder = (site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 16, '#2c3e5c'));
  add('facade', worldBox(r.x0 + 2, r.x1 - 2, 3, 14, r.z1, r.z1 + 0.15, '#3e6f88'));
  add('plain', worldBox(r.x0 + 2, r.x1 - 2, 14, 15.4, r.z1, r.z1 + 0.35, '#d9b45a')); // LED band
  add('plain', rectBox({ x0: r.x0 + 6, x1: r.x1 - 6, z0: r.z0 + 6, z1: r.z1 - 6 }, 16, 18, '#3a3d45'));
  // Cinema screen tower at the north-east corner.
  const tx = r.x1 - 10;
  const tz = r.z0 + 10;
  add('plain', worldBox(tx - 5, tx + 5, 16, 34, tz - 4, tz + 4, '#1b1f24'));
  add('plain', worldBox(tx - 4.2, tx + 4.2, 20, 30, tz + 4, tz + 4.3, '#d9b45a'));
  sign(site, tracker, aniso, out, cx, 12, r.z1 + 0.5, 0, 50, 4, '#2c3e5c', '#d9b45a');
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 34 });
};

/** Royal City's landmark styles. Park and petrol station come from the shared builders. */
export const ROYAL_SITE_BUILDERS: Partial<Record<SiteKind, SiteBuilder>> = {
  spire,
  mall,
  stadium,
  hotel,
  complex,
  park: KING_SITE_BUILDERS.park,
  fuel: KING_SITE_BUILDERS.fuel,
};

