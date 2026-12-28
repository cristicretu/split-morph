import { cardScaleFor, createSpring, max, min, SPLIT_DUR, SPLIT_GAP, SPLIT_STEP_BACK, stepSpring, W_DEF } from './springs';
import {
  addTabToPane,
  clamp,
  createAim,
  createLeaf,
  hitTestDropTarget,
  insertPane,
  leafActive,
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
  cycleTab(dir?: 1 | -1): void;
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
type Frame = [Spring[], number, boolean, string[]];
type Grab = [SplitTree, SolvedLayout, number, number, boolean];
type TabDrag = [string, number, number, number, Rect, boolean];
type HistEntry = [SplitTree, string[], string, string | null, Record<string, PaneConstraints>];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mkS = (vs: number[]) => vs.map((n) => createSpring(n));
const setS = (s: Spring, t: number, snap: boolean) => { s.t = t; if (snap) { s.v = t; s.vel = 0; } return s.v !== t ? 1 : 0; };
const Z: Rect = { x: 0, y: 0, w: 0, h: 0 };
const EMPTY_SHIFT: Record<string, number> = {};
const EMPTY_SEAMS: SolvedLayout['seams'] = [];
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

  const applySnapData = (p: SplitSnapshot | null): boolean => {
    if (!p || p.v !== 1 || !Array.isArray(p.items)) return false;
    items = [...p.items]; tree = tidyTree(p.tree);
    focused = p.focusedId || listOpenItems(tree)[0] || items[0] || '';
    maximized = p.maximizedId ?? null; cons = p.constraints ? { ...p.constraints } : {};
    return true;
  };
  if (storageKey) try { applySnapData(JSON.parse(ls()?.getItem(storageKey) || 'null')); } catch { /* ignore */ }

  let ws: Rect = { x: 240, y: 0, w: 960, h: 720 }, sb: Rect = { x: 0, y: 0, w: 240, h: 720 }, fullR: Rect = { x: 0, y: 0, w: 960, h: 720 };
  const rows = new Map<string, Rect>(), frames = new Map<string, Frame>(), sp = mkS([0, 0, 0, 0]);

  let ph = 0, held: string | null = null, kind: DragKind | null = null, staged = false, unsplit = false;
  let sx = 0, sy = 0, cx = 0, cy = 0, gdx = 24, gdy = 16, gfx = 0.5, rowR = Z;
  let origI = -1, liveI = -1, cW = 520, cH = 380;
  let tabD: TabDrag | null = null, aim: DropAim | null = null, hit: DropHit | null = null, grab: Grab | null = null;
  let lay!: SolvedLayout, state!: SplitWorkspaceState;
  let lShown: SplitTree = null, lW = -1, lH = -1, lCons: Record<string, PaneConstraints> | null = null;
  const hist: HistEntry[] = [], subs = new Set<() => void>(), rAF = globalThis.requestAnimationFrame;
  let raf = 0, lastRaf = 0;

  const snapshot = (): SplitSnapshot => ({ v: 1, items: [...items], tree: tidyTree(tree), focusedId: focused, maximizedId: maximized, constraints: { ...cons } });
  const persist = () => {
    const snap = snapshot();
    if (storageKey) try { ls()?.setItem(storageKey, JSON.stringify(snap)); } catch { /* ignore */ }
    onLayoutChange?.(snap);
  };
  const save = () => { hist.push([tree, items, focused, maximized, { ...cons }]); if (hist.length > 12) hist.shift(); };
  const mkF = (id: string, v: number[], ld = false, bw = v[2]): Frame => [mkS(v), max(120, bw), ld, [id]];
  const hasItem = (id: string) => !!locate(tree, id);
  const wholeLeaf = () => kind === 'pane';
  const canDrop = (id: string, whole = false) => hasItem(id) && (whole ? listPanes(tree).length > 1 : listOpenItems(tree).length > 1);
  const patchCons = (id: string, patch: Partial<PaneConstraints>, undoable = false) => {
    if (undoable) save();
    cons = { ...cons, [id]: { ...cons[id], ...patch } };
    commit(!!calm, true);
  };
  const applySnapped = (ids?: string[]) => {
    if (!ids) return false;
    const next = { ...cons };
    for (const id of ids) next[id] = { ...next[id], visible: false };
    cons = next;
    return true;
  };

  const cardRect = (): Rect => {
    const m = sp[1].v, s = cardScaleFor(cW, cH), cw = cW * s, ch = cH * s;
    return { x: lerp(ph === 4 ? sp[2].v : cx - gdx, cx - gfx * cw, m), y: lerp(ph === 4 ? sp[3].v : cy - gdy, cy - gdy * s, m), w: lerp(rowR.w, cw, m), h: lerp(rowR.h, ch, m) };
  };

  const sync = (snap: boolean, notify = true) => {
    const shown = staged && hit ? hit.tree : unsplit ? removePane(tree, held!, wholeLeaf()) ?? tree : tree;
    if (shown !== lShown || ws.w !== lW || ws.h !== lH || cons !== lCons) {
      lay = solveTree(shown, ws.w, ws.h, cons);
      lShown = shown; lW = ws.w; lH = ws.h; lCons = cons;
    }
    const maxPane = maximized && lay.rects[maximized] && !staged ? maximized : null;
    const c = staged ? sbScale : 1, ox = ws.w * (1 - c) * 0.5, oy = ws.h * (1 - c) * 0.5;
    setS(sp[0], +staged, snap);
    const out = ph === 3 && hit?.side !== 'tab' ? held : null, g = SPLIT_GAP * sp[0].v;
    const panes: PaneRenderState[] = [], lp = lay.panes;
    let rowShift = EMPTY_SHIFT;

    for (let i = 0; i < lp.length; i++) {
      const id = lp[i], lf = lay.leaves[id];
      if ((id === out && (!lf?.tabs || wholeLeaf())) || (maxPane && id !== maxPane)) continue;
      const r = maxPane ? fullR : lay.rects[id];
      const tx = ox + r.x * c, ty = oy + r.y * c, tw = r.w, th = r.h;
      let f = frames.get(id);
      if (!f) frames.set(id, (f = mkF(id, [tx, ty, tw, th, c])));
      const fs = f[0], sn = snap && !f[2];
      const mv = !!(setS(fs[0], tx, sn) | setS(fs[1], ty, sn) | setS(fs[2], tw, sn) | setS(fs[3], th, sn) | setS(fs[4], c, sn));
      if (!mv) f[2] = false;
      if (snap || (!mv && sp[0].v < 0.002 && !grab)) f[1] = max(120, tw);
      const s = fs[4].v, q = g * 0.5 * s;
      panes.push({
        id, tabs: lf?.tabs ?? f[3], activeTab: lf ? leafActive(lf) : id,
        x: fs[0].v + q, y: fs[1].v + q, w: max(0, fs[2].v - g), h: max(0, fs[3].v - g),
        scale: s, bodyW: f[1], moving: mv, landing: f[2], maximized: id === maxPane,
      });
    }
    if (frames.size > lp.length) for (const id of frames.keys()) if (!lay.rects[id] && id !== out) frames.delete(id);

    if (ph === 2 && kind === 'row' && origI >= 0 && origI !== liveI) {
      rowShift = {};
      const st = rowR.h + 2;
      for (let i = min(origI, liveI); i <= max(origI, liveI); i++) if (i !== origI) rowShift[items[i]] = origI < liveI ? -st : st;
    }

    const hr = staged ? lay.rects[hit?.side === 'tab' && hit.targetId ? hit.targetId : held!] : null;
    state = {
      items, tree, shownTree: shown, focusedId: focused, maximizedId: maxPane, gap: sp[0].v, panes,
      seams: staged || maxPane ? EMPTY_SEAMS : lay.seams,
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
  const initDrag = (k: DragKind, id: string, x: number, y: number, p: number, m: number) => {
    ph = p; held = id; kind = k; sx = cx = x; sy = cy = y; origI = liveI = items.indexOf(id); dropDrag(); setS(sp[1], m, true);
  };
  const clear = () => { ph = 0; held = null; kind = null; tabD = null; dropDrag(); setS(sp[1], 0, true); };

  const land = (id: string) => {
    const cr = cardRect(), s = cardScaleFor(cW, cH), g = SPLIT_GAP * sp[0].v, q = g * 0.5 * s, pid = locate(tree, id)?.[0].id ?? id;
    frames.set(pid, mkF(pid, [cr.x - ws.x - q, cr.y - ws.y - q, cr.w / s + g, cr.h / s + g, s], true, cW));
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
      aim = createAim(tree, held!, ws.w, ws.h, centerAction, wholeLeaf(), cons);
      const r = lay.rects[locate(tree, held!)?.[0].id ?? ''];
      cW = max(300, r?.w ?? min(560, ws.w * 0.56));
      cH = max(220, r?.h ?? min(420, ws.h * 0.62));
    }
    staged = true;
    const ox = ws.w * (1 - sbScale) * 0.5, oy = ws.h * (1 - sbScale) * 0.5, lx = x - ws.x, ly = y - ws.y;
    hit = lx >= -40 && lx <= ws.w + 40 && ly >= -20 && ly <= ws.h + 20
      ? hitTestDropTarget(aim, (lx - ox) / sbScale, (ly - oy) / sbScale, maxP)
      : { home: true, tree, side: null };
  };

  const step = (dt: number): boolean => {
    let a = false, set = false, dirty = ph === 4;
    const dec = Math.exp(-W_DEF * dt);
    for (let i = 0; i < 4; i++) {
      const s = sp[i];
      if (s.v !== s.t || s.vel) { dirty = true; if (stepSpring(s, dt, i > 1 ? 0.4 : 4e-4, SPLIT_DUR, dec)) { a = true; if (i) set = true; } }
    }
    for (const f of frames.values()) {
      const fs = f[0];
      for (let k = 0; k < 5; k++) {
        const s = fs[k];
        if (s.v !== s.t || s.vel) { dirty = true; if (stepSpring(s, dt, k === 4 ? 4e-4 : 0.4, SPLIT_DUR, dec)) a = true; }
      }
    }
    if (ph === 4 && !set) clear();
    if (dirty) sync(false);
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
      if (k === 'ws') { const ch = r!.w !== ws.w || r!.h !== ws.h; ws = r!; if (ch) { fullR = { x: 0, y: 0, w: ws.w, h: ws.h }; sync(true); } }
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
    cycleTab(dir = 1) {
      const lf = locate(tree, focused)?.[0];
      if (lf?.tabs && lf.tabs.length > 1) select(lf.tabs[(lf.tabs.indexOf(leafActive(lf)) + dir + lf.tabs.length) % lf.tabs.length]);
    },
    setConstraints(id, patch) { patchCons(id, patch); },
    setVisible(id, visible) { if (cons[id]?.visible !== visible) patchCons(id, { visible }, true); },
    resetSeam(i) { if (tree && lay.seams[i]) { save(); tree = resetDivider(tree, lay, i); commit(!!calm, true); } },
    nudgeSeam(i, delta) {
      if (!tree || !lay.seams[i]) return;
      save();
      const res = resizeDividerWithSnap(tree, lay, i, delta, true, cons);
      tree = res.tree; applySnapped(res.snappedClosed); commit(!!calm, true);
    },
    dragExternal(id, x, y, r) {
      maximized = null;
      const dw = max(120, sb.w - 24);
      rowR = r ?? { x: x - dw / 2, y: y - 17, w: dw, h: 34 };
      initDrag('external', id, x, y, 3, 1);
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
      const lf = wsDrag ? locate(tree, sid)?.[0] : undefined, pr = lay.rects[lf?.id ?? ''], rr = rows.get(sid);
      const pBox = pr && { x: ws.x + pr.x, y: ws.y + pr.y, w: pr.w, h: pr.h };
      const box = k === 'tab' && pBox ? pBox : r ?? (wsDrag && pBox ? pBox : rr ?? Z);
      rowR = wsDrag ? rr ?? { x: sb.x + 12, y: y - 17, w: max(120, sb.w - 24), h: 34 } : box;
      const ti = lf?.tabs ? lf.tabs.indexOf(sid) : -1;
      tabD = k === 'tab' && lf?.tabs && lf.tabs.length > 1 ? [lf.id, ti, ti, max(56, r?.w ?? 110), pr ?? Z, false] : null;
      initDrag(k, sid, x, y, 1, +wsDrag);
      gfx = clamp((x - box.x) / max(1, box.w), 0.1, 0.9);
      gdx = wsDrag ? min(rowR.w / 2, 42) : x - box.x;
      gdy = clamp(y - box.y, 8, 34);
      sync(false);
    },
    move(x, y, fine = false) {
      if (grab) {
        const res = resizeDividerWithSnap(grab[0], grab[1], grab[2], (grab[4] ? x : y) - grab[3], fine, cons);
        tree = res.tree;
        if (applySnapped(res.snappedClosed)) { grab = null; commit(!!calm, true); return; }
        sync(true); return;
      }
      if (!ph || ph > 3) return;
      if (ph === 1) {
        if (Math.hypot(x - sx, y - sy) < 4) return;
        if (tabD) { ph = 2; tree = setActiveTab(tree, held!); focused = held!; }
        else { maximized = null; ph = kind === 'row' ? 2 : 3; }
      }
      if (tabD && ph === 2) {
        const [pid, oi, ci, tw, tb] = tabD, bx = ws.x + tb.x, by = ws.y + tb.y;
        if (y >= by - 16 && y <= by + 48 && x >= bx - 20 && x <= bx + tb.w + 20) {
          const tabs = locate(tree, pid)?.[0].tabs;
          if (tabs) {
            const ni = clamp(oi + Math.round((x - sx) / tw), 0, tabs.length - 1);
            if (ni !== ci) { if (!tabD[5]) { save(); tabD[5] = true; } tree = reorderTabInTree(tree, pid, ci, ni); tabD[2] = ni; }
          }
          cx = x; cy = y; sync(true); return;
        }
        tabD = null; maximized = null; ph = 3; setS(sp[1], 1, true);
      }
      const edge = sb.x + sb.w;
      if (ph !== 3 && x > edge - 8) { ph = 3; unsplit = false; sp[1].t = 1; }
      else if (ph === 3 && kind !== 'external' && x < edge - 12) { ph = 2; dropDrag(); sp[1].t = 0; unsplit = canDrop(held!, wholeLeaf()); }
      if (ph === 3) updateHit(x, y);
      else liveI = clamp(Math.floor((y - (rows.get(items[0])?.y ?? sb.y + 48)) / (rowR.h + 2)), 0, items.length - 1);
      cx = x; cy = y; commit();
    },
    up() {
      if (grab) { grab = null; commit(false, true); return; }
      if (!ph || ph > 3) return;
      const id = held!;
      if (ph === 1) return clear(), select(id);
      if (tabD && ph === 2) { const did = tabD[5]; clear(); commit(true, did); return; }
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
      if (unsplit) rmItem(id, wholeLeaf());
      if (moved) { items = [...items]; items.splice(liveI, 0, items.splice(origI, 1)[0]); }
      settle(id, dst); if (unsplit || moved) persist();
    },
    cancel() {
      if (grab) return (grab = null), undo();
      if (!ph || ph > 3) { if (maximized) { save(); maximized = null; commit(!!calm, true); return true; } return false; }
      if (kind === 'external') { clear(); commit(); return true; }
      if (tabD && ph === 2) { const did = tabD[5]; clear(); return did ? undo() : (commit(true), true); }
      finish((kind === 'pane' || kind === 'tab') && hasItem(held!));
      return true;
    },
    undo,
    toJSON: snapshot,
    fromJSON(snap) {
      if (!snap || snap.v !== 1 || !Array.isArray(snap.items)) return false;
      save(); applySnapData(snap); commit(true, true); onFocusChange?.(focused);
      return true;
    },
    step,
    destroy() { if (raf) cancelAnimationFrame(raf); subs.clear(); },
  };
}
