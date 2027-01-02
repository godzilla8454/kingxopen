import { toScreen, type CityMap, type MapRoadKind, type View } from '../world/map/mapModel';
import type { DistrictId } from '../world/cities/CityTypes';

/*
 * Canvas painter shared by the World Map and the minimap. It draws a city's real geometry
 * (from its CityMap) through a world→screen View. The same code serves both, so the minimap
 * and the full map can never disagree about where a road is.
 */

export const MAP_COLOURS = {
  void: '#0c131d',
  grid: 'rgba(160, 190, 230, 0.06)',
  boundary: '#ffc20e',
  reservedEdge: '#6f7a8a',
  district: {
    downtown: '#2e3f58',
    commercial: '#36486a',
    residential: '#2d4340',
    industrial: '#443e33',
    entertainment: '#4a395d',
    outskirts: '#243227',
  } satisfies Record<DistrictId, string>,
  block: '#3c4c63',
  park: '#3f7d4a',
  site: '#7a6430',
  siteEdge: '#ffc20e',
  casing: '#070b11',
  road: {
    highway: '#e7b444',
    avenue: '#bcc6d3',
    street: '#838e9d',
    plaza: '#515d6e',
    lot: '#4a5566',
  } satisfies Record<MapRoadKind, string>,
  junction: '#eef2f7',
  flyover: '#b9c2cf',
  exit: '#ffc20e',
  label: '#f4f7fb',
  labelDim: '#a3afbf',
} as const;

export interface PaintOptions {
  /** Draw district names and landmark names (needs enough on-screen room). */
  labels: boolean;
  /** Draw junction dots. */
  junctions: boolean;
  /** Draw landmark icons. */
  icons: boolean;
  /** Draw boundary exit dots. */
  exits: boolean;
}

const CASING_M = 1.3;

function rectScreen(ctx: CanvasRenderingContext2D, v: View, x0: number, x1: number, z0: number, z1: number): void {
  const a = toScreen(v, x0, z0);
  const b = toScreen(v, x1, z1);
  ctx.rect(a.x, a.z, b.x - a.x, b.z - a.z);
}

/** Paints one city's real geometry. Reserved cities only show their dashed boundary. */
export function paintCity(
  ctx: CanvasRenderingContext2D,
  map: CityMap,
  v: View,
  playable: boolean,
  o: PaintOptions,
): void {
  const b = map.bounds;
  // Real water (the sea). Drawn first and unclipped: it is a real area, not city land.
  for (const w of map.water) {
    ctx.fillStyle = w.colour;
    ctx.fillRect(...screenRect(v, w.rect));
  }
  if (!playable) {
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = MAP_COLOURS.reservedEdge;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    rectScreen(ctx, v, b.x0, b.x1, b.z0, b.z1);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Land: every district area, first match wins (areas are listed in priority order).
  ctx.save();
  ctx.beginPath();
  rectScreen(ctx, v, b.x0, b.x1, b.z0, b.z1);
  ctx.clip();
  ctx.fillStyle = MAP_COLOURS.district.outskirts;
  ctx.fillRect(...screenRect(v, b));
  for (let i = map.areas.length - 1; i >= 0; i--) {
    const a = map.areas[i]!;
    ctx.fillStyle = MAP_COLOURS.district[a.district];
    ctx.fillRect(...screenRect(v, a.rect));
  }

  // Blocks (sidewalks and buildings live inside them).
  ctx.fillStyle = MAP_COLOURS.block;
  for (const r of map.blocks) ctx.fillRect(...screenRect(v, r));

  // Landmark footprints: parks are green, the rest are built sites.
  for (const s of map.sites) {
    ctx.fillStyle = s.kind === 'park' ? MAP_COLOURS.park : MAP_COLOURS.site;
    ctx.fillRect(...screenRect(v, s.rect));
  }

  // Roads: a dark casing first, then the surface, so edges read clearly at every zoom.
  ctx.fillStyle = MAP_COLOURS.casing;
  for (const r of map.roads) {
    const x = r.rect;
    const m = CASING_M;
    ctx.fillRect(...screenRect(v, { x0: x.x0 - m, x1: x.x1 + m, z0: x.z0 - m, z1: x.z1 + m }));
  }
  const order: MapRoadKind[] = ['lot', 'plaza', 'street', 'avenue', 'highway'];
  for (const kind of order) {
    ctx.fillStyle = MAP_COLOURS.road[kind];
    for (const r of map.roads) if (r.kind === kind) ctx.fillRect(...screenRect(v, r.rect));
  }

  // Roundabout islands.
  ctx.fillStyle = MAP_COLOURS.park;
  for (const r of map.roundabouts) {
    const c = toScreen(v, r.x, r.z);
    ctx.beginPath();
    ctx.arc(c.x, c.z, Math.max(1, r.islandR * v.scale), 0, Math.PI * 2);
    ctx.fill();
  }
  // Elevated decks: a lighter deck with a dark edge, over the road it crosses.
  for (const f of map.flyovers) {
    ctx.fillStyle = MAP_COLOURS.casing;
    ctx.fillRect(...screenRect(v, { x0: f.x0 - 0.8, x1: f.x1 + 0.8, z0: f.z0 - 0.8, z1: f.z1 + 0.8 }));
    ctx.fillStyle = MAP_COLOURS.flyover;
    ctx.fillRect(...screenRect(v, f));
  }
  ctx.restore();

  // Boundary.
  ctx.save();
  ctx.strokeStyle = MAP_COLOURS.boundary;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  rectScreen(ctx, v, b.x0, b.x1, b.z0, b.z1);
  ctx.stroke();
  ctx.restore();

  if (o.junctions && v.scale >= 0.2) {
    ctx.fillStyle = MAP_COLOURS.junction;
    for (const j of map.junctions) {
      const c = toScreen(v, j.x, j.z);
      ctx.beginPath();
      ctx.arc(c.x, c.z, Math.max(1.2, 0.18 * v.scale * 10), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (o.exits) {
    ctx.fillStyle = MAP_COLOURS.exit;
    for (const e of map.exits) {
      const c = toScreen(v, e.x, e.z);
      ctx.beginPath();
      ctx.arc(c.x, c.z, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (o.icons) {
    for (const s of map.sites) {
      if (s.kind === 'park') continue;
      const c = toScreen(v, (s.rect.x0 + s.rect.x1) / 2, (s.rect.z0 + s.rect.z1) / 2);
      ctx.fillStyle = MAP_COLOURS.siteEdge;
      ctx.beginPath();
      ctx.arc(c.x, c.z, 3.4, 0, Math.PI * 2);
      ctx.fill();
      if (o.labels) paintText(ctx, s.name, c.x, c.z - 8, 10, MAP_COLOURS.label, 600);
    }
  }

  if (o.labels) {
    for (const a of map.areas) {
      if (a.district === 'outskirts') continue;
      const c = toScreen(v, (a.rect.x0 + a.rect.x1) / 2, (a.rect.z0 + a.rect.z1) / 2);
      paintText(ctx, a.name.toUpperCase(), c.x, c.z + 3, 9, MAP_COLOURS.labelDim, 600, 2.5);
    }
  }
}

/**
 * A connection's carriageway, drawn from its real outline (true width and taper). Casing first
 * so the edges read clearly at every zoom, then the surface in the highway colour.
 */
export function paintConnection(ctx: CanvasRenderingContext2D, outline: readonly { x: number; z: number }[], v: View): void {
  if (outline.length < 3) return;
  const path = (): void => {
    ctx.beginPath();
    outline.forEach((p, i) => {
      const s = toScreen(v, p.x, p.z);
      if (i === 0) ctx.moveTo(s.x, s.z);
      else ctx.lineTo(s.x, s.z);
    });
    ctx.closePath();
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = MAP_COLOURS.casing;
  ctx.lineWidth = Math.max(1, 2.6 * Math.min(1, v.scale * 4));
  path();
  ctx.stroke();
  ctx.fillStyle = MAP_COLOURS.road.highway;
  path();
  ctx.fill();
  ctx.restore();
}

function screenRect(v: View, r: { x0: number; x1: number; z0: number; z1: number }): [number, number, number, number] {
  const a = toScreen(v, r.x0, r.z0);
  const b = toScreen(v, r.x1, r.z1);
  return [a.x, a.z, b.x - a.x, b.z - a.z];
}

/** Text with a dark halo so it stays readable on any land colour. */
export function paintText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  colour: string,
  weight = 600,
  tracking = 0,
): void {
  ctx.save();
  ctx.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size / 3);
  ctx.strokeStyle = 'rgba(5, 9, 14, 0.9)';
  ctx.fillStyle = colour;
  if (tracking > 0 && 'letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${tracking}px`;
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * Vehicle arrow: tip points along `angle` (see headingToArrowAngle). Drawn at (x, y) with
 * size `s` pixels from tip to tail. White body with a dark outline, readable on any land.
 */
export function paintArrow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.72, s * 0.82);
  ctx.lineTo(0, s * 0.42);
  ctx.lineTo(-s * 0.72, s * 0.82);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, s * 0.22);
  ctx.strokeStyle = '#05080d';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}
