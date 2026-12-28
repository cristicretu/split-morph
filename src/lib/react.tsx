import {
  createContext,
  createElement as h,
  memo,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type DragEvent as RDragEvent,
  type PointerEvent as RPointerEvent,
  type ReactNode,
} from 'react';
import { box, ink, onDown, rectOf, renderSeams, SplitGroup, SplitPanel, tr, useBox, winBind, type SplitGroupProps, type SplitPanelProps } from './group';
import { max } from './springs';
import { createSplitController, type SplitController } from './store';
import { solveMiniMap } from './tree';
import type { DropHit, PaneRenderState, Rect, SplitControllerOptions, SplitTree, SplitWorkspaceState } from './types';

export { SplitGroup, SplitPanel, type SplitGroupProps, type SplitPanelProps };

const Ctx = createContext<SplitController | null>(null);
const MIME = 'text/split-morph';
const TOUCH_NONE: CSSProperties = { touchAction: 'none' };
const useCtrl = (c?: SplitController) => c ?? useContext(Ctx)!;
const active = (p: string) => p !== 'idle' && p !== 'press';
const sh = (k: number, ba = 0.08) => `0 ${14 * k}px ${34 * k}px ${ink(0.18 * k)},0 0 0 1px ${ink(ba)}`;
const card = (r: Rect, rad: number, shadow: string | undefined, z: number, s?: number, fixed?: boolean) =>
  box(r, { borderRadius: rad, boxShadow: shadow, zIndex: z, background: '#fff', pointerEvents: fixed ? 'none' : undefined }, s, fixed);

export function useSplitWorkspace(options: SplitControllerOptions): SplitController {
  const ref = useRef<SplitController | null>(null);
  const ctrl = (ref.current ??= createSplitController(options));
  useEffect(() => {
    const off = winBind('pointermove pointerup pointercancel blur keydown', (e) => {
      if (e.type[7] === 'm') ctrl.move((e as PointerEvent).clientX, (e as PointerEvent).clientY, (e as PointerEvent).altKey);
      else if (e.type === 'blur') { const st = ctrl.getState(); if (st.drag.phase !== 'idle' || st.activeSeam >= 0) ctrl.cancel(); }
      else if (e.type[0] === 'k') {
        const k = e as KeyboardEvent;
        if ((k.key === 'Escape' && ctrl.cancel()) || ((k.metaKey || k.ctrlKey) && !k.shiftKey && /^z$/i.test(k.key) && !/INPUT|TEXTAREA/.test((k.target as HTMLElement)?.tagName!) && ctrl.undo())) k.preventDefault();
      } else ctrl.up();
    });
    return () => { off(); ctrl.destroy(); };
  }, [ctrl]);
  return ctrl;
}

export const useSplitState = (c?: SplitController): SplitWorkspaceState => {
  const ctrl = useCtrl(c);
  return useSyncExternalStore(ctrl.subscribe, ctrl.getState, ctrl.getState);
};

export function useSplitSelector<T>(selector: (s: SplitWorkspaceState) => T, c?: SplitController): T {
  const ctrl = useCtrl(c), sel = useRef(selector), prev = useRef<T | undefined>(undefined), init = useRef(false);
  sel.current = selector;
  const get = () => {
    const next = sel.current(ctrl.getState());
    return init.current && Object.is(prev.current, next) ? (prev.current as T) : ((init.current = true), (prev.current = next));
  };
  return useSyncExternalStore(ctrl.subscribe, get, get);
}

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
    getExternalId ? getExternalId(e) : e.dataTransfer.getData(MIME) || e.dataTransfer.getData('text/plain') || null;

  const onDragOver = (e: RDragEvent<HTMLDivElement>) => {
    const id = extId.current ?? resolveExt(e) ?? (e.dataTransfer.types.includes(MIME) ? '__ext__' : null);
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
    const realId = resolveExt(e), curHit = ctrl.getState().drag.hit, prev = extId.current;
    extId.current = null;
    if (onExternalDrop) { ctrl.cancel(); onExternalDrop(e, curHit); return; }
    if (realId && prev === '__ext__') { ctrl.cancel(); ctrl.addPane(realId, { target: curHit?.targetId ?? null, side: curHit?.side ?? 'right' }); }
    else ctrl.up();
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
          style: box(s.hole, { borderRadius: 10, background: ink(tabHover ? 0.045 : 0.035), border: tabHover ? `2px solid ${ink(0.28)}` : `1.5px dashed ${ink(0.16)}`, opacity: s.holeOpacity, zIndex: tabHover ? 25 : 0, pointerEvents: 'none' }),
        }),
        s.panes.map((p) =>
          h(
            SplitPane,
            { key: p.id, pane: p, gap: s.gap, focused: !p.exiting && (p.id === s.focusedId || p.tabs.includes(s.focusedId)) },
            renderPane(
              p,
              { onPointerDown: onDown((x, y) => ctrl.down('pane', p.id, x, y)), style: TOUCH_NONE },
              { tabHandleProps: (tabId: string) => ({ onPointerDown: onDown((x, y, e) => { e.stopPropagation(); ctrl.down('tab', tabId, x, y, rectOf(e.currentTarget)); }), style: TOUCH_NONE }) },
            ),
          ),
        ),
        renderSeams(s.seams, s.activeSeam, (i, x, y) => ctrl.down('seam', i, x, y), ctrl.resetSeam, ctrl.nudgeSeam),
      ),
      fl && renderMorphCard && d.id !== '__ext__' && !(d.kind === 'tab' && d.phase === 'lifted' && !d.unsplit) && h(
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
  const ctrl = useCtrl();
  const v = useSplitSelector((s) => {
    const d = s.drag, hm = d.id === id && active(d.phase) ? (d.phase === 'out' ? 2 : 1) : 0;
    return (Math.round(s.rowShift[id] || 0) + 50000) * 8 + hm + (d.phase === 'lifted' ? 4 : 0);
  }, ctrl);
  const dy = Math.floor(v / 8) - 50000, hm = v & 3;
  return h(
    'div',
    {
      ref: (el: HTMLDivElement | null) => ctrl.setRect(id, el && rectOf(el)),
      'data-sm-row': id,
      className,
      onPointerDown: onDown((x, y, e) => ctrl.down('row', id, x, y, rectOf(e.currentTarget))),
      style: { opacity: hm === 2 ? 0.34 : hm ? 0 : 1, transform: dy ? tr(0, dy) : undefined, transition: v & 4 ? 'transform 200ms cubic-bezier(0.23,1,0.32,1)' : undefined, touchAction: 'none', ...style },
    },
    children,
  );
}

export function SplitPane({ pane: p, gap = 0, focused = false, children }: { pane: PaneRenderState; gap?: number; focused?: boolean; children?: ReactNode }) {
  const l = p.landing, ex = p.exiting, a = l ? max(gap, 0.4) : gap, fade = 1 - p.opacity;
  const rad = ex ? 10 * fade : 10 * a;
  const shadow = ex
    ? `0 0 0 1px ${ink(0.06 * p.opacity)}`
    : a > 0.01
      ? sh(l ? a : 0.25 * a, 0.08 * (l ? 1 : a))
      : p.moving
        ? `0 0 24px ${ink(0.06)},0 0 0 1px ${ink(0.08)}`
        : undefined;
  const z = ex ? 0 : l ? 30 : focused ? 3 : 2;
  const st = card(p, rad, shadow, z, p.scale);
  if (p.opacity < 0.999) st.opacity = p.opacity;
  if (ex) { st.pointerEvents = 'none'; if (fade > 0.04) st.filter = `blur(${(fade * 2).toFixed(2)}px)`; }
  return h(
    'div',
    { 'data-sm-pane': p.id, 'data-sm-exiting': ex ? '' : undefined, style: st },
    h('div', { style: { width: p.moving || gap > 0.002 ? p.bodyW : '100%', height: '100%' } }, children),
  );
}

export const SplitMiniMap = memo(function SplitMiniMap({ tree, focusedId, width = 20, height = 14, className, style }: { tree: SplitTree; focusedId?: string; width?: number; height?: number; className?: string; style?: CSSProperties }) {
  const rs = solveMiniMap(tree, width, height, focusedId);
  return rs.length < 2 ? null : h(
    'svg',
    { width, height, className, style },
    rs.map((r) => h('rect', { key: r.id, x: r.x, y: r.y, width: r.w, height: r.h, rx: 1.5, fill: ink(r.focused ? 0.78 : 0.22) })),
  );
});
