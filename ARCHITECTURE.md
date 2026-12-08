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

---

## Multi-agent orchestration (`Hub.orchestrator`)

A real coordination engine inside the single file. It is not a chat preset: every
agent makes its own provider request with its own role prompt, its own model and
its own result, and the engine persists the run.

### Flow

1. `decompose` — the manager agent gets the task and the list of team roles and
   returns JSON: `criteria` (checkable acceptance criteria) plus `subtasks`
   (`id`, `role`, `title`, `brief`, `deps`). If the reply is not valid JSON the
   engine falls back to a mechanical split and says so in the timeline.
2. `executePlan` — subtasks run in dependency waves; independent subtasks in the
   same wave run in parallel. Each worker gets the original task, its own brief
   and the results of the subtasks it depends on.
3. `review` — the reviewer agent gets the criteria and every result and returns a
   per-criterion `pass`/`fail` with evidence plus objections. Agreement between
   agents is never acceptance: a result is accepted only when every criterion is
   `pass` with evidence. An objection goes back to the manager, which orders
   rework, and the rework is re-reviewed, up to the round cap.
4. `merge` — the manager writes the final report (summary, contributions,
   disagreements, assumptions, unverified, sources). If that call fails the
   engine builds a mechanical report from the results instead of inventing one.

### Hard caps (clamped in `setCaps`, cannot be exceeded)

| Cap | Range | Default |
|-----|-------|---------|
| agents in the team | 1–5 | 4 |
| subtasks per plan (`maxAgents`) | 1–5 | 4 |
| review rounds | 0–3 | 2 |
| requests per task | 3–40 | 12 |
| tokens per agent reply | 200–4000 | 900 |
| tokens per task | 500–20000 | 8000 |
| time per request | 5–120 s | 45 s |
| consecutive failures | 1–5 | 3 |

Every cap is checked before and after each request. When one trips, the run stops
and the report is marked partial with the cap that stopped it
(`report.partial`, `report.stopKind`, `report.stopLabel`, and a summary that says
the task did not finish). Failures are counted across all calls, so a model that
keeps failing stops the run with the count that tripped it instead of letting the
task finish quietly on partial results. `stop()` aborts the in-flight request
through an `AbortController`; the aborted request is not retried.

### State

The team (agents, prompts, models, permissions, caps) is stored in
`uaihub.v2.agents`; the last 12 runs (steps, results, usage per agent, review,
report) are stored with the app state, so history survives a reload. Usage is
counted per agent: requests and estimated tokens.

### Not built

No sandbox, no external tools, no 24/7 execution: the engine only runs while the
app is open. No web search, so a report never claims sources it did not have. No
provider-side JSON mode: plans and reviews are parsed defensively and fall back
to mechanical behaviour.

---

## Reliability and persistence (upgrade after the first accepted engine)

### What is stored

Each run keeps: the task, the frozen acceptance criteria and their hash, the plan,
every timeline step, every provider call, the review, the independent evaluation,
the final report and per-agent usage. A provider call record holds the exact
input sent, the exact output received, the provider and model id, the duration,
the token numbers and whether those numbers came from the provider or are
estimates. Records are capped at 8000 characters per side and 200 calls per run;
the app keeps the last 12 runs.

### Interruption and resume

`persist(run)` writes the whole run after every step, so a closed tab or a dropped
network leaves a run with `status: "running"` on disk. On startup
`markInterrupted()` turns any such run into `status: "interrupted"` with a
reason, and the UI shows a banner with a resume button.

`resume(id)` rebuilds the run, clears the old report, then continues: subtasks
that already have a successful result are skipped (and the timeline says which),
the plan is reused when it exists, an accepted review is not repeated, and the
run continues into review, merge and independent evaluation. `resumeCount` records
how many times a run was resumed. Nothing about this claims to survive a reboot
of the engine itself: the page must be open, and the resume is the browser
reloading saved state.

### Token accounting

`callAgent` collects provider usage through `onUsage`: Gemini reads
`usageMetadata` from the stream, OpenRouter sends `usage: {include: true}` and
reads the final `usage` chunk, a custom OpenAI-compatible server gets
`stream_options: {include_usage: true}` and is read the same way. When the
provider reports numbers, they are used and marked `source: "provider"`. When it
does not, the engine estimates `ceil((prompt chars + reply chars) / 4)` and marks
it `estimate`. The UI shows them apart ("من المزوّد" / "تقدير"), and caps count
the sum either way.

### Independent evaluation

Criteria are generated by the manager before any work runs, and their FNV hash is
stored, so a later change to the criteria is visible. After the merge, an agent
that is neither the reviewer nor the manager, and whose model differs from the
reviewer's, scores the final report against those frozen criteria. If no such
agent exists, the run says so instead of faking an evaluation.

### Export and key safety

`exportRun(id, 'json' | 'md')` builds the file in memory, redacts before writing
(known key values, `AIza…`, `sk-or-v1-…`, `key=` query params, `Bearer …`), then
refuses to download if a key pattern still matches. Exports never include the
key store; only the run. The same redaction is available as
`Hub.orchestrator.redact`.

### Error recovery

Retries cover 429, 5xx, timeouts and network errors: two retries with exponential
backoff plus jitter, honouring `Retry-After` when the provider sends it (capped at
15s). Retries count against the request cap and the consecutive-failure counter,
so a provider that keeps failing still stops the run with the count that tripped it.

### Caps

Unchanged from the first engine: agents 1–5, review rounds 0–3, requests 3–40,
tokens per reply 200–4000, tokens per task 500–20000, request timeout 5–120s,
consecutive failures 1–5.
