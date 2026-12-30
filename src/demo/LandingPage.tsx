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
  SplitSidebar, SplitSidebarRow, SplitWorkspace, useSplitWorkspace,
} from '@cristicretu/split-morph';

export function App() {
  const ctrl = useSplitWorkspace({
    items: ['proration.ts', 'attention.pdf', 'release-notes.md'],
    centerAction: 'tab',
    maxMountedTabs: 5,
    storageKey: 'workspace',
  });

  return (
    <SplitWorkspace
      controller={ctrl}
      renderPane={(pane, handle, helpers) => (
        <TabBar pane={pane} handle={handle} helpers={helpers} />
      )}
      renderTab={(id) => (
        <div data-sm-scroll=""><Viewer id={id} /></div>
      )}
    >
      <SplitSidebar>
        {ctrl.getState().items.map((id) => (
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
      <SplitPanel id="nav" defaultSize={220} minSize={140} snap>Sidebar</SplitPanel>
      <SplitPanel id="editor" minSize={240}>Editor</SplitPanel>
      <SplitPanel id="inspector" defaultSize={240} minSize={160} snap>Inspector</SplitPanel>
    </SplitGroup>
  );
}`,
  core: `import { createSplitController, resourceIdOf } from '@cristicretu/split-morph/core';

const ctrl = createSplitController({
  items: ['attention.pdf', 'notes.md'],
  centerAction: 'tab',
  onResizeEnd: (rects) => terminal.fit(rects),
});

const copy = ctrl.duplicate('attention.pdf', { side: 'right' });
resourceIdOf(copy); // 'attention.pdf'
ctrl.floatPane(copy);`,
} as const;

type CodeTab = keyof typeof CODE_SNIPPETS;

function InlineGroupDemo() {
  const [showNav, setShowNav] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [sizes, setSizes] = useState<Record<string, number>>({});

  return (
    <div className="micro-demo">
      {(!showNav || !showInspector) && (
        <div className="micro-demo-restore">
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
      )}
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
          <div className="micro-panel-meta">{sizes.nav ? `${Math.round(sizes.nav)} px` : '170 px'}</div>
        </SplitPanel>
        <SplitPanel id="editor" minSize={180} className="micro-panel">
          <div className="micro-panel-head">Editor</div>
          <div className="micro-panel-meta">{sizes.editor ? `${Math.round(sizes.editor)} px` : 'flex'}</div>
        </SplitPanel>
        <SplitPanel id="inspector" defaultSize={180} minSize={110} snap visible={showInspector} className="micro-panel is-muted">
          <div className="micro-panel-head">Inspector</div>
          <div className="micro-panel-meta">{sizes.inspector ? `${Math.round(sizes.inspector)} px` : '180 px'}</div>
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
    ctrl.fromJSON({
      v: 1,
      items: st.items.includes('spec-pdf#2') ? st.items : [...st.items, 'spec-pdf#2'],
      tree: insertPane(createLeaf('spec-pdf'), 'spec-pdf', 'spec-pdf#2', 'right'),
      focusedId: 'spec-pdf#2',
      maximizedId: null,
      constraints: {},
    });
    const scrollCopyToP3 = (tries = 0) => {
      const sc = document.querySelector<HTMLElement>('[data-sm-tab-slot="spec-pdf#2"] [data-sm-scroll]');
      const p3 = sc?.querySelector<HTMLElement>('[data-pdf-page="3"]');
      if (sc && p3) {
        sc.scrollTop = Math.max(0, p3.offsetTop - 14);
        sc.dispatchEvent(new Event('scroll', { bubbles: true }));
      } else if (tries < 20) {
        window.setTimeout(() => scrollCopyToP3(tries + 1), 60);
      }
    };
    requestAnimationFrame(() => scrollCopyToP3());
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
    ctrl.floatPane(ctrl.getState().focusedId);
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
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="1" y="2" width="6" height="12" rx="1.6" fill="currentColor" />
            <rect x="8.8" y="2" width="6.2" height="5.2" rx="1.5" fill="currentColor" opacity="0.45" />
            <rect x="8.8" y="8.8" width="6.2" height="5.2" rx="1.5" fill="currentColor" opacity="0.24" />
          </svg>
          <span>split-morph</span>
        </div>
        <nav className="lp-nav-links" aria-label="Primary">
          <a href="#usage">Usage</a>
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
            Drag sidebar rows into live splits, keep heavy PDFs mounted across tear-offs, and resize with springs.
          </p>
          <div className="lp-hero-actions">
            <button type="button" className="lp-install" onClick={copyInstall}>
              <code>npm i @cristicretu/split-morph</code>
              <span className="lp-install-copy">{copiedInstall ? 'Copied' : 'Copy'}</span>
            </button>
            <button type="button" className="lp-secondary-btn" onClick={onOpenFullScreen}>
              Full screen
            </button>
          </div>
        </section>

        <section className="lp-stage-wrap" aria-label="Interactive workspace demo">
          <div className="lp-stage-toolbar">
            <div className="lp-stage-controls">
              <button type="button" className="lp-chip" onClick={runAddSplit}>
                Split
              </button>
              <button type="button" className="lp-chip" onClick={runDuplicatePdf}>
                Side-by-side PDF
              </button>
              <button type="button" className="lp-chip" onClick={runToggleFloat}>
                {floatingActive ? 'Dock' : 'Float'}
              </button>
              <button type="button" className="lp-chip" onClick={runReset}>
                Reset
              </button>
            </div>
            <span className="lp-stage-hint">Drag any file across the border</span>
          </div>

          <div className="lp-stage-frame">
            <WorkspaceDemo embedded initialSplit onController={handleCtrl} />
          </div>
        </section>

        <section className="lp-pillars">
          <div className="lp-pillar">
            <h3>Zero reflow</h3>
            <p>GPU transforms lock inner width while panes slide.</p>
          </div>
          <div className="lp-pillar">
            <h3>Zero remounts</h3>
            <p>Flat LRU tab pool keeps PDFs and editors alive.</p>
          </div>
          <div className="lp-pillar">
            <h3>Zero dependencies</h3>
            <p>Three tree-shakeable entries starting at 3.91 KB.</p>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-section-head">
            <h2 className="lp-h2">SplitGroup</h2>
            <span className="lp-muted-meta">3.91 KB gzipped · drag seams or double-click</span>
          </div>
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

        <section className="lp-sizes" aria-label="Bundle sizes">
          <div className="lp-size-item">
            <span className="lp-size-val">3.91 KB</span>
            <code>split-morph/group</code>
          </div>
          <div className="lp-size-item">
            <span className="lp-size-val">11.46 KB</span>
            <code>split-morph/core</code>
          </div>
          <div className="lp-size-item">
            <span className="lp-size-val">17.19 KB</span>
            <code>split-morph</code>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <span>MIT · Cristian Cretu</span>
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
