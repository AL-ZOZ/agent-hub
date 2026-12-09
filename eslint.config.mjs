/* Minimal lint: the correctness rules from eslint's recommended set, nothing cosmetic.
   `npm run lint` only reports - there is no --fix anywhere, on purpose.

   Three rules are downgraded to warnings:
   - no-unused-vars: this codebase ignores callback args and catch bindings on purpose,
     and a few dead locals are left in place because deleting them would be a change
     beyond linting.
   - no-empty / no-useless-escape: same reason - best-effort try/catch and escaped
     regex characters are the house style here.
   Warnings do not fail the command; real errors (undefined names, duplicate keys,
   unreachable code, bad typeof) do. */
import js from '@eslint/js';

const browser = {
  window: 'readonly', document: 'readonly', console: 'readonly', navigator: 'readonly',
  location: 'readonly', localStorage: 'readonly', sessionStorage: 'readonly', indexedDB: 'readonly',
  fetch: 'readonly', Headers: 'readonly', Request: 'readonly', Response: 'readonly',
  AbortController: 'readonly', AbortSignal: 'readonly', FormData: 'readonly', Blob: 'readonly',
  File: 'readonly', FileReader: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
  Worker: 'readonly', crypto: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  requestAnimationFrame: 'readonly', queueMicrotask: 'readonly', structuredClone: 'readonly',
  atob: 'readonly', btoa: 'readonly', performance: 'readonly', matchMedia: 'readonly',
  Event: 'readonly', CustomEvent: 'readonly', MessageEvent: 'readonly', HTMLElement: 'readonly',
  Node: 'readonly', DOMParser: 'readonly', XMLHttpRequest: 'readonly', WebSocket: 'readonly',
  alert: 'readonly', confirm: 'readonly', prompt: 'readonly', self: 'readonly', postMessage: 'readonly',
  /* set by src/storage.js, read by every later layer */
  Hub: 'readonly'
};

const node = { process: 'readonly', console: 'readonly', Buffer: 'readonly', URL: 'readonly' };

export default [
  { ignores: ['node_modules/**', 'dist-*/**', '_build/**', 'app/**', 'docs/**', 'handoff/**'] },
  js.configs.recommended,
  { files: ['src/**/*.js'], languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: browser } },
  { files: ['build.mjs', 'scripts/**/*.mjs', 'vite.config.mjs'], languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: node } },
  {
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-empty': 'warn',
      'no-useless-escape': 'warn'
    }
  }
];
