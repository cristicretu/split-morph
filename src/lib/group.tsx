import {
  Children,
  createElement as h,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as RKeyboardEvent,
  type PointerEvent as RPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { max } from './springs';
import { createBranch, createLeaf, resetDivider, resizeDividerWithSnap, solveTree } from './tree';
import type { PaneConstraints, Rect, Seam, SplitDir, SplitTree } from './types';

export const ink = (a: number) => `rgba(0,0,0,${a})`;
export const tr = (x: number, y: number, s?: number) => `translate3d(${x}px,${y}px,0)${s !== undefined ? ` scale(${s})` : ''}`;
export const rectOf = (el: HTMLElement): Rect => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
export const box = (r: Rect, extra?: CSSProperties, s?: number, fixed?: boolean): CSSProperties => ({
  position: fixed ? 'fixed' : 'absolute', left: 0, top: 0, width: r.w, height: r.h, transform: tr(r.x, r.y, s), transformOrigin: '0 0', overflow: 'hidden', ...extra,
});
export const onDown = (fn: (x: number, y: number, e: RPointerEvent<HTMLDivElement>) => void) =>
  (e: RPointerEvent<HTMLDivElement>) => { if (!e.button) fn(e.clientX, e.clientY, e); };
export const winBind = (ev: string, fn: (e: Event) => void) => {
  const ks = ev.split(' ');
  ks.forEach((k) => window.addEventListener(k, fn));
  return () => ks.forEach((k) => window.removeEventListener(k, fn));
};

export function useBox(cb: (r: Rect) => void) {
  const ref = useRef<HTMLDivElement | null>(null), cbRef = useRef(cb);
  cbRef.current = cb;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const upd = () => cbRef.current(rectOf(el)), ro = new ResizeObserver(upd);
    upd(); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return ref;
}

export function renderSeams(
  seams: Seam[],
  activeIdx: number,
  onStart: (i: number, x: number, y: number, pointerId: number) => void,
  onReset: (i: number) => void,
  onNudge: (i: number, delta: number) => void,
  rtl = false,
): ReactElement[] {
  return seams.map((sm, i) => {
    const row = sm.dir === 'row', len = sm.b - sm.a, pct = Math.round(((sm.pos - sm.from) / max(1, sm.total)) * 100);
    return h(
      'div',
      {
        key: i,
        role: 'separator',
        tabIndex: 0,
        'aria-orientation': row ? 'vertical' : 'horizontal',
        'aria-valuenow': pct,
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'data-sm-seam': i,
        onPointerDown: onDown((x, y, e) => onStart(i, x, y, e.pointerId)),
        onDoubleClick: () => onReset(i),
        onKeyDown: (e: RKeyboardEvent<HTMLDivElement>) => {
          const step = e.shiftKey ? 8 : 28, k = e.key, sign = rtl ? -1 : 1;
          if (k === 'Enter' || k === ' ') { e.preventDefault(); onReset(i); }
          else if (row && (k === 'ArrowLeft' || k === 'ArrowRight')) { e.preventDefault(); onNudge(i, (k === 'ArrowRight' ? step : -step) * sign); }
          else if (!row && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); onNudge(i, k === 'ArrowDown' ? step : -step); }
        },
        style: box({ x: row ? sm.pos - 4 : sm.a, y: row ? sm.a : sm.pos - 4, w: row ? 9 : len, h: row ? len : 9 }, { cursor: row ? 'col-resize' : 'row-resize', zIndex: 20 - sm.path.length, touchAction: 'none', outline: 'none' }),
      },
      h('div', { style: { position: 'absolute', inset: row ? '0 4px' : '4px 0', background: ink(activeIdx === i ? 0.35 : 0.08) } }),
    );
  });
}

export interface SplitPanelProps {
  id?: string;
  defaultSize?: number;
  minSize?: number;
  maxSize?: number;
  snap?: boolean;
  visible?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

export const SplitPanel = ({ children }: SplitPanelProps): ReactElement => h('div', null, children);

export interface SplitGroupProps {
  direction?: SplitDir | 'horizontal' | 'vertical';
  className?: string;
  style?: CSSProperties;
  onResize?: (sizes: Record<string, number>) => void;
  onSnapChange?: (id: string, visible: boolean) => void;
  children: ReactNode;
}

function buildGroupTree(dir: SplitDir, panels: ReactElement<SplitPanelProps>[], ids: string[], totalPx: number): SplitTree {
  if (!panels.length) return null;
  if (panels.length === 1) return createLeaf(ids[0], 1);
  let fixedSum = 0, flexN = 0;
  for (let i = 0; i < panels.length; i++) {
    const ds = panels[i].props.defaultSize;
    if (ds !== undefined && ds > 0) fixedSum += ds;
    else flexN++;
  }
  const rem = flexN ? max(120 * flexN, (totalPx > 0 ? totalPx : 1000) - fixedSum) / flexN : 1;
  return createBranch(dir, panels.map((p, i) => createLeaf(ids[i], p.props.defaultSize ?? rem)));
}

export function SplitGroup({ direction = 'row', className, style, onResize, onSnapChange, children }: SplitGroupProps): ReactElement {
  const row = direction !== 'col' && direction !== 'vertical', dir: SplitDir = row ? 'row' : 'col';
  const panels = Children.toArray(children).filter((c): c is ReactElement<SplitPanelProps> => isValidElement(c));
  const ids = panels.map((p, i) => p.props.id ?? `p${i}`), sig = ids.join('|');

  const [sz, setSz] = useState({ w: 0, h: 0 });
  const [tree, setTree] = useState<SplitTree>(() => buildGroupTree(dir, panels, ids, 0));
  const [snapped, setSnapped] = useState<Record<string, boolean>>({});
  const [activeIdx, setActiveIdx] = useState(-1);
  const sized = useRef(false);
  const prevVis = useRef<Record<string, boolean>>({});
  const grab = useRef<{ tree: SplitTree; lay: ReturnType<typeof solveTree>; i: number; start: number; ptrId: number } | null>(null);

  useEffect(() => {
    sized.current = sz.w > 0 && sz.h > 0;
    setTree(buildGroupTree(dir, panels, ids, row ? sz.w : sz.h));
    setSnapped({});
  }, [sig, dir]);

  // Re-initialize pixel defaultSizes accurately on first real ResizeObserver measurement
  useEffect(() => {
    const tot = row ? sz.w : sz.h;
    if (tot > 0 && !sized.current) {
      sized.current = true;
      setTree(buildGroupTree(dir, panels, ids, tot));
    }
  }, [sz.w, sz.h, dir, row]);

  // Clear internal snapped state when parent toggles `visible` prop back on
  const visSig = panels.map((p, i) => `${ids[i]}:${p.props.visible !== false}`).join('|');
  useEffect(() => {
    let changed = false;
    const next = { ...snapped };
    panels.forEach((p, i) => {
      const id = ids[i], v = p.props.visible !== false;
      if (prevVis.current[id] !== undefined && prevVis.current[id] !== v && v && next[id]) { next[id] = false; changed = true; }
      prevVis.current[id] = v;
    });
    if (changed) setSnapped(next);
  }, [visSig]);

  const ref = useBox((r) => {
    if (r.w > 0 && r.h > 0) setSz((p) => (p.w === r.w && p.h === r.h ? p : { w: r.w, h: r.h }));
  });

  const cons: Record<string, PaneConstraints> = {};
  panels.forEach((p, i) => {
    const id = ids[i], pr = p.props;
    cons[id] = { minW: row ? pr.minSize : undefined, minH: row ? undefined : pr.minSize, maxW: row ? pr.maxSize : undefined, maxH: row ? undefined : pr.maxSize, snap: pr.snap, visible: pr.visible !== false && !snapped[id] };
  });

  const measured = sz.w > 0 && sz.h > 0;
  const lay = measured ? solveTree(tree, sz.w, sz.h, cons) : null;
  const live = useRef({ row, cons, sz, onResize, onSnapChange });
  live.current = { row, cons, sz, onResize, onSnapChange };

  useEffect(() => winBind('pointermove pointerup pointercancel blur', (e) => {
    const g = grab.current;
    if (!g) return;
    const pe = e as PointerEvent;
    if (e.type !== 'blur' && pe.pointerId !== undefined && pe.pointerId !== g.ptrId) return;
    if (e.type[7] !== 'm') { grab.current = null; setActiveIdx(-1); return; }
    const { row: r, cons: c, sz: s, onResize: onR, onSnapChange: onS } = live.current;
    const res = resizeDividerWithSnap(g.tree, g.lay, g.i, (r ? pe.clientX : pe.clientY) - g.start, pe.altKey, c);
    setTree(res.tree);
    if (res.snappedClosed) {
      setSnapped((p) => { const n = { ...p }; res.snappedClosed!.forEach((id) => (n[id] = true)); return n; });
      res.snappedClosed.forEach((id) => onS?.(id, false));
      grab.current = null; setActiveIdx(-1);
    }
    if (onR) {
      const nl = solveTree(res.tree, s.w || 1, s.h || 1, c), out: Record<string, number> = {};
      nl.panes.forEach((id) => (out[id] = r ? nl.rects[id].w : nl.rects[id].h));
      onR(out);
    }
  }), []);

  // SSR / first-paint fallback: clean flex layout before ResizeObserver measures (zero 1px flash!)
  if (!lay) {
    return h(
      'div',
      { ref, className, style: { position: 'relative', display: 'flex', flexDirection: row ? 'row' : 'column', overflow: 'hidden', ...style } },
      panels.map((p, i) => {
        const id = ids[i], pr = p.props;
        if (pr.visible === false || snapped[id]) return null;
        const flex = pr.defaultSize ? `0 0 ${pr.defaultSize}px` : '1 1 0%';
        return h('div', { key: id, 'data-sm-panel': id, className: pr.className, style: { flex, overflow: 'hidden', ...pr.style } }, pr.children);
      }),
    );
  }

  return h(
    'div',
    { ref, className, style: { position: 'relative', overflow: 'hidden', userSelect: activeIdx >= 0 ? 'none' : undefined, ...style } },
    panels.map((p, i) => {
      const id = ids[i], r = lay.rects[id];
      return r ? h('div', { key: id, 'data-sm-panel': id, className: p.props.className, style: box(r, { pointerEvents: activeIdx >= 0 ? 'none' : undefined, ...p.props.style }) }, p.props.children) : null;
    }),
    renderSeams(
      lay.seams,
      activeIdx,
      (i, x, y, ptrId) => { grab.current = { tree, lay, i, start: row ? x : y, ptrId }; setActiveIdx(i); },
      (i) => setTree((t) => resetDivider(t, lay, i)),
      (i, d) => setTree((t) => resizeDividerWithSnap(t, lay, i, d, true, cons).tree),
    ),
  );
}
