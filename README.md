# split-morph

Docking workspaces, multi-tab groups, resizable split panels, and bidirectional sidebar-to-pane drag physics in one zero-dependency TypeScript + React package — **9.43 KB gzipped** (`6.55 KB` headless core).

Replaces Dockview, Allotment, `react-resizable-panels`, and custom DnD glue in a single package with critically-damped springs and zero layout reflow during drag.

## What's Inside

- **Docking & Multi-Tab Groups:** Stack panes into tabs on center drop (`centerAction: 'tab'`), tear off individual tabs or drag entire tab groups, reorder tabs, maximize/restore any pane (`Escape` restores), serialize layouts with `toJSON()` / `fromJSON()`, auto-persist with `storageKey`, and hook into `onLayoutChange`, `onFocusChange`, and `onClose`.
- **Resizable Split Panels (`<SplitGroup>` + `<SplitPanel>`):** Drop-in declarative split panes with `direction="horizontal" | "vertical"`, `defaultSize`, per-pane `minSize` / `maxSize`, Allotment-style `snap`-to-collapse, `visible` toggling, magnetic `1/2` / `1/3` / `2/3` divider stops, double-click reset, and keyboard-accessible ARIA separators (`role="separator"`, Arrow / Shift+Arrow / Enter).
- **Bidirectional Sidebar ↔ Pane Morph:** Drag a sidebar row past the sidebar edge to morph it into a floating miniature live pane card as the workspace steps back (`0.93×`) and panes slide open with locked resting content width (`bodyW`, zero text reflow). Drag any pane or tab back into the sidebar to unsplit it.
- **Universal DnD:** PointerEvent mouse/touch/pen support (`touch-action: none`), built-in native HTML5 Drag & Drop on `<SplitWorkspace>` (`text/split-morph`, `getExternalId`, `onExternalDrop`), and `controller.dragExternal(id, x, y)` to drive live drop slots from `@dnd-kit`, Pragmatic DnD, or custom sensors.
- **Ergonomics:** Live `<SplitMiniMap />`, `Escape` cancel/restore, and 12-step `⌘Z` / `Ctrl+Z` undo across splits, tabs, resizes, closes, and sidebar reorders.

## Bundle Size

| Library | Gzipped | Dependencies |
| :--- | ---: | :--- |
| **`@cristicretu/split-morph` (full React)** | **9.43 KB** (`8.56 KB` br) | **0** |
| **`@cristicretu/split-morph/core` (headless)** | **6.55 KB** (`6.03 KB` br) | **0** |
| `react-resizable-panels` | ~10 KB | 0 |
| `allotment` | ~14 KB | 1+ |
| `@dnd-kit/core` + `sortable` | ~16 KB | 2+ |
| `dockview` | ~45 KB | 0 |

## Install

```bash
npm install @cristicretu/split-morph
```

## Full Docking Workspace (Dockview + Morph + HTML5 DnD)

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
    items: ['a', 'b', 'c'],
    centerAction: 'tab',      // 'tab' to stack tabs, 'swap' to swap panes
    storageKey: 'my-layout',  // optional localStorage persistence
  });
  const state = useSplitState(ctrl);

  return (
    <SplitWorkspace
      controller={ctrl}
      style={{ width: '100vw', height: '100vh' }}
      renderPane={(pane, handleProps, { tabHandleProps }) => (
        <div>
          <header {...handleProps}>
            {pane.tabs.map((id) => (
              <div key={id} {...tabHandleProps(id)} onClick={() => ctrl.select(id)}>
                {id}
              </div>
            ))}
            <button onClick={() => ctrl.maximize(pane.id)}>Max</button>
          </header>
          <main>Active tab: {pane.activeTab}</main>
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

## Declarative Resizable Panels (Allotment / `react-resizable-panels`)

```tsx
import { SplitGroup, SplitPanel } from '@cristicretu/split-morph';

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

## External DnD Bridge (HTML5, `@dnd-kit`, Pragmatic DnD)

Native HTML5 elements with `dataTransfer.setData('text/split-morph', id)` dock directly into `<SplitWorkspace>`. For `@dnd-kit` or custom pointer sensors, forward coordinates into the controller:

```ts
// On external drag start / move / end:
ctrl.dragExternal(itemId, clientX, clientY);
ctrl.move(clientX, clientY);
ctrl.up();     // docks into the active drop slot or tab bar
ctrl.cancel(); // aborts cleanly
```

## Headless Core (Framework-Agnostic)

```ts
import {
  addTabToPane,
  createSplitController,
  hitTestDropTarget,
  insertPane,
  removePane,
  resetDivider,
  resizeDivider,
  solveMiniMap,
  solveTree,
} from '@cristicretu/split-morph/core';
```

## Development

```bash
npm run dev       # Interactive playground on http://127.0.0.1:5214
npm test          # Vitest suite (tree, tabs, constraints, snap, DnD, undo, size gate)
npm run build     # Build library bundles + TypeScript declarations + demo
npm run size      # Verify <= 10 KB full / <= 7 KB core gzipped ceilings
```

## License

MIT
