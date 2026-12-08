# خريطة الطريق — من الـPrototype للنظام الكامل

النسخة الحالية ملف واحد بيلف على الموبايل. اللي تحتها اتقال بصراحة: كل موديول محتاج إيه ومكلف كام،
ومفيش موديول متقفّل ولا مزخرف.

## مبني وشغال دلوقتي

| الحاجة | الحالة |
|--------|--------|
| محادثة streaming مع Gemini | مبني |
| محادثة streaming مع OpenRouter | مبني |
| سيرفر خاص OpenAI-compatible (Ollama / LM Studio) | مبني |
| Model Explorer بيقرا المجاني من المزوّد | مبني |
| Smart Model Router + سبب الاختيار | مبني |
| مدير مفاتيح محلي + تحقق من المفتاح | مبني |
| محادثات محفوظة على الجهاز | مبني |
| نسخ كود + Markdown | مبني |
| محرك تنسيق وكلاء (من 3 لـ 5 وكلاء، موديل لكل وكيل، مراجع بمعايير، تقرير مجمّع) | مبني — بيشتغل والتطبيق مفتوح بس |
| حفظ سجل كل مهمة + مدخلات ومخرجات كل وكيل + الموديل | مبني |
| استكمال المهمة بعد إغلاق التطبيق أو انقطاع الشبكة | مبني ومتجرّب بقطع فعلي |
| حساب توكنز من المزوّد لما يبعته، وتقدير معلّم لما ميبعتش | مبني |
| تقييم مستقل بمعايير متجمّدة قبل التنفيذ (بصمة FNV) | مبني |
| تصدير التقرير وسجل التنفيذ (JSON / Markdown) بمسح المفاتيح | مبني |
| إعادة المحاولة مع احترام Retry-After و backoff متزايد | مبني |

## الخطوة اللي بعدها (لسه مش مبنية)

1. **بحث في المحادثة + تصدير** — محلي بالكامل، مفيش سيرفر. تكلفة صفر.
2. **GitHub discovery للقراءة بس** — بدون تسجيل دخول، 60 طلب في الساعة لكل IP.
   تصفية بالنجوم والترخيص وآخر تحديث. تكلفة صفر. (ده الجزء الوحيد من موديول GitHub اللي بيشتغل من غير سيرفر.)
3. **مقارنة موديلات جنب بعض** على نفس السؤال — بيستهلك من حد المزوّد المجاني، فبيتحسب قبل ما يتعمل.

## الموديولات اللي محتاجة سيرفر — والأرقام

| الموديول | محتاج إيه | أرخص مستوى جدّي |
|----------|-----------|------------------|
| Central Brain | VPS فيه طابور وحالة مشتركة | ~$12/شهر |
| Agent Factory | 4GB + container runtime + sandbox | ~$24/شهر |
| Agent Evolution Engine | بيئتين معزولتين + regression tests | ~$12/شهر |
| Autonomous QA | بيئة تانية مستقلة عن التطوير | ~$12/شهر |
| Security & Governance | حد أدنى: عزل حقيقي | ~$12/شهر |
| Multi-Agent Orchestration (نسخة سيرفر: تشغيل 24 ساعة وأدوات خارجية) | worker runtime + sandbox | على نفس سيرفر الـbrain |
| MCP Servers | runtime بيشغّل processes | على نفس السيرفر |
| Persistent Memory | Postgres + pgvector | Neon free plan |
| Automation / Schedules | scheduler شغال 24 ساعة | ~$4–5/شهر |
| GitHub write (branches/PRs) | OAuth App + تخزين tokens على السيرفر | مجاني (API) |
| Mobile Control Center | الواجهة الحالية | صفر |

النظام كامل بيلعب في حدود **$24–36/شهر**. التوكنز نفسها مش البند الكبير.

## اللي مستحيل على موبايل

مصنع الوكلاء، محرك التحسين الذاتي، الـQA الذاتي، والعزل الأمني — كلهم بيشغّلوا كود مش موثوق
ومحتاجين container runtime وحساب منفصل. دي مش حاجة تتحل بتطبيق.

## الحدود المجانية اللي بتحدد السقف

- **Gemini free tier**: موديلات محددة مجانية، والخطة المجانية بتستخدم المحتوى لتحسين منتجات Google.
- **OpenRouter**: 20 طلب/دقيقة و50 طلب/يوم قبل شراء 10 كريدت، وبعدها 1000/يوم.
  (المصدر: openrouter.ai/docs/api-reference/limits، اتقرأ 8 ديسمبر 2026)
- **GitHub unauthenticated**: 60 طلب/ساعة لكل IP.

## قرارات مفتوحة للمستخدم

1. هل نبدأ الخطوة اللي بعدها (بحث وتصدير + GitHub discovery) قبل أي سيرفر؟ التكلفة صفر.
2. هل نشترك في سيرفر $4–5/شهر دلوقتي، ولا نأجل لحد ما يبقى فيه حاجة محتاجة تشغيل 24 ساعة؟
3. هل نرفع حد OpenRouter بـ10 كريدت مرة واحدة (50 → 1000 طلب/يوم)؟ محتاج كارت.

---

## Registry v2 (done) and what it does not do yet

Done and tested at 390px: registry file with 18 manifests across 11 kinds and 8
declared adapters, six panels (marketplace, installed, updates, dependency
manager, security review, registry sources), install/uninstall/enable/disable/
update/rollback with integrity checks, dependency validation and blocking,
per-module configuration, cost monitor, activity log, emergency disable, import
of external definitions, and a demo module added by editing the data file only.

Next, in order:
1. A runtime for one external kind, so an adapter stops being a label. MCP is
   the smallest useful one, and it needs a backend process runner.
2. Signing for imported definitions, so "trusted" means a verified publisher
   instead of "ships with the app".
3. A real sandbox (worker + strict CSP + permission wall) before any community
   code is allowed anywhere near the app.
4. A registry source list the user curates, with per-source trust decisions.
