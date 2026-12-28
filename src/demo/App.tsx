import React, { useEffect, useState } from 'react';
import {
  SplitMiniMap,
  SplitSidebar,
  SplitSidebarRow,
  SplitWorkspace,
  useSplitState,
  useSplitWorkspace,
  type SplitController,
  type SplitWorkspaceState,
} from '../lib';
import { listPanes } from '../lib/core';
import { CODE_LINES, DIFF_LINES, ITEMS, LOG_LINES, SQL_LINES, type ItemKind, type WorkspaceItem } from './data';

const ITEM_MAP = Object.fromEntries(ITEMS.map((item) => [item.id, item])) as Record<string, WorkspaceItem>;

function FileIcon({ kind, className }: { kind: ItemKind; className?: string }) {
  if (kind === 'doc') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
        <path d="M4 2.5h5.5L12.5 5.5v8H4v-11z" strokeLinejoin="round" />
        <path d="M6 8h4M6 10.5h3" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'diff') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
        <path d="M5.5 4.5v4M3.5 6.5h4M3.5 11.5h4M10.5 4.5v7" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'log') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
        <rect x="2.25" y="3" width="11.5" height="10" rx="2" />
        <path d="M5 6.5L7 8l-2 1.5M8.5 9.5H11" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (kind === 'sql') {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
        <ellipse cx="8" cy="4.25" rx="4.75" ry="1.75" />
        <path d="M3.25 4.25v7.5c0 .97 2.13 1.75 4.75 1.75s4.75-.78 4.75-1.75v-7.5" />
        <path d="M3.25 8c0 .97 2.13 1.75 4.75 1.75S12.75 8.97 12.75 8" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
      <path d="M5.5 5L2.75 8 5.5 11M10.5 5l2.75 3-2.75 3M8.75 3.75l-1.5 8.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PaneBody({ id }: { id: string }) {
  if (id === 'proration') {
    return (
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
    );
  }

  if (id === 'release') {
    return (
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
    );
  }

  if (id === 'diff') {
    return (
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
    );
  }

  if (id === 'server') {
    return (
      <div className="log-block">
        {LOG_LINES.map((row, idx) => (
          <div className="log-row" key={idx}>
            <span className="log-time">{row.time}</span>
            <span className={`log-${row.level}`}>{row.msg}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="code-block">
      {SQL_LINES.map((row) => (
        <div className="code-line" key={row.n}>
          <span className="line-no">{row.n}</span>
          <span className={row.kind ? `tok-${row.kind}` : undefined}>{row.text}</span>
        </div>
      ))}
    </div>
  );
}

function PaneView({
  id,
  focused,
  canClose,
  onFocus,
  onClose,
  handleProps,
}: {
  id: string;
  focused: boolean;
  canClose: boolean;
  onFocus?: () => void;
  onClose?: () => void;
  handleProps?: { onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void };
}) {
  const item = ITEM_MAP[id];
  return (
    <div className="pane-shell">
      <div className={`pane-header ${focused ? 'focused' : ''}`} data-pane-handle={id} {...handleProps}>
        <div className="pane-header-left">
          <FileIcon kind={item.kind} className="sb-row-icon" />
          <span className="pane-title">{item.title}</span>
          <span className="pane-folder">{item.folder}</span>
        </div>
        {canClose && onClose && (
          <button
            type="button"
            className="pane-close"
            aria-label={`Close ${item.title}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
          >
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M3 3l6 6M9 3l-6 6" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </div>
      <div className="pane-body" onPointerDown={onFocus}>
        <PaneBody id={id} />
      </div>
    </div>
  );
}

function MorphCard({ id, state }: { id: string; state: SplitWorkspaceState }) {
  const item = ITEM_MAP[id];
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
        <PaneView id={id} focused={true} canClose={false} />
      </div>
    </div>
  );
}

function SidebarContent({ controller }: { controller: SplitController }) {
  const state = useSplitState(controller);
  const [copied, setCopied] = useState(false);
  const openIds = new Set(listPanes(state.shownTree));
  const isSplit = openIds.size >= 2;

  const copyInstall = () => {
    navigator.clipboard?.writeText('npm i @cristicretu/split-morph').catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <SplitSidebar className="sidebar">
      <div className="sidebar-top">
        <span className="workspace-name">checkout-api</span>
      </div>

      <div className="sidebar-section">
        <span className="section-label">Files</span>
        {isSplit && (
          <div className="minimap-wrap" data-sm-minimap="">
            <SplitMiniMap tree={state.shownTree} focusedId={state.focusedId} width={22} height={14} />
          </div>
        )}
      </div>

      <div className="sidebar-list">
        {state.items.map((id) => {
          const item = ITEM_MAP[id];
          const inSplit = openIds.has(id);
          const focused = state.focusedId === id;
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
      </div>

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
          <button
            type="button"
            className="hint-btn"
            disabled={!state.canUndo}
            onClick={() => controller.undo()}
          >
            <span className="kbd">⌘Z</span> undo
          </button>
        </div>
      </div>
    </SplitSidebar>
  );
}

declare global {
  interface Window {
    __smCtrl?: SplitController;
  }
}

export function App() {
  const isCapture = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('capture');
  const controller = useSplitWorkspace({
    items: ITEMS.map((i) => i.id),
    manualClock: isCapture,
  });
  const state = useSplitState(controller);
  const openCount = listPanes(state.tree).length;

  useEffect(() => {
    if (isCapture) window.__smCtrl = controller;
    return () => {
      if (isCapture) delete window.__smCtrl;
    };
  }, [controller, isCapture]);

  return (
    <SplitWorkspace
      controller={controller}
      className="app-root"
      renderPane={(pane, handleProps) => (
        <PaneView
          id={pane.id}
          focused={pane.id === state.focusedId}
          canClose={openCount > 1}
          onFocus={() => controller.select(pane.id)}
          onClose={() => controller.close(pane.id)}
          handleProps={handleProps}
        />
      )}
      renderMorphCard={(id, s) => <MorphCard id={id} state={s} />}
    >
      <SidebarContent controller={controller} />
    </SplitWorkspace>
  );
}
