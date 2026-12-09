/* ---------------- LAYER 2: provider adapters + model catalog ----------------
   ProviderAdapter contract (adding a provider = adding one object here):
     { id, label, needs:['key'] | ['baseUrl','key','model'],
       listModels() -> Promise<Model[]>,
       chat({model, messages, key, baseUrl, signal, onDelta}) -> Promise<void> }
   Model = { provider, id, name, ctx, tags[], evidence, checked }
     evidence: 'live' = read from the provider's own API just now
               'pricing-page' = read from the provider's published pricing page
   A model enters the catalog only with evidence it is free. There is no
   "assume free" path: unknown freeness means the model is not listed.
--------------------------------------------------------------------------- */
Hub.stream = (function(){
  function sse(res, onData){
    var reader = res.body.getReader(), dec = new TextDecoder(), buf = '';
    function handle(block){
      var lines = block.split(/\r?\n/);
      for(var j=0;j<lines.length;j++){
        var line = lines[j];
        if(line.indexOf('data:') !== 0) continue;
        var data = line.slice(5).trim();
        if(!data || data === '[DONE]') continue;
        var obj; try{ obj = JSON.parse(data); }catch(e){ continue; }
        onData(obj);
      }
    }
    return (function pump(){
      return reader.read().then(function(r){
        if(r.done){ if(buf.trim()) handle(buf); return; }
        buf += dec.decode(r.value, {stream:true});
        var m;
        while((m = buf.match(/\r?\n\r?\n/)) && m.index != null){
          var block = buf.slice(0, m.index);
          buf = buf.slice(m.index + m[0].length);
          handle(block);
        }
        return pump();
      });
    })();
  }
  function apiError(status, body){
    var msg = '';
    try{
      var j = JSON.parse(body);
      if(Array.isArray(j)) j = j[0] || {};
      if(j.error) msg = j.error.message || (typeof j.error === 'string' ? j.error : '');
      if(!msg) msg = j.message || '';
    }catch(e){ msg = String(body||'').slice(0,240); }
    if(!msg) msg = String(body||'').slice(0,240);
    var unavailable = status === 404 ||
      /no longer available|not found|does not exist|not supported|is not available|not available/i.test(msg);
    var e = new Error(unavailable
      ? 'الموديل ده مش متاح على مفتاحك دلوقتي. رد المزوّد: ' + msg
      : 'خطأ ' + status + ' من المزوّد: ' + msg);
    e.status = status;
    e.modelUnavailable = !!unavailable;
    e.providerMsg = msg;
    return e;
  }
  return {sse:sse, apiError:apiError};
})();

Hub.catalog = (function(){
  var CHECKED = Hub.util.CHECKED;
  var OR_CACHE_KEY = 'uaihub.v2.orfree';
  /* Free OpenRouter models that failed a real one-line request on a free key
     (8 Dec 2026). They stay out of the list until someone re-tests them. */
  var OPENROUTER_FAILED = {
    'scaledown/toolcall:free': '400 — the model rejects a plain chat message and needs a tools array',
    'google/gemma-4-31b-it:free': '429 — temporarily rate-limited upstream on two separate tries'
  };
  var adapters = {};
  var order = [];

  /* --- Gemini: free tier comes from ai.google.dev/gemini-api/docs/pricing (no pricing in the API) --- */
  /* Every id here answered a real one-line request on a free key on 8 Dec 2026.
     Removed the same day, with the reason Google gave:
       gemini-2.5-flash-lite  404 "no longer available to new users"
       gemini-3.6-flash       503 high demand, no answer
       gemini-3.8-flash       no first byte in 14s
       gemini-4-hydrogen      503 high demand, no answer
     A listed model that fails is worse than a short list. */
  var GEMINI_FREE = [
    {id:'gemini-3.5-flash-lite', name:'Gemini 3.5 Flash Lite', ctx:null, tags:['fast']},
    {id:'gemini-3.1-flash-lite', name:'Gemini 3.1 Flash Lite', ctx:null, tags:['fast']}
  ];
  var gemini = {
    id:'gemini', label:'Gemini', needs:['key'], evidence:'pricing-page',
    listModels:function(){
      return Promise.resolve(GEMINI_FREE.map(function(m){
        return {provider:'gemini', id:m.id, name:m.name, ctx:m.ctx, tags:m.tags.slice(),
                evidence:'pricing-page', checked:CHECKED};
      }));
    },
    chat:function(o){
      var key = o.key;
      var contents = (o.messages||[]).filter(function(m){
        return m.role === 'user' || m.role === 'assistant';
      }).map(function(m){ return {role: m.role === 'user' ? 'user' : 'model', parts:[{text: m.content}]}; });
      var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(o.model) +
        ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(key);
      return fetch(url, {method:'POST', signal:o.signal, headers:{'Content-Type':'application/json'},
        body: JSON.stringify({contents: contents, generationConfig: (o.maxTokens ? {maxOutputTokens: o.maxTokens} : {})})
      }).then(function(res){
        if(!res.ok) return res.text().then(function(t){
          var ae = Hub.stream.apiError(res.status, t);
          try{ var ra = res.headers && res.headers.get('retry-after'); if(ra) ae.retryAfter = Number(ra) || null; }catch(x){}
          throw ae;
        });
        return Hub.stream.sse(res, function(d){
          if(d.error) throw Hub.stream.apiError(d.error.code || 500, JSON.stringify(d));
          var c = d.candidates && d.candidates[0];
          if(!c) return;
          var parts = (c.content && c.content.parts) || [];
          var txt = parts.map(function(p){ return p.text || ''; }).join('');
          if(txt) o.onDelta(txt);
          if(d.usageMetadata && o.onUsage){
            o.onUsage({prompt:d.usageMetadata.promptTokenCount, completion:d.usageMetadata.candidatesTokenCount,
                       total:d.usageMetadata.totalTokenCount});
          }
          if(c.finishReason === 'SAFETY' || c.finishReason === 'PROHIBITED_CONTENT' ||
             c.finishReason === 'BLOCKLIST' || c.finishReason === 'RECITATION'){
            throw new Error('الموديل رفض يكمل الرد (finishReason: ' + c.finishReason + ').');
          }
        });
      });
    }
  };

  /* --- OpenRouter: freeness read live from /api/v1/models (id :free + zero price) --- */
  var openrouter = {
    id:'openrouter', label:'OpenRouter', needs:['key'], evidence:'live',
    listModels:function(){
      return fetch('https://openrouter.ai/api/v1/models').then(function(r){
        if(!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function(j){
        var list = (j.data || []).filter(function(m){
          if(!/:free$/.test(m.id)) return false;
          if(OPENROUTER_FAILED[m.id]) return false;
          var p = m.pricing || {};
          return Number(p.prompt) === 0 && Number(p.completion) === 0;
        }).map(function(m){
          var tags = [];
          var sp = m.supported_parameters || [];
          if(sp.indexOf('tools') >= 0) tags.push('tools');
          if(sp.indexOf('reasoning') >= 0) tags.push('reasoning');
          if((m.context_length || 0) >= 200000) tags.push('long-context');
          return {provider:'openrouter', id:m.id, name:m.name || m.id.replace(/:free$/,''),
                  ctx:m.context_length || null, tags:tags, evidence:'live', checked:CHECKED};
        }).sort(function(a,b){ return (b.ctx||0) - (a.ctx||0); });
        if(!list.length) throw new Error('القايمة رجعت فاضية');
        Hub.storage.set(OR_CACHE_KEY, {list:list, ts:Hub.util.now()});
        return list;
      });
    },
    chat:function(o){
      if(o.baseUrl && !Hub.net.allowed(o.baseUrl)) return Promise.reject(new Error(Hub.net.msg(o.baseUrl)));
      var headers = {'Content-Type':'application/json'};
      if(o.key) headers['Authorization'] = 'Bearer ' + o.key;
      var body = {model:o.model, stream:true, usage:{include:true}, messages:(o.messages||[]).filter(function(m){
        return m.role === 'user' || m.role === 'assistant';
      }).map(function(m){ return {role:m.role, content:m.content}; })};
      if(o.maxTokens) body.max_tokens = o.maxTokens;
      return fetch('https://openrouter.ai/api/v1/chat/completions',
        {method:'POST', signal:o.signal, headers:headers, body:JSON.stringify(body)})
        .then(function(res){
          if(!res.ok) return res.text().then(function(t){
          var ae = Hub.stream.apiError(res.status, t);
          try{ var ra = res.headers && res.headers.get('retry-after'); if(ra) ae.retryAfter = Number(ra) || null; }catch(x){}
          throw ae;
        });
          return Hub.stream.sse(res, function(d){
            if(d.error) throw Hub.stream.apiError((d.error.code || 500), JSON.stringify(d));
            if(d.usage && o.onUsage){
              o.onUsage({prompt:d.usage.prompt_tokens, completion:d.usage.completion_tokens, total:d.usage.total_tokens});
            }
            var ch = d.choices && d.choices[0];
            if(!ch) return;
            if(ch.finish_reason === 'error') throw new Error('المزوّد وقف الرد بخطأ في وسط الاستريم.');
            var delta = ch.delta || ch.message || {};
            var txt = delta.content;
            if(typeof txt === 'string' && txt) o.onDelta(txt);
            else if(Array.isArray(txt)) txt.forEach(function(p){ if(p && p.text) o.onDelta(p.text); });
          });
        });
    }
  };

  /* --- Custom OpenAI-compatible endpoint (local Ollama / LM Studio / own server) --- */
  var custom = {
    id:'custom', label:'سيرفر خاص', needs:['baseUrl','key','model'], evidence:'self-hosted',
    listModels:function(){
      var c = Hub.keys.get('custom');
      if(!c.baseUrl) return Promise.resolve([]);
      if(!Hub.net.allowed(c.baseUrl)) return Promise.reject(new Error(Hub.net.msg(c.baseUrl)));
      var headers = {};
      if(c.key) headers['Authorization'] = 'Bearer ' + c.key;
      return fetch(String(c.baseUrl).replace(/\/+$/,'') + '/models', {headers:headers})
        .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function(j){
          return (j.data || []).map(function(m){
            return {provider:'custom', id:m.id, name:m.id, ctx:null, tags:[],
                    evidence:'self-hosted', checked:CHECKED};
          });
        });
    },
    chat:function(o){
      var headers = {'Content-Type':'application/json'};
      if(o.key) headers['Authorization'] = 'Bearer ' + o.key;
      var body = {model:o.model, stream:true, stream_options:{include_usage:true}, messages:(o.messages||[]).filter(function(m){
        return m.role === 'user' || m.role === 'assistant';
      }).map(function(m){ return {role:m.role, content:m.content}; })};
      if(o.maxTokens) body.max_tokens = o.maxTokens;
      return fetch(String(o.baseUrl).replace(/\/+$/,'') + '/chat/completions',
        {method:'POST', signal:o.signal, headers:headers, body:JSON.stringify(body)})
        .then(function(res){
          if(!res.ok) return res.text().then(function(t){
          var ae = Hub.stream.apiError(res.status, t);
          try{ var ra = res.headers && res.headers.get('retry-after'); if(ra) ae.retryAfter = Number(ra) || null; }catch(x){}
          throw ae;
        });
          return Hub.stream.sse(res, function(d){
            if(d.error) throw Hub.stream.apiError((d.error.code || 500), JSON.stringify(d));
            if(d.usage && o.onUsage){
              o.onUsage({prompt:d.usage.prompt_tokens, completion:d.usage.completion_tokens, total:d.usage.total_tokens});
            }
            var ch = d.choices && d.choices[0];
            if(!ch) return;
            var delta = ch.delta || {};
            if(typeof delta.content === 'string' && delta.content) o.onDelta(delta.content);
          });
        });
    }
  };

  function register(a){ if(!adapters[a.id]){ adapters[a.id] = a; order.push(a.id); } }
  /* --- Simulated provider: recorded replies, no network, never in the model list.
         Only the demo run uses it, and every surface labels it as simulation. --- */
  var sim = {
    id:'sim', label:'محاكاة', needs:[], evidence:'simulated',
    listModels:function(){ return Promise.resolve([]); },
    chat:function(o){
      var last = (o.messages || []).map(function(m){ return m.content; }).join('\n');
      var reply;
      if(last.indexOf('"subtasks"') >= 0){
        reply = JSON.stringify({criteria:['الرد فيه نقطتين ملموستين','مفيش أرقام مخترعة'],
          subtasks:[{id:'s1', role:'researcher', title:'نقطتين عن الموضوع', brief:'اكتب نقطتين', deps:[]},
                    {id:'s2', role:'tester', title:'خطوة عملية واحدة', brief:'اكتب خطوة واحدة', deps:['s1']}]});
      } else if(last.indexOf('"perCriterion"') >= 0){
        reply = JSON.stringify({perCriterion:[{criterion:'الرد فيه نقطتين ملموستين', verdict:'pass', evidence:'النتيجة فيها نقطتين'},
                                              {criterion:'مفيش أرقام مخترعة', verdict:'pass', evidence:'مفيش أرقام'}],
                                objections:[], verdict:'pass'});
      } else if(last.indexOf('"criteria":[{"criterion"') >= 0){
        reply = JSON.stringify({criteria:[{criterion:'الرد فيه نقطتين ملموستين', met:true, note:'ok'},
                                          {criterion:'مفيش أرقام مخترعة', met:true, note:'ok'}], verdict:'pass'});
      } else if(last.indexOf('"summary"') >= 0){
        reply = JSON.stringify({summary:'خطوتين لتنظيم الوقت: ابدأ بمهمة صغيرة ومحددة، وحدد وقت ثابت كل يوم للتنفيذ. (ده رد محاكاة مسجّل، مش إجابة موديل حقيقي.)',
          contributions:[{agent:'الباحث', point:'ابدأ بمهمة صغيرة ومحددة بدل مهمة كبيرة مرة واحدة.'},
                         {agent:'المختبِر', point:'حدد وقت ثابت كل يوم للتنفيذ.'}],
          disagreements:[], assumptions:['الوقت المتاح مش معروف، فافترضنا ٢٠ دقيقة في اليوم'],
          unverified:[], sources:[]});
      } else {
        reply = '١) ابدأ بمهمة صغيرة ومحددة بدل مهمة كبيرة مرة واحدة.\n٢) حدد وقت ثابت كل يوم للتنفيذ.';
      }
      return new Promise(function(res){
        setTimeout(function(){
          var chunks = reply.match(/[\s\S]{1,24}/g) || [reply];
          var i = 0;
          (function pump(){
            if(i >= chunks.length){ res(); return; }
            if(o.onDelta) o.onDelta(chunks[i++]);
            setTimeout(pump, 30);
          })();
        }, 150);
      });
    }
  };
  [gemini, openrouter, custom, sim].forEach(register);

  var cache = {models:[], errors:{}, stale:{}, at:null};
  var LIST_TIMEOUT = 12000;
  function listKey(p){ return 'uaihub.v2.list.' + p; }
  function withTimeout(pr, ms){
    return new Promise(function(res, rej){
      var done = false;
      var t = setTimeout(function(){ if(!done){ done = true; rej(new Error('timeout')); } }, ms);
      Promise.resolve(pr).then(function(v){ if(done) return; done = true; clearTimeout(t); res(v); },
                               function(e){ if(done) return; done = true; clearTimeout(t); rej(e); });
    });
  }
  function statusOf(err){
    if(!err) return 0;
    if(err.status) return Number(err.status) || 0;
    var mm = String(err.message || err).match(/\b(401|403|404|429|5\d\d)\b/);
    return mm ? Number(mm[1]) : 0;
  }
  /* Arabic message per failure kind, so the UI never shows a raw status code alone */
  function arMsg(err){
    var st = statusOf(err), m = String((err && err.message) || err || '');
    if(st === 401 || st === 403) return 'المفتاح مرفوض أو منتهي (' + st + '). راجع المفتاح في تبويب المفاتيح.';
    if(st === 404) return 'المسار مش موجود عند المزوّد (404). غالبًا الـAPI اتغيّر.';
    if(st === 429) return 'المزوّد رافض بسبب حد الطلبات (429). استنى شوية وجرّب تاني.';
    if(st >= 500) return 'المزوّد واقع دلوقتي (' + st + '). جرّب تاني بعد شوية.';
    if(/timeout/i.test(m)) return 'جلب القايمة خد أكتر من ' + Math.round(LIST_TIMEOUT/1000) + ' ثانية واتلغى.';
    if(/failed to fetch|network|load failed/i.test(m)) return 'مش قادر أوصل للمزوّد (شبكة أو حجب).';
    return 'فشل جلب القايمة: ' + m.slice(0, 140);
  }
  function readCache(p){
    var v = Hub.storage.get(listKey(p), null);
    return (v && Array.isArray(v.list) && v.list.length) ? v : null;
  }
  function writeCache(p, list){ Hub.storage.set(listKey(p), {list:list, ts:Date.now()}); }
  function fetchList(id){
    var a = adapters[id];
    function once(n){
      return withTimeout(Promise.resolve().then(function(){ return a.listModels(); }), LIST_TIMEOUT)
        .then(null, function(err){
          var st = statusOf(err);
          var retryable = !st || st === 429 || st >= 500;
          if(n === 0 && retryable){
            return new Promise(function(r){ setTimeout(r, 800); }).then(function(){ return once(1); });
          }
          throw err;
        });
    }
    return once(0);
  }

  function seed(){
    var out = [];
    GEMINI_FREE.forEach(function(m){
      out.push({provider:'gemini', id:m.id, name:m.name, ctx:m.ctx, tags:m.tags.slice(),
                evidence:'pricing-page', checked:CHECKED});
    });
    var gc = readCache('openrouter');
    var or = gc ? gc : Hub.storage.get(OR_CACHE_KEY, null);
    if(or && Array.isArray(or.list)) out = out.concat(or.list);
    var gg = readCache('gemini');
    if(gg) out = out.concat(gg.list.filter(function(m){ return !out.some(function(x){ return x.id === m.id && x.provider === m.provider; }); }));
    cache.models = out;
    return out;
  }
  seed();

  function refresh(ids){
    var wanted = ids && ids.length ? ids : order;
    var jobs = wanted.map(function(id){
      return fetchList(id).then(function(list){
        cache.errors[id] = null;
        cache.stale[id] = null;
        if(list && list.length) writeCache(id, list);
        return list;
      }, function(err){
        var c = readCache(id);
        cache.errors[id] = arMsg(err);
        cache.stale[id] = c ? c.ts : null;
        return c ? c.list : [];
      });
    });
    return Promise.all(jobs).then(function(groups){
      var merged = [];
      var seen = {};
      groups.forEach(function(g){ g.forEach(function(m){
        var k = m.provider + '|' + m.id;
        if(seen[k]) return; seen[k] = 1; merged.push(m);
      }); });
      if(merged.length){ cache.models = merged; cache.at = Hub.util.now(); }
      else { seed(); }
      return {models: cache.models, errors: cache.errors};
    });
  }

  function list(){ return cache.models.slice(); }
  function byId(provider, id){
    return cache.models.filter(function(m){ return m.provider === provider && m.id === id; })[0] || null;
  }
  function isFree(provider, id){
    if(provider === 'custom') return true; /* self-hosted: nothing is billed per token */
    return !!byId(provider, id);
  }
  function adaptersList(){ return order.map(function(id){ return adapters[id]; }); }
  function adapter(id){ return adapters[id]; }

  return {register:register, refresh:refresh, list:list, byId:byId, isFree:isFree,
          adapters:adaptersList, adapter:adapter, errors:function(){ return cache.errors; },
          stale:function(){ return cache.stale; }, at:function(){ return cache.at; }};
})();

