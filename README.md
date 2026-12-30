<img src=".github/header.webp" alt="split-morph. Drag a sidebar row into a live split pane." width="100%">

# split-morph

[![CI](https://github.com/cristicretu/split-morph/actions/workflows/ci.yml/badge.svg)](https://github.com/cristicretu/split-morph/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@cristicretu/split-morph)](https://www.npmjs.com/package/@cristicretu/split-morph)

**[Live Playground & Docs →](https://cristicretu.github.io/split-morph/)**

Bidirectional sidebar-row to live-split-pane drag physics, zero-remount LRU tab groups, floating overlay panes, and resizable split panels in one zero-dependency TypeScript + React package.

Drag any row across the sidebar edge and watch it morph into a floating live pane while existing panes step back (`0.93x`) and slide apart with zero DOM text reflow. Drag any pane back into the sidebar to morph it back into a row.

## Install

```bash
npm install @cristicretu/split-morph
```

**Agent skill:**

```bash
npx skills add cristicretu/split-morph
```

## Three entry points

| Entry | Gzip | Brotli | Dependencies | Use when |
| :--- | ---: | ---: | ---: | :--- |
| **`@cristicretu/split-morph/group`** | **3.91 KB** | **3.56 KB** | **0** | Drop-in declarative `<SplitGroup>` + `<SplitPanel>` (replaces Allotment / `react-resizable-panels`) |
| **`@cristicretu/split-morph/core`** | **11.46 KB** | **10.46 KB** | **0** | Headless binary split tree, critically-damped springs, LRU state, serialization, external DnD bridge |
| **`@cristicretu/split-morph`** | **17.18 KB** | **15.51 KB** | **0** | Full React workspace with sidebar ↔ pane morph, zero-remount tab pool, floating panes, RTL, and a11y |

Compare with stitching separate packages together:

| Library | Gzip | Dependencies |
| :--- | ---: | ---: |
| `react-resizable-panels` | ~10 KB | 0 |
| `allotment` | ~14 KB | 1+ |
| `@dnd-kit/core` + `sortable` | ~16 KB | 2+ |
| `dockview` | ~45 KB | 0 |

## Quick start: Docking workspace

Pass `renderTab` so heavy viewers (PDF.js canvases, Monaco editors, terminals, iframes) live in a flat keyed layer and **never remount** across tab switches, pane splits, tear-offs, or floating overlays:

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
    items: ['proration.ts', 'invoice-spec.pdf', 'release-notes.md'],
    centerAction: 'tab',
    maxMountedTabs: 5,        // bounded LRU; older hidden tabs evict cleanly
    storageKey: 'workspace',  // optional localStorage persistence
    ssr: true,                // defer storage, matchMedia & dir="rtl" reads until mount
    onTabEvict: (id) => releaseViewerMemory(id),
    onResizeEnd: (rects) => terminal.fit(rects),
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
      renderTab={(id) => (
        <div data-sm-scroll="" style={{ height: '100%', overflow: 'auto' }}>
          <DocumentViewer id={id} />
        </div>
      )}
      renderMorphCard={(id, s) => <PreviewCard id={id} morph={s.drag.morph} />}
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

## Standalone resizable panels (`3.91 KB` gzipped)

```tsx
import { SplitGroup, SplitPanel } from '@cristicretu/split-morph/group';

export function EditorLayout() {
  return (
    <SplitGroup direction="horizontal" style={{ width: '100vw', height: '100vh' }}>
      <SplitPanel id="nav" defaultSize={240} minSize={160} maxSize={420} snap>
        Navigation
      </SplitPanel>
      <SplitPanel id="editor" minSize={320}>
        Editor
      </SplitPanel>
      <SplitPanel id="inspector" defaultSize={280} minSize={180} snap>
        Inspector
      </SplitPanel>
    </SplitGroup>
  );
}
```

## Built for real editor edge cases

- **Zero text reflow mid-slide:** Panes animate via GPU `transform: translate3d` while locking inner `bodyW` and `bodyH` to resting dimensions.
- **Zero-remount LRU tab pool & async multi-scroller restore:** Inactive tabs within `maxMountedTabs` hide with `content-visibility: hidden` + `contain: strict` (`0 ms` layout/paint). Evicted tabs snapshot all keyed `[data-sm-scroll="..."]` containers and restore them asynchronously via `ResizeObserver` / `MutationObserver` when delayed PDF/virtualized heights arrive — aborting immediately if the user scrolls. Pass `containTabs={false}` if popovers need to overflow a tab without portals.
- **Open the same file twice:** Call `ctrl.duplicate('invoice-spec.pdf', { side: 'right' })` to create `'invoice-spec.pdf#2'` with an independent scroll position, and map back to the base document with `resourceIdOf(id)`.
- **Floating overlay panes:** Pop any pane out with `ctrl.floatPane(id)`, drag it freely (clamped so headers remain reachable, zero remount), and return it to the split tree with `ctrl.dockPane(id)`.
- **Ultrawide fixed panels & narrow auto-fold:** Mark side panels `constraints: { inspector: { fixed: true } }` to hold exact pixel widths when the window grows. On extreme narrow viewports, unfocused panes auto-fold into `36 px` strips (`pane.folded`, `[data-sm-folded]`) and unfold automatically on focus.
- **Safe `Escape`, multi-workspace scoping & transformed ancestors:** Ignores `defaultPrevented` `Escape` events (so modals and `⌘K` menus win), scopes keyboard shortcuts to the focused `<SplitWorkspace>`, and renders the floating morph card in root-local coordinates so CSS-transformed ancestors and Shadow DOM never offset it.
- **Persistence, migrations & accessibility:** `storageKey` supports `ssr: true`, `migrate(raw)`, and `pruneStaleIds` (strips removed panel IDs after deploys). Ships with `dir="rtl"` mirroring, keyboard `focusDirection()`, `movePane()`, `cycleTab()`, ARIA separators, and an `aria-live="polite"` status region.
- **Universal DnD & iframe drag shield:** PointerEvent mouse/touch/pen isolation by `pointerId`, native HTML5 drag-in (`text/split-morph`), `ctrl.dragExternal(id, x, y)` for `@dnd-kit` / custom sensors, and automatic `pointer-events: none` shielding over iframes during drags.

## Performance

Measured on Node `v24.9.0` (Apple Silicon, 6-pane nested tree, 50 sidebar items, production ESM `dist/core.js`):

| Hot path | Time / op | Ops / sec |
| :--- | ---: | ---: |
| `hitTestDropTarget(6 panes)` | 0.15 µs | 6,822,544 |
| `springSettleFrame(6 panes)` | 0.53 µs | 1,884,777 |
| `resizeDividerWithSnap(6 panes)` | 0.59 µs | 1,705,533 |
| `solveTree(6 panes)` | 0.86 µs | 1,164,091 |
| `dragFrame(move + step, 6 panes)` | 1.84 µs | 544,882 |

## Agent & LLM docs

- Agent skill: [SKILL.md](./SKILL.md) (`npx skills add cristicretu/split-morph`)
- Concise API reference: [llms.txt](./llms.txt)

## Development

```bash
npm run dev       # Landing page & live interactive playground on http://127.0.0.1:5214
npm test          # Vitest suite (35 tests + 50,000-step randomized fuzzer + size ceilings)
npm run build     # Build ESM bundles, .d.ts declarations, and static site
npm run size      # Verify gzip/brotli ceilings (index / core / group)
```

## License

[MIT](LICENSE)
