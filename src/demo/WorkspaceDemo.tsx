import { lazy, memo, Suspense, useEffect, useRef, useState } from 'react';
import {
  SplitMiniMap,
  SplitSidebar,
  SplitSidebarRow,
  SplitWorkspace,
  createLeaf,
  insertPane,
  listOpenItems,
  listPanes,
  resourceIdOf,
  useSplitSelector,
  useSplitState,
  useSplitWorkspace,
  type PaneHandleProps,
  type PaneHelpers,
  type PaneRenderState,
  type SplitController,
  type SplitWorkspaceState,
} from '../lib';
import {
  ALL_ITEMS,
  CODE_LINES,
  DIFF_LINES,
  EXTRA_ITEMS,
  ITEMS,
  LOG_LINES,
  SQL_LINES,
  WEBHOOK_LINES,
  type ItemKind,
  type WorkspaceItem,
} from './data';
const PdfViewer = lazy(() => import('./PdfViewer').then((m) => ({ default: m.PdfViewer })));

const BASE_ITEMS = Object.fromEntries(ALL_ITEMS.map((item) => [item.id, item])) as Record<string, WorkspaceItem>;
const EMPTY_SET = new Set<string>();

function getItem(id: string): WorkspaceItem {
  const base = resourceIdOf(id);
  if (BASE_ITEMS[base]) return base === id ? BASE_ITEMS[base] : { ...BASE_ITEMS[base], id };
  return { id, title: `${id}.md`, folder: 'notes', kind: 'doc' };
}

function FileIcon({ kind, className }: { kind: ItemKind; className?: string }) {
  if (kind === 'pdf') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M3.75 2.25h5.5l3 3v8.5h-8.5v-11.5z" strokeLinejoin="round" />
        <path d="M9 2.25v3.25h3.25M5.75 9.25h4.5M5.75 11.5h3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (kind === 'doc') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M3.75 2.25h5.5l3 3v8.5h-8.5v-11.5z" strokeLinejoin="round" />
        <path d="M5.75 8.25h4.5M5.75 10.75h3" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'diff') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M5.5 4.25v4M3.5 6.25h4M3.5 11.5h4M10.5 4.25v7.25" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'log') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="2" y="2.75" width="12" height="10.5" rx="2" />
        <path d="M4.75 6.25L7 8l-2.25 1.75M8.5 9.75h2.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (kind === 'sql') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
        <ellipse cx="8" cy="4.25" rx="5" ry="1.85" />
        <path d="M3 4.25v7.5c0 1.02 2.24 1.85 5 1.85s5-.83 5-1.85v-7.5" />
        <path d="M3 8c0 1.02 2.24 1.85 5 1.85S13 9.02 13 8" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M5.25 4.75L2.5 8l2.75 3.25M10.75 4.75L13.5 8l-2.75 3.25M8.85 3.5l-1.7 9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const PaneBody = memo(function PaneBody({
  id,
  noteText,
  onNoteChange,
}: {
  id: string;
  noteText?: string;
  onNoteChange?: (id: string, value: string) => void;
}) {
  const base = resourceIdOf(id);
  if (base === 'spec-pdf') {
    return (
      <Suspense fallback={<div className="pdf-shell"><div className="pdf-loading" style={{ textAlign: 'center' }}>Loading PDF…</div></div>}>
        <PdfViewer />
      </Suspense>
    );
  }

  if (!BASE_ITEMS[base]) {
    return (
      <div className="pane-body" data-sm-scroll="">
        <textarea
          className="note-editor"
          placeholder="Write notes..."
          value={noteText ?? ''}
          onChange={(e) => onNoteChange?.(id, e.target.value)}
          spellCheck={false}
        />
      </div>
    );
  }

  if (base === 'proration') {
    return (
      <div className="pane-body" data-sm-scroll="">
        <div className="code-block">
          {CODE_LINES.map((line) => (
            <div className="code-line" key={line.n}>
              <span className="line-no">{line.n}</span>
              <span>
                {line.tokens.map(([txt, cls], idx) => (
                  <span key={idx} className={cls ? `tok-${cls}` : undefined}>
                    {txt}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (base === 'release') {
    return (
      <div className="pane-body" data-sm-scroll="">
        <div className="doc-view">
          <h1>Q3 Billing Rollout</h1>
          <p className="doc-meta">Updated Tuesday · Owner: Hannah Park</p>
          <p>
            Mid-cycle plan upgrades now prorate down to the minute and apply half-even rounding on invoice tax lines so
            credit notes reconcile cleanly with monthly exports.
          </p>
          <h2>Pre-flight checklist</h2>
          <ul className="doc-list">
            <li>
              <span className="check-box done">
                <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M2 5.2L4.2 7.4L8.2 2.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span>Backfill seat_limit column across active organizations</span>
            </li>
            <li>
              <span className="check-box done">
                <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M2 5.2L4.2 7.4L8.2 2.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span>Verify banker rounding against 1,400 historical invoices</span>
            </li>
            <li>
              <span className="check-box" />
              <span>Enable webhook retry backoff for 429 partner responses</span>
            </li>
            <li>
              <span className="check-box" />
              <span>Roll out to 10% of staging workspaces before Friday cutover</span>
            </li>
          </ul>
        </div>
      </div>
    );
  }

  if (base === 'diff') {
    return (
      <div className="pane-body" data-sm-scroll="">
        <div className="diff-block">
          {DIFF_LINES.map((row, idx) => (
            <div key={idx} className={`diff-row ${row.sign === '+' ? 'add' : row.sign === '-' ? 'del' : ''}`}>
              <span className="diff-num">{row.oldN}</span>
              <span className="diff-num">{row.newN}</span>
              <span className="diff-sign">{row.sign}</span>
              <span>{row.text}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (base === 'server') {
    return (
      <div className="pane-body" data-sm-scroll="">
        <div className="log-block">
          {LOG_LINES.map((row, idx) => (
            <div className="log-row" key={idx}>
              <span className="log-time">{row.time}</span>
              <span className={`log-${row.level}`}>{row.msg}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const lines = base === 'webhook' ? WEBHOOK_LINES : SQL_LINES;
  return (
    <div className="pane-body" data-sm-scroll="">
      <div className="code-block">
        {lines.map((row) => (
          <div className="code-line" key={row.n}>
            <span className="line-no">{row.n}</span>
            <span className={row.kind ? `tok-${row.kind}` : undefined}>{row.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
});

function PaneChrome({
  pane,
  focused,
  isFloating,
  pinnedSet,
  canClose,
  canMaximize,
  inlineBody,
  noteText,
  onSelect,
  onClose,
  onPin,
  onMaximize,
  onDock,
  onNewTab,
  handleProps,
  helpers,
}: {
  pane: Pick<PaneRenderState, 'id' | 'tabs' | 'activeTab' | 'maximized'> & { folded?: boolean };
  focused: boolean;
  isFloating?: boolean;
  pinnedSet: Set<string>;
  canClose: boolean;
  canMaximize: boolean;
  inlineBody?: boolean;
  noteText?: string;
  onSelect?: (id: string) => void;
  onClose?: (id: string) => void;
  onPin?: (id: string) => void;
  onMaximize?: () => void;
  onDock?: () => void;
  onNewTab?: () => void;
  handleProps?: PaneHandleProps;
  helpers?: PaneHelpers;
}) {
  const activeItem = getItem(pane.activeTab);

  if (pane.folded) {
    return (
      <button
        type="button"
        className="pane-folded-strip"
        title={`Unfold ${activeItem.title}`}
        onClick={() => onSelect?.(pane.activeTab)}
      >
        <FileIcon kind={activeItem.kind} className="pane-tab-icon" />
        <span className="pane-folded-label">{activeItem.title}</span>
      </button>
    );
  }

  return (
    <div className="pane-shell">
      <div
        className={`pane-header has-tabs ${focused ? 'focused' : ''}`}
        data-pane-handle={pane.id}
        onDoubleClick={() => {
          if (canMaximize) onMaximize?.();
        }}
        {...handleProps}
      >
        <div
          className="pane-tabs"
          role="tablist"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              e.currentTarget.scrollLeft += e.deltaY;
            }
          }}
        >
          {pane.tabs.map((tabId) => {
            const tabItem = getItem(tabId);
            const isActive = tabId === pane.activeTab;
            const isPinned = pinnedSet.has(tabId);
            return (
              <div
                key={tabId}
                role="tab"
                aria-selected={isActive}
                data-sm-tab={tabId}
                data-sm-pinned={isPinned ? '' : undefined}
                className={`pane-tab ${isActive ? 'is-active' : ''} ${isPinned ? 'is-pinned' : ''}`}
                {...(helpers ? helpers.tabHandleProps(tabId) : undefined)}
                onContextMenu={(e) => {
                  if (!onPin) return;
                  e.preventDefault();
                  onPin(tabId);
                }}
                onMouseDown={(e) => {
                  if (e.button === 1 && canClose && !isPinned && onClose) {
                    e.preventDefault();
                    e.stopPropagation();
                    onClose(tabId);
                  }
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect?.(tabId);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <FileIcon kind={tabItem.kind} className="pane-tab-icon" />
                <span className="pane-tab-title">{tabItem.title}</span>
                {isPinned ? (
                  <span className="pane-pin-dot" aria-label="Pinned" />
                ) : (
                  canClose &&
                  onClose && (
                    <button
                      type="button"
                      className="pane-tab-close"
                      aria-label={`Close ${tabItem.title}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClose(tabId);
                      }}
                    >
                      <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.75">
                        <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" strokeLinecap="round" />
                      </svg>
                    </button>
                  )
                )}
              </div>
            );
          })}
          {onNewTab && (
            <button
              type="button"
              className="pane-add-tab"
              aria-label={`New tab in ${activeItem.title}`}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onNewTab();
              }}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7">
                <path d="M8 3.25v9.5M3.25 8h9.5" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>

        <div className="pane-actions">
          {isFloating && onDock ? (
            <button
              type="button"
              className="pane-btn"
              aria-label={`Dock ${activeItem.title}`}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={onDock}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.55">
                <rect x="2.25" y="3" width="11.5" height="10" rx="1.75" />
                <path d="M8 3v10" />
              </svg>
            </button>
          ) : (
            canMaximize &&
            onMaximize && (
              <button
                type="button"
                className={`pane-btn ${pane.maximized ? 'is-active' : ''}`}
                aria-label={pane.maximized ? 'Restore pane' : `Maximize ${activeItem.title}`}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={onMaximize}
              >
                {pane.maximized ? (
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M6 2.75V6H2.75M10 13.25V10h3.25" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M3.25 6.5V3.25H6.5M12.75 9.5v3.25H9.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            )
          )}
        </div>
      </div>
      {inlineBody &&
        (resourceIdOf(pane.activeTab) === 'spec-pdf' ? (
          <div className="pane-body">
            <div className="doc-view">
              <h1>Attention Is All You Need</h1>
              <p className="doc-meta">Vaswani et al. · 15 pages · PDF</p>
              <p>The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.</p>
            </div>
          </div>
        ) : (
          <PaneBody id={pane.activeTab} noteText={noteText} />
        ))}
    </div>
  );
}

function MorphCard({ id, state, noteText }: { id: string; state: SplitWorkspaceState; noteText?: string }) {
  const item = getItem(id);
  const { drag: d } = state;
  const m = Math.max(0, Math.min(1, d.morph));
  const scaleX = d.cardRect.w / Math.max(1, d.cardW);
  const scaleY = d.cardRect.h / Math.max(1, d.cardH);
  const scale = Math.min(scaleX, scaleY);

  return (
    <div className="morph-card-inner">
      <div className="morph-row-layer" style={{ opacity: Math.max(0, 1 - m * 2.1) }}>
        <FileIcon kind={item.kind} className="sb-row-icon" />
        <span className="sb-row-title">{item.title}</span>
      </div>
      <div
        className="morph-pane-layer"
        style={{
          width: d.cardW,
          height: d.cardH,
          transform: `scale(${scale})`,
          opacity: Math.max(0, Math.min(1, (m - 0.14) / 0.86)),
        }}
      >
        <PaneChrome
          pane={{ id, tabs: [id], activeTab: id, maximized: false }}
          focused={true}
          pinnedSet={EMPTY_SET}
          canClose={false}
          canMaximize={false}
          inlineBody={true}
          noteText={noteText}
        />
      </div>
    </div>
  );
}

const SidebarContent = memo(function SidebarContent({
  controller,
  embedded,
  onBack,
}: {
  controller: SplitController;
  embedded?: boolean;
  onBack?: () => void;
}) {
  const items = useSplitSelector((s) => s.items, controller);
  const shownTree = useSplitSelector((s) => s.shownTree, controller);
  const focusedId = useSplitSelector((s) => s.focusedId, controller);
  const canUndo = useSplitSelector((s) => s.canUndo, controller);

  const [copied, setCopied] = useState(false);
  const openItems = new Set(listOpenItems(shownTree));
  const openBase = new Set([...openItems].map(resourceIdOf));
  const focusedBase = resourceIdOf(focusedId);
  const sidebarItems = items.filter((id) => !id.includes('#'));
  const isSplit = listPanes(shownTree).length >= 2;
  const pendingExtras = EXTRA_ITEMS.filter((item) => !items.includes(item.id));

  const copyInstall = () => {
    navigator.clipboard?.writeText('npm i @cristicretu/split-morph').catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <SplitSidebar className="sidebar">
      <div className="sidebar-top">
        <span className="workspace-name">checkout-api</span>
        {onBack && (
          <button type="button" className="sidebar-back-btn" onClick={onBack}>
            Overview
          </button>
        )}
      </div>

      <div className="sidebar-section">
        <span className="section-label">Files</span>
        {isSplit && (
          <div className="minimap-wrap" data-sm-minimap="">
            <SplitMiniMap tree={shownTree} focusedId={focusedId} width={22} height={14} />
          </div>
        )}
      </div>

      <div className="sidebar-list">
        {sidebarItems.map((id) => {
          const item = getItem(id);
          const inSplit = openBase.has(id);
          const focused = focusedBase === id;
          return (
            <SplitSidebarRow key={id} id={id}>
              <div className={`sb-row ${focused ? 'is-focused' : inSplit ? 'in-split' : ''}`}>
                <FileIcon kind={item.kind} className="sb-row-icon" />
                <span className="sb-row-title">{item.title}</span>
                {inSplit && <span className="sb-row-dot" />}
              </div>
            </SplitSidebarRow>
          );
        })}

        {pendingExtras.length > 0 && (
          <div className="sidebar-extra">
            <div className="sidebar-section">
              <span className="section-label">Fixtures</span>
            </div>
            {pendingExtras.map((item) => (
              <div
                key={item.id}
                draggable
                data-ext-item={item.id}
                className="sb-row"
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/split-morph', item.id);
                  e.dataTransfer.setData('text/plain', item.id);
                  e.dataTransfer.effectAllowed = 'copyMove';
                }}
              >
                <FileIcon kind={item.kind} className="sb-row-icon" />
                <span className="sb-row-title">{item.title}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {!embedded && (
        <div className="sidebar-footer">
          <button type="button" className="install-pill" onClick={copyInstall}>
            <span>npm i @cristicretu/split-morph</span>
            {copied ? (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M2.2 6.3L4.8 8.9L9.8 3.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3">
                <rect x="4" y="4" width="6" height="6" rx="1.2" />
                <path d="M8 4V2.8A.8.8 0 007.2 2H2.8a.8.8 0 00-.8.8v4.4a.8.8 0 00.8.8H4" />
              </svg>
            )}
          </button>
          <div className="hints-row">
            <span className="hint-btn">
              <span className="kbd">Esc</span> cancel
            </span>
            <button type="button" className="hint-btn" disabled={!canUndo} onClick={() => controller.undo()}>
              <span className="kbd">⌘Z</span> undo
            </button>
          </div>
        </div>
      )}
    </SplitSidebar>
  );
});

declare global {
  interface Window {
    __smCtrl?: SplitController;
  }
}

export function WorkspaceDemo({
  embedded = false,
  isCapture = false,
  initialSplit = false,
  onBack,
  onController,
}: {
  embedded?: boolean;
  isCapture?: boolean;
  initialSplit?: boolean;
  onBack?: () => void;
  onController?: (ctrl: SplitController) => void;
}) {
  const controller = useSplitWorkspace({
    items: ITEMS.map((i) => i.id),
    initialTree: initialSplit ? insertPane(createLeaf('proration'), 'proration', 'release', 'right') : undefined,
    centerAction: isCapture ? 'swap' : 'tab',
    maxMountedTabs: 5,
    manualClock: isCapture,
  });
  const state = useSplitState(controller);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const noteSeq = useRef(1);
  const openItemCount = listOpenItems(state.tree).length;
  const openPaneCount = listPanes(state.tree).length;
  const pinnedSet = new Set(state.pinned);

  useEffect(() => {
    onController?.(controller);
  }, [controller, onController]);

  useEffect(() => {
    const expose = isCapture || window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
    if (expose) window.__smCtrl = controller;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === ']' || e.key === '[') { e.preventDefault(); controller.cycleTab(e.key === ']' ? 1 : -1); }
      else if (e.shiftKey && e.key.toLowerCase() === 'd') { e.preventDefault(); controller.duplicate(controller.getState().focusedId); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.shiftKey ? controller.movePane('left') : controller.focusDirection('left'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.shiftKey ? controller.movePane('right') : controller.focusDirection('right'); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.shiftKey ? controller.movePane('up') : controller.focusDirection('up'); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); e.shiftKey ? controller.movePane('down') : controller.focusDirection('down'); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (expose) delete window.__smCtrl;
    };
  }, [controller, isCapture]);

  const addNewTab = (paneId: string) => {
    const id = `note-${noteSeq.current++}`;
    setNotes((prev) => ({ ...prev, [id]: '' }));
    controller.addPane(id, { target: paneId, side: 'tab' });
  };

  return (
    <SplitWorkspace
      controller={controller}
      className={embedded ? 'app-root is-embedded' : 'app-root'}
      headerHeight={38}
      renderPane={(pane, handleProps, helpers) => {
        const isFloating = !!state.floating[pane.id];
        return (
          <PaneChrome
            pane={pane}
            focused={pane.id === state.focusedId || pane.tabs.includes(state.focusedId)}
            isFloating={isFloating}
            pinnedSet={pinnedSet}
            canClose={isFloating || openItemCount > 1}
            canMaximize={!isFloating && (openPaneCount > 1 || pane.maximized)}
            onSelect={(id) => controller.select(id)}
            onClose={(id) => controller.close(id)}
            onPin={(id) => controller.pin(id)}
            onMaximize={() => controller.maximize(pane.id)}
            onDock={() => controller.dockPane(pane.id)}
            onNewTab={isFloating ? undefined : () => addNewTab(pane.id)}
            handleProps={handleProps}
            helpers={helpers}
          />
        );
      }}
      renderTab={(id) => (
        <PaneBody
          id={id}
          noteText={notes[id]}
          onNoteChange={(nid, val) => setNotes((prev) => ({ ...prev, [nid]: val }))}
        />
      )}
      renderMorphCard={(id, s) => <MorphCard id={id} state={s} noteText={notes[id]} />}
    >
      <SidebarContent controller={controller} embedded={embedded} onBack={onBack} />
    </SplitWorkspace>
  );
}
