Hub.state = (function(){
  var K = 'uaihub.v2.state';
  var s = Hub.storage.get(K, null);
  if(!s || typeof s !== 'object') s = {};
  s.keys = s.keys || {gemini:'', openrouter:'', custom:{baseUrl:'', key:'', model:''}};
  if(!s.keys.custom) s.keys.custom = {baseUrl:'', key:'', model:''};
  s.chats = Array.isArray(s.chats) ? s.chats : [];
  s.cur = s.cur || null;
  s.sel = s.sel && s.sel.mode ? s.sel : {mode:'auto', provider:null, model:null};
  function save(){
    /* keys never reach localStorage: the copy written here is the state minus keys */
    var copy = {}, k;
    for(k in s){ if(Object.prototype.hasOwnProperty.call(s, k) && k !== 'keys') copy[k] = s[k]; }
    Hub.storage.set(K, copy);
  }
  return {s:s, save:save};
})();

Hub.keys = (function(){
  var st = Hub.state;
  var META = {
    gemini:{id:'gemini', label:'Gemini', hint:'AIza…', where:'https://aistudio.google.com/apikey'},
    openrouter:{id:'openrouter', label:'OpenRouter', hint:'sk-or-v1-…', where:'https://openrouter.ai/keys'},
    custom:{id:'custom', label:'سيرفر خاص (OpenAI-compatible)', hint:'مش مطلوب لو السيرفر مش بيطلب مفتاح'}
  };
  var SESS = 'uaihub.keys.session';
  var VAULT = 'uaihub.keys.vault';
  var ITER = 210000;
  var mem = blank();
  var mode = 'session';        /* 'session' | 'encrypted' */
  var pass = '';               /* in memory only, never written anywhere */
  var locked = false;
  var lastErr = '';

  function blank(){ return {gemini:'', openrouter:'', custom:{baseUrl:'', key:'', model:''}}; }
  function cryptoOk(){
    return !!(typeof crypto !== 'undefined' && crypto.subtle && crypto.getRandomValues && typeof TextEncoder !== 'undefined' && typeof btoa !== 'undefined');
  }
  function enc(s){ return new TextEncoder().encode(String(s)); }
  function b64(buf){
    var b = new Uint8Array(buf), s = '';
    for(var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  }
  function unb64(str){
    var s = atob(str), b = new Uint8Array(s.length);
    for(var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  function derive(pw, salt, iter){
    return crypto.subtle.importKey('raw', enc(pw), {name:'PBKDF2'}, false, ['deriveKey']).then(function(base){
      return crypto.subtle.deriveKey({name:'PBKDF2', salt:salt, iterations:iter, hash:'SHA-256'}, base,
        {name:'AES-GCM', length:256}, false, ['encrypt', 'decrypt']);
    });
  }
  function sessionGet(){ try{ return JSON.parse(sessionStorage.getItem(SESS) || 'null'); }catch(e){ return null; } }
  function sessionSet(v){ try{ if(v) sessionStorage.setItem(SESS, JSON.stringify(v)); else sessionStorage.removeItem(SESS); }catch(e){} }
  function vaultGet(){ try{ return JSON.parse(localStorage.getItem(VAULT) || 'null'); }catch(e){ return null; } }
  function vaultSet(v){ try{ if(v) localStorage.setItem(VAULT, JSON.stringify(v)); else localStorage.removeItem(VAULT); }catch(e){} }

  function entries(){
    return {
      gemini:String(mem.gemini || ''),
      openrouter:String(mem.openrouter || ''),
      custom:JSON.stringify({baseUrl:String((mem.custom && mem.custom.baseUrl) || ''), key:String((mem.custom && mem.custom.key) || ''), model:String((mem.custom && mem.custom.model) || '')})
    };
  }
  function applyEntries(obj){
    mem = blank();
    obj = obj || {};
    if(obj.gemini != null) mem.gemini = String(obj.gemini);
    if(obj.openrouter != null) mem.openrouter = String(obj.openrouter);
    try{
      var c = JSON.parse(obj.custom || '{}');
      mem.custom = {baseUrl:String(c.baseUrl || ''), key:String(c.key || ''), model:String(c.model || '')};
    }catch(e){}
  }
  function persistSession(){
    if(mode !== 'session'){ sessionSet(null); return; }
    sessionSet({v:1, mode:'session', keys:entries()});
  }
  function encryptAll(){
    if(!cryptoOk()){ lastErr = 'التشفير مش متاح في المتصفح ده'; return Promise.resolve(false); }
    if(!pass){ lastErr = 'محتاج كلمة السر عشان نحفظ'; return Promise.resolve(false); }
    var e = entries(), names = Object.keys(e);
    var out = {v:1, mode:'encrypted', kdf:{name:'PBKDF2', hash:'SHA-256', iter:ITER}, entries:{}, at:Date.now()};
    var chain = Promise.resolve(true);
    names.forEach(function(name){
      chain = chain.then(function(ok){
        if(!ok) return false;
        var salt = crypto.getRandomValues(new Uint8Array(16));
        var iv = crypto.getRandomValues(new Uint8Array(12));
        return derive(pass, salt, ITER).then(function(k){
          return crypto.subtle.encrypt({name:'AES-GCM', iv:iv}, k, enc(e[name])).then(function(ct){
            out.entries[name] = {salt:b64(salt), iv:b64(iv), ct:b64(ct)};
            return true;
          });
        });
      });
    });
    return chain.then(function(ok){
      if(!ok) return false;
      vaultSet(out);
      lastErr = '';
      return true;
    }, function(err){
      lastErr = 'فشل التشفير: ' + String((err && err.message) || err).slice(0, 80);
      return false;
    });
  }
  function decryptAll(pw, v){
    var names = Object.keys(v.entries || {});
    var got = {};
    var chain = Promise.resolve(true);
    names.forEach(function(name){
      chain = chain.then(function(ok){
        if(!ok) return false;
        var it = v.entries[name];
        return derive(pw, unb64(it.salt), (v.kdf && v.kdf.iter) || ITER).then(function(k){
          return crypto.subtle.decrypt({name:'AES-GCM', iv:unb64(it.iv)}, k, unb64(it.ct)).then(function(buf){
            got[name] = new TextDecoder().decode(buf);
            return true;
          });
        });
      });
    });
    return chain.then(function(ok){ return ok ? got : null; }, function(){ return null; });
  }
  function legacyHasKeys(){
    var l = (st.s && st.s.keys) || {};
    if(String(l.gemini || '').trim() || String(l.openrouter || '').trim()) return true;
    return !!(l.custom && (l.custom.baseUrl || l.custom.key || l.custom.model));
  }
  function migrate(){
    if(!legacyHasKeys()) return;
    if(sessionGet() || vaultGet()) return;
    var l = st.s.keys;
    mem.gemini = String(l.gemini || '');
    mem.openrouter = String(l.openrouter || '');
    mem.custom = {baseUrl:String((l.custom && l.custom.baseUrl) || ''), key:String((l.custom && l.custom.key) || ''), model:String((l.custom && l.custom.model) || '')};
    mode = 'session';
    persistSession();
    st.s.keys = blank();
    st.save();
  }
  function boot(){
    var v = vaultGet();
    var s = sessionGet();
    if(v && v.mode === 'encrypted'){ mode = 'encrypted'; locked = true; mem = blank(); }
    else if(s && s.keys){ applyEntries(s.keys); mode = 'session'; }
    migrate();
  }
  boot();

  function get(p){
    if(locked) return p === 'custom' ? {baseUrl:'', key:'', model:''} : '';
    if(p === 'custom') return mem.custom || {baseUrl:'', key:'', model:''};
    return String(mem[p] || '').trim();
  }
  function afterWrite(){
    if(mode === 'session'){ persistSession(); return Promise.resolve(true); }
    return encryptAll();
  }
  function save(p, value){
    if(p === 'custom'){
      mem.custom = {baseUrl:String((value && value.baseUrl) || ''), key:String((value && value.key) || ''), model:String((value && value.model) || '')};
    } else {
      mem[p] = String(value || '').trim();
    }
    return afterWrite();
  }
  function clear(p){
    if(p === 'custom') mem.custom = {baseUrl:'', key:'', model:''};
    else mem[p] = '';
    return afterWrite();
  }
  function status(p){
    if(p === 'custom'){
      var c = get('custom');
      return !!(c.baseUrl && c.baseUrl.trim() && c.model && c.model.trim());
    }
    return !!get(p);
  }
  function mask(p){
    var v = get(p);
    if(!v || typeof v !== 'string') return '';
    if(v.length <= 8) return '••••';
    return v.slice(0,4) + '••••••' + v.slice(-4);
  }
  function setMode(m, pw){
    if(m === 'encrypted'){
      if(!cryptoOk()) return Promise.resolve({ok:false, msg:'التشفير مش متاح في المتصفح ده — استخدم وضع الجلسة.'});
      if(String(pw || '').length < 8) return Promise.resolve({ok:false, msg:'كلمة السر لازم ٨ حروف على الأقل'});
      pass = String(pw); mode = 'encrypted'; locked = false;
      sessionSet(null);
      return encryptAll().then(function(ok){
        return ok ? {ok:true, msg:'المفاتيح اتحفظت مشفّرة'} : {ok:false, msg:lastErr || 'مش قادر أحفظ المفاتيح'};
      });
    }
    mode = 'session'; pass = ''; locked = false;
    vaultSet(null);
    persistSession();
    return Promise.resolve({ok:true, msg:'التخزين للجلسة بس'});
  }
  function unlock(pw){
    var v = vaultGet();
    if(!v) return Promise.resolve({ok:false, msg:'مفيش مفاتيح محفوظة مشفّرة'});
    return decryptAll(String(pw || ''), v).then(function(got){
      if(!got) return {ok:false, msg:'كلمة السر غلط — المفاتيح ما اتفتحتش'};
      applyEntries(got);
      pass = String(pw); locked = false; lastErr = '';
      return {ok:true, msg:'المفاتيح اتفتحت'};
    });
  }
  function lock(){
    mem = blank(); pass = ''; locked = true; sessionSet(null);
    return {ok:true, msg:'اتقفلت — المفاتيح مش في الذاكرة'};
  }
  function wipe(){
    vaultSet(null); sessionSet(null);
    mem = blank(); pass = ''; locked = false; mode = 'session'; lastErr = '';
    if(st.s){ st.s.keys = blank(); st.save(); }
    return {ok:true, msg:'كل المفاتيح اتمسحت'};
  }
  return {META:META, get:get, save:save, clear:clear, status:status, mask:mask,
          setMode:setMode, unlock:unlock, lock:lock, wipe:wipe,
          mode:function(){ return mode; }, isLocked:function(){ return locked; },
          hasVault:function(){ return !!vaultGet(); }, cryptoOk:cryptoOk, lastErr:function(){ return lastErr; }};
})();

Hub.chats = (function(){
  var st = Hub.state;
  function all(){ return st.s.chats; }
  function get(id){ return st.s.chats.filter(function(c){ return c.id === id; })[0] || null; }
  function create(){
    var c = {id:Hub.util.uid(), title:'محادثة جديدة', messages:[], ts:Hub.util.now()};
    st.s.chats.unshift(c); st.s.cur = c.id; st.save(); return c;
  }
  function current(){ return get(st.s.cur) || create(); }
  function remove(id){
    st.s.chats = st.s.chats.filter(function(c){ return c.id !== id; });
    if(st.s.cur === id) st.s.cur = st.s.chats[0] ? st.s.chats[0].id : null;
    st.save();
  }
  function select(id){ st.s.cur = id; st.save(); }
  function push(chat, msg){ chat.messages.push(msg); chat.ts = Hub.util.now(); st.save(); }
  function save(){ st.save(); }
  return {all:all, get:get, create:create, current:current, remove:remove, select:select, push:push, save:save};
})();

