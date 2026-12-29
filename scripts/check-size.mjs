import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';

const LIMITS = {
  'dist/index.js': 17.5 * 1024, // <= 17.5 KB gzipped (Full React suite + zero-remount LRU + async multi-scroll + floating panes + RTL + a11y)
  'dist/core.js': 12.0 * 1024,  // <= 12 KB gzipped (Headless engine + fixed ultrawide + auto-fold + duplicate + movePane + float + migrate)
  'dist/group.js': 4.0 * 1024,  // <= 4 KB gzipped (Standalone Allotment / react-resizable-panels drop-in with SSR + pixel defaultSize)
};

let failed = false;

for (const [rel, maxBytes] of Object.entries(LIMITS)) {
  const full = resolve(process.cwd(), rel);
  const raw = readFileSync(full);
  const gz = gzipSync(raw, { level: 9 });
  const br = brotliCompressSync(raw);
  const ok = gz.length <= maxBytes;
  if (!ok) failed = true;
  console.log(
    `${rel.padEnd(16)} raw=${raw.length}B  gzip=${gz.length}B (${(gz.length / 1024).toFixed(2)} KB)  br=${br.length}B  ${ok ? `PASS (<= ${(maxBytes / 1024).toFixed(1)}KB)` : `FAIL (> ${(maxBytes / 1024).toFixed(1)}KB)`}`
  );
}

if (failed) {
  process.exit(1);
}
