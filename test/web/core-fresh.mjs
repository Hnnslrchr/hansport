// Das eingecheckte Server-Bündel muss genau zum Quellcode passen, sonst rechnet der Server anders als die App.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { checker } from './mock-health.mjs';

const { check, done } = checker();
const OUT = '/tmp/hansport-core-fresh.mjs';
rmSync(OUT, { force: true });
execFileSync('node', ['tools/build-core.mjs', OUT], { stdio: 'ignore' });
const same = readFileSync(OUT, 'utf8') === readFileSync('lib/core/hansport-core.mjs', 'utf8');
check(same, same ? 'lib/core/hansport-core.mjs passt zu src/' : 'lib/core/hansport-core.mjs ist veraltet – npm run build:core ausführen');
done();
