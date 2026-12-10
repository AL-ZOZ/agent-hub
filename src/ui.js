Hub.ui = (function(){
  var U = Hub.util, esc = U.esc, md = Hub.md;
  var view = 'chat', rafPending = false, lastBotEl = null;

  function $(id){ return document.getElementById(id); }

  function setView(v){
    view = v;
    ['chat','models','keys','modules','agents','quality','system'].forEach(function(n){
      $('v-' + n).classList.toggle('hidden', n !== v);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#tabbar button'), function(b){
      b.classList.toggle('on', b.getAttribute('data-view') === v);
    });
    $('viewtitle').textContent = {chat:'المحادثة', models:'الموديلات', keys:'المفاتيح', modules:'الموديولات', agents:'الوكلاء', quality:'اختبار الجودة', system:'حالة النظام'}[v];
    if(v === 'models') renderExplorer();
    if(v === 'keys') renderKeys();
    if(v === 'modules') renderModules();
    if(v === 'agents') renderAgents();
    if(v === 'quality') renderQuality();
    if(v === 'system') renderSystem();
    if(v === 'chat') renderChat();
    renderChip();
  }

  function renderChip(){
    var sel = Hub.state.s.sel, label;
    if(sel.mode === 'fixed' && sel.model){
      var m = Hub.catalog.byId(sel.provider, sel.model);
      label = m ? m.name : sel.model;
    } else {
      label = 'راوتر ذكي (مجاني)';
    }
    var node = $('modelchip').querySelector('.mname');
    node.textContent = label;
    node.setAttribute('dir', 'auto');
  }

  /* ---- chat ---- */
  function msgHTML(m){
    if(m.role === 'user'){
      return '<div class="msg user"><div class="body">' + md.render(m.content) + '</div></div>';
    }
    if(m.role === 'note'){
      return '<div class="msg note"><div class="body">' + esc(m.content) + '</div></div>';
    }
    if(m.role === 'error'){
      return '<div class="msg err"><div class="who">خطأ — مفيش إجابة اتولدت</div>' +
        '<div class="body">' + esc(m.content) + '</div></div>';
    }
    var who = '<div class="who"><span>' + esc(m.modelName || m.model || '') + '</span>' +
      '<span class="tag">' + esc(Hub.keys.META[m.provider] ? Hub.keys.META[m.provider].label : (m.provider||'')) + '</span></div>';
    var router = m.routerReason ? '<div class="routerline">راوتر: <b>' + esc(m.modelName || m.model) +
      '</b><span>—</span><span>' + esc(m.routerReason) + '</span></div>' : '';
    var body = md.render(m.content || '');
    if(!m.done) body += '<span class="cursor"></span>';
    return '<div class="msg bot">' + who + router + '<div class="body">' + body + '</div></div>';
  }
  function renderChat(){
    var box = $('msgs'), chat = Hub.chats.current();
    var nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
    if(!chat.messages.length){
      box.innerHTML = '<div class="empty"><div class="big">اكتب أول رسالة</div>' +
        'الراوتر هيختار موديل مجاني مناسب، وهتقدر تشوف اختار إيه وليه تحت كل رد.</div>';
    } else {
      box.innerHTML = chat.messages.map(msgHTML).join('');
    }
    if(nearBottom) box.scrollTop = box.scrollHeight;
    renderNoKeyBar();
    $('chattitle') && ($('chattitle').textContent = chat.title || '');
  }
  function queueRender(){
    if(rafPending) return;
    rafPending = true;
    (window.requestAnimationFrame || function(f){ setTimeout(f, 16); })(function(){
      rafPending = false;
      var box = $('msgs'), chat = Hub.chats.current();
      var nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
      box.innerHTML = chat.messages.map(msgHTML).join('');
      if(nearBottom) box.scrollTop = box.scrollHeight;
    });
  }
  function renderNoKeyBar(){
    var any = ['gemini','openrouter','custom'].some(function(p){ return Hub.keys.status(p); });
    $('nokeybar').classList.toggle('hidden', any);
    $('send').disabled = !any;
    $('input').placeholder = any ? 'اكتب رسالتك…' : 'محتاج مفتاح الأول…';
  }

  /* ---- composer ---- */
  function autoGrow(){
    var t = $('input'); t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, 130) + 'px';
  }
  function doSend(){
    var t = $('input'), text = t.value.trim();
    if(!text) return;
    var any = ['gemini','openrouter','custom'].some(function(p){ return Hub.keys.status(p); });
    if(!any){ U.toast('محتاج مفتاح الأول'); setView('keys'); return; }
    t.value = ''; autoGrow();
    Hub.chatService.send(text, {
      onStart:function(){ $('send').classList.add('stop'); $('send').textContent = '■'; renderChat(); },
      onDelta:function(){ queueRender(); },
      onDone:function(){ },
      onError:function(msg, chat){ if(!chat) U.toast(msg.slice(0, 90)); renderChat(); },
      onEnd:function(){ $('send').classList.remove('stop'); $('send').textContent = '↑'; renderChat(); renderChatList(); }
    });
  }

  /* ---- explorer ---- */
  function evidenceTag(m){
    if(m.evidence === 'live') return '<span class="tag live">لايف من المزوّد</span>';
    if(m.evidence === 'self-hosted') return '<span class="tag static">سيرفرك</span>';
    return '<span class="tag static">صفحة الأسعار · ' + esc(m.checked || U.CHECKED) + '</span>';
  }
  function renderExplorer(){
    var box = $('explorer'), models = Hub.catalog.list(), sel = Hub.state.s.sel;
    var html = '<div class="card"><div class="card-head"><span class="nm">راوتر ذكي (افتراضي)</span>' +
      '<span class="state-dot ' + (sel.mode === 'auto' ? 'on' : 'off') + '"></span></div>' +
      '<div class="sub">بيختار موديل مجاني متاح حسب نوع الرسالة: كود، تحليل، نص طويل، أو سؤال قصير. سبب الاختيار بيظهر تحت كل رد.</div>' +
      '<div class="row"><button class="btn small ' + (sel.mode === 'auto' ? 'primary' : '') +
      '" data-auto="1">' + (sel.mode === 'auto' ? 'شغال دلوقتي' : 'شغّل الراوتر') + '</button></div></div>';

    var groups = {};
    models.forEach(function(m){ (groups[m.provider] = groups[m.provider] || []).push(m); });
    ['gemini','openrouter','custom'].forEach(function(p){
      var list = groups[p]; if(!list || !list.length) return;
      html += '<h2>' + esc(Hub.keys.META[p].label) + '</h2>';
      html += '<div class="note" style="margin:-4px 0 8px">' +
        (p === 'openrouter' ? 'مقروءة لايف من openrouter.ai/api/v1/models، ومفلترة على :free وسعر صفر، وكل موديل اتجرب بطلب حقيقي على مفتاحك (فحص 8 ديسمبر 2026) — اللي رجع خطأ بيتشال من القايمة.'
         : p === 'gemini' ? 'مقروءة من صفحة أسعار Google — الـAPI مبينشرش أسعار، ومحصورة في اللي ردّ على طلب حقيقي (فحص 8 ديسمبر 2026).'
         : 'موديلات السيرفر اللي انت شغّله. مفيش تسعير هنا لأنه على جهازك.') + '</div>';
      var stl = Hub.catalog.stale()[p], er = Hub.catalog.errors()[p];
      if(er){
        html += '<div class="warn" style="margin:4px 0 8px">' + esc(er) +
          (stl ? ' بستخدم آخر قايمة ناجحة محفوظة على الجهاز من ' + esc(new Date(stl).toLocaleString('ar-EG')) + ' — البيانات قديمة.' : ' مفيش قايمة محفوظة، فالقايمة فاضية لحد ما الاتصال يرجع.') + '</div>';
      }
      html += '<div class="mlist">' + list.map(function(m){
        var on = sel.mode === 'fixed' && sel.provider === m.provider && sel.model === m.id;
        var ctx = m.ctx ? (m.ctx >= 1000000 ? (Math.round(m.ctx/100000)/10) + 'M سياق'
                : (m.ctx >= 1000 ? Math.round(m.ctx/1000) + 'K سياق' : m.ctx + ' توكن')) : 'سياق غير معلن';
        return '<div class="mrow' + (on ? ' sel' : '') + '"><div class="mtext">' +
          '<div class="mrowhead"><div class="mtitle">' + esc(m.name) + '</div>' +
          '<button class="rbtn" data-use="' + esc(m.provider) + '|' + esc(m.id) + '">' +
          (on ? 'مختار' : 'استخدم') + '</button></div>' +
          '<div class="mid">' + esc(m.id) + '</div>' +
          '<div class="mtags">' + evidenceTag(m) + '<span class="tag">' + esc(ctx) + '</span>' +
          (m.tags || []).map(function(t){ return '<span class="tag off">' + esc(t) + '</span>'; }).join('') +
          '</div></div></div>';
      }).join('') + '</div>';
    });
    html += '<div class="rule" style="margin-top:16px"><b>قاعدة الراوتر بالنقاط:</b> كود +6 لوسم code، ' +
      'تحليل +5 لوسم reasoning، نص طويل +5 لو السياق يكفي، سؤال قصير +4 لوسم fast، ' +
      'وبعدين الأعلى سياق بيكسب في التعادل. القايمة اللي بيختار منها هي المعروضة فوق بالحرف.</div>';
    box.innerHTML = html;
    Array.prototype.forEach.call(box.querySelectorAll('[data-use]'), function(b){
      b.onclick = function(){
        var parts = b.getAttribute('data-use').split('|');
        Hub.state.s.sel = {mode:'fixed', provider:parts[0], model:parts[1]};
        Hub.state.save(); renderExplorer(); renderChip(); U.toast('تم اختيار ' + parts[1]);
      };
    });
    var autoBtn = box.querySelector('[data-auto]');
    if(autoBtn) autoBtn.onclick = function(){
      Hub.state.s.sel = {mode:'auto', provider:null, model:null};
      Hub.state.save(); renderExplorer(); renderChip();
    };
  }

  /* ---- keys ---- */
  function keyStatusLine(p){
    var on = Hub.keys.status(p);
    var m = Hub.keys.mode(), lk = Hub.keys.isLocked();
    var txt = lk ? 'مقفول — محتاج كلمة السر'
            : (on ? (m === 'encrypted' ? 'محفوظ مشفّر على الجهاز' : 'للجلسة بس — بيتمسح لما تقفل التاب') : 'لسه مفيش');
    return '<div class="who" style="display:flex;gap:6px;align-items:center;font-size:11.5px;color:#93a2b6">' +
      '<span class="state-dot ' + (on ? 'on' : 'off') + '"></span>' +
      txt + '</div>';
  }
  function renderSetupState(){
    var box = $('setupstate'); if(!box) return;
    var need = [];
    if(!Hub.keys.status('gemini')) need.push('مفتاح Gemini');
    if(!Hub.keys.status('openrouter')) need.push('مفتاح OpenRouter');
    if(!Hub.keys.status('custom')) need.push('أو سيرفر خاص تشغّله انت');
    if(!need.length){
      var m = Hub.keys.mode();
      box.innerHTML = '<div class="okbox"><b>جاهز.</b> ' +
        (m === 'encrypted' ? 'المفاتيح محفوظة مشفّرة على الجهاز، وبتتفتح بكلمة السر.' :
          'المفاتيح في وضع الجلسة بس: بتتمسح لما تقفل التاب. لو عايزها تفضل بعد ما تقفل، فعّل التشفير بكلمة سر.') +
        ' الراوتر هيختار موديل مجاني تلقائيًا.</div>';
      return;
    }
    box.innerHTML = '<div class="warn"><b>المطلوب دلوقتي:</b> ' + esc(need.join(' + ')) +
      '. من غير مفتاح، التطبيق مش هيبعت أي رسالة ومش بيخترع أي رد — بيقولك الناقص وبس.</div>';
  }
  function renderKeys(){
    var box = $('keycards');
    renderSetupState();
    var html = '';
    var kmode = Hub.keys.mode(), klock = Hub.keys.isLocked(), kok = Hub.keys.cryptoOk();
    html += '<div class="card"><div class="card-head"><span class="nm">تخزين المفاتيح</span>' +
      '<span class="tag">' + (kmode === 'encrypted' ? 'مشفّر' : 'جلسة') + '</span></div>' +
      '<div class="sub">وضع الجلسة: المفاتيح في sessionStorage بس، وبتتمسح لما تقفل التاب. ' +
      'وضع التشفير: بيتحفظ على الجهاز مشفّر بكلمة سر (PBKDF2 + AES-GCM، salt و IV عشوائيين لكل مفتاح)، ' +
      'والمفتاح الخام ما بيوصلش لـlocalStorage أبدًا. كلمة السر نفسها مش بتتخزن في أي مكان.</div>' +
      (klock
        ? '<div class="warn" style="margin:8px 0"><b>المفاتيح مقفولة.</b> ادخل كلمة السر عشان تتفتح.</div>' +
          '<label class="lbl" for="kpw">كلمة السر</label>' +
          '<div class="field"><input id="kpw" type="password" dir="ltr" autocomplete="off" spellcheck="false" style="text-align:left">' +
          '<button data-unlock="1">افتح</button></div>' +
          '<div class="row"><button class="btn small danger" data-wipe="1">نسيت كلمة السر — امسح المفاتيح</button></div>' +
          '<div class="note" id="kt-mode"></div>'
        : '<div class="row" style="margin-top:8px">' +
          '<button class="btn small' + (kmode === 'session' ? ' primary' : '') + '" data-kmode="session">للجلسة بس</button>' +
          '<button class="btn small' + (kmode === 'encrypted' ? ' primary' : '') + '" data-kmode="encrypted"' + (kok ? '' : ' disabled') + '>محفوظ ومشفّر</button>' +
          (kmode === 'encrypted' ? '<button class="btn small" data-lock="1">اقفل</button>' : '') + '</div>' +
          (kok ? '' : '<div class="note">Web Crypto مش متاح في المتصفح ده، فوضع التشفير متعطّل بصدق بدل ما يبان شغال.</div>') +
          '<label class="lbl" for="kpw">كلمة السر (لوضع التشفير)</label>' +
          '<div class="field"><input id="kpw" type="password" dir="ltr" autocomplete="off" spellcheck="false" style="text-align:left" placeholder="٨ حروف على الأقل">' +
          '<button data-setenc="1">فعّل التشفير</button></div>' +
          '<div class="note" id="kt-mode"></div>') +
      '</div>';
    ['gemini','openrouter'].forEach(function(p){
      var meta = Hub.keys.META[p], on = Hub.keys.status(p), masked = Hub.keys.mask(p);
      html += '<div class="card"><div class="card-head"><span class="nm">' + esc(meta.label) + '</span>' +
        keyStatusLine(p) + '</div>' +
        (masked ? '<div class="note mono" style="margin:0 0 8px">' + esc(masked) + '</div>' : '') +
        '<label class="lbl" for="k-' + p + '">المفتاح</label>' +
        '<div class="field"><input id="k-' + p + '" type="password" dir="ltr" autocomplete="off" spellcheck="false" ' +
        'style="text-align:left" placeholder="' + esc(meta.hint) + '"><button data-show="k-' + p + '">إظهار</button></div>' +
        '<div class="row"><button class="btn primary" data-save="' + p + '">حفظ</button>' +
        '<button class="btn small" data-test="' + p + '">تحقق</button>' +
        (on ? '<button class="btn small danger" data-clear="' + p + '">امسح</button>' : '') + '</div>' +
        '<div class="note" id="kt-' + p + '"></div></div>';
    });
    var c = Hub.keys.get('custom');
    html += '<div class="card"><div class="card-head"><span class="nm">سيرفر خاص</span>' +
      keyStatusLine('custom') + '</div>' +
      '<div class="sub">مسار OpenAI-compatible لسيرفر محلي (Ollama / LM Studio / llama.cpp / vLLM). ' +
      'مش بنقدر نتأكد إنه مجاني، فالتطبيق بيقولك كده بدل ما يفترض.</div>' +
      '<div class="note" style="margin:0 0 8px">سياسة الأمان في النسخة دي بتسمح بـlocalhost و127.0.0.1 بس. ' +
      'أي مضيف خارجي (حتى https) مش متاح هنا، والتطبيق بيقولك كده بدل ما يحاول ويفشل في السكوت.</div>' +
      '<label class="lbl" for="k-baseurl">Base URL</label>' +
      '<input id="k-baseurl" type="url" inputmode="url" dir="ltr" style="text-align:left" autocomplete="off" spellcheck="false" ' +
      'placeholder="http://192.168.1.5:11434/v1" value="' + esc(c.baseUrl || '') + '">' +
      '<label class="lbl" for="k-customkey">المفتاح (لو السيرفر بيطلبه)</label>' +
      '<div class="field"><input id="k-customkey" type="password" dir="ltr" style="text-align:left" autocomplete="off" spellcheck="false" ' +
      'placeholder="مش مطلوب غالبًا" value="' + esc(c.key || '') + '">' +
      '<button data-show="k-customkey">إظهار</button></div>' +
      '<label class="lbl" for="k-custommodel">اسم الموديل</label>' +
      '<input id="k-custommodel" dir="ltr" style="text-align:left" autocomplete="off" spellcheck="false" placeholder="llama3.1" value="' + esc(c.model || '') + '">' +
      '<div class="row"><button class="btn primary" data-save="custom">حفظ</button>' +
      '<button class="btn small" data-test="custom">جرّب الاتصال</button>' +
      '<button class="btn small danger" data-clear="custom">امسح</button></div>' +
      '<div class="note" id="kt-custom"></div></div>';
    box.innerHTML = html;
    Array.prototype.forEach.call(box.querySelectorAll('[data-show]'), function(b){
      b.onclick = function(){
        var inp = $(b.getAttribute('data-show'));
        inp.type = inp.type === 'password' ? 'text' : 'password';
        b.textContent = inp.type === 'password' ? 'إظهار' : 'إخفاء';
      };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-save]'), function(b){
      b.onclick = function(){
        if(Hub.keys.isLocked()){ U.toast('افتح المفاتيح بكلمة السر الأول'); return; }
        var p = b.getAttribute('data-save'), pr;
        if(p === 'custom'){
          pr = Hub.keys.save('custom', {
            baseUrl: $('k-baseurl').value.trim(),
            key: $('k-customkey').value.trim(),
            model: $('k-custommodel').value.trim()
          });
        } else {
          var v = $('k-' + p).value.trim();
          if(!v){ U.toast('المربع فاضي'); return; }
          pr = Hub.keys.save(p, v);
        }
        Promise.resolve(pr).then(function(ok){
          U.toast(ok ? (Hub.keys.mode() === 'encrypted' ? 'اتحفظ مشفّر على الجهاز' : 'اتحفظ للجلسة بس') : ('مش قادر أحفظ — ' + Hub.keys.lastErr()));
          renderKeys(); renderNoKeyBar(); renderChip(); renderExplorer();
        });
      };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-clear]'), function(b){
      b.onclick = function(){
        Promise.resolve(Hub.keys.clear(b.getAttribute('data-clear'))).then(function(){
          U.toast('اتمسح'); renderKeys(); renderNoKeyBar(); renderExplorer();
        });
      };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-test]'), function(b){
      b.onclick = function(){ testKey(b.getAttribute('data-test')); };
    });
    function afterKeyChange(msg, ok){
      renderKeys(); renderNoKeyBar(); renderChip(); renderExplorer();
      setNote('kt-mode', msg, ok ? 'ok' : 'err');
    }
    Array.prototype.forEach.call(box.querySelectorAll('[data-kmode]'), function(b){
      b.onclick = function(){
        var m = b.getAttribute('data-kmode');
        var pw = ($('kpw') && $('kpw').value) || '';
        Hub.keys.setMode(m, pw).then(function(r){ afterKeyChange(r.msg, r.ok); });
      };
    });
    var encBtn = box.querySelector('[data-setenc]');
    if(encBtn) encBtn.onclick = function(){
      var pw = ($('kpw') && $('kpw').value) || '';
      Hub.keys.setMode('encrypted', pw).then(function(r){ afterKeyChange(r.msg, r.ok); });
    };
    var unlockBtn = box.querySelector('[data-unlock]');
    if(unlockBtn) unlockBtn.onclick = function(){
      var pw = ($('kpw') && $('kpw').value) || '';
      if(!pw){ setNote('kt-mode', 'اكتب كلمة السر الأول', 'err'); return; }
      Hub.keys.unlock(pw).then(function(r){ afterKeyChange(r.msg, r.ok); });
    };
    var lockBtn = box.querySelector('[data-lock]');
    if(lockBtn) lockBtn.onclick = function(){ Hub.keys.lock(); afterKeyChange('اتقفلت — المفاتيح مش في الذاكرة', true); };
    var wipeBtn = box.querySelector('[data-wipe]');
    if(wipeBtn) wipeBtn.onclick = function(){
      if(!confirm('هيتمسح كل مفتاح محفوظ (المشفّر والجلسة). تكمل؟')) return;
      Hub.keys.wipe(); afterKeyChange('كل المفاتيح اتمسحت — ادخلها من جديد', true);
    };
  }
  function setNote(id, text, kind){
    var n = $(id); if(!n) return;
    n.textContent = text;
    n.style.color = kind === 'err' ? '#fecdd3' : (kind === 'ok' ? '#a7f3d0' : '#93a2b6');
  }
  function testKey(p){
    if(p === 'gemini'){
      var k = Hub.keys.get('gemini');
      if(!k){ setNote('kt-gemini', 'مفيش مفتاح محفوظ.', 'err'); return; }
      setNote('kt-gemini', 'بجرّب…');
      fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(k))
        .then(function(r){ return r.json().then(function(j){ return {ok:r.ok, j:j}; }); })
        .then(function(x){
          if(!x.ok) throw new Error((x.j.error && x.j.error.message) || 'HTTP error');
          setNote('kt-gemini', 'المفتاح شغال. Google راجعة ' + ((x.j.models || []).length) + ' موديل متاح للحساب ده.', 'ok');
        }).catch(function(e){ setNote('kt-gemini', 'المفتاح مش شغال: ' + U.errorText(e), 'err'); });
    }
    if(p === 'openrouter'){
      var k2 = Hub.keys.get('openrouter');
      if(!k2){ setNote('kt-openrouter', 'مفيش مفتاح محفوظ.', 'err'); return; }
      setNote('kt-openrouter', 'بجرّب…');
      fetch('https://openrouter.ai/api/v1/key', {headers:{'Authorization':'Bearer ' + k2}})
        .then(function(r){ return r.json().then(function(j){ return {ok:r.ok, j:j}; }); })
        .then(function(x){
          if(!x.ok) throw new Error((x.j.error && x.j.error.message) || 'HTTP error');
          var d = x.j.data || {}, f = d.free_model_daily_requests || {};
          var bits = ['المفتاح شغال.'];
          if(typeof f.used === 'number' && typeof f.limit === 'number'){
            bits.push('استخدمت ' + f.used + ' من ' + f.limit + ' طلب مجاني النهاردة (فاضل ' + f.remaining + ').');
          }
          bits.push(d.is_free_tier ? 'الحساب لسه من غير كريدت مشترية.' : 'الحساب فيه كريدت مشترية.');
          setNote('kt-openrouter', bits.join(' '), 'ok');
        }).catch(function(e){ setNote('kt-openrouter', 'المفتاح مش شغال: ' + U.errorText(e), 'err'); });
    }
    if(p === 'custom'){
      var c = Hub.keys.get('custom');
      if(!c.baseUrl){ setNote('kt-custom', 'محتاج Base URL الأول.', 'err'); return; }
      setNote('kt-custom', 'بجرّب…');
      Hub.catalog.adapter('custom').listModels().then(function(list){
        setNote('kt-custom', 'السيرفر رد بـ' + list.length + ' موديل: ' + list.slice(0,6).map(function(m){ return m.id; }).join(', '), 'ok');
        Hub.catalog.refresh(['custom']).then(function(){ renderExplorer(); });
      }, function(e){ setNote('kt-custom', 'مش قادر أوصل: ' + U.errorText(e), 'err'); });
    }
  }

  /* ---- system ---- */
  function renderSystem(){
    $('builtlist').innerHTML = '<ul>' + Hub.built.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
    var R = Hub.registry;
    $('modlist').innerHTML = '<div class="note">الموديولات بقت في سجل مستقل. افتح تبويب «الموديولات» عشان تشوف كل موديول وحالته وصلاحياته وتكلفته.</div>' +
      (R.ready()
        ? '<div class="note">السجل فيه ' + R.list().length + ' موديول: ' + R.list().filter(function(m){ return R.installedVersion(m.id); }).length + ' متثبت.</div>'
        : '<div class="note">' + esc(R.error() || 'السجل لسه بيتحمّل…') + '</div>');
  }


  /* ---- agents: team builder + live run + report ---- */
  var agentPoll = null;

  function modelOptions(sel){
    var ms = Hub.orchestrator.freeModels();
    var out = '<option value="">— اختار موديل —</option>';
    ms.forEach(function(m){
      var v = m.provider + '|' + m.id;
      var on = sel && sel.provider === m.provider && sel.id === m.id;
      out += '<option value="' + esc(v) + '"' + (on ? ' selected' : '') + '>' + esc(m.name) + ' · ' + esc(m.provider) + '</option>';
    });
    return out;
  }

  function renderTeam(){
    var t = Hub.orchestrator.team();
    var ms = Hub.orchestrator.freeModels();
    $('agentstate').textContent = ms.length
      ? ('موديلات مجانية متاحة: ' + ms.length + ' · الفريق: ' + t.agents.length + ' وكيل · سقف ' + t.caps.maxRequests + ' طلب للمهمة')
      : 'مفيش موديل مجاني متاح: محتاج مفتاح محفوظ في تبويب المفاتيح.';
    $('teamlist').innerHTML = t.agents.map(function(a){
      return '<div class="acard" data-agent="' + esc(a.id) + '">' +
        '<div class="hd"><div><div style="font-weight:700;font-size:13.5px">' + esc(a.name) + '</div>' +
        '<div class="rl" dir="ltr">' + esc(a.role) + '</div></div>' +
        '<button class="btn small danger" data-aremove="' + esc(a.id) + '">شيل</button></div>' +
        '<label>الاسم<input data-afield="name" value="' + esc(a.name) + '"></label>' +
        '<label>الدور<select data-afield="role">' +
          ['manager','researcher','developer','reviewer','tester','worker'].map(function(r){
            return '<option value="' + r + '"' + (a.role === r ? ' selected' : '') + '>' + r + '</option>';
          }).join('') + '</select></label>' +
        '<label>الموديل<select data-afield="model">' + modelOptions(a.model) + '</select></label>' +
        '<label>System prompt<textarea data-afield="prompt">' + esc(a.prompt) + '</textarea></label>' +
        '<label>الصلاحيات (مفصولة بفاصلة)<input data-afield="perms" value="' + esc((a.perms || []).join(',')) + '" dir="ltr"></label>' +
        '</div>';
    }).join('');
    var c = t.caps;
    $('capreq').value = c.maxRequests;
    $('captok').value = c.maxTokensPerAgent;
    $('capround').value = c.maxRounds;
    $('capagents').value = c.maxAgents;
    $('captot').value = c.maxTokensTotal;
    $('captimeout').value = Math.round(c.requestTimeoutMs / 1000);
    $('capfail').value = c.maxConsecutiveFailures;
  }

  function usageTable(run){
    var keys = Object.keys(run.usage.perAgent);
    if(!keys.length) return '';
    return '<div class="usage"><b>الوكيل</b><b>طلبات</b><b>توكن</b>' +
      keys.map(function(k){
        var u = run.usage.perAgent[k];
        var p = u.tokensProvider || 0, e = u.tokensEstimate || 0;
        var cell = p && e ? (p + e) + ' <span style="color:var(--dim);font-size:10px">(' + p + ' مزوّد + ~' + e + ' تقدير)</span>'
                 : p ? (p + ' <span style="color:var(--ok);font-size:10px">(من المزوّد)</span>')
                 : ('~' + e + ' <span style="color:var(--warn);font-size:10px">(تقدير)</span>');
        return '<div>' + esc(u.name) + ' <span class="mono" dir="ltr" style="font-size:10px;color:var(--dim)">' + esc(u.model || '') + '</span></div>' +
               '<div>' + u.requests + '</div><div>' + cell + '</div>';
      }).join('') + '</div>';
  }

  function renderRun(){
    var run = Hub.orchestrator.current();
    if(!run){ var past = Hub.orchestrator.runs(); if(past.length) run = past[0]; }
    if(!run){ $('runtimeline').innerHTML = '<div class="note">مفيش مهمة شغالة. الفريق جاهز لما تكتب المهمة.</div>'; $('runreport').innerHTML = ''; return; }
    var st = {running:'شغالة', done:'خلصت', stopped:'اتوقفت', failed:'فشلت', interrupted:'اتقطعت'}[run.status] || run.status;
    var CAPA = {requests:'عدد الطلبات', tokens:'سقف التوكن', rounds:'جولات المراجعة', failures:'الفشل المتتالي', manual:'وقف يدوي', timeout:'وقت الطلب'};
    var budgetBanner = (run.budgetWarn && run.caps && run.caps.maxTokensTotal)
      ? '<div class="warn">' + (run.budgetWarn === '90' ? 'تحذير حرج: ' : 'تحذير: ') +
        'استهلكنا ' + Math.round((run.usage.tokens || 0) * 100 / run.caps.maxTokensTotal) + '% من ميزانية التوكن للمهمة (' +
        (run.usage.tokens || 0) + ' من ' + run.caps.maxTokensTotal + ').</div>'
      : '';
    var banner = run.simulated
      ? '<div class="warn"><b>محاكاة:</b> كل الردود في التشغيل ده مسجّلة مسبقًا وبتتكرر محليًا، مفيش أي طلب اتبعت لموديل حقيقي، والعدّاد ما اتأثرش. الغرض إنك تشوف شكل الشغل مش إنك تاخد إجابة.</div>'
      : '';
    banner += (run.stopReason && run.stopReason.kind !== 'interrupt')
      ? '<div class="warn"><b>اتوقفت:</b> ' + esc(CAPA[run.stopReason.kind] || run.stopReason.kind) + ' — ' + esc(run.stopReason.detail) + '</div>'
      : '';
    if(run.status === 'interrupted'){
      banner += '<div class="warn"><b>المهمة اتقطعت:</b> التطبيق اتقفل أو الشبكة قطعت. الخطوات اللي خلصت محفوظة، ' +
        'وتقدر تكمل من أول خطوة مش خالصة.<div class="acts" style="margin-top:6px">' +
        '<button class="btn small primary" data-resume="' + esc(run.id) + '">استكمل المهمة</button></div></div>';
    }
    banner += budgetBanner;
    $('runtimeline').innerHTML = banner +
      '<div class="note"><b>الحالة:</b> ' + esc(st) + ' · ' + run.usage.requests + '/' + run.caps.maxRequests + ' طلب · ' +
      esc(Hub.orchestrator.tokenLine(run)) + ' · ' + run.models + ' موديل مختلف' +
      (run.criteriaHash ? ' · بصمة المعايير ' + esc(run.criteriaHash) : '') +
      (run.resumeCount ? ' · استُكملت ' + run.resumeCount + ' مرة' : '') +
      (run.review ? (' · المراجعة: ' + (run.review.accepted ? 'مقبولة بمعايير' : 'اعتراضات')) : '') + '</div>' +
      usageTable(run) +
      '<div class="tl">' + run.steps.slice(-60).map(function(x){
        return '<div class="tli ' + esc(x.kind) + '"><span class="who">' + esc(x.agent) + '</span> ' +
          '<span class="kind">' + esc(x.kind) + (x.model ? ' · ' + esc(x.model) : '') + '</span><br>' + esc(x.text) + '</div>';
      }).join('') + '</div>';
    var r = run.report;
    if(!r){ $('runreport').innerHTML = ''; }
    else {
      $('runreport').innerHTML = '<div class="msec">التقرير النهائي</div><div class="rep">' +
        (r.partial ? '<div class="warn">تقرير ناقص: المهمة اتوقفت بسبب ' + esc(r.stopLabel || 'حد') + '. اللي تحت مش إجابة كاملة.</div>' : '') +
        '<div class="note">' + esc(r.summary) + '</div>' +
        (r.contributions && r.contributions.length ? '<h4>مساهمة كل وكيل</h4><ul>' + r.contributions.map(function(c){
          return '<li><b>' + esc(c.agent || '') + '</b>' + (c.point ? ': ' + esc(c.point) : (c.text ? ': ' + esc(String(c.text).slice(0, 400)) : '')) + '</li>';
        }).join('') + '</ul>' : '') +
        (r.disagreements && r.disagreements.length ? '<h4>الخلافات</h4><ul>' + r.disagreements.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
        (r.assumptions && r.assumptions.length ? '<h4>الافتراضات</h4><ul>' + r.assumptions.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
        (r.unverified && r.unverified.length ? '<h4>ما لم يتم التحقق منه</h4><ul>' + r.unverified.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
        (r.sources && r.sources.length ? '<h4>مصادر</h4><ul>' + r.sources.map(function(x){ return '<li dir="auto">' + esc(typeof x === 'string' ? x : JSON.stringify(x)) + '</li>'; }).join('') + '</ul>'
          : '<div class="note">مفيش بحث ويب في النسخة دي، فالتقرير مش بيدّعي مصادر.</div>') +
        (run.review && run.review.perCriterion ? '<h4>المعايير وحكم المراجع</h4><ul>' + run.review.perCriterion.map(function(c){
          return '<li><b>' + esc(c.verdict) + '</b> — ' + esc(c.criterion) + (c.evidence ? ' <span style="color:var(--dim)">(' + esc(c.evidence) + ')</span>' : '') + '</li>';
        }).join('') + '</ul>' : '<div class="note">مفيش مراجعة بمعايير، فالنتيجة مش متحققة.</div>') +
        (run.independent ? (run.independent.skipped
            ? '<h4>تقييم مستقل</h4><div class="note">' + esc(run.independent.why) + '</div>'
            : '<h4>تقييم مستقل (' + esc(run.independent.model || '') + ')</h4><div class="note">الحكم: <b>' + esc(run.independent.verdict || '-') +
              '</b> · على نفس بصمة المعايير ' + esc(run.independent.criteriaHash || '-') + '</div><ul>' +
              (run.independent.criteria || []).map(function(c){
                return '<li><b>' + (c.met ? 'تحقق' : 'لم يتحقق') + '</b> — ' + esc(c.criterion) + (c.note ? ' <span style="color:var(--dim)">(' + esc(c.note) + ')</span>' : '') + '</li>';
              }).join('') + '</ul>')
          : '') +
        '<h4>تصدير</h4><div class="acts"><button class="btn small" data-export="' + esc(run.id) + '" data-format="json">تصدير JSON (سجل كامل)</button>' +
        '<button class="btn small" data-export="' + esc(run.id) + '" data-format="md">تصدير Markdown</button></div>' +
        '<div class="note" style="font-size:11px">التصدير بيمسح أي أثر للمفاتيح قبل ما ينزل الملف.</div>' +
        '</div>';
    }
    var hist = Hub.orchestrator.runs().filter(function(x){ return x.id !== run.id; }).slice(0, 6);
    $('runhistory').innerHTML = hist.length ? hist.map(function(x){
      return '<div class="srcrow"><b>' + esc(String(x.task).slice(0, 60)) + '</b> <span class="tag">' + esc(x.status) + '</span>' +
        '<div class="u">' + new Date(x.at).toLocaleString('ar-EG') + ' · ' + x.usage.requests + ' طلب · ' + esc(Hub.orchestrator.tokenLine(x)) + '</div>' +
        '<div class="acts" style="margin-top:4px">' +
        (x.status === 'interrupted' ? '<button class="btn small primary" data-resume="' + esc(x.id) + '">استكمل</button>' : '') +
        '<button class="btn small" data-export="' + esc(x.id) + '" data-format="json">JSON</button>' +
        '<button class="btn small" data-export="' + esc(x.id) + '" data-format="md">MD</button>' +
        '</div></div>';
    }).join('') : '<div class="note">مفيش مهام سابقة.</div>';
  }

  /* Pre-run consumption estimate. Informational only: it never disables the run button. */
  function renderEstimate(){
    var box = $('estimate'); if(!box) return;
    var e = Hub.orchestrator.estimate(), L = e.limits;
    var attributed = Object.keys(e.perProvider).length > 0;
    var orWorst = e.perProvider.openrouter || 0;
    if(!attributed && Hub.keys.status('openrouter')) orWorst = e.worst;
    var orLeft = L.openrouter.remaining;
    var parts = [];
    parts.push('<div class="estbig">تقدير الاستهلاك قبل التشغيل: متوقع ' + e.typical + ' طلب · أقصى ' + e.worst + ' طلب</div>');
    parts.push('<div class="estline">الحساب: 1 تقسيم + ' + e.subtasks + ' مهمة فرعية + ' + (e.rounds + 1) +
               ' مراجعة + 1 تجميع + 1 تقييم مستقل. الأقصى بيحسب 3 محاولات لكل خطوة و' + (e.subtasks * e.rounds) +
               ' إعادة تنفيذ لو المراجع اعترض.' +
               (e.cap && e.worst > e.cap ? ' وسقف مهمتك ' + e.cap + ' طلب فهيوقف عنده.' : '') + '</div>');
    if(!attributed){
      parts.push('<div class="estline">مفيش موديل متسند للوكلاء دلوقتي (محتاج مفتاح محفوظ)، فالتقدير عام ومش منسوب لمزوّد.</div>');
    }
    var orLine = 'OpenRouter النهاردة: <b>' + L.openrouter.today + '</b> من 50 · فاضل <b>' + orLeft + '</b>' +
                 (attributed ? ' · أقصى متوقع منه: ' + orWorst : '') + ' · وسقف 20 طلب في الدقيقة.';
    parts.push('<div class="estline">' + orLine + '</div>');
    parts.push('<div class="estline">Gemini النهاردة: <b>' + L.gemini.today + '</b> طلب' +
               (attributed ? ' · أقصى متوقع منه: ' + (e.perProvider.gemini || 0) : '') +
               ' (مفيش سقف يومي معلن، فالعدّ للعرض بس).</div>');
    var warn = [];
    if(orWorst && orLeft !== null && orWorst > orLeft){
      warn.push('التقدير الأقصى على OpenRouter (' + orWorst + ') أكبر من المتبقي النهاردة (' + orLeft + ').');
    }
    if(e.worst > 50){
      warn.push('تشغيل واحد أقصاه النظري ' + e.worst + ' طلب، وده أكبر من سقف اليوم المجاني (50).');
    }
    if(warn.length){
      warn.push('اقتراح: قلل الوكلاء أو جولات المراجعة، أو استنى لما العدّاد يرجع صفر بعد نص الليل. الزر شغال زي ما هو.');
      parts.push('<div class="estwarn">⚠ ' + warn.join(' ') + '</div>');
    }
    parts.push('<div class="estnote">العدّ محلي على الجهاز، بيتصفّر بعد نص الليل بتوقيتك، وبيعدّ طلبات الفريق ورسايل الشات. مش عدّاد OpenRouter الرسمي: لو استخدمت نفس المفتاح من تطبيق تاني مش هيظهر هنا.</div>');
    box.innerHTML = parts.join('');
  }

  var painted = {id:null, status:null};
  function renderAgents(){
    renderTeam();
    renderEstimate();
    renderRun();
    if(agentPoll){ clearTimeout(agentPoll); agentPoll = null; }
    var run = Hub.orchestrator.current();
    /* repaint while a run is live, and once more when its status changes, so the
       final state and the report are actually on screen when it ends */
    var need = !!(run && (run.status === 'running' || painted.id !== run.id || painted.status !== run.status));
    if(run){ painted.id = run.id; painted.status = run.status; }
    if(need){
      agentPoll = setTimeout(function(){
        if(view === 'agents') renderAgents();
      }, run && run.status === 'running' ? 1200 : 400);
    }
  }

  /* ---- modules: registry v2 UI ---- */
  var modF = {q:'', kind:'', status:''};
  var modTab = 'market';
  var ST_LABEL = {installed:'متثبت', available:'متاح', planned:'مخطط', disabled:'معطّل', error:'خطأ'};
  var KIND_ORDER = null;

  function modFiltered(){
    var R = Hub.registry, q = modF.q.trim().toLowerCase();
    return R.list().filter(function(m){
      var st = R.statusOf(m);
      if(modF.kind && m.kind !== modF.kind) return false;
      if(modF.status && st !== modF.status) return false;
      if(!q) return true;
      var hay = [m.id, m.name, m.description, m.author, m.kind, m.section, m.category, m.license].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function modChips(){
    var R = Hub.registry, kb = $('modkinds'), sb = $('modstats');
    var kinds = [{id:'', labelAr:'كل الأنواع'}].concat(R.kinds().map(function(k){ return {id:k.id, labelAr:k.labelAr || k.label}; }));
    kb.innerHTML = kinds.map(function(k){
      return '<button class="chip' + (modF.kind === k.id ? ' on' : '') + '" data-mkind="' + esc(k.id) + '">' + esc(k.labelAr) + '</button>';
    }).join('');
    var stats = [{id:'', l:'كل الحالات'}, {id:'installed', l:'متثبت'}, {id:'available', l:'متاح'},
                 {id:'disabled', l:'معطّل'}, {id:'planned', l:'مخطط'}, {id:'error', l:'خطأ'}];
    sb.innerHTML = stats.map(function(x){
      return '<button class="chip' + (modF.status === x.id ? ' on' : '') + '" data-mstat="' + esc(x.id) + '">' + esc(x.l) + '</button>';
    }).join('');
  }

  function modActions(m){
    var R = Hub.registry, st = R.statusOf(m), out = [], id = esc(m.id);
    if(!R.installedVersion(m.id)){
      if(R.depRows(m).some(function(r){ return !r.ok; })) out.push('<button class="btn small" data-mod="installdeps" data-id="' + id + '">ثبّت الاعتماديات</button>');
      out.push('<button class="btn small primary" data-mod="install" data-id="' + id + '">تثبيت</button>');
    } else {
      if(st === 'disabled') out.push('<button class="btn small" data-mod="enable" data-id="' + id + '">تفعيل</button>');
      else out.push('<button class="btn small" data-mod="disable" data-id="' + id + '">تعطيل</button>');
      if(R.updateAvailable(m)) out.push('<button class="btn small primary" data-mod="update" data-id="' + id + '">تحديث لـ' + esc(R.latestOf(m)) + '</button>');
      if(R.previousVersion(m)) out.push('<button class="btn small" data-mod="rollback" data-id="' + id + '">رجوع لـ' + esc(R.previousVersion(m)) + '</button>');
      out.push('<button class="btn small" data-mod="integrity" data-id="' + id + '">فحص السلامة</button>');
      out.push('<button class="btn small danger" data-mod="uninstall" data-id="' + id + '">إلغاء تثبيت</button>');
    }
    return out.join('');
  }

  function modGates(m){
    var R = Hub.registry, out = '';
    if(!R.installedVersion(m.id) && !R.trusted(m) && !R.consentGiven(m.id + ':install')){
      out += '<label class="note" style="display:flex;gap:8px;align-items:flex-start;margin-top:8px">' +
        '<input type="checkbox" data-consent="' + esc(m.id) + ':install" style="margin-top:2px">' +
        '<span>موديول من مصدر غير موثوق (' + esc(R.sourceOf(m.id).name) + ' · ' + esc(m.license || 'ترخيص مش معروف') +
        '). موافق على تثبيت تعريفه؟ التثبيت مش تشغيل.</span></label>';
    }
    if(R.installedVersion(m.id) && R.consentNeeded(m) && !R.consentGiven(m.id)){
      out += '<label class="note" style="display:flex;gap:8px;align-items:flex-start;margin-top:8px">' +
        '<input type="checkbox" data-consent="' + esc(m.id) + '" style="margin-top:2px">' +
        '<span>أوافق إن الموديول ده يشوف: ' + esc((m.permissions||[]).join('، ')) + '</span></label>';
    }
    if((m.cost||{}).tier === 'paid' && !R.consentGiven(m.id + ':cost')){
      out += '<div class="note" style="color:var(--warn)">موديول مدفوع: ' + esc((m.cost||{}).amount || '') +
        ' — متوقف افتراضيًا. مفيش أي دفع بيحصل من التطبيق.</div>' +
        '<div class="acts"><button class="btn small" data-mod="cost" data-id="' + esc(m.id) + '">أوافق على التكلفة</button></div>';
    }
    return out;
  }

  function modConfigForm(m){
    var R = Hub.registry, sc = R.configSchema(m);
    if(!sc.length) return '';
    var vals = R.getConfig(m.id);
    var fields = sc.map(function(c){
      var v = vals[c.key];
      var inp;
      if(c.type === 'boolean'){
        inp = '<input type="checkbox" data-cfg="' + esc(m.id) + '|' + esc(c.key) + '"' + (v ? ' checked' : '') + '>';
      } else if(c.type === 'select'){
        inp = '<select data-cfg="' + esc(m.id) + '|' + esc(c.key) + '">' +
          (c.options || []).map(function(o){ return '<option value="' + esc(o) + '"' + (String(v) === String(o) ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>';
      } else {
        inp = '<input type="' + (c.type === 'number' ? 'number' : 'text') + '" data-cfg="' + esc(m.id) + '|' + esc(c.key) +
              '" value="' + esc(v == null ? '' : v) + '">';
      }
      return '<label>' + esc(c.label || c.key) + inp + '</label>';
    }).join('');
    return '<details><summary>الإعدادات (' + sc.length + ')</summary><div class="cfg">' + fields +
      '<div><button class="btn small" data-mod="savecfg" data-id="' + esc(m.id) + '">احفظ الإعدادات</button></div>' +
      '<div class="note">الإعدادات بتتحفظ على الجهاز بس، ومبتتبعتش لأي حد.</div></div></details>';
  }

  function modView(m){
    var R = Hub.registry;
    if(!m.ui || !R.installedVersion(m.id) || R.statusOf(m) === 'disabled') return '';
    var u = m.ui, inner = '';
    if(u.type === 'list'){
      inner = '<h4>' + esc(u.title || m.name) + '</h4><ul>' +
        (u.items || []).map(function(it){ return '<li><b>' + esc(it.label || '') + '</b>' + (it.value ? ' — ' + esc(it.value) : '') + '</li>'; }).join('') + '</ul>';
    } else if(u.type === 'kv'){
      inner = '<h4>' + esc(u.title || m.name) + '</h4>' +
        (u.items || []).map(function(it){ return '<div class="row2"><span>' + esc(it.label || '') + '</span><span dir="auto">' + esc(it.value || '') + '</span></div>'; }).join('');
    } else if(u.type === 'markdown'){
      inner = '<h4>' + esc(u.title || m.name) + '</h4><div class="body">' + md.render(u.content || '') + '</div>';
    } else return '';
    return '<div class="modview">' + inner + '</div>';
  }

  function modCard(m, full){
    var R = Hub.registry, st = R.statusOf(m), k = R.kindOf(m.kind);
    var inst = R.installedVersion(m.id), ad = R.adapterOf((m.run || {}).adapter);
    var cost = m.cost || {tier:'free', amount:'$0', note:''};
    var run = m.run || {available:false, reason:'مفيش تعريف تشغيل'};
    var src = R.sourceOf(m.id);
    var tags = '<span class="tag">' + esc(k.labelAr || k.label) + '</span>' +
      '<span class="tag ' + (cost.tier === 'paid' ? 'static' : 'live') + '">' + esc(cost.amount || '') + '</span>' +
      (run.available ? '<span class="tag live">بيشتغل</span>' : '<span class="tag off">مش شغال</span>') +
      '<span class="tag ' + (R.trusted(m) ? '' : 'static') + '">' + (R.trusted(m) ? 'موثوق' : 'غير موثوق') + '</span>' +
      (R.updateAvailable(m) ? '<span class="tag static">تحديث متاح</span>' : '');
    var kv = '<div class="kv">' +
      '<b>ID</b><span class="mono" dir="ltr">' + esc(m.id) + '</span>' +
      '<b>النوع</b><span>' + esc(k.labelAr || k.label) + ' <span class="mono" dir="ltr">' + esc(m.kind) + '</span></span>' +
      '<b>القسم</b><span>' + esc(m.section || '—') + '</span>' +
      '<b>المطور</b><span>' + esc(m.author || '—') + '</span>' +
      '<b>الترخيص</b><span>' + esc(m.license || 'غير معروف') + '</span>' +
      '<b>الإصدار</b><span dir="ltr">' + esc(inst || '—') + ' / المتاح ' + esc(R.latestOf(m)) + '</span>' +
      '<b>المتطلبات</b><span>' + esc((m.requirements || []).join('، ') || 'مفيش') + '</span>' +
      '<b>الاعتماديات</b><span>' + esc((m.dependencies || []).map(function(d){ return d.id + ' ' + (d.version||''); }).join('، ') || 'مفيش') + '</span>' +
      '<b>التثبيت</b><span>' + esc((m.install || {}).method || '—') + ' — ' + esc((m.install || {}).steps || '') + '</span>' +
      '<b>adapter التشغيل</b><span dir="ltr">' + esc(ad.id) + '</span> (' + (ad.available ? 'متاح' : 'مش متاح') + ')' +
      '<b>التشغيل</b><span>' + (run.available ? esc(run.how || 'شغال') : 'مش شغال: ' + esc(run.reason || ad.note || 'مفيش runtime')) + '</span>' +
      '<b>الصلاحيات</b><span class="mono" dir="ltr">' + esc((m.permissions || []).join(', ') || 'none') + '</span>' +
      '<b>التكلفة</b><span>' + esc(cost.amount || '') + ' — ' + esc(cost.note || '') + '</span>' +
      '<b>المصدر</b><span>' + (m.source ? '<a href="' + esc(m.source) + '" target="_blank" rel="noopener">' + esc(m.source) + '</a>' : '—') +
      '<br>سجل: ' + esc(src.name) + (src.basis === 'import-time' ? ' (هاش محسوب وقت الاستيراد)' : '') + '</span>' +
      '<b>التوثيق</b><span>' + (m.docs ? '<a href="' + esc(m.docs) + '" target="_blank" rel="noopener">' + esc(m.docs) + '</a>' : '—') + '</span>' +
      '<b>تحديث من</b><span dir="ltr">' + esc(m.updateSource || '—') + '</span>' +
      '<b>الأمان</b><span>' + esc((m.security && m.security.notes) || '—') + '</span>' +
      '<b>النسخ</b><span dir="ltr">' + esc((m.versions || []).map(function(v){ return v.version; }).join(' · ')) + '</span>' +
      '<b>السلامة</b><span dir="ltr" class="mono">' + esc(((m.versions || []).filter(function(v){ return v.version === (inst || R.latestOf(m)); })[0] || {integrity:{}}).integrity.value || '').slice(0, 24) + '…</span>' +
      '</div>';
    return '<div class="mcard" id="mod-' + esc(m.id) + '">' +
      '<div class="top"><div><div class="nm">' + esc(m.name) + '</div>' +
      '<div class="ver" dir="ltr">' + esc(m.id) + ' · v' + esc(inst || R.latestOf(m)) + '</div></div>' +
      '<span class="st ' + st + '">' + ST_LABEL[st] + '</span></div>' +
      '<p class="desc">' + esc(m.description || '') + '</p>' +
      '<div class="mtags">' + tags + '</div>' +
      '<div class="acts">' + modActions(m) + '</div>' +
      modGates(m) +
      modView(m) +
      (R.installedVersion(m.id) ? modConfigForm(m) : '') +
      '<details' + (full ? ' open' : '') + '><summary>كل بيانات الموديول</summary>' + kv + '</details>' +
      '</div>';
  }

  function modCards(arr, opts){
    if(!arr.length) return '<div class="note">مفيش موديول مطابق.</div>';
    var R = Hub.registry, html = '', lastSec = null;
    var order = {};
    R.sections().forEach(function(sc, i){ order[sc.id] = i; });
    arr.slice().sort(function(a,b){
      var oa = order[a.section] == null ? 99 : order[a.section];
      var ob = order[b.section] == null ? 99 : order[b.section];
      return oa - ob;
    }).forEach(function(m){
      if(!opts || !opts.flat){
        if(m.section !== lastSec){
          lastSec = m.section;
          var sc = R.sections().filter(function(x){ return x.id === m.section; })[0];
          html += '<div class="msec">' + esc(sc ? sc.labelAr : (m.section || 'غير مصنّف')) + '</div>';
        }
      }
      html += modCard(m, opts && opts.full);
    });
    return html;
  }

  function renderMarket(){
    var R = Hub.registry, all = R.list(), filtered = modFiltered();
    var inst = all.filter(function(m){ return R.installedVersion(m.id); }).length;
    var on = all.filter(function(m){ return R.statusOf(m) === 'installed'; }).length;
    var cs = R.costSummary();
    $('costbar').innerHTML = '<b>Cost Monitor:</b> ' + all.length + ' موديول في السجل · ' + inst + ' متثبت · ' + on +
      ' مفعّل · ' + R.updates().length + ' تحديث متاح<br>' +
      'مدفوع في السجل: ' + cs.paid + ' · مفعّل مدفوع: ' + cs.paidEnabled + ' · التكلفة الشهرية: <b>' + esc(cs.monthly) + '</b>' +
      '<div class="note">أي موديول محتاج خدمة مدفوعة بيبدأ معطّل، والتكلفة مكتوبة قبل أي تفعيل. مفيش دفع تلقائي.</div>';
    $('modstate').textContent = 'السجل ' + (R.meta().registryVersion || '—') + ' · نسخة التطبيق ' + R.APP_VERSION +
      ' · ظاهر ' + filtered.length + ' من ' + all.length + (R.conflicts().length ? ' · تعارض في: ' + R.conflicts().join('، ') : '');
    $('modbody').innerHTML = modCards(filtered, {full:false});
  }

  function renderInstalled(){
    var R = Hub.registry;
    var arr = R.list().filter(function(m){ return !!R.installedVersion(m.id); });
    $('costbar').innerHTML = '<b>المثبتة:</b> ' + arr.length + ' موديول. التثبيت هنا تسجيل نسخة موثّقة على الجهاز — مش تشغيل.' +
      '<div class="note">التعطيل بيمنع الاستخدام ويسيب التعريف. الإزالة بتمسح النسخة المثبتة وإعداداتها.</div>';
    $('modstate').textContent = 'النسخ المثبتة بتتخزن على الجهاز بس.';
    $('modbody').innerHTML = modCards(arr, {flat:true, full:true});
  }

  function renderUpdates(){
    var R = Hub.registry, up = R.updates();
    $('costbar').innerHTML = '<b>مركز التحديثات:</b> ' + up.length + ' تحديث متاح.' +
      '<div class="acts" style="margin-top:8px">' +
      '<button class="btn small" data-mod="refresh-registry" data-id="*">افحص السجل من جديد</button>' +
      (up.length ? '<button class="btn small primary" data-mod="update-all" data-id="*">حدّث الكل</button>' : '') +
      '</div><div class="note">كل تحديث بيتحقق من الهاش قبل ما يتطبق. لو فشل، النسخة القديمة بتفضل زي ما هي.</div>';
    $('modstate').textContent = 'مصدر التحديث: ' + (R.list()[0] ? (R.list()[0].updateSource || '—') : '—');
    $('modbody').innerHTML = up.length ? modCards(up, {flat:true}) : '<div class="note">مفيش تحديثات. كل المثبت مطابق لأحدث نسخة في السجل.</div>';
  }

  function renderDeps(){
    var R = Hub.registry, rows = '', n = 0;
    R.list().forEach(function(m){
      var dr = R.depRows(m);
      if(!dr.length) return;
      n++;
      rows += '<div class="mcard"><div class="top"><div><div class="nm">' + esc(m.name) + '</div>' +
        '<div class="ver" dir="ltr">' + esc(m.id) + '</div></div><span class="st ' + R.statusOf(m) + '">' + ST_LABEL[R.statusOf(m)] + '</span></div>' +
        dr.map(function(d){
          return '<div class="dep"><div><div class="who">' + esc(d.name) + ' <span class="mono" dir="ltr">' + esc(d.id) + '</span></div>' +
            '<div style="color:var(--dim)">مطلوب: <span dir="ltr">' + esc(d.range || 'أي نسخة') + '</span> · ' +
            'متاح: <span dir="ltr">' + esc(d.available || '—') + '</span>' + (d.installed ? ' · مثبت: <span dir="ltr">' + esc(d.installed) + '</span>' : '') + '</div></div>' +
            '<div class="stt ' + (d.ok ? 'ok' : 'bad') + '">' + (d.ok ? 'محقق' : 'مش محقق') + '</div></div>';
        }).join('');
      var dep = R.dependents(m);
      if(dep.length) rows += '<div class="note">بيعتمد عليه: ' + esc(dep.join('، ')) + ' — مينفعش يتشال قبلهم.</div>';
      rows += '</div>';
    });
    $('costbar').innerHTML = '<b>مدير الاعتماديات:</b> ' + n + ' موديول عندهم اعتماديات. الفحص بيقارن النسخ بالأرقام (>=, ^, ~, =) قبل التثبيت.' +
      '<div class="note">موديول باعتماد ناقص أو بنسخة مش مطابقة مش بيتثبت. وموديول حد بيعتمد عليه مش بيتشال.</div>';
    $('modstate').textContent = 'ده عرض محسوب من السجل مباشرة، مش جدول مخزّن.';
    $('modbody').innerHTML = rows || '<div class="note">مفيش اعتماديات مسجلة.</div>';
  }

  function renderSecurity(){
    var R = Hub.registry, all = R.list();
    var untrusted = all.filter(function(m){ return !R.trusted(m); });
    var needsKeys = all.filter(function(m){ return (m.permissions || []).some(function(p){ return /^keys:/.test(p); }); });
    var sandboxed = all.filter(function(m){ return (m.security || {}).sandbox; });
    var errs = all.filter(function(m){ return R.statusOf(m) === 'error'; });
    var log = R.logAll().slice(0, 25);
    $('costbar').innerHTML = '<b>مراجعة أمان:</b> ' + untrusted.length + ' موديول غير موثوق · ' + needsKeys.length +
      ' بيطلب وصول لمفاتيح · ' + sandboxed.length + ' محتاج sandbox · ' + errs.length + ' في حالة خطأ.' +
      '<div class="acts" style="margin-top:8px"><button class="btn small danger" data-mod="emergency" data-id="*">تعطيل طارئ لكل غير الأساسي</button></div>' +
      '<div class="note">الصلاحيات إعلان مش منح. أي موديول بيطلب مفاتيح أو بيانات محتاج موافقة صريحة قبل التفعيل، والمفاتيح نفسها مش بتتسلّم لأي موديول.</div>';
    $('modstate').textContent = 'سجل النشاط: ' + R.logAll().length + ' حدث على الجهاز.';
    var html = '<div class="msec">موديولات مش موثوقة</div>';
    html += untrusted.length ? untrusted.map(function(m){
      return '<div class="srcrow"><b>' + esc(m.name) + '</b> <span class="st ' + R.statusOf(m) + '">' + ST_LABEL[R.statusOf(m)] + '</span>' +
        '<div class="u" dir="ltr">' + esc(m.id) + ' · ' + esc((m.permissions||[]).join(', ') || 'none') + '</div>' +
        '<div style="margin-top:5px;color:var(--dim)">' + esc((m.security || {}).notes || '') + '</div></div>';
    }).join('') : '<div class="note">مفيش.</div>';
    html += '<div class="msec">سجل النشاط</div>';
    html += log.length ? log.map(function(l){
      return '<div class="logrow"><span class="t" dir="ltr">' + esc(new Date(l.t).toLocaleString('ar-EG')) + ' · ' + esc(l.action) +
        (l.id && l.id !== '*' ? ' · ' + esc(l.id) : '') + '</span><span>' + esc(l.msg || '') + '</span></div>';
    }).join('') : '<div class="note">مفيش نشاط لسه.</div>';
    $('modbody').innerHTML = html;
  }

  function renderSources(){
    var R = Hub.registry, srcs = R.sources();
    $('costbar').innerHTML = '<b>مصادر السجل:</b> ' + srcs.length + ' مصدر.' +
      '<div class="note">الاستيراد بيسجّل تعريفات بس. مفيش تثبيت، ومفيش تشغيل، ومفيش كود بيتنفّذ. التعريفات المستوردة بتتحقق وبيتحسب هاشها وقت الاستيراد.</div>';
    $('modstate').textContent = 'المصادر المستوردة بتتحفظ على الجهاز بس.';
    var html = srcs.map(function(x){
      return '<div class="srcrow"><div style="display:flex;justify-content:space-between;gap:8px"><b>' + esc(x.name) + '</b>' +
        '<span class="tag ' + (x.bundled ? 'live' : 'static') + '">' + (x.bundled ? 'مدمج' : 'مستورد') + '</span></div>' +
        '<div class="u" dir="ltr">' + esc(x.url) + '</div>' +
        '<div style="margin-top:5px">' + x.count + ' تعريف' + (x.at ? ' · ' + esc(new Date(x.at).toLocaleDateString('ar-EG')) : '') +
        (x.error ? ' · <span style="color:var(--err)">' + esc(x.error) + '</span>' : '') + '</div>' +
        (x.note ? '<div class="note">' + esc(x.note) + '</div>' : '') +
        (x.bundled ? '' : '<div class="acts"><button class="btn small danger" data-mod="delsrc" data-id="' + esc(x.id) + '">شيل المصدر</button></div>') +
        '</div>';
    }).join('');
    html += '<div class="msec">أضف مصدر</div>' +
      '<div class="cfg"><label>رابط ملف السجل (https)<input id="srcurl" type="url" placeholder="https://raw.githubusercontent.com/…/registry.json" dir="ltr"></label>' +
      '<label>اسم اختياري<input id="srcname" type="text" placeholder="اسم المصدر"></label>' +
      '<div><button class="btn small primary" data-mod="import" data-id="*">استورد التعريفات</button></div></div>';
    $('modbody').innerHTML = html;
  }

  function renderModules(){
    var R = Hub.registry, box = $('modbody');
    if(!R.ready()){
      $('costbar').innerHTML = '';
      $('modstate').textContent = '';
      $('modtools').classList.add('hidden');
      box.innerHTML = R.error()
        ? '<div class="warn">' + esc(R.error()) + '</div>'
        : '<div class="note">بقرا registry.json…</div>';
      if(!R.error()) R.load().then(function(){ renderModules(); });
      return;
    }
    $('modtools').classList.toggle('hidden', !(modTab === 'market' || modTab === 'installed'));
    if(modTab === 'market' || modTab === 'installed') modChips();
    if(modTab === 'market') renderMarket();
    else if(modTab === 'installed') renderInstalled();
    else if(modTab === 'updates') renderUpdates();
    else if(modTab === 'deps') renderDeps();
    else if(modTab === 'security') renderSecurity();
    else renderSources();
  }

  function modAct(kind, id, btn){
    var R = Hub.registry, m = R.byId(id), p;
    if(kind === 'refresh-registry'){
      btn.disabled = true;
      R.load(true).then(function(){ btn.disabled = false; U.toast(R.ready() ? '✓ اتقرا السجل من جديد' : '✕ ' + R.error()); renderModules(); });
      return;
    }
    if(kind === 'update-all'){
      var ups = R.updates().map(function(x){ return x.id; }), done = 0, failed = 0;
      btn.disabled = true;
      ups.reduce(function(chain, x){
        return chain.then(function(){
          return R.update(x).then(function(r){ if(r.ok) done++; else failed++; });
        });
      }, Promise.resolve()).then(function(){
        btn.disabled = false;
        U.toast((failed ? '✕ ' : '✓ ') + done + ' اتحدّث' + (failed ? ' · ' + failed + ' فشل' : ''));
        renderModules();
      });
      return;
    }
    if(kind === 'emergency'){
      if(!confirm('هيتعطّل كل موديول مش أساسي. الأساسيات بس هتفضل شغالة. نكمل؟')) return;
      U.toast('✓ ' + R.emergencyDisable().msg);
      renderModules(); return;
    }
    if(kind === 'delsrc'){
      if(!confirm('هيتشال المصدر وتعريفاته من الجهاز؟')) return;
      U.toast('✓ ' + R.removeSource(id).msg);
      renderModules(); return;
    }
    if(kind === 'import'){
      var u = ($('srcurl') || {}).value || '', nm = ($('srcname') || {}).value || '';
      btn.disabled = true;
      R.importSource(u, nm).then(function(r){
        btn.disabled = false;
        U.toast((r.ok ? '✓ ' : '✕ ') + r.msg);
        renderModules();
      });
      return;
    }
    if(!m) return;
    if(kind === 'cost'){
      var amt = (m.cost || {}).amount || '';
      if(!confirm('الموديول ده محتاج خدمة مدفوعة: ' + amt + '\nمفيش أي دفع بيحصل من التطبيق نفسه. أسجل موافقتك على التكلفة؟')) return;
      R.giveConsent(id + ':cost', true);
      renderModules(); return;
    }
    if(kind === 'savecfg'){
      var obj = {}, card = $('mod-' + id);
      if(card){
        Array.prototype.forEach.call(card.querySelectorAll('[data-cfg]'), function(el){
          var parts = el.getAttribute('data-cfg').split('|');
          if(parts[0] !== id) return;
          obj[parts[1]] = (el.type === 'checkbox') ? el.checked : (el.type === 'number' ? Number(el.value) : el.value);
        });
      }
      U.toast('✓ ' + R.setConfig(id, obj).msg);
      renderModules(); return;
    }
    btn.disabled = true;
    if(kind === 'installdeps'){
      var deps = (m.dependencies || []).map(function(d){ return d.id; }).filter(function(x){ return !R.installedVersion(x); });
      done = 0; var msgs = [];
      deps.reduce(function(chain, x){
        return chain.then(function(){ return R.install(x).then(function(r){ if(r.ok) done++; else msgs.push(r.msg); }); });
      }, Promise.resolve()).then(function(){
        btn.disabled = false;
        U.toast((msgs.length ? '✕ ' : '✓ ') + (done ? done + ' اعتمادية اتثبتت' : 'مفيش اعتمادية اتثبتت') + (msgs.length ? ' · ' + msgs[0] : ''));
        renderModules();
      });
      return;
    }
    if(kind === 'install') p = R.install(id);
    else if(kind === 'uninstall'){
      if(!confirm('إلغاء تثبيت ' + m.name + '؟')){ btn.disabled = false; return; }
      p = R.uninstall(id);
    }
    else if(kind === 'enable') p = R.enable(id);
    else if(kind === 'disable') p = R.disable(id);
    else if(kind === 'update') p = R.update(id);
    else if(kind === 'rollback') p = R.rollback(id);
    else if(kind === 'integrity') p = R.checkIntegrity(id);
    else p = Promise.resolve({ok:false, msg:'إجراء مش معروف'});
    p.then(function(res){
      btn.disabled = false;
      U.toast((res.ok ? '✓ ' : '✕ ') + res.msg);
      renderModules();
    }, function(e){
      btn.disabled = false;
      U.toast('✕ ' + U.errorText(e));
      renderModules();
    });
  }

  /* ---- chat list / drawer ---- */
  function renderChatList(){
    var box = $('chatlist'), list = Hub.chats.all(), cur = Hub.state.s.cur;
    if(!list.length){ box.innerHTML = '<div class="note">مفيش محادثات لسه.</div>'; return; }
    box.innerHTML = list.map(function(c){
      return '<div class="crow' + (c.id === cur ? ' on' : '') + '">' +
        '<button class="cbtn" data-open="' + esc(c.id) + '"><div class="ctitle">' + esc(c.title || 'محادثة') + '</div>' +
        '<div class="cmeta">' + esc(U.fmtDate(c.ts)) + '</div></button>' +
        '<button class="del" data-del="' + esc(c.id) + '" aria-label="حذف">✕</button></div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('[data-open]'), function(b){
      b.onclick = function(){ Hub.chats.select(b.getAttribute('data-open')); closeDrawer(); setView('chat'); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-del]'), function(b){
      b.onclick = function(){ Hub.chats.remove(b.getAttribute('data-del')); renderChatList(); renderChat(); };
    });
  }
  function openDrawer(){ $('drawer').classList.remove('off'); $('scrim').classList.remove('hidden'); renderChatList(); }
  function closeDrawer(){ $('drawer').classList.add('off'); $('scrim').classList.add('hidden'); }

  /* ---- init ---- */
  function init(){
    try{ if(Hub.orchestrator && Hub.orchestrator.markInterrupted) Hub.orchestrator.markInterrupted(); }catch(e){}
    $('menu').onclick = openDrawer;
    $('closedrawer').onclick = closeDrawer;
    $('scrim').onclick = closeDrawer;
    $('newchat').onclick = function(){ Hub.chats.create(); renderChatList(); setView('chat'); };
    $('drawernew').onclick = function(){ Hub.chats.create(); closeDrawer(); setView('chat'); };
    $('drawerkeys').onclick = function(){ closeDrawer(); setView('keys'); };
    $('gokeys').onclick = function(){ setView('keys'); };
    $('modelchip').onclick = function(){ setView('models'); };
    Array.prototype.forEach.call(document.querySelectorAll('#tabbar button'), function(b){
      b.onclick = function(){ setView(b.getAttribute('data-view')); };
    });
    function demoStart(){
      var res = Hub.orchestrator.startDemo();
      setView('agents');
      U.toast((res.ok ? '✓ ' : '✕ ') + (res.ok ? 'التجربة بدأت — ردود محاكاة مش حقيقية' : res.msg));
      renderAgents();
    }
    var wel = document.getElementById('welcome');
    function closeWel(save){
      if(save) Hub.storage.set('uaihub.welcomed', 1);
      if(wel) wel.classList.add('hidden');
    }
    if(wel && !Hub.storage.get('uaihub.welcomed', 0)) wel.classList.remove('hidden');
    if(document.getElementById('wildismiss')) document.getElementById('wildismiss').onclick = function(){ closeWel(true); };
    if(document.getElementById('wildemo')) document.getElementById('wildemo').onclick = function(){ closeWel(true); demoStart(); };
    if(document.getElementById('demorun')) document.getElementById('demorun').onclick = function(){ demoStart(); };
    $('addagent').onclick = function(){ Hub.orchestrator.addAgent(); renderAgents(); };
    $('resetteam').onclick = function(){
      if(!confirm('هيرجع الفريق الافتراضي (مدير، باحث، مطور، مراجع، مختبر)؟')) return;
      Hub.orchestrator.resetTeam(); renderAgents();
    };
    $('runteam').onclick = function(){
      var res = Hub.orchestrator.start($('agenttask').value);
      U.toast((res.ok ? '✓ ' : '✕ ') + (res.ok ? 'الفريق بدأ' : res.msg));
      renderAgents();
    };
    var av = document.getElementById('v-agents');
    if(av && !av.getAttribute('data-bound')){
      av.setAttribute('data-bound', '1');
      av.addEventListener('click', function(e){
        var b = e.target && e.target.closest ? e.target.closest('[data-resume],[data-export]') : null;
        if(!b) return;
        if(b.hasAttribute('data-resume')){
          var res = Hub.orchestrator.resume(b.getAttribute('data-resume'));
          if(!res.ok) Hub.util.toast(res.msg);
          renderAgents();
        } else {
          var out = Hub.orchestrator.exportRun(b.getAttribute('data-export'), b.getAttribute('data-format') || 'json');
          Hub.util.toast(out.ok ? ('اتصدّر ' + out.name) : out.msg);
        }
      });
    }
    $('stopteam').onclick = function(){
      var res = Hub.orchestrator.stop();
      U.toast((res.ok ? '✓ ' : '✕ ') + res.msg);
      renderAgents();
    };
    ['capreq','captok','capround','capagents','captot','captimeout','capfail'].forEach(function(id){
      $(id).onchange = function(){
        Hub.orchestrator.setCaps({maxRequests:$('capreq').value, maxTokensPerAgent:$('captok').value,
                                  maxRounds:$('capround').value, maxAgents:$('capagents').value,
                                  maxTokensTotal:$('captot').value,
                                  requestTimeoutMs:Number($('captimeout').value) * 1000,
                                  maxConsecutiveFailures:$('capfail').value});
        renderAgents();
      };
    });
    $('teamlist').addEventListener('change', function(e){
      var el = e.target, card = el.closest ? el.closest('[data-agent]') : null;
      if(!card || !el.getAttribute('data-afield')) return;
      var id = card.getAttribute('data-agent'), f = el.getAttribute('data-afield'), patch = {};
      if(f === 'model'){
        if(!el.value){ return; }
        var parts = el.value.split('|');
        var m = Hub.catalog.byId(parts[0], parts[1]);
        patch.model = {provider:parts[0], id:parts[1], name: m ? m.name : parts[1]};
      } else if(f === 'perms'){
        patch.perms = el.value.split(',').map(function(x){ return x.trim(); }).filter(Boolean);
      } else {
        patch[f] = el.value;
      }
      Hub.orchestrator.setAgent(id, patch);
      renderAgents();
    });
    $('teamlist').addEventListener('click', function(e){
      var b = e.target.closest ? e.target.closest('[data-aremove]') : null;
      if(!b) return;
      var r = Hub.orchestrator.removeAgent(b.getAttribute('data-aremove'));
      if(!r.ok) U.toast('✕ ' + r.msg);
      renderAgents();
    });
    $('modtabs').addEventListener('click', function(e){
      var b = e.target.closest ? e.target.closest('[data-mtab]') : null;
      if(!b) return;
      modTab = b.getAttribute('data-mtab');
      Array.prototype.forEach.call(this.querySelectorAll('button'), function(x){
        x.classList.toggle('on', x === b);
      });
      renderModules();
    });
    $('modsearch').addEventListener('input', function(){ modF.q = this.value || ''; renderModules(); });
    $('modkinds').addEventListener('click', function(e){
      var b = e.target.closest ? e.target.closest('[data-mkind]') : null;
      if(!b) return; modF.kind = b.getAttribute('data-mkind'); renderModules();
    });
    $('modstats').addEventListener('click', function(e){
      var b = e.target.closest ? e.target.closest('[data-mstat]') : null;
      if(!b) return; modF.status = b.getAttribute('data-mstat'); renderModules();
    });
    $('modbody').addEventListener('click', function(e){
      var b = e.target.closest ? e.target.closest('[data-mod]') : null;
      if(b){ modAct(b.getAttribute('data-mod'), b.getAttribute('data-id'), b); return; }
    });
    $('modbody').addEventListener('change', function(e){
      var c = e.target.closest ? e.target.closest('[data-consent]') : null;
      if(!c) return;
      Hub.registry.giveConsent(c.getAttribute('data-consent'), c.checked);
      U.toast(c.checked ? 'اتسجلت الموافقة' : 'الموافقة اتشالت');
      renderModules();
    });
    Hub.registry.load().then(function(){ if(view === 'modules' || view === 'system') renderModules(); });
    $('refreshmodels').onclick = function(){
      var btn = $('refreshmodels');
      btn.disabled = true; btn.textContent = 'بجيب…';
      setNote('refreshstate', 'بحاول أقرا الموديلات المجانية من المزوّدين…');
      Hub.catalog.refresh().then(function(res){
        var errs = Object.keys(res.errors).filter(function(k){ return res.errors[k]; });
        var live = res.models.filter(function(m){ return m.evidence === 'live'; }).length;
        setNote('refreshstate', 'القايمة فيها ' + res.models.length + ' موديل مجاني (' + live + ' منهم لايف من OpenRouter).' +
          (errs.length ? ' فشل: ' + errs.map(function(k){ return k + ': ' + res.errors[k]; }).join(' | ') : ''),
          errs.length ? 'err' : 'ok');
        renderExplorer(); renderChip();
      }).then(function(){
        btn.disabled = false; btn.textContent = 'تحديث من المزوّدين';
      });
    };
    $('wipe').onclick = function(){
      if(!confirm('هيتمسح كل حاجة على الجهاز: المفاتيح والمحادثات. متأكد؟')) return;
      Hub.storage.del('uaihub.v2.state'); Hub.storage.del('uaihub.v2.orfree');
      location.reload();
    };
    $('send').onclick = function(){
      if(Hub.chatService.isBusy()) Hub.chatService.stop(); else doSend();
    };
    var ta = $('input');
    ta.addEventListener('input', autoGrow);
    ta.addEventListener('keydown', function(e){
      if(e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); doSend(); }
    });
    document.addEventListener('click', function(e){
      var b = e.target.closest ? e.target.closest('.copy') : null;
      if(!b) return;
      var wrap = b.closest('.codewrap'), code = wrap ? wrap.querySelector('code') : null;
      if(!code) return;
      U.copyText(code.textContent).then(function(){ b.textContent = 'اتنسخ'; },
        function(){ b.textContent = 'مش قادر'; });
    });
    var any = ['gemini','openrouter','custom'].some(function(p){ return Hub.keys.status(p); });
    Hub.chats.current();
    renderChatList();
    setView(any ? 'chat' : 'keys');
    if(!any){ U.toast('محتاج مفتاح واحد على الأقل'); }
  }
  /* ---------------- quality test page ----------------
     One table across models, per-task wall time and request count, and a plain statement of
     what these small fixed tasks do and do not tell you. Simulated runs never reach the table,
     and a stored example record is labelled as seeded wherever it appears. */
  var qsel = {agent:'', judge:''};

  function qRuns(){
    return (Hub.bench.all() || []).filter(function(r){ return !r.simulated; });
  }

  function qSeedBadge(r){
    return r.seeded ? '<span class="qseed">بذرة · مثال</span>' : '';
  }

  function qVerdict(x){
    if(x.final === 'pass') return {t:'PASS', c:'#22c55e'};
    if(x.final === 'fail') return {t:'FAIL', c:'#ef4444'};
    if(x.final === 'disputed') return {t:'DISPUTED', c:'#a78bfa'};
    return {t:'INCONCLUSIVE', c:'#f59e0b'};
  }

  function qTable(rows){
    if(!rows.length) return '<p class="sub">مفيش تقييم حقيقي لسه. شغّل واحد من فوق، والصفوف هتظهر هنا.</p>';
    var body = rows.map(function(r){
      var judged = (r.passed || 0) + (r.failed || 0);
      return '<tr>' +
        '<td>' + esc(r.model) + qSeedBadge(r) +
          '<div class="qsub">' + esc(r.provider || '') + ' · ' + esc(U.fmtDate(r.at)) + '</div></td>' +
        '<td class="num">' + (r.passed || 0) + '/' + judged + '</td>' +
        '<td class="num">' + (r.successRate || 0) + '%</td>' +
        '<td class="num">' + ((r.tokens && r.tokens.work) || 0) + '+' + ((r.tokens && r.tokens.judge) || 0) + '</td>' +
        '<td class="num">' + Math.round((r.ms || 0) / 1000) + 'ث</td>' +
        '<td class="num">' + (r.requests || 0) + '</td>' +
        '<td class="num">' + (r.judgeAgreementCount ? (r.judgeAgreementCount.agree + '/' + r.judgeAgreementCount.total) : '-') + '</td>' +
        '<td class="num">' + ((r.fabricated || 0) + '/' + (r.fabricationTraps || 0)) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="qwrap"><table class="qtable"><thead><tr>' +
      '<th>الموديل</th><th>نجح</th><th>%</th><th>توكن</th><th>وقت</th><th>طلبات</th><th>اتفاق</th><th>مخترع</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<p class="qfoot">نجح = ناجح من المحسوم (غير المحسوم والمتنازع مش داخلين في النسبة). ' +
      'توكن = شغل + تحكيم. وقت = مجموع زمن المهام. طلبات = كل طلب اتبعت للموديل والمقيّم في التشغيل. ' +
      'اتفاق = المقيّم التاني وافق على الأول في العينة الثابتة. مخترع = مهام فيها رقم مخترع من إجمالي فخاخ الاختراع.</p>';
  }

  function qDetail(r){
    if(!r) return '';
    var rows = (r.tasks || []).map(function(x){
      var st = qVerdict(x);
      return '<div class="qrow">' +
        '<span class="qid">' + esc(x.id) + ' <span style="color:var(--dim)">' + esc(x.cat) + '</span></span>' +
        '<span class="qnum">' + ((x.ms || 0) / 1000).toFixed(1) + 'ث</span>' +
        '<span class="qnum">' + (x.reqs || 0) + ' طلب</span>' +
        '<span class="qnum">' + (x.workTokens || 0) + 't</span>' +
        '<span class="qbadge" style="border-color:' + st.c + ';color:' + st.c + '">' + st.t + '</span>' +
        '</div>';
    }).join('');
    return '<div class="card" style="background:var(--panel2)">' +
      '<div class="card-head"><div class="nm">تفاصيل آخر تشغيل · ' + esc(r.model) + qSeedBadge(r) + '</div>' +
      '<span class="badge-free">' + (r.successRate || 0) + '%</span></div>' +
      '<div class="qsub">مقيّم: ' + esc(r.judgeModel || '-') + ' · eval ' + esc(String(r.evalVersion || '').slice(0, 8)) +
      ' · data ' + esc(String(r.datasetHash || '').slice(0, 8)) + '</div>' +
      (r.seeded ? '<p class="qfoot" style="color:var(--warn)">السجل ده مثال محفوظ (بذرة) اتحط عشان الصفحة تتشاف من غير ما نستهلك طلب حقيقي. مفيش أي تشغيل حصل.</p>' : '') +
      rows + '</div>';
  }

  function renderQuality(){
    var pad = document.getElementById('qualitypad');
    if(!pad) return;
    if(!pad.dataset.built){
      pad.dataset.built = '1';
      pad.innerHTML =
        '<h1>اختبار الجودة</h1>' +
        '<p class="sub">11 مهمة صغيرة ثابتة في 6 فئات: كود، تحليل، بحث، خطوات، رفض، التزام بالتعليمات. ' +
        'بتشتغل على وكيل من فريقك، واللي محتاج فهم كلام بيتحكم بموديل مقيّم مختلف عن الموديل اللي بيتقاس، مع تسجيل إصدار المقيّم وبصمة البيانات.</p>' +
        '<div class="rule"><b>المهام دي صغيرة وثابتة.</b> نجاح الموديل فيها معناه إنه نفّذ 11 مهمة محددة النهاردة؛ ' +
        'ومعناهوش إنه موثوق في شغل حقيقي طويل، ولا إن ده حكم عليه بشكل عام. العدد صغير والنتيجة مش إحصائية.</div>' +
        '<div class="rule"><b>التشغيلات المحاكاة مستثناة.</b> أي تشغيل ردوده مسجّلة مسبقًا ومش رايحة لموديل حقيقي مش بيدخل الجدول ومش بيتحسب. ' +
        'الصفوف اللي تحت كلها طلبات حقيقية بمفتاحك.</div>' +
        '<div class="row"><select id="benchagent" class="mono"></select><select id="benchjudge" class="mono"></select>' +
        '<button class="btn primary small" id="benchrun">شغّل التقييم</button></div>' +
        '<div id="benchstatus" class="sub"></div>' +
        '<div id="qtablebox"></div><div id="qdetail"></div>';
      pad.querySelector('#benchrun').addEventListener('click', function(){
        var sel = document.getElementById('benchagent'), js = document.getElementById('benchjudge');
        var st = document.getElementById('benchstatus');
        var id = sel && sel.value;
        if(!id){ if(st) st.textContent = 'اختار وكيل الأول.'; return; }
        qsel.agent = id; qsel.judge = (js && js.value) || '';
        if(st) st.textContent = 'شغّلنا التقييم… 11 مهمة + تحكيم.';
        Hub.bench.run(id, qsel.judge).then(function(r){
          if(st) st.textContent = 'خلص: ' + r.passed + '/' + (r.passed + r.failed) + ' ناجح · ' + r.unjudged + ' من غير حكم · ' +
            r.tokens.work + ' توكن شغل + ' + r.tokens.judge + ' تحكيم · ' + Math.round(r.ms / 1000) + 'ث' +
            (r.stopped ? ' · اتوقف: ' + r.stopped : '');
          renderQuality();
        }, function(e){ if(st) st.textContent = 'فشل: ' + U.errorText(e); });
      });
    }
    var t = Hub.orchestrator.team();
    function fill(sel, withNone){
      if(!sel) return;
      sel.innerHTML = (withNone ? '<option value="">المقيّم: أول موديل مختلف</option>' : '') +
        (t.agents || []).map(function(a){
          return '<option value="' + esc(a.id) + '">' + esc(a.name + (a.model ? ' · ' + a.model.name : ' · مفيش موديل')) + '</option>';
        }).join('');
      var want = qsel[sel.id === 'benchjudge' ? 'judge' : 'agent'];
      if(want) sel.value = want;
    }
    fill(pad.querySelector('#benchagent'), false);
    fill(pad.querySelector('#benchjudge'), true);
    var rows = qRuns();
    pad.querySelector('#qtablebox').innerHTML = qTable(rows);
    pad.querySelector('#qdetail').innerHTML = qDetail(rows[0]);
  }

  return {init:init, setView:setView, renderChat:renderChat, renderChatList:renderChatList};
})();

document.addEventListener('DOMContentLoaded', function(){ Hub.ui.init(); });
