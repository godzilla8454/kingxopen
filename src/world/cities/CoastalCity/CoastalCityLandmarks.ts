import * as THREE from 'three';
import type { Site, SiteKind } from '../CityPlan';
import type { Rect } from '../CityTypes';
import { cylinder, rectBox } from '../CityGeometry';
import { KING_SITE_BUILDERS, signMesh, type SiteBuilder } from '../CityLandmarks';

const WHITE = '#f6f3ec';
const TEAL = '#2fa3b8';
const CORAL = '#e8735a';

const centre = (r: Rect): { cx: number; cz: number } => ({ cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2 });
const inset = (r: Rect, n: number): Rect => ({ x0: r.x0 + n, x1: r.x1 - n, z0: r.z0 + n, z1: r.z1 - n });

/** SEABREEZE RESORT: stepped white terraces with teal glass and coral balcony bands. */
const resort: SiteBuilder = (site: Site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 8, WHITE)); // podium
  add('facade', rectBox(inset(r, 6), 8, 36, TEAL)); // main block
  add('plain', rectBox(inset(r, 5.6), 18, 19.4, CORAL)); // balcony band
  add('facade', rectBox(inset(r, 14), 36, 58, TEAL)); // upper terrace
  add('plain', rectBox(inset(r, 13.6), 48, 49.4, CORAL)); // balcony band
  add('plain', rectBox(inset(r, 22), 58, 62, WHITE)); // crown
  out.labels.push(signMesh(tracker, aniso, site.name, '#0f4c5c', '#ffe9b0', cx, 5, r.z1 + 0.2, 0, 30, 5));
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 62 });
};

/** POINT LIGHT: a white lighthouse-style tower with a lit lantern room on a square base. */
const lighthouse: SiteBuilder = (site: Site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 6, WHITE)); // base
  add('plain', cylinder(cx, cz, 7, 4.5, 6, 60, 20, WHITE)); // tapering tower
  add('plain', cylinder(cx, cz, 4.8, 4.8, 60, 66, 20, CORAL)); // lantern band
  add('facade', cylinder(cx, cz, 3.6, 3.6, 66, 72, 20, '#ffe7a3')); // lantern room
  add('plain', cylinder(cx, cz, 4.2, 4.2, 72, 74, 20, '#3b3f46')); // roof
  out.labels.push(signMesh(tracker, aniso, site.name, '#0f3d4a', '#ffe7a3', cx, 4, r.z1 + 0.2, 0, 16, 3.6));
  out.occluders.push({ minX: cx - 8, maxX: cx + 8, minZ: cz - 8, maxZ: cz + 8, top: 74 });
};

/** SEAFRONT MALL: a long two-storey sea-facing mall with a teal canopy and glazed frontage. */
const seafrontMall: SiteBuilder = (site: Site, bin, tracker, aniso, out) => {
  const r = site.rect;
  const { cx, cz } = centre(r);
  const add = (kind: 'facade' | 'plain', g: THREE.BufferGeometry): void => bin.add(kind, cx, cz, g);
  add('plain', rectBox(r, 0, 18, '#efe3c8')); // sandstone body
  add('facade', rectBox(inset(r, 3), 3, 14, '#3fa7bd')); // glazed frontage
  add('plain', rectBox({ x0: r.x0, x1: r.x1, z0: r.z1 - 6, z1: r.z1 + 2 }, 11, 12.4, TEAL)); // canopy
  add('plain', rectBox(inset(r, 2), 18, 20, WHITE)); // parapet
  out.labels.push(signMesh(tracker, aniso, site.name, '#0f4c5c', '#ffe9b0', cx, 14, r.z1 + 2.2, 0, 28, 5));
  out.occluders.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, top: 20 });
};

/** Coastal landmark styles. Park and petrol station come from the shared builders. */
export const COASTAL_SITE_BUILDERS: Partial<Record<SiteKind, SiteBuilder>> = {
  tower: lighthouse,
  spire: lighthouse,
  hotel: resort,
  mall: seafrontMall,
  park: KING_SITE_BUILDERS.park,
  fuel: KING_SITE_BUILDERS.fuel,
};
