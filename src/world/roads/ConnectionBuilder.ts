import * as THREE from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import { mulberry32 } from '../../core/random';
import { signMesh } from '../cities/CityLandmarks';
import { barrierOffset, CITY_NAMES, normalOf, SHOULDER_M, SPEED_LIMIT_KMH, type CentreSample, type RoadConnection } from './connectionPlan';

/*
 * 3D builder for one intercity connection. Everything is merged per material, so a whole
 * connection costs a handful of draw calls plus instanced lamps and trees. The geometry is
 * generated from the same centreline and widths as the colliders and the maps.
 */

const ASPHALT = '#3a3d42';
const SHOULDER = '#6b6e70';
const PAINT = '#f1f1ec';
const YELLOW = '#e9b322';
const CONCRETE = '#b9bcbd';
const POLE = '#8b9096';
const TREE = '#3f7a43';
const TREE_B = '#52884b';
const GUIDE = '#1f6b3a';

/** Bakes triangles with per-vertex normals. Flat surfaces and boxes only. */
class Batch {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly idx: number[] = [];

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** Quad a-b-c-d (any consistent order); double-sided materials make winding irrelevant. */
  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  get empty(): boolean {
    return this.idx.length === 0;
  }

  build(tracker: ResourceTracker, material: THREE.Material): THREE.Mesh | null {
    if (this.empty) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setIndex(this.idx);
    const mesh = new THREE.Mesh(tracker.track(g), material);
    mesh.receiveShadow = false;
    return mesh;
  }
}

/** A flat band between two lateral offset curves, over sample range [i0, i1] (inclusive). */
function band(
  b: Batch,
  c: RoadConnection,
  offA: (i: number) => number,
  offB: (i: number) => number,
  y: number,
  i0: number,
  i1: number,
): void {
  for (let i = i0; i < i1; i++) {
    const p = c.samples[i]!;
    const q = c.samples[i + 1]!;
    const np = normalOf(p);
    const nq = normalOf(q);
    const a = b.vertex(p.x + np.x * offA(i), y, p.z + np.z * offA(i), 0, 1, 0);
    const d = b.vertex(p.x + np.x * offB(i), y, p.z + np.z * offB(i), 0, 1, 0);
    const e = b.vertex(q.x + nq.x * offB(i + 1), y, q.z + nq.z * offB(i + 1), 0, 1, 0);
    const f = b.vertex(q.x + nq.x * offA(i + 1), y, q.z + nq.z * offA(i + 1), 0, 1, 0);
    b.quad(a, d, e, f);
  }
}

/** A vertical barrier: a prism along one side of the road, from the ground to `top`. */
function wall(b: Batch, c: RoadConnection, side: 1 | -1, thick: number, top: number, i0: number, i1: number): void {
  for (let i = i0; i < i1; i++) {
    const p = c.samples[i]!;
    const q = c.samples[i + 1]!;
    const corners = (s: typeof p, off: number, h: number): number[] => {
      const n = normalOf(s);
      return [s.x + n.x * off, s.z + n.z * off, h];
    };
    const o1 = barrierOffset(p) * side;
    const o2 = barrierOffset(q) * side;
    const inner = -thick / 2;
    const outer = thick / 2;
    // Eight corners: inner and outer faces, at the bottom and the top.
    const pts = [
      corners(p, o1 + inner * side, 0),
      corners(p, o1 + outer * side, 0),
      corners(p, o1 + outer * side, top),
      corners(p, o1 + inner * side, top),
      corners(q, o2 + outer * side, 0),
      corners(q, o2 + inner * side, 0),
      corners(q, o2 + inner * side, top),
      corners(q, o2 + outer * side, top),
    ];
    const v = pts.map(([x, z, y]) => b.vertex(x!, y!, z!, 0, 1, 0));
    // Top, outer and inner faces (the bottom is never seen).
    b.quad(v[3]!, v[2]!, v[7]!, v[6]!);
    b.quad(v[1]!, v[4]!, v[7]!, v[2]!);
    b.quad(v[0]!, v[3]!, v[6]!, v[5]!);
  }
}

/** Lateral positions of the lane lines. */
const DASH_PERIOD = 12;
const DASH_ON = 4;

export function buildConnectionGroup(
  c: RoadConnection,
  tracker: ResourceTracker,
  aniso: number,
  seed: number,
): THREE.Group {
  const root = new THREE.Group();
  root.name = `connection-${c.id}`;
  const n = c.samples.length - 1;
  const hw = (i: number): number => c.samples[i]!.hw;

  // Carriageway surface.
  const asphalt = new Batch();
  band(asphalt, c, (i) => -hw(i), (i) => hw(i), 0.04, 0, n);
  add(root, asphalt.build(tracker, tracker.track(new THREE.MeshStandardMaterial({ color: ASPHALT, roughness: 0.95, side: THREE.DoubleSide }))));

  // Shoulders, both sides.
  const shoulder = new Batch();
  band(shoulder, c, (i) => hw(i), (i) => hw(i) + SHOULDER_M, 0.035, 0, n);
  band(shoulder, c, (i) => -hw(i) - SHOULDER_M, (i) => -hw(i), 0.035, 0, n);
  add(root, shoulder.build(tracker, tracker.track(new THREE.MeshStandardMaterial({ color: SHOULDER, roughness: 1, side: THREE.DoubleSide }))));

  // Paint: solid edge lines, the double yellow centre line, and dashed lane dividers.
  const paint = new Batch();
  const edgeW = 0.25;
  band(paint, c, (i) => hw(i) - 0.6, (i) => hw(i) - 0.6 + edgeW, 0.05, 0, n);
  band(paint, c, (i) => -hw(i) + 0.6 - edgeW, (i) => -hw(i) + 0.6, 0.05, 0, n);
  for (const lane of [-0.5, 0.5]) {
    // Dashed dividers at mid-lane positions in each direction: one dash per period.
    for (let i = 0; i < n; i++) {
      const s = c.samples[i]!.s;
      if (s % DASH_PERIOD < DASH_ON) {
        const off = (i: number): number => lane * hw(i);
        band(paint, c, off, (i2) => off(i2) + 0.15, 0.05, i, i + 1);
      }
    }
  }
  add(root, paint.build(tracker, tracker.track(new THREE.MeshStandardMaterial({ color: PAINT, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }))));
  const yellow = new Batch();
  band(yellow, c, () => -0.45, () => -0.3, 0.052, 0, n);
  band(yellow, c, () => 0.3, () => 0.45, 0.052, 0, n);
  add(root, yellow.build(tracker, tracker.track(new THREE.MeshStandardMaterial({ color: YELLOW, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }))));

  // Concrete safety barriers on both shoulders, from the ground up.
  const barrier = new Batch();
  for (const side of [1, -1] as const) {
    for (const piece of c.pieces) {
      if (piece.kind === 'line') wall(barrier, c, side, 0.6, 0.85, piece.i0, piece.i1);
      else for (let i = piece.i0; i < piece.i1; i++) wall(barrier, c, side, 0.6, 0.85, i, i + 1);
    }
  }
  add(root, barrier.build(tracker, tracker.track(new THREE.MeshStandardMaterial({ color: CONCRETE, roughness: 0.9, side: THREE.DoubleSide }))));

  // Highway lamps every 60 m on both outer verges, and trees between them.
  const rnd = mulberry32(seed);
  const poleGeo = tracker.track(new THREE.CylinderGeometry(0.12, 0.16, 8, 6).translate(0, 4, 0));
  const poles: { x: number; z: number }[] = [];
  const trees: { x: number; z: number; r: number }[] = [];
  let nextLamp = 0;
  let nextTree = 20;
  for (let i = 0; i <= n; i++) {
    const p = c.samples[i]!;
    const nrm = normalOf(p);
    if (p.s >= nextLamp) {
      for (const side of [1, -1]) {
        const o = barrierOffset(p) * side + 2.2 * side;
        poles.push({ x: p.x + nrm.x * o, z: p.z + nrm.z * o });
      }
      nextLamp += 60;
    }
    if (p.s >= nextTree && p.s > 100 && p.s < c.length - 100) {
      for (const side of [1, -1]) {
        const o = barrierOffset(p) * side + (6 + rnd() * 6) * side;
        trees.push({ x: p.x + nrm.x * o, z: p.z + nrm.z * o, r: 2.6 + rnd() * 1.6 });
      }
      nextTree += 30 + rnd() * 12;
    }
  }
  if (poles.length) {
    const lamps = new THREE.InstancedMesh(poleGeo, tracker.track(new THREE.MeshStandardMaterial({ color: POLE, roughness: 0.6, metalness: 0.3 })), poles.length);
    const m = new THREE.Matrix4();
    poles.forEach((q, k) => lamps.setMatrixAt(k, m.makeTranslation(q.x, 0, q.z)));
    lamps.instanceMatrix.needsUpdate = true;
    lamps.frustumCulled = true;
    root.add(lamps);
  }
  if (trees.length) {
    const treeGeo = tracker.track(new THREE.IcosahedronGeometry(1, 0));
    const crowns = new THREE.InstancedMesh(treeGeo, tracker.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true })), trees.length);
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    trees.forEach((t, k) => {
      // Crown sits on a short trunk; scale is the crown radius.
      m.compose(new THREE.Vector3(t.x, 2.6 + t.r * 0.6, t.z), new THREE.Quaternion(), new THREE.Vector3(t.r, t.r * 1.1, t.r));
      crowns.setMatrixAt(k, m);
      crowns.setColorAt(k, col.set(k % 3 === 0 ? TREE_B : TREE));
    });
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    root.add(crowns);
  }

  // Signs: a speed limit board every 400 m, and a gantry board at each end.
  const sign = (text: string, bg: string, fg: string, x: number, y: number, z: number, rotY: number, w: number, h: number): void => {
    const mesh = signMesh(tracker, aniso, text, bg, fg, x, y, z, rotY, w, h);
    root.add(mesh);
  };
  const poleSign = (x: number, z: number, rotY: number, text: string, bg: string, fg: string, w: number, h: number, y: number): void => {
    const pole = new THREE.Mesh(tracker.track(new THREE.CylinderGeometry(0.08, 0.08, y, 6).translate(0, y / 2, 0)), tracker.track(new THREE.MeshStandardMaterial({ color: POLE })));
    pole.position.set(x, 0, z);
    root.add(pole);
    sign(text, bg, fg, x, y, z, rotY, w, h);
  };
  for (let s = 400; s < c.length - 200; s += 400) {
    const p = pointSample(c, s);
    const nrm = normalOf(p);
    const o = barrierOffset(p) + 1.6;
    // Faces oncoming traffic: its front looks back along the road.
    const rot = Math.atan2(-p.tx, -p.tz);
    poleSign(p.x + nrm.x * o, p.z + nrm.z * o, rot, `${SPEED_LIMIT_KMH} KM/H`, '#f4f4f0', '#1b1b1b', 2.2, 1.3, 2.6);
  }
  // Gantry direction boards across the carriageway, near each end, facing traffic arriving there.
  // `forward` +1 faces drivers travelling along the road (from the start end), -1 faces the reverse.
  const gantry = (s: number, toward: string, forward: 1 | -1): void => {
    const p = pointSample(c, s);
    const rot = Math.atan2(-forward * p.tx, -forward * p.tz);
    const half = p.hw + SHOULDER_M + 1.5;
    const nrm = normalOf(p);
    const y = 6.2;
    for (const side of [1, -1]) {
      const px = p.x + nrm.x * half * side;
      const pz = p.z + nrm.z * half * side;
      const leg = new THREE.Mesh(tracker.track(new THREE.CylinderGeometry(0.14, 0.14, y, 6).translate(0, y / 2, 0)), tracker.track(new THREE.MeshStandardMaterial({ color: POLE })));
      leg.position.set(px, 0, pz);
      root.add(leg);
    }
    sign(`TO ${toward}`, GUIDE, '#ffffff', p.x, y, p.z, rot, half * 2 + 1, 2.4);
  };
  const destFrom = CITY_NAMES[c.from.city];
  const destTo = CITY_NAMES[c.to.city];
  // Leaving the start city: the board near the start points to the far city.
  gantry(80, destTo, 1);
  // Leaving the far city: the board near the far end points back to the start city.
  gantry(c.length - 80, destFrom, -1);
  return root;
}

function add(root: THREE.Group, mesh: THREE.Mesh | null): void {
  if (mesh) root.add(mesh);
}

/** Centreline sample at distance s (linearly interpolated). */
function pointSample(c: RoadConnection, s: number): CentreSample {
  const smp = c.samples;
  let lo = 0;
  let hi = smp.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (smp[mid]!.s < s) lo = mid;
    else hi = mid;
  }
  const a = smp[lo]!;
  const b = smp[hi]!;
  const t = b.s - a.s > 0 ? (s - a.s) / (b.s - a.s) : 0;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: a.tx, tz: a.tz, s, hw: a.hw + (b.hw - a.hw) * t };
}
