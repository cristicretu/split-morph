import { cardScaleFor, createSpring, max, min, SPLIT_GAP, SPLIT_STEP_BACK, stepSpring } from './springs';
import {
  addTabToPane,
  clamp,
  createAim,
  createLeaf,
  hitTestDropTarget,
  insertPane,
  leafActive,
  leafTabs,
  listOpenItems,
  listPanes,
  locate,
  MAX_PANES,
  removePane,
  reorderTab as reorderTabInTree,
  resetDivider,
  resizeDividerWithSnap,
  setActiveTab,
  solveTree,
  tidyTree,
} from './tree';
import type {
  DragPhase,
  DropAim,
  DropHit,
  DropSide,
  PaneConstraints,
  PaneRenderState,
  Rect,
  SolvedLayout,
  SplitControllerOptions,
  SplitSnapshot,
  SplitTree,
  SplitWorkspaceState,
  Spring,
} from './types';

export interface SplitController {
  getState(): SplitWorkspaceState;
  subscribe(listener: () => void): () => void;
  setRect(key: 'ws' | 'sb' | string, rect: Rect | null): void;
  select(id: string): void;
  close(id: string): void;
  addPane(id: string, opts?: { target?: string | null; side?: DropSide }): void;
  maximize(id: string | null): void;
  reorderTab(paneId: string, fromIndex: number, toIndex: number): void;
  setConstraints(id: string, patch: Partial<PaneConstraints>): void;
  setVisible(id: string, visible: boolean): void;
  resetSeam(seamIndex: number): void;
  nudgeSeam(seamIndex: number, delta: number): void;
  dragExternal(id: string, x: number, y: number, rect?: Rect): void;
  down(kind: 'row' | 'pane' | 'tab' | 'seam', id: string | number, x: number, y: number, rect?: Rect): void;
  move(x: number, y: number, fine?: boolean): void;
  up(): void;
  cancel(): boolean;
  undo(): boolean;
  toJSON(): SplitSnapshot;
  fromJSON(snapshot: SplitSnapshot): boolean;
  step(dt: number): boolean;
  destroy(): void;
}

type DragKind = 'row' | 'pane' | 'tab' | 'external';
type Frame = [Spring[], number, boolean];
type Grab = [SplitTree, SolvedLayout, number, number, boolean];
type HistEntry = [SplitTree, string[], string, string | null, Record<string, PaneConstraints>];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mkS = (vs: number[]) => vs.map((n) => createSpring(n));
const setS = (s: Spring, t: number, snap: boolean) => { s.t = t; if (snap) { s.v = t; s.vel = 0; } };
const Z: Rect = { x: 0, y: 0, w: 0, h: 0 };
const PH: DragPhase[] = ['idle', 'press', 'lifted', 'out', 'settling'];
const ls = () => { try { return globalThis.localStorage; } catch { return null; } };

export function createSplitController(opts: SplitControllerOptions): SplitController {
  const { initialTree, focusedId, maxPanes: maxP = MAX_PANES, centerAction = 'swap', storageKey, reducedMotion: calm, manualClock: manual, onLayoutChange, onFocusChange, onClose } = opts;
  const sbScale = calm ? 1 : SPLIT_STEP_BACK;

  let items = [...opts.items];
  let tree: SplitTree = initialTree ? tidyTree(initialTree) : items[0] ? createLeaf(items[0]) : null;
  let focused = focusedId ?? listOpenItems(tree)[0] ?? items[0] ?? '';
  let maximized: string | null = null;
  let cons: Record<string, PaneConstraints> = opts.constraints ? { ...opts.constraints } : {};

  if (storageKey) {
    try {
      const p = JSON.parse(ls()?.getItem(storageKey) || 'null') as SplitSnapshot | null;
      if (p?.v === 1 && p.tree && Array.isArray(p.items)) {
        items = p.items; tree = tidyTree(p.tree); focused = p.focusedId || listOpenItems(tree)[0] || items[0] || '';
        maximized = p.maximizedId ?? null; if (p.constraints) cons = { ...p.constraints };
      }
    } catch { /* ignore */ }
  }

  let ws: Rect = { x: 240, y: 0, w: 960, h: 720 }, sb: Rect = { x: 0, y: 0, w: 240, h: 720 };
  const rows = new Map<string, Rect>(), frames = new Map<string, Frame>(), sp = mkS([0, 0, 0, 0]);

  let ph = 0, held: string | null = null, kind: DragKind | null = null, staged = false, unsplit = false;
  let sx = 0, sy = 0, cx = 0, cy = 0, gdx = 24, gdy = 16, gfx = 0.5, rowR = Z;
  let origI = -1, liveI = -1, cW = 520, cH = 380;
  let aim: DropAim | null = null, hit: DropHit | null = null, grab: Grab | null = null;
  let lay!: SolvedLayout, state!: SplitWorkspaceState;
  const hist: HistEntry[] = [], subs = new Set<() => void>();
  const rAF = globalThis.requestAnimationFrame;
  let raf = 0, lastRaf = 0;

  const snapshot = (): SplitSnapshot => ({ v: 1, items: [...items], tree: tidyTree(tree), focusedId: focused, maximizedId: maximized, constraints: { ...cons } });
  const persist = () => {
    const snap = snapshot();
    if (storageKey) try { ls()?.setItem(storageKey, JSON.stringify(snap)); } catch { /* ignore */ }
    onLayoutChange?.(snap);
  };
  const save = () => { hist.push([tree, items, focused, maximized, { ...cons }]); if (hist.length > 12) hist.shift(); };
  const mkF = (v: number[], ld = false, bw = v[2]): Frame => [mkS(v), max(120, bw), ld];
  const pad = (c: number) => [(ws.w * (1 - c)) / 2, (ws.h * (1 - c)) / 2];
  const hasItem = (id: string) => !!locate(tree, id);
  const canDrop = (id: string, whole = false) => hasItem(id) && (whole ? listPanes(tree).length > 1 : listOpenItems(tree).length > 1);
  const wholeLeafDrag = () => kind === 'pane';
  const patchCons = (id: string, patch: Partial<PaneConstraints>, undoable = false) => {
    if (undoable) save();
    cons = { ...cons, [id]: { ...cons[id], ...patch } };
    commit(!!calm, true);
  };
  const applySnap = (ids?: string[]) => {
    if (!ids) return false;
    const next = { ...cons };
    ids.forEach((id) => (next[id] = { ...next[id], visible: false }));
    cons = next;
    return true;
  };

  const cardRect = (): Rect => {
    const m = sp[1].v, s = cardScaleFor(cW, cH), cw = cW * s, ch = cH * s;
    return { x: lerp(ph === 4 ? sp[2].v : cx - gdx, cx - gfx * cw, m), y: lerp(ph === 4 ? sp[3].v : cy - gdy, cy - gdy * s, m), w: lerp(rowR.w, cw, m), h: lerp(rowR.h, ch, m) };
  };

  const sync = (snap: boolean, notify = true) => {
    const shown = staged && hit ? hit.tree : unsplit ? removePane(tree, held!, wholeLeafDrag()) ?? tree : tree;
    lay = solveTree(shown, ws.w, ws.h, cons);
    const maxPane = maximized && lay.rects[maximized] && !staged ? maximized : null;
    const c = staged ? sbScale : 1, [ox, oy] = pad(c);
    setS(sp[0], +staged, snap);
    const out = ph === 3 && hit?.side !== 'tab' ? held : null, g = SPLIT_GAP * sp[0].v;
    const panes: PaneRenderState[] = [], rowShift: Record<string, number> = {};

    for (const id of lay.panes) {
      if ((id === out && (!lay.leaves[id]?.tabs || wholeLeafDrag())) || (maxPane && id !== maxPane)) continue;
      const r = maxPane ? { x: 0, y: 0, w: ws.w, h: ws.h } : lay.rects[id], t = [ox + r.x * c, oy + r.y * c, r.w, r.h, c];
      let f = frames.get(id);
      if (!f) frames.set(id, (f = mkF(t)));
      const fs = f[0];
      let mv = false;
      t.forEach((v, k) => { setS(fs[k], v, snap && !f[2]); if (fs[k].v !== v) mv = true; });
      if (!mv) f[2] = false;
      if (snap || (!mv && sp[0].v < 0.002 && !grab)) f[1] = max(120, r.w);
      const s = fs[4].v, q = g * 0.5 * s, lf = lay.leaves[id];
      panes.push({
        id, tabs: lf ? leafTabs(lf) : [id], activeTab: lf ? leafActive(lf) : id,
        x: fs[0].v + q, y: fs[1].v + q, w: max(0, fs[2].v - g), h: max(0, fs[3].v - g),
        scale: s, bodyW: f[1], moving: mv, landing: f[2], maximized: id === maxPane,
      });
    }
    for (const id of frames.keys()) if (!lay.rects[id] && id !== out) frames.delete(id);

    if (ph === 2 && kind === 'row' && origI >= 0 && origI !== liveI) {
      const st = rowR.h + 2;
      for (let i = min(origI, liveI); i <= max(origI, liveI); i++) if (i !== origI) rowShift[items[i]] = origI < liveI ? -st : st;
    }

    const hr = staged ? lay.rects[hit?.side === 'tab' && hit.targetId ? hit.targetId : held!] : null;
    state = {
      items, tree, shownTree: shown, focusedId: focused, maximizedId: maxPane, gap: sp[0].v, panes,
      seams: staged || maxPane ? [] : lay.seams,
      hole: hr ? { x: ox + (hr.x + 5) * c, y: oy + (hr.y + 5) * c, w: max(0, (hr.w - SPLIT_GAP) * c), h: max(0, (hr.h - SPLIT_GAP) * c) } : null,
      drag: { phase: PH[ph], id: held, kind, morph: sp[1].v, cardW: cW, cardH: cH, cardRect: ph < 2 ? Z : cardRect(), unsplit, hit },
      rowShift, activeSeam: grab ? grab[2] : -1, canUndo: hist.length > 0, constraints: cons,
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
  const commit = (snap = !!calm, emit = false) => { sync(snap); tick(); if (emit) persist(); };
  const dropDrag = () => { staged = unsplit = false; aim = hit = null; };
  const clear = () => { ph = 0; held = null; kind = null; dropDrag(); setS(sp[1], 0, true); };

  const land = (id: string) => {
    const cr = cardRect(), s = cardScaleFor(cW, cH), g = SPLIT_GAP * sp[0].v, q = g * 0.5 * s;
    frames.set(locate(tree, id)?.[0].id ?? id, mkF([cr.x - ws.x - q, cr.y - ws.y - q, cr.w / s + g, cr.h / s + g, s], true, cW));
  };

  const settle = (id: string, dst?: Rect) => {
    const cur = cardRect(), t = dst ?? rows.get(id) ?? rowR;
    ph = 4; dropDrag();
    sp[2] = createSpring(cur.x, t.x); sp[3] = createSpring(cur.y, t.y); sp[1].t = 0; commit();
  };

  const finish = (keep: boolean, emit = false) => {
    const id = held!;
    if (keep) { land(id); clear(); commit(!!calm, emit); }
    else { settle(id); if (emit) persist(); }
  };

  const rmItem = (id: string, whole = false) => {
    tree = removePane(tree, id, whole);
    if (maximized && !locate(tree, maximized)) maximized = null;
    if (focused === id || !locate(tree, focused)) { focused = listOpenItems(tree)[0] ?? items[0] ?? ''; onFocusChange?.(focused); }
    onClose?.(id);
  };

  const updateHit = (x: number, y: number) => {
    if (!aim) {
      aim = createAim(tree, held!, ws.w, ws.h, centerAction, wholeLeafDrag(), cons);
      const r = lay.rects[locate(tree, held!)?.[0].id ?? ''];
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

  const undo = () => {
    if (grab || !hist.length) return false;
    clear();
    [tree, items, focused, maximized, cons] = hist.pop()!;
    commit(!!calm, true); onFocusChange?.(focused);
    return true;
  };

  const select = (id: string) => {
    const loc = locate(tree, id);
    if (loc) {
      const lf = loc[0];
      if (lf.tabs?.includes(id) && leafActive(lf) !== id) tree = setActiveTab(tree, id);
      if (cons[lf.id]?.visible === false) cons = { ...cons, [lf.id]: { ...cons[lf.id], visible: true } };
      focused = id; sync(false); onFocusChange?.(id);
      return;
    }
    if (!items.includes(id)) items = [...items, id];
    save(); maximized = null; tree = createLeaf(id); focused = id; sync(true); persist(); onFocusChange?.(id);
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
    close(id) { if (canDrop(id)) { save(); rmItem(id); commit(!!calm, true); } },
    addPane(id, addOpts) {
      if (!items.includes(id)) items = [...items, id];
      save(); maximized = null;
      const side = addOpts?.side ?? 'right', target = addOpts?.target === undefined ? (locate(tree, focused)?.[0].id ?? listPanes(tree)[0] ?? null) : addOpts.target;
      const base = hasItem(id) ? removePane(tree, id) : tree;
      tree = side === 'tab' && target ? addTabToPane(base, target, id) : insertPane(base, target, id, side);
      focused = id; commit(!!calm, true); onFocusChange?.(id);
    },
    maximize(id) {
      const t = id ? (locate(tree, id)?.[0].id ?? id) : null, next = t && maximized === t ? null : t;
      if (next !== maximized) { save(); maximized = next; commit(!!calm, true); }
    },
    reorderTab(paneId, from, to) { if (from !== to) { save(); tree = reorderTabInTree(tree, paneId, from, to); commit(true, true); } },
    setConstraints(id, patch) { patchCons(id, patch); },
    setVisible(id, visible) { if (cons[id]?.visible !== visible) patchCons(id, { visible }, true); },
    resetSeam(i) { if (tree && lay.seams[i]) { save(); tree = resetDivider(tree, lay, i); commit(!!calm, true); } },
    nudgeSeam(i, delta) {
      if (!tree || !lay.seams[i]) return;
      save();
      const res = resizeDividerWithSnap(tree, lay, i, delta, true, cons);
      tree = res.tree; applySnap(res.snappedClosed); commit(!!calm, true);
    },
    dragExternal(id, x, y, r) {
      maximized = null;
      const dw = max(120, sb.w - 24);
      rowR = r ?? { x: x - dw / 2, y: y - 17, w: dw, h: 34 };
      ph = 3; held = id; kind = 'external'; sx = cx = x; sy = cy = y;
      origI = liveI = items.indexOf(id); dropDrag(); setS(sp[1], 1, true);
      gfx = 0.5; gdx = rowR.w / 2; gdy = 17;
      updateHit(x, y); commit();
    },
    down(k, id, x, y, r) {
      if (k === 'seam') {
        const i = +id, s = lay.seams[i];
        if (!ph && s) { const row = s.dir === 'row'; save(); grab = [tree, lay, i, row ? x : y, row]; sync(true); }
        return;
      }
      const sid = id as string, wsDrag = k === 'pane' || k === 'tab';
      if (wsDrag ? !hasItem(sid) : !items.includes(sid)) return;
      const pr = lay.rects[locate(tree, sid)?.[0].id ?? ''], rr = rows.get(sid);
      const box = r ?? (wsDrag && pr ? { x: ws.x + pr.x, y: ws.y + pr.y, w: pr.w, h: pr.h } : rr ?? Z);
      rowR = wsDrag ? rr ?? { x: sb.x + 12, y: y - 17, w: max(120, sb.w - 24), h: 34 } : box;
      ph = 1; held = sid; kind = k; sx = cx = x; sy = cy = y;
      origI = liveI = items.indexOf(sid); dropDrag(); setS(sp[1], +wsDrag, true);
      gfx = clamp((x - box.x) / max(1, box.w), 0.1, 0.9);
      gdx = wsDrag ? min(rowR.w / 2, 42) : x - box.x;
      gdy = clamp(y - box.y, 8, 34);
      sync(false);
    },
    move(x, y, fine = false) {
      if (grab) {
        const res = resizeDividerWithSnap(grab[0], grab[1], grab[2], (grab[4] ? x : y) - grab[3], fine, cons);
        tree = res.tree;
        if (applySnap(res.snappedClosed)) { grab = null; commit(!!calm, true); return; }
        sync(true); return;
      }
      if (!ph || ph > 3) return;
      if (ph === 1) { if (Math.hypot(x - sx, y - sy) < 4) return; maximized = null; ph = kind === 'row' ? 2 : 3; }
      const edge = sb.x + sb.w;
      if (ph !== 3 && x > edge - 8) { ph = 3; unsplit = false; sp[1].t = 1; }
      else if (ph === 3 && kind !== 'external' && x < edge - 12) { ph = 2; dropDrag(); sp[1].t = 0; unsplit = canDrop(held!, wholeLeafDrag()); }
      if (ph === 3) updateHit(x, y);
      else liveI = clamp(Math.floor((y - (rows.get(items[0])?.y ?? sb.y + 48)) / (rowR.h + 2)), 0, items.length - 1);
      cx = x; cy = y; commit();
    },
    up() {
      if (grab) { grab = null; commit(false, true); return; }
      if (!ph || ph > 3) return;
      const id = held!;
      if (ph === 1) return clear(), select(id);
      if (ph === 3) {
        if (!hit) updateHit(cx, cy);
        if (!hit || hit.home) return finish(hasItem(id));
        const stacked = hit.side === 'tab';
        save(); if (!items.includes(id)) items = [...items, id];
        tree = hit.tree; focused = id;
        if (stacked) { clear(); commit(!!calm, true); } else finish(true, true);
        onFocusChange?.(id); return;
      }
      const moved = kind === 'row' && origI >= 0 && origI !== liveI, dst = rows.get(items[liveI]) ?? rows.get(id) ?? rowR;
      if (unsplit || moved) save();
      if (unsplit) rmItem(id, wholeLeafDrag());
      if (moved) { items = [...items]; items.splice(liveI, 0, items.splice(origI, 1)[0]); }
      settle(id, dst); if (unsplit || moved) persist();
    },
    cancel() {
      if (grab) return (grab = null), undo();
      if (!ph || ph > 3) { if (maximized) { save(); maximized = null; commit(!!calm, true); return true; } return false; }
      if (kind === 'external') { clear(); commit(); return true; }
      finish((kind === 'pane' || kind === 'tab') && hasItem(held!));
      return true;
    },
    undo,
    toJSON: snapshot,
    fromJSON(snap) {
      if (!snap || snap.v !== 1 || !Array.isArray(snap.items)) return false;
      save(); items = [...snap.items]; tree = tidyTree(snap.tree);
      focused = snap.focusedId || listOpenItems(tree)[0] || items[0] || '';
      maximized = snap.maximizedId ?? null; cons = snap.constraints ? { ...snap.constraints } : {};
      commit(true, true); onFocusChange?.(focused);
      return true;
    },
    step,
    destroy() { if (raf) cancelAnimationFrame(raf); subs.clear(); },
  };
}
