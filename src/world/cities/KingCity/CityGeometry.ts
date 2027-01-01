import * as THREE from 'three';
import type { ResourceTracker } from '../../../core/ResourceTracker';
import { paintGeometry } from '../../../scene/geometryUtils';
import type { Rect } from '../CityTypes';

/** One facade texture tile is 8 m wide, matching scene/textures.ts. */
const FACADE_TILE_M = 8;

/** Every geometry produced here has position, normal, uv and color, so parts can be merged. */
export function colored(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  return paintGeometry(geo, color);
}

/**
 * Axis-aligned box in world coordinates. UVs are in world metres (÷8 for the facade
 * tile), so windows keep a real-world size on every building.
 */
export function worldBox(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  color: THREE.ColorRepresentation,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(Math.max(x1 - x0, 1e-3), Math.max(y1 - y0, 1e-3), Math.max(z1 - z0, 1e-3));
  geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    if (ny > 0.5) uv.setXY(i, px / FACADE_TILE_M, pz / FACADE_TILE_M);
    else if (nx > 0.5) uv.setXY(i, pz / FACADE_TILE_M, py / FACADE_TILE_M);
    else uv.setXY(i, px / FACADE_TILE_M, py / FACADE_TILE_M);
  }
  uv.needsUpdate = true;
  return colored(geo, color);
}

/** Box from a rectangle footprint and a height range. */
export function rectBox(r: Rect, y0: number, y1: number, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  return worldBox(r.x0, r.x1, y0, y1, r.z0, r.z1, color);
}

/** Flat horizontal quad at height y covering a rectangle, with UVs in tile metres. */
export function groundQuad(r: Rect, y: number, color: THREE.ColorRepresentation, tileM = 10): THREE.BufferGeometry {
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const geo = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2);
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / tileM), uv.getY(i) * (d / tileM));
  uv.needsUpdate = true;
  return colored(geo, color);
}

/** Vertical quad between two points at height y0..y1 (used for signs, road markings on walls). */
export function verticalQuad(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y0: number,
  y1: number,
  color: THREE.ColorRepresentation,
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const nx = -(bz - az);
  const nz = bx - ax;
  const len = Math.hypot(nx, nz) || 1;
  const n = [nx / len, 0, nz / len];
  const pos = new Float32Array([ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az]);
  const norm = new Float32Array(n.concat(n, n, n, n, n));
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return colored(geo, color);
}

/**
 * Triangular prism roof over a rectangle. The ridge runs along the longer side. Gable
 * triangles use the wall colour so they read as wall, the slopes use the roof colour.
 */
export function gableRoof(
  r: Rect,
  y0: number,
  height: number,
  roofColor: THREE.ColorRepresentation,
  wallColor: THREE.ColorRepresentation,
): THREE.BufferGeometry[] {
  const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const out: THREE.BufferGeometry[] = [];
  const tri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    color: THREE.ColorRepresentation,
  ): void => {
    // Orient outward: the building centre (below the ridge) is inside.
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const ix = cx - a[0], iy = (y0 + height * 0.3) - a[1], iz = cz - a[2];
    let pts = [a, b, c];
    if (nx * ix + ny * iy + nz * iz > 0) {
      pts = [a, c, b];
      nx = -nx; ny = -ny; nz = -nz;
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    const n = [nx / len, ny / len, nz / len];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([...n, ...n, ...n], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
    out.push(colored(geo, color));
  };
  const yr = y0 + height;
  if (alongX) {
    const m = cz;
    // Slopes
    tri([r.x0, y0, r.z0], [r.x1, y0, r.z0], [r.x1, yr, m], roofColor);
    tri([r.x0, y0, r.z0], [r.x1, yr, m], [r.x0, yr, m], roofColor);
    tri([r.x0, y0, r.z1], [r.x1, y0, r.z1], [r.x1, yr, m], roofColor);
    tri([r.x0, y0, r.z1], [r.x1, yr, m], [r.x0, yr, m], roofColor);
    // Gables
    tri([r.x0, y0, r.z0], [r.x0, yr, m], [r.x0, y0, r.z1], wallColor);
    tri([r.x1, y0, r.z0], [r.x1, y0, r.z1], [r.x1, yr, m], wallColor);
  } else {
    const m = cx;
    tri([r.x0, y0, r.z0], [r.x1, y0, r.z0], [m, yr, r.z0], roofColor);
    tri([r.x0, y0, r.z0], [m, yr, r.z0], [m, yr, r.z1], roofColor);
    tri([r.x1, y0, r.z0], [r.x1, y0, r.z1], [m, yr, r.z1], roofColor);
    tri([r.x1, y0, r.z0], [m, yr, r.z1], [m, yr, r.z0], roofColor);
    tri([r.x0, y0, r.z0], [m, yr, r.z0], [r.x0, y0, r.z1], wallColor);
    tri([r.x1, y0, r.z0], [r.x1, y0, r.z1], [m, yr, r.z0], wallColor);
  }
  return out;
}

/** Shared canvas helper. Returns a tracked CanvasTexture with centred text. */
export function labelTexture(
  tracker: ResourceTracker,
  text: string,
  bg: string,
  fg: string,
  aniso: number,
  width = 512,
  height = 128,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = fg;
    ctx.font = `900 ${Math.round(height * 0.52)}px system-ui, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, width / 2, height / 2 + 2, width * 0.92);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tracker.track(tex);
}

/** Cylinder between two heights, centred on (x, z). Open-ended for tubes and bowls. */
export function cylinder(
  x: number,
  z: number,
  rTop: number,
  rBottom: number,
  y0: number,
  y1: number,
  seg: number,
  color: THREE.ColorRepresentation,
  open = false,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, Math.max(y1 - y0, 1e-3), seg, 1, open);
  geo.translate(x, (y0 + y1) / 2, z);
  return colored(geo, color);
}
