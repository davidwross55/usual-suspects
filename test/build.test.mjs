/* The production bundle: the dev-only ?date preview of Featured (main.js) must be compiled out. Builds with Vite in memory. */
import assert from 'node:assert/strict';
import { build } from 'vite';

const out = await build({ logLevel: 'silent', build: { write: false } });
const js = (Array.isArray(out) ? out : [out]).flatMap((o) => o.output).filter((c) => c.type === 'chunk').map((c) => c.code).join('\n');
assert.ok(js.includes('America/New_York'), 'the rotation is in the bundle');
assert.ok(!/get\(\s*["']date["']\s*\)/.test(js), 'no ?date reading in the production bundle');
console.log('build tests passed');
