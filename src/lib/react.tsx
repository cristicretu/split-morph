import {
  createContext,
  createElement as h,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type DragEvent as RDragEvent,
  type PointerEvent as RPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { box, ink, onDown, rectOf, renderSeams, SplitGroup, SplitPanel, tr, useBox, winBind, type SplitGroupProps, type SplitPanelProps } from './group';
import { abs, max } from './springs';
import { createSplitController, type SplitController } from './store';
import { listOpenItems, solveMiniMap } from './tree';
import type { DropHit, PaneRenderState, Rect, SplitControllerOptions, SplitTree, SplitWorkspaceState } from './types';

export { SplitGroup, SplitPanel, type SplitGroupProps, type SplitPanelProps };

const Ctx = createContext<SplitController | null>(null);
const MIME = 'text/split-morph';
const TOUCH_NONE: CSSProperties = { touchAction: 'none' };
const HIDDEN_TAB: CSSProperties = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', overflow: 'hidden', contentVisibility: 'hidden', contain: 'strict', visibility: 'hidden', pointerEvents: 'none', zIndex: -1 };
const FULL_INNER: CSSProperties = { width: '100%', height: '100%', overflow: 'hidden' };
const SR_ONLY: CSSProperties = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 };
const useCtrl = (c?: SplitController) => c ?? useContext(Ctx)!;
const active = (p: string) => p !== 'idle' && p !== 'press';
const sh = (k: number, ba = 0.08) => `0 ${14 * k}px ${34 * k}px ${ink(0.18 * k)},0 0 0 1px ${ink(ba)}`;
const card = (r: Rect, rad: number, shadow: string | undefined, z: number, s?: number, noPtr?: boolean) =>
  box(r, { borderRadius: rad, boxShadow: shadow, zIndex: z, background: '#fff', pointerEvents: noPtr ? 'none' : undefined }, s);
const isEditable = (el: HTMLElement | null) => !!(el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable));

// Per-controller active pointerId & workspace DOM scope (prevents multi-touch & multi-workspace collisions)
const activePtr = new WeakMap<SplitController, number>();
const wsRoots = new WeakMap<SplitController, HTMLElement>();
const mountedCtrls = new Set<SplitController>();
let lastActiveCtrl: SplitController | null = null;

function ownsKeyEvent(ctrl: SplitController, target: EventTarget | null): boolean {
  const st = ctrl.getState();
  if (st.drag.phase !== 'idle' || st.activeSeam >= 0) return true;
  const root = wsRoots.get(ctrl);
  if (root && target instanceof Node && root.contains(target)) return true;
  const isDocLevel = !target || target === document.body || target === document.documentElement || target === window;
  if (!isDocLevel) return false;
  return mountedCtrls.size <= 1 || lastActiveCtrl === ctrl;
}

export function useSplitWorkspace(options: SplitControllerOptions): SplitController {
  const ref = useRef<SplitController | null>(null);
  const ctrl = (ref.current ??= createSplitController(options));
  useEffect(() => {
    mountedCtrls.add(ctrl);
    if (!lastActiveCtrl) lastActiveCtrl = ctrl;
    ctrl.hydrate();
    const off = winBind('pointermove pointerup pointercancel blur keydown', (e) => {
      if (e.type === 'blur') {
        activePtr.delete(ctrl);
        const st = ctrl.getState();
        if (st.drag.phase !== 'idle' || st.activeSeam >= 0) ctrl.cancel();
      } else if (e.type[0] === 'k') {
        const k = e as KeyboardEvent;
        if (k.defaultPrevented || !ownsKeyEvent(ctrl, k.target)) return;
        if ((k.key === 'Escape' && ctrl.cancel()) || ((k.metaKey || k.ctrlKey) && !k.shiftKey && /^z$/i.test(k.key) && !isEditable(k.target as HTMLElement | null) && ctrl.undo())) k.preventDefault();
      } else {
        const pe = e as PointerEvent, pid = activePtr.get(ctrl);
        if (pid !== undefined && pe.pointerId !== pid) return;
        if (e.type[7] === 'm') ctrl.move(pe.clientX, pe.clientY, pe.altKey);
        else { activePtr.delete(ctrl); ctrl.up(); }
      }
    });
    return () => {
      off(); activePtr.delete(ctrl); mountedCtrls.delete(ctrl);
      if (lastActiveCtrl === ctrl) lastActiveCtrl = null;
      ctrl.destroy();
    };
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

export interface TabRenderContext {
  active: boolean;
  pane: PaneRenderState | null;
  floating?: boolean;
}

export interface SplitWorkspaceProps {
  controller: SplitController;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  headerHeight?: number;
  containTabs?: boolean;
  renderPane?: (pane: PaneRenderState, handleProps: PaneHandleProps, helpers: PaneHelpers) => ReactNode;
  renderTab?: (id: string, ctx: TabRenderContext) => ReactNode;
  renderMorphCard?: (id: string, state: SplitWorkspaceState) => ReactNode;
  getExternalId?: (e: RDragEvent<HTMLDivElement>) => string | null;
  onExternalDrop?: (e: RDragEvent<HTMLDivElement>, hit: DropHit | null) => void;
}

type ScrollBucket = Map<string, [number, number]>;

// Flat zero-remount tab host with multi-scroller & async-height scroll restoration
const SplitTabSlot = memo(function SplitTabSlot({
  id, pane, floatRect, focused, gap, headerHeight, shield, containTabs, scrollMem, onFocus, children,
}: {
  id: string;
  pane: PaneRenderState | null;
  floatRect: Rect | null;
  focused: boolean;
  gap: number;
  headerHeight: number;
  shield: boolean;
  containTabs: boolean;
  scrollMem: Map<string, ScrollBucket>;
  onFocus: (id: string) => void;
  children?: ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const restoringRef = useRef(false);
  const getScrollers = (): Array<[string, HTMLElement]> => {
    const el = hostRef.current;
    if (!el) return [];
    const found = el.querySelectorAll<HTMLElement>('[data-sm-scroll]');
    if (!found.length) return [['', el]];
    const out: Array<[string, HTMLElement]> = [];
    found.forEach((n, idx) => out.push([n.getAttribute('data-sm-scroll') || String(idx), n]));
    return out;
  };
  const saveScroll = () => {
    if (restoringRef.current) return;
    const scs = getScrollers();
    if (!scs.length) return;
    let bucket = scrollMem.get(id);
    for (let i = 0; i < scs.length; i++) {
      const [k, sc] = scs[i];
      if (sc.scrollTop || sc.scrollLeft || bucket?.has(k)) {
        if (!bucket) scrollMem.set(id, (bucket = new Map()));
        bucket.set(k, [sc.scrollLeft, sc.scrollTop]);
      }
    }
  };

  const isVis = (!!pane && !pane.exiting && !pane.folded) || !!floatRect;

  // Restore saved multi-scroller positions immediately + wait asynchronously via ResizeObserver & MutationObserver for async PDF/log viewers
  useLayoutEffect(() => {
    const bucket = scrollMem.get(id);
    if (!isVis || !bucket || !bucket.size) return saveScroll;
    let userMoved = false, done = false;
    restoringRef.current = true;
    const el = hostRef.current;
    const finish = () => {
      if (done) return;
      done = true; restoringRef.current = false;
      ro?.disconnect(); mo?.disconnect();
    };
    const apply = () => {
      if (userMoved || done) return;
      let allReady = true;
      for (const [k, sc] of getScrollers()) {
        const saved = bucket.get(k);
        if (!saved) continue;
        if (sc.scrollLeft !== saved[0] || sc.scrollTop !== saved[1]) { sc.scrollLeft = saved[0]; sc.scrollTop = saved[1]; }
        if ((saved[1] > 0 && abs(sc.scrollTop - saved[1]) > 2) || (saved[0] > 0 && abs(sc.scrollLeft - saved[0]) > 2)) allReady = false;
      }
      if (allReady) finish();
    };
    let ro: ResizeObserver | null = null;
    let mo: MutationObserver | null = null;
    apply();
    const rafId = !done ? globalThis.requestAnimationFrame?.(apply) : 0;
    const stopUser = () => { userMoved = true; finish(); };
    if (el && !done) {
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(apply);
        for (const [, sc] of getScrollers()) { ro.observe(sc); if (sc.firstElementChild) ro.observe(sc.firstElementChild); }
      }
      if (typeof MutationObserver !== 'undefined') {
        mo = new MutationObserver(apply);
        mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
      }
    }
    const timer = !done ? setTimeout(finish, 3000) : 0;
    if (el) {
      el.addEventListener('wheel', stopUser, { passive: true });
      el.addEventListener('pointerdown', stopUser, { passive: true });
      el.addEventListener('touchstart', stopUser, { passive: true });
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (timer) clearTimeout(timer);
      ro?.disconnect(); mo?.disconnect();
      if (el) {
        el.removeEventListener('wheel', stopUser);
        el.removeEventListener('pointerdown', stopUser);
        el.removeEventListener('touchstart', stopUser);
      }
      const wasRestoring = restoringRef.current;
      restoringRef.current = false;
      if (!wasRestoring) saveScroll();
    };
  }, [id, isVis]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    el.addEventListener('scroll', saveScroll, { capture: true, passive: true });
    return () => el.removeEventListener('scroll', saveScroll, { capture: true });
  }, [id]);

  // Identical 2-div DOM depth across active/floating/hidden prevents React unmount/remount
  let st: CSSProperties = HIDDEN_TAB;
  let innerSt: CSSProperties = FULL_INNER;
  if (floatRect) {
    st = {
      position: 'absolute', left: 0, top: 0,
      width: floatRect.w, height: max(0, floatRect.h - headerHeight),
      transform: tr(floatRect.x, floatRect.y + headerHeight),
      transformOrigin: '0 0', overflow: 'hidden', borderBottomLeftRadius: 10, borderBottomRightRadius: 10,
      zIndex: focused ? 61 : 51,
      contain: containTabs ? 'layout style paint' : undefined,
      pointerEvents: shield ? 'none' : undefined,
    };
  } else if (pane && !pane.folded) {
    const l = pane.landing, ex = pane.exiting, a = l ? max(gap, 0.4) : gap, fade = 1 - pane.opacity;
    const rad = ex ? 10 * fade : 10 * a;
    const z = ex ? 0 : l ? 30 : focused ? 3 : 2;
    st = {
      position: 'absolute', left: 0, top: 0,
      width: pane.w, height: max(0, pane.h - headerHeight),
      transform: tr(pane.x, pane.y + headerHeight * pane.scale, pane.scale),
      transformOrigin: '0 0', overflow: 'hidden',
      borderBottomLeftRadius: rad, borderBottomRightRadius: rad,
      zIndex: z,
      contain: containTabs ? 'layout style paint' : undefined,
      pointerEvents: ex || shield ? 'none' : undefined,
      opacity: pane.opacity < 0.999 ? pane.opacity : undefined,
      filter: ex && fade > 0.04 ? `blur(${(fade * 2).toFixed(2)}px)` : undefined,
    };
    if (pane.moving || gap > 0.002) innerSt = { width: pane.bodyW, height: max(0, pane.bodyH - headerHeight) || '100%', overflow: 'hidden' };
  }

  return h(
    'div',
    {
      ref: hostRef,
      'data-sm-tab-slot': id,
      'data-sm-hidden': (!pane || pane.folded) && !floatRect ? '' : undefined,
      onPointerDownCapture: isVis ? () => onFocus(id) : undefined,
      style: st,
    },
    h('div', { style: innerSt }, children),
  );
});

export function SplitWorkspace({
  controller: ctrl, className, style, children, headerHeight = 36, containTabs = true, renderPane, renderTab, renderMorphCard, getExternalId, onExternalDrop,
}: SplitWorkspaceProps): ReactElement {
  const s = useSplitState(ctrl), { drag: d } = s;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useBox((r) => ctrl.setRect('ws', r)), extId = useRef<string | null>(null);
  const scrollMem = useRef(new Map<string, ScrollBucket>()).current;
  const floatGrab = useRef<{ id: string; sx: number; sy: number; r: Rect } | null>(null);
  const fl = active(d.phase), shield = fl || s.activeSeam >= 0, m = d.morph, tabHover = d.hit?.side === 'tab';
  const resolveExt = (e: RDragEvent<HTMLDivElement>) =>
    getExternalId ? getExternalId(e) : e.dataTransfer.getData(MIME) || e.dataTransfer.getData('text/plain') || null;

  useEffect(() => {
    const el = rootRef.current;
    if (el) wsRoots.set(ctrl, el);
    return () => { wsRoots.delete(ctrl); };
  }, [ctrl]);

  // Prune scrollMem entries for permanently deleted items (zero memory leak!)
  useEffect(() => {
    if (!scrollMem.size) return;
    const alive = new Set(s.items);
    for (const id of listOpenItems(s.tree)) alive.add(id);
    for (const fid in s.floating) alive.add(fid);
    for (const k of scrollMem.keys()) if (!alive.has(k)) scrollMem.delete(k);
  }, [s.items, s.tree, s.floating]);

  // Floating overlay drag movement
  useEffect(() => winBind('pointermove pointerup pointercancel', (e) => {
    const g = floatGrab.current;
    if (!g) return;
    if (e.type[7] !== 'm') { floatGrab.current = null; return; }
    const pe = e as PointerEvent;
    ctrl.moveFloat(g.id, { x: g.r.x + (pe.clientX - g.sx), y: g.r.y + (pe.clientY - g.sy), w: g.r.w, h: g.r.h });
  }), [ctrl]);

  const onDragOver = (e: RDragEvent<HTMLDivElement>) => {
    const id = extId.current ?? resolveExt(e) ?? (e.dataTransfer.types.includes(MIME) ? '__ext__' : null);
    if (!id) return;
    e.preventDefault();
    if (!extId.current) { if (wsRef.current) ctrl.setRect('ws', rectOf(wsRef.current)); extId.current = id; ctrl.dragExternal(id, e.clientX, e.clientY); }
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
    if (realId && prev === '__ext__') { ctrl.cancel(); ctrl.addPane(realId, { target: curHit?.targetId ?? null, side: curHit?.side ?? 'right', index: curHit?.tabIndex }); }
    else ctrl.up();
  };

  const activePaneByTab = renderTab ? new Map<string, PaneRenderState>() : null;
  if (activePaneByTab) {
    for (let i = 0; i < s.panes.length; i++) {
      const p = s.panes[i];
      if (!activePaneByTab.has(p.activeTab) || !p.exiting) activePaneByTab.set(p.activeTab, p);
    }
  }

  // Convert viewport cardRect to root-local coordinates so transformed ancestors & Shadow DOM never offset the card
  const localCardRect = (): Rect => {
    const el = rootRef.current;
    if (!el) return d.cardRect;
    const rr = el.getBoundingClientRect();
    const sx = el.offsetWidth ? rr.width / el.offsetWidth : 1;
    const sy = el.offsetHeight ? rr.height / el.offsetHeight : 1;
    return { x: (d.cardRect.x - rr.left) / sx, y: (d.cardRect.y - rr.top) / sy, w: d.cardRect.w / sx, h: d.cardRect.h / sy };
  };

  const floatIds = Object.keys(s.floating);

  return h(
    Ctx.Provider,
    { value: ctrl },
    h(
      'div',
      {
        ref: rootRef,
        className,
        dir: s.rtl ? 'rtl' : undefined,
        onPointerDownCapture: () => { lastActiveCtrl = ctrl; if (wsRef.current) ctrl.setRect('ws', rectOf(wsRef.current)); },
        onFocusCapture: () => { lastActiveCtrl = ctrl; },
        style: { position: 'relative', display: 'flex', userSelect: shield ? 'none' : undefined, cursor: fl ? 'grabbing' : undefined, ...style },
      },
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
            { key: p.id, pane: p, gap: s.gap, shield, focused: !p.exiting && (p.id === s.focusedId || p.tabs.includes(s.focusedId)) },
            renderPane(
              p,
              { onPointerDown: onDown((x, y, e) => { activePtr.set(ctrl, e.pointerId); ctrl.down('pane', p.id, x, y); }), style: TOUCH_NONE },
              { tabHandleProps: (tabId: string) => ({ onPointerDown: onDown((x, y, e) => { e.stopPropagation(); activePtr.set(ctrl, e.pointerId); ctrl.down('tab', tabId, x, y, rectOf(e.currentTarget)); }), style: TOUCH_NONE }) },
            ),
          ),
        ),
        floatIds.map((fid) => {
          const r = s.floating[fid], foc = s.focusedId === fid;
          const fp: PaneRenderState = { id: fid, tabs: [fid], activeTab: fid, x: r.x, y: r.y, w: r.w, h: r.h, scale: 1, opacity: 1, bodyW: r.w, bodyH: r.h, moving: false, landing: false, exiting: false, maximized: false, folded: false, resizing: false };
          return h(
            'div',
            { key: `float:${fid}`, 'data-sm-float': fid, style: card(r, 10, sh(0.65, 0.12), foc ? 60 : 50) },
            renderPane(
              fp,
              { onPointerDown: onDown((x, y) => { ctrl.select(fid); floatGrab.current = { id: fid, sx: x, sy: y, r }; }), style: TOUCH_NONE },
              { tabHandleProps: () => ({ onPointerDown: onDown((x, y, e) => { e.stopPropagation(); ctrl.select(fid); floatGrab.current = { id: fid, sx: x, sy: y, r }; }), style: TOUCH_NONE }) },
            ),
          );
        }),
        renderTab && s.mountedTabs.map((tabId) => {
          const pane = activePaneByTab!.get(tabId) ?? null;
          const floatRect = s.floating[tabId] ?? null;
          const focused = floatRect ? s.focusedId === tabId : !!pane && !pane.exiting && (pane.id === s.focusedId || pane.tabs.includes(s.focusedId));
          return h(
            SplitTabSlot,
            { key: tabId, id: tabId, pane, floatRect, focused, gap: s.gap, headerHeight, shield, containTabs, scrollMem, onFocus: ctrl.select },
            renderTab(tabId, { active: (!!pane && !pane.exiting) || !!floatRect, pane, floating: !!floatRect }),
          );
        }),
        renderSeams(s.seams, s.activeSeam, (i, x, y, ptrId) => { activePtr.set(ctrl, ptrId); ctrl.down('seam', i, x, y); }, ctrl.resetSeam, ctrl.nudgeSeam, s.rtl),
      ),
      fl && renderMorphCard && d.id !== '__ext__' && !(d.kind === 'tab' && d.phase === 'lifted' && !d.unsplit) && h(
        'div',
        { 'data-sm-card': '', style: card(localCardRect(), 8 + 4 * m, sh(0.45 + 0.55 * m, 0.08 + 0.04 * m), 9999, undefined, true) },
        renderMorphCard(d.id!, s),
      ),
      h('div', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', style: SR_ONLY }, s.announcement),
    ),
  );
}

export function SplitSidebar({ className, style, children }: { className?: string; style?: CSSProperties; children: ReactNode }): ReactElement {
  const ctrl = useCtrl();
  const elRef = useRef<HTMLDivElement | null>(null);
  const syncAll = () => {
    const el = elRef.current;
    if (!el) return;
    ctrl.setRect('sb', rectOf(el));
    el.querySelectorAll<HTMLElement>('[data-sm-row]').forEach((row) => {
      const id = row.getAttribute('data-sm-row');
      if (id) ctrl.setRect(id, rectOf(row));
    });
  };
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const ro = new ResizeObserver(syncAll);
    syncAll(); ro.observe(el);
    return () => { ro.disconnect(); ctrl.setRect('sb', null); };
  }, [ctrl]);
  return h('div', { ref: elRef, onScroll: syncAll, onPointerDownCapture: syncAll, className, style }, children);
}

export function SplitSidebarRow({ id, className, style, children }: { id: string; className?: string; style?: CSSProperties; children: ReactNode }): ReactElement {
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
      onPointerDown: onDown((x, y, e) => { activePtr.set(ctrl, e.pointerId); ctrl.down('row', id, x, y, rectOf(e.currentTarget)); }),
      style: { opacity: hm === 2 ? 0.34 : hm ? 0 : 1, transform: dy ? tr(0, dy) : undefined, transition: v & 4 ? 'transform 200ms cubic-bezier(0.23,1,0.32,1)' : undefined, touchAction: 'none', ...style },
    },
    children,
  );
}

export function SplitPane({ pane: p, gap = 0, focused = false, shield = false, children }: { pane: PaneRenderState; gap?: number; focused?: boolean; shield?: boolean; children?: ReactNode }): ReactElement {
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
  else if (shield) st.pointerEvents = 'none';
  return h(
    'div',
    { 'data-sm-pane': p.id, 'data-sm-exiting': ex ? '' : undefined, 'data-sm-folded': p.folded ? '' : undefined, style: st },
    h('div', { style: { width: p.moving || gap > 0.002 ? (p.bodyW || '100%') : '100%', height: p.moving || gap > 0.002 ? (p.bodyH || '100%') : '100%' } }, children),
  );
}

export const SplitMiniMap = memo(function SplitMiniMap({ tree, focusedId, width = 20, height = 14, className, style }: { tree: SplitTree; focusedId?: string; width?: number; height?: number; className?: string; style?: CSSProperties }): ReactElement | null {
  const rs = solveMiniMap(tree, width, height, focusedId);
  return rs.length < 2 ? null : h(
    'svg',
    { width, height, className, style },
    rs.map((r) => h('rect', { key: r.id, x: r.x, y: r.y, width: r.w, height: r.h, rx: 1.5, fill: ink(r.focused ? 0.78 : 0.22) })),
  );
});
