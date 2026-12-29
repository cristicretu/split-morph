# split-morph

Docking workspaces, multi-tab groups, zero-remount LRU tab retention, floating overlay panes, resizable split panels, and bidirectional sidebar-to-pane drag physics in one zero-dependency TypeScript + React package — **3.91 KB** gzipped for standalone split panels, **17.14 KB** gzipped for the full suite.

Replaces Dockview, Allotment, `react-resizable-panels`, and custom DnD glue in a single package with critically-damped springs and zero layout reflow during drag.

## What's Inside

- **Zero-Remount LRU Tab Pool & Async Multi-Scroller Memory (`renderTab` + `maxMountedTabs`):** Keep heavy viewers (PDF.js canvases, Monaco editors, iframes, WebGL) mounted in a flat keyed layer across tab switches, pane tear-offs, floating overlays, and cross-pane docking — **0 React remounts**. Inactive tabs within `maxMountedTabs` hide via `content-visibility: hidden` + `contain: strict` (`0ms` layout/paint); evicted tabs snapshot and asynchronously restore multiple keyed `[data-sm-scroll="..."]` containers (waiting via `ResizeObserver`/`MutationObserver` for delayed PDF/virtualized heights, aborting immediately on user scroll) and prune deleted items automatically. Opt out of paint containment with `containTabs={false}` for overflowing popovers.
- **First-Class Tabs, Duplication & Floating Panes:** In-bar horizontal tab reorder, vertical tear-off into a live morph card (root-local positioning immune to transformed ancestors & Shadow DOM), exact cursor-index tab-bar docking, `duplicate(id)` + `resourceIdOf(id)` for side-by-side instances of the same file with independent scroll, `floatPane()` / `moveFloat()` / `dockPane()` for picture-in-picture overlay panes, pinned tabs (`pin()`), `onBeforeClose` unsaved-changes guard, keyboard `focusDirection()` + `movePane()` + `cycleTab()`, `Escape` (`defaultPrevented`-safe & multi-workspace-scoped), `aria-live="polite"` announcements, `rtl` (`dir="rtl"`) mirroring, `toJSON()` / `fromJSON()`, and SSR-safe `storageKey` hydration with `migrate` + `pruneStaleIds`.
- **Responsive Ultrawide, Auto-Fold & Rest Callbacks:** `fixed: true` panes keep exact pixel width on ultrawide resize while flex siblings absorb the delta; extreme narrow viewports auto-fold non-focused panes into `36px` strips (`pane.folded`) that unfold on focus; `setVisible` / `snap` remember collapsed weights; `bodyW` / `bodyH` lock content dimensions during spring slides while `pane.resizing` + debounced `onResizeEnd` let `xterm.js` / Monaco relayout once at rest.
- **Standalone Resizable Split Panels (`@cristicretu/split-morph/group` — 3.91 KB gz):** Drop-in declarative `<SplitGroup>` + `<SplitPanel>` with pixel `defaultSize` + flex remainder, SSR-safe first paint, per-pane `minSize` / `maxSize`, Allotment-style `snap`-to-collapse (with controlled `visible` reopen), magnetic `1/2` / `1/3` / `2/3` divider stops, double-click reset, iframe drag shield, multi-touch `pointerId` isolation, and keyboard-accessible ARIA separators.
- **Bidirectional Sidebar ↔ Pane Morph:** Supports left sidebars, right sidebars, scrollable sidebars (live row rect sync), and sidebar-less pure docking workspaces.
- **Universal DnD:** PointerEvent mouse/touch/pen support with iframe drag shield and `contentEditable` `⌘Z` protection, built-in native HTML5 Drag & Drop (`text/split-morph`), and `controller.dragExternal(id, x, y)` for `@dnd-kit` or custom sensors.

## Bundle Size

| Library / Entry | Gzipped | Brotli | Dependencies |
| :--- | ---: | ---: | :--- |
| **`@cristicretu/split-morph/group` (`<SplitGroup>`)** | **3.91 KB** | **3.56 KB** | **0** |
| **`@cristicretu/split-morph/core` (headless)** | **11.46 KB** | **10.46 KB** | **0** |
| **`@cristicretu/split-morph` (full React suite)** | **17.14 KB** | **15.48 KB** | **0** |
| `react-resizable-panels` | ~10 KB | — | 0 |
| `allotment` | ~14 KB | — | 1+ |
| `@dnd-kit/core` + `sortable` | ~16 KB | — | 2+ |
| `dockview` | ~45 KB | — | 0 |

## Install

```bash
npm install @cristicretu/split-morph
```

## Zero-Remount Docking Workspace (PDF / Heavy Viewers + LRU + Morph)

```tsx
import {
  SplitMiniMap,
  SplitSidebar,
  SplitSidebarRow,
  SplitWorkspace,
  useSplitState,
  useSplitWorkspace,
} from '@cristicretu/split-morph';

export function App() {
  const ctrl = useSplitWorkspace({
    items: ['spec.pdf', 'notes.md', 'diff.ts'],
    centerAction: 'tab',
    maxMountedTabs: 5,        // bounded LRU; older hidden tabs evict + snapshot scrollTop
    storageKey: 'my-layout',  // optional localStorage persistence
    ssr: true,                // defer storage/matchMedia hydration until mount
    onTabEvict: (id) => releaseViewerMemory(id),
  });
  const state = useSplitState(ctrl);

  return (
    <SplitWorkspace
      controller={ctrl}
      headerHeight={36}
      style={{ width: '100vw', height: '100vh' }}
      renderPane={(pane, handleProps, { tabHandleProps }) => (
        <header {...handleProps} style={{ height: 36, display: 'flex' }}>
          {pane.tabs.map((id) => (
            <div key={id} {...tabHandleProps(id)} onClick={() => ctrl.select(id)}>
              {id}
            </div>
          ))}
        </header>
      )}
      // Flat keyed content layer: tearing a tab into a new split NEVER remounts it!
      renderTab={(id) => (
        <div data-sm-scroll="" style={{ height: '100%', overflow: 'auto' }}>
          <MyHeavyViewer id={id} />
        </div>
      )}
      renderMorphCard={(id, s) => <div>{id} ({Math.round(s.drag.morph * 100)}%)</div>}
    >
      <SplitSidebar style={{ width: 240 }}>
        <SplitMiniMap tree={state.shownTree} focusedId={state.focusedId} />
        {state.items.map((id) => (
          <SplitSidebarRow key={id} id={id}>
            {id}
          </SplitSidebarRow>
        ))}
      </SplitSidebar>
    </SplitWorkspace>
  );
}
```

## Standalone Resizable Panels (`3.91 KB` gzipped)

```tsx
import { SplitGroup, SplitPanel } from '@cristicretu/split-morph/group';

export function EditorLayout() {
  return (
    <SplitGroup direction="horizontal" style={{ width: '100vw', height: '100vh' }}>
      <SplitPanel id="nav" defaultSize={240} minSize={160} maxSize={420} snap>
        Navigation
      </SplitPanel>
      <SplitPanel id="main" minSize={320}>
        Editor
      </SplitPanel>
      <SplitPanel id="inspector" defaultSize={280} minSize={180} snap>
        Inspector
      </SplitPanel>
    </SplitGroup>
  );
}
```

## Development

```bash
npm run dev       # Interactive playground on http://127.0.0.1:5214 (includes virtualized PDF viewer)
npm test          # Vitest suite (35 tests + 50,000-step randomized fuzzer + size gates)
npm run build     # Build library bundles + TypeScript declarations + demo
npm run size      # Verify bundle ceilings (index / core / group)
```

## License

MIT
