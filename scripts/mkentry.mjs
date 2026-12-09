/* Writes src/index.html (the Vite entry) from the two shell halves, so the
   shell has one source whether we build the classic single file or the bundle. */
import { readFileSync, writeFileSync } from 'node:fs';
/* A trailing newline is tolerated: the GitHub web editor (the only write path we have)
   always saves one, and it must not change the bytes this build produces. */
const head = readFileSync('src/shell-head.html', 'utf8').replace(/\n+$/, '');
const foot = readFileSync('src/shell-foot.html', 'utf8');
if (!head.endsWith('<script>')) throw new Error('shell-head.html must end with <script>');
if (!foot.startsWith('</script>')) throw new Error('shell-foot.html must start with </script>');
const html = head.slice(0, -'<script>'.length) +
  '<script type="module" src="./main.js"></script>' + foot;
writeFileSync('src/index.html', html, 'utf8');
console.log('wrote src/index.html', Buffer.byteLength(html), 'bytes');
