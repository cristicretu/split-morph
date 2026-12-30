import { memo, useEffect, useRef, useState } from 'react';
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const BASE_URL = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL) || '/';
const PDF_URL = `${BASE_URL}attention.pdf`;

let sharedDocPromise: Promise<PDFDocumentProxy> | null = null;
function loadPdfDoc(): Promise<PDFDocumentProxy> {
  if (!sharedDocPromise) {
    sharedDocPromise = getDocument({ url: PDF_URL }).promise.catch((err) => {
      sharedDocPromise = null;
      throw err;
    });
  }
  return sharedDocPromise;
}

const PdfPage = memo(function PdfPage({
  doc,
  pageNum,
  zoom,
  baseW,
  baseH,
  active,
}: {
  doc: PDFDocumentProxy;
  pageNum: number;
  zoom: number;
  baseW: number;
  baseH: number;
  active: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    if (!active) {
      cv.width = 0;
      cv.height = 0;
      return;
    }

    let cancelled = false;
    let task: RenderTask | null = null;

    doc.getPage(pageNum).then((pg) => {
      if (cancelled || !ref.current) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const vp = pg.getViewport({ scale: zoom * dpr });
      const cssW = Math.max(1, Math.round(baseW * zoom));
      const cssH = Math.max(1, Math.round(baseH * zoom));
      cv.width = Math.max(1, Math.round(vp.width));
      cv.height = Math.max(1, Math.round(vp.height));
      cv.style.width = `${cssW}px`;
      cv.style.height = `${cssH}px`;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      task = pg.render({ canvasContext: ctx, canvas: cv, viewport: vp });
      task.promise.catch(() => {
        // Ignore cancelled render tasks during fast zoom/scroll
      });
    });

    return () => {
      cancelled = true;
      try {
        task?.cancel();
      } catch {
        // ignore
      }
      if (ref.current) {
        ref.current.width = 0;
        ref.current.height = 0;
      }
    };
  }, [doc, pageNum, zoom, baseW, baseH, active]);

  const w = Math.max(1, Math.round(baseW * zoom));
  const h = Math.max(1, Math.round(baseH * zoom));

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
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(15);
  const [baseSize, setBaseSize] = useState<[number, number]>([612, 792]);
  const [zoomMul, setZoomMul] = useState(1);
  const [availW, setAvailW] = useState(0);
  const [page, setPage] = useState(1);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    window.__smPdfMounts = (window.__smPdfMounts ?? 0) + 1;
    let alive = true;
    loadPdfDoc().then(async (pdf) => {
      if (!alive) return;
      const p1 = await pdf.getPage(1);
      if (!alive) return;
      const vp = p1.getViewport({ scale: 1 });
      setBaseSize([vp.width, vp.height]);
      setNumPages(pdf.numPages);
      setDoc(pdf);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const upd = () => {
      const w = Math.round(el.clientWidth);
      if (w > 0) setAvailW((prev) => (Math.abs(prev - w) <= 2 ? prev : w));
    };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [baseW, baseH] = baseSize;
  const fitZoom = availW > 0 ? Math.min(1.05, Math.max(0.22, (availW - 28) / baseW)) : 0.72;
  const zoom = +(fitZoom * zoomMul).toFixed(3);
  const compact = availW > 0 && availW < 210;

  const onScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const stride = Math.round(baseH * zoom) + 14;
    const next = Math.max(1, Math.min(numPages, Math.floor((el.scrollTop + stride * 0.35) / stride) + 1));
    setPage((p) => (p === next ? p : next));
  };

  return (
    <div className="pdf-shell" data-pdf-viewer="">
      <div className="pdf-bar">
        <span className="pdf-page-label">
          {compact ? `${page} / ${numPages}` : `Page ${page} / ${numPages}`}
        </span>
        <div className="pdf-zoom">
          <button
            type="button"
            className="pane-btn"
            aria-label="Zoom out"
            onClick={() => setZoomMul((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.65">
              <path d="M3.5 8h9" strokeLinecap="round" />
            </svg>
          </button>
          {!compact && <span className="pdf-zoom-val">{Math.round(zoom * 100)}%</span>}
          <button
            type="button"
            className="pane-btn"
            aria-label="Zoom in"
            onClick={() => setZoomMul((z) => Math.min(1.8, +(z + 0.15).toFixed(2)))}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.65">
              <path d="M8 3.5v9M3.5 8h9" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
      <div ref={scrollerRef} className="pdf-scroll" data-sm-scroll="" onScroll={onScroll}>
        {doc ? (
          Array.from({ length: numPages }, (_, idx) => {
            const pNum = idx + 1;
            return (
              <PdfPage
                key={pNum}
                doc={doc}
                pageNum={pNum}
                zoom={zoom}
                baseW={baseW}
                baseH={baseH}
                active={Math.abs(pNum - page) <= 2}
              />
            );
          })
        ) : (
          <div className="pdf-loading">Loading PDF…</div>
        )}
      </div>
    </div>
  );
});
