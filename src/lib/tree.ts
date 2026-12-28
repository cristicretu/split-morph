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
const SIDES: DropSide[] = ['left', 'right', 'top', 'bottom'];
export const isBranch = (n: SplitNode): n is SplitBranch => 'dir' in n;
export const createLeaf = (id: string, w = 1, tabs?: string[], active?: string): SplitLeaf =>
  tabs && tabs.length > 1 ? { id, w, tabs: [...tabs], active: active ?? tabs[0] } : { id: tabs?.[0] ?? id, w };
export const createBranch = (dir: SplitDir, kids: SplitNode[], w = 1): SplitBranch => ({ dir, kids, w });
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const leafTabs = (l: SplitLeaf): string[] => (l.tabs?.length ? l.tabs : [l.id]);
export const leafActive = (l: SplitLeaf): string => l.active ?? l.tabs?.[0] ?? l.id;

const inR = (r: Rect | undefined, x: number, y: number) => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const sumW = (ns: SplitNode[]) => ns.reduce((a, b) => a + b.w, 0);
const cloneLeaf = (l: SplitLeaf): SplitLeaf => createLeaf(l.id, max(1e-3, l.w), l.tabs, l.active);
const mapT = (t: SplitTree, fn: (n: SplitLeaf) => SplitTree): SplitTree =>
  !t ? null : !isBranch(t) ? fn(t) : { dir: t.dir, w: t.w, kids: t.kids.map((c) => mapT(c, fn)).filter(Boolean) as SplitNode[] };

export function tidyTree(n: SplitTree): SplitTree {
  if (!n) return null;
  if (!isBranch(n)) return cloneLeaf(n);
  const flat: SplitNode[] = [];
  for (const ch of n.kids) {
    const c = tidyTree(ch);
    if (!c) continue;
    if (isBranch(c) && c.dir === n.dir) { const s = sumW(c.kids); for (const g of c.kids) flat.push({ ...g, w: (g.w / s) * c.w }); }
    else flat.push(c);
  }
  return !flat.length ? null : flat.length === 1 ? { ...flat[0], w: n.w } : { dir: n.dir, kids: flat, w: max(1e-3, n.w) };
}

export const listPanes = (t: SplitTree, out: string[] = []): string[] =>
  (t && (isBranch(t) ? t.kids.forEach((c) => listPanes(c, out)) : out.push(t.id)), out);

export const listOpenItems = (t: SplitTree, out: string[] = []): string[] =>
  (t && (isBranch(t) ? t.kids.forEach((c) => listOpenItems(c, out)) : out.push(...leafTabs(t))), out);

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
      const tabs = leafTabs(n);
      if (!tabs.includes(id)) return n;
      const rest = tabs.filter((x) => x !== id);
      if (!rest.length) return null;
      if (rest.length === 1) return { id: rest[0], w: n.w };
      return { id: n.id === id ? rest[0] : n.id, w: n.w, tabs: rest, active: leafActive(n) === id ? rest[min(tabs.indexOf(id), rest.length - 1)] : leafActive(n) };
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

const isVis = (n: SplitNode, c?: Record<string, PaneConstraints>): boolean =>
  !c ? true : isBranch(n) ? n.kids.some((k) => isVis(k, c)) : c[n.id]?.visible !== false;

const bound = (n: SplitNode, row: boolean, hi: boolean, c?: Record<string, PaneConstraints>): number => {
  if (!isBranch(n)) {
    const p = c?.[n.id];
    return hi ? (row ? (p?.maxW ?? Infinity) : (p?.maxH ?? Infinity)) : (row ? (p?.minW ?? 140) : (p?.minH ?? 100));
  }
  const vis = n.kids.filter((k) => isVis(k, c));
  if (!vis.length) return hi ? Infinity : 0;
  return (n.dir === 'row') === row
    ? vis.reduce((s, k) => s + bound(k, row, hi, c), 0)
    : (hi ? min : max)(...vis.map((k) => bound(k, row, hi, c)));
};

export function solveTree(tree: SplitTree, w: number, h: number, c?: Record<string, PaneConstraints>): SolvedLayout {
  const rects: Record<string, Rect> = {}, seams: Seam[] = [], panes: string[] = [], leaves: Record<string, SplitLeaf> = {};
  const walk = (n: SplitNode, x: number, y: number, nw: number, nh: number, path: number[]) => {
    if (!isBranch(n)) {
      if (c?.[n.id]?.visible === false) return;
      rects[n.id] = { x, y, w: nw, h: nh }; leaves[n.id] = n; panes.push(n.id);
      return;
    }
    const vis = n.kids.map((k, i) => [k, i] as const).filter(([k]) => isVis(k, c));
    if (!vis.length) return;
    if (vis.length === 1) return walk(vis[0][0], x, y, nw, nh, [...path, vis[0][1]]);
    const row = n.dir === 'row', tot = row ? nw : nh, sum = vis.reduce((a, [k]) => a + k.w, 0) || 1;
    const fullSz = n.kids.map(() => 0), sz = vis.map(([k, i]) => (fullSz[i] = (tot * k.w) / sum));
    const sa = row ? y : x, sb = sa + (row ? nh : nw), from = row ? x : y;
    let at = from;
    vis.forEach(([k, origI], idx) => {
      const d = sz[idx], a = at; at += d;
      if (idx < vis.length - 1) seams.push({ path, index: origI, dir: n.dir, pos: at, a: sa, b: sb, from, total: tot, sizes: fullSz });
      walk(k, row ? a : x, row ? y : a, row ? d : nw, row ? nh : d, [...path, origI]);
    });
  };
  if (tree && w > 0 && h > 0) walk(tree, 0, 0, w, h, []);
  return { rects, seams, panes, leaves };
}

export const solveMiniMap = (tree: SplitTree, w: number, h: number, focusedId?: string, c?: Record<string, PaneConstraints>): MiniMapRect[] => {
  const { leaves, rects } = solveTree(tree, w, h, c);
  return Object.entries(rects).map(([id, r]) => ({
    id, x: r.x + 0.5, y: r.y + 0.5, w: max(2, r.w - 1), h: max(2, r.h - 1),
    focused: id === focusedId || !!leaves[id]?.tabs?.includes(focusedId ?? ''),
  }));
};

export function createAim(tree: SplitTree, id: string, w: number, h: number, centerAction: CenterAction = 'swap', wholeLeaf = false, c?: Record<string, PaneConstraints>): DropAim {
  const loc = locate(tree, id), inTree = !!loc, rest = inTree ? removePane(tree, id, wholeLeaf) : tree;
  const lf = wholeLeaf ? loc?.[0] : undefined;
  return {
    w, h, id, inTree, orig: tree, rest, oL: solveTree(tree, w, h, c), rL: solveTree(rest, w, h, c), armed: false, centerAction,
    dragTabs: lf?.tabs && lf.tabs.length > 1 ? [...lf.tabs] : undefined,
    dragActive: lf?.tabs && lf.tabs.length > 1 ? leafActive(lf) : undefined,
  };
}

const band = (u: number) => u < 0.28 || u > 0.72;
const parOf = (t: SplitTree, id: string) => locate(t, id)?.[1];

export function hitTestDropTarget(aim: DropAim, x: number, y: number, maxP = MAX_PANES): DropHit {
  const { orig, rest, oL, rL, id: hid, inTree, w, h, centerAction, dragTabs, dragActive } = aim;
  const home: DropHit = { home: true, tree: orig, side: null };
  if (!rest) return home;
  const { panes, rects } = rL, n = panes.length, ds = [x, w - x, y, h - y], edge = min(...ds);
  if (edge >= 16) aim.armed = true;

  let side: DropSide | null = null, next: SplitTree = orig, targetId: string | undefined;
  if (edge < 16 && aim.armed && n < maxP && n > 1) next = insertPane(rest, null, hid, (side = SIDES[ds.indexOf(edge)]));
  else if (inTree && inR(oL.rects[hid], x, y)) return home;
  else {
    const cx = clamp(x, 0, w - 1), cy = clamp(y, 0, h - 1), tid = (targetId = panes.find((p) => inR(rects[p], cx, cy)) ?? panes[0]);
    const r = rects[tid], fx = (cx - r.x) / max(1, r.w), fy = (cy - r.y) / max(1, r.h);
    const par = parOf(rest, tid), mid = abs(fx - 0.5) < 0.22 && abs(fy - 0.5) < 0.22;
    const samePar = inTree && parOf(orig, hid) === parOf(orig, tid);
    if (n >= maxP || (centerAction === 'tab' ? mid : n > 1 && mid && !samePar && (!inTree || inR(oL.rects[tid], x, y)))) {
      if (centerAction === 'tab') {
        next = dragTabs ? dragTabs.reduce<SplitTree>((acc, t) => addTabToPane(acc, tid, t), rest) : addTabToPane(rest, tid, hid);
        if (dragActive) next = setActiveTab(next, dragActive);
        side = 'tab';
      } else {
        next = swapPanes(inTree ? orig : rest, hid, tid);
        side = 'center';
      }
    } else {
      const lr = par?.dir === 'col' ? band(fx) : !band(fy);
      next = insertPane(rest, tid, hid, (side = SIDES[lr ? +(fx >= 0.5) : 2 + +(fy >= 0.5)]));
    }
  }
  if (dragTabs && side && side !== 'tab' && side !== 'center') next = mapT(next, (nd) => (nd.id === hid ? createLeaf(hid, nd.w, dragTabs, dragActive) : nd));
  return inTree && shape(next) === shape(orig) ? home : { home: false, tree: next, side, targetId };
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
    const cur = v.path.reduce<SplitNode>((n, i) => (n as SplitBranch).kids[i], next) as SplitBranch;
    const [na, nb, j] = seamPair(cur, v);
    if (!na || !nb) continue;
    const row = v.dir === 'row', s0 = v.sizes[v.index], pair = s0 + v.sizes[j];
    const minA = min(bound(na, row, false, c), pair * 0.45), minB = min(bound(nb, row, false, c), pair * 0.45);
    let pos = v.pos + delta;
    const rawA = s0 + pos - v.pos;
    if (!isBranch(na) && c?.[na.id]?.snap && rawA < minA * 0.5) { snappedClosed.push(na.id); continue; }
    if (!isBranch(nb) && c?.[nb.id]?.snap && pair - rawA < minB * 0.5) { snappedClosed.push(nb.id); continue; }
    if (!fine) for (let k = 0; k < 3; k++) { const s = v.from + v.total * (k ? k / 3 : 0.5); if (abs(s - pos) < (k ? 4 : 6)) { pos = s; break; } }
    cur.kids.forEach((kid, idx) => { if (v.sizes[idx] > 0) kid.w = v.sizes[idx]; });
    const lo = max(minA, pair - bound(nb, row, true, c)), hi = min(pair - minB, bound(na, row, true, c));
    const a = clamp(s0 + pos - v.pos, min(lo, hi), max(lo, hi));
    na.w = max(1e-3, a); nb.w = max(1e-3, pair - a);
  }
  return { tree: next, snappedClosed: snappedClosed.length ? snappedClosed : undefined };
}

export function resetDivider(tree: SplitTree, layout: SolvedLayout, seamIndex: number): SplitTree {
  const v = layout.seams[seamIndex];
  if (!tree || !v) return tree;
  const next = tidyTree(tree)!, cur = v.path.reduce<SplitNode>((n, i) => (n as SplitBranch).kids[i], next) as SplitBranch;
  const [na, nb] = seamPair(cur, v);
  if (na && nb) na.w = nb.w = (na.w + nb.w) / 2;
  return next;
}
