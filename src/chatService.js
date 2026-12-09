/* ---------------- LAYER 4: chat service (the only place that calls adapters) ---------------- */
Hub.chatService = (function(){
  var state = {busy:false, ctrl:null};
  function resolveModel(text){
    var sel = Hub.state.s.sel;
    if(sel.mode === 'fixed' && sel.provider && sel.model){
      var m = Hub.catalog.byId(sel.provider, sel.model);
      if(sel.provider === 'custom'){
        return {model:{provider:'custom', id:sel.model, name:sel.model, ctx:null, tags:[], evidence:'self-hosted'},
          reason:'اخترته بنفسك من القايمة (سيرفر خاص).'};
      }
      if(!m){
        return {model:null, reason:'الموديل المختار مش في قايمة الموديلات المجانية، فمش هينادي عليه. غيّر الموديل من تبويب الموديلات.'};
      }
      return {model:m, reason:'اخترته بنفسك من قايمة الموديلات المجانية.'};
    }
    return Hub.router.pick(text);
  }
  function send(text, hooks){
    if(state.busy) return Promise.resolve({skipped:'busy'});
    var chat = Hub.chats.current();
    var picked = resolveModel(text);
    if(!picked.model){
      hooks.onError(picked.reason, null);
      return Promise.resolve({error:picked.reason});
    }
    var m = picked.model;
    if(!Hub.keys.status(m.provider)){
      hooks.onError('مفيش مفتاح محفوظ لـ' + Hub.keys.META[m.provider].label + '. افتح تبويب المفاتيح.', null);
      return Promise.resolve({error:'no-key'});
    }
    var userMsg = {role:'user', content:text, ts:Hub.util.now()};
    Hub.chats.push(chat, userMsg);
    if(chat.title === 'محادثة جديدة' || !chat.title){
      chat.title = text.replace(/\s+/g,' ').trim().slice(0,42) || 'محادثة';
    }
    var bot = {role:'assistant', content:'', ts:Hub.util.now(),
      provider:m.provider, model:m.id, modelName:m.name, routerReason:picked.reason};
    Hub.chats.push(chat, bot);
    if(Hub.limits) Hub.limits.hit(m.provider);
    state.busy = true;
    state.ctrl = ('AbortController' in window) ? new AbortController() : null;
    hooks.onStart(chat, bot);
    var adapter = Hub.catalog.adapter(m.provider);
    var rawKey = Hub.keys.get(m.provider);
    var payload = {
      model:m.id, messages:chat.messages.slice(0, -1),
      key:(typeof rawKey === 'string' ? rawKey : ((rawKey && rawKey.key) || '')),
      baseUrl:(typeof rawKey === 'object' && rawKey ? (rawKey.baseUrl || '') : ''),
      signal:state.ctrl ? state.ctrl.signal : undefined,
      onDelta:function(d){ bot.content += d; hooks.onDelta(bot); }
    };
    var tried = [m.id];
    function nextFreeModel(){
      var pool = Hub.catalog.list().filter(function(x){
        return x.provider === m.provider && tried.indexOf(x.id) < 0;
      });
      if(!pool.length) return null;
      for(var i=0;i<pool.length;i++){ if(pool[i].tags.indexOf('fast') >= 0) return pool[i]; }
      return pool[0];
    }
    function attempt(){
      return adapter.chat(payload).then(function(){
        if(!bot.content.trim()) throw new Error('المزوّد خلّص من غير ما يرجّع أي نص. مفيش رد اتكتب.');
        bot.done = true; Hub.chats.save(); hooks.onDone(chat, bot);
        return {ok:true, model:payload.model};
      }, function(err){
        var aborted = err && (err.name === 'AbortError');
        if(!aborted && err && err.modelUnavailable && tried.length < 3){
          var next = nextFreeModel();
          if(next){
            tried.push(next.id);
            chat.messages.push({role:'note', ts:Hub.util.now(),
              content:'الموديل «' + (bot.modelName || payload.model) + '» مش متاح على مفتاحك، فجرّبت «' +
                next.name + '» بدله.'});
            bot.content = ''; bot.done = false;
            bot.model = next.id; bot.modelName = next.name;
            payload.model = next.id;
            hooks.onStart(chat, bot);
            return attempt();
          }
        }
        if(!bot.content.trim()){
          chat.messages = chat.messages.filter(function(x){ return x !== bot; });
        } else { bot.done = true; }
        var msg = aborted ? 'وقفت الرد بنفسي.' : (err && err.message ? err.message : String(err));
        chat.messages.push({role:'error', content:msg, ts:Hub.util.now()});
        Hub.chats.save();
        hooks.onError(msg, chat);
        return {error:msg};
      });
    }
    return attempt().then(function(r){
      state.busy = false; state.ctrl = null;
      hooks.onEnd(chat);
      return r;
    });
  }
  function stop(){ if(state.ctrl) state.ctrl.abort(); }
  return {send:send, stop:stop, isBusy:function(){ return state.busy; }};
})();

