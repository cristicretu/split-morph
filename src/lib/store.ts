import { cardScaleFor, createSpring, max, min, SPLIT_GAP, SPLIT_STEP_BACK, stepSpring } from './springs';
import { clamp, createAim, createLeaf, hitTestDropTarget, listPanes, MAX_PANES, removePane, resizeDivider, solveTree, tidyTree } from './tree';
import type { DragPhase, DropAim, DropHit, PaneRenderState, Rect, SolvedLayout, SplitControllerOptions, SplitTree, SplitWorkspaceState, Spring } from './types';

export interface SplitController {
  getState(): SplitWorkspaceState;
  subscribe(listener: () => void): () => void;
  setRect(key: 'ws' | 'sb' | string, rect: Rect | null): void;
  select(id: string): void;
  close(id: string): void;
  down(kind: 'row' | 'pane' | 'seam', id: string | number, x: number, y: number, rect?: Rect): void;
  move(x: number, y: number, fine?: boolean): void;
  up(): void;
  cancel(): boolean;
  undo(): boolean;
  step(dt: number): boolean;
  destroy(): void;
}

type Frame = [Spring[], number, boolean];
type Grab = [SplitTree, SolvedLayout, number, number, boolean];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mkS = (vs: number[]) => vs.map((n) => createSpring(n));
const setS = (s: Spring, t: number, snap: boolean) => { s.t = t; if (snap) { s.v = t; s.vel = 0; } };
const Z: Rect = { x: 0, y: 0, w: 0, h: 0 };
const PH: DragPhase[] = ['idle', 'press', 'lifted', 'out', 'settling'];

export function createSplitController(opts: SplitControllerOptions): SplitController {
  const { initialTree, focusedId, maxPanes: maxP = MAX_PANES, reducedMotion: calm, manualClock: manual } = opts;
  const sbScale = calm ? 1 : SPLIT_STEP_BACK;
  let items = [...opts.items];
  let tree: SplitTree = initialTree ? tidyTree(initialTree) : items[0] ? createLeaf(items[0]) : null;
  let focused = focusedId ?? listPanes(tree)[0] ?? items[0] ?? '';

  let ws: Rect = { x: 240, y: 0, w: 960, h: 720 }, sb: Rect = { x: 0, y: 0, w: 240, h: 720 };
  const rows = new Map<string, Rect>(), frames = new Map<string, Frame>(), sp = mkS([0, 0, 0, 0]);

  let ph = 0, held: string | null = null, fromPane = false, staged = false, unsplit = false;
  let sx = 0, sy = 0, cx = 0, cy = 0, gdx = 24, gdy = 16, gfx = 0.5, rowR = Z;
  let origI = -1, liveI = -1, cW = 520, cH = 380;
  let aim: DropAim | null = null, hit: DropHit | null = null, grab: Grab | null = null;
  let lay!: SolvedLayout, state!: SplitWorkspaceState;
  const hist: [SplitTree, string[], string][] = [], subs = new Set<() => void>();
  const rAF = globalThis.requestAnimationFrame;
  let raf = 0, lastRaf = 0;

  const save = () => { hist.push([tree, items, focused]); if (hist.length > 12) hist.shift(); };
  const mkF = (v: number[], ld = false, bw = v[2]): Frame => [mkS(v), max(120, bw), ld];
  const pad = (c: number) => [(ws.w * (1 - c)) / 2, (ws.h * (1 - c)) / 2];
  const hasPane = (id: string) => listPanes(tree).includes(id);
  const canDrop = (id: string) => hasPane(id) && listPanes(tree).length > 1;

  const cardRect = (): Rect => {
    const m = sp[1].v, s = cardScaleFor(cW, cH), cw = cW * s, ch = cH * s;
    return { x: lerp(ph === 4 ? sp[2].v : cx - gdx, cx - gfx * cw, m), y: lerp(ph === 4 ? sp[3].v : cy - gdy, cy - gdy * s, m), w: lerp(rowR.w, cw, m), h: lerp(rowR.h, ch, m) };
  };

  const sync = (snap: boolean, notify = true) => {
    const shown = staged && hit ? hit.tree : unsplit ? removePane(tree, held!) : tree;
    lay = solveTree(shown, ws.w, ws.h);
    const c = staged ? sbScale : 1, [ox, oy] = pad(c);
    setS(sp[0], +staged, snap);
    const out = ph === 3 ? held : null, g = SPLIT_GAP * sp[0].v;
    const panes: PaneRenderState[] = [], rowShift: Record<string, number> = {};

    for (const id of lay.panes) {
      if (id === out) continue;
      const r = lay.rects[id], t = [ox + r.x * c, oy + r.y * c, r.w, r.h, c];
      let f = frames.get(id);
      if (!f) frames.set(id, (f = mkF(t)));
      const fs = f[0];
      let mv = false;
      t.forEach((v, k) => { setS(fs[k], v, snap && !f[2]); if (fs[k].v !== v) mv = true; });
      if (!mv) f[2] = false;
      if (snap || (!mv && sp[0].v < 0.002 && !grab)) f[1] = max(120, r.w);
      const s = fs[4].v, q = g * 0.5 * s;
      panes.push({ id, x: fs[0].v + q, y: fs[1].v + q, w: max(0, fs[2].v - g), h: max(0, fs[3].v - g), scale: s, bodyW: f[1], moving: mv, landing: f[2] });
    }
    for (const id of frames.keys()) if (!lay.rects[id] && id !== out) frames.delete(id);

    if (ph === 2 && origI !== liveI) {
      const st = rowR.h + 2;
      for (let i = min(origI, liveI); i <= max(origI, liveI); i++) if (i !== origI) rowShift[items[i]] = origI < liveI ? -st : st;
    }

    const hr = staged ? lay.rects[held!] : null;
    state = {
      items, tree, shownTree: shown, focusedId: focused, gap: sp[0].v, panes,
      seams: staged ? [] : lay.seams,
      hole: hr ? { x: ox + (hr.x + 5) * c, y: oy + (hr.y + 5) * c, w: max(0, (hr.w - SPLIT_GAP) * c), h: max(0, (hr.h - SPLIT_GAP) * c) } : null,
      drag: { phase: PH[ph], id: held, morph: sp[1].v, cardW: cW, cardH: cH, cardRect: ph < 2 ? Z : cardRect(), unsplit, hit },
      rowShift, activeSeam: grab ? grab[2] : -1, canUndo: hist.length > 0,
    };
    if (notify) subs.forEach((l) => l());
  };

  const loop = (ts: number) => {
    raf = 0;
    const dt = clamp((ts - lastRaf) / 1000, 1e-3, 0.05);
    lastRaf = ts;
    if (step(dt)) raf = rAF(loop);
  };
  const tick = () => { if (!manual && !raf && rAF) { lastRaf = performance.now(); raf = rAF(loop); } };

  const commit = (snap = !!calm) => { sync(snap); tick(); };
  const dropDrag = () => { staged = unsplit = false; aim = hit = null; };
  const clear = () => { ph = 0; held = null; fromPane = false; dropDrag(); setS(sp[1], 0, true); };

  const land = (id: string) => {
    const cr = cardRect(), s = cardScaleFor(cW, cH), g = SPLIT_GAP * sp[0].v, q = g * 0.5 * s;
    frames.set(id, mkF([cr.x - ws.x - q, cr.y - ws.y - q, cr.w / s + g, cr.h / s + g, s], true, cW));
  };

  const settle = (id: string, dst?: Rect) => {
    const cur = cardRect(), t = dst ?? rows.get(id) ?? rowR;
    ph = 4; dropDrag();
    sp[2] = createSpring(cur.x, t.x); sp[3] = createSpring(cur.y, t.y); sp[1].t = 0; commit();
  };

  const finish = (keep: boolean) => { const id = held!; keep ? (land(id), clear(), commit()) : settle(id); };
  const rmPane = (id: string) => { tree = removePane(tree, id); if (focused === id) focused = listPanes(tree)[0]; };

  const updateHit = (x: number, y: number) => {
    if (!aim) {
      aim = createAim(tree, held!, ws.w, ws.h);
      const r = lay.rects[held!];
      cW = max(300, r?.w ?? min(560, ws.w * 0.56));
      cH = max(220, r?.h ?? min(420, ws.h * 0.62));
    }
    staged = true;
    const [ox, oy] = pad(sbScale), lx = x - ws.x, ly = y - ws.y;
    hit = lx >= -40 && lx <= ws.w + 40 && ly >= -20 && ly <= ws.h + 20
      ? hitTestDropTarget(aim, (lx - ox) / sbScale, (ly - oy) / sbScale, maxP)
      : { home: true, tree, side: null };
  };

  const step = (dt: number): boolean => {
    let a = false, set = false;
    sp.forEach((s, i) => { if (stepSpring(s, dt, i > 1 ? 0.4 : 4e-4)) { a = true; if (i) set = true; } });
    for (const f of frames.values()) f[0].forEach((s, k) => { if (stepSpring(s, dt, k === 4 ? 4e-4 : 0.4)) a = true; });
    if (ph === 4 && !set) clear();
    sync(false);
    return a;
  };

  const undo = () => (grab || !hist.length ? false : (clear(), ([tree, items, focused] = hist.pop()!), commit(), true));
  const select = (id: string) => {
    if (!items.includes(id)) return;
    const has = hasPane(id);
    if (!has) { save(); tree = createLeaf(id); }
    focused = id; sync(!has);
  };

  sync(true, false);

  return {
    getState: () => state,
    subscribe: (l) => (subs.add(l), () => subs.delete(l)),
    setRect(k, r) {
      if (k === 'ws') { const ch = r!.w !== ws.w || r!.h !== ws.h; ws = r!; if (ch) sync(true); }
      else if (k === 'sb') sb = r!;
      else if (!ph) r ? rows.set(k, r) : rows.delete(k);
    },
    select,
    close(id) { if (canDrop(id)) { save(); rmPane(id); commit(); } },
    down(kind, id, x, y, r) {
      if (kind === 'seam') {
        const i = +id, s = lay.seams[i];
        if (!ph && s) { const row = s.dir === 'row'; save(); grab = [tree, lay, i, row ? x : y, row]; sync(true); }
        return;
      }
      const sid = id as string, pane = kind === 'pane';
      if (pane ? !hasPane(sid) : !items.includes(sid)) return;
      const pr = lay.rects[sid], rr = rows.get(sid);
      const box = r ?? (pane ? { x: ws.x + pr.x, y: ws.y + pr.y, w: pr.w, h: pr.h } : rr ?? Z);
      rowR = pane ? rr ?? { x: sb.x + 12, y: y - 17, w: max(120, sb.w - 24), h: 34 } : box;
      ph = 1; held = sid; fromPane = pane; sx = cx = x; sy = cy = y;
      origI = liveI = items.indexOf(sid); dropDrag(); setS(sp[1], +pane, true);
      gfx = clamp((x - box.x) / max(1, box.w), 0.1, 0.9);
      gdx = pane ? min(rowR.w / 2, 42) : x - box.x;
      gdy = clamp(y - box.y, 8, 34);
      sync(false);
    },
    move(x, y, fine = false) {
      if (grab) { tree = resizeDivider(grab[0], grab[1], grab[2], (grab[4] ? x : y) - grab[3], fine); sync(true); return; }
      if (!ph || ph > 3) return;
      if (ph === 1) { if (Math.hypot(x - sx, y - sy) < 4) return; ph = fromPane ? 3 : 2; }
      const edge = sb.x + sb.w;
      if (ph !== 3 && x > edge - 8) { ph = 3; unsplit = false; sp[1].t = 1; }
      else if (ph === 3 && x < edge - 12) { ph = 2; dropDrag(); sp[1].t = 0; unsplit = canDrop(held!); }
      if (ph === 3) updateHit(x, y);
      else liveI = clamp(Math.floor((y - (rows.get(items[0])?.y ?? sb.y + 48)) / (rowR.h + 2)), 0, items.length - 1);
      cx = x; cy = y; commit();
    },
    up() {
      if (grab) { grab = null; commit(false); return; }
      if (!ph || ph > 3) return;
      const id = held!;
      if (ph === 1) return clear(), select(id);
      if (ph === 3) {
        if (!hit) updateHit(cx, cy);
        if (!hit || hit.home) return finish(hasPane(id));
        save(); tree = hit.tree; focused = id; finish(true); return;
      }
      const moved = origI >= 0 && origI !== liveI, dst = rows.get(items[liveI]) ?? rows.get(id) ?? rowR;
      if (unsplit || moved) save();
      if (unsplit) rmPane(id);
      if (moved) { items = [...items]; items.splice(liveI, 0, items.splice(origI, 1)[0]); }
      settle(id, dst);
    },
    cancel() {
      if (grab) return (grab = null), undo();
      if (!ph || ph > 3) return false;
      finish(fromPane && hasPane(held!));
      return true;
    },
    undo, step,
    destroy() { if (raf) cancelAnimationFrame(raf); subs.clear(); },
  };
}
