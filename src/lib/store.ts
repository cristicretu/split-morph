import { abs, cardScaleFor, createSpring, max, min, SPLIT_DUR, SPLIT_GAP, SPLIT_STEP_BACK, stepSpring, W_DEF } from './springs';
import {
  adaptFixedResize,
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
  resourceIdOf,
  setActiveTab,
  solveTree,
  swapPanes,
  tidyTree,
} from './tree';
import type {
  DragPhase,
  DropAim,
  DropHit,
  DropSide,
  FocusDir,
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
  hydrate(): void;
  setItems(items: string[]): void;
  removeItem(id: string): void;
  select(id: string): void;
  close(id: string): void;
  pin(id: string, pinned?: boolean): void;
  duplicate(id: string, opts?: { target?: string | null; side?: DropSide }): string;
  focusDirection(dir: FocusDir): boolean;
  movePane(dir: FocusDir): boolean;
  floatPane(id: string, rect?: Rect): void;
  moveFloat(id: string, rect: Rect): void;
  dockPane(id: string, opts?: { target?: string | null; side?: DropSide }): void;
  addPane(id: string, opts?: { target?: string | null; side?: DropSide; index?: number }): void;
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
type Frame = [Spring[], number, number, boolean, string[]];
type ExitGhost = [string, string[], string, Rect, number, number, Spring, Spring];
type Grab = [SplitTree, SolvedLayout, number, number, boolean];
type TabDrag = [string, number, number, number, Rect, boolean];
type HistEntry = [SplitTree, string[], string, string | null, Record<string, PaneConstraints>, string[], Record<string, Rect>];

const REST_MS = 110;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mkS = (vs: number[]) => vs.map((n) => createSpring(n));
const setS = (s: Spring, t: number, snap: boolean) => { s.t = t; if (snap) { s.v = t; s.vel = 0; } return s.v !== t ? 1 : 0; };
const Z: Rect = { x: 0, y: 0, w: 0, h: 0 };
const EMPTY_SHIFT: Record<string, number> = {};
const EMPTY_SEAMS: SolvedLayout['seams'] = [];
const PH: DragPhase[] = ['idle', 'press', 'lifted', 'out', 'settling'];
const ls = () => { try { return globalThis.localStorage; } catch { return null; } };
const prefersReduced = () => { try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const detectRtl = () => { try { return globalThis.document?.dir === 'rtl' || globalThis.document?.documentElement?.dir === 'rtl'; } catch { return false; } };

export function createSplitController(opts: SplitControllerOptions): SplitController {
  const {
    initialTree, focusedId, maxPanes: maxP = MAX_PANES, maxMountedTabs: maxM = 8, centerAction = 'swap',
    storageKey, migrate, pruneStaleIds = true, ssr, manualClock: manual,
    onLayoutChange, onFocusChange, onBeforeClose, onClose, onTabEvict, onResizeEnd,
  } = opts;
  let calm = opts.reducedMotion ?? (ssr ? false : prefersReduced());
  let rtl = opts.rtl ?? (ssr ? false : detectRtl());
  let sbScale = calm ? 1 : SPLIT_STEP_BACK;

  const baseValid = new Set(opts.items.map(resourceIdOf));
  let items = [...opts.items];
  let tree: SplitTree = initialTree ? tidyTree(initialTree) : items[0] ? createLeaf(items[0]) : null;
  let focused = focusedId ?? listOpenItems(tree)[0] ?? items[0] ?? '';
  let maximized: string | null = null;
  let cons: Record<string, PaneConstraints> = opts.constraints ? { ...opts.constraints } : {};
  let pinnedSet = new Set<string>(opts.pinned ?? []), pinnedArr = [...pinnedSet];
  let floating: Record<string, Rect> = {};
  let announcement = '', dupSeq = 2, floatVer = 0;

  const setPinned = (next: Iterable<string>) => { pinnedSet = new Set(next); pinnedArr = [...pinnedSet]; };
  const applySnapData = (raw: unknown, prune = false): boolean => {
    const p = (migrate ? migrate(raw) : raw) as SplitSnapshot | null;
    if (!p || p.v !== 1 || !Array.isArray(p.items)) return false;
    let nextItems = [...p.items], nextTree = tidyTree(p.tree);
    if (prune && pruneStaleIds && baseValid.size > 0) {
      nextItems = nextItems.filter((id) => baseValid.has(resourceIdOf(id)));
      for (const id of opts.items) if (!nextItems.includes(id)) nextItems.push(id);
      for (const id of listOpenItems(nextTree)) if (!baseValid.has(resourceIdOf(id))) nextTree = removePane(nextTree, id);
      if (!nextTree && nextItems[0]) nextTree = createLeaf(nextItems[0]);
    }
    items = nextItems; tree = nextTree;
    focused = p.focusedId && locate(tree, p.focusedId) ? p.focusedId : listOpenItems(tree)[0] || items[0] || '';
    maximized = p.maximizedId && locate(tree, p.maximizedId) ? p.maximizedId : null;
    cons = p.constraints ? { ...p.constraints } : {};
    setPinned((p.pinned ?? []).filter((id) => items.includes(id)));
    let nextFloating: Record<string, Rect> = {};
    if (p.floating) for (const k in p.floating) if (!prune || !pruneStaleIds || !baseValid.size || baseValid.has(resourceIdOf(k))) nextFloating[k] = p.floating[k];
    floating = nextFloating;
    floatVer++;
    return true;
  };
  if (storageKey && !ssr) try { applySnapData(JSON.parse(ls()?.getItem(storageKey) || 'null'), true); } catch { /* ignore */ }

  let ws: Rect = { x: 240, y: 0, w: 960, h: 720 }, sb: Rect = { x: 0, y: 0, w: 240, h: 720 }, hasSb = false, wsSized = false;
  const rows = new Map<string, Rect>(), frames = new Map<string, Frame>(), exits = new Map<string, ExitGhost>();
  const savedW = new Map<string, number>();
  const sp = mkS([0, 0, 0, 0]), hs = mkS([0, 0, 0, 0, 0]);

  let ph = 0, held: string | null = null, kind: DragKind | null = null, staged = false, unsplit = false;
  let sx = 0, sy = 0, cx = 0, cy = 0, gdx = 24, gdy = 16, gfx = 0.5, rowR = Z;
  let origI = -1, liveI = -1, cW = 520, cH = 380;
  let enterId: string | null = null, enterSide: DropSide | null = null;
  let tabD: TabDrag | null = null, aim: DropAim | null = null, hit: DropHit | null = null, grab: Grab | null = null;
  let lay!: SolvedLayout, state!: SplitWorkspaceState;
  let lShown: SplitTree = null, lW = -1, lH = -1, lCons: Record<string, PaneConstraints> | null = null, lFoc = '';
  let lru: string[] = [], lruTree: SplitTree = null, lruFoc = '', lruEx = -1, lruFl = -1, mountedArr: string[] = [];
  const hist: HistEntry[] = [], subs = new Set<() => void>(), rAF = globalThis.requestAnimationFrame;
  let raf = 0, lastRaf = 0, hydrated = !ssr, resizing = false, restTimer: ReturnType<typeof setTimeout> | null = null;

  const announce = (msg: string) => { announcement = msg; };
  const scheduleRest = () => {
    resizing = true;
    if (restTimer) clearTimeout(restTimer);
    if (manual) { resizing = false; onResizeEnd?.(lay.rects); return; }
    restTimer = setTimeout(() => { restTimer = null; resizing = false; sync(false); onResizeEnd?.(lay.rects); }, REST_MS);
  };

  const snapshot = (): SplitSnapshot => ({
    v: 1, items: [...items], tree: tidyTree(tree), focusedId: focused, maximizedId: maximized,
    constraints: { ...cons },
    pinned: pinnedArr.length ? [...pinnedArr] : undefined,
    floating: Object.keys(floating).length ? { ...floating } : undefined,
  });
  const persist = () => {
    const snap = snapshot();
    if (storageKey) try { ls()?.setItem(storageKey, JSON.stringify(snap)); } catch { /* ignore */ }
    onLayoutChange?.(snap);
  };
  const save = () => { hist.push([tree, items, focused, maximized, { ...cons }, [...pinnedArr], { ...floating }]); if (hist.length > 12) hist.shift(); };
  const mkF = (id: string, v: number[], ld = false, bw = v[2], bh = v[3]): Frame => [mkS(v), max(120, bw), max(80, bh), ld, [id]];
  const hasItem = (id: string) => !!locate(tree, id);
  const wholeLeaf = () => kind === 'pane';
  const canDrop = (id: string, whole = false) => hasItem(id) && (whole ? listPanes(tree).length > 1 : listOpenItems(tree).length > 1);
  const unmax = () => { if (maximized) { maximized = null; frames.clear(); } };

  const syncLru = () => {
    if (tree === lruTree && focused === lruFoc && exits.size === lruEx && floatVer === lruFl) return;
    lruTree = tree; lruFoc = focused; lruEx = exits.size; lruFl = floatVer;
    const open = new Set(listOpenItems(tree)), activeSet = new Set<string>();
    const collectActive = (n: SplitTree) => {
      if (!n) return;
      if ('dir' in n) for (let i = 0; i < n.kids.length; i++) collectActive(n.kids[i]);
      else activeSet.add(leafActive(n));
    };
    collectActive(tree);
    for (const eg of exits.values()) activeSet.add(eg[2]);
    for (const fid in floating) { open.add(fid); activeSet.add(fid); }

    const prev = lru, evicted: string[] = [], next: string[] = [];
    const pushHot = (id: string) => { if (id && !next.includes(id)) next.push(id); };
    if (focused && (open.has(focused) || activeSet.has(focused))) pushHot(focused);
    for (const id of activeSet) pushHot(id);
    for (let i = 0; i < prev.length; i++) {
      const id = prev[i];
      if (!open.has(id) && !activeSet.has(id)) { evicted.push(id); continue; }
      if (!next.includes(id)) next.push(id);
    }
    const cap = max(activeSet.size, maxM);
    while (next.length > cap) {
      const drop = next.pop()!;
      if (!activeSet.has(drop)) evicted.push(drop);
    }
    let diff = next.length !== prev.length;
    if (!diff) for (let i = 0; i < next.length; i++) if (next[i] !== prev[i]) { diff = true; break; }
    if (diff) { lru = next; mountedArr = next; }
    if (onTabEvict) for (let i = 0; i < evicted.length; i++) onTabEvict(evicted[i]);
  };

  const spawnExit = (pid: string) => {
    if (calm) return;
    const r = lay?.rects[pid], lf = lay?.leaves[pid];
    if (!r || !lf) return;
    const f = frames.get(pid);
    const exR: Rect = f ? { x: f[0][0].v, y: f[0][1].v, w: f[0][2].v, h: f[0][3].v } : r;
    exits.set(pid, [pid, leafTabs(lf), leafActive(lf), exR, f ? f[1] : max(120, r.w), f ? f[2] : max(80, r.h), createSpring(1, 0), createSpring(f ? f[0][4].v : 1, 0.97)]);
    frames.delete(pid);
  };

  const rememberWeight = (id: string) => {
    const lf = locate(tree, id)?.[0];
    if (lf) savedW.set(id, lf.w);
  };
  const restoreWeight = (id: string) => {
    const w0 = savedW.get(id);
    if (w0 === undefined) return;
    const lf = locate(tree, id)?.[0];
    if (lf) lf.w = w0;
    savedW.delete(id);
  };

  const patchCons = (id: string, patch: Partial<PaneConstraints>, undoable = false) => {
    if (undoable) save();
    if (patch.visible === false && cons[id]?.visible !== false) { rememberWeight(id); spawnExit(id); }
    else if (patch.visible === true && cons[id]?.visible === false) restoreWeight(id);
    cons = { ...cons, [id]: { ...cons[id], ...patch } };
    commit(!!calm, true);
  };
  const applySnapped = (ids?: string[]) => {
    if (!ids) return false;
    const next = { ...cons };
    for (const id of ids) { rememberWeight(id); spawnExit(id); next[id] = { ...next[id], visible: false }; }
    cons = next;
    return true;
  };

  const cardRect = (): Rect => {
    const m = sp[1].v, s = cardScaleFor(cW, cH), cw = cW * s, ch = cH * s;
    return { x: lerp(ph === 4 ? sp[2].v : cx - gdx, cx - gfx * cw, m), y: lerp(ph === 4 ? sp[3].v : cy - gdy, cy - gdy * s, m), w: lerp(rowR.w, cw, m), h: lerp(rowR.h, ch, m) };
  };

  const sync = (snap: boolean, notify = true) => {
    syncLru();
    const shown = staged && hit ? hit.tree : unsplit ? removePane(tree, held!, wholeLeaf()) ?? tree : tree;
    if (shown !== lShown || ws.w !== lW || ws.h !== lH || cons !== lCons || (lay?.folded.length && focused !== lFoc)) {
      lay = solveTree(shown, ws.w, ws.h, cons, focused);
      lShown = shown; lW = ws.w; lH = ws.h; lCons = cons; lFoc = focused;
    }
    const maxPane = maximized && lay.rects[maximized] && !staged ? maximized : null;
    const bigB = maxPane ? lay.rects[maxPane] : null;
    const kx = bigB ? ws.w / max(1, bigB.w) : 1, ky = bigB ? ws.h / max(1, bigB.h) : 1;
    const c = staged ? sbScale : 1, ox = ws.w * (1 - c) * 0.5, oy = ws.h * (1 - c) * 0.5;
    setS(sp[0], +staged, snap);
    const out = ph === 3 && hit?.side !== 'tab' ? held : null, g = SPLIT_GAP * sp[0].v;
    const panes: PaneRenderState[] = [], lp = lay.panes;
    const foldedSet = lay.folded.length ? new Set(lay.folded) : null;
    let rowShift = EMPTY_SHIFT;

    for (const eg of exits.values()) {
      const [eid, etabs, eact, er, ebw, ebh, eop, esc] = eg;
      if (lay.rects[eid]) continue;
      const es = esc.v;
      panes.push({
        id: eid, tabs: etabs, activeTab: eact,
        x: er.x + er.w * (1 - es) * 0.5, y: er.y + er.h * (1 - es) * 0.5,
        w: er.w, h: er.h, scale: es, opacity: eop.v, bodyW: ebw, bodyH: ebh,
        moving: true, landing: false, exiting: true, maximized: false, folded: false, resizing: false,
      });
    }

    for (let i = 0; i < lp.length; i++) {
      const id = lp[i], lf = lay.leaves[id];
      if (id === out && (!lf?.tabs || wholeLeaf())) continue;
      const raw = lay.rects[id];
      const rx = bigB ? (raw.x - bigB.x) * kx : raw.x, ry = bigB ? (raw.y - bigB.y) * ky : raw.y;
      const rw = bigB ? raw.w * kx : raw.w, rh = bigB ? raw.h * ky : raw.h;
      const tx = ox + rx * c, ty = oy + ry * c;

      let f = frames.get(id);
      if (!f) {
        const rev = exits.get(id);
        if (rev) {
          exits.delete(id);
          f = mkF(id, [rev[3].x, rev[3].y, rev[3].w, rev[3].h, rev[7].v, rev[6].v], false, rev[4], rev[5]);
        } else if (!snap && enterId === id) {
          const sx0 = enterSide === 'right' ? tx + min(40, rw * 0.12) : enterSide === 'left' ? tx - min(40, rw * 0.12) : tx;
          const sy0 = enterSide === 'bottom' ? ty + min(40, rh * 0.12) : enterSide === 'top' ? ty - min(40, rh * 0.12) : ty;
          f = mkF(id, [sx0, sy0, rw, rh, 0.96, 0], false, rw, rh);
        } else {
          f = mkF(id, [tx, ty, rw, rh, c, 1]);
        }
        frames.set(id, f);
      }
      if (enterId === id) enterId = null;

      const fs = f[0], offSolo = !maxPane && lp.length === 1 && (fs[0].v >= ws.w || fs[0].v + fs[2].v <= 0 || fs[1].v >= ws.h || fs[1].v + fs[3].v <= 0);
      const sn = (snap && !f[3]) || offSolo;
      const mv = !!(setS(fs[0], tx, sn) | setS(fs[1], ty, sn) | setS(fs[2], rw, sn) | setS(fs[3], rh, sn) | setS(fs[4], c, sn) | setS(fs[5], 1, sn));
      if (!mv) f[3] = false;
      if (snap || (!staged && !grab && (!mv || rw > f[1]))) f[1] = max(120, rw);
      if (snap || (!staged && !grab && (!mv || rh > f[2]))) f[2] = max(80, rh);
      if (maxPane && id !== maxPane && !mv) continue;

      const s = fs[4].v, q = g * 0.5 * s;
      panes.push({
        id, tabs: lf?.tabs ?? f[4], activeTab: lf ? leafActive(lf) : id,
        x: fs[0].v + q, y: fs[1].v + q, w: max(0, fs[2].v - g), h: max(0, fs[3].v - g),
        scale: s, opacity: fs[5].v, bodyW: f[1], bodyH: f[2],
        moving: mv, landing: f[3], exiting: false, maximized: id === maxPane,
        folded: !!foldedSet?.has(id), resizing: !!grab || resizing,
      });
    }
    if (frames.size > lp.length) for (const id of frames.keys()) if (!lay.rects[id] && id !== out) frames.delete(id);

    if (ph === 2 && kind === 'row' && origI >= 0 && origI !== liveI) {
      rowShift = {};
      const st = rowR.h + 2;
      for (let i = min(origI, liveI); i <= max(origI, liveI); i++) if (i !== origI) rowShift[items[i]] = origI < liveI ? -st : st;
    }

    const hr = staged ? lay.rects[hit?.side === 'tab' && hit.targetId ? hit.targetId : held!] : null;
    if (hr) {
      const hSnap = snap || hs[4].v < 0.05;
      setS(hs[0], ox + (hr.x + 5) * c, hSnap);
      setS(hs[1], oy + (hr.y + 5) * c, hSnap);
      setS(hs[2], max(0, (hr.w - SPLIT_GAP) * c), hSnap);
      setS(hs[3], max(0, (hr.h - SPLIT_GAP) * c), hSnap);
      setS(hs[4], 1, snap);
    } else setS(hs[4], 0, snap);

    state = {
      items, tree, shownTree: shown, focusedId: focused, maximizedId: maxPane, pinned: pinnedArr, mountedTabs: mountedArr,
      floating, announcement, rtl, gap: sp[0].v, panes,
      seams: staged || maxPane ? EMPTY_SEAMS : lay.seams,
      hole: hs[4].v > 0.01 || hr ? { x: hs[0].v, y: hs[1].v, w: hs[2].v, h: hs[3].v } : null,
      holeOpacity: hs[4].v,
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
    exits.delete(pid);
    frames.set(pid, mkF(pid, [cr.x - ws.x - q, cr.y - ws.y - q, cr.w / s + g, cr.h / s + g, s, 1], true, cW, cH));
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

  const rmItem = (id: string, whole = false, animateExit = false) => {
    const oldLeaf = locate(tree, id)?.[0];
    const oldTabs = oldLeaf ? leafTabs(oldLeaf) : [];
    const wasLastTab = !!oldLeaf && (whole || oldTabs.length <= 1);
    const nextLeafId = oldLeaf && !wasLastTab ? (oldLeaf.id === id ? oldTabs.find((t) => t !== id)! : oldLeaf.id) : null;
    const wasMax = !!oldLeaf && maximized === oldLeaf.id;
    tree = removePane(tree, id, whole);
    if (oldLeaf && nextLeafId && nextLeafId !== oldLeaf.id) {
      const f = frames.get(oldLeaf.id);
      if (f) { frames.set(nextLeafId, f); frames.delete(oldLeaf.id); }
      if (wasMax) maximized = nextLeafId;
    } else if (wasLastTab && oldLeaf) {
      if (animateExit) spawnExit(oldLeaf.id);
      if (wasMax) unmax();
    }
    if (maximized && !locate(tree, maximized)) unmax();
    if (focused === id || !locate(tree, focused)) { focused = listOpenItems(tree)[0] ?? items[0] ?? ''; onFocusChange?.(focused); }
    onClose?.(id);
  };

  const clampTabSlot = (tabs: string[], movingId: string, idx: number) => {
    let pCount = 0;
    for (let i = 0; i < tabs.length; i++) if (pinnedSet.has(tabs[i])) pCount++;
    return pinnedSet.has(movingId) ? clamp(idx, 0, max(0, pCount - 1)) : clamp(idx, pCount, tabs.length - 1);
  };

  const findNeighbor = (dir: FocusDir): string | null => {
    const curId = locate(tree, focused)?.[0].id, cur = curId ? lay.rects[curId] : null;
    if (!cur || lay.panes.length < 2) return null;
    const effDir = rtl && (dir === 'left' || dir === 'right') ? (dir === 'left' ? 'right' : 'left') : dir;
    const cx0 = cur.x + cur.w * 0.5, cy0 = cur.y + cur.h * 0.5, horiz = effDir === 'left' || effDir === 'right';
    let best: string | null = null, bestScore = Infinity;
    for (let i = 0; i < lay.panes.length; i++) {
      const pid = lay.panes[i];
      if (pid === curId) continue;
      const r = lay.rects[pid], dx = r.x + r.w * 0.5 - cx0, dy = r.y + r.h * 0.5 - cy0;
      const primary = horiz ? (effDir === 'right' ? dx : -dx) : (effDir === 'down' ? dy : -dy);
      if (primary <= 4) continue;
      const score = primary + abs(horiz ? dy : dx) * 2.5;
      if (score < bestScore) { bestScore = score; best = pid; }
    }
    return best;
  };

  const updateHit = (x: number, y: number) => {
    if (!aim) {
      aim = createAim(tree, held!, ws.w, ws.h, centerAction, wholeLeaf(), cons, rtl);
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
    const run = (arr: Spring[], cut: number, isSp?: boolean) => {
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        if (s.v !== s.t || s.vel) {
          dirty = true;
          if (stepSpring(s, dt, isSp ? (i > 1 ? 0.4 : 4e-4) : (i >= cut ? 4e-4 : 0.4), SPLIT_DUR, dec)) { a = true; if (isSp && i) set = true; }
        }
      }
    };
    run(sp, 0, true);
    run(hs, 4);
    for (const f of frames.values()) run(f[0], 4);
    for (const [eid, eg] of exits) {
      dirty = true;
      const a1 = stepSpring(eg[6], dt, 4e-3, SPLIT_DUR, dec), a2 = stepSpring(eg[7], dt, 4e-4, SPLIT_DUR, dec);
      if (!a1 && eg[6].v <= 0.01) exits.delete(eid);
      else if (a1 || a2) a = true;
    }
    if (ph === 4 && !set) clear();
    if (dirty) sync(false);
    return a;
  };

  const undo = () => {
    if (grab || !hist.length) return false;
    const prevMax = maximized;
    clear();
    let p: string[], fl: Record<string, Rect>;
    [tree, items, focused, maximized, cons, p, fl] = hist.pop()!;
    setPinned(p); floating = fl; floatVer++;
    if (prevMax && !locate(tree, prevMax)) frames.clear();
    announce('Undid layout change');
    commit(!!calm, true); onFocusChange?.(focused);
    return true;
  };

  const select = (id: string) => {
    const loc = locate(tree, id);
    if (loc) {
      const lf = loc[0];
      if (lf.tabs?.includes(id) && leafActive(lf) !== id) tree = setActiveTab(tree, id);
      if (cons[lf.id]?.visible === false) { restoreWeight(lf.id); cons = { ...cons, [lf.id]: { ...cons[lf.id], visible: true } }; }
      if (maximized && maximized !== lf.id) maximized = lf.id;
      focused = id; commit(!!calm); onFocusChange?.(id);
      return;
    }
    if (floating[id]) { focused = id; sync(false); onFocusChange?.(id); return; }
    if (!items.includes(id)) items = [...items, id];
    save(); maximized = null; exits.clear(); frames.clear(); tree = createLeaf(id); focused = id; sync(true); persist(); onFocusChange?.(id);
  };

  sync(true, false);

  return {
    getState: () => state,
    subscribe: (l) => (subs.add(l), () => subs.delete(l)),
    setRect(k, r) {
      if (k === 'ws') {
        if (!r || r.w <= 0 || r.h <= 0) return;
        const ch = r.w !== ws.w || r.h !== ws.h;
        if (ch && wsSized && tree) tree = adaptFixedResize(tree, lay, r.w, r.h, cons);
        ws = r; wsSized = true;
        if (ch) { sync(true); scheduleRest(); }
      } else if (k === 'sb') {
        if (r && r.w > 0 && r.h > 0) { sb = r; hasSb = true; }
        else if (!r) hasSb = false;
      } else if (!ph) r ? rows.set(k, r) : rows.delete(k);
    },
    hydrate() {
      if (hydrated) return;
      hydrated = true;
      if (opts.reducedMotion === undefined) { calm = prefersReduced(); sbScale = calm ? 1 : SPLIT_STEP_BACK; }
      if (opts.rtl === undefined) rtl = detectRtl();
      if (storageKey) {
        try {
          if (applySnapData(JSON.parse(ls()?.getItem(storageKey) || 'null'), true)) { exits.clear(); frames.clear(); sync(true); }
        } catch { /* ignore */ }
      }
    },
    setItems(nextItems) {
      const next = [...nextItems], keep = new Set(next);
      items = next;
      for (const id of listOpenItems(tree)) if (!keep.has(id) && !keep.has(resourceIdOf(id))) tree = removePane(tree, id);
      let flDirty = false;
      const nextFl: Record<string, Rect> = {};
      for (const k in floating) { if (keep.has(k) || keep.has(resourceIdOf(k))) nextFl[k] = floating[k]; else flDirty = true; }
      if (flDirty) { floating = nextFl; floatVer++; }
      if (!tree && next[0]) tree = createLeaf(next[0]);
      if (focused && !keep.has(focused) && !keep.has(resourceIdOf(focused))) focused = listOpenItems(tree)[0] ?? next[0] ?? '';
      setPinned(pinnedArr.filter((id) => keep.has(id) || keep.has(resourceIdOf(id))));
      if (maximized && !locate(tree, maximized)) unmax();
      commit(true, true);
    },
    removeItem(id) {
      save();
      items = items.filter((x) => x !== id);
      if (floating[id]) { const { [id]: _, ...rest } = floating; floating = rest; floatVer++; }
      if (pinnedSet.has(id)) setPinned(pinnedArr.filter((x) => x !== id));
      if (hasItem(id)) {
        rmItem(id, false, true);
        if (!tree && items[0]) { tree = createLeaf(items[0]); focused = items[0]; }
      }
      commit(!!calm, true);
    },
    select,
    close(id) {
      if (floating[id]) {
        if (pinnedSet.has(id) || onBeforeClose?.(id) === false) return;
        save();
        const { [id]: _, ...rest } = floating;
        floating = rest; floatVer++;
        if (focused === id) focused = listOpenItems(tree)[0] ?? Object.keys(floating)[0] ?? '';
        announce(`Closed floating pane ${id}`);
        commit(!!calm, true);
        onClose?.(id);
        return;
      }
      if (!canDrop(id) || pinnedSet.has(id) || onBeforeClose?.(id) === false) return;
      save(); rmItem(id, false, true); announce(`Closed ${id}`); commit(!!calm, true);
    },
    pin(id, force) {
      const on = force ?? !pinnedSet.has(id);
      if (on === pinnedSet.has(id)) return;
      save();
      const next = new Set(pinnedSet);
      if (on) next.add(id); else next.delete(id);
      setPinned(next);
      const lf = locate(tree, id)?.[0];
      if (lf?.tabs && lf.tabs.length > 1) {
        const cur = lf.tabs.indexOf(id);
        let pCount = 0;
        for (const t of lf.tabs) if (t !== id && next.has(t)) pCount++;
        tree = reorderTabInTree(tree, lf.id, cur, pCount);
      }
      announce(on ? `Pinned ${id}` : `Unpinned ${id}`);
      commit(true, true);
    },
    duplicate(id, dupOpts) {
      const base = resourceIdOf(id);
      let dupId = `${base}#${dupSeq++}`;
      while (items.includes(dupId) || hasItem(dupId)) dupId = `${base}#${dupSeq++}`;
      const target = dupOpts?.target === undefined ? (locate(tree, id)?.[0].id ?? locate(tree, focused)?.[0].id ?? null) : dupOpts.target;
      const side = dupOpts?.side ?? 'right';
      if (!items.includes(dupId)) items = [...items, dupId];
      save(); unmax();
      tree = side === 'tab' && target ? addTabToPane(tree, target, dupId) : insertPane(tree, target, dupId, side);
      if (side !== 'tab') { enterId = dupId; enterSide = side; }
      focused = dupId; announce(`Duplicated ${base}`); commit(!!calm, true); onFocusChange?.(dupId);
      return dupId;
    },
    focusDirection(dir) {
      const best = findNeighbor(dir);
      if (!best) return false;
      select(leafActive(lay.leaves[best]));
      return true;
    },
    movePane(dir) {
      const curId = locate(tree, focused)?.[0].id;
      if (!curId || lay.panes.length < 2) return false;
      const best = findNeighbor(dir);
      save(); unmax();
      if (best) {
        tree = swapPanes(tree, curId, best);
      } else {
        const side: DropSide = dir === 'up' ? 'top' : dir === 'down' ? 'bottom' : rtl ? (dir === 'left' ? 'right' : 'left') : dir;
        const lf = locate(tree, curId)?.[0];
        const rest = removePane(tree, curId, true);
        tree = insertPane(rest, null, curId, side);
        if (lf?.tabs && lf.tabs.length > 1) {
          for (const t of lf.tabs) if (t !== curId) tree = addTabToPane(tree, curId, t);
          tree = setActiveTab(tree, leafActive(lf));
        }
      }
      announce(`Moved pane ${dir}`);
      commit(!!calm, true);
      return true;
    },
    floatPane(id, rect) {
      if (!canDrop(id) || pinnedSet.has(id)) return;
      save();
      const pr = lay.rects[locate(tree, id)?.[0].id ?? ''];
      const fw = min(ws.w - 48, max(320, pr?.w ?? 460)), fh = min(ws.h - 48, max(240, pr?.h ?? 360));
      const fx = clamp(rect?.x ?? (pr ? pr.x + 24 : (ws.w - fw) * 0.5), 16, max(16, ws.w - fw - 16));
      const fy = clamp(rect?.y ?? (pr ? pr.y + 24 : (ws.h - fh) * 0.5), 16, max(16, ws.h - fh - 16));
      rmItem(id, false, false);
      floating = { ...floating, [id]: rect ?? { x: fx, y: fy, w: fw, h: fh } };
      floatVer++;
      focused = id;
      announce(`Floated ${id}`);
      commit(!!calm, true);
    },
    moveFloat(id, rect) {
      if (!floating[id]) return;
      const w = max(160, rect.w), h = max(120, rect.h);
      const x = ws.w > 0 ? clamp(rect.x, -w + 80, ws.w - 80) : rect.x;
      const y = ws.h > 0 ? clamp(rect.y, 0, max(0, ws.h - 36)) : rect.y;
      floating = { ...floating, [id]: { x, y, w, h } };
      sync(false);
    },
    dockPane(id, dockOpts) {
      if (!floating[id]) return;
      save();
      const { [id]: _, ...rest } = floating;
      floating = rest; floatVer++;
      const side = dockOpts?.side ?? 'right', target = dockOpts?.target === undefined ? (locate(tree, focused)?.[0].id ?? listPanes(tree)[0] ?? null) : dockOpts.target;
      tree = side === 'tab' && target ? addTabToPane(tree, target, id) : insertPane(tree, target, id, side);
      if (side !== 'tab') { enterId = id; enterSide = side; }
      focused = id; announce(`Docked ${id}`); commit(!!calm, true); onFocusChange?.(id);
    },
    addPane(id, addOpts) {
      if (!items.includes(id)) items = [...items, id];
      if (floating[id]) { const { [id]: _, ...rest } = floating; floating = rest; floatVer++; }
      save(); unmax();
      const side = addOpts?.side ?? 'right', target = addOpts?.target === undefined ? (locate(tree, focused)?.[0].id ?? listPanes(tree)[0] ?? null) : addOpts.target;
      const base = hasItem(id) ? removePane(tree, id) : tree;
      tree = side === 'tab' && target ? addTabToPane(base, target, id, addOpts?.index) : insertPane(base, target, id, side);
      if (side !== 'tab') { enterId = id; enterSide = side; }
      focused = id; announce(`Opened ${id}`); commit(!!calm, true); onFocusChange?.(id);
    },
    maximize(id) {
      const t = id ? (locate(tree, id)?.[0].id ?? id) : null, next = t && maximized === t ? null : t;
      if (next !== maximized) { save(); maximized = next; announce(next ? `Maximized ${next}` : 'Restored layout'); commit(!!calm, true); }
    },
    reorderTab(paneId, from, to) {
      const lf = locate(tree, paneId)?.[0];
      if (!lf?.tabs || from === to) return;
      const safeTo = clampTabSlot(lf.tabs, lf.tabs[from], to);
      if (from !== safeTo) { save(); tree = reorderTabInTree(tree, paneId, from, safeTo); commit(true, true); }
    },
    cycleTab(dir = 1) {
      const lf = locate(tree, focused)?.[0];
      if (lf?.tabs && lf.tabs.length > 1) select(lf.tabs[(lf.tabs.indexOf(leafActive(lf)) + dir + lf.tabs.length) % lf.tabs.length]);
    },
    setConstraints(id, patch) { patchCons(id, patch); },
    setVisible(id, visible) { if (cons[id]?.visible !== visible) patchCons(id, { visible }, true); },
    resetSeam(i) { if (tree && lay.seams[i]) { save(); tree = resetDivider(tree, lay, i); commit(!!calm, true); scheduleRest(); } },
    nudgeSeam(i, delta) {
      if (!tree || !lay.seams[i]) return;
      save();
      const res = resizeDividerWithSnap(tree, lay, i, delta, true, cons);
      tree = res.tree; applySnapped(res.snappedClosed); commit(!!calm, true); scheduleRest();
    },
    dragExternal(id, x, y, r) {
      unmax();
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
        if (applySnapped(res.snappedClosed)) { grab = null; commit(!!calm, true); scheduleRest(); return; }
        sync(true); return;
      }
      if (!ph || ph > 3) return;
      if (ph === 1) {
        if (Math.hypot(x - sx, y - sy) < 4) return;
        if (tabD) { ph = 2; tree = setActiveTab(tree, held!); focused = held!; }
        else { unmax(); ph = kind === 'row' ? 2 : 3; }
      }
      if (tabD && ph === 2) {
        const [pid, oi, ci, tw, tb] = tabD, bx = ws.x + tb.x, by = ws.y + tb.y;
        if (y >= by - 16 && y <= by + 48 && x >= bx - 20 && x <= bx + tb.w + 20) {
          const tabs = locate(tree, pid)?.[0].tabs;
          if (tabs) {
            const deltaTabs = Math.round(((rtl ? sx - x : x - sx)) / tw);
            const ni = clampTabSlot(tabs, held!, oi + deltaTabs);
            if (ni !== ci) { if (!tabD[5]) { save(); tabD[5] = true; } tree = reorderTabInTree(tree, pid, ci, ni); tabD[2] = ni; }
          }
          cx = x; cy = y; sync(true); return;
        }
        tabD = null; unmax(); ph = 3; setS(sp[1], 1, true);
      }
      if (hasSb) {
        const sbRight = sb.x >= ws.x + ws.w - 8;
        const toWs = sbRight ? x < sb.x + 8 : x > sb.x + sb.w - 8;
        const toSb = sbRight ? x > sb.x + 12 : x < sb.x + sb.w - 12;
        if (ph !== 3 && toWs) { ph = 3; unsplit = false; sp[1].t = 1; }
        else if (ph === 3 && kind !== 'external' && toSb) {
          ph = 2; dropDrag(); sp[1].t = 0;
          unsplit = !pinnedSet.has(held!) && canDrop(held!, wholeLeaf());
        }
      }
      if (ph === 3) updateHit(x, y);
      else liveI = clamp(Math.floor((y - (rows.get(items[0])?.y ?? sb.y + 48)) / (rowR.h + 2)), 0, items.length - 1);
      cx = x; cy = y; commit();
    },
    up() {
      if (grab) { grab = null; commit(false, true); scheduleRest(); return; }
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
        announce(stacked ? `Stacked ${id} as tab` : `Split ${id} ${hit.side}`);
        if (stacked) { clear(); commit(!!calm, true); } else finish(true, true);
        onFocusChange?.(id); return;
      }
      const moved = kind === 'row' && origI >= 0 && origI !== liveI, dst = rows.get(items[liveI]) ?? rows.get(id) ?? rowR;
      if (unsplit || moved) save();
      if (unsplit) { rmItem(id, wholeLeaf()); announce(`Unsplit ${id}`); }
      if (moved) { items = [...items]; items.splice(liveI, 0, items.splice(origI, 1)[0]); }
      settle(id, dst); if (unsplit || moved) persist();
    },
    cancel() {
      if (grab) return (grab = null), undo();
      if (!ph || ph > 3) { if (maximized) { save(); maximized = null; announce('Restored layout'); commit(!!calm, true); return true; } return false; }
      if (kind === 'external') { clear(); commit(); return true; }
      if (tabD && ph === 2) { const did = tabD[5]; clear(); return did ? undo() : (commit(true), true); }
      finish((kind === 'pane' || kind === 'tab') && hasItem(held!));
      return true;
    },
    undo,
    toJSON: snapshot,
    fromJSON(snap) {
      if (!snap || snap.v !== 1 || !Array.isArray(snap.items)) return false;
      save(); exits.clear(); frames.clear(); applySnapData(snap); commit(true, true); onFocusChange?.(focused);
      return true;
    },
    step,
    destroy() {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (restTimer) { clearTimeout(restTimer); restTimer = null; }
    },
  };
}
