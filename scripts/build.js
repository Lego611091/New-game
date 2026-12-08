// Bundles src/ into dist/game.js (one classic script, so the page also runs
// from file:// and inside sandboxed frames) and copies public/ into dist/.
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

const serve = process.argv.includes('--serve');
mkdirSync('dist', { recursive: true });
cpSync('public', 'dist', { recursive: true });

// three.js comes from its CDN as a global (see public/index.html), so the
// bundle holds only the game's own code.
const threeGlobal = {
  name: 'three-global',
  setup(b) {
    b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'three-global' }));
    b.onLoad({ filter: /.*/, namespace: 'three-global' }, () => ({ contents: 'module.exports = window.THREE;', loader: 'js' }));
  },
};

const options = {
  plugins: [threeGlobal],
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  outfile: 'dist/game.js',
  minify: !serve,
  sourcemap: serve,
  logLevel: 'info',
};

if (serve) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: 'dist', port: 5173 });
  console.log(`Stormfall dev server: http://localhost:${port}`);
} else {
  await esbuild.build(options);
}
