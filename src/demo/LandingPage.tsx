import { useCallback, useState } from 'react';
import {
  SplitGroup,
  SplitPanel,
  createLeaf,
  insertPane,
  listOpenItems,
  listPanes,
  type SplitController,
} from '../lib';
import { ITEMS } from './data';
import { WorkspaceDemo } from './WorkspaceDemo';

const CODE_SNIPPETS = {
  workspace: `import {
  SplitMiniMap, SplitSidebar, SplitSidebarRow, SplitWorkspace,
  useSplitState, useSplitWorkspace,
} from '@cristicretu/split-morph';

export function App() {
  const ctrl = useSplitWorkspace({
    items: ['proration.ts', 'invoice-spec.pdf', 'release-notes.md'],
    centerAction: 'tab',
    maxMountedTabs: 5,
    storageKey: 'workspace-v1',
    ssr: true,
  });
  const state = useSplitState(ctrl);

  return (
    <SplitWorkspace
      controller={ctrl}
      headerHeight={36}
      style={{ width: '100vw', height: '100vh' }}
      renderPane={(pane, handleProps, { tabHandleProps }) => (
        <header {...handleProps}>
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
    >
      <SplitSidebar style={{ width: 240 }}>
        <SplitMiniMap tree={state.shownTree} focusedId={state.focusedId} />
        {state.items.map((id) => (
          <SplitSidebarRow key={id} id={id}>{id}</SplitSidebarRow>
        ))}
      </SplitSidebar>
    </SplitWorkspace>
  );
}`,
  group: `import { SplitGroup, SplitPanel } from '@cristicretu/split-morph/group';

export function Layout() {
  return (
    <SplitGroup direction="horizontal" style={{ height: '100vh' }}>
      <SplitPanel id="nav" defaultSize={240} minSize={160} snap>
        Navigation
      </SplitPanel>
      <SplitPanel id="editor" minSize={280}>
        Editor
      </SplitPanel>
      <SplitPanel id="inspector" defaultSize={260} minSize={180} snap>
        Inspector
      </SplitPanel>
    </SplitGroup>
  );
}`,
  core: `import { createSplitController, resourceIdOf } from '@cristicretu/split-morph/core';

const ctrl = createSplitController({
  items: ['spec.pdf', 'notes.md'],
  centerAction: 'tab',
  constraints: { sidebar: { fixed: true, minW: 220 } },
  onResizeEnd: (rects) => terminal.fit(rects),
});

// Open the same file twice with independent scroll positions
const copyId = ctrl.duplicate('spec.pdf', { side: 'right' });
resourceIdOf(copyId); // -> 'spec.pdf'

// Pop out to a draggable overlay, then dock back
ctrl.floatPane(copyId);
ctrl.dockPane(copyId, { side: 'bottom' });`,
} as const;

type CodeTab = keyof typeof CODE_SNIPPETS;

function InlineGroupDemo() {
  const [showNav, setShowNav] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [sizes, setSizes] = useState<Record<string, number>>({});

  return (
    <div className="micro-demo">
      <div className="micro-demo-bar">
        <span className="micro-demo-caption">
          Drag a divider, double-click to reset, or drag past half of minSize to snap closed.
        </span>
        <div className="micro-demo-actions">
          {!showNav && (
            <button type="button" className="lp-chip" onClick={() => setShowNav(true)}>
              Show sidebar
            </button>
          )}
          {!showInspector && (
            <button type="button" className="lp-chip" onClick={() => setShowInspector(true)}>
              Show inspector
            </button>
          )}
        </div>
      </div>
      <SplitGroup
        direction="horizontal"
        className="micro-group"
        onResize={setSizes}
        onSnapChange={(id, vis) => {
          if (id === 'nav') setShowNav(vis);
          if (id === 'inspector') setShowInspector(vis);
        }}
      >
        <SplitPanel id="nav" defaultSize={170} minSize={110} snap visible={showNav} className="micro-panel is-muted">
          <div className="micro-panel-head">Sidebar</div>
          <div className="micro-panel-meta">{sizes.nav ? `${Math.round(sizes.nav)} px` : '170 px'} · snap</div>
        </SplitPanel>
        <SplitPanel id="editor" minSize={180} className="micro-panel">
          <div className="micro-panel-head">Editor</div>
          <div className="micro-panel-meta">{sizes.editor ? `${Math.round(sizes.editor)} px` : 'flex'} · min 180</div>
        </SplitPanel>
        <SplitPanel id="inspector" defaultSize={180} minSize={110} snap visible={showInspector} className="micro-panel is-muted">
          <div className="micro-panel-head">Inspector</div>
          <div className="micro-panel-meta">{sizes.inspector ? `${Math.round(sizes.inspector)} px` : '180 px'} · snap</div>
        </SplitPanel>
      </SplitGroup>
    </div>
  );
}

export function LandingPage({ onOpenFullScreen }: { onOpenFullScreen: () => void }) {
  const [ctrl, setCtrl] = useState<SplitController | null>(null);
  const [copiedInstall, setCopiedInstall] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [codeTab, setCodeTab] = useState<CodeTab>('workspace');
  const [floatingActive, setFloatingActive] = useState(false);

  const handleCtrl = useCallback((c: SplitController) => {
    setCtrl(c);
  }, []);

  const copyInstall = () => {
    navigator.clipboard?.writeText('npm i @cristicretu/split-morph').catch(() => {});
    setCopiedInstall(true);
    window.setTimeout(() => setCopiedInstall(false), 1500);
  };

  const copySnippet = () => {
    navigator.clipboard?.writeText(CODE_SNIPPETS[codeTab]).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1500);
  };

  const runAddSplit = () => {
    if (!ctrl) return;
    const st = ctrl.getState();
    const open = new Set(listOpenItems(st.tree));
    const next = ITEMS.find((i) => !open.has(i.id))?.id ?? 'spec-pdf';
    ctrl.addPane(next, { side: listPanes(st.tree).length >= 2 ? 'bottom' : 'right' });
  };

  const runDuplicatePdf = () => {
    if (!ctrl) return;
    const st = ctrl.getState();
    const open = listOpenItems(st.tree);
    const existingCopy = open.find((id) => id.startsWith('spec-pdf#'));
    if (open.includes('spec-pdf') && existingCopy) {
      ctrl.select(existingCopy);
      return;
    }
    // Show a clean side-by-side PDF pair instead of stacking cramped copies
    ctrl.fromJSON({
      v: 1,
      items: st.items.includes('spec-pdf#2') ? st.items : [...st.items, 'spec-pdf#2'],
      tree: insertPane(createLeaf('spec-pdf'), 'spec-pdf', 'spec-pdf#2', 'right'),
      focusedId: 'spec-pdf#2',
      maximizedId: null,
      constraints: {},
    });
    // Scroll the right copy cleanly to Page 4 so independent scrolling is visible immediately
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const sc = document.querySelector<HTMLElement>('[data-sm-tab-slot="spec-pdf#2"] [data-sm-scroll]');
        const p4 = sc?.querySelector<HTMLElement>('[data-pdf-page="4"]');
        if (sc && p4) {
          sc.scrollTop = Math.max(0, p4.offsetTop - 14);
          sc.dispatchEvent(new Event('scroll', { bubbles: true }));
        }
      });
    });
  };

  const runToggleFloat = () => {
    if (!ctrl) return;
    const st = ctrl.getState();
    const floats = Object.keys(st.floating);
    if (floats.length > 0) {
      ctrl.dockPane(floats[0], { side: 'right' });
      setFloatingActive(false);
      return;
    }
    if (listOpenItems(st.tree).length < 2) {
      ctrl.addPane('release', { side: 'right' });
    }
    const target = ctrl.getState().focusedId;
    ctrl.floatPane(target);
    setFloatingActive(true);
  };

  const runReset = () => {
    if (!ctrl) return;
    ctrl.fromJSON({
      v: 1,
      items: ITEMS.map((i) => i.id),
      tree: insertPane(createLeaf('proration'), 'proration', 'release', 'right'),
      focusedId: 'proration',
      maximizedId: null,
      constraints: {},
    });
    setFloatingActive(false);
  };

  return (
    <div className="lp-page">
      <header className="lp-nav">
        <div className="lp-brand">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="1" y="2" width="6" height="12" rx="1.6" fill="currentColor" />
            <rect x="8.8" y="2" width="6.2" height="5.2" rx="1.5" fill="currentColor" opacity="0.45" />
            <rect x="8.8" y="8.8" width="6.2" height="5.2" rx="1.5" fill="currentColor" opacity="0.24" />
          </svg>
          <span>split-morph</span>
        </div>
        <nav className="lp-nav-links" aria-label="Primary">
          <a href="#usage">Usage</a>
          <a href="#size">Size</a>
          <button type="button" className="lp-nav-btn" onClick={onOpenFullScreen}>
            Full screen
          </button>
          <a href="https://github.com/cristicretu/split-morph" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
      </header>

      <main>
        <section className="lp-hero">
          <h1 className="lp-h1">Split panes that feel physical.</h1>
          <p className="lp-lead">
            Drag a row out of a sidebar and watch it morph into a live pane. Zero-remount tabs, critically-damped
            springs, and resizable split groups in one zero-dependency React package.
          </p>
          <div className="lp-hero-actions">
            <button type="button" className="lp-install" onClick={copyInstall}>
              <code>npm i @cristicretu/split-morph</code>
              <span className="lp-install-copy">{copiedInstall ? 'Copied' : 'Copy'}</span>
            </button>
            <button type="button" className="lp-secondary-btn" onClick={onOpenFullScreen}>
              Open full screen
            </button>
          </div>
        </section>

        <section className="lp-stage-wrap" aria-label="Interactive workspace demo">
          <div className="lp-stage-toolbar">
            <div className="lp-stage-controls">
              <button type="button" className="lp-chip" onClick={runAddSplit}>
                Split pane
              </button>
              <button type="button" className="lp-chip" onClick={runDuplicatePdf}>
                Duplicate PDF
              </button>
              <button type="button" className="lp-chip" onClick={runToggleFloat}>
                {floatingActive ? 'Dock pane' : 'Float pane'}
              </button>
              <button type="button" className="lp-chip" onClick={() => ctrl?.undo()}>
                Undo
              </button>
              <button type="button" className="lp-chip" onClick={runReset}>
                Reset
              </button>
            </div>
            <span className="lp-stage-hint">
              Drag any file across the sidebar edge, or drag a pane back into the list.
            </span>
          </div>

          <div className="lp-stage-frame">
            <WorkspaceDemo embedded initialSplit onController={handleCtrl} />
          </div>
        </section>

        <section className="lp-section">
          <h2 className="lp-h2">Built for the edge cases real editors hit</h2>
          <div className="lp-list">
            <div className="lp-list-row">
              <h3>No text reflow while panes slide</h3>
              <p>
                Every pane moves via GPU <code>transform: translate3d</code> while locking inner width and height to its
                resting dimensions. Code and prose stay still while neighboring splits open and close.
              </p>
            </div>
            <div className="lp-list-row">
              <h3>Zero-remount LRU tab pool</h3>
              <p>
                Pass <code>renderTab</code> to keep PDF canvases, editors, and iframes in a flat keyed layer across tab
                switches, tear-offs, floating overlays, and splits. Tabs beyond <code>maxMountedTabs</code> evict
                cleanly and restore multiple scroll containers asynchronously when reopened.
              </p>
            </div>
            <div className="lp-list-row">
              <h3>Ultrawide, narrow, and nested layouts</h3>
              <p>
                Mark side panels <code>fixed: true</code> so they hold exact pixel widths on wide displays, let narrow
                viewports auto-fold unfocused panes into 36 px strips, open the same document twice with{' '}
                <code>duplicate()</code>, and settle heavy terminals once via <code>onResizeEnd</code>.
              </p>
            </div>
          </div>
        </section>

        <section className="lp-section">
          <h2 className="lp-h2">Need only resizable panels?</h2>
          <p className="lp-prose">
            Import <code>@cristicretu/split-morph/group</code> on its own at <strong>3.91 KB</strong> gzipped. Pixel
            default sizes, snap-to-collapse, magnetic 1/2 and 1/3 stops, SSR flex first paint, and keyboard separators.
          </p>
          <InlineGroupDemo />
        </section>

        <section className="lp-section" id="usage">
          <div className="lp-section-head">
            <h2 className="lp-h2">Usage</h2>
            <div className="lp-code-tabs" role="tablist">
              {(['workspace', 'group', 'core'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={codeTab === tab}
                  className={`lp-code-tab ${codeTab === tab ? 'is-active' : ''}`}
                  onClick={() => setCodeTab(tab)}
                >
                  {tab === 'workspace' ? 'Workspace' : tab === 'group' ? 'SplitGroup' : 'Headless'}
                </button>
              ))}
            </div>
          </div>
          <div className="lp-code-wrap">
            <button type="button" className="lp-code-copy" onClick={copySnippet}>
              {copiedCode ? 'Copied' : 'Copy'}
            </button>
            <pre className="lp-code">
              <code>{CODE_SNIPPETS[codeTab]}</code>
            </pre>
          </div>
        </section>

        <section className="lp-section" id="size">
          <h2 className="lp-h2">Footprint</h2>
          <p className="lp-prose">
            Zero runtime dependencies. Measured with <code>gzip -9</code> and Brotli on production ESM builds.
          </p>
          <table className="lp-table">
            <thead>
              <tr>
                <th>Package / Entry</th>
                <th className="num">Gzip</th>
                <th className="num">Brotli</th>
                <th className="num">Deps</th>
              </tr>
            </thead>
            <tbody>
              <tr className="is-ours">
                <td><code>@cristicretu/split-morph/group</code></td>
                <td className="num">3.91 KB</td>
                <td className="num">3.56 KB</td>
                <td className="num">0</td>
              </tr>
              <tr className="is-ours">
                <td><code>@cristicretu/split-morph/core</code></td>
                <td className="num">11.46 KB</td>
                <td className="num">10.46 KB</td>
                <td className="num">0</td>
              </tr>
              <tr className="is-ours">
                <td><code>@cristicretu/split-morph</code></td>
                <td className="num">17.14 KB</td>
                <td className="num">15.48 KB</td>
                <td className="num">0</td>
              </tr>
              <tr>
                <td>react-resizable-panels</td>
                <td className="num">~10 KB</td>
                <td className="num">—</td>
                <td className="num">0</td>
              </tr>
              <tr>
                <td>allotment</td>
                <td className="num">~14 KB</td>
                <td className="num">—</td>
                <td className="num">1+</td>
              </tr>
              <tr>
                <td>@dnd-kit/core + sortable</td>
                <td className="num">~16 KB</td>
                <td className="num">—</td>
                <td className="num">2+</td>
              </tr>
              <tr>
                <td>dockview</td>
                <td className="num">~45 KB</td>
                <td className="num">—</td>
                <td className="num">0</td>
              </tr>
            </tbody>
          </table>
        </section>
      </main>

      <footer className="lp-footer">
        <span>MIT License · Cristian Cretu</span>
        <div className="lp-footer-links">
          <a href="https://github.com/cristicretu/split-morph" target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a href="https://www.npmjs.com/package/@cristicretu/split-morph" target="_blank" rel="noreferrer">
            npm
          </a>
          <a href="https://github.com/cristicretu/split-morph/blob/main/SKILL.md" target="_blank" rel="noreferrer">
            SKILL.md
          </a>
          <a href="https://github.com/cristicretu/split-morph/blob/main/llms.txt" target="_blank" rel="noreferrer">
            llms.txt
          </a>
        </div>
      </footer>
    </div>
  );
}
