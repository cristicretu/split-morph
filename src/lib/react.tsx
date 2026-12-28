import {
  Children,
  createContext,
  createElement as h,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type DragEvent as RDragEvent,
  type KeyboardEvent as RKeyboardEvent,
  type PointerEvent as RPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { max } from './springs';
import { createSplitController, type SplitController } from './store';
import { createBranch, createLeaf, resetDivider, resizeDividerWithSnap, solveMiniMap, solveTree } from './tree';
import type {
  DropHit,
  PaneConstraints,
  PaneRenderState,
  Rect,
  Seam,
  SplitControllerOptions,
  SplitDir,
  SplitTree,
  SplitWorkspaceState,
} from './types';

const Ctx = createContext<SplitController | null>(null);
const ink = (a: number) => `rgba(0,0,0,${a})`;
const tr = (x: number, y: number, s?: number) => `translate3d(${x}px,${y}px,0)${s !== undefined ? ` scale(${s})` : ''}`;
const rectOf = (el: HTMLElement): Rect => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const useCtrl = (c?: SplitController) => c ?? useContext(Ctx)!;
const active = (p: string) => p !== 'idle' && p !== 'press';
const box = (r: Rect, extra?: CSSProperties, s?: number, fixed?: boolean): CSSProperties => ({
  position: fixed ? 'fixed' : 'absolute', left: 0, top: 0, width: r.w, height: r.h, transform: tr(r.x, r.y, s), transformOrigin: '0 0', overflow: 'hidden', ...extra,
});
const sh = (k: number, ba = 0.08) => `0 ${14 * k}px ${34 * k}px ${ink(0.18 * k)},0 0 0 1px ${ink(ba)}`;
const card = (r: Rect, rad: number, shadow: string | undefined, z: number, s?: number, fixed?: boolean) =>
  box(r, { borderRadius: rad, boxShadow: shadow, zIndex: z, background: '#fff', pointerEvents: fixed ? 'none' : undefined }, s, fixed);
const onDown = (fn: (x: number, y: number, e: RPointerEvent<HTMLDivElement>) => void) =>
  (e: RPointerEvent<HTMLDivElement>) => { if (!e.button) fn(e.clientX, e.clientY, e); };
const TOUCH_NONE: CSSProperties = { touchAction: 'none' };

function useBox(cb: (r: Rect) => void) {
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

function renderSeams(
  seams: Seam[],
  activeIdx: number,
  onStart: (i: number, x: number, y: number) => void,
  onReset: (i: number) => void,
  onNudge: (i: number, delta: number) => void,
) {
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
        onPointerDown: onDown((x, y) => onStart(i, x, y)),
        onDoubleClick: () => onReset(i),
        onKeyDown: (e: RKeyboardEvent<HTMLDivElement>) => {
          const step = e.shiftKey ? 8 : 28;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onReset(i); }
          else if (row && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); onNudge(i, e.key === 'ArrowRight' ? step : -step); }
          else if (!row && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); onNudge(i, e.key === 'ArrowDown' ? step : -step); }
        },
        style: box({ x: row ? sm.pos - 4 : sm.a, y: row ? sm.a : sm.pos - 4, w: row ? 9 : len, h: row ? len : 9 }, { cursor: row ? 'col-resize' : 'row-resize', zIndex: 20 - sm.path.length, touchAction: 'none', outline: 'none' }),
      },
      h('div', { style: { position: 'absolute', inset: row ? '0 4px' : '4px 0', background: ink(activeIdx === i ? 0.35 : 0.08) } }),
    );
  });
}

export function useSplitWorkspace(options: SplitControllerOptions): SplitController {
  const ref = useRef<SplitController | null>(null);
  const ctrl = (ref.current ??= createSplitController(options));
  useEffect(() => {
    const on = (e: Event) => {
      if (e.type[7] === 'm') ctrl.move((e as PointerEvent).clientX, (e as PointerEvent).clientY, (e as PointerEvent).altKey);
      else if (e.type[0] === 'k') {
        const k = e as KeyboardEvent;
        if ((k.key === 'Escape' && ctrl.cancel()) || ((k.metaKey || k.ctrlKey) && !k.shiftKey && /^z$/i.test(k.key) && !/INPUT|TEXTAREA/.test((k.target as HTMLElement)?.tagName!) && ctrl.undo())) k.preventDefault();
      } else ctrl.up();
    };
    const bind = (m: 'addEventListener' | 'removeEventListener') => 'pointermove pointerup pointercancel keydown'.split(' ').forEach((k) => window[m](k, on));
    bind('addEventListener');
    return () => { bind('removeEventListener'); ctrl.destroy(); };
  }, [ctrl]);
  return ctrl;
}

export const useSplitState = (c?: SplitController): SplitWorkspaceState => {
  const ctrl = useCtrl(c);
  return useSyncExternalStore(ctrl.subscribe, ctrl.getState, ctrl.getState);
};

export interface PaneHandleProps {
  onPointerDown: (e: RPointerEvent<HTMLDivElement>) => void;
  style: CSSProperties;
}

export interface PaneHelpers {
  tabHandleProps: (tabId: string) => PaneHandleProps;
}

export interface SplitWorkspaceProps {
  controller: SplitController;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  renderPane?: (pane: PaneRenderState, handleProps: PaneHandleProps, helpers: PaneHelpers) => ReactNode;
  renderMorphCard?: (id: string, state: SplitWorkspaceState) => ReactNode;
  getExternalId?: (e: RDragEvent<HTMLDivElement>) => string | null;
  onExternalDrop?: (e: RDragEvent<HTMLDivElement>, hit: DropHit | null) => void;
}

export function SplitWorkspace({ controller: ctrl, className, style, children, renderPane, renderMorphCard, getExternalId, onExternalDrop }: SplitWorkspaceProps) {
  const s = useSplitState(ctrl), { drag: d } = s;
  const wsRef = useBox((r) => ctrl.setRect('ws', r)), extId = useRef<string | null>(null);
  const fl = active(d.phase), m = d.morph, tabHover = d.hit?.side === 'tab';

  const resolveExt = (e: RDragEvent<HTMLDivElement>) =>
    getExternalId ? getExternalId(e) : e.dataTransfer.getData('text/split-morph') || e.dataTransfer.getData('text/plain') || null;

  const onDragOver = (e: RDragEvent<HTMLDivElement>) => {
    const id = extId.current ?? resolveExt(e) ?? (e.dataTransfer.types.includes('text/split-morph') ? '__ext__' : null);
    if (!id) return;
    e.preventDefault();
    if (!extId.current) { extId.current = id; ctrl.dragExternal(id, e.clientX, e.clientY); }
    else ctrl.move(e.clientX, e.clientY, e.altKey);
  };

  const onDragLeave = (e: RDragEvent<HTMLDivElement>) => {
    if (extId.current && !e.currentTarget.contains(e.relatedTarget as Node | null)) { extId.current = null; ctrl.cancel(); }
  };

  const onDrop = (e: RDragEvent<HTMLDivElement>) => {
    if (!extId.current) return;
    e.preventDefault();
    const realId = resolveExt(e), curHit = ctrl.getState().drag.hit;
    if (onExternalDrop) { extId.current = null; ctrl.cancel(); onExternalDrop(e, curHit); return; }
    if (realId && extId.current === '__ext__') { ctrl.cancel(); ctrl.addPane(realId, { target: curHit?.targetId ?? null, side: curHit?.side ?? 'right' }); }
    else ctrl.up();
    extId.current = null;
  };

  return h(
    Ctx.Provider,
    { value: ctrl },
    h(
      'div',
      { className, style: { position: 'relative', display: 'flex', userSelect: fl || s.activeSeam >= 0 ? 'none' : undefined, cursor: fl ? 'grabbing' : undefined, ...style } },
      children,
      renderPane && h(
        'div',
        { ref: wsRef, onDragOver, onDragLeave, onDrop, style: { position: 'relative', flex: 1, overflow: 'hidden' } },
        s.hole && h('div', {
          'data-sm-hole': tabHover ? 'tab' : 'split',
          style: box(s.hole, { borderRadius: 10, background: ink(tabHover ? 0.045 : 0.035), border: tabHover ? `2px solid ${ink(0.28)}` : `1.5px dashed ${ink(0.16)}`, opacity: s.gap, zIndex: tabHover ? 25 : 0, pointerEvents: 'none' }),
        }),
        s.panes.map((p) =>
          h(
            SplitPane,
            { key: p.id, pane: p, gap: s.gap, focused: p.id === s.focusedId || p.tabs.includes(s.focusedId) },
            renderPane(
              p,
              { onPointerDown: onDown((x, y) => ctrl.down('pane', p.id, x, y)), style: TOUCH_NONE },
              { tabHandleProps: (tabId: string) => ({ onPointerDown: onDown((x, y, e) => { e.stopPropagation(); ctrl.down('tab', tabId, x, y); }), style: TOUCH_NONE }) },
            ),
          ),
        ),
        renderSeams(s.seams, s.activeSeam, (i, x, y) => ctrl.down('seam', i, x, y), ctrl.resetSeam, ctrl.nudgeSeam),
      ),
      fl && renderMorphCard && d.id !== '__ext__' && h(
        'div',
        { 'data-sm-card': '', style: card(d.cardRect, 8 + 4 * m, sh(0.45 + 0.55 * m, 0.08 + 0.04 * m), 9999, undefined, true) },
        renderMorphCard(d.id!, s),
      ),
    ),
  );
}

export const SplitSidebar = ({ className, style, children }: { className?: string; style?: CSSProperties; children: ReactNode }) => {
  const ctrl = useCtrl();
  return h('div', { ref: useBox((r) => ctrl.setRect('sb', r)), className, style }, children);
};

export function SplitSidebarRow({ id, className, style, children }: { id: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  const ctrl = useCtrl(), s = useSplitState(ctrl), { drag: d } = s;
  const held = d.id === id && active(d.phase), dy = s.rowShift[id] || 0;
  return h(
    'div',
    {
      ref: (el: HTMLDivElement | null) => ctrl.setRect(id, el && rectOf(el)),
      'data-sm-row': id,
      className,
      onPointerDown: onDown((x, y, e) => ctrl.down('row', id, x, y, rectOf(e.currentTarget))),
      style: { opacity: held ? (d.phase === 'out' ? 0.34 : 0) : 1, transform: dy ? tr(0, dy) : undefined, transition: d.phase === 'lifted' ? '.18s' : undefined, touchAction: 'none', ...style },
    },
    children,
  );
}

export function SplitPane({ pane: p, gap = 0, focused = false, children }: { pane: PaneRenderState; gap?: number; focused?: boolean; children?: ReactNode }) {
  const l = p.landing, a = l ? max(gap, 0.4) : gap;
  return h(
    'div',
    { 'data-sm-pane': p.id, style: card(p, 10 * a, a > 0.01 ? sh(l ? a : 0.25 * a, 0.08 * (l ? 1 : a)) : undefined, l ? 30 : focused ? 2 : 1, p.scale) },
    h('div', { style: { width: p.moving || gap > 0.002 ? p.bodyW : '100%', height: '100%' } }, children),
  );
}

export function SplitMiniMap({ tree, focusedId, width = 20, height = 14, className, style }: { tree: SplitTree; focusedId?: string; width?: number; height?: number; className?: string; style?: CSSProperties }) {
  const rs = solveMiniMap(tree, width, height, focusedId);
  return rs.length < 2 ? null : h(
    'svg',
    { width, height, className, style },
    rs.map((r) => h('rect', { key: r.id, x: r.x, y: r.y, width: r.w, height: r.h, rx: 1.5, fill: ink(r.focused ? 0.78 : 0.22) })),
  );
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

export const SplitPanel = ({ children }: SplitPanelProps) => h('div', null, children);

export interface SplitGroupProps {
  direction?: SplitDir | 'horizontal' | 'vertical';
  className?: string;
  style?: CSSProperties;
  onResize?: (sizes: Record<string, number>) => void;
  onSnapChange?: (id: string, visible: boolean) => void;
  children: ReactNode;
}

export function SplitGroup({ direction = 'row', className, style, onResize, onSnapChange, children }: SplitGroupProps) {
  const dir: SplitDir = direction === 'col' || direction === 'vertical' ? 'col' : 'row';
  const panels = Children.toArray(children).filter((c): c is ReactElement<SplitPanelProps> => isValidElement(c));
  const ids = panels.map((p, i) => p.props.id ?? `p${i}`), sig = ids.join('|');
  const build = (): SplitTree => panels.length === 1 ? createLeaf(ids[0], panels[0].props.defaultSize ?? 1) : createBranch(dir, panels.map((p, i) => createLeaf(ids[i], p.props.defaultSize ?? 1)));

  const [tree, setTree] = useState<SplitTree>(build);
  const [sz, setSz] = useState({ w: 0, h: 0 });
  const [snapped, setSnapped] = useState<Record<string, boolean>>({});
  const [activeIdx, setActiveIdx] = useState(-1);
  const grab = useRef<{ tree: SplitTree; lay: ReturnType<typeof solveTree>; i: number; start: number } | null>(null);

  useEffect(() => { setTree(build()); setSnapped({}); }, [sig, dir]);
  const ref = useBox((r) => setSz((p) => (p.w === r.w && p.h === r.h ? p : { w: r.w, h: r.h })));

  const cons: Record<string, PaneConstraints> = {};
  panels.forEach((p, i) => {
    const id = ids[i], pr = p.props;
    cons[id] = { minW: dir === 'row' ? pr.minSize : undefined, minH: dir === 'col' ? pr.minSize : undefined, maxW: dir === 'row' ? pr.maxSize : undefined, maxH: dir === 'col' ? pr.maxSize : undefined, snap: pr.snap, visible: pr.visible !== false && !snapped[id] };
  });

  const lay = solveTree(tree, sz.w || 1, sz.h || 1, cons);
  const live = useRef({ dir, cons, sz, onResize, onSnapChange });
  live.current = { dir, cons, sz, onResize, onSnapChange };

  useEffect(() => {
    const on = (e: Event) => {
      const g = grab.current;
      if (!g) return;
      if (e.type[7] !== 'm') { grab.current = null; setActiveIdx(-1); return; }
      const { dir: d, cons: c, sz: s, onResize: onR, onSnapChange: onS } = live.current;
      const pe = e as PointerEvent, res = resizeDividerWithSnap(g.tree, g.lay, g.i, (d === 'row' ? pe.clientX : pe.clientY) - g.start, pe.altKey, c);
      setTree(res.tree);
      if (res.snappedClosed) {
        setSnapped((p) => { const n = { ...p }; res.snappedClosed!.forEach((id) => (n[id] = true)); return n; });
        res.snappedClosed.forEach((id) => onS?.(id, false));
        grab.current = null; setActiveIdx(-1);
      }
      if (onR) {
        const nl = solveTree(res.tree, s.w || 1, s.h || 1, c), out: Record<string, number> = {};
        nl.panes.forEach((id) => (out[id] = d === 'row' ? nl.rects[id].w : nl.rects[id].h));
        onR(out);
      }
    };
    const bind = (m: 'addEventListener' | 'removeEventListener') => 'pointermove pointerup pointercancel'.split(' ').forEach((k) => window[m](k, on));
    bind('addEventListener');
    return () => bind('removeEventListener');
  }, []);

  return h(
    'div',
    { ref, className, style: { position: 'relative', overflow: 'hidden', userSelect: activeIdx >= 0 ? 'none' : undefined, ...style } },
    panels.map((p, i) => {
      const id = ids[i], r = lay.rects[id];
      return r ? h('div', { key: id, 'data-sm-panel': id, className: p.props.className, style: box(r, p.props.style) }, p.props.children) : null;
    }),
    renderSeams(
      lay.seams,
      activeIdx,
      (i, x, y) => { grab.current = { tree, lay, i, start: dir === 'row' ? x : y }; setActiveIdx(i); },
      (i) => setTree((t) => resetDivider(t, lay, i)),
      (i, d) => setTree((t) => resizeDividerWithSnap(t, lay, i, d, true, cons).tree),
    ),
  );
}
