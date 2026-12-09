/* ---------------- LAYER 6: module registry (declared, not built) ---------------- */
Hub.modules = [
  {id:'agentFactory', name:'Agent Factory', status:'not-built',
   needs:'Container runtime + sandbox + compute', cost:'من $24/شهر (4GB)'},
  {id:'evolution', name:'Agent Evolution Engine', status:'not-built',
   needs:'بيئتين معزولتين + regression tests', cost:'من $12/شهر'},
  {id:'orchestration', name:'Multi-Agent Orchestration', status:'not-built',
   needs:'Queue + shared state + worker runtime', cost:'من $12/شهر'},
  {id:'mcp', name:'MCP Servers', status:'not-built',
   needs:'Runtime بيشغّل processes + tool permissions', cost:'على نفس السيرفر'},
  {id:'github', name:'GitHub Integration', status:'not-built',
   needs:'OAuth App + server-side token storage', cost:'مجاني (API)'},
  {id:'memory', name:'Persistent Memory', status:'not-built',
   needs:'Postgres + pgvector', cost:'Neon free tier'},
  {id:'automation', name:'Automation / Schedules', status:'not-built',
   needs:'Always-on scheduler', cost:'من $4–5/شهر'},
  {id:'qa', name:'Autonomous QA', status:'not-built',
   needs:'بيئة تانية مستقلة عن بيئة التطوير', cost:'من $12/شهر'}
];
Hub.built = [
  'محادثة streaming مع Gemini و OpenRouter من المتصفح مباشرة (بدون سيرفر).',
  'Provider Adapter Interface: إضافة مزوّد جديد = أوبجكت واحد في طبقة الـcatalog.',
  'Model Explorer بيقرا الموديلات المجانية من المزوّد، ومش بيفترض إن أي موديل مجاني.',
  'Smart Model Router بمخرج واضح: بيقول اختار إيه وليه.',
  'مدير مفاتيح بوضعين: للجلسة بس في sessionStorage، أو محفوظ مشفّر على الجهاز (PBKDF2 + AES-GCM) بكلمة سر مش بتتخزن.',
  'سياسة أمان CSP بتمنع السكربتات الخارجية وبتحدد المضيفين المسموحين (OpenRouter، Gemini، localhost).',
  'محادثات محفوظة على الجهاز (localStorage) مع قائمة وحذف.'
];


/* ---------------- LAYER 6b: dynamic module registry + module manager ----------------
   The registry is one separate data file (registry.json) read at runtime.
   It defines what exists; it never runs module code. Nothing here evaluates a
   string, imports a URL or injects a script: an entry can only describe itself.
   External kinds need a runtime that is not built yet, and every row says so.
----------------------------------------------------------------------------------- */
Hub.registry = (function(){
  var FILE = 'registry.json';
  var STORE = 'uaihub.v2.mods';
  var SRCS = 'uaihub.v2.regsrc';
  var APP_VERSION = '0.1.0';
  var doc = null, error = null, inflight = null;

  function stable(v){
    if(v === null || typeof v !== 'object') return JSON.stringify(v);
    if(Object.prototype.toString.call(v) === '[object Array]') return '[' + v.map(stable).join(',') + ']';
    var k = Object.keys(v).sort();
    return '{' + k.map(function(x){ return JSON.stringify(x) + ':' + stable(v[x]); }).join(',') + '}';
  }
  function sha256(str){
    if(!(window.crypto && window.crypto.subtle && window.crypto.subtle.digest)) return Promise.resolve(null);
    var bytes = new TextEncoder().encode(str);
    return window.crypto.subtle.digest('SHA-256', bytes).then(function(buf){
      return Array.prototype.map.call(new Uint8Array(buf), function(b){
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }
  function versionPayload(m, version){
    var o = {};
    Object.keys(m).forEach(function(k){
      if(k === 'versions' || k === 'integrity' || k === 'status' || k === 'latest') return;
      o[k] = m[k];
    });
    o.version = version;
    return stable(o);
  }
  function hashOf(m, version){ return sha256(versionPayload(m, version)); }

  function state(){
    var v = Hub.storage.get(STORE, null);
    if(!v || typeof v !== 'object') v = {};
    v.installed = v.installed || {};
    v.disabled = v.disabled || {};
    v.consent = v.consent || {};
    v.errors = v.errors || {};
    v.config = v.config || {};
    v.log = v.log || [];
    v.seeded = !!v.seeded;
    return v;
  }
  function saveState(v){ Hub.storage.set(STORE, v); }

  function imports(){ var v = Hub.storage.get(SRCS, null); return Object.prototype.toString.call(v) === '[object Array]' ? v : []; }
  function saveImports(v){ Hub.storage.set(SRCS, v); }

  /* ---------- validation: nothing enters the registry unvalidated ---------- */
  function validateModule(m, ctx, file){
    var e = [], kinds = {}, ads = {};
    [file, doc].forEach(function(x){
      if(!x) return;
      (x.kinds || []).forEach(function(k){ kinds[k.id] = true; });
      (x.adapters || []).forEach(function(a){ ads[a.id] = true; });
    });
    var tag = (m && m.id) ? m.id : ('#' + (ctx || '?'));
    if(!m || typeof m !== 'object') return ['موديول ' + tag + ' مش object'];
    if(!m.id || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(m.id)) e.push('id مش صالح: ' + tag);
    if(!m.name) e.push(tag + ': من غير اسم');
    if(!m.description) e.push(tag + ': من غير وصف');
    if(!m.kind || !kinds[m.kind]) e.push(tag + ': نوع مش معرّف (' + m.kind + ')');
    if(!m.license) e.push(tag + ': من غير ترخيص');
    if(!Object.prototype.toString.call(m.versions) === '[object Array]') e.push(tag + ': versions مش array');
    if(!m.versions || !m.versions.length) e.push(tag + ': من غير نسخ');
    else m.versions.forEach(function(v){
      if(!v.version || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(v.version)) e.push(tag + ': نسخة مش صالحة');
      if(!v.integrity || !v.integrity.value) e.push(tag + ': نسخة ' + v.version + ' من غير هاش سلامة');
    });
    if(m.run && m.run.adapter && !ads[m.run.adapter]) e.push(tag + ': adapter مش معرّف (' + m.run.adapter + ')');
    if(m.config && Object.prototype.toString.call(m.config) === '[object Array]'){
      m.config.forEach(function(c){
        if(!c.key) e.push(tag + ': إعداد من غير key');
        if(c.type && ['text','number','boolean','select'].indexOf(c.type) < 0) e.push(tag + ': نوع إعداد مش مدعوم (' + c.type + ')');
      });
    }
    if(m.source && !/^https?:\/\//.test(m.source)) e.push(tag + ': رابط المصدر مش http(s)');
    if(m.cost && m.cost.tier && ['free','paid'].indexOf(m.cost.tier) < 0) e.push(tag + ': tier مش معروف');
    return e;
  }
  function validate(j){
    var e = [];
    if(!j || typeof j !== 'object') return ['الملف مش JSON object'];
    if(j.schema !== 2) e.push('schema مش مدعوم (المتوقع 2)');
    if(!Object.prototype.toString.call(j.modules) === '[object Array]') e.push('modules مش array');
    if(!j.kinds || !j.kinds.length) e.push('kinds فاضية');
    if(!j.adapters || !j.adapters.length) e.push('adapters فاضية');
    var ids = {}, secs = {};
    (j.sections || []).forEach(function(sc){ secs[sc.id] = true; });
    (j.modules || []).forEach(function(m, i){
      if(m && m.id){ if(ids[m.id]) e.push('id مكرر: ' + m.id); ids[m.id] = true; }
      validateModule(m, i, j).forEach(function(x){ e.push(x); });
      if(m && m.section && !secs[m.section]) e.push('قسم مش معرّف: ' + m.section + ' (' + m.id + ')');
    });
    return e;
  }

  function load(force){
    if(inflight) return inflight;
    var url = FILE + (force ? ('?t=' + Date.now()) : '');
    inflight = fetch(url, {cache: force ? 'no-store' : 'default'}).then(function(r){
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function(j){
      var errs = validate(j);
      if(errs.length) throw new Error('السجل فيه أخطاء: ' + errs.slice(0, 4).join(' · ') + (errs.length > 4 ? ' (+' + (errs.length - 4) + ')' : ''));
      doc = j; error = null; seed();
      return doc;
    }).catch(function(e){
      error = (location.protocol === 'file:')
        ? 'مقدرتش أقرا registry.json من ملف محلي (كروم بيمنع fetch من file://). افتح التطبيق من اللينك المستضاف عشان السجل يتحمّل.'
        : ('السجل مش اتحمّل: ' + (e && e.message ? e.message : e));
      return null;
    }).then(function(r){ inflight = null; return r; });
    return inflight;
  }

  function seed(){
    var st = state();
    if(st.seeded) return;
    (doc.modules || []).forEach(function(m){
      if(m.status === 'installed' && (m.kind === 'core' || m.kind === 'builtin') && !st.installed[m.id]){
        st.installed[m.id] = {version: m.latest || (m.versions[m.versions.length-1] || {}).version, at: Hub.util.now(), hash: null, seeded: true};
      }
    });
    st.seeded = true; saveState(st);
  }

  function ready(){ return !!doc; }
  function err(){ return error; }
  function meta(){ return doc || {kinds:[], adapters:[], sections:[], modules:[]}; }
  function kinds(){ return meta().kinds || []; }
  function adapters(){ return meta().adapters || []; }
  function adapterOf(id){
    var l = adapters();
    for(var i=0;i<l.length;i++) if(l[i].id === id) return l[i];
    return {id:id, labelAr:id, available:false, requires:'', note:'مش معرّف'};
  }
  function sections(){ return (meta().sections || []).slice().sort(function(a,b){ return (a.order||0)-(b.order||0); }); }

  function importedModules(){
    var out = [];
    imports().forEach(function(src){
      (src.modules || []).forEach(function(m){ out.push(m); });
    });
    return out;
  }
  function list(){ return (doc ? (doc.modules || []) : []).concat(importedModules()); }
  function byId(id){
    var l = list();
    for(var i=0;i<l.length;i++) if(l[i].id === id) return l[i];
    return null;
  }
  function sourceOf(id){
    var hit = null;
    imports().forEach(function(src){
      (src.modules || []).forEach(function(m){ if(m.id === id) hit = src; });
    });
    if(hit) return {id: hit.id, name: hit.name, url: hit.url, trusted: !!hit.trusted, basis: 'import-time'};
    return {id: 'bundled', name: 'سجل التطبيق', url: (meta().sources && meta().sources[0] ? meta().sources[0].url : ''), trusted: true, basis: 'bundled'};
  }
  function conflicts(){
    var seen = {}, out = [];
    list().forEach(function(m){
      if(seen[m.id]) out.push(m.id); else seen[m.id] = true;
    });
    return out;
  }
  function kindOf(id){
    var k = kinds();
    for(var i=0;i<k.length;i++) if(k[i].id === id) return k[i];
    return {id:id, labelAr:id, label:id, adapter:'', untrusted:true, runtimeNote:''};
  }
  function latestOf(m){ var vs = m.versions || []; return vs.length ? vs[vs.length-1].version : ''; }
  function statusOf(m){
    var st = state();
    if(st.errors[m.id]) return 'error';
    if(st.installed[m.id]) return st.disabled[m.id] ? 'disabled' : 'installed';
    if(m.status === 'planned') return 'planned';
    if(m.status === 'disabled') return 'disabled';
    return 'available';
  }
  function installedVersion(id){ var st = state(); return st.installed[id] ? st.installed[id].version : null; }
  function updateAvailable(m){
    var cur = installedVersion(m.id);
    return !!(cur && latestOf(m) && cur !== latestOf(m));
  }
  function previousVersion(m){
    var cur = installedVersion(m.id), vs = m.versions || [];
    for(var i=0;i<vs.length;i++) if(vs[i].version === cur) return i > 0 ? vs[i-1].version : null;
    return null;
  }
  function cmp(a, b){
    var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for(var i=0;i<3;i++){ var d = (x[i]||0) - (y[i]||0); if(d) return d; }
    return 0;
  }
  function satisfies(ver, range){
    if(!range) return true;
    var m = /^(>=|<=|>|<|=|\^|~)?\s*([0-9][0-9.]*)$/.exec(String(range).trim());
    if(!m) return true;
    var op = m[1] || '=', want = m[2];
    if(op === '>=') return cmp(ver, want) >= 0;
    if(op === '<=') return cmp(ver, want) <= 0;
    if(op === '>') return cmp(ver, want) > 0;
    if(op === '<') return cmp(ver, want) < 0;
    if(op === '^') return cmp(ver, want) >= 0 && String(ver).split('.')[0] === String(want).split('.')[0];
    if(op === '~') return cmp(ver, want) >= 0 && String(ver).split('.')[0] === String(want).split('.')[0] && String(ver).split('.')[1] === String(want).split('.')[1];
    return cmp(ver, want) === 0;
  }
  function depRows(m){
    var out = [];
    (m.dependencies || []).forEach(function(d){
      var dep = byId(d.id);
      var row = {id: d.id, range: d.version || '', name: dep ? dep.name : d.id, present: !!dep,
                 installed: installedVersion(d.id), available: dep ? latestOf(dep) : null, ok: false, why: ''};
      if(!dep){ row.why = 'مش موجود في أي سجل'; return out.push(row); }
      if(!row.installed){
        row.ok = false;
        row.why = 'مش متثبت (المتاح ' + (row.available || '—') + ')';
        return out.push(row);
      }
      row.ok = satisfies(row.installed, d.version);
      row.why = row.ok ? ('متثبت ' + row.installed)
                       : ('المثبت ' + row.installed + ' مش مطابق للمطلوب ' + (d.version || ''));
      out.push(row);
    });
    return out;
  }
  function depsMissing(m){
    return depRows(m).filter(function(r){ return !r.ok; }).map(function(r){ return r.name + (r.why ? ' — ' + r.why : ''); });
  }
  function dependents(m){
    var out = [];
    list().forEach(function(x){
      (x.dependencies || []).forEach(function(d){ if(d.id === m.id && state().installed[x.id]) out.push(x.name || x.id); });
    });
    return out;
  }
  function compatOk(m){
    var c = m.compat || '';
    if(!c) return true;
    var major = APP_VERSION.split('.')[0], minor = APP_VERSION.split('.')[1];
    if(/^[0-9]+\.[0-9]+\.x$/.test(c)) return c === major + '.' + minor + '.x';
    if(c.indexOf(major + '.') === 0) return true;
    return c === APP_VERSION;
  }
  function consentNeeded(m){
    return (m.permissions || []).some(function(p){
      return /^(keys|chats|identity|process|files|repo|messages|sandbox):/.test(p);
    });
  }
  function consentGiven(id){ return !!state().consent[id]; }
  function giveConsent(id, on){
    var st = state();
    if(on) st.consent[id] = true; else delete st.consent[id];
    saveState(st);
  }
  function trusted(m){ return !!(m.security && m.security.trusted === true); }

  function log(action, id, msg){
    var st = state();
    st.log.unshift({t: Hub.util.now(), action: action, id: id, msg: msg});
    st.log = st.log.slice(0, 200);
    saveState(st);
  }
  function logAll(){ return state().log; }

  function fail(msg){ return {ok:false, msg:msg}; }
  function ok(msg){ return {ok:true, msg:msg}; }

  function installVersion(m, version){
    var declared = null;
    (m.versions || []).forEach(function(v){ if(v.version === version) declared = v; });
    if(!declared) return Promise.resolve(fail('نسخة ' + version + ' مش موجودة في السجل'));
    return hashOf(m, version).then(function(h){
      if(!h) return fail('المتصفح مش بيدعم SHA-256، فمش هثبت من غير فحص سلامة.');
      var want = (declared.integrity || {}).value;
      if(want !== h){
        var st = state(); st.errors[m.id] = 'فحص السلامة فشل'; saveState(st);
        log('integrity-fail', m.id, 'هاش النسخة ' + version + ' مش مطابق');
        return fail('فحص السلامة فشل: هاش الموديول مش مطابق للمعلن. التثبيت اتوقف.');
      }
      var st2 = state();
      st2.installed[m.id] = {version: version, at: Hub.util.now(), hash: h};
      delete st2.errors[m.id];
      saveState(st2);
      return ok('اتثبت ' + m.name + ' ' + version + ' — الهاش مطابق.');
    });
  }

  function install(id){
    var m = byId(id);
    if(!m) return Promise.resolve(fail('موديول مش موجود في السجل'));
    if(installedVersion(id)) return Promise.resolve(fail('متثبت بالفعل'));
    if(!trusted(m) && !consentGiven(id + ':install')) return Promise.resolve(fail('موديول من مصدر غير موثوق: لازم موافقة صريحة على تثبيته الأول'));
    var miss = depsMissing(m);
    if(miss.length) return Promise.resolve(fail('الاعتماديات مش مكتملة: ' + miss.join(' · ')));
    if(!compatOk(m)) return Promise.resolve(fail('مش متوافق مع نسخة التطبيق ' + APP_VERSION + ' (مطلوب ' + m.compat + ')'));
    return installVersion(m, latestOf(m)).then(function(r){
      if(r.ok){
        log('install', id, 'ثبت ' + latestOf(m));
        var needsPerms = consentNeeded(m) && !consentGiven(id);
        var needsCost = (m.cost || {}).tier === 'paid' && !consentGiven(id + ':cost');
        if(needsPerms || needsCost){
          var st = state(); st.disabled[id] = true; saveState(st);
          r.msg += ' — متعطّل لحد ما توافق على الصلاحيات.';
        }
      }
      return r;
    });
  }
  function update(id){
    var m = byId(id);
    if(!m) return Promise.resolve(fail('موديول مش موجود'));
    if(!installedVersion(id)) return Promise.resolve(fail('مش متثبت، ثبته الأول'));
    if(!updateAvailable(m)) return Promise.resolve(fail('مفيش تحديث'));
    var before = installedVersion(id);
    return installVersion(m, latestOf(m)).then(function(r){
      if(r.ok) log('update', id, before + ' → ' + latestOf(m));
      else log('update-fail', id, 'فضل على ' + before);
      return r;
    });
  }
  function rollback(id){
    var m = byId(id);
    if(!m) return Promise.resolve(fail('موديول مش موجود'));
    var prev = previousVersion(m);
    if(!prev) return Promise.resolve(fail('مفيش نسخة أقدم ترجع لها'));
    var before = installedVersion(id);
    return installVersion(m, prev).then(function(r){ if(r.ok) log('rollback', id, before + ' → ' + prev); return r; });
  }
  function uninstall(id){
    var m = byId(id);
    if(!m) return Promise.resolve(fail('موديول مش موجود'));
    if(!installedVersion(id)) return Promise.resolve(fail('مش متثبت'));
    var dep = dependents(m);
    if(dep.length) return Promise.resolve(fail('مينفعش: ' + dep.join('، ') + ' بيعتمد عليه'));
    var st = state();
    delete st.installed[id]; delete st.disabled[id]; delete st.errors[id]; delete st.consent[id]; delete st.config[id];
    saveState(st);
    log('uninstall', id, 'اتشال');
    return Promise.resolve(ok('اتشال ' + m.name));
  }
  function enable(id){
    var m = byId(id);
    if(!m) return Promise.resolve(fail('موديول مش موجود'));
    if(!installedVersion(id)) return Promise.resolve(fail('ثبته الأول'));
    if(!m.run || m.run.available === false){
      var ad = adapterOf((m.run || {}).adapter);
      return Promise.resolve(fail('مش هينفع يتفعّل: ' + ((m.run && m.run.reason) || ad.note || 'التنفيذ مش موجود')));
    }
    if(consentNeeded(m) && !consentGiven(id)) return Promise.resolve(fail('محتاج موافقة صريحة على الصلاحيات الأول'));
    if((m.cost || {}).tier === 'paid' && !consentGiven(id + ':cost')) return Promise.resolve(fail('موديول مدفوع: لازم توافق على التكلفة الأول'));
    var st = state(); delete st.disabled[id]; saveState(st);
    log('enable', id, 'اتفعّل');
    return Promise.resolve(ok('اتفعّل ' + m.name));
  }
  function disable(id){
    var m = byId(id);
    if(!m) return Promise.resolve(fail('موديول مش موجود'));
    if(!installedVersion(id)) return Promise.resolve(fail('مش متثبت'));
    var st = state(); st.disabled[id] = true; saveState(st);
    log('disable', id, 'اتعطّل');
    return Promise.resolve(ok('اتعطّل ' + m.name));
  }
  function checkIntegrity(id){
    var m = byId(id);
    if(!m) return Promise.resolve(fail('موديول مش موجود'));
    var ver = installedVersion(id) || latestOf(m);
    var declared = null;
    (m.versions || []).forEach(function(v){ if(v.version === ver) declared = v; });
    return hashOf(m, ver).then(function(h){
      var want = declared && declared.integrity ? declared.integrity.value : '';
      if(!h) return fail('المتصفح مش بيدعم SHA-256');
      if(h === want){ return ok('السلامة سليمة — الهاش مطابق (' + h.slice(0,12) + '…)'); }
      var st = state(); st.errors[id] = 'فحص السلامة فشل'; saveState(st);
      log('integrity-fail', id, 'متوقع ' + String(want).slice(0,12) + '… وفعلي ' + h.slice(0,12) + '…');
      return fail('هاش مش مطابق: المتوقع ' + String(want).slice(0,12) + '… والفعلي ' + h.slice(0,12) + '…');
    });
  }
  function updates(){
    return list().filter(function(m){ return updateAvailable(m); });
  }
  function costSummary(){
    var all = list(), paid = all.filter(function(m){ return (m.cost||{}).tier === 'paid'; });
    var paidOn = paid.filter(function(m){ return statusOf(m) === 'installed'; });
    return {total: all.length, paid: paid.length, paidEnabled: paidOn.length,
            monthly: paidOn.length ? 'مش $0 — راجع التكلفة' : '$0'};
  }
  function emergencyDisable(){
    var st = state(), n = 0;
    list().forEach(function(m){
      if(st.installed[m.id] && m.kind !== 'core' && m.kind !== 'builtin'){ st.disabled[m.id] = true; n++; }
    });
    saveState(st);
    log('emergency-disable', '*', n + ' موديول اتعطّل');
    return ok('اتعطّل ' + n + ' موديول. الأساسيات فضلت شغالة.');
  }

  /* ---------- sources: import definitions only, never execute ---------- */
  function sources(){
    var out = (meta().sources || []).map(function(x){
      return {id: x.id, name: x.name, url: x.url, trusted: !!x.trusted, count: (doc.modules || []).length, bundled: true, note: x.note || ''};
    });
    imports().forEach(function(x){
      out.push({id: x.id, name: x.name, url: x.url, trusted: !!x.trusted, count: (x.modules || []).length,
                bundled: false, at: x.at, error: x.error || '', note: x.note || ''});
    });
    return out;
  }
  function importSource(url, name){
    var u = String(url || '').trim();
    if(!/^https:\/\//.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(u)) return Promise.resolve(fail('المصدر لازم يكون https'));
    if(!Hub.net.allowed(u)) return Promise.resolve(fail(Hub.net.msg(u)));
    var id = 'src-' + (u.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40));
    return fetch(u, {cache: 'no-store'}).then(function(r){
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function(j){
      var errs = validate(j);
      if(errs.length) throw new Error('الملف مرفوض: ' + errs.slice(0, 3).join(' · '));
      var mods = (j.modules || []).map(function(m){ return JSON.parse(JSON.stringify(m)); });
      var jobs = [];
      mods.forEach(function(m){
        m.versions.forEach(function(v){
          jobs.push(hashOf(m, v.version).then(function(h){ v.integrity = {algo:'sha256', value:h, basis:'import-time'}; }));
        });
      });
      return Promise.all(jobs).then(function(){
        var all = imports().filter(function(x){ return x.id !== id; });
        all.push({id: id, name: name || ('سجل ' + (j.registryVersion || '')), url: u,
                  trusted: false, at: Hub.util.now(), modules: mods, error: '',
                  note: 'التعريفات اتحققت واتحسب هاشها وقت الاستيراد. ده بيثبت إن التعريف متغيّرش بعد الاستيراد، مش إن المؤلف موثوق.'});
        saveImports(all);
        log('import-source', id, mods.length + ' تعريف مستورد من ' + u);
        return ok('استوردت ' + mods.length + ' تعريف. مفيش حاجة اتثبتت ولا اشتغلت.');
      });
    }).catch(function(e){
      var all = imports().filter(function(x){ return x.id !== id; });
      all.push({id: id, name: name || u, url: u, trusted: false, at: Hub.util.now(), modules: [], error: (e && e.message) || 'فشل'});
      saveImports(all);
      return fail('مستوردش: ' + ((e && e.message) || 'خطأ شبكة'));
    });
  }

  function removeSource(id){
    var all = imports().filter(function(x){ return x.id !== id; });
    saveImports(all);
    log('remove-source', id, 'اتشال');
    return ok('اتشال المصدر وتعريفاته');
  }

  /* ---------- per-module configuration (local settings only) ---------- */
  function configSchema(m){ return Object.prototype.toString.call(m.config) === '[object Array]' ? m.config : []; }
  function getConfig(id){
    var st = state(), saved = st.config[id] || {}, out = {};
    var m = byId(id);
    if(m) configSchema(m).forEach(function(c){ out[c.key] = (c.key in saved) ? saved[c.key] : c.default; });
    return out;
  }
  function setConfig(id, obj){
    var st = state(); st.config[id] = obj; saveState(st);
    log('config', id, 'الإعدادات اتحدثت');
    return ok('الإعدادات اتحفظت على الجهاز');
  }

  return {load:load, ready:ready, error:err, meta:meta, kinds:kinds, adapters:adapters, adapterOf:adapterOf,
          sections:sections, list:list, byId:byId, kindOf:kindOf, statusOf:statusOf, latestOf:latestOf,
          installedVersion:installedVersion, updateAvailable:updateAvailable, previousVersion:previousVersion,
          depsMissing:depsMissing, depRows:depRows, dependents:dependents, compatOk:compatOk, conflicts:conflicts,
          consentNeeded:consentNeeded, consentGiven:consentGiven, giveConsent:giveConsent, trusted:trusted,
          install:install, uninstall:uninstall, enable:enable, disable:disable, update:update, rollback:rollback,
          checkIntegrity:checkIntegrity, updates:updates, costSummary:costSummary, emergencyDisable:emergencyDisable,
          sources:sources, sourceOf:sourceOf, importSource:importSource, removeSource:removeSource,
          configSchema:configSchema, getConfig:getConfig, setConfig:setConfig,
          log:log, logAll:logAll, state:state, APP_VERSION:APP_VERSION};
})();

