import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';

const LIMITS = {
  'dist/index.js': 10 * 1024, // 10 KB gzipped hard ceiling (React + Dockview + Allotment + DnD + Morph)
  'dist/core.js': 7 * 1024,   // 7 KB gzipped hard ceiling (headless engine)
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
    `${rel.padEnd(16)} raw=${raw.length}B  gzip=${gz.length}B (${(gz.length / 1024).toFixed(2)} KB)  br=${br.length}B  ${ok ? `PASS (<= ${maxBytes / 1024}KB)` : `FAIL (> ${maxBytes / 1024}KB)`}`
  );
}

if (failed) {
  process.exit(1);
}
