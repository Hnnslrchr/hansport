// Gemeinsam für App- und Server-Bündel: Module der Claude-Version durch die Web-Varianten ersetzen.
import path from 'path';

export function webSwap(SRC) {
  const WEBDIR = path.join(SRC, 'web');
  return {
    name: 'web-swap',
    setup(b) {
      b.onResolve({ filter: /(^|\/)(platform|strava|health)\.js$/ }, (args) => {
        if (args.importer.startsWith(WEBDIR)) return null;
        const target = path.resolve(args.resolveDir, args.path);
        const map = { [path.join(SRC, 'platform.js')]: 'platform.js', [path.join(SRC, 'strava.js')]: 'acts.js', [path.join(SRC, 'health.js')]: 'health.js' };
        return map[target] ? { path: path.join(WEBDIR, map[target]) } : null;
      });
    },
  };
}
