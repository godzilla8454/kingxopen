import { el } from './dom';
import { paintArrow, paintCity, paintText, MAP_COLOURS, paintConnection } from './mapPaint';
import {
  CITY_ENTRIES,
  CITY_LINKS,
  cityAtPoint,
  cityEntry,
  exitPoint,
  findRoute,
  linkLength,
  worldExtent,
  type CityEntry,
  type CityId,
  type CityKey,
  type CityLink,
} from '../world/cities/registry';
import {
  fitView,
  headingToArrowAngle,
  toScreen,
  toWorld,
  type MapPoint,
  type View,
} from '../world/map/mapModel';

/*
 * World Map. One canvas draws the real world: each city's roads, blocks, districts and
 * landmarks, the road exits and the planned links between cities. Every point on the map is
 * a point in the 3D world (metres, x east, z south). Nothing is decorative.
 */

export interface PlayerFix extends MapPoint {
  heading: number;
  /** True while driving or paused. False at the menu (the arrow is hidden). */
  active: boolean;
}

export interface WorldMapOptions {
  onBack(): void;
  /** City currently loaded in the 3D world. */
  loadedCity(): CityId;
  /** Player pose, or null before a world exists. */
  player(): PlayerFix | null;
}

const PAD = 36;
const ZOOM_MIN_F = 0.6;
const ZOOM_MAX_F = 16;
const MARKER_HIT = 18;

function fmtM(v: number): string {
  return `${Math.round(v).toLocaleString('en-GB')} m`;
}

function fmtKm(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(2)} km` : fmtM(v);
}

/** Full-screen map overlay. Opened from the main menu and the pause menu. */
export class WorldMap {
  readonly root: HTMLElement;
  private readonly opts: WorldMapOptions;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly info: HTMLElement;
  private readonly list: HTMLElement;
  private readonly zoomLabel: HTMLElement;
  private readonly centreBtn: HTMLButtonElement;
  private readonly extent = worldExtent();

  private cssW = 0;
  private cssH = 0;
  private fit: View = { scale: 0.2, ox: 0, oy: 0 };
  private view: View = { scale: 0.2, ox: 0, oy: 0 };
  private initialised = false;
  private selected: CityKey | null = null;
  private destination: CityKey | null = null;
  private dirty = true;
  private lastPlayerKey = '';
  private shown = false;
  private raf = 0;
  private panelTimer = 0;
  private resizeObs: ResizeObserver | null = null;

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private drag: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
  private pinch: { dist: number; scale: number; cx: number; cy: number; view: View } | null = null;

  constructor(opts: WorldMapOptions) {
    this.opts = opts;

    this.canvas = el('canvas', {
      class: 'wm-canvas-el',
      role: 'img',
      'aria-label': 'Map of the four cities in the world',
    }) as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;

    this.zoomLabel = el('span', { class: 'wm-zoom-value', text: '100%' });
    this.centreBtn = el('button', {
      class: 'wm-btn',
      type: 'button',
      onclick: () => this.centreOnPlayer(),
    }, 'CENTRE ON ME') as HTMLButtonElement;
    this.list = el('div', { class: 'wm-list', role: 'list' });
    this.info = el('div', { class: 'wm-info', 'aria-live': 'polite' });

    this.root = el(
      'section',
      { class: 'screen worldmap hidden', id: 'worldmap', 'aria-label': 'World map' },
      el(
        'header',
        { class: 'wm-head' },
        el('div', { class: 'wm-title' }, el('h2', { text: 'WORLD MAP' }), el('span', { class: 'wm-sub', text: 'REAL WORLD COORDINATES · METRES' })),
        el('button', { class: 'wm-btn wm-back', type: 'button', onclick: () => this.opts.onBack() }, '← BACK'),
      ),
      el(
        'div',
        { class: 'wm-body' },
        el(
          'div',
          { class: 'wm-mapwrap' },
          el(
            'div',
            { class: 'wm-toolbar', role: 'toolbar', 'aria-label': 'Map controls' },
            el('button', { class: 'wm-btn', type: 'button', 'aria-label': 'Zoom in', onclick: () => this.zoomBy(1.4) }, '+'),
            el('button', { class: 'wm-btn', type: 'button', 'aria-label': 'Zoom out', onclick: () => this.zoomBy(1 / 1.4) }, '−'),
            this.zoomLabel,
            this.centreBtn,
            el('button', { class: 'wm-btn wm-reset', type: 'button', onclick: () => this.resetView() }, 'RESET MAP VIEW'),
          ),
          el('div', { class: 'wm-canvas' }, this.canvas),
          el(
            'div',
            { class: 'wm-legend', 'aria-hidden': 'true' },
            legendItem('wm-sw-highway', 'Highway'),
            legendItem('wm-sw-avenue', 'Avenue'),
            legendItem('wm-sw-street', 'Street'),
            legendItem('wm-sw-planned', 'Planned link'),
            legendItem('wm-sw-route', 'Open route'),
            legendItem('wm-sw-you', 'You'),
          ),
          el('p', { class: 'wm-hint', text: 'Drag to pan · wheel, pinch or +/− to zoom · tap a city to select it' }),
        ),
        el('aside', { class: 'wm-side' }, el('h3', { class: 'wm-h', text: 'LOCATIONS' }), this.list, this.info),
      ),
    );

    this.buildList();
    this.bindPointer();
    this.refresh();
  }

  show(): void {
    if (this.shown) return;
    this.shown = true;
    this.root.classList.remove('hidden');
    this.resize();
    this.refresh();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.canvas);
    this.panelTimer = window.setInterval(() => this.refresh(), 250);
    this.loop();
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.classList.add('hidden');
    cancelAnimationFrame(this.raf);
    window.clearInterval(this.panelTimer);
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.pointers.clear();
    this.drag = null;
    this.pinch = null;
  }

  /** Sets the destination. Setting the current city clears it (the player is already there). */
  setDestination(key: CityKey | null): void {
    this.destination = key;
    this.refresh();
  }

  // ----------------------------------------------------------- layout ---

  private resize(): void {
    // Measure the canvas itself: its CSS box excludes the wrapper's border, and the drawing
    // must match exactly what is displayed or markers would sit a pixel or two off.
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const changed = w !== this.cssW || h !== this.cssH;
    this.cssW = w;
    this.cssH = h;
    this.fit = fitView(this.extent, w, h, PAD);
    if (!this.initialised) {
      this.view = { ...this.fit };
      this.initialised = true;
    } else if (changed) {
      // Keep the same world point centred after a layout change.
      const c = toWorld(this.view, w / 2, h / 2);
      this.view = { ...this.view, ox: w / 2 - c.x * this.view.scale, oy: h / 2 - c.z * this.view.scale };
    }
    this.dirty = true;
  }

  private buildList(): void {
    this.list.replaceChildren();
    for (const c of CITY_ENTRIES) {
      this.list.append(
        el(
          'button',
          {
            class: `wm-item wm-${c.status}`,
            type: 'button',
            role: 'listitem',
            'data-city': c.key,
            onclick: () => this.selectCity(c.key),
          },
          el('span', { class: 'wm-item-name', text: c.name }),
          el('span', { class: 'wm-tag', text: c.status === 'playable' ? 'PLAYABLE' : 'RESERVED' }),
        ),
      );
    }
  }

  // ------------------------------------------------------------- state ---

  private selectCity(key: CityKey): void {
    this.selected = key;
    this.refresh();
  }

  /** Recomputes the locations list, the info panel and the dirty flag. About 4 times a second. */
  private refresh(): void {
    const loaded = this.opts.loadedCity();
    const p = this.opts.player();
    const here = p ? cityAtPoint(p.x, p.z) : null;
    const currentKey: CityKey | null = p?.active ? (here?.key ?? null) : loaded;

    this.list.querySelectorAll<HTMLElement>('.wm-item').forEach((b) => {
      const key = b.dataset.city as CityKey;
      b.classList.toggle('is-selected', this.selected === key);
      b.classList.toggle('is-current', currentKey === key);
      b.classList.toggle('is-destination', this.destination === key);
    });
    this.centreBtn.disabled = !p?.active;
    this.renderInfo(p, currentKey, loaded);
    this.dirty = true;
  }

  private renderInfo(p: PlayerFix | null, currentKey: CityKey | null, loaded: CityId): void {
    const sel = this.selected ? cityEntry(this.selected) : null;
    const here = p ? cityAtPoint(p.x, p.z) : null;

    const where = !p
      ? 'Location unknown'
      : p.active
        ? here
          ? `Inside ${here.name}`
          : 'On the open road between cities'
        : `Spawn point in ${cityEntry(loaded).name} (start a game to track your position)`;

    const dist = p && sel ? Math.hypot(sel.centre.x - p.x, sel.centre.z - p.z) : null;

    const children: (Node | string | null)[] = [
      el(
        'div',
        { class: 'wm-here' },
        el('span', { class: 'wm-here-k', text: 'CURRENT LOCATION' }),
        el('span', { class: 'wm-here-v', text: where }),
        p ? el('span', { class: 'wm-here-xy', text: `x ${Math.round(p.x)} · z ${Math.round(p.z)}` }) : null,
      ),
    ];

    if (!sel) {
      children.push(el('p', { class: 'wm-empty', text: 'Select a city on the map or in the list.' }));
    } else {
      const districts = [...new Set(sel.map.areas.filter((a) => a.district !== 'outskirts').map((a) => a.name))];
      const landmarks = sel.map.sites.filter((s) => s.kind !== 'park').map((s) => s.name);
      children.push(
        el(
          'div',
          { class: 'wm-city-head' },
          el('h3', { class: 'wm-city-name', text: sel.name }),
          el('span', { class: `wm-badge wm-${sel.status}`, text: sel.status === 'playable' ? 'PLAYABLE' : 'RESERVED · NOT BUILT' }),
          currentKey === sel.key ? el('span', { class: 'wm-badge wm-here-badge', text: 'YOU ARE HERE' }) : null,
        ),
        el('p', { class: 'wm-summary', text: sel.summary }),
        el(
          'dl',
          { class: 'wm-facts' },
          el('dt', { text: 'Centre' }), el('dd', { text: `x ${sel.centre.x} · z ${sel.centre.z}` }),
          el('dt', { text: 'Boundary' }), el('dd', { text: `${Math.round(sel.bounds.x0)} … ${Math.round(sel.bounds.x1)} m east · ${Math.round(sel.bounds.z0)} … ${Math.round(sel.bounds.z1)} m south` }),
          el('dt', { text: 'Road exits' }), el('dd', { text: `${sel.exits.length}` }),
          el('dt', { text: 'Spawn' }), el('dd', { text: sel.spawn ? `x ${sel.spawn.x.toFixed(1)} · z ${sel.spawn.z.toFixed(1)}` : 'Not built' }),
          el('dt', { text: 'Distance' }), el('dd', { text: dist === null ? '—' : fmtKm(dist) }),
        ),
        districts.length
          ? el('div', { class: 'wm-tags' }, el('span', { class: 'wm-h', text: 'DISTRICTS' }), ...districts.map((n) => el('span', { class: 'wm-chip', text: n })))
          : null,
        landmarks.length
          ? el('div', { class: 'wm-tags' }, el('span', { class: 'wm-h', text: 'LANDMARKS' }), ...landmarks.map((n) => el('span', { class: 'wm-chip', text: n })))
          : null,
      );
    }

    children.push(this.routeBlock(currentKey));

    const actions = el('div', { class: 'wm-actions' });
    if (sel) {
      const isHere = currentKey === sel.key;
      actions.append(
        el(
          'button',
          { class: 'wm-btn primary', type: 'button', disabled: isHere, onclick: () => this.setDestination(sel.key) },
          isHere ? 'ALREADY HERE' : 'SET AS DESTINATION',
        ),
      );
      if (this.destination) {
        actions.append(el('button', { class: 'wm-btn', type: 'button', onclick: () => this.setDestination(null) }, 'CLEAR DESTINATION'));
      }
    }
    children.push(actions);

    this.info.replaceChildren(...children.filter((c): c is Node | string => c !== null));
  }

  /** Route status. Only a real open route is shown as drivable; otherwise the gap is explained. */
  private routeBlock(currentKey: CityKey | null): HTMLElement {
    if (!this.destination) {
      return el('div', { class: 'wm-route wm-route-none' }, el('span', { class: 'wm-route-k', text: 'ROUTE' }), el('span', { text: 'No destination set.' }));
    }
    const dest = cityEntry(this.destination);
    if (!currentKey) {
      return el('div', { class: 'wm-route wm-route-none' }, el('span', { class: 'wm-route-k', text: 'ROUTE' }), el('span', { text: `Route to ${dest.name} needs a current location.` }));
    }
    if (currentKey === this.destination) {
      return el('div', { class: 'wm-route wm-route-here' }, el('span', { class: 'wm-route-k', text: 'ROUTE' }), el('span', { text: `You are already in ${dest.name}.` }));
    }
    const route = findRoute(currentKey, this.destination);
    if (route) {
      return el(
        'div',
        { class: 'wm-route wm-route-open' },
        el('span', { class: 'wm-route-k', text: 'ROUTE OPEN' }),
        el('span', { text: `Drivable road to ${dest.name} through ${route.length} link(s). The green line shows it.` }),
      );
    }
    const link = CITY_LINKS.find((l) => (l.a.city === currentKey && l.b.city === this.destination) || (l.b.city === currentKey && l.a.city === this.destination));
    const gap = link ? Math.round(linkLength(link)) : null;
    return el(
      'div',
      { class: 'wm-route wm-route-blocked' },
      el('span', { class: 'wm-route-k', text: 'ROUTE NOT AVAILABLE' }),
      el('span', {
        text: link
          ? `${cityEntry(currentKey).name} and ${dest.name} are not connected by road yet. The planned link (${link.note}) would cover ${gap} m. No road or bridge exists there now.`
          : `${cityEntry(currentKey).name} and ${dest.name} are not connected by road yet. No link is planned.`,
      }),
    );
  }

  // -------------------------------------------------------------- view ---

  private zoomBy(f: number, cx?: number, cy?: number): void {
    const old = this.view.scale;
    const k = Math.min(this.fit.scale * ZOOM_MAX_F, Math.max(this.fit.scale * ZOOM_MIN_F, old * f));
    if (k === old) return;
    const ax = cx ?? this.cssW / 2;
    const ay = cy ?? this.cssH / 2;
    const r = k / old;
    this.view = { scale: k, ox: ax - (ax - this.view.ox) * r, oy: ay - (ay - this.view.oy) * r };
    this.dirty = true;
  }

  private resetView(): void {
    this.view = { ...this.fit };
    this.dirty = true;
  }

  private centreOnPlayer(): void {
    const p = this.opts.player();
    if (!p?.active) return;
    this.view = { ...this.view, ox: this.cssW / 2 - p.x * this.view.scale, oy: this.cssH / 2 - p.z * this.view.scale };
    this.dirty = true;
  }

  private localPoint(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private bindPointer(): void {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const p = this.localPoint(e);
        this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y);
      },
      { passive: false },
    );
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const p = this.localPoint(e);
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 1) {
        this.drag = { x: p.x, y: p.y, ox: this.view.ox, oy: this.view.oy, moved: false };
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = {
          dist: Math.hypot(a!.x - b!.x, a!.y - b!.y),
          scale: this.view.scale,
          cx: (a!.x + b!.x) / 2,
          cy: (a!.y + b!.y) / 2,
          view: { ...this.view },
        };
        this.drag = null;
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const p = this.localPoint(e);
      this.pointers.set(e.pointerId, p);
      if (this.pinch && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const cx = (a!.x + b!.x) / 2;
        const cy = (a!.y + b!.y) / 2;
        const f = dist / Math.max(1, this.pinch.dist);
        const k = Math.min(this.fit.scale * ZOOM_MAX_F, Math.max(this.fit.scale * ZOOM_MIN_F, this.pinch.scale * f));
        const r = k / this.pinch.view.scale;
        // Zoom around the pinch centre, then follow the centre's drift (two-finger pan).
        this.view = {
          scale: k,
          ox: cx - (this.pinch.cx - this.pinch.view.ox) * r,
          oy: cy - (this.pinch.cy - this.pinch.view.oy) * r,
        };
        this.dirty = true;
        return;
      }
      if (!this.drag) return;
      const dx = p.x - this.drag.x;
      const dy = p.y - this.drag.y;
      if (!this.drag.moved && Math.hypot(dx, dy) > 5) this.drag.moved = true;
      if (!this.drag.moved) return;
      this.view = { ...this.view, ox: this.drag.ox + dx, oy: this.drag.oy + dy };
      this.dirty = true;
    });
    const end = (e: PointerEvent): void => {
      const wasTap = this.drag && !this.drag.moved && this.pointers.size === 1;
      const p = this.localPoint(e);
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size === 0) this.drag = null;
      if (wasTap) this.hitMarker(p.x, p.y);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', (e) => {
      this.pointers.delete(e.pointerId);
      this.pinch = null;
      this.drag = null;
    });
  }

  /** Selects the city marker under a tap, if any. */
  private hitMarker(x: number, y: number): void {
    let best: CityEntry | null = null;
    let bestD = MARKER_HIT;
    for (const c of CITY_ENTRIES) {
      const m = toScreen(this.view, c.centre.x, c.centre.z);
      const d = Math.hypot(m.x - x, m.z - y);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) this.selectCity(best.key);
  }

  // -------------------------------------------------------------- draw ---

  private loop = (): void => {
    if (!this.shown) return;
    const p = this.opts.player();
    const pKey = p ? `${p.x.toFixed(1)}|${p.z.toFixed(1)}|${p.heading.toFixed(3)}|${p.active}` : '';
    if (pKey !== this.lastPlayerKey) {
      this.lastPlayerKey = pKey;
      this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = false;
      this.draw(p);
      this.zoomLabel.textContent = `${Math.round((this.view.scale / this.fit.scale) * 100)}%`;
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private draw(p: PlayerFix | null): void {
    const ctx = this.ctx;
    const w = this.cssW;
    const h = this.cssH;
    const v = this.view;
    ctx.fillStyle = MAP_COLOURS.void;
    ctx.fillRect(0, 0, w, h);

    // Coordinate grid every 500 m, so positions read as real metres.
    ctx.strokeStyle = MAP_COLOURS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const e = this.extent;
    for (let x = Math.ceil(e.x0 / 500) * 500; x <= e.x1; x += 500) {
      const a = toScreen(v, x, e.z0);
      const b = toScreen(v, x, e.z1);
      ctx.moveTo(a.x + 0.5, a.z);
      ctx.lineTo(b.x + 0.5, b.z);
    }
    for (let z = Math.ceil(e.z0 / 500) * 500; z <= e.z1; z += 500) {
      const a = toScreen(v, e.x0, z);
      const b = toScreen(v, e.x1, z);
      ctx.moveTo(a.x, a.z + 0.5);
      ctx.lineTo(b.x, b.z + 0.5);
    }
    ctx.stroke();

    // Published for tests: the view transform, so positions can be checked against pixels.
    this.canvas.dataset.view = `${v.scale.toFixed(5)},${v.ox.toFixed(2)},${v.oy.toFixed(2)}`;

    const detail = this.detail();
    const opts = { labels: detail >= 1.6, junctions: detail >= 2.5, icons: detail >= 1, exits: true };
    for (const c of CITY_ENTRIES) paintCity(ctx, c.map, v, c.status === 'playable', opts);

    this.paintLinks(p);
    this.paintMarkers(p);
    this.paintPlayer(p);
  }

  /** Zoom relative to the fitted view (1 = fit the whole world on screen). */
  private detail(): number {
    return this.view.scale / this.fit.scale;
  }

  private paintLinks(p: PlayerFix | null): void {
    const currentKey: CityKey | null = p?.active ? (cityAtPoint(p.x, p.z)?.key ?? null) : this.opts.loadedCity();
    const route = currentKey && this.destination ? findRoute(currentKey, this.destination) : null;
    const onRoute = new Set(route?.map((l) => l.id) ?? []);
    for (const link of CITY_LINKS) {
      const a = exitPoint(link.a.city, link.a.exit);
      const b = exitPoint(link.b.city, link.b.exit);
      this.paintLink(link, a, b, onRoute.has(link.id));
    }
  }

  private paintLink(link: CityLink, a: MapPoint, b: MapPoint, routed: boolean): void {
    const ctx = this.ctx;
    const v = this.view;
    ctx.save();
    if (link.status === 'open') {
      // Real carriageway width and taper first, then the route highlight on top when routed.
      if (link.outline) paintConnection(ctx, link.outline, v);
      // Only the selected route is drawn in the route colour; other open links keep the highway colour.
      if (!routed) {
        ctx.restore();
        return;
      }
      const pts = link.path ?? [a, b];
      ctx.strokeStyle = '#7dffa9';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (routed) {
        ctx.shadowColor = '#46d37a';
        ctx.shadowBlur = 8;
      }
      ctx.beginPath();
      pts.forEach((pt, i) => {
        const s = toScreen(v, pt.x, pt.z);
        if (i === 0) ctx.moveTo(s.x, s.z);
        else ctx.lineTo(s.x, s.z);
      });
      ctx.stroke();
    } else {
      // Planned corridor: a dashed reservation line, labelled, never a road.
      const sa = toScreen(v, a.x, a.z);
      const sb = toScreen(v, b.x, b.z);
      ctx.strokeStyle = MAP_COLOURS.exit;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([9, 6]);
      ctx.beginPath();
      ctx.moveTo(sa.x, sa.z);
      ctx.lineTo(sb.x, sb.z);
      ctx.stroke();
      ctx.setLineDash([]);
      const mx = (sa.x + sb.x) / 2;
      const mz = (sa.z + sb.z) / 2;
      ctx.restore();
      // Caption only when zoomed in enough to have room; the full note is in the panel.
      if (this.detail() >= 1.6) paintText(ctx, 'PLANNED LINK · NOT BUILT', mx, mz - 10, 10, MAP_COLOURS.exit, 600);
      return;
    }
    ctx.restore();
  }

  private paintMarkers(p: PlayerFix | null): void {
    const ctx = this.ctx;
    const loaded = this.opts.loadedCity();
    const currentKey: CityKey | null = p?.active ? (cityAtPoint(p.x, p.z)?.key ?? null) : loaded;
    for (const c of CITY_ENTRIES) {
      const m = toScreen(this.view, c.centre.x, c.centre.z);
      const playable = c.status === 'playable';
      const colour = currentKey === c.key ? '#46d37a' : playable ? '#ffc20e' : '#8a95a6';
      ctx.save();
      if (this.selected === c.key) {
        ctx.beginPath();
        ctx.arc(m.x, m.z, 15, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (this.destination === c.key) {
        ctx.beginPath();
        ctx.arc(m.x, m.z, 20, 0, Math.PI * 2);
        ctx.strokeStyle = '#ff7a1a';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(m.x, m.z, 7, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#05080d';
      ctx.stroke();
      ctx.restore();
      // Reserved slots keep a short name; the RESERVED status is in the list and the panel.
      paintText(this.ctx, c.name, m.x, m.z - 26, playable ? 14 : 12, playable ? MAP_COLOURS.label : MAP_COLOURS.labelDim, 700, 1);
    }
  }

  private paintPlayer(p: PlayerFix | null): void {
    if (!p?.active) return;
    const ctx = this.ctx;
    const m = toScreen(this.view, p.x, p.z);
    ctx.save();
    ctx.beginPath();
    ctx.arc(m.x, m.z, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(70, 211, 122, 0.22)';
    ctx.fill();
    ctx.restore();
    paintArrow(ctx, m.x, m.z, headingToArrowAngle(p.heading), 14);
  }
}

function legendItem(swatch: string, label: string): HTMLElement {
  return el('span', { class: 'wm-legend-item' }, el('i', { class: `wm-sw ${swatch}` }), el('span', { text: label }));
}
