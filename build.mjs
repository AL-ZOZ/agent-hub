// Builds index.html (single file, file:// friendly) from src/.
// The CSP hash is recomputed from the assembled inline script, so it can never drift.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const ORDER = ['storage.js', 'prelude.js', 'catalog.js', 'router.js', 'chatService.js', 'modules.js', 'orchestrator.js', 'ui.js'];
/* A trailing newline is tolerated here too (see scripts/mkentry.mjs): the GitHub
   web editor always saves one, and it must not change the bytes this build emits. */
const head = readFileSync('src/shell-head.html', 'utf8').replace(/\n+$/, '');
const foot = readFileSync('src/shell-foot.html', 'utf8');
const body = ORDER.map(f => readFileSync('src/' + f, 'utf8')).join('');

const hash = createHash('sha256').update(body, 'utf8').digest('base64');
const out = head.replace(/script-src 'sha256-[^']+'/, `script-src 'sha256-${hash}'`) + body + foot;

writeFileSync('index.html', out, 'utf8');
mkdirSync('dist-single', { recursive: true });
writeFileSync('dist-single/agent-hub.html', out, 'utf8');
console.log('built index.html', Buffer.byteLength(out), 'bytes, csp', hash);
