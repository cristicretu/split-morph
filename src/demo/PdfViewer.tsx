import { memo, useEffect, useRef, useState } from 'react';

const TOTAL_PAGES = 16;
const PAGE_W = 540;
const PAGE_H = 700;

const SECTION_TITLES = [
  '1. Billing Cycle & Proration Model',
  '2. Seat Adjustments & Mid-Cycle Upgrades',
  '3. Half-Even Tax Rounding Rules',
  '4. Credit Notes & Invoice Reconciliation',
  '5. Multi-Currency Ledger Precision',
  '6. Idempotency Keys & Retry Backoff',
  '7. Webhook Delivery Guarantees',
  '8. Organization Seat Cap Enforcement',
];

function drawPdfPage(canvas: HTMLCanvasElement, pageNum: number, zoom: number) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(PAGE_W * zoom);
  const h = Math.round(PAGE_H * zoom);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr * zoom, dpr * zoom);

  // Paper
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // Header rule
  ctx.fillStyle = '#a3a3a0';
  ctx.font = '500 9.5px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('CHECKOUT API — BILLING SPECIFICATION v2.4', 44, 38);
  ctx.textAlign = 'right';
  ctx.fillText(`Page ${pageNum} of ${TOTAL_PAGES}`, PAGE_W - 44, 38);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(44, 48, PAGE_W - 88, 1);

  // Section heading
  const title = SECTION_TITLES[(pageNum - 1) % SECTION_TITLES.length];
  ctx.fillStyle = '#171717';
  ctx.font = '600 16px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(`${title}${pageNum > SECTION_TITLES.length ? ' (cont.)' : ''}`, 44, 84);

  // Realistic body paragraphs & formula box
  ctx.fillStyle = '#525252';
  ctx.font = '400 11.5px -apple-system, BlinkMacSystemFont, sans-serif';
  const lines = [
    'Proration computes exact remaining seconds in the current billing interval',
    'and applies half-even rounding to every tax line item before finalizing.',
    'Credit notes always round toward the customer using ceil(raw) on negative',
    'deltas so exported monthly journals balance to the exact minor unit.',
  ];
  let y = 114;
  for (let p = 0; p < 3; p++) {
    for (const line of lines) {
      ctx.fillText(line, 44, y);
      y += 18;
    }
    y += 14;
  }

  // Formula / table callout block
  ctx.fillStyle = '#f7f7f5';
  ctx.fillRect(44, y, PAGE_W - 88, 76);
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.strokeRect(44.5, y + 0.5, PAGE_W - 89, 75);
  ctx.fillStyle = '#171717';
  ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`raw_cents   = (next_cents - prev_cents) * (rem_sec / span_sec)`, 58, y + 28);
  ctx.fillText(`tax_cents   = half_even(subtotal_cents * tax_bps / 10_000)`, 58, y + 50);

  y += 108;
  // Data table rows
  ctx.fillStyle = '#171717';
  ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('Scenario', 44, y);
  ctx.fillText('Remaining', 240, y);
  ctx.fillText('Delta', 350, y);
  ctx.fillText('Final', 440, y);
  y += 10;
  ctx.fillStyle = 'rgba(0,0,0,0.1)';
  ctx.fillRect(44, y, PAGE_W - 88, 1);
  y += 20;

  ctx.font = '400 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (let r = 0; r < 6; r++) {
    const seats = 5 + ((pageNum + r) % 12);
    const delta = seats * 1200;
    ctx.fillStyle = '#525252';
    ctx.fillText(`Tier ${(r % 3) + 1} · ${seats} seats`, 44, y);
    ctx.fillText(`${(0.25 + r * 0.12).toFixed(2)} cycle`, 240, y);
    ctx.fillText(`$${(delta / 100).toFixed(2)}`, 350, y);
    ctx.fillStyle = '#171717';
    ctx.fillText(`$${((delta * 1.0825) / 100).toFixed(2)}`, 440, y);
    y += 24;
  }
}

const PdfPage = memo(function PdfPage({
  pageNum,
  zoom,
  active,
}: {
  pageNum: number;
  zoom: number;
  active: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    if (active) {
      drawPdfPage(cv, pageNum, zoom);
    } else {
      // Release GPU canvas backing store for far off-screen pages!
      cv.width = 0;
      cv.height = 0;
    }
    return () => {
      if (ref.current) {
        ref.current.width = 0;
        ref.current.height = 0;
      }
    };
  }, [pageNum, zoom, active]);

  const w = Math.round(PAGE_W * zoom);
  const h = Math.round(PAGE_H * zoom);

  return (
    <div className="pdf-page-wrap" style={{ width: w, height: h }} data-pdf-page={pageNum}>
      <canvas ref={ref} style={{ width: w, height: h, display: 'block' }} />
    </div>
  );
});

declare global {
  interface Window {
    __smPdfMounts?: number;
  }
}

export const PdfViewer = memo(function PdfViewer() {
  const [zoom, setZoom] = useState(0.92);
  const [page, setPage] = useState(1);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    window.__smPdfMounts = (window.__smPdfMounts ?? 0) + 1;
  }, []);

  const onScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const stride = Math.round(PAGE_H * zoom) + 18;
    const next = Math.max(1, Math.min(TOTAL_PAGES, Math.floor((el.scrollTop + stride * 0.35) / stride) + 1));
    setPage((p) => (p === next ? p : next));
  };

  return (
    <div className="pdf-shell" data-pdf-viewer="">
      <div className="pdf-bar">
        <span className="pdf-page-label">
          Page {page} / {TOTAL_PAGES}
        </span>
        <div className="pdf-zoom">
          <button type="button" className="pane-btn" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.12).toFixed(2)))}>
            −
          </button>
          <span className="pdf-zoom-val">{Math.round(zoom * 100)}%</span>
          <button type="button" className="pane-btn" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.12).toFixed(2)))}>
            +
          </button>
        </div>
      </div>
      <div ref={scrollerRef} className="pdf-scroll" data-sm-scroll="" onScroll={onScroll}>
        {Array.from({ length: TOTAL_PAGES }, (_, idx) => {
          const pNum = idx + 1;
          // Virtualized canvas window: only keep 5 nearby pages rasterized in GPU memory
          return <PdfPage key={pNum} pageNum={pNum} zoom={zoom} active={Math.abs(pNum - page) <= 2} />;
        })}
      </div>
    </div>
  );
});
