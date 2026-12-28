import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';

const LIMITS = {
  'dist/index.js': 11.5 * 1024, // <= 11.5 KB gzipped (Full React suite + exit ghosts + big-map zoom + gliding hole)
  'dist/core.js': 8.2 * 1024,   // <= 8.2 KB gzipped (Headless engine)
  'dist/group.js': 3.5 * 1024,  // <= 3.5 KB gzipped (Standalone Allotment / react-resizable-panels drop-in)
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
