---
name: split-morph
description: Build docking workspaces, multi-tab groups, zero-remount LRU tab retention, floating overlay panes, and resizable split panels with @cristicretu/split-morph.
---

# @cristicretu/split-morph

Zero-dependency TypeScript + React workspace layout engine with three entry points:

- `@cristicretu/split-morph/group` (`3.91 KB` gz) — Declarative `<SplitGroup>` + `<SplitPanel>` replacement for Allotment / `react-resizable-panels`.
- `@cristicretu/split-morph/core` (`11.46 KB` gz) — Framework-agnostic binary split tree, critically-damped spring controller, LRU retention, serialization, and external DnD bridge.
- `@cristicretu/split-morph` (`17.14 KB` gz) — Full React suite with bidirectional sidebar ↔ pane morph, flat zero-remount tab pool, async multi-scroller restoration, floating panes, RTL, and ARIA live announcements.

## Install

```bash
npm install @cristicretu/split-morph
```

## Choosing the Right Entry Point

1. **Simple resizable panes only:** import `{ SplitGroup, SplitPanel }` from `@cristicretu/split-morph/group`. Supports pixel `defaultSize`, `minSize`, `maxSize`, `snap`, controlled `visible`, keyboard ARIA separators, double-click 50/50 reset, and SSR-safe flex first paint.
2. **Full IDE / multi-tab docking / PDF & editor workspace:** use `useSplitWorkspace` + `<SplitWorkspace>` from `@cristicretu/split-morph`. Always pass `renderTab` (rather than rendering heavy viewers inside `renderPane`) so tearing off, splitting, floating, and re-docking tabs cause **0 React remounts**.

## Key Patterns

- **Scroll preservation across LRU eviction:** Add `data-sm-scroll=""` (or keyed `data-sm-scroll="editor"` / `data-sm-scroll="outline"` for multiple scrollers per tab) to scrollable containers inside `renderTab`. Async heights (PDF.js, virtualized lists) are awaited via `ResizeObserver`/`MutationObserver` and aborted immediately on user scroll.
- **Same file open in two splits:** Call `controller.duplicate(id, { side: 'right' })` to create `id#2`, and map back to the underlying file in your renderer with `resourceIdOf(id)`.
- **Ultrawide fixed side panels:** Pass `constraints: { inspector: { fixed: true, minW: 240 } }` so the panel keeps its exact pixel width when the window grows while flex siblings absorb the delta.
- **Heavy terminal / canvas resize (`xterm.js`, Monaco):** Watch `onResizeEnd(rects)` (debounced `110ms` at rest) or check `pane.resizing === false` instead of fitting on every drag frame.
- **Safe `storageKey` persistence across deploys:** Set `ssr: true` in Next.js/Remix, and pass `migrate` + `pruneStaleIds: true` (default) to drop removed panel IDs safely.
- **Floating overlay panes:** Call `controller.floatPane(id)`, drag via the pane header, and return to the split tree with `controller.dockPane(id)`.
- **Overflowing popovers inside tabs:** Pass `containTabs={false}` on `<SplitWorkspace>` if tooltips or dropdowns need to escape a tab's bounding box without portals.
