import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { minify } from 'terser';

const distDir = resolve(process.cwd(), 'dist');
rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

for (const [name, entry] of [
  ['index', 'src/lib/index.ts'],
  ['core', 'src/lib/core.ts'],
  ['group', 'src/lib/group.tsx'],
]) {
  const res = await build({
    entryPoints: [resolve(process.cwd(), entry)],
    bundle: true,
    format: 'esm',
    minify: true,
    treeShaking: true,
    target: 'es2022',
    legalComments: 'none',
    external: ['react', 'react-dom'],
    write: false,
  });
  const min = await minify(res.outputFiles[0].text, {
    module: true,
    toplevel: true,
    compress: { passes: 6, ecma: 2020, pure_getters: true, unsafe_arrows: true, unsafe_methods: true, unsafe_comps: true, unsafe_math: true, unsafe_undefined: true, hoist_funs: true, keep_fargs: false },
    mangle: { module: true, toplevel: true },
  });
  writeFileSync(resolve(distDir, `${name}.js`), min.code ?? res.outputFiles[0].text);
}
