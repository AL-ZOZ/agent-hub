/* ---------------- LAYER 3: smart model router ----------------
   Deterministic, inspectable, no black box: every pick returns the rule that
   fired so the interface can show why this model and not another.
----------------------------------------------------------------- */
Hub.router = (function(){
  var keys = Hub.keys;
  function classify(text){
    var t = String(text || '');
    var words = t.trim() ? t.trim().split(/\s+/).length : 0;
    var estTokens = Math.ceil(t.length / 4);
    var code = /```/.test(t) ||
      /(^|\s)(function|const|let|var|class|def|import|return|npm|pip|git|sql|regex|html|css|json|api|bug|error|exception)\b/i.test(t) ||
      /(كود|برمجة|سكربت|دالة|فانكشن|خطأ|ايرور|باج|بايثون|جافاسكريبت|اتش تي ام ال|داتا بيز|اس كيو ال|ريجيكس)/.test(t);
    var reasoning = /(حلل|قارن|خطة|خطط|اشرح بالتفصيل|ليه|إزاي|ازاي|استنتج|برر|قيّم|مقارنة|تحليل|reason|compare|analy[sz]e|plan|why|explain)/i.test(t);
    var longContext = estTokens > 1200;
    var quick = words <= 25 && !code && !reasoning;
    return {words:words, estTokens:estTokens, code:code, reasoning:reasoning,
            longContext:longContext, quick:quick};
  }
  function available(m){
    return keys.status(m.provider);
  }
  function score(m, need){
    var s = 0, why = [];
    if(need.code && m.tags.indexOf('code') >= 0){ s += 6; why.push('وسم code'); }
    if(need.reasoning && m.tags.indexOf('reasoning') >= 0){ s += 5; why.push('وسم reasoning'); }
    if(need.reasoning && m.tags.indexOf('agentic') >= 0){ s += 1; }
    if(need.longContext){
      if((m.ctx || 0) >= need.estTokens * 1.5){ s += 5; why.push('سياق يكفي الطلب'); }
      s += Math.min(3, (m.ctx || 0) / 500000);
    }
    if(need.quick && m.tags.indexOf('fast') >= 0){ s += 4; why.push('وسم fast'); }
    return {s:s, why:why};
  }
  function pick(text){
    var need = classify(text);
    var pool = Hub.catalog.list().filter(available);
    if(!pool.length){
      return {model:null, need:need,
        reason:'مفيش موديل مجاني متاح: مفيش مفتاح محفوظ لأي مزوّد.'};
    }
    var best = null;
    pool.forEach(function(m){
      var sc = score(m, need);
      if(!best || sc.s > best.sc.s ||
        (sc.s === best.sc.s && (m.ctx || 0) > (best.m.ctx || 0))){
        best = {m:m, sc:sc};
      }
    });
    var bits = [];
    if(need.code) bits.push('رسالتك فيها كود');
    if(need.reasoning) bits.push('رسالتك فيها طلب تحليل');
    if(need.longContext) bits.push('النص طويل (~' + need.estTokens + ' توكن)');
    if(need.quick) bits.push('رسالتك قصيرة (' + need.words + ' كلمة)');
    if(!bits.length) bits.push('مفيش إشارة خاصة');
    var why = best.sc.why.length ? best.sc.why.join(' + ') : 'أعلى موديل متاح في القايمة';
    return {model:best.m, need:need,
      reason: bits.join('، ') + ' → اخترت ' + best.m.name + ' (' + why + ').'};
  }
  return {classify:classify, pick:pick};
})();

