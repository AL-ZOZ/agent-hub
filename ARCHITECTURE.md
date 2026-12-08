# معمارية Ultimate AI Hub — النسخة الأولى (Prototype)

الملف `index.html` هو التطبيق كله: HTML + CSS + JavaScript في ملف واحد، بدون build وبدون سيرفر.
لكن الكود مقسّم لطبقات صريحة، وكل طبقة بتتكلم مع اللي تحتها بس. الهدف إن النقل لـFlutter + Backend بعدين
يكون نقل كود مش إعادة كتابة منطق.

## الطبقات

| # | الطبقة | المسؤولية | مكانها في الملف |
|---|--------|-----------|------------------|
| 0 | `Hub.util` + `Hub.md` | أدوات (escape، توست، نسخ، تواريخ) + محوّل Markdown آمن | أول السكربت |
| 1 | `Hub.storage` / `Hub.state` / `Hub.keys` / `Hub.chats` | التخزين على الجهاز، مدير المفاتيح، مخزن المحادثات | بعد الأدوات |
| 2 | `Hub.stream` / `Hub.catalog` | استقبال SSE، تحويل أخطاء HTTP، سجل مزوّدين + كتالوج الموديلات | الوسط |
| 3 | `Hub.router` | اختيار الموديل المجاني حسب نوع الطلب + سبب مكتوب | بعد الكتالوج |
| 4 | `Hub.chatService` | المكان الوحيد اللي بينادي adapter ويبني رسالة ويحفظ | بعد الراوتر |
| 5 | `Hub.ui` | كل الـDOM والأحداث والـrendering | آخر السكربت |
| 6 | `Hub.modules` / `Hub.built` | سجل الموديولات غير المبنية وحالة النظام | قبل الـUI |

قاعدة الاتجاه: الـUI بينادي `chatService`، و`chatService` بينادي `catalog.adapter(id).chat()`.
مفيش أي كود مزوّد (URL، headers، شكل الـJSON) مكتوب جوه شاشة المحادثة.

## عقد الـProvider Adapter

إضافة مزوّد جديد = أوبجكت واحد يتسجل في `Hub.catalog.register()`، ومفيش أي تعديل في الواجهة:

```js
{
  id: 'gemini',                       // مفتاح فريد
  label: 'Gemini',                    // اسم يظهر في الواجهة
  needs: ['key'],                     // ['key'] أو ['baseUrl','key','model']
  listModels: function() -> Promise<Model[]>,
  chat: function({model, messages, key, baseUrl, signal, onDelta}) -> Promise<void>
}
```

و`Model` بالشكل ده:

```js
{ provider, id, name, ctx, tags: [], evidence, checked }
```

`evidence` إلزامي، وهو اللي بيمنع الافتراض:
- `live` — اتقرأ من API المزوّد نفسه في اللحظة دي (OpenRouter: `/api/v1/models` + فلتر `:free` وسعر صفر).
- `pricing-page` — اتقرأ من صفحة أسعار المزوّد المنشورة، والتاريخ مكتوب في الواجهة (Gemini).
- `self-hosted` — سيرفر بيشغّله المستخدم؛ مفيش تسعير، والواجهة بتقول كده صريح.

موديل من غير `evidence` معناها "مش متأكد إنه مجاني" → مش بيظهر في الكتالوج ومش بيتنادى.
`chatService` بيقفل الباب تاني: بيرفض أي موديل مش موجود في الكتالوج قبل ما يعمل أي طلب.

## الراوتر

`Hub.router.classify()` بيطلع إشارات من نص الرسالة: `code`, `reasoning`, `longContext`, `quick`.
`Hub.router.pick()` بيدي نقاط لكل موديل متاح (المزوّد اللي ليه مفتاح محفوظ بس):

- وسم `code` +6
- وسم `reasoning` +5
- نص طويل والسياق يكفي +5 (و+ لحد 3 حسب حجم السياق)
- وسم `fast` لسؤال قصير +4

الأعلى نقاط بيكسب، والتعادل بيتحسم بالأكبر سياق. المخرج فيه `reason` نصي، وبيتخزن مع الرسالة
وبيتعرض تحت الرد. يعني الاختيار قابل للفحص، مش صندوق أسود.

## المفاتيح

المفاتيح في `localStorage` على الجهاز، بدون تشفير، ومفيش أي إرسال ليها غير للمزوّد صاحبها.
الواجهة بتقول ده بالنص في تبويب المفاتيح. لو التطبيق اتنقل لسيرفر، الخطوة الصح هي:
مفتاح المستخدم يتخزن مشفّر في الـbackend، والـclient يبعت طلب للـbackend مش للمزوّد، والـbackend هو اللي يمسك المفتاح.

## ليه ملف واحد

كروم على أندرويد بيمنع `import` بين ملفات JS من `file://` (CORS origin = null)، فأي تقسيم لموديولات
كان هيكسر التطبيق على الموبايل. الطبقات مفصولة بالكود مش بالملفات، وده كافي للنقل.

## مسار النقل لـFlutter + Backend

| الطبقة الحالية | في Flutter |
|----------------|------------|
| `Hub.catalog` + adapters | نفس الشكل في Dart: `abstract class ProviderAdapter { Future<List<Model>> listModels(); Stream<String> chat(...); }` |
| `Hub.router` | نفس القواعد كدالة نقية `pick(text, models)` — قابلة للاختبار بـunit tests |
| `Hub.keys` | `flutter_secure_storage` بدل localStorage |
| `Hub.chats` | SQLite / Drift محلي، ونفس الجداول على السيرفر لما يبقى فيه حساب |
| `Hub.ui` | شاشات Flutter بنفس التقسيمة (Chat / Models / Keys / System) |
| `Hub.chatService` | يفضل على السيرفر لما يبقى فيه موديولات محتاجة تنسيق وكلاء |

الـBackend بعدين هو اللي هيشيل: المفاتيح المشفّرة، الطوابير، تشغيل الوكلاء في containers، الذاكرة، والـschedules.
التطبيق الحالي بيغطي كل حاجة ممكنة من غير سيرفر، وبيقفل عند الخط اللي بيحتاج سيرفر.

---

## Dynamic Module Registry (schema 2)

The registry is one data file, `registry.json`, read at runtime with `fetch`. It
is independent of the UI: `Hub.registry` is the stable API, and the modules
screen only draws what that API returns. Adding a module is an edit to the data
file. Adding a new kind of extension is an edit to the `kinds` list plus, only
when that kind needs to execute something, a new runtime adapter.

### File shape

```
schema: 2
registryVersion, updated, appCompat, note
sources[]   {id, name, url, kind, trusted, note}       where definitions come from
adapters[]  {id, labelAr, available, requires, note}    how a kind would run
kinds[]     {id, label, labelAr, adapter, untrusted, runtimeNote}
sections[]  {id, labelAr, order}                        grouping in the UI
modules[]   manifest (below)
```

### Manifest

`id, name, description, kind, category, section, author, license, status,
requirements[], dependencies[{id, version}], install{method, steps},
run{adapter, available, how, reason}, permissions[], config[{key, label, type,
default, options}], source, docs, updateSource, compat, cost{tier, amount, note},
security{trusted, sandbox, signed, notes}, versions[{version, date, notes,
integrity{algo, value}}], latest`

`integrity.value` is the SHA-256 of the canonical JSON of the manifest for that
version (sorted keys, compact separators, UTF-8) with `versions`, `integrity`,
`status` and `latest` removed and `version` added. Nothing installs if the hash
does not match.

### Lifecycle

definition (in the file) -> registration (validated, optionally imported from an
external source) -> installation (version pinned, hash verified, dependencies
checked, compatibility checked, untrusted modules need explicit approval) ->
enable/disable -> update (hash verified again; a failed update leaves the
installed version untouched) -> rollback -> uninstall (refused while another
installed module depends on it).

A registered module never runs. `run.available` is `false` for every kind whose
adapter does not exist yet, and the row shows the reason.

### Runtime adapters

`native-in-app` and `data-view` are the only two adapters that are available.
The rest (`backend-service`, `agent-runtime`, `skill-loader`, `mcp-stdio`,
`sandbox`, `scheduler`) are declared and unavailable: no MCP server, skill,
agent, container or community plugin executes in this build, and none of them
can read the user's keys.

### Security model

- integrity hash per version, checked before install, update and on demand
- untrusted manifests need explicit approval before installation
- permission declarations; a module that asks for keys, chats, files, identity,
  processes, repos, messages or a sandbox needs explicit consent before enabling
- paid modules start disabled, and enabling them needs a separate cost approval
- emergency disable for everything that is not core
- activity log on the device (install, update, rollback, enable, disable,
  integrity failures, imports)

### Sources

`importSource(url)` fetches another registry, validates every manifest, and
registers the definitions locally. Importing registers definitions only: nothing
is installed and nothing executes. Imported manifests get their hash computed at
import time, which proves the definition did not change after import, not that
its author is trustworthy. That distinction is shown in the UI.

### Not built

External discovery beyond a URL you paste, signing, a real sandbox, and every
runtime adapter except the two in-app ones.
