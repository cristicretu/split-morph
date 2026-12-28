# split-morph

Bidirectional sidebar-row to live-split-pane drag physics for React and TypeScript. Zero runtime dependencies, 6.00 KB gzipped (`4.44 KB` headless core).

- **Bidirectional morph:** Drag a sidebar row past the sidebar edge to morph it into a floating miniature pane card and drop it into a live split slot. Drag any pane by its header to rearrange, swap, or pull it back into the sidebar to unsplit it.
- **Critically-damped springs:** 5-axis per-pane springs (`x`, `y`, `w`, `h`, `scale`) with `0.93×` workspace step-back, `10px` drag gaps, and locked resting content width (`bodyW`) so text never reflows mid-slide.
- **N-ary tidy split tree:** Directional drop-zone solver (left, right, top, bottom, center swap, armed outer edge bands), live collinear divider resizing with magnetic `1/2`, `1/3`, and `2/3` stops, and live mini-map geometry (`<SplitMiniMap />`).
- **Keyboard ergonomics:** `Escape` cancels mid-drag or mid-resize; `⌘Z` / `Ctrl+Z` restores up to 12 prior layouts.

## Install

```bash
npm install @cristicretu/split-morph
```

## Usage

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
  const ctrl = useSplitWorkspace({ items: ['a', 'b', 'c'] });
  const state = useSplitState(ctrl);

  return (
    <SplitWorkspace
      controller={ctrl}
      style={{ width: '100vw', height: '100vh' }}
      renderPane={(pane, handleProps) => (
        <div>
          <header {...handleProps}>{pane.id}</header>
          <main>Content for {pane.id}</main>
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

Headless usage (no React required) is available from `@cristicretu/split-morph/core`:

```ts
import {
  createSplitController,
  hitTestDropTarget,
  insertPane,
  removePane,
  resizeDivider,
  solveMiniMap,
  solveTree,
} from '@cristicretu/split-morph/core';
```

## Bundle Size

| Entry | Raw | Gzip (level 9) | Brotli |
| :--- | ---: | ---: | ---: |
| `@cristicretu/split-morph` (`dist/index.js`) | 11,916 B | 6,141 B (6.00 KB) | 5,593 B |
| `@cristicretu/split-morph/core` (`dist/core.js`) | 8,512 B | 4,543 B (4.44 KB) | 4,191 B |

## Development

```bash
npm run dev       # Interactive playground on http://127.0.0.1:5214
npm test          # Vitest suite (tree invariants, drop targets, springs, undo, size gate)
npm run build     # Build library bundles + TypeScript declarations + demo
npm run size      # Verify <= 6 KB gzipped ceiling
```

## License

MIT
