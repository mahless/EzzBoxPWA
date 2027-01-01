# تقرير التدقيق الشامل (AUDIT.md)

> **نطاق المرحلة:** المرحلة الثانية (فحص وتدقيق فقط) — **لم يتم تعديل أي سطر في كود التطبيق أو Apps Script أو البيانات أو النشر.**
> **دليل الفحص:** تم فحص جميع ملفات الواجهة والخلفية (`backend/Code.gs`) وإعدادات `android/` و `package-lock.json` (فحص `npm audit` للقراءة فقط). لم يتم الاتصال برابط Apps Script الإنتاجي.

---

## ملخص تنفيذي حسب الأولوية

| الأولوية | المعنى | العدد |
|---|---|---|
| **P0** | خطر مباشر على الأموال أو البيانات أو الأمان | **12** |
| **P1** | خلل وظيفي أو أمني مهم | **15** |
| **P2** | تحسين مهم للأداء أو تجربة الاستخدام أو جاهزية PWA | **13** |
| **P3** | تحسين اختياري / تنظيف كود | **5** |

---

## 1. تدقيق الأمان والصلاحيات (الأولوية القصوى)

| البند | الحالة | الدليل | الملف والسطر | الأولوية | المخاطر | الحل المقترح |
|---|---|---|---|---|---|---|
| انعدام المصادقة (No Session Token) في Backend | معطوب (مؤكد) | `doPost` ينفّذ جميع أوامر القراءة والتعديل دون أي توكن أو كلمة مرور بعد الدخول | `backend/Code.gs:18-88, 120-146` | **P0** | أي شخص يعرف الرابط يستطيع قراءة كل العملاء والأرصدة أو حذف/تعديل/تصفير كل البيانات | إصدار توكن جلسة آمن وموقّع (أو مخزن في `CacheService`/`PropertiesService` بصلاحية زمنية) عند `login` والتحقق منه في كل طلب `doPost` (عدا `login`) |
| انعدام التحقق من الدور (Role Authorization) في Backend | معطوب (مؤكد) | لا يوجد أي فحص أن المستدعي `leader` في `addCustomer`, `topUpDebt`, `settle`, `expense`, `addCash`, `resetDaily`, `updateCustomerCollectors`, `deleteCustomer`, `fullSettlement`, `updateCustomerDebt`, `addDeadIncome`, `addDeadExpense`, `addDeadCase` | `backend/Code.gs:120-146, 318-659, 782-821` | **P0** | يمكن لأي محصل تنفيذ عمليات المدير مباشرة عبر API أو تزوير `userId` (بما فيها تجاوز قيد منشئ العملية في `undoTransaction` سطر 690) | اشتقاق `userId` و `role` حصريًا من التوكن الموثق في السيرفر (تجاهل `params.userId`/`leaderId` من العميل)، وتطبيق جدول صلاحيات صريح لكل action |
| تسريب كلمات المرور الفاشلة في ورقة `Transactions` | معطوب (مؤكد) | `logTransaction(..., \`Login Fail: Input="${id}" Extracted="${trimId}" Pass="${trimPass}"\`)` | `backend/Code.gs:183` | **P0** | تُحفظ كلمات المرور الخاطئة كنص واضح وتُرسل لكل المستخدمين في آخر 151 حركة عبر `getData` وتظهر في `ActivityLog`! | إزالة `Pass=` فورًا من السجل، وعزل أخطاء الدخول في سجل خاص غير مرسل للمستخدمين |
| رابط Apps Script الإنتاجي منشور داخل مستودع عام | معطوب (مؤكد) | الرابط الإنتاجي `https://script.google.com/macros/s/AKfycbx...` مكتوب نصيًا في `debug_api.js` | `debug_api.js:8` | **P0** | مع غياب المصادقة في `doPost`، الرابط المكشوف يعرّض بيانات وأموال التطبيق للوصول العام الكامل | حذف `debug_api.js` من المستودع والتاريخ (إن لزم)، وتدوير نشر Apps Script جديد بعد تفعيل المصادقة (بموافقتك وفي مرحلة مخصصة) |
| كلمات مرور نص واضح (Plaintext) + PIN من 4 أرقام بلا حد محاولات | معطوب (مؤكد) | المقارنة `sheetPass === trimPass` نصًا واضحًا، و `maxLength={4}` في الواجهة، دون lockout/rate limit | `backend/Code.gs:167-170`, `pages/Login.tsx:68-75` | **P0** | تخمين أي حساب سهل (10,000 احتمال فقط) وانكشاف الكلمات لمن يرى Google Sheet | تجزئة كلمات المرور (Hash بـ SHA-256 + Salt عبر `Utilities.computeDigest`)، وفرض حد محاولات دخول مؤقت عبر `CacheService` (مع إبقاء التوافق أثناء الترحيل بموافقتك) |
| الثقة في `localStorage` لتحديد الدور | معطوب (مؤكد) | تحميل `debtflow_user` دون تحقق من السيرفر | `context/AuthContext.tsx:14-35` | **P1** | تعديل `role` يدويًا في أدوات المطور يفتح واجهة المدير بالكامل | التحقق من الجلسة مع السيرفر عند بدء التطبيق، وحفظ التوكن بأمان وتصفير الجلسة عند رفض السيرفر (`401`) |
| ثغرات في الاعتماديات (`npm audit`) | يحتاج تحسينًا (مؤكد) | `npm audit` أظهر **16 ثغرة**: 4 حرجة (`@capacitor/android`, `vite`, `tar`, `cross-spawn`)، 8 عالية (منها `dompurify` عبر `jspdf` غير المستخدم، `rollup`, `source-map-js`, `minimatch`, `picomatch`, `@xmldom/xmldom`, `@capacitor/cli`) | `package.json`, `package-lock.json` | **P1** | مخاطر أمنية في أدوات البناء وملحقات Capacitor/PDF غير المستخدمة | إزالة المكتبات غير المستخدمة (`jspdf`, `html2canvas`, `html-to-image`, `@capacitor/browser`) وترقية `vite` وباقي الاعتماديات بعد الموافقة |
| حقن معادلات Google Sheets (Formula Injection) | احتمال يحتاج اختبارًا | أسماء العملاء والملاحظات تُكتب مباشرة بـ `appendRow`/`setValue` دون حماية البادئة (`=`, `+`, `-`, `@`) | `backend/Code.gs:328, 504, 512, 545, 619, 634, 655` | **P1** | إدخال قيمة تبدأ بـ `=` قد ينفّذ معادلة داخل Google Sheets | تعقيم النصوص التي تبدأ بأحرف المعادلات (`=`, `+`, `-`, `@`, `\t`, `\r`) بإضافة `'` عند الحاجة (بينما `utils/excelExport.ts` آمن لأنه يستخدم `inlineStr` مع `escapeXml`) |
| كشف `GEMINI_API_KEY` إن وُجد في البيئة | موجود ويحتاج تحسينًا | `vite.config.ts` يدرج `GEMINI_API_KEY` في حزمة المتصفح رغم عدم استخدامه أصلًا | `vite.config.ts:14-17` | **P2** | لو وُضع مفتاح في `.env` سيُضمّن داخل JavaScript العام | حذف أسطر `define` غير المستخدمة |
| رسالة خطأ تسجيل الدخول تكشف الكود المستخرج | موجود ويحتاج تحسينًا | `Invalid Credentials (ID: ${trimId})` | `backend/Code.gs:184` | **P2** | مساعدة غير لازمة أثناء التخمين | توحيد الرسالة إلى `"بيانات الدخول غير صحيحة"` |

> **ملاحظة أمنية حول `utils/excelExport.ts`:** تم التحقق من أنه يهرب محارف XML (`escapeXml`) ويكتب النصوص كـ `inlineStr` وليس صيغًا، وهو آمن من حقن معادلات Excel.

---

## 2. تدقيق العمليات المالية وسلامة البيانات (الأولوية القصوى)

| البند | الحالة | الدليل | الملف والسطر | الأولوية | المخاطر | الحل المقترح |
|---|---|---|---|---|---|---|
| سباق تنفيذ مكرر (Race Condition) حول فحص `requestId` | معطوب (مؤكد) | فحص `CacheService` و `findTransactionById` يتم **خارج** `LockService.getScriptLock()` | `backend/Code.gs:27-47` مقارنةً بـ `58-78` | **P0** | طلبان متزامنان بنفس `requestId` يعبران الفحص معًا ثم يُنفذان بالتتابع فتتضاعف العملية المالية! | نقل فحص `requestId` (الكاش + الورقة) **داخل** كتلة `LockService` قبل تنفيذ أي عملية |
| عدم توافق تقريب الكسور بين الواجهة والسيرفر | معطوب (مؤكد) | الواجهة تستخدم `Math.ceil(originalAmount)` و `Math.ceil(ceiledAmount * interestRate)`، بينما السيرفر يحسب `originalAmount + (originalAmount * interestRate)` بدون تقريب! | `context/DataContext.tsx:286-288, 338-340` مقابل `backend/Code.gs:320-322, 346-347, 800-801` | **P0** | مثال: `1005 × 12.5%`: الواجهة تعرض `1131` والسيرفر يخزن `1130.625` — فرق فعلي في `MarketDebt` ورصيد العميل! | توحيد قاعدة الحساب والتقريب بين الواجهة والسيرفر (بعد تأكيدك للقاعدة المحاسبية المعتمدة: جبر الكسور لأعلى `Math.ceil` أم الاحتفاظ بالكسور) |
| غياب التحقق من صحة المبالغ والنسب في Backend | معطوب (مؤكد) | لا يوجد تحقق `amount > 0 && isFinite(amount)` في `addCustomer`, `topUpDebt`, `collect`, `fullSettlement`, `settle`, `expense`, `addCash`, `addDeadIncome`, `addDeadExpense`؛ ولا تحقق `amount <= curWall` في `settle` ولا `amount <= deadBalance` في `addDeadExpense` ولا `interestRate >= 0` | `backend/Code.gs:318-515, 604-659` | **P0** | مبلغ سالب أو `NaN` أو نص غير صالح يقلب اتجاه العملية المالية أو يفسد `CashBalance` / `MarketDebt` / `DeadBalance` بـ `NaN` | دالة تحقق موحدة بالسيرفر ترفض القيم غير الرقمية/السالبة/الصفرية وتتحقق من حدود التوريد والرصيد قبل أي كتابة |
| خطر القسمة على صفر و `NaN` في تعديل المديونية | معطوب (مؤكد) | السماح بـ `newOriginal >= 0` (يقبل `0`) ثم لاحقًا `(oldTotal / oldOriginal) - 1` ينتج `NaN`/`Infinity`! | `backend/Code.gs:794, 800-801` | **P0** | إفساد دائم لرصيد العميل و `CashBalance` و `MarketDebt` | اشتراط `newOriginal > 0` و `oldOriginal > 0` في السيرفر والواجهة |
| طابور `temp_sync_action` التلقائي وحجب الإلغاء عند الخطأ | معطوب (مؤكد) | يُحفظ الطلب في `localStorage` ويُعاد إرساله تلقائيًا عند فتح التطبيق دون تأكيد، ولا يُحذف عند فشل منطقي (Error)، كما يُعاد تنفيذه حتى لو سجّل مستخدم آخر دخوله! | `context/DataContext.tsx:218, 267, 332, 385, 434, 485, 528, 540-560, 641` | **P0** | تنفيذ عمليات مالية قديمة/فاشلة بالخلفية عند إعادة الفتح، أو باسم مستخدم مختلف، ومخالفة صريحة لمتطلب "عدم إنشاء طابور عمليات مؤجلة/مزامنة تلقائية" | إزالة الإعادة التلقائية من `localStorage` واستبدالها بحماية واضحة ضد انقطاع الإنترنت وإلغاء الإرسال مع الاحتفاظ بمدخلات النموذج ومنع التكرار بالـ `requestId` داخل القفل |
| `handleResetDaily` يفسد حالة الأرشيف (`done`/`settled`) | معطوب (مؤكد) | يغيّر حالة **كل** الصفوف في `Customers` إلى `'pending'` حتى العملاء ذوي المديونية `0` | `backend/Code.gs:517-536` | **P0** | عودة العملاء المسددين والأرشيف إلى قائمة النشطين، وتصفير العمود 6 في `Users` دون اتساق | تحديث العملاء ذوي `totalDebt > 0` فقط (إن وُجدت حاجة فعلية لميزة بدء اليوم أصلًا) |
| حذف عميل يدمّر السجل ويُفسد `monthlyCollected` وخطر حذف جزئي | معطوب (مؤكد) | `handleDeleteCustomer` يمسح كل حركات العميل صفًا بصف (`deleteRow` داخل حلقة) دون التحقق من `totalDebt <= 0`؛ وبما أن `monthlyCollected` يُحسب من `Transactions`، تتناقص إحصائية الشهر فور حذف عميل سدد هذا الشهر! | `backend/Code.gs:568-601` | **P0** | انخفاض مفاجئ في إجمالي تحصيل المحصل للشهر الحالي، وفقدان أثر التدقيق، واحتمال تجاوز مهلة التنفيذ على الشيتات الكبيرة | مناقشة خيار الأرشفة بدل الحذف الفعلي للحركات، والتحقق من `totalDebt <= 0`، وعدم المساس بحركات التحصيل الشهرية |
| أخطاء متعددة في التراجع عن العملية (`handleUndoTransaction`) | معطوب (مؤكد) | (1) أي `update_name` بعد التحصيل يصبح آخر صف فيمنع التراجع. (2) لا يعالج خصم سالب في `full_settlement` (`/Disc: ([\d.]+)/`). (3) إذا لم يجد `Orig:` في `topup` يستخدم `0` بصمت. (4) يرفض تراجع المدير عن تحصيل محصل رغم ظهور الزر للمدير. (5) لا يتحقق من ألا يصبح `walletBalance` سالبًا بعد توريد المحصل. (6) يعتمد على `CacheService` فقط لمنع تكرار `undo` لأن صف الحركة يُحذف ولا يُسجّل | `backend/Code.gs:661-780` | **P0** | فشل التراجع أو أرصدة سالبة/خاطئة عند التراجع بعد تعديل اسم أو بعد توريد النقدية | تخطي الحركات الإدارية (`update_name`/`sys_error`) عند البحث عن آخر حركة مالية، تصحيح تحليل الأرقام السالبة/المفقودة، السماح للمدير بالتراجع (بموافقتك على السياسة)، ومنع تكرار `undo` داخل القفل |
| `recalibrateStats` يتجاهل `full_settlement` ومنطقة القاهرة | موجود ويحتاج تحسينًا (مؤكد) | يفحص `row[1] === 'collection'` فقط و `new Date()` دون `Africa/Cairo`، بينما `handleGetData` يحسب الاثنين مع `Africa/Cairo` | `backend/Code.gs:206-208` مقابل `885-903` | **P1** | اختلاف الأرقام بين العمود المخزّن والحساب الفعلي عند تشغيل المعايرة | توحيد منطق الحساب واستخدام دالة مشتركة |
| تباين توقيت القاهرة (DST `GMT+2` مقابل `Africa/Cairo`) وتوافق Safari iOS | موجود ويحتاج تحسينًا (مؤكد) | `getEgyptTime()` يثبّت `"GMT+2"` (يتأخر ساعة في التوقيت الصيفي المصري)، و `formatCairoDate` لا يحول المسافة إلى `T` | `backend/Code.gs:366-368`, `utils/dateUtils.ts:25-29, 53-70` | **P1** | ظهور `Invalid Date` على iOS Safari أو انحراف ساعة/يوم عند حدود منتصف الليل وبداية الشهر | استخدام منطقة `Africa/Cairo` في الطرفين وتمرير صيغة ISO واضحة مع offset (أو تحليل آمن للمكونات في `dateUtils.ts`) |
| `addDeadIncome`/`addDeadExpense` يعدلان `CashBalance` الرئيسة | احتمال يحتاج تأكيدًا | يضيف/يخصم من `DeadBalance` و `CashBalance` معًا، ولا يفحص الرصيد المتبقي في السيرفر | `backend/Code.gs:604-659` | **P1** | إذا كان صندوق حالات الوفاة يفترض أن يكون مستقلًا محاسبيًا فهذا يخلط الخزينة الرئيسية به | تأكيد القاعدة المحاسبية المطلوبة منك؛ وإضافة فحص الرصيد في السيرفر |
| تحديث متفائل خاطئ عند `fullSettlement` وغياب `requestId` ثابت عند إعادة المحاولة | موجود ويحتاج تحسينًا (مؤكد) | `DataContext.tsx:397` يضيف دائمًا إلى `cashBalance` حتى للمحصل؛ وبعض الدوال تنشئ `'temp_' + Date.now()` جديدًا لكل محاولة دون حفظ `requestId` لنفس فتح النموذج | `context/DataContext.tsx:135, 162, 190, 295, 397, 682, 706, 741` | **P1** | وميض رصيد خاطئ قبل إعادة التحميل؛ احتمال تكرار العملية عند إعادة الضغط بعد خطأ شبكة | توليد `requestId` لكل عملية/نموذج مرة واحدة عند الفتح حتى نجاحها، ومطابقة التحديث المتفائل مع منطق السيرفر |
| `findTransactionById` و `findDeadActionById` تفحص آخر 200/100 صف فقط | موجود ويحتاج تحسينًا (مؤكد) | قد تُفوت عمليات مكررة قديمة بعد انتهاء الكاش (1 ساعة) إذا أضيف أكثر من 200 حركة | `backend/Code.gs:96, 111` | **P2** | حماية ناقصة ضد التكرار في أيام الضغط العالي | توسيع نطاق الفحص أو استخدام `TextFinder` داخل القفل |
| `handleGetYearExpenses` يتوقف مبكرًا بفرض الترتيب ويقتطع عند 200 | موجود ويحتاج تحسينًا (مؤكد) | `break` عند سنة أقدم رغم أن الكود نفسه في `handleGetData:216` يشير أن الصفوف قد لا تكون مرتبة، ويستخدم سنة السيرفر لا القاهرة | `backend/Code.gs:1105-1142` | **P1** | إخفاء مصروفات حقيقية من السنة الحالية بصمت | إزالة `break` المبكر (أو الفحص الكامل)، واستخدام `Africa/Cairo`، وتنبيه المستخدم إن وُجد اقتطاع |
| `handleGetData` يستخدم `Date` غير محمية في `Dead_actions` وترتيب مدمج | موجود ويحتاج تحسينًا | `new Date(b.date) - new Date(a.date)` قد يعطي `NaN` على نصوص غير قياسية | `backend/Code.gs:275` | **P2** | ترتيب غير مستقر في سجل العمليات | استخدام دالة parsing موحدة لتواريخ `Africa/Cairo` |

---

## 3. تدقيق الواجهة والوظائف

| البند | الحالة | الدليل | الملف والسطر | الأولوية | المخاطر | الحل المقترح |
|---|---|---|---|---|---|---|
| عمليات بدون `try/catch` في الواجهة | معطوب (مؤكد) | `handleReceive` (يبقي `activeHandoverId` يدور للأبد عند الخطأ)، `handleAddExpense`, `handleAddCustomer`, `handleResetDay`, `handleTopUp`, `handleFullSettlementAction`, `handleUpdateNameAction`, `handleUpdateCollectorsAction`, `handleDeleteAction`, `handleUpdateName` | `pages/LeaderDashboard.tsx:86-143`, `pages/AllCustomers.tsx:95-156`, `pages/CollectorDashboard.tsx:107-121` | **P1** | فشل صامت دون رسالة خطأ واضحة للمستخدم وجمود مؤشر التحميل | إضافة `try/catch/finally` موحد يعرض `showError` ويحافظ على مدخلات النموذج |
| استخدام `alert()` المتصفح الأصلي | موجود ويحتاج تحسينًا (مؤكد) | `alert(t('collectFailed'))` و `alert(...)` في التقارير | `pages/AllCustomers.tsx:90`, `pages/ReportsPage.tsx:46, 50` | **P1** | تجربة غير احترافية وغير متسقة مع `GlobalModal` | استبدالها بـ `showError` |
| تصنيف خاطئ لحركات العملاء في التفاصيل وفي `ActivityLog` | معطوب (مؤكد) | `CollectorDashboard:357` يعرض كل غير `collection` كـ "زيادة دين"؛ `AllCustomers:530-533` يعرض `full_settlement` و `update_name` كـ "تحصيل"؛ `ActivityLog:23-49` لا يعرف `dead_income`/`dead_expense` ويعرضها `"Transaction"`، ويعرض `sys_error` أيضًا! | `pages/CollectorDashboard.tsx:357`, `pages/AllCustomers.tsx:530-533`, `components/ActivityLog.tsx:23-49, 71` | **P1** | تضليل المستخدم عند مراجعة سجل العميل أو العمليات | توحيد دالة عرض أنواع الحركات في ملف مشترك يغطي كل الأنواع ويخفي `sys_error` |
| مفاتيح ترجمة ناقصة ونصوص إنجليزية داخل واجهة عربية | موجود ويحتاج تحسينًا (مؤكد) | `t('month')`, `t('year')`, `t('paidCustomers')`, `t('unpaidCustomers')` غير موجودة في `translations.ts`؛ نصوص `'No paid customers'`, `'All customers paid!'`, `'Please select at least one.'`, `'General'` | `pages/ReportsPage.tsx:77, 89, 137, 147, 154, 164`, `components/UI.tsx:143`, `pages/CollectorDashboard.tsx:236` | **P1** | واجهة مختلطة عربي/إنجليزي | إكمال جميع المفاتيح في `translations.ts` وتعريب كافة النصوص |
| عدم تفعيل `onResetDay` و `addDeadCase` | ناقص / كود غير موصول (مؤكد) | `Layout.tsx` يتقبل `onResetDay` ولا يعرض زرًا له؛ `DeadCasesPage.tsx` يعرّف `handleAddCase` ولا يعرض زرًا ولا جدول `deadCases` | `components/Layout.tsx:19`, `pages/LeaderDashboard.tsx:163`, `pages/DeadCasesPage.tsx:27-73, 14` | **P2** | وظائف مكتوبة لكن غير مستخدمة (إرباك في الصيانة) | تأكيد هل تريد تفعيلها أم إخفاءها/تركها خارج النطاق |
| قيمة الفائدة الافتراضية `10%` غير مطابقة للراديو (`12.5%`, `25%`) | موجود ويحتاج تحسينًا (مؤكد) | `useState(0.1)` / `'10'` مع خيارات `0.125` و `0.25` فقط؛ وعرض `NaN` في `previewTotal` عند مسح الحقل | `pages/LeaderDashboard.tsx:68-69, 146, 399`, `pages/AllCustomers.tsx:34-35, 428, 451` | **P2** | إدخال نسبة خطأ غير مقصودة أو رؤية `NaN` | معالجة `NaN` وتأكيد النسبة الافتراضية معك |
| تهيئة `selectedCollector` في التقارير قد تبقى فارغة | موجود ويحتاج تحسينًا (مؤكد) | إذا فُتحت `ReportsPage` قبل اكتمال تحميل `users` يبقى `selectedCollector = ''`؛ والسنوات ثابتة `2026..2030` | `pages/ReportsPage.tsx:26-28, 95` | **P2** | فشل توليد التقرير أو محدودية السنوات مستقبلًا | مزامنة الاختيار عبر `useEffect` وتوليد السنوات ديناميكيًا |
| خاصية `customer.area` غير معرفة في `types.ts` | معطوب (خطأ TypeScript مؤكد) | `CollectorDashboard.tsx:236` يقرأ `customer.area` غير الموجود في `Customer` | `pages/CollectorDashboard.tsx:236`, `types.ts:13-22` | **P2** | فشل فحص `tsc --noEmit` وعرض `"General"` دائمًا | إزالة السطر أو استبداله ببيان موجود (مع موافقتك) |
| مشاكل Mobile / Accessibility / HTML | موجود ويحتاج تحسينًا (مؤكد) | `lang="en"` في `index.html`؛ `user-scalable=no`؛ `user-select: none` على كامل `body`؛ `position: fixed` على `body` (يربك لوحة المفاتيح على iOS)؛ غياب `inputMode="decimal"` لحقول المبالغ؛ `div` بدل `button` في `MultiSelect`؛ غياب `<form onSubmit>` وزر `X` في `Modal`؛ `dir="ltr"` على سطر الفوتر العربي | `index.html:2, 7, 53, 56`, `index.css:13`, `components/UI.tsx:129, 200`, `components/Layout.tsx:135` | **P2** | تجربة أضعف على iOS/Android وصعوبة نسخ المبالغ والأسماء وإمكانية الوصول | تصحيحها في مرحلة PWA و UX المعتمدة |
| منع الحفظ دون اتصال | معطوب (مؤكد) | لا يتم فحص الاتصال أو منع أزرار الحفظ عند انقطاع الإنترنت | `context/DataContext.tsx` والصفحات | **P1** | محاولة تنفيذ عمليات مالية دون اتصال وتفعيل `temp_sync_action` | شريط حالة انقطاع/عودة اتصال واضح + تعطيل عمليات الحفظ/الإضافة/التعديل/الحذف مع التحقق الفعلي عند الإرسال |
| عناصر PWA مفقودة بالكامل | ناقص (مؤكد) | لا يوجد `manifest`, Service Worker, أيقونات PNG/Maskable, `theme-color`, Apple meta tags, زر تثبيت Android, دليل iOS, رقم إصدار (`0.0.0`), فحص التحديثات | جذر المشروع و `index.html` و `public/` | **P2** | التطبيق غير قابل للتثبيت كـ PWA حاليًا | تنفيذها في المرحلة الرابعة بعد موافقتك |

---

## 4. تدقيق الاعتماد على APK وبدائل الويب

| الاعتماد الحالي | الاستخدام في الكود | بديل الويب / PWA | اختلاف Android مقابل iOS |
|---|---|---|---|
| `@capacitor/app` (`backButton`) | `App.tsx:28`, `hooks/useBackButton.ts` | History API (`pushState` + `popstate`) + مكدس LIFO + رسالة "اضغط مرة أخرى للخروج" | Android يدعم زر/إيماءة الرجوع كاملةً؛ iOS يدعم سحب الحافة للخلف داخل المتصفح/Standalone |
| `@capacitor/app` (`appStateChange`) | `context/DataContext.tsx:627` | `document.visibilitychange` (موجود بالفعل!) + `focus` / `pageshow` | متوافق جيدًا على النظامين؛ قد يبطئ iOS التحديث في الخلفية |
| `@capacitor/core` (`isNativePlatform`) | `pages/ComprehensiveReport.tsx:7` | غير مطلوب في PWA (مستورد حاليًا كاعتمادية غير معلنة في `package.json`) | لا ينطبق |
| `@capacitor/filesystem` + `@capacitor/share` | `pages/ComprehensiveReport.tsx:8-9, 109-126` | مسار `Blob` + `<a download>` (موجود بالفعل!) + دعم اختياري لـ `navigator.share({ files })` | Android Chrome يحفظ ويشارك بسلاسة؛ iOS Safari 13+ يحفظ في تطبيق "الملفات" أو يفتح Share Sheet |
| `@capacitor/browser` | غير مستخدم | يُزال من الاعتماديات | — |
| `Keyboard` config في `capacitor.config.ts` | غير مثبت فعليًا | `100dvh` + `interactive-widget=resizes-content` + إزالة `position: fixed` عن `body` | iOS يتطلب معالجة خاصة مع الحقول السفلية داخل Modals |
| الطباعة / اختيار الملفات / الاتصال / الإشعارات | غير مستخدمة حاليًا | لا ينطبق | — |

---

## 5. تدقيق الاتصال والأداء والكود

| البند | الحالة | الدليل | الملف والسطر | الأولوية | الحل المقترح |
|---|---|---|---|---|---|
| غياب مهلة زمنية (`AbortController` timeout) على `fetch` | موجود ويحتاج تحسينًا (مؤكد) | `fetch()` بدون timeout | `services/apiService.ts:18-24` | **P1** | إضافة timeout (مثل 15–20 ثانية) لمنع تعليق `LoadingOverlay` للأبد عند ضعف الشبكة |
| تعدد قراءات Sheets داخل عملية كتابة واحدة | موجود ويحتاج تحسينًا (مؤكد) | `handleCollection` و `handleAddCustomer` وغيرها تستدعي `getDataRange` مرات متكررة عبر `updateSetting`, `findRowIndex`, `lookupUserWithRow`, `touchDatabase` | `backend/Code.gs:370-401, 842-852, 928-975, 1015-1039` | **P2** | قراءة الورقة المطلوبة مرة واحدة داخل الطلب أو استخدام مراجع محلية |
| `handleGetData` يقرأ كامل `Transactions` مع كل تحديث | موجود ويحتاج تحسينًا (مؤكد) | السطر 195 يقرأ كل الصفوف لحساب `monthlyCollected`؛ ومع نمو السجل لآلاف الصفوف سيبطئ الفتح والتحديث | `backend/Code.gs:195, 204-219` | **P2** | مراقبة الحجم الآن؛ لاحقًا تخزين كاش شهري في `CacheService` مع إبطاله عند الكتابة |
| اعتماديات ثقيلة غير مستخدمة | موجود ويحتاج تحسينًا (مؤكد) | `html-to-image`, `html2canvas`, `jspdf`, `@capacitor/browser` غير مستخدمة | `package.json:14, 18-20` | **P2** | إزالتها لتقليل حجم المشروع وإغلاق ثغرة `dompurify` |
| ملفات مكررة / غير مستخدمة | موجود ويحتاج تحسينًا (مؤكد) | `logo.jpg` مكرر (185KB × 2) + `logo_base64.txt` (247KB غير مستخدم) + `debug_api.js` + `.aboutApp` و `README.md` غير محدثَين | جذر المشروع | **P3** | تنظيف وحفظ الشعار في `public/icons/` بضغط وأحجام PWA المناسبة |
| إعادة إنشاء دوال `DataContext` عند تغيّر الحالة | موجود ويحتاج تحسينًا (مؤكد) | `useCallback` تعتمد على `systemState` و `transactions` مباشرة بدل `refs`/updaters | `context/DataContext.tsx:128-538` | **P3** | تحسين الاعتماديات لتقليل إعادة الرسم |
| تقسيم `LeaderDashboard` و `AllCustomers` و `CollectorDashboard` | موجود ويحتاج تحسينًا (مؤكد) | تكرار منطق سجل حركات العميل ومودال التحصيل/التفاصيل في ملفين ضخمين (395 و 582 سطرًا) | `pages/AllCustomers.tsx`, `pages/CollectorDashboard.tsx` | **P3** | استخراج مكونات مشتركة بأقل تغيير ممكن |
| لا توجد أخطاء CORS في الآلية نفسها | موجود وسليم (مؤكد) | استخدام `Content-Type: text/plain;charset=utf-8` يتفادى preflight `OPTIONS` مع Google Apps Script | `services/apiService.ts:22` | — | الإبقاء على هذا الأسلوب |
| `navigator.onLine` لا يضمن توفر Backend | موجود ويحتاج تحسينًا (مؤكد) | يعتمد `runPoll` على `navigator.onLine` فقط | `context/DataContext.tsx:594` | **P2** | إضافة فحص ping خفيف (`doGet` أو `pollChanges`) للتأكد من وصول الخلفية فعليًا |
| كود ميت داخل `handleGetData` و `DeadCasesPage` | موجود ويحتاج تحسينًا (مؤكد) | `else if` فارغ في `Code.gs:213-217`؛ `GROUPS` و `addCaseModalOpen` في `DeadCasesPage.tsx` | `backend/Code.gs:213-217`, `pages/DeadCasesPage.tsx:14, 27-73` | **P3** | تنظيفه بعد موافقتك |
| إعداد خط `Cairo` يعتمد على CDN فقط | موجود ويحتاج تحسينًا (مؤكد) | تحميل خارجي دون خط بديل محلي عند انقطاع الإنترنت | `index.html:12-14` | **P3** | تضمين `font-display: swap` وبديل نظام عربي واضح (أو استضافة محلية اختياريًا) |

---

## 6. ما لم يُختبر بعد (يتطلب بيئة اختبار مستقلة)
- تنفيذ فعلي لـ 14 اختبارًا محاسبيًا (إنشاء عميل، سلفة، زيادة، تحصيل كلي/جزئي، تكرار، تزامن، إيداع، مصروف، تعديل، حذف، مطابقة أرصدة وصندوق وإجماليات) — **لم يُنفّذ بعد** لعدم توفر نسخة Google Sheet/Apps Script مستقلة ببيانات اصطناعية.
- بناء `npm run build` وفحص `tsc --noEmit` — لم يتم تشغيل `npm install` داخل المجلد المستنسخ حتى لا يتغير أي شيء دون موافقتك.
- اختبار السلوك على أجهزة Android و iOS فعلية (لوحة المفاتيح، Safe Areas، تثبيت PWA، Share Sheet، زر الرجوع).
- التحقق من مطابقة البيانات الفعلية وإعدادات نشر Apps Script الإنتاجية (Execute as / Access / Timezone).

---

## 7. ترتيب التنفيذ المقترح (بانتظار موافقتك قبل أي تعديل)

1. **المرحلة A (P0 — الأمان وسلامة الأموال):** تفعيل Session Token + Role-based Auth في Backend (بعد ترحيل متوافق)، نقل فحص `requestId` داخل `LockService`، إزالة تسجيل `Pass=` في `Transactions`، حذف `debug_api.js` (مع تدوير نشر جديد لاحقًا)، إضافة تحقق المبالغ والنسب ومنع القسمة على صفر، توحيد قاعدة التقريب، إصلاح `handleResetDaily` و `handleUndoTransaction`، إزالة طابور `temp_sync_action` التلقائي.
2. **المرحلة B (P1 — الإصلاحات الوظيفية):** معالجة `try/catch` وإزالة `alert()`، توحيد عرض أنواع الحركات والترجمة العربية الناقصة، إصلاح توقيت `Africa/Cairo` وتوافق Safari، إضافة timeout للـ `fetch`، تعطيل الحفظ دون اتصال، تنظيف الاعتماديات غير المستخدمة وترقية الحزم المصابة بثغرات حرجة.
3. **المرحلة C (متطلبات PWA):** `manifest.webmanifest`، أيقونات PNG/Maskable بأحجام متعددة، Service Worker للملفات الثابتة فقط (بدون أي تخزين مؤقت لردود API أو بيانات العملاء!)، شريط انقطاع/عودة اتصال، إشعار التحديث وزر "حدّث الآن" وفحص دوري كل 30 دقيقة، رقم الإصدار، زر تثبيت Android وإرشادات iOS، بديل زر الرجوع بـ History API.
4. **المرحلة D (تجربة الاستخدام والتصميم):** تطبيق التصميم الذي توافق عليه (RTL كامل، Safe Areas، ارتفاع أزرار >= 48px، `inputMode` مناسب، تحسين لوحة المفاتيح والوصول).
5. **المرحلة E (الاختبارات المحاسبية الـ 14 والمطابقة النهائية وتقرير `PROJECT.md`).**
