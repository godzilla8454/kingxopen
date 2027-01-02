import * as THREE from 'three';
import type { Site, SiteKind } from '../CityPlan';
import type { Rect } from '../CityTypes';
import { cylinder, rectBox, worldBox } from '../CityGeometry';
import { KING_SITE_BUILDERS, signMesh, type SiteBuilder } from '../CityLandmarks';

const GLASS = '#3d5a70';
const STEEL = '#c6ccd3';
const DARK = '#2f343b';

const centre = (r: Rect): { cx: number; cz: number } => ({ cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2 });
const inset = (r: Rect, n: number): Rect => ({ x0: r.x0 + n, x1: r.x1 - n, z0: r.z0 + n, z1: r.z1 - n });

/** METRO SKY TOWER: a glass shaft with a stepped crown, an observation ring and a mast. */
const skyTower: SiteBuilder = (site: Site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 12, STEEL)); // podium
  add('facade', rectBox(inset(r, 8), 12, 170, GLASS)); // glass shaft
  add('facade', rectBox(inset(r, 18), 170, 210, '#5e7f93')); // upper shaft
  add('plain', rectBox(inset(r, 14), 196, 199, DARK)); // observation ring
  add('plain', rectBox(inset(r, 24), 210, 214, DARK)); // crown
  add('plain', cylinder(cx, cz, 0.6, 0.6, 214, 262, 8, STEEL)); // mast
  add('plain', worldBox(cx - 0.6, cx + 0.6, 260, 263, cz - 0.6, cz + 0.6, '#d62b2b')); // beacon
  const faces: [number, number, number][] = [
    [cx, inset(r, 8).z0 - 0.2, Math.PI],
    [cx, inset(r, 8).z1 + 0.2, 0],
  ];
  for (const [x, z, rot] of faces) {
    out.labels.push(signMesh(tracker, aniso, site.name, '#14202b', '#f2c230', x, 40, z, rot, 24, 6));
  }
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 214 });
};

/** METRO MALL: a long glass-roofed atrium block with a lit canopy and a multi-level car park. */
const metroMall: SiteBuilder = (site: Site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 22, '#d8d2c5')); // concrete body
  add('facade', rectBox(inset(r, 3), 4, 18, GLASS)); // glazed frontage
  add('plain', rectBox(inset(r, 2), 22, 24, '#b6bcc3')); // roof parapet
  add('facade', rectBox(inset(r, 10), 24, 27, '#8fb6c9')); // glass atrium roof
  add('plain', rectBox({ x0: r.x0, x1: r.x1, z0: r.z1 - 6, z1: r.z1 + 2 }, 9, 10, '#e87a2e')); // orange canopy fascia
  out.labels.push(signMesh(tracker, aniso, site.name, '#1f2a36', '#ffd34d', cx, 16, r.z1 + 2.2, 0, 30, 5));
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 27 });
};

/** Transit hub: a lower glass station hall for the entertainment quarter (no separate site kind). */
const complexHub: SiteBuilder = (site: Site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 14, '#4a4f58'));
  add('facade', worldBox(r.x0 + 2, r.x1 - 2, 2, 12, r.z1, r.z1 + 0.15, '#3e6f88'));
  add('plain', rectBox(inset(r, 4), 14, 16, '#c9ced4'));
  out.labels.push(signMesh(tracker, aniso, site.name, '#1b2530', '#7fd0ff', cx, 9, r.z1 + 0.3, 0, 26, 4.5));
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 16 });
};

/** Metro landmark styles. Park and petrol station come from the shared builders. */
export const METRO_SITE_BUILDERS: Partial<Record<SiteKind, SiteBuilder>> = {
  spire: skyTower,
  tower: skyTower,
  mall: metroMall,
  complex: complexHub,
  park: KING_SITE_BUILDERS.park,
  fuel: KING_SITE_BUILDERS.fuel,
};

