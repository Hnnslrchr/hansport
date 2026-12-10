// Server-Bündel des App-Kerns (Abgleich + Bereitschaft) für die Morgen-Prüfung.
// Ausgabe lib/core/hansport-core.mjs – wird eingecheckt, weil Vercel hier nichts baut.
import * as esbuild from 'esbuild';
import { mkdirSync } from 'fs';
import path from 'path';
import { webSwap } from './esbuild-swap.mjs';

const OUT = process.argv[2] || 'lib/core/hansport-core.mjs';
mkdirSync(path.dirname(OUT), { recursive: true });
await esbuild.build({
  entryPoints: ['src/core/entry.js'], bundle: true, platform: 'node', format: 'esm', target: 'node20',
  outfile: OUT, plugins: [webSwap(path.resolve('src'))], legalComments: 'none',
  define: { __WEB__: 'true', 'process.env.NODE_ENV': '"production"' },
  banner: { js: '// Erzeugt von tools/build-core.mjs aus src/ – nicht von Hand ändern.' },
});
console.log(OUT + ' geschrieben');
