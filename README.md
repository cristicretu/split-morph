# split-morph

Docking workspaces, multi-tab groups, resizable split panels, and bidirectional sidebar-to-pane drag physics in one zero-dependency TypeScript + React package — **sub-microsecond 6-pane drag frames (`0.96 µs`)**, **3.06 KB** gzipped for standalone split panels, **10.51 KB** gzipped for the full suite.

Replaces Dockview, Allotment, `react-resizable-panels`, and custom DnD glue in a single package with critically-damped springs and zero layout reflow during drag.

## What's Inside

- **First-Class Tabs & Docking:** Always-ready tab bars, drag tabs horizontally inside a tab bar to reorder live, pull vertically to tear off into a floating miniature pane card, drop onto any pane's tab bar or center to stack (`centerAction: 'tab'`), `cycleTab()` cycling, maximize/restore (`Escape` restores), `toJSON()` / `fromJSON()` serialization, optional `storageKey` persistence, and `onLayoutChange` / `onFocusChange` / `onClose` callbacks.
- **Standalone Resizable Split Panels (`@cristicretu/split-morph/group` — 3.06 KB gz):** Drop-in declarative `<SplitGroup>` + `<SplitPanel>` with `direction="horizontal" | "vertical"`, `defaultSize`, per-pane `minSize` / `maxSize`, Allotment-style `snap`-to-collapse, `visible` toggling, magnetic `1/2` / `1/3` / `2/3` divider stops, double-click reset, and keyboard-accessible ARIA separators (`role="separator"`, Arrow / Shift+Arrow / Enter).
- **Bidirectional Sidebar ↔ Pane Morph:** Drag a sidebar row past the sidebar edge to morph it into a floating miniature live pane card as the workspace steps back (`0.93×`) and panes slide open with locked resting content width (`bodyW`, zero text reflow). Drag any pane or tab back into the sidebar to unsplit it.
- **Universal DnD:** PointerEvent mouse/touch/pen support (`touch-action: none`), built-in native HTML5 Drag & Drop on `<SplitWorkspace>` (`text/split-morph`, `getExternalId`, `onExternalDrop`), and `controller.dragExternal(id, x, y)` to drive live drop slots from `@dnd-kit`, Pragmatic DnD, or custom sensors.
- **Zero-Reflow, Selector-Driven Performance:** Cached tree solves across animation frames, precomputed decay & zone hit-test caching (`0.13 µs` drop hit-test, `0.96 µs` 6-pane drag frame), and fine-grained `useSplitSelector` so non-dragged sidebar rows execute zero React re-renders during 120fps animations.

## Bundle Size

| Library / Entry | Gzipped | Brotli | Dependencies |
| :--- | ---: | ---: | :--- |
| **`@cristicretu/split-morph/group` (`<SplitGroup>`)** | **3.06 KB** | **2.79 KB** | **0** |
| **`@cristicretu/split-morph/core` (headless)** | **7.42 KB** | **6.79 KB** | **0** |
| **`@cristicretu/split-morph` (full React suite)** | **10.51 KB** | **9.51 KB** | **0** |
| `react-resizable-panels` | ~10 KB | — | 0 |
| `allotment` | ~14 KB | — | 1+ |
| `@dnd-kit/core` + `sortable` | ~16 KB | — | 2+ |
| `dockview` | ~45 KB | — | 0 |

## Install

```bash
npm install @cristicretu/split-morph
```

## Full Docking Workspace (Tabs + Morph + HTML5 DnD)

```tsx
import {
  SplitMiniMap,
  SplitSidebar,
  SplitSidebarRow,
  SplitWorkspace,
  useSplitSelector,
  useSplitState,
  useSplitWorkspace,
} from '@cristicretu/split-morph';

export function App() {
  const ctrl = useSplitWorkspace({
    items: ['a', 'b', 'c'],
    centerAction: 'tab',      // 'tab' to stack tabs on center/tab bar, 'swap' to swap panes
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
            <button onClick={() => ctrl.addPane(`note-${Date.now()}`, { target: pane.id, side: 'tab' })}>+</button>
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

## Standalone Resizable Panels (`3.06 KB` gzipped)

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

## External DnD Bridge (HTML5, `@dnd-kit`, Pragmatic DnD)

Native HTML5 elements with `dataTransfer.setData('text/split-morph', id)` dock directly into `<SplitWorkspace>`. For `@dnd-kit` or custom pointer sensors, forward coordinates into the controller:

```ts
ctrl.dragExternal(itemId, clientX, clientY);
ctrl.move(clientX, clientY);
ctrl.up();     // docks into the active drop slot or tab bar
ctrl.cancel(); // aborts cleanly
```

## Development

```bash
npm run dev       # Interactive playground on http://127.0.0.1:5214
npm test          # Vitest suite (tree, tabs, constraints, snap, DnD, undo, size gate)
npm run build     # Build library bundles + TypeScript declarations + demo
npm run size      # Verify bundle ceilings (index / core / group)
```

## License

MIT
