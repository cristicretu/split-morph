import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';

const MAX_GZIP_BYTES = 6 * 1024; // 6 KB hard ceiling

const files = ['dist/index.js', 'dist/core.js'];
let failed = false;

for (const rel of files) {
  const full = resolve(process.cwd(), rel);
  const raw = readFileSync(full);
  const gz = gzipSync(raw, { level: 9 });
  const br = brotliCompressSync(raw);
  const ok = gz.length <= MAX_GZIP_BYTES;
  if (!ok) failed = true;
  console.log(
    `${rel.padEnd(16)} raw=${raw.length}B  gzip=${gz.length}B (${(gz.length / 1024).toFixed(2)} KB)  br=${br.length}B  ${ok ? 'PASS' : 'FAIL (> 6KB)'}`
  );
}

if (failed) {
  process.exit(1);
}
