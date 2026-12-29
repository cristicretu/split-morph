import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  adaptFixedResize,
  addTabToPane,
  createAim,
  createBranch,
  createLeaf,
  createSplitController,
  createSpring,
  hitTestDropTarget,
  insertPane,
  listOpenItems,
  listPanes,
  removePane,
  reorderTab,
  resetDivider,
  resizeDivider,
  resizeDividerWithSnap,
  resourceIdOf,
  setActiveTab,
  solveMiniMap,
  solveTree,
  SPLIT_GAP,
  SPLIT_STEP_BACK,
  stepSpring,
  tidyTree,
  type Rect,
  type SplitTree,
} from '../core';

function assertLayoutInvariants(tree: SplitTree, w: number, h: number) {
  const layout = solveTree(tree, w, h);
  const panes = listPanes(tree);
  expect(layout.panes).toEqual(panes);

  let area = 0;
  const rects: Rect[] = [];
  for (const id of panes) {
    const r = layout.rects[id];
    expect(r).toBeDefined();
    expect(r.w).toBeGreaterThan(0);
    expect(r.h).toBeGreaterThan(0);
    expect(r.x).toBeGreaterThanOrEqual(-1e-6);
    expect(r.y).toBeGreaterThanOrEqual(-1e-6);
    expect(r.x + r.w).toBeLessThanOrEqual(w + 1e-6);
    expect(r.y + r.h).toBeLessThanOrEqual(h + 1e-6);
    area += r.w * r.h;
    rects.push(r);
  }
  expect(area).toBeCloseTo(w * h, 4);

  // Pairwise non-overlap
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 1e-5 && oy > 1e-5) {
        throw new Error(`Overlap detected between pane ${i} and ${j}: ${ox}x${oy}`);
      }
    }
  }
}

function advance(ctrl: ReturnType<typeof createSplitController>, steps = 60, dt = 1 / 60) {
  for (let i = 0; i < steps; i++) ctrl.step(dt);
}

describe('split tree solver & invariants', () => {
  it('flattens same-direction branches and unwraps single-child branches in tidyTree', () => {
    const messy = createBranch('row', [
      createLeaf('a', 1),
      createBranch('row', [createLeaf('b', 1), createLeaf('c', 3)], 2),
      createBranch('col', [createLeaf('d', 5)], 1),
    ]);
    const clean = tidyTree(messy)!;
    expect('dir' in clean && clean.dir).toBe('row');
    expect(listPanes(clean)).toEqual(['a', 'b', 'c', 'd']);
    assertLayoutInvariants(clean, 1000, 600);
    const { rects } = solveTree(clean, 1000, 600);
    // weights: a=1, b=0.5, c=1.5, d=1 (total 4)
    expect(rects.a.w).toBeCloseTo(250, 3);
    expect(rects.b.w).toBeCloseTo(125, 3);
    expect(rects.c.w).toBeCloseTo(375, 3);
    expect(rects.d.w).toBeCloseTo(250, 3);
  });

  it('conserves exact area with zero overlap across 1..6 nested panes', () => {
    let tree: SplitTree = createLeaf('p1');
    assertLayoutInvariants(tree, 1200, 800);

    tree = insertPane(tree, 'p1', 'p2', 'right');
    assertLayoutInvariants(tree, 1200, 800);

    tree = insertPane(tree, 'p2', 'p3', 'bottom');
    assertLayoutInvariants(tree, 1200, 800);

    tree = insertPane(tree, 'p1', 'p4', 'top');
    assertLayoutInvariants(tree, 1200, 800);

    tree = insertPane(tree, 'p3', 'p5', 'left');
    assertLayoutInvariants(tree, 1200, 800);

    tree = insertPane(tree, null, 'p6', 'right');
    expect(listPanes(tree)).toHaveLength(6);
    assertLayoutInvariants(tree, 1200, 800);

    // Remove back down to 1 pane cleanly
    for (const id of ['p4', 'p5', 'p3', 'p6', 'p2']) {
      tree = removePane(tree, id);
      assertLayoutInvariants(tree, 1200, 800);
    }
    expect(listPanes(tree)).toEqual(['p1']);
    expect(removePane(tree, 'p1')).toBeNull();
  });

  it('generates mini-map geometry matching solved layout', () => {
    const t = insertPane(insertPane(createLeaf('a'), 'a', 'b', 'right'), 'b', 'c', 'bottom');
    const mini = solveMiniMap(t, 20, 14, 'b');
    expect(mini).toHaveLength(3);
    expect(mini.find((m) => m.id === 'b')?.focused).toBe(true);
    expect(mini.find((m) => m.id === 'a')?.focused).toBe(false);
    // a occupies left half (~10px), b & c occupy right half stacked vertically
    expect(mini.find((m) => m.id === 'a')!.x).toBeLessThan(mini.find((m) => m.id === 'b')!.x);
    expect(mini.find((m) => m.id === 'b')!.y).toBeLessThan(mini.find((m) => m.id === 'c')!.y);
  });
});

describe('directional drop-target solver', () => {
  it('resolves left/right/top/bottom splits on a single pane', () => {
    const base = createLeaf('a');
    const aim = createAim(base, 'b', 1000, 600);
    expect(hitTestDropTarget(aim, 800, 300).side).toBe('right');
    expect(hitTestDropTarget(aim, 200, 300).side).toBe('left');
    expect(hitTestDropTarget(aim, 500, 60).side).toBe('top');
    expect(hitTestDropTarget(aim, 500, 540).side).toBe('bottom');
  });

  it('requires arming before outer 16px edge band triggers and supports center swap', () => {
    const two = insertPane(createLeaf('a'), 'a', 'b', 'right');
    const aim = createAim(two, 'c', 1000, 600);

    // Before crossing >= 16px inside, outer edge band is NOT armed
    const unarmed = hitTestDropTarget(aim, 5, 300);
    expect(aim.armed).toBe(false);
    expect(unarmed.side).toBe('left');

    // Move inside to arm outer edge band, then hit bottom outer 16px band
    hitTestDropTarget(aim, 500, 300);
    expect(aim.armed).toBe(true);
    const outerBottom = hitTestDropTarget(aim, 500, 592);
    expect(outerBottom.side).toBe('bottom');
    const solved = solveTree(outerBottom.tree, 1000, 600);
    // c should span full width along bottom
    expect(solved.rects.c.w).toBeCloseTo(1000, 3);

    // Hovering center of pane b swaps c into b's slot
    const centerSwap = hitTestDropTarget(aim, 750, 300);
    expect(centerSwap.side).toBe('center');
    expect(listPanes(centerSwap.tree)).toEqual(['a', 'c']);
  });

  it('returns home when hovering dragged pane own slot and swaps when at maxPanes cap', () => {
    const two = insertPane(createLeaf('a'), 'a', 'b', 'right');
    const aimA = createAim(two, 'a', 1000, 600);
    expect(hitTestDropTarget(aimA, 200, 300).home).toBe(true);

    // At maxPanes = 2, dragging c over a swaps instead of creating a 3rd pane
    const aimC = createAim(two, 'c', 1000, 600);
    const capped = hitTestDropTarget(aimC, 120, 300, 2);
    expect(capped.side).toBe('center');
    expect(listPanes(capped.tree)).toHaveLength(2);
  });
});

describe('live divider resizing', () => {
  it('snaps magnetically to 1/2, 1/3, 2/3 unless fine=true and respects min pane size', () => {
    const two = insertPane(createLeaf('a'), 'a', 'b', 'right');
    const lay = solveTree(two, 900, 600);
    // Drag from 450 to 302 (within 4px of 1/3 = 300)
    const snapped = resizeDivider(two, lay, 0, -148, false);
    expect(solveTree(snapped, 900, 600).rects.a.w).toBeCloseTo(300, 2);

    // With fine=true, no snap
    const fine = resizeDivider(two, lay, 0, -148, true);
    expect(solveTree(fine, 900, 600).rects.a.w).toBeCloseTo(302, 2);

    // Clamping: cannot crush pane a below 140px
    const clamped = resizeDivider(two, lay, 0, -420, true);
    expect(solveTree(clamped, 900, 600).rects.a.w).toBeCloseTo(140, 2);
  });
});

describe('critically damped springs', () => {
  it('converges smoothly to target with zero overshoot', () => {
    const s = createSpring(0, 100);
    let prev = s.v;
    let active = true;
    for (let i = 0; i < 60 && active; i++) {
      active = stepSpring(s, 1 / 60, 0.05);
      expect(s.v).toBeGreaterThanOrEqual(prev - 1e-6);
      expect(s.v).toBeLessThanOrEqual(100 + 1e-6);
      prev = s.v;
    }
    expect(active).toBe(false);
    expect(s.v).toBe(100);
    expect(s.vel).toBe(0);
  });
});

describe('bidirectional sidebar <-> workspace controller lifecycle', () => {
  function makeController() {
    const ctrl = createSplitController({
      items: ['a', 'b', 'c', 'd'],
      manualClock: true,
    });
    ctrl.setRect('sb', { x: 0, y: 0, w: 240, h: 720 });
    ctrl.setRect('ws', { x: 240, y: 0, w: 960, h: 720 });
    ['a', 'b', 'c', 'd'].forEach((id, i) => {
      ctrl.setRect(id, { x: 12, y: 48 + i * 36, w: 216, h: 34 });
    });
    return ctrl;
  }

  it('respects 4px drag threshold and selects item on click', () => {
    const ctrl = makeController();
    ctrl.down('row', 'b', 80, 96, { x: 12, y: 84, w: 216, h: 34 });
    ctrl.move(82, 97); // < 4px
    expect(ctrl.getState().drag.phase).toBe('press');
    ctrl.up();
    expect(ctrl.getState().drag.phase).toBe('idle');
    expect(ctrl.getState().focusedId).toBe('b');
    expect(listPanes(ctrl.getState().tree)).toEqual(['b']);
  });

  it('reorders sidebar rows smoothly and supports undo', () => {
    const ctrl = makeController();
    ctrl.down('row', 'a', 80, 64, { x: 12, y: 48, w: 216, h: 34 });
    ctrl.move(80, 136); // drag down past b & c
    expect(ctrl.getState().drag.phase).toBe('lifted');
    expect(ctrl.getState().rowShift.b).toBeLessThan(0);
    ctrl.up();
    expect(ctrl.getState().items).toEqual(['b', 'c', 'a', 'd']);
    advance(ctrl, 60);
    expect(ctrl.getState().drag.phase).toBe('idle');

    expect(ctrl.undo()).toBe(true);
    expect(ctrl.getState().items).toEqual(['a', 'b', 'c', 'd']);
  });

  it('morphs sidebar row -> floating card -> live split pane, preserves bodyW during slide, then morphs pane back into sidebar', () => {
    const ctrl = makeController();
    const initialBodyW = ctrl.getState().panes[0].bodyW;
    expect(initialBodyW).toBe(960);

    // Drag row 'b' out across sidebar right edge into right side of workspace
    ctrl.down('row', 'b', 100, 98, { x: 12, y: 84, w: 216, h: 34 });
    ctrl.move(960, 360);
    advance(ctrl, 12);

    const mid = ctrl.getState();
    expect(mid.drag.phase).toBe('out');
    expect(mid.drag.morph).toBeGreaterThan(0.5);
    expect(mid.gap).toBeGreaterThan(0.5);
    expect(mid.hole).not.toBeNull();
    // Workspace steps back toward 0.93 and pane 'a' keeps resting bodyW while moving (zero reflow!)
    const paneA = mid.panes.find((p) => p.id === 'a')!;
    expect(paneA.scale).toBeLessThan(0.98);
    expect(paneA.scale).toBeGreaterThanOrEqual(SPLIT_STEP_BACK - 0.005);
    expect(paneA.bodyW).toBe(960);
    expect(listPanes(mid.shownTree)).toEqual(['a', 'b']);

    // Drop into 2-pane split
    ctrl.up();
    expect(listPanes(ctrl.getState().tree)).toEqual(['a', 'b']);
    advance(ctrl, 90);
    const settled = ctrl.getState();
    expect(settled.gap).toBe(0);
    expect(settled.panes.find((p) => p.id === 'a')!.scale).toBe(1);
    expect(settled.panes.find((p) => p.id === 'a')!.bodyW).toBeCloseTo(480, 1);
    expect(settled.panes.find((p) => p.id === 'b')!.w).toBeCloseTo(480, 1);

    // Bidirectional payoff: grab pane 'b' by its titlebar and drag it BACK across left edge into sidebar!
    ctrl.down('pane', 'b', 900, 20);
    ctrl.move(860, 24); // break 4px threshold inside workspace
    expect(ctrl.getState().drag.phase).toBe('out');
    ctrl.move(100, 120); // cross into sidebar (< 240 - 12)
    expect(ctrl.getState().drag.phase).toBe('lifted');
    expect(ctrl.getState().drag.unsplit).toBe(true);
    expect(listPanes(ctrl.getState().shownTree)).toEqual(['a']);

    // Release in sidebar -> unsplits cleanly and settles back to row
    ctrl.up();
    expect(listPanes(ctrl.getState().tree)).toEqual(['a']);
    advance(ctrl, 90);
    expect(ctrl.getState().drag.phase).toBe('idle');
    expect(ctrl.getState().panes[0].w).toBeCloseTo(960, 1);

    // Cmd+Z restores the 2-pane split!
    expect(ctrl.undo()).toBe(true);
    expect(listPanes(ctrl.getState().tree)).toEqual(['a', 'b']);
  });

  it('cancels cleanly on Escape during drag and during divider resize', () => {
    const ctrl = makeController();
    // Create 2-pane split
    ctrl.down('row', 'b', 100, 98, { x: 12, y: 84, w: 216, h: 34 });
    ctrl.move(960, 360);
    ctrl.up();
    advance(ctrl, 90);

    // Start dragging row 'c' into workspace, then press Escape
    ctrl.down('row', 'c', 100, 134, { x: 12, y: 120, w: 216, h: 34 });
    ctrl.move(960, 600);
    expect(listPanes(ctrl.getState().shownTree)).toEqual(['a', 'b', 'c']);
    expect(ctrl.cancel()).toBe(true);
    advance(ctrl, 90);
    expect(listPanes(ctrl.getState().tree)).toEqual(['a', 'b']);
    expect(ctrl.getState().drag.phase).toBe('idle');

    // Start resizing divider, then press Escape to restore original 50/50 split
    ctrl.down('seam', 0, 720, 300);
    ctrl.move(880, 300, true);
    expect(ctrl.getState().panes.find((p) => p.id === 'a')!.w).toBeGreaterThan(600);
    expect(ctrl.cancel()).toBe(true);
    advance(ctrl, 90);
    expect(ctrl.getState().panes.find((p) => p.id === 'a')!.w).toBeCloseTo(480, 1);
  });

  it('caps undo history at 12 and supports SPLIT_GAP constant', () => {
    expect(SPLIT_GAP).toBe(10);
    const ctrl = makeController();
    for (let i = 0; i < 16; i++) {
      ctrl.select(['a', 'b', 'c', 'd'][i % 4]);
    }
    let undos = 0;
    while (ctrl.undo()) undos++;
    expect(undos).toBeLessThanOrEqual(12);
    expect(ctrl.getState().canUndo).toBe(false);
  });
});

describe('Dockview parity: multi-tab groups, tear-off, maximize, serialization, callbacks', () => {
  function makeTabCtrl(extra: Partial<Parameters<typeof createSplitController>[0]> = {}) {
    const ctrl = createSplitController({
      items: ['a', 'b', 'c', 'd'],
      centerAction: 'tab',
      manualClock: true,
      ...extra,
    });
    ctrl.setRect('sb', { x: 0, y: 0, w: 240, h: 720 });
    ctrl.setRect('ws', { x: 240, y: 0, w: 960, h: 720 });
    ['a', 'b', 'c', 'd'].forEach((id, i) => {
      ctrl.setRect(id, { x: 12, y: 48 + i * 36, w: 216, h: 34 });
    });
    return ctrl;
  }

  it('stacks tabs on center drop, switches active tab, reorders tabs, and tears off single tabs', () => {
    const ctrl = makeTabCtrl();

    // Drag 'b' to center of pane 'a' -> stacks into 2-tab group
    ctrl.down('row', 'b', 100, 98, { x: 12, y: 84, w: 216, h: 34 });
    ctrl.move(720, 360); // exact center of 960x720 workspace (240 + 480)
    expect(ctrl.getState().drag.hit?.side).toBe('tab');
    ctrl.up();
    advance(ctrl, 60);

    let s = ctrl.getState();
    expect(s.panes).toHaveLength(1);
    expect(s.panes[0].tabs).toEqual(['a', 'b']);
    expect(s.panes[0].activeTab).toBe('b');
    expect(listOpenItems(s.tree)).toEqual(['a', 'b']);

    // Switch active tab and reorder
    ctrl.select('a');
    expect(ctrl.getState().panes[0].activeTab).toBe('a');
    ctrl.reorderTab('a', 0, 1);
    expect(ctrl.getState().panes[0].tabs).toEqual(['b', 'a']);

    // Tear off single tab 'b' to right half -> splits into 2 panes!
    ctrl.down('tab', 'b', 300, 18);
    ctrl.move(1080, 360);
    ctrl.up();
    advance(ctrl, 90);
    s = ctrl.getState();
    expect(listPanes(s.tree)).toEqual(['a', 'b']);
    expect(s.panes).toHaveLength(2);

    // Drag 'c' onto center of 'a', then drag WHOLE multi-tab pane ('a' + 'c') to bottom of 'b' (preserves both tabs!)
    ctrl.addPane('c', { target: 'a', side: 'tab' });
    advance(ctrl, 30);
    expect(ctrl.getState().panes.find((p) => p.id === 'a')?.tabs).toEqual(['a', 'c']);

    ctrl.down('pane', 'a', 400, 18);
    ctrl.move(960, 660); // bottom of pane 'b'
    ctrl.up();
    advance(ctrl, 90);
    const movedPane = ctrl.getState().panes.find((p) => p.id === 'a');
    expect(movedPane?.tabs).toEqual(['a', 'c']);
    expect(listOpenItems(ctrl.getState().tree)).toEqual(['b', 'a', 'c']);
  });

  it('prevents unsplitting the sole multi-tab pane as a whole while still allowing single-tab drag to sidebar', () => {
    const ctrl = makeTabCtrl();
    ctrl.addPane('b', { target: 'a', side: 'tab' });
    advance(ctrl, 30);

    // Dragging the whole sole pane into sidebar must NOT leave workspace empty
    ctrl.down('pane', 'a', 400, 18);
    ctrl.move(380, 22);
    ctrl.move(80, 120);
    expect(ctrl.getState().drag.unsplit).toBe(false);
    ctrl.up();
    advance(ctrl, 60);
    expect(listOpenItems(ctrl.getState().tree)).toEqual(['a', 'b']);

    // Dragging a SINGLE tab 'b' into sidebar cleanly removes just tab 'b'
    ctrl.down('tab', 'b', 360, 18);
    ctrl.move(340, 22);
    ctrl.move(80, 120);
    expect(ctrl.getState().drag.unsplit).toBe(true);
    ctrl.up();
    advance(ctrl, 60);
    expect(listOpenItems(ctrl.getState().tree)).toEqual(['a']);
  });

  it('maximizes and restores panes via maximize() and Escape, with undo and lifecycle callbacks', () => {
    const focusLog: string[] = [];
    const closeLog: string[] = [];
    let layoutChanges = 0;

    const ctrl = makeTabCtrl({
      items: ['a', 'b', 'c'],
      onFocusChange: (id) => focusLog.push(id),
      onClose: (id) => closeLog.push(id),
      onLayoutChange: () => layoutChanges++,
    });

    ctrl.addPane('b', { target: 'a', side: 'right' });
    advance(ctrl, 60);
    expect(ctrl.getState().panes).toHaveLength(2);

    ctrl.maximize('b');
    advance(ctrl, 60);
    expect(ctrl.getState().maximizedId).toBe('b');
    expect(ctrl.getState().panes).toHaveLength(1);
    expect(ctrl.getState().panes[0].w).toBeCloseTo(960, 1);
    expect(ctrl.getState().panes[0].maximized).toBe(true);

    // Escape restores
    expect(ctrl.cancel()).toBe(true);
    advance(ctrl, 60);
    expect(ctrl.getState().maximizedId).toBeNull();
    expect(ctrl.getState().panes).toHaveLength(2);

    // Close triggers onClose and onFocusChange
    ctrl.close('b');
    expect(closeLog).toEqual(['b']);
    expect(focusLog[focusLog.length - 1]).toBe('a');
    expect(layoutChanges).toBeGreaterThanOrEqual(4);
  });

  it('serializes and restores complete layout via toJSON / fromJSON and storageKey', () => {
    const store = new Map<string, string>();
    const prev = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
      },
    });
    try {
      const ctrl = makeTabCtrl({ storageKey: 'sm-test-layout' });
      ctrl.addPane('b', { target: 'a', side: 'right' });
      ctrl.addPane('c', { target: 'b', side: 'tab' });
      ctrl.setConstraints('a', { minW: 200, maxW: 500 });
      ctrl.nudgeSeam(0, -80);
      advance(ctrl, 60);

      const snap = ctrl.toJSON();
      const raw = JSON.stringify(snap);

      const fresh = makeTabCtrl();
      expect(fresh.fromJSON(JSON.parse(raw))).toBe(true);
      expect(listOpenItems(fresh.getState().tree)).toEqual(['a', 'b', 'c']);
      expect(fresh.getState().panes.find((p) => p.id === 'b')?.tabs).toEqual(['b', 'c']);
      expect(fresh.getState().constraints.a).toEqual({ minW: 200, maxW: 500 });
      expect(fresh.getState().panes.find((p) => p.id === 'a')!.w).toBeCloseTo(400, 1);

      // Auto-hydrated from storageKey
      const hydrated = makeTabCtrl({ storageKey: 'sm-test-layout' });
      expect(listOpenItems(hydrated.getState().tree)).toEqual(['a', 'b', 'c']);
      expect(hydrated.getState().panes.find((p) => p.id === 'a')!.w).toBeCloseTo(400, 1);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prev });
    }
  });

  it('supports pure tree tab helpers (addTabToPane, setActiveTab, reorderTab)', () => {
    let t: SplitTree = createLeaf('a');
    t = addTabToPane(t, 'a', 'b');
    t = addTabToPane(t, 'a', 'c');
    t = setActiveTab(t, 'a');
    t = reorderTab(t, 'a', 2, 0);
    const { leaves } = solveTree(t, 800, 600);
    expect(leaves.a.tabs).toEqual(['c', 'a', 'b']);
    expect(leaves.a.active).toBe('a');
  });

  it('reorders tabs horizontally inside tab bar, tears off vertically, docks onto tab bar, and cycles tabs', () => {
    const ctrl = makeTabCtrl();
    ctrl.addPane('b', { target: 'a', side: 'tab' });
    ctrl.addPane('c', { target: 'a', side: 'tab' });
    advance(ctrl, 30);
    expect(ctrl.getState().panes[0].tabs).toEqual(['a', 'b', 'c']);

    // Horizontal in-bar drag: drag tab 'c' left across tab 'b' inside header strip
    ctrl.down('tab', 'c', 480, 18, { x: 430, y: 4, w: 100, h: 28 });
    ctrl.move(370, 18); // stays inside header band -> reorders in-place!
    expect(ctrl.getState().drag.phase).toBe('lifted');
    expect(ctrl.getState().panes[0].tabs).toEqual(['a', 'c', 'b']);
    ctrl.up();
    expect(ctrl.getState().panes[0].tabs).toEqual(['a', 'c', 'b']);

    // cycleTab forward & backward
    ctrl.select('a');
    ctrl.cycleTab(1);
    expect(ctrl.getState().panes[0].activeTab).toBe('c');
    ctrl.cycleTab(-1);
    expect(ctrl.getState().panes[0].activeTab).toBe('a');

    // Vertical pull out of tab bar -> pops out into floating card and splits right
    ctrl.down('tab', 'c', 380, 18, { x: 330, y: 4, w: 100, h: 28 });
    ctrl.move(386, 18); // enters in-bar reorder
    ctrl.move(1080, 360); // pulled outside header -> floating split card
    expect(ctrl.getState().drag.phase).toBe('out');
    ctrl.up();
    advance(ctrl, 60);
    expect(listPanes(ctrl.getState().tree)).toEqual(['a', 'c']);

    // Drop sidebar item 'd' directly onto pane 'c' top tab bar -> docks into tab strip!
    ctrl.down('row', 'd', 100, 170, { x: 12, y: 156, w: 216, h: 34 });
    ctrl.move(960, 48); // visible stepped-back top tab bar of right pane
    expect(ctrl.getState().drag.hit?.side).toBe('tab');
    ctrl.up();
    advance(ctrl, 60);
    expect(ctrl.getState().panes.find((p) => p.id === 'c')?.tabs).toEqual(['c', 'd']);
  });

  it('animates pane close as a receding exit ghost, supports interruptible mid-close undo, and glides drop holes smoothly', () => {
    const ctrl = makeTabCtrl();
    ctrl.addPane('b', { target: 'a', side: 'right' });
    advance(ctrl, 60);

    // Close 'b' -> spawns receding exit ghost underneath expanding 'a'
    ctrl.close('b');
    advance(ctrl, 3);
    const mid = ctrl.getState();
    const ghost = mid.panes.find((p) => p.id === 'b')!;
    expect(ghost).toBeDefined();
    expect(ghost.exiting).toBe(true);
    expect(ghost.opacity).toBeLessThan(1);
    expect(ghost.opacity).toBeGreaterThan(0);
    expect(ghost.scale).toBeLessThan(1);
    expect(ghost.scale).toBeGreaterThanOrEqual(0.969);

    // Interrupt mid-close with Cmd+Z -> catches ghost mid-air and springs back!
    expect(ctrl.undo()).toBe(true);
    advance(ctrl, 1);
    const revived = ctrl.getState().panes.find((p) => p.id === 'b')!;
    expect(revived.exiting).toBe(false);
    expect(revived.opacity).toBeGreaterThan(0);
    expect(revived.opacity).toBeLessThan(1);
    advance(ctrl, 60);
    expect(ctrl.getState().panes.find((p) => p.id === 'b')!.opacity).toBe(1);

    // Close again and let settle -> ghost cleanly unmounts
    ctrl.close('b');
    advance(ctrl, 60);
    expect(ctrl.getState().panes.map((p) => p.id)).toEqual(['a']);

    // Gliding drop slot springs smoothly between left and right zones
    ctrl.down('row', 'c', 100, 134, { x: 12, y: 120, w: 216, h: 34 });
    ctrl.move(1080, 360); // right slot
    advance(ctrl, 15);
    const xRight = ctrl.getState().hole!.x;
    expect(ctrl.getState().holeOpacity).toBeGreaterThan(0.8);
    ctrl.move(320, 360); // sweep to left slot
    advance(ctrl, 2);
    const xGlide = ctrl.getState().hole!.x;
    expect(xGlide).toBeLessThan(xRight);
    expect(xGlide).toBeGreaterThan(50); // mid-glide, not teleported!
    ctrl.cancel();
  });

  it('never reaches a blank workspace across destroy/remount, 0x0 resize, multi-tab close, or maximize transitions', () => {
    // 1. destroy() resets rAF and preserves subscribers cleanly across StrictMode / HMR
    const live = createSplitController({ items: ['a', 'b', 'c'], centerAction: 'tab' });
    let updates = 0;
    live.subscribe(() => updates++);
    live.addPane('b', { target: 'a', side: 'right' });
    live.destroy();
    live.addPane('c', { target: 'b', side: 'bottom' });
    expect(updates).toBeGreaterThanOrEqual(2);

    // 2. Ignoring 0x0 hidden-container ResizeObserver rects
    const ctrl = makeTabCtrl();
    ctrl.addPane('b', { target: 'a', side: 'right' });
    ctrl.addPane('c', { target: 'a', side: 'tab' });
    advance(ctrl, 60);
    ctrl.setRect('ws', { x: 240, y: 0, w: 0, h: 0 });
    expect(ctrl.getState().panes).toHaveLength(2);

    // 3. Closing the first tab of a multi-tab pane never spawns a bogus exit ghost
    ctrl.close('a');
    ctrl.step(1 / 60);
    expect(ctrl.getState().panes.filter((p) => p.exiting)).toHaveLength(0);
    expect(ctrl.getState().panes.find((p) => p.id === 'c')).toBeDefined();

    // 4. Selecting a hidden sibling while maximized follows focus; merging maximized pane keeps remaining pane on-screen
    ctrl.maximize('b');
    advance(ctrl, 60);
    ctrl.select('c');
    advance(ctrl, 60);
    expect(ctrl.getState().maximizedId).toBe('c');
    expect(ctrl.getState().panes.map((p) => p.id)).toEqual(['c']);

    ctrl.addPane('c', { target: 'b', side: 'tab' });
    const sole = ctrl.getState().panes[0];
    expect(sole.x).toBeGreaterThanOrEqual(0);
    expect(sole.x).toBeLessThan(960);
    expect(sole.w).toBeGreaterThan(100);
  });
});

describe('Tier 1-3 edge cases & bounded LRU tab retention', () => {
  it('supports sidebar-less mode and right-mounted sidebars without false unsplits', () => {
    // 1. Sidebar-less pure Dockview mode (setRect('sb') never called)
    const noSb = createSplitController({ items: ['a', 'b'], centerAction: 'tab', manualClock: true });
    noSb.setRect('ws', { x: 0, y: 0, w: 1000, h: 700 });
    noSb.addPane('b', { target: 'a', side: 'right' });
    advance(noSb, 60);
    noSb.down('pane', 'b', 700, 18);
    noSb.move(60, 200); // near left edge, NO sidebar mounted -> must NOT unsplit!
    expect(noSb.getState().drag.unsplit).toBe(false);
    expect(noSb.getState().drag.phase).toBe('out');
    noSb.cancel();

    // 2. Right-mounted sidebar (sb.x >= ws.x + ws.w - 8)
    const rightSb = createSplitController({ items: ['a', 'b', 'c'], centerAction: 'tab', manualClock: true });
    rightSb.setRect('ws', { x: 0, y: 0, w: 960, h: 720 });
    rightSb.setRect('sb', { x: 960, y: 0, w: 240, h: 720 });
    rightSb.addPane('b', { target: 'a', side: 'right' });
    advance(rightSb, 60);
    rightSb.down('pane', 'b', 700, 18);
    rightSb.move(740, 18);
    rightSb.move(1050, 120); // drag into RIGHT sidebar -> unsplits cleanly!
    expect(rightSb.getState().drag.unsplit).toBe(true);
    rightSb.up();
    advance(rightSb, 60);
    expect(listPanes(rightSb.getState().tree)).toEqual(['a']);
  });

  it('enforces pinned tabs, onBeforeClose guard, dynamic setItems/removeItem, and spatial focusDirection', () => {
    let allowClose = false;
    const ctrl = createSplitController({
      items: ['a', 'b', 'c', 'd'],
      centerAction: 'tab',
      pinned: ['a'],
      onBeforeClose: () => allowClose,
      manualClock: true,
    });
    ctrl.setRect('ws', { x: 0, y: 0, w: 1000, h: 800 });
    ctrl.addPane('b', { target: 'a', side: 'tab' });
    ctrl.addPane('c', { target: 'a', side: 'right' });
    advance(ctrl, 60);

    // Pinned tab cannot close and cannot be bypassed by reordering unpinned tab ahead of it
    ctrl.close('a');
    expect(listOpenItems(ctrl.getState().tree)).toContain('a');
    ctrl.reorderTab('a', 1, 0);
    expect(ctrl.getState().panes.find((p) => p.id === 'a')?.tabs).toEqual(['a', 'b']);

    // onBeforeClose returning false blocks close; returning true allows close
    ctrl.close('b');
    expect(listOpenItems(ctrl.getState().tree)).toContain('b');
    allowClose = true;
    ctrl.close('b');
    expect(listOpenItems(ctrl.getState().tree)).not.toContain('b');

    // Pin survives JSON round-trip
    const snap = ctrl.toJSON();
    expect(snap.pinned).toEqual(['a']);

    // Spatial keyboard navigation between left ('a') and right ('c') panes
    ctrl.select('a');
    expect(ctrl.focusDirection('right')).toBe(true);
    expect(ctrl.getState().focusedId).toBe('c');
    expect(ctrl.focusDirection('left')).toBe(true);
    expect(ctrl.getState().focusedId).toBe('a');

    // Dynamic setItems / removeItem including empty -> populated recovery
    ctrl.setItems([]);
    expect(ctrl.getState().tree).toBeNull();
    ctrl.setItems(['x', 'y']);
    expect(listPanes(ctrl.getState().tree)).toEqual(['x']);
    ctrl.removeItem('x');
    expect(listPanes(ctrl.getState().tree)).toEqual(['y']);
  });

  it('inserts at exact tab-bar drop index, enforces passive minW redistribution, defers SSR hydration, and caps LRU mountedTabs', () => {
    // 1. Exact tab-bar insertion index between existing tabs
    const t = addTabToPane(addTabToPane(createLeaf('a'), 'a', 'b'), 'a', 'c');
    const aim = createAim(t, 'd', 900, 600, 'tab');
    const leftSlot = hitTestDropTarget(aim, 130, 18); // near slot 1 of [a, b, c]
    expect(leftSlot.side).toBe('tab');
    expect(leftSlot.tabIndex).toBe(1);
    expect(listOpenItems(leftSlot.tree)).toEqual(['a', 'd', 'b', 'c']);

    // 2. Passive window shrink respects explicit minW constraints in solveTree
    const two = insertPane(createLeaf('a', 1), 'a', 'b', 'right');
    // At w=600, raw 50/50 would be 300/300, but minW: 400 on 'a' redistributes cleanly to 400/200
    const solved = solveTree(two, 600, 400, { a: { minW: 400 }, b: { minW: 150 } });
    expect(solved.rects.a.w).toBeCloseTo(400, 2);
    expect(solved.rects.b.w).toBeCloseTo(200, 2);

    // 3. SSR deferred hydration: does not read localStorage until hydrate()
    const store = new Map<string, string>();
    const prevLS = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    });
    try {
      store.set('sm-ssr', JSON.stringify({ v: 1, items: ['a', 'b'], tree: createLeaf('b'), focusedId: 'b', maximizedId: null, constraints: {} }));
      const ssrCtrl = createSplitController({ items: ['a', 'b'], storageKey: 'sm-ssr', ssr: true, manualClock: true });
      expect(ssrCtrl.getState().focusedId).toBe('a'); // matches SSR initial state before hydrate!
      ssrCtrl.hydrate();
      expect(ssrCtrl.getState().focusedId).toBe('b'); // hydrated cleanly on client!
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevLS });
    }

    // 4. Bounded LRU mountedTabs cap & onTabEvict
    const evicted: string[] = [];
    const lruCtrl = createSplitController({
      items: ['t1', 't2', 't3', 't4', 't5'],
      centerAction: 'tab',
      maxMountedTabs: 3,
      onTabEvict: (id) => evicted.push(id),
      manualClock: true,
    });
    lruCtrl.setRect('ws', { x: 0, y: 0, w: 900, h: 600 });
    lruCtrl.addPane('t2', { target: 't1', side: 'tab' });
    lruCtrl.addPane('t3', { target: 't1', side: 'tab' });
    lruCtrl.addPane('t4', { target: 't1', side: 'tab' });
    lruCtrl.addPane('t5', { target: 't1', side: 'tab' });
    expect(lruCtrl.getState().mountedTabs).toHaveLength(3);
    expect(lruCtrl.getState().mountedTabs).toEqual(['t5', 't4', 't3']);
    expect(evicted).toEqual(['t1', 't2']);
  });
});

describe('Allotment parity: min/max constraints, snap-to-collapse, visibility, seam reset & keyboard nudge', () => {
  it('enforces per-pane minW/maxW, snap-collapses past half minSize, and resets seams to 50/50', () => {
    const two = insertPane(createLeaf('a'), 'a', 'b', 'right');
    const cons = { a: { minW: 220, maxW: 520, snap: true }, b: { minW: 200 } };
    const lay = solveTree(two, 900, 600, cons);

    // Clamp to maxW = 520
    const grown = resizeDividerWithSnap(two, lay, 0, 200, true, cons);
    expect(grown.snappedClosed).toBeUndefined();
    expect(solveTree(grown.tree, 900, 600, cons).rects.a.w).toBeCloseTo(520, 2);

    // Dragging below 50% of minW (220 * 0.5 = 110) snaps pane 'a' closed
    const snapped = resizeDividerWithSnap(two, lay, 0, -360, true, cons);
    expect(snapped.snappedClosed).toEqual(['a']);

    // Resetting an uneven split restores exact 50/50
    const unevenLay = solveTree(grown.tree, 900, 600, cons);
    const reset = resetDivider(grown.tree, unevenLay, 0);
    expect(solveTree(reset, 900, 600, cons).rects.a.w).toBeCloseTo(450, 2);
  });

  it('supports setVisible, resetSeam, and nudgeSeam on SplitController', () => {
    const ctrl = createSplitController({
      items: ['a', 'b'],
      initialTree: insertPane(createLeaf('a'), 'a', 'b', 'right'),
      constraints: { a: { minW: 180, snap: true } },
      manualClock: true,
    });
    ctrl.setRect('ws', { x: 0, y: 0, w: 800, h: 600 });

    // Keyboard nudge right by 60px
    ctrl.nudgeSeam(0, 60);
    advance(ctrl, 60);
    expect(ctrl.getState().panes.find((p) => p.id === 'a')!.w).toBeCloseTo(460, 1);

    // Double-click / Enter reset back to 50/50
    ctrl.resetSeam(0);
    advance(ctrl, 60);
    expect(ctrl.getState().panes.find((p) => p.id === 'a')!.w).toBeCloseTo(400, 1);

    // Toggle pane visibility off & back on
    ctrl.setVisible('a', false);
    advance(ctrl, 60);
    expect(ctrl.getState().panes.map((p) => p.id)).toEqual(['b']);
    expect(ctrl.getState().panes[0].w).toBeCloseTo(800, 1);

    ctrl.setVisible('a', true);
    advance(ctrl, 60);
    expect(ctrl.getState().panes.map((p) => p.id)).toEqual(['a', 'b']);
  });
});

describe('DnD parity: universal external drag-in bridge', () => {
  it('drives live step-back & drop slot via dragExternal() and docks external items cleanly', () => {
    const ctrl = createSplitController({ items: ['a'], manualClock: true });
    ctrl.setRect('sb', { x: 0, y: 0, w: 240, h: 720 });
    ctrl.setRect('ws', { x: 240, y: 0, w: 960, h: 720 });

    // Start external drag (e.g. from @dnd-kit, Pragmatic DnD, or HTML5 onDragOver)
    ctrl.dragExternal('ext-card', 1060, 360);
    advance(ctrl, 12);
    expect(ctrl.getState().drag.kind).toBe('external');
    expect(ctrl.getState().drag.phase).toBe('out');
    expect(ctrl.getState().hole).not.toBeNull();
    expect(ctrl.getState().gap).toBeGreaterThan(0.5);

    // Cancel leaves state spotless
    expect(ctrl.cancel()).toBe(true);
    advance(ctrl, 60);
    expect(listPanes(ctrl.getState().tree)).toEqual(['a']);
    expect(ctrl.getState().items).toEqual(['a']);

    // External drag + drop docks 'ext-card' into split and adds it to items
    ctrl.dragExternal('ext-card', 1060, 360);
    ctrl.move(1080, 360);
    ctrl.up();
    advance(ctrl, 90);
    expect(listPanes(ctrl.getState().tree)).toEqual(['a', 'ext-card']);
    expect(ctrl.getState().items).toContain('ext-card');
  });
});

describe('Production IDE edge cases: fixed ultrawide, auto-fold, duplicate, movePane, float/dock, migrate, RTL, bodyH & savedW', () => {
  it('keeps fixed: true panes at exact pixel width on ultrawide viewport resize while flex siblings absorb delta', () => {
    const two = insertPane(createLeaf('sidebar', 260), 'sidebar', 'editor', 'right');
    const cons = { sidebar: { fixed: true, minW: 180 }, editor: { minW: 200 } };
    const prev = solveTree(two, 1000, 700, cons);
    // Start at 1000px with sidebar 260px, editor 740px -> grow to 2560px ultrawide!
    const sized = resizeDividerWithSnap(two, prev, 0, 260 - prev.rects.sidebar.w, true, cons).tree;
    const lay1000 = solveTree(sized, 1000, 700, cons);
    expect(lay1000.rects.sidebar.w).toBeCloseTo(260, 1);

    const adapted = adaptFixedResize(sized, lay1000, 2560, 1440, cons);
    const lay2560 = solveTree(adapted, 2560, 1440, cons);
    expect(lay2560.rects.sidebar.w).toBeCloseTo(260, 1);
    expect(lay2560.rects.editor.w).toBeCloseTo(2300, 1);

    // Works live through SplitController.setRect('ws', ...)
    const ctrl = createSplitController({ items: ['sidebar', 'editor'], initialTree: sized, constraints: cons, manualClock: true });
    ctrl.setRect('ws', { x: 0, y: 0, w: 1000, h: 700 });
    expect(ctrl.getState().panes.find((p) => p.id === 'sidebar')!.w).toBeCloseTo(260, 1);
    ctrl.setRect('ws', { x: 0, y: 0, w: 2200, h: 900 });
    expect(ctrl.getState().panes.find((p) => p.id === 'sidebar')!.w).toBeCloseTo(260, 1);
    expect(ctrl.getState().panes.find((p) => p.id === 'editor')!.w).toBeCloseTo(1940, 1);
  });

  it('auto-folds non-focused panes into 36px strips on extreme narrow viewports and unfolds on focus', () => {
    let t: SplitTree = createLeaf('a');
    t = insertPane(t, 'a', 'b', 'right');
    t = insertPane(t, 'b', 'c', 'right');
    t = insertPane(t, 'c', 'd', 'right');
    const cons = { a: { minW: 160 }, b: { minW: 160 }, c: { minW: 160 }, d: { minW: 160 } };

    // 4 panes needing 640px squeezed into 300px with 'a' focused -> b,c,d fold to 36px strips!
    const layA = solveTree(t, 300, 600, cons, 'a');
    expect(layA.folded).toEqual(['d', 'c', 'b']);
    expect(layA.rects.a.w).toBeCloseTo(300 - 3 * 36, 1);
    expect(layA.rects.d.w).toBe(36);

    // Focusing 'd' unfolds 'd' and folds non-focused panes instead
    const layD = solveTree(t, 300, 600, cons, 'd');
    expect(layD.folded).not.toContain('d');
    expect(layD.rects.d.w).toBeCloseTo(300 - 3 * 36, 1);
  });

  it('duplicates the same file across splits with unique IDs and resourceIdOf() base mapping', () => {
    expect(resourceIdOf('spec-pdf')).toBe('spec-pdf');
    expect(resourceIdOf('spec-pdf#2')).toBe('spec-pdf');
    expect(resourceIdOf('spec-pdf#42')).toBe('spec-pdf');

    const ctrl = createSplitController({ items: ['spec-pdf', 'notes'], manualClock: true });
    ctrl.setRect('ws', { x: 0, y: 0, w: 1000, h: 700 });
    const dup1 = ctrl.duplicate('spec-pdf', { side: 'right' });
    const dup2 = ctrl.duplicate(dup1, { side: 'bottom' });
    expect(dup1).toBe('spec-pdf#2');
    expect(dup2).toBe('spec-pdf#3');
    expect(resourceIdOf(dup2)).toBe('spec-pdf');
    expect(listPanes(ctrl.getState().tree)).toEqual(['spec-pdf', 'spec-pdf#2', 'spec-pdf#3']);
  });

  it('supports keyboard movePane(), floating overlay floatPane/moveFloat/dockPane, and aria-live announcements', () => {
    const ctrl = createSplitController({ items: ['a', 'b', 'c'], manualClock: true });
    ctrl.setRect('ws', { x: 0, y: 0, w: 960, h: 720 });
    ctrl.addPane('b', { target: 'a', side: 'right' });
    ctrl.select('a');
    advance(ctrl, 40);

    // Keyboard movePane('right') swaps 'a' and 'b'
    expect(ctrl.movePane('right')).toBe(true);
    advance(ctrl, 40);
    expect(listPanes(ctrl.getState().tree)).toEqual(['b', 'a']);
    expect(ctrl.getState().announcement).toContain('Moved');

    // Float 'a' -> verify floating state, clamped moveFloat, mountedTabs inclusion, and dockPane back
    ctrl.floatPane('a', { x: 100, y: 80, w: 420, h: 300 });
    advance(ctrl, 40);
    expect(listPanes(ctrl.getState().tree)).toEqual(['b']);
    expect(ctrl.getState().floating.a).toEqual({ x: 100, y: 80, w: 420, h: 300 });
    expect(ctrl.getState().mountedTabs).toContain('a');

    // Clamps off-screen moves so header stays reachable
    ctrl.moveFloat('a', { x: 5000, y: -200, w: 420, h: 300 });
    expect(ctrl.getState().floating.a.x).toBeLessThanOrEqual(960 - 80);
    expect(ctrl.getState().floating.a.y).toBeGreaterThanOrEqual(0);

    // Dock back into split tree
    ctrl.dockPane('a', { side: 'bottom' });
    advance(ctrl, 40);
    expect(ctrl.getState().floating.a).toBeUndefined();
    expect(listPanes(ctrl.getState().tree)).toEqual(['b', 'a']);
    expect(ctrl.getState().announcement).toContain('Docked');
  });

  it('migrates legacy snapshots, prunes stale panel IDs, remembers weight on collapse/expand, and fires onResizeEnd + bodyH', () => {
    const store = new Map<string, string>();
    const prevLS = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    });
    try {
      // Legacy v0 snapshot containing removed panel 'dead-panel'
      store.set('sm-mig', JSON.stringify({
        legacy: true,
        items: ['a', 'dead-panel', 'b'],
        tree: insertPane(createLeaf('dead-panel'), 'dead-panel', 'b', 'right'),
      }));
      const resizeEnds: Array<Record<string, Rect>> = [];
      const ctrl = createSplitController({
        items: ['a', 'b', 'c'],
        storageKey: 'sm-mig',
        migrate: (raw) => {
          const r = raw as { legacy?: boolean; items?: string[]; tree?: SplitTree } | null;
          if (!r?.legacy) return null;
          return { v: 1, items: r.items ?? [], tree: r.tree ?? null, focusedId: 'dead-panel', maximizedId: null, constraints: {} };
        },
        onResizeEnd: (rects) => resizeEnds.push(rects),
        manualClock: true,
      });
      // 'dead-panel' pruned cleanly, 'c' added, focused falls back to valid open leaf 'b'
      expect(ctrl.getState().items).toEqual(['a', 'b', 'c']);
      expect(listOpenItems(ctrl.getState().tree)).toEqual(['b']);
      expect(ctrl.getState().focusedId).toBe('b');

      // Weight memory across collapse/expand + bodyH & onResizeEnd
      ctrl.setRect('ws', { x: 0, y: 0, w: 1000, h: 600 });
      ctrl.addPane('a', { target: 'b', side: 'left' });
      advance(ctrl, 60);
      ctrl.nudgeSeam(0, -150); // 'a' becomes 350px, 'b' 650px
      advance(ctrl, 60);
      expect(ctrl.getState().panes.find((p) => p.id === 'a')!.w).toBeCloseTo(350, 1);
      expect(ctrl.getState().panes.find((p) => p.id === 'a')!.bodyH).toBeCloseTo(600, 1);
      expect(resizeEnds.length).toBeGreaterThan(0);

      ctrl.setVisible('a', false);
      advance(ctrl, 60);
      expect(ctrl.getState().panes.map((p) => p.id)).toEqual(['b']);

      ctrl.setVisible('a', true);
      advance(ctrl, 60);
      expect(ctrl.getState().panes.find((p) => p.id === 'a')!.w).toBeCloseTo(350, 1);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevLS });
    }
  });

  it('mirrors horizontal drop zones cleanly in RTL mode', () => {
    const t = createLeaf('a');
    const ltrAim = createAim(t, 'b', 900, 600, 'swap', false, undefined, false);
    const rtlAim = createAim(t, 'b', 900, 600, 'swap', false, undefined, true);
    // Pointer near physical left edge (x = 40) -> LTR drops 'left', RTL drops 'right'
    expect(hitTestDropTarget(ltrAim, 40, 300).side).toBe('left');
    expect(hitTestDropTarget(rtlAim, 40, 300).side).toBe('right');
    // Pointer near physical right edge (x = 860) -> LTR drops 'right', RTL drops 'left'
    expect(hitTestDropTarget(ltrAim, 860, 300).side).toBe('right');
    expect(hitTestDropTarget(rtlAim, 860, 300).side).toBe('left');
  });

  it('survives 50,000 randomized operations across all features with zero blank states and bounded LRU', () => {
    const baseItems = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const ctrl = createSplitController({
      items: baseItems,
      centerAction: 'tab',
      maxMountedTabs: 5,
      manualClock: true,
    });
    ctrl.setRect('sb', { x: 0, y: 0, w: 240, h: 720 });
    ctrl.setRect('ws', { x: 240, y: 0, w: 960, h: 720 });

    let seed = 0x51a7f00d;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const pick = <T,>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];
    const sides = ['left', 'right', 'top', 'bottom', 'tab'] as const;
    const dirs = ['left', 'right', 'up', 'down'] as const;

    for (let step = 0; step < 50_000; step++) {
      const st = ctrl.getState();
      const open = listOpenItems(st.tree);
      const floats = Object.keys(st.floating);
      const op = Math.floor(rnd() * 14);

      if (op === 0) ctrl.select(pick(baseItems));
      else if (op === 1) ctrl.addPane(pick(baseItems), { side: pick([...sides]) });
      else if (op === 2 && open.length > 1) ctrl.close(pick(open));
      else if (op === 3 && open.length > 0) ctrl.maximize(pick(open));
      else if (op === 4) ctrl.undo();
      else if (op === 5) ctrl.cancel();
      else if (op === 6 && open.length < 4 && st.items.length < 12) ctrl.duplicate(pick(open.length ? open : baseItems), { side: pick([...sides]) });
      else if (op === 7) ctrl.movePane(pick([...dirs]));
      else if (op === 8) ctrl.focusDirection(pick([...dirs]));
      else if (op === 9 && open.length > 1 && floats.length < 2) ctrl.floatPane(pick(open));
      else if (op === 10 && floats.length > 0) ctrl.dockPane(pick(floats), { side: pick([...sides]) });
      else if (op === 11 && st.seams.length > 0) ctrl.nudgeSeam(Math.floor(rnd() * st.seams.length), (rnd() - 0.5) * 120);
      else if (op === 12) ctrl.setRect('ws', { x: 240, y: 0, w: 280 + Math.floor(rnd() * 1200), h: 400 + Math.floor(rnd() * 600) });
      else if (op === 13 && floats.length > 0) ctrl.close(pick(floats));

      if (step % 10 === 0) ctrl.step(1 / 60);

      const after = ctrl.getState();
      // Invariant 1: Workspace can NEVER become blank
      expect(after.tree, `blank tree at step ${step}`).not.toBeNull();
      const visiblePanes = after.panes.filter((p) => !p.exiting);
      expect(visiblePanes.length, `0 visible panes at step ${step}`).toBeGreaterThan(0);
      // Invariant 2: Every non-exiting pane has finite positive geometry
      for (const p of visiblePanes) {
        expect(Number.isFinite(p.x) && Number.isFinite(p.y) && p.w > 0 && p.h > 0).toBe(true);
      }
      // Invariant 3: Mounted tab pool is always bounded by max(5, activeVisibleTabs)
      const activeCount = listPanes(after.tree).length + Object.keys(after.floating).length + after.panes.filter((p) => p.exiting).length;
      expect(after.mountedTabs.length).toBeLessThanOrEqual(Math.max(5, activeCount));
    }
  });
});

describe('bundle size proof gate (<= 17.5 KB full / <= 12 KB core / <= 4 KB group gzipped)', () => {
  it('proves dist/index.js <= 17.5 KB, dist/core.js <= 12 KB, and dist/group.js <= 4 KB gzipped', () => {
    const limits: Record<string, number> = {
      'dist/index.js': 17.5 * 1024,
      'dist/core.js': 12 * 1024,
      'dist/group.js': 4 * 1024,
    };
    for (const [rel, cap] of Object.entries(limits)) {
      const raw = readFileSync(resolve(process.cwd(), rel));
      const gz = gzipSync(raw, { level: 9 }).length;
      expect(gz, `${rel} gzipped size (${gz} B) must be <= ${cap} B`).toBeLessThanOrEqual(cap);
    }
  });
});
