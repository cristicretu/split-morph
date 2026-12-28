import { abs, max, min } from './springs';
import type { DropAim, DropHit, DropSide, MiniMapRect, Rect, Seam, SolvedLayout, SplitBranch, SplitDir, SplitLeaf, SplitNode, SplitTree } from './types';

export const MAX_PANES = 6;
const SIDES: DropSide[] = ['left', 'right', 'top', 'bottom'];
const isB = (n: SplitNode): n is SplitBranch => 'dir' in n;
export const createLeaf = (id: string, w = 1): SplitLeaf => ({ id, w });
export const createBranch = (dir: SplitDir, kids: SplitNode[], w = 1): SplitBranch => ({ dir, kids, w });
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const inR = (r: Rect | undefined, x: number, y: number) => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const sumW = (ns: SplitNode[]) => ns.reduce((a, b) => a + b.w, 0);
const mapT = (t: SplitTree, fn: (n: SplitLeaf) => SplitTree): SplitTree =>
  !t ? null : !isB(t) ? fn(t) : { dir: t.dir, w: t.w, kids: t.kids.map((c) => mapT(c, fn)).filter(Boolean) as SplitNode[] };

export function tidyTree(n: SplitTree): SplitTree {
  if (!n) return null;
  if (!isB(n)) return { id: n.id, w: max(1e-3, n.w) };
  const flat: SplitNode[] = [];
  for (const ch of n.kids) {
    const c = tidyTree(ch);
    if (!c) continue;
    if (isB(c) && c.dir === n.dir) { const s = sumW(c.kids); for (const g of c.kids) flat.push({ ...g, w: (g.w / s) * c.w }); }
    else flat.push(c);
  }
  return !flat.length ? null : flat.length === 1 ? { ...flat[0], w: n.w } : { dir: n.dir, kids: flat, w: max(1e-3, n.w) };
}

export const listPanes = (t: SplitTree, out: string[] = []): string[] => (t && (isB(t) ? t.kids.forEach((c) => listPanes(c, out)) : out.push(t.id)), out);

export function locate(t: SplitTree, id: string, p: SplitBranch | null = null, i = 0): [SplitLeaf, SplitBranch | null, number] | null {
  if (!t) return null;
  if (!isB(t)) return t.id === id ? [t, p, i] : null;
  for (let k = 0; k < t.kids.length; k++) { const h = locate(t.kids[k], id, t, k); if (h) return h; }
  return null;
}

export const findPane = (t: SplitTree, id: string) => { const f = locate(t, id); return f && { node: f[0], parent: f[1], index: f[2] }; };

const shape = (t: SplitTree): string => (!t ? '' : isB(t) ? `${t.dir[0]}[${t.kids.map(shape)}]` : t.id);
export const removePane = (t: SplitTree, id: string): SplitTree => tidyTree(mapT(t, (n) => (n.id === id ? null : n)));
export const swapPanes = (t: SplitTree, a: string, b: string): SplitTree => mapT(t, (n) => ({ ...n, id: n.id === a ? b : n.id === b ? a : n.id }));

export function insertPane(tree: SplitTree, targetId: string | null, newId: string, side: DropSide): SplitTree {
  if (!tree) return createLeaf(newId);
  const si = SIDES.indexOf(side);
  if (si < 0) return targetId ? swapPanes(tree, targetId, newId) : tree;
  const root = tidyTree(tree)!, dir: SplitDir = si < 2 ? 'row' : 'col', pre = !(si & 1);
  const f = targetId ? locate(root, targetId) : null;
  if (targetId && !f) return tree;
  const tgt = f ? f[0] : root, par = f?.[1], grp = par?.dir === dir ? par : !targetId && isB(root) && root.dir === dir ? root : null;
  let wNew = 1, bw = tgt.w;
  if (grp) { const s = sumW(grp.kids); wNew = s / grp.kids.length; bw = par ? tgt.w + wNew : 1; if (!par) tgt.w = s; }
  else tgt.w = 1;
  const lf = createLeaf(newId, wNew), box: SplitBranch = { dir, kids: pre ? [lf, tgt] : [tgt, lf], w: bw };
  return tidyTree(par ? ((par.kids[f![2]] = box), root) : box);
}

const minS = (n: SplitNode, row: boolean): number =>
  !isB(n) ? (row ? 140 : 100) : (n.dir === 'row') === row ? n.kids.reduce((s, c) => s + minS(c, row), 0) : max(...n.kids.map((c) => minS(c, row)));

export function solveTree(tree: SplitTree, w: number, h: number): SolvedLayout {
  const rects: Record<string, Rect> = {}, seams: Seam[] = [], panes: string[] = [];
  const walk = (n: SplitNode, x: number, y: number, nw: number, nh: number, path: number[]) => {
    if (!isB(n)) return (rects[n.id] = { x, y, w: nw, h: nh }), void panes.push(n.id);
    const row = n.dir === 'row', tot = row ? nw : nh, sum = sumW(n.kids) || 1, sz = n.kids.map((c) => (tot * c.w) / sum);
    const sa = row ? y : x, sb = sa + (row ? nh : nw), from = row ? x : y;
    let at = from;
    n.kids.forEach((c, i) => {
      const d = sz[i], a = at; at += d;
      if (i < n.kids.length - 1) seams.push({ path, index: i, dir: n.dir, pos: at, a: sa, b: sb, from, total: tot, sizes: sz });
      walk(c, row ? a : x, row ? y : a, row ? d : nw, row ? nh : d, [...path, i]);
    });
  };
  if (tree && w > 0 && h > 0) walk(tree, 0, 0, w, h, []);
  return { rects, seams, panes };
}

export const solveMiniMap = (tree: SplitTree, w: number, h: number, focusedId?: string): MiniMapRect[] =>
  Object.entries(solveTree(tree, w, h).rects).map(([id, r]) => ({ id, x: r.x + 0.5, y: r.y + 0.5, w: max(2, r.w - 1), h: max(2, r.h - 1), focused: id === focusedId }));

export function createAim(tree: SplitTree, id: string, w: number, h: number): DropAim {
  const inTree = !!locate(tree, id), rest = inTree ? removePane(tree, id) : tree;
  return { w, h, id, inTree, orig: tree, rest, oL: solveTree(tree, w, h), rL: solveTree(rest, w, h), armed: false };
}

const band = (u: number) => u < 0.28 || u > 0.72;
const parOf = (t: SplitTree, id: string) => locate(t, id)?.[1];

export function hitTestDropTarget(aim: DropAim, x: number, y: number, maxP = MAX_PANES): DropHit {
  const { orig, rest, oL, rL, id: hid, inTree, w, h } = aim;
  const home: DropHit = { home: true, tree: orig, side: null };
  if (!rest) return home;
  const { panes, rects } = rL, n = panes.length, ds = [x, w - x, y, h - y], edge = min(...ds);
  if (edge >= 16) aim.armed = true;

  let side: DropSide | null = null, next: SplitTree = orig;
  if (edge < 16 && aim.armed && n < maxP && n > 1) next = insertPane(rest, null, hid, (side = SIDES[ds.indexOf(edge)]));
  else if (inTree && inR(oL.rects[hid], x, y)) return home;
  else {
    const cx = clamp(x, 0, w - 1), cy = clamp(y, 0, h - 1), tid = panes.find((p) => inR(rects[p], cx, cy)) ?? panes[0];
    const r = rects[tid], fx = (cx - r.x) / max(1, r.w), fy = (cy - r.y) / max(1, r.h);
    const par = parOf(rest, tid), mid = abs(fx - 0.5) < 0.2 && abs(fy - 0.5) < 0.2;
    const samePar = inTree && parOf(orig, hid) === parOf(orig, tid);
    if (n >= maxP || (n > 1 && mid && !samePar && (!inTree || inR(oL.rects[tid], x, y)))) {
      next = swapPanes(inTree ? orig : rest, hid, tid);
      side = 'center';
    } else {
      const lr = par?.dir === 'col' ? band(fx) : !band(fy);
      next = insertPane(rest, tid, hid, (side = SIDES[lr ? +(fx >= 0.5) : 2 + +(fy >= 0.5)]));
    }
  }
  return inTree && shape(next) === shape(orig) ? home : { home: false, tree: next, side };
}

export function resizeDivider(tree: SplitTree, layout: SolvedLayout, seamIndex: number, delta: number, fine = false): SplitTree {
  const v0 = layout.seams[seamIndex];
  if (!tree || !v0) return tree;
  const next = tidyTree(tree)!;
  for (const v of layout.seams) {
    if (v.dir !== v0.dir || abs(v.pos - v0.pos) >= 2) continue;
    const cur = v.path.reduce<SplitNode>((n, i) => (n as SplitBranch).kids[i], next) as SplitBranch;
    const row = v.dir === 'row', s0 = v.sizes[v.index], pair = s0 + v.sizes[v.index + 1], na = cur.kids[v.index], nb = cur.kids[v.index + 1];
    const lim = (n: SplitNode) => min(minS(n, row), pair * 0.45);
    let pos = v.pos + delta;
    if (!fine) for (let j = 0; j < 3; j++) { const s = v.from + v.total * (j ? j / 3 : 0.5); if (abs(s - pos) < (j ? 4 : 6)) { pos = s; break; } }
    cur.kids.forEach((kid, j) => (kid.w = v.sizes[j]));
    const a = clamp(s0 + pos - v.pos, lim(na), pair - lim(nb));
    na.w = a; nb.w = pair - a;
  }
  return next;
}
