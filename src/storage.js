
/* =========================================================================
   Agent Hub (single file, layered)
   Layers, in order: 0 utils | 1 storage + key manager | 2 provider adapters
   + model catalog | 3 smart router | 4 chat service | 5 ui | 6 module registry
   Nothing in a layer reaches "up" except through the object it exposes.
   ========================================================================= */
window.Hub = window.Hub || {};

/* ---------------- LAYER 0: utils ---------------- */
Hub.util = (function(){
  var CHECKED = '8 ديسمبر 2026';
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function uid(){ return 'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,6); }
  function now(){ return Date.now(); }
  function fmtDate(ts){ try{ return new Date(ts).toLocaleString('ar-EG',
    {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}); }catch(e){ return ''; } }
  /* One place that turns anything thrown into display text. Every surface uses this
     instead of building its own string, so the wording cannot drift surface by surface. */
  function errorText(e, fallback){
    var m = '';
    try{ m = (e && e.message) ? String(e.message) : (e == null ? '' : String(e)); }catch(_){ m = ''; }
    if(m && m.trim()) return m;
    return fallback == null ? 'خطأ غير معروف' : String(fallback);
  }
  function toast(msg){ var t=document.createElement('div'); t.className='toast'; t.textContent=msg;
    /* In the flow of the visible view's scroll area, not a fixed overlay, so it never
       covers a page title and never moves the view's own box. */
    var v = document.querySelector('.view:not(.hidden)');
    var host = v ? (v.querySelector('.msgs') || v.querySelector('.pad') || v) : null;
    if(host) host.insertBefore(t, host.firstChild); else document.body.appendChild(t);
    setTimeout(function(){ t.remove(); },2200); }
  function copyText(t){
    if(navigator.clipboard && navigator.clipboard.writeText){
      return navigator.clipboard.writeText(t).catch(function(){ return legacy(); });
    }
    return legacy();
    function legacy(){
      return new Promise(function(res,rej){
        try{ var ta=document.createElement('textarea'); ta.value=t; ta.style.position='fixed';
          ta.style.top='-1000px'; ta.style.opacity='0'; document.body.appendChild(ta); ta.select();
          var ok=document.execCommand('copy'); ta.remove(); ok?res():rej(new Error('copy blocked'));
        }catch(e){ rej(e); }
      });
    }
  }
  return {esc:esc, uid:uid, now:now, fmtDate:fmtDate, toast:toast, errorText:errorText, copyText:copyText, CHECKED:CHECKED};
})();

/* ---------------- markdown (own mini renderer, escapes first) ---------------- */
Hub.md = (function(){
  var esc = Hub.util.esc;
  function inline(s){
    s = s.replace(/`([^`\n]+)`/g, function(_,c){ return '<code>'+c+'</code>'; });
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, function(_,t,u){
      return '<a href="'+u+'" target="_blank" rel="noopener">'+t+'</a>'; });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<i>$2</i>');
    return s;
  }
  function text(t){
    var lines = esc(t).split('\n'), out = [], buf = [], list = null;
    function fp(){ if(buf.length){ out.push('<p>'+buf.join('<br>')+'</p>'); buf=[]; } }
    function fl(){ if(list){ out.push('<ul>'+list.join('')+'</ul>'); list=null; } }
    for(var i=0;i<lines.length;i++){
      var l = lines[i];
      if(/^\s*$/.test(l)){ fp(); fl(); continue; }
      var h = l.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
      if(h){ fp(); fl(); out.push('<h3>'+inline(h[2])+'</h3>'); continue; }
      var li = l.match(/^\s{0,3}[-*+]\s+(.*)$/);
      if(li){ fp(); if(!list) list=[]; list.push('<li>'+inline(li[1])+'</li>'); continue; }
      fl(); buf.push(inline(l));
    }
    fp(); fl(); return out.join('');
  }
  function code(lang, body){
    return '<div class="codewrap"><div class="codehead"><span class="lang">'+esc((lang||'code').toLowerCase())+
      '</span><button class="copy" type="button">نسخ</button></div><pre><code>'+esc(body)+'</code></pre></div>';
  }
  function render(src){
    var s = String(src||''), html = '', pos = 0, m;
    var re = /```([a-zA-Z0-9_+#.-]*)[ \t]*\n([\s\S]*?)```/g;
    while((m = re.exec(s))){
      html += text(s.slice(pos, m.index));
      html += code(m[1], m[2].replace(/\n$/, ''));
      pos = re.lastIndex;
    }
    var rest = s.slice(pos), open = rest.indexOf('```');
    if(open >= 0){
      html += text(rest.slice(0, open));
      html += code('', rest.slice(open+3).replace(/^[a-zA-Z0-9_+#.-]*[ \t]*\n?/, ''));
    } else { html += text(rest); }
    return html;
  }
  return {render:render};
})();

/* ---------------- LAYER 0b: network policy + code sandbox ---------------- */
/* The CSP meta tag is the real enforcement; this mirrors it so the UI can say
   why something is unavailable instead of failing silently. */
Hub.net = (function(){
  var OK_HOSTS = ['openrouter.ai', 'generativelanguage.googleapis.com'];
  function hostOf(url){
    try{ return new URL(String(url), location.href); }catch(e){ return null; }
  }
  function isLocal(u){
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  }
  function allowed(url){
    var u = hostOf(url);
    if(!u) return false;
    if(u.origin === location.origin) return true;
    if(isLocal(u)) return true;
    return (u.protocol === 'https:' && OK_HOSTS.indexOf(u.hostname) >= 0);
  }
  function msg(url){
    var u = hostOf(url);
    var h = u ? u.hostname : String(url || '');
    return 'سياسة الأمان (CSP) في التطبيق بتسمح بالاتصال بـOpenRouter وGemini وlocalhost بس، فـ' + h +
           ' مش مسموح. الخاصية دي متعطّلة لحد ما تتغير السياسة.';
  }
  return {allowed:allowed, msg:msg, OK_HOSTS:OK_HOSTS, isLocal:isLocal};
})();

/* Model-written code runs in a throwaway worker: no DOM, no access to the
   page's storage, killed after a short timeout. No eval in the main page. */
Hub.sandbox = (function(){
  var TIMEOUT = 1500;
  function supported(){
    return typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' &&
           !!URL.createObjectURL && typeof TextEncoder !== 'undefined';
  }
  function run(code, checks){
    if(!supported()) return Promise.resolve({ok:null, why:'Worker مش متاح في المتصفح ده'});
    var src = 'try{\n' + String(code || '') + '\n;self.postMessage({ok: !!(' + String(checks || 'false') + ')});\n}' +
              'catch(e){ self.postMessage({ok:false, err:String((e&&e.message)||e)}); }\n';
    var url;
    try{ url = URL.createObjectURL(new Blob([src], {type:'text/javascript'})); }
    catch(e){ return Promise.resolve({ok:null, why:'مش قادر أعمل worker'}); }
    return new Promise(function(res){
      var w = null, done = false, timer = null;
      function finish(v){
        if(done) return;
        done = true;
        if(timer) clearTimeout(timer);
        try{ if(w) w.terminate(); }catch(e){}
        try{ URL.revokeObjectURL(url); }catch(e){}
        res(v);
      }
      try{ w = new Worker(url); }catch(e){ finish({ok:null, why:'الـworker اترفض: ' + Hub.util.errorText(e)}); return; }
      w.onmessage = function(ev){ finish({ok: !!(ev.data && ev.data.ok), err:(ev.data && ev.data.err) || null}); };
      w.onerror = function(){ finish({ok:false, why:'خطأ في الـworker'}); };
      timer = setTimeout(function(){ finish({ok:false, why:'تجاوز الوقت'}); }, TIMEOUT);
    });
  }
  return {run:run, supported:supported};
})();

/* ---------------- LAYER 1: storage + key manager ---------------- */
Hub.storage = (function(){
  function get(k, d){ try{ var v = JSON.parse(localStorage.getItem(k)); return v==null?d:v; }catch(e){ return d; } }
  function set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch(e){ Hub.util.toast('تخزين المتصفح رافض يكتب'); return false; } }
  function del(k){ try{ localStorage.removeItem(k); }catch(e){} }
  return {get:get, set:set, del:del};
})();

/* Local request counter per provider, reset at local midnight.
   It is a device-local count, not the provider's own meter: the app says so. */
Hub.limits = (function(){
  var K = 'uaihub.limits.v1';
  var DAY = {openrouter:{perMin:20, perDay:50}, gemini:{perMin:null, perDay:null}, custom:{perMin:null, perDay:null}};
  function todayKey(){
    var d = new Date();
    var m = String(d.getMonth() + 1), dd = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (dd.length < 2 ? '0' + dd : dd);
  }
  function load(){
    var v = null;
    try{ v = JSON.parse(localStorage.getItem(K) || 'null'); }catch(e){}
    if(!v || typeof v !== 'object' || v.day !== todayKey()) v = {day:todayKey(), counts:{}};
    v.counts = v.counts || {};
    return v;
  }
  function save(v){ try{ localStorage.setItem(K, JSON.stringify(v)); }catch(e){} }
  function hit(provider){
    var v = load();
    v.counts[provider] = (Number(v.counts[provider]) || 0) + 1;
    save(v);
    return v.counts[provider];
  }
  function count(provider){ return Number(load().counts[provider]) || 0; }
  function limitOf(provider){ return DAY[provider] || {perMin:null, perDay:null}; }
  function remaining(provider){
    var lim = limitOf(provider).perDay;
    if(!lim) return null;
    return Math.max(0, lim - count(provider));
  }
  function reset(){ save({day:todayKey(), counts:{}}); }
  return {hit:hit, count:count, remaining:remaining, limitOf:limitOf, reset:reset, day:todayKey};
})();

