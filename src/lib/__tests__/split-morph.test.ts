import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  createAim,
  createBranch,
  createLeaf,
  createSplitController,
  createSpring,
  hitTestDropTarget,
  insertPane,
  listPanes,
  removePane,
  resizeDivider,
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

describe('bundle size proof gate (<= 6 KB gzipped)', () => {
  it('proves both dist/index.js and dist/core.js stay <= 6144 bytes gzipped', () => {
    for (const rel of ['dist/index.js', 'dist/core.js']) {
      const raw = readFileSync(resolve(process.cwd(), rel));
      const gz = gzipSync(raw, { level: 9 }).length;
      expect(gz, `${rel} gzipped size (${gz} B) must be <= 6144 B`).toBeLessThanOrEqual(6 * 1024);
    }
  });
});
