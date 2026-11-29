// Bundles web/worker.js and its HTML pages into one file, dist/web-worker.js, for upload without wrangler.
import { build } from 'esbuild';
await build({ entryPoints: ['web/worker.js'], bundle: true, format: 'esm', loader: { '.html': 'text' }, outfile: 'dist/web-worker.js', target: 'es2022', legalComments: 'none' });
console.log('dist/web-worker.js');
