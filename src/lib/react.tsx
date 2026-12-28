import { createContext, createElement as h, useContext, useEffect, useRef, useSyncExternalStore, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { max } from './springs';
import { createSplitController, type SplitController } from './store';
import { solveMiniMap } from './tree';
import type { PaneRenderState, Rect, SplitControllerOptions, SplitTree, SplitWorkspaceState } from './types';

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

function useBox(ctrl: SplitController, key: 'ws' | 'sb') {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const upd = () => ctrl.setRect(key, rectOf(el));
    const ro = new ResizeObserver(upd);
    upd(); ro.observe(el);
    return () => ro.disconnect();
  }, [ctrl, key]);
  return ref;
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

export interface SplitWorkspaceProps {
  controller: SplitController;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  renderPane?: (pane: PaneRenderState, handleProps: { onPointerDown: (e: RPointerEvent<HTMLDivElement>) => void }) => ReactNode;
  renderMorphCard?: (id: string, state: SplitWorkspaceState) => ReactNode;
}

export function SplitWorkspace({ controller: ctrl, className, style, children, renderPane, renderMorphCard }: SplitWorkspaceProps) {
  const s = useSplitState(ctrl), { drag: d } = s, wsRef = useBox(ctrl, 'ws');
  const fl = active(d.phase), m = d.morph;
  return h(
    Ctx.Provider,
    { value: ctrl },
    h(
      'div',
      { className, style: { position: 'relative', display: 'flex', userSelect: fl || s.activeSeam >= 0 ? 'none' : undefined, cursor: fl ? 'grabbing' : undefined, ...style } },
      children,
      renderPane && h(
        'div',
        { ref: wsRef, style: { position: 'relative', flex: 1, overflow: 'hidden' } },
        s.hole && h('div', { 'data-sm-hole': '', style: box(s.hole, { borderRadius: 10, background: ink(0.035), border: `1.5px dashed ${ink(0.16)}`, opacity: s.gap, pointerEvents: 'none' }) }),
        s.panes.map((p) =>
          h(
            SplitPane,
            { key: p.id, pane: p, gap: s.gap, focused: p.id === s.focusedId },
            renderPane(p, { onPointerDown: onDown((x, y) => ctrl.down('pane', p.id, x, y)) }),
          ),
        ),
        s.seams.map((sm, i) => {
          const row = sm.dir === 'row', len = sm.b - sm.a;
          return h(
            'div',
            {
              key: i,
              'data-sm-seam': i,
              onPointerDown: onDown((x, y) => ctrl.down('seam', i, x, y)),
              style: box({ x: row ? sm.pos - 4 : sm.a, y: row ? sm.a : sm.pos - 4, w: row ? 9 : len, h: row ? len : 9 }, { cursor: row ? 'col-resize' : 'row-resize', zIndex: 20 }),
            },
            h('div', { style: { position: 'absolute', inset: row ? '0 4px' : '4px 0', background: ink(s.activeSeam === i ? 0.35 : 0.08) } }),
          );
        }),
      ),
      fl && renderMorphCard && h(
        'div',
        { 'data-sm-card': '', style: card(d.cardRect, 8 + 4 * m, sh(0.45 + 0.55 * m, 0.08 + 0.04 * m), 9999, undefined, true) },
        renderMorphCard(d.id!, s),
      ),
    ),
  );
}

export const SplitSidebar = ({ className, style, children }: { className?: string; style?: CSSProperties; children: ReactNode }) =>
  h('div', { ref: useBox(useCtrl(), 'sb'), className, style }, children);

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
      style: { opacity: held ? (d.phase === 'out' ? 0.34 : 0) : 1, transform: dy ? tr(0, dy) : undefined, transition: d.phase === 'lifted' ? '.18s' : undefined, ...style },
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
