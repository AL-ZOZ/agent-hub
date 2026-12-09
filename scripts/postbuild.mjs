/* Recomputes the CSP script hash from whatever Vite inlined, so the hash can
   never drift from the code, and drops type="module" for the file:// target. */
import { readFileSync, writeFileSync, renameSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const target = process.argv[2] === 'file' ? 'file' : 'pages';
const dir = target === 'file' ? 'dist-file' : 'dist-pages';
const src = `${dir}/index.html`;
let html = readFileSync(src, 'utf8');

const m = html.match(/<script\b([^>]*)>([\s\S]*?)<\/script>/);
if (!m) throw new Error('no inline script found in ' + src);
let [, attrs, code] = m;
if (target === 'file') {
  attrs = attrs.replace(/\s*type="module"/, '').replace(/\s*crossorigin/, '');
}
const hash = createHash('sha256').update(code, 'utf8').digest('base64');
const cspRe = /(script-src 'sha256-)[^']+(')/;
if (!cspRe.test(html)) throw new Error('no CSP script hash slot in ' + src);
html = html.replace(cspRe, `$1${hash}$2`);
html = html.replace(m[0], `<script${attrs}>${code}</script>`);

const out = target === 'file' ? `${dir}/agent-hub.html` : src;
writeFileSync(out, html, 'utf8');
if (target === 'file' && existsSync(src)) rmSync(src);
console.log(`[${target}] ${out} ${Buffer.byteLength(html)} bytes, csp sha256-${hash}`);
