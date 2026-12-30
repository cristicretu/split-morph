import { abs, max, min } from './springs';
import type {
  CenterAction,
  DropAim,
  DropHit,
  DropSide,
  MiniMapRect,
  PaneConstraints,
  Rect,
  Seam,
  SolvedLayout,
  SplitBranch,
  SplitDir,
  SplitLeaf,
  SplitNode,
  SplitTree,
} from './types';

export const MAX_PANES = 6;
const FOLD_PX = 36;
const SIDES: DropSide[] = ['left', 'right', 'top', 'bottom'];
export const isBranch = (n: SplitNode): n is SplitBranch => 'dir' in n;
export const createLeaf = (id: string, w = 1, tabs?: string[], active?: string): SplitLeaf =>
  tabs && tabs.length > 1 ? { id, w, tabs: [...tabs], active: active ?? tabs[0] } : { id: tabs?.[0] ?? id, w };
export const createBranch = (dir: SplitDir, kids: SplitNode[], w = 1): SplitBranch => ({ dir, kids, w });
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const leafTabs = (l: SplitLeaf): string[] => (l.tabs?.length ? l.tabs : [l.id]);
export const leafActive = (l: SplitLeaf): string => l.active ?? l.tabs?.[0] ?? l.id;
export const resourceIdOf = (id: string): string => { const i = id.indexOf('#'); return i < 0 ? id : id.slice(0, i); };

const inR = (r: Rect | undefined, x: number, y: number) => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const sumW = (ns: SplitNode[]) => { let s = 0; for (let i = 0; i < ns.length; i++) s += ns[i].w; return s; };
const cloneLeaf = (l: SplitLeaf): SplitLeaf => createLeaf(l.id, max(1e-3, l.w), l.tabs, l.active);
const walkPath = (root: SplitNode, path: number[]) => {
  let cur: SplitNode = root;
  for (let p = 0; p < path.length; p++) cur = (cur as SplitBranch).kids[path[p]];
  return cur as SplitBranch;
};

function mapT(t: SplitTree, fn: (n: SplitLeaf) => SplitTree): SplitTree {
  if (!t) return null;
  if (!isBranch(t)) return fn(t);
  const kids: SplitNode[] = [];
  for (let i = 0; i < t.kids.length; i++) { const c = mapT(t.kids[i], fn); if (c) kids.push(c); }
  return { dir: t.dir, w: t.w, kids };
}

export function tidyTree(n: SplitTree): SplitTree {
  if (!n) return null;
  if (!isBranch(n)) return cloneLeaf(n);
  const flat: SplitNode[] = [];
  for (let i = 0; i < n.kids.length; i++) {
    const c = tidyTree(n.kids[i]);
    if (!c) continue;
    if (isBranch(c) && c.dir === n.dir) {
      const s = sumW(c.kids);
      for (let j = 0; j < c.kids.length; j++) flat.push({ ...c.kids[j], w: (c.kids[j].w / s) * c.w });
    } else flat.push(c);
  }
  return !flat.length ? null : flat.length === 1 ? { ...flat[0], w: n.w } : { dir: n.dir, kids: flat, w: max(1e-3, n.w) };
}

export const listPanes = (t: SplitTree, out: string[] = []): string[] => {
  if (t) { if (!isBranch(t)) out.push(t.id); else for (const c of t.kids) listPanes(c, out); }
  return out;
};

export const listOpenItems = (t: SplitTree, out: string[] = []): string[] => {
  if (t) { if (!isBranch(t)) out.push(...leafTabs(t)); else for (const c of t.kids) listOpenItems(c, out); }
  return out;
};

export function locate(t: SplitTree, id: string, p: SplitBranch | null = null, i = 0): [SplitLeaf, SplitBranch | null, number] | null {
  if (!t) return null;
  if (!isBranch(t)) return t.id === id || t.tabs?.includes(id) ? [t, p, i] : null;
  for (let k = 0; k < t.kids.length; k++) { const h = locate(t.kids[k], id, t, k); if (h) return h; }
  return null;
}

export const findPane = (t: SplitTree, id: string) => { const f = locate(t, id); return f && { node: f[0], parent: f[1], index: f[2] }; };

const shape = (t: SplitTree): string =>
  !t ? '' : isBranch(t) ? `${t.dir[0]}[${t.kids.map(shape)}]` : `${t.id}(${leafTabs(t).join('|')})`;

export const removePane = (t: SplitTree, id: string, wholeLeaf = false): SplitTree =>
  tidyTree(
    mapT(t, (n) => {
      if (wholeLeaf && n.id === id) return null;
      const tabs = leafTabs(n), idx = tabs.indexOf(id);
      if (idx < 0) return n;
      if (tabs.length === 1) return null;
      const rest = tabs.filter((x) => x !== id);
      return rest.length === 1
        ? { id: rest[0], w: n.w }
        : { id: n.id === id ? rest[0] : n.id, w: n.w, tabs: rest, active: leafActive(n) === id ? rest[min(idx, rest.length - 1)] : leafActive(n) };
    }),
  );

export const swapPanes = (t: SplitTree, a: string, b: string): SplitTree => {
  const la = locate(t, a)?.[0], lb = locate(t, b)?.[0];
  if (!la || !lb) return tidyTree(mapT(t, (n) => (n.id === b || n.tabs?.includes(b) ? { id: a, w: n.w } : n)));
  if (la === lb) return t;
  const ca = cloneLeaf(la), cb = cloneLeaf(lb);
  return tidyTree(mapT(t, (n) => (n.id === la.id ? { ...cb, w: n.w } : n.id === lb.id ? { ...ca, w: n.w } : n)));
};

export const addTabToPane = (t: SplitTree, targetId: string, itemId: string, index?: number): SplitTree => {
  const clean = removePane(t, itemId);
  if (!clean) return createLeaf(itemId);
  return tidyTree(
    mapT(clean, (n) => {
      if (n.id !== targetId && !n.tabs?.includes(targetId)) return n;
      const tabs = leafTabs(n).filter((x) => x !== itemId);
      tabs.splice(index === undefined ? tabs.length : clamp(index, 0, tabs.length), 0, itemId);
      return { id: n.id, w: n.w, tabs, active: itemId };
    }),
  );
};

export const setActiveTab = (t: SplitTree, itemId: string): SplitTree =>
  mapT(t, (n) => (n.tabs?.includes(itemId) ? { ...n, active: itemId } : n));

export const reorderTab = (t: SplitTree, paneId: string, from: number, to: number): SplitTree =>
  mapT(t, (n) => {
    if (n.id !== paneId || !n.tabs) return n;
    const tabs = [...n.tabs];
    tabs.splice(clamp(to, 0, tabs.length), 0, ...tabs.splice(clamp(from, 0, tabs.length - 1), 1));
    return { ...n, tabs };
  });

export function insertPane(tree: SplitTree, targetId: string | null, newId: string, side: DropSide): SplitTree {
  if (!tree) return createLeaf(newId);
  if (side === 'tab') return targetId ? addTabToPane(tree, targetId, newId) : tree;
  const si = SIDES.indexOf(side);
  if (si < 0) return targetId ? swapPanes(tree, newId, targetId) : tree;
  const root = tidyTree(tree)!, dir: SplitDir = si < 2 ? 'row' : 'col', pre = !(si & 1);
  const f = targetId ? locate(root, targetId) : null;
  if (targetId && !f) return tree;
  const tgt = f ? f[0] : root, par = f?.[1], grp = par?.dir === dir ? par : !targetId && isBranch(root) && root.dir === dir ? root : null;
  let wNew = 1, bw = tgt.w;
  if (grp) { const s = sumW(grp.kids); wNew = s / grp.kids.length; bw = par ? tgt.w + wNew : 1; if (!par) tgt.w = s; }
  else tgt.w = 1;
  const lf = createLeaf(newId, wNew), box: SplitBranch = { dir, kids: pre ? [lf, tgt] : [tgt, lf], w: bw };
  return tidyTree(par ? ((par.kids[f![2]] = box), root) : box);
}

function isVis(n: SplitNode, c?: Record<string, PaneConstraints>): boolean {
  if (!c) return true;
  if (!isBranch(n)) return c[n.id]?.visible !== false;
  for (let i = 0; i < n.kids.length; i++) if (isVis(n.kids[i], c)) return true;
  return false;
}

function hasFocus(n: SplitNode, fid?: string): boolean {
  if (!fid) return false;
  if (!isBranch(n)) return n.id === fid || !!n.tabs?.includes(fid);
  for (let i = 0; i < n.kids.length; i++) if (hasFocus(n.kids[i], fid)) return true;
  return false;
}

function bound(n: SplitNode, row: boolean, hi: boolean, c?: Record<string, PaneConstraints>): number {
  if (!isBranch(n)) {
    const p = c?.[n.id];
    return hi ? (row ? (p?.maxW ?? Infinity) : (p?.maxH ?? Infinity)) : (row ? (p?.minW ?? 140) : (p?.minH ?? 100));
  }
  const same = (n.dir === 'row') === row;
  let acc = same ? 0 : hi ? Infinity : 0, any = false;
  for (let i = 0; i < n.kids.length; i++) {
    const k = n.kids[i];
    if (!isVis(k, c)) continue;
    any = true;
    const b = bound(k, row, hi, c);
    acc = same ? acc + b : hi ? min(acc, b) : max(acc, b);
  }
  return any ? acc : hi ? Infinity : 0;
}

function minReq(n: SplitNode, row: boolean, c: Record<string, PaneConstraints>): number {
  if (!isBranch(n)) { const p = c[n.id]; return row ? (p?.minW ?? 0) : (p?.minH ?? 0); }
  const same = (n.dir === 'row') === row, ks = n.kids;
  let acc = 0;
  for (let i = 0; i < ks.length; i++) {
    const k = ks[i];
    if (!isVis(k, c)) continue;
    const m = !isBranch(k) ? (row ? (c[k.id]?.minW ?? 0) : (c[k.id]?.minH ?? 0)) : minReq(k, row, c);
    acc = same ? acc + m : max(acc, m);
  }
  return acc;
}

// Keep `fixed: true` panes at their exact pixel dimensions when viewport resizes; flex siblings absorb the delta
export function adaptFixedResize(
  tree: SplitTree,
  prevLayout: SolvedLayout,
  newW: number,
  newH: number,
  c?: Record<string, PaneConstraints>,
): SplitTree {
  if (!tree || !c) return tree;
  let anyFixed = false;
  for (const k in c) if (c[k]?.fixed) { anyFixed = true; break; }
  if (!anyFixed) return tree;
  const next = tidyTree(tree);
  if (!next) return tree;

  const isFixed = (n: SplitNode) => !isBranch(n) && !!c[n.id]?.fixed;
  const walk = (n: SplitNode, nw: number, nh: number) => {
    if (!isBranch(n)) return;
    const row = n.dir === 'row', tot = row ? nw : nh, ks = n.kids;
    let fixSum = 0, flexSum = 0, fixCount = 0;
    const oldPx = new Array<number>(ks.length);
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i];
      if (!isVis(k, c)) { oldPx[i] = 0; continue; }
      const r = !isBranch(k) ? prevLayout.rects[k.id] : null;
      const px = r ? (row ? r.w : r.h) : 0;
      oldPx[i] = px;
      if (isFixed(k) && px > 0) { fixSum += px; fixCount++; }
      else flexSum += k.w;
    }
    if (fixCount > 0 && flexSum > 0 && fixSum < tot - 60) {
      const rem = tot - fixSum;
      for (let i = 0; i < ks.length; i++) {
        const k = ks[i];
        if (!isVis(k, c)) continue;
        const sz = isFixed(k) && oldPx[i] > 0 ? oldPx[i] : rem * (k.w / flexSum);
        k.w = max(1e-3, sz);
        walk(k, row ? sz : nw, row ? nh : sz);
      }
    } else {
      const sum = sumW(ks) || 1;
      for (let i = 0; i < ks.length; i++) {
        const sz = (tot * ks[i].w) / sum;
        walk(ks[i], row ? sz : nw, row ? nh : sz);
      }
    }
  };
  walk(next, newW, newH);
  return next;
}

export function solveTree(tree: SplitTree, w: number, h: number, c?: Record<string, PaneConstraints>, focusedId?: string): SolvedLayout {
  const rects: Record<string, Rect> = {}, seams: Seam[] = [], panes: string[] = [], leaves: Record<string, SplitLeaf> = {}, folded: string[] = [], path: number[] = [];
  let hasMin = false;
  if (c) for (const k in c) if (c[k]?.minW || c[k]?.minH) { hasMin = true; break; }

  function walk(n: SplitNode, x: number, y: number, nw: number, nh: number) {
    if (!isBranch(n)) {
      if (c && c[n.id]?.visible === false) return;
      rects[n.id] = { x, y, w: nw, h: nh }; leaves[n.id] = n; panes.push(n.id);
      return;
    }
    const ks = n.kids, len = ks.length, fullSz = new Array<number>(len);
    let visN = 0, sum = 0, only = -1;
    for (let i = 0; i < len; i++) {
      const kw = !c || isVis(ks[i], c) ? ks[i].w : 0;
      fullSz[i] = kw;
      if (kw) { visN++; sum += kw; only = i; }
    }
    if (!visN) return;
    if (visN === 1) { path.push(only); walk(ks[only], x, y, nw, nh); path.pop(); return; }
    const row = n.dir === 'row', tot = row ? nw : nh, inv = tot / (sum || 1), sa = row ? y : x, sb = sa + (row ? nh : nw), from = row ? x : y;
    let deficit = 0;
    const autoFold = (targetMin: number[], minSum: number) => {
      let curMin = minSum, foldCount = 0;
      const isFolded = new Array<boolean>(len);
      for (let i = len - 1; i >= 0 && curMin > tot && visN - foldCount > 1; i--) {
        if (fullSz[i] > 0 && !isBranch(ks[i]) && !hasFocus(ks[i], focusedId)) {
          isFolded[i] = true; foldCount++;
          curMin = curMin - targetMin[i] + FOLD_PX;
          folded.push((ks[i] as SplitLeaf).id);
        }
      }
      if (foldCount > 0) {
        const remTot = max(1, tot - foldCount * FOLD_PX);
        let remW = 0;
        for (let i = 0; i < len; i++) if (fullSz[i] > 0 && !isFolded[i]) remW += ks[i].w;
        const remInv = remTot / (remW || 1);
        for (let i = 0; i < len; i++) if (fullSz[i] > 0) fullSz[i] = isFolded[i] ? FOLD_PX : ks[i].w * remInv;
      }
    };
    if (hasMin) {
      let minSum = 0, freeSum = 0;
      const mins = new Array<number>(len);
      for (let i = 0; i < len; i++) {
        const d = (fullSz[i] *= inv);
        if (d > 0) {
          const k = ks[i];
          const m = !isBranch(k) ? (row ? (c![k.id]?.minW ?? 0) : (c![k.id]?.minH ?? 0)) : minReq(k, row, c!);
          mins[i] = m; minSum += m;
          if (m > d) deficit += m - d;
          else freeSum += d - m;
        } else mins[i] = 0;
      }
      if (minSum > tot && visN > 1 && tot >= FOLD_PX * 2) {
        autoFold(mins, minSum);
      } else if (deficit > 0.5 && freeSum > 0) {
        const keep = max(0, (freeSum - deficit) / freeSum);
        for (let i = 0; i < len; i++) if (fullSz[i] > 0) fullSz[i] = fullSz[i] <= mins[i] ? mins[i] : mins[i] + (fullSz[i] - mins[i]) * keep;
      }
    } else {
      for (let i = 0; i < len; i++) fullSz[i] *= inv;
      if (row && visN > 1 && tot >= 150 && tot < visN * 150) {
        const mins = new Array<number>(len);
        for (let i = 0; i < len; i++) mins[i] = fullSz[i] > 0 ? 150 : 0;
        autoFold(mins, visN * 150);
      }
    }
    let at = from, seen = 0, pSnap: number[] | null = null;
    for (let i = 0; i < len; i++) {
      const d = fullSz[i];
      if (!d) continue;
      const a = at; at += d; seen++;
      if (seen < visN) seams.push({ path: pSnap ?? (pSnap = path.slice()), index: i, dir: n.dir, pos: at, a: sa, b: sb, from, total: tot, sizes: fullSz });
      path.push(i);
      walk(ks[i], row ? a : x, row ? y : a, row ? d : nw, row ? nh : d);
      path.pop();
    }
  }
  if (tree && w > 0 && h > 0) walk(tree, 0, 0, w, h);
  return { rects, seams, panes, leaves, folded };
}

export const solveMiniMap = (tree: SplitTree, w: number, h: number, focusedId?: string, c?: Record<string, PaneConstraints>): MiniMapRect[] => {
  const { leaves, rects, panes } = solveTree(tree, w, h, c, focusedId);
  return panes.map((id) => {
    const r = rects[id];
    return { id, x: r.x + 0.5, y: r.y + 0.5, w: max(2, r.w - 1), h: max(2, r.h - 1), focused: id === focusedId || !!leaves[id]?.tabs?.includes(focusedId ?? '') };
  });
};

interface AimCache extends DropAim { _c?: Map<string, DropHit>; _origS?: string; _pDir?: Record<string, SplitDir>; _sib?: Set<string>; }

export function createAim(tree: SplitTree, id: string, w: number, h: number, centerAction: CenterAction = 'swap', wholeLeaf = false, c?: Record<string, PaneConstraints>, rtl = false): DropAim {
  const loc = locate(tree, id), inTree = !!loc, rest = inTree ? removePane(tree, id, wholeLeaf) : tree, lf = wholeLeaf ? loc?.[0] : undefined;
  const _pDir: Record<string, SplitDir> = {};
  const fillD = (n: SplitTree, d?: SplitDir) => {
    if (!n) return;
    if (!isBranch(n)) { if (d) _pDir[n.id] = d; }
    else for (let i = 0; i < n.kids.length; i++) fillD(n.kids[i], n.dir);
  };
  fillD(rest);
  const _sib = new Set<string>();
  if (loc?.[1]) for (const k of loc[1].kids) if (!isBranch(k)) _sib.add(k.id);
  const aim: AimCache = {
    w, h, id, inTree, orig: tree, rest, oL: solveTree(tree, w, h, c), rL: solveTree(rest, w, h, c), armed: false, centerAction, rtl,
    dragTabs: lf?.tabs && lf.tabs.length > 1 ? [...lf.tabs] : undefined,
    dragActive: lf?.tabs && lf.tabs.length > 1 ? leafActive(lf) : undefined,
    _pDir, _sib,
  };
  return aim;
}

const band = (u: number) => u < 0.28 || u > 0.72;

export function hitTestDropTarget(aim: DropAim, x: number, y: number, maxP = MAX_PANES): DropHit {
  const ac = aim as AimCache, rest = ac.rest;
  if (!rest) return { home: true, tree: ac.orig, side: null };
  const { panes, rects } = ac.rL, n = panes.length, w = ac.w, h = ac.h, rtl = !!ac.rtl;
  let edge = x, ei = 0;
  if (w - x < edge) { edge = w - x; ei = 1; }
  if (y < edge) { edge = y; ei = 2; }
  if (h - y < edge) { edge = h - y; ei = 3; }
  if (edge >= 16) ac.armed = true;

  const edgeLim = ac.centerAction === 'tab' && ei === 2 ? 8 : 16;
  let side: DropSide, targetId: string | undefined, tabIndex: number | undefined, key: string;
  if (edge < edgeLim && ac.armed && n < maxP && n > 1) {
    const mappedEi = rtl && ei < 2 ? 1 - ei : ei;
    side = SIDES[mappedEi]; key = `E:${mappedEi}:${maxP}`;
  } else if (ac.inTree && inR(ac.oL.rects[ac.id], x, y)) {
    return { home: true, tree: ac.orig, side: null };
  } else {
    const cx = clamp(x, 0, w - 1), cy = clamp(y, 0, h - 1);
    let tid = panes[0];
    for (let i = 0; i < n; i++) if (inR(rects[panes[i]], cx, cy)) { tid = panes[i]; break; }
    targetId = tid;
    const r = rects[tid], fx = (cx - r.x) / max(1, r.w), fy = (cy - r.y) / max(1, r.h);
    const mid = abs(fx - 0.5) < 0.22 && abs(fy - 0.5) < 0.22;
    const isTab = ac.centerAction === 'tab', onBar = isTab && cy - r.y < 42 && fx > 0.12 && fx < 0.88;
    if (n >= maxP || (isTab ? (mid || onBar) : n > 1 && mid && !ac._sib?.has(tid) && (!ac.inTree || inR(ac.oL.rects[tid], x, y)))) {
      side = isTab ? 'tab' : 'center';
      if (side === 'tab' && onBar) {
        const lf = ac.rL.leaves[tid], tc = lf ? leafTabs(lf).length : 1;
        const barOff = rtl ? r.x + r.w - cx : cx - r.x;
        tabIndex = clamp(Math.round((barOff / max(1, min(r.w, tc * 124))) * tc), 0, tc);
      }
    } else {
      const horiz = ac._pDir?.[tid] === 'col' ? band(fx) : !band(fy);
      side = SIDES[horiz ? (rtl ? +(fx < 0.5) : +(fx >= 0.5)) : 2 + +(fy >= 0.5)];
    }
    key = tabIndex !== undefined ? `${tid}:t${tabIndex}:${maxP}` : `${tid}:${side}:${maxP}`;
  }
  const cache = ac._c ?? (ac._c = new Map()), cached = cache.get(key);
  if (cached) return cached;

  const { id: hid, dragTabs, dragActive } = ac;
  let next: SplitTree = key[0] === 'E'
    ? insertPane(rest, null, hid, side)
    : side === 'tab'
      ? (dragTabs
        ? dragTabs.reduce<SplitTree>((a, t, idx) => addTabToPane(a, targetId!, t, tabIndex === undefined ? undefined : tabIndex + idx), rest)
        : addTabToPane(rest, targetId!, hid, tabIndex))
      : side === 'center'
        ? swapPanes(ac.inTree ? ac.orig : rest, hid, targetId!)
        : insertPane(rest, targetId!, hid, side);
  if (side === 'tab' && dragActive) next = setActiveTab(next, dragActive);
  if (dragTabs && side !== 'tab' && side !== 'center') next = mapT(next, (nd) => (nd.id === hid ? createLeaf(hid, nd.w, dragTabs, dragActive) : nd));
  const hit: DropHit = ac.inTree && shape(next) === (ac._origS ?? (ac._origS = shape(ac.orig))) ? { home: true, tree: ac.orig, side: null } : { home: false, tree: next, side, targetId, tabIndex };
  cache.set(key, hit);
  return hit;
}

export interface ResizeResult { tree: SplitTree; snappedClosed?: string[]; }

const seamPair = (cur: SplitBranch, v: Seam) => {
  let j = v.index + 1;
  while (j < cur.kids.length && v.sizes[j] <= 0) j++;
  return [cur.kids[v.index], cur.kids[j], j] as const;
};

export const resizeDivider = (tree: SplitTree, layout: SolvedLayout, seamIndex: number, delta: number, fine = false, c?: Record<string, PaneConstraints>) =>
  resizeDividerWithSnap(tree, layout, seamIndex, delta, fine, c).tree;

export function resizeDividerWithSnap(tree: SplitTree, layout: SolvedLayout, seamIndex: number, delta: number, fine = false, c?: Record<string, PaneConstraints>): ResizeResult {
  const v0 = layout.seams[seamIndex];
  if (!tree || !v0) return { tree };
  const next = tidyTree(tree)!, snappedClosed: string[] = [];
  for (const v of layout.seams) {
    if (v.dir !== v0.dir || abs(v.pos - v0.pos) >= 2) continue;
    const br = walkPath(next, v.path), [na, nb, j] = seamPair(br, v);
    if (!na || !nb) continue;
    const row = v.dir === 'row', s0 = v.sizes[v.index], pair = s0 + v.sizes[j];
    const minA = min(bound(na, row, false, c), pair * 0.45), minB = min(bound(nb, row, false, c), pair * 0.45);
    let pos = v.pos + delta;
    const rawA = s0 + pos - v.pos;
    if (!isBranch(na) && c?.[na.id]?.snap && rawA < minA * 0.5) { snappedClosed.push(na.id); continue; }
    if (!isBranch(nb) && c?.[nb.id]?.snap && pair - rawA < minB * 0.5) { snappedClosed.push(nb.id); continue; }
    if (!fine) for (let k = 0; k < 3; k++) { const s = v.from + v.total * (k ? k / 3 : 0.5); if (abs(s - pos) < (k ? 4 : 6)) { pos = s; break; } }
    for (let idx = 0; idx < br.kids.length; idx++) if (v.sizes[idx] > 0) br.kids[idx].w = v.sizes[idx];
    const lo = max(minA, pair - bound(nb, row, true, c)), hi = min(pair - minB, bound(na, row, true, c));
    const a = clamp(s0 + pos - v.pos, min(lo, hi), max(lo, hi));
    na.w = max(1e-3, a); nb.w = max(1e-3, pair - a);
  }
  return { tree: next, snappedClosed: snappedClosed.length ? snappedClosed : undefined };
}

export function resetDivider(tree: SplitTree, layout: SolvedLayout, seamIndex: number): SplitTree {
  const v = layout.seams[seamIndex];
  if (!tree || !v) return tree;
  const next = tidyTree(tree)!, [na, nb] = seamPair(walkPath(next, v.path), v);
  if (na && nb) na.w = nb.w = (na.w + nb.w) / 2;
  return next;
}
