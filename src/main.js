/* Entry point for the modular build.
   Import order is the layer order. A layer may only reach "down" through the
   object the lower layer puts on the global Hub namespace, so the order below
   is load-bearing: storage creates window.Hub, everything else fills it in. */
import './storage.js';
import './prelude.js';
import './catalog.js';
import './router.js';
import './chatService.js';
import './modules.js';
import './orchestrator.js';
import './ui.js';
