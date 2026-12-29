import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';

const LIMITS = {
  'dist/index.js': 14.5 * 1024, // <= 14.5 KB gzipped (Full React suite + zero-remount LRU tab pool + scroll memory + iframe shield)
  'dist/core.js': 10 * 1024,    // <= 10 KB gzipped (Headless engine + LRU + pin + spatial focus + right/no-sidebar + minW solver)
  'dist/group.js': 4 * 1024,    // <= 4 KB gzipped (Standalone Allotment / react-resizable-panels drop-in with SSR + pixel defaultSize)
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
