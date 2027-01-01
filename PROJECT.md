# الصنـدوق (PWA) — دليل المشروع وسجل التعديلات

## النظرة العامة
- **الواجهة:** React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + `vite-plugin-pwa` (RTL عربي بالكامل، مشروع واحد نظيف في الجذر `/`).
- **الخادم:** Google Apps Script (`backend/Code.gs`, v2.0 Hardened) مع Google Sheets (6 أوراق ظاهرة: `Users`, `Customers`, `Transactions`, `Settings`, `Dead`, `Dead_actions` + ورقة مخفية `_Idempotency`).
- **الإعداد المحلي:** ملف `.env.local` (مستثنى من Git) يحتوي `VITE_APP_SCRIPT_URL`.
- **النشر المستهدف:** Vercel (عبر `vercel.json` المزوّد برؤوس الأمان والتخزين المؤقت الصحيح، و`.env.example`).

## القواعد المحاسبية والأمنية المؤكدة
1. **الأعداد الصحيحة فقط:** أي كسر عشري موجب يُرفع للأعلى عبر `ceilMoney()` مع حماية أخطاء IEEE-754.
2. **نسب الفائدة الافتراضية:** `12.5%` و`25%` مع إمكانية الإدخال اليدوي.
3. **الأمان والجلسات:**
   - كلمات مرور مجزأة بصيغة مضغوطة `s2$` (Base64URL SHA-256 + Salt، **58 حرفًا** بنفس القوة التشفيرية الكاملة 256-bit) مع ترقية تلقائية عند الدخول من كلمات المرور النصية وصيغة `sha256$` القديمة.
   - ضبط عمود `Password` تلقائيًا في `setup()` على `CLIP` وعرض `115px`.
   - حد محاولات الدخول: **5 محاولات خاطئة / 5 دقائق لكل رقم مستخدم** (مُترك بدون تعديل بناءً على طلب صاحب المشروع).
   - توكن جلسة لمدة 12 ساعة يُبطل فورًا على الخادم عند تسجيل الخروج، وجميع الـ 21 عملية محمية تفرض المصادقة والصلاحيات (RBAC) على الخادم.
   - لا يوجد أي حقن HTML خام أو `eval` في الواجهة، ويتم تعقيم جميع النصوص المكتوبة في Google Sheets ضد حقن المعادلات (`sanitizeCellText`).
4. **منع التكرار والمعرّفات المتسلسلة (≤ 12 حرفًا):**
   - العميل `C-0001`، العملية `T-YYMM-0001`، صف الفائض `T-YYMM-0001S` (مع دعم التراجع عن `_surplus` القديم)، حالة الوفاة `D-0001`، حركة الوفاة `DA-YYMM-0001`.
   - حفظ `requestId` الداخلي (11 حرفًا Crockford Base32) في `CacheService` + ورقة `_Idempotency` المخفية داخل `LockService` لمنع التكرار الدائم حتى بعد انتهاء مهلة 6 ساعات.
   - تنبيه مرئي وتأكيد إضافي للمحصل والمدير عند تسجيل تحصيل مطابق لنفس العميل والمبلغ خلال **دقيقتين** (`utils/duplicateGuard.ts`).
   - إرسال `expectedTxId` عند التراجع + قفل فوري متزامن (`inFlightRef`) في الواجهة لمنع الضغط المزدوج وتعارض التزامن.
5. **سياسة منع السالب والتراجع:** لا يُسمح بأن يصبح `CashBalance` أو `TotalDebt` أو `WalletBalance` أو `DeadBalance` سالبًا؛ كل مستخدم يتراجع عن عملياته فقط مع تراجع ذري لصف التحصيل والفائض معًا.
6. **توحيد توقيت القاهرة (DST-Safe):** جميع عمليات تحليل وعرض التواريخ في الواجهة والخادم تعتمد توقيت `Africa/Cairo` (مع التوقيت الصيفي) دون الاعتماد على المنطقة الزمنية للجهاز.
7. **PWA:** أيقونات PNG حقيقية (`192`, `512`, `maskable`, `apple-touch-icon`)، Service Worker مع `NetworkOnly` صارم لروابط Google Apps Script، إشعار تحديث (`registerType: 'prompt'`)، وزر تثبيت.

## سجل التعديلات (Changelog)

### 2027-01-01 — تسريع التقرير الشامل ومنع عرض بيانات ناقصة أثناء التحميل
- **كاش الخادم المرتبط بالإصدار (`backend/Code.gs`):**
  - تخزين خريطة مضغوطة لآخر دفعتين فقط لكل عميل داخل `CacheService` تحت المفتاح `comp_last2_v_<version>` (بحد أقصى 90KB) مع إعادة `version` في استجابة `getComprehensiveReport`.
  - إبطال الكاش تلقائيًا فور أي عملية كتابة عبر `touchDatabaseInCtx()` مع بقاء فلترة الصلاحيات (RBAC) وعزل `fundSummary` للمدير فقط.
- **كاش العميل والجلب المسبق (`utils/comprehensiveReportCache.ts`, `context/DataContext.tsx`, `context/AuthContext.tsx`, `pages/ReportsPage.tsx`, `services/apiService.ts`):**
  - تمرير `dataVersion` من `DataContext` إلى كاش ذاكرة العميل المرتبط بالإصدار + توحيد الطلبات المتزامنة (shared in-flight Promise) لتجنّب تكرار الطلب.
  - بدء جلب صامت في الخلفية عند فتح صفحة التقارير (`ReportsPage`) ليفتح التقرير الشامل فورًا (`0ms`) عند الضغط عليه، مع مسح الكاش عند تسجيل الخروج ورفع مهلة القراءة إلى `40s`.
- **تجربة الانتظار الكامل (`pages/ComprehensiveReport.tsx`):**
  - إخفاء عداد العملاء والإجمالي وتعطيل زري `Excel` و`تحديث` أثناء التحميل مع شاشة انتظار واضحة (`جاري تحميل التقرير الشامل كاملًا...`) بدل إظهار أرقام جزئية.
  - إلغاء السقوط الصامت للبيانات المحلية عند الخطأ؛ تظهر شاشة خطأ واضحة بزر **«إعادة المحاولة»** كخيار رئيسي وزر ثانوي يدوي **«عرض نسخة سريعة من البيانات المحلية»** (مع تنبيه كهرماني يوضح عدم توفر القسط قبل الأخير).
- **ملاحظة نشر:** يلزم إعادة نشر `backend/Code.gs` مرة واحدة على Google Apps Script لتفعيل الكاش الجديد ونقطة `getComprehensiveReport`.

### 2027-01-01 — تطوير التقرير الشامل (القسط قبل الأخير + ملخص حالة الصندوق)
- **الخادم (`backend/Code.gs`) والواجهة (`services/apiService.ts`):**
  - إضافة طلب قراءة خفيف `getComprehensiveReport` (مسموح للمدير والمحصل مع فصل صلاحيات صارم) يُستدعى فقط عند فتح التقرير الشامل دون أي تأثير على سرعة فتح التطبيق العادي.
  - مسح سجل `Transactions` مرة واحدة لاستخراج **آخر دفعتين حقيقيتين بدقة 100%** لكل عميل (`collection` و`full_settlement` فقط، مع استبعاد `topup` وصفوف الفائض `surplus` والعمليات الأخرى)، حتى للعملاء القدامى والمشتركين.
  - إرجاع ملخص حالة الصندوق (`fundSummary`) **للمدير فقط** (ويُرجع `null` للمحصل منعًا لتسريب بيانات الخزينة أو عُهد الآخرين): `cashBalance`، `totalRemaining`، `totalFundValue = cashBalance + totalRemaining`، `collectorsWalletTotal`، `deadBalance` (موضّح أنه مضمّن في الكاش)، و`generatedAt`.
- **مولّد Excel (`utils/excelExport.ts`):**
  - دعم قسم ملخص منسّق أسفل صف الإجمالي يفصله **صف فارغ** حتى تبقى معادلة `SUM` نظيفة، مع دمج خلايا العناوين (`<mergeCells>`) وتلوين الأرقام.
- **واجهة التقرير الشامل (`pages/ComprehensiveReport.tsx`):**
  - عرض جميع الأعمدة الـ 6 داخل جدول بتمرير أفقي سلس مع **تثبيت عمود اسم العميل** على الموبايل، بالإضافة لبطاقة **«ملخص حالة الصندوق وقت التقرير»** وتاريخ/وقت الإصدار بتوقيت القاهرة، وزر تحديث، وتصدير Excel كامل بالـ 6 أعمدة والملخص.
  - سقوط آمن وواضح للبيانات المحلية إذا تعذّر الاتصال أو قبل إعادة نشر `backend/Code.gs`.
- **الاختبارات (`tests/backend.test.mjs`):**
  - إضافة اختبار شامل يتحقق من دقة القسط قبل الأخير للعملاء المشتركين، استبعاد `topup`، حسابات `fundSummary`، وعزل صلاحيات المحصل (`19/19` ناجحة).
  - **ملاحظة نشر:** لتفعيل دقة القسط قبل الأخير من السيرفر، يُرجى إعادة نشر `backend/Code.gs` مرة واحدة على Apps Script.

### 2027-01-01 — الفحص النهائي وتثبيت حجم الخط والتحديث التلقائي
- **التحديثات (`hooks/useAppUpdate.ts`, `components/UpdateBanner.tsx`, `App.tsx`):**
  - استمرار فحص التحديثات عند الفتح، وعند العودة للتطبيق (`visibilitychange` + `pageshow` + `focus`)، وعند رجوع الإنترنت (`online`)، وكل 30 دقيقة.
  - إضافة **تحديث تلقائي آمن** عند خمول التطبيق (لا توجد عملية كتابة نشطة ولا نافذة/نموذج مفتوح ولا بيانات غير محفوظة) مع حماية ضد حلقة إعادة التحميل (`sessionStorage`).
  - إظهار شريط يدوي (`UpdateBanner`) بزر **«حدّث الآن»** ورقم الإصدار (`v1.0.0`) كبديل احتياطي إذا فشل/تعذّر التحديث التلقائي أو كان المستخدم داخل عملية/نموذج، مع الحفاظ على جلسة الدخول والبيانات المحفوظة.
- **زر الرجوع (`components/ActivityLog.tsx`, `pages/ReportsPage.tsx`, `pages/DeadCasesPage.tsx`, `pages/ComprehensiveReport.tsx`, `components/PWAInstallButton.tsx`):**
  - حماية جميع الصفحات الفرعية بفحص `[role="alertdialog"]` لضمان أن `GlobalModal` يُغلق دائمًا أولاً قبل أي صفحة خلفه.
  - ربط نافذة تعليمات تثبيت iPhone (`PWAInstallButton`) بزر الرجوع.
- **تثبيت حجم الخط (`index.css`, `android/app/src/main/java/com/debtflow/app/MainActivity.java`):**
  - تثبيت `html` على `font-size: 16px !important` مع `-webkit-text-size-adjust: 100% !important` و`-moz-text-size-adjust: 100% !important` و`text-size-adjust: 100% !important`.
  - استبدال جميع وحدات `rem` لخطوط Tailwind v4 (`--text-xs` حتى `--text-4xl`) بقيم **`px` ثابتة** (تم التحقق من خلو ملف CSS المبني تمامًا من أي `font-size: ...rem`).
  - إضافة `setTextZoom(100)` داخل `MainActivity.java` لتطبيق Android (Capacitor) لتجاهل تغيير حجم خط النظام بالكامل داخل APK.
- **الجوال والأزرار 48px ولوحة المفاتيح (`index.html`, `components/UI.tsx`, `components/Layout.tsx`, `components/UpdateBanner.tsx`, `components/PWAInstallButton.tsx`, `pages/Login.tsx`, `pages/LeaderDashboard.tsx`, `pages/CollectorDashboard.tsx`, `pages/AllCustomers.tsx`, `pages/ComprehensiveReport.tsx`):**
  - إضافة `interactive-widget=resizes-content` في `viewport` لتحسين استجابة الكيبورد على أندرويد.
  - ترقية جميع أزرار الإغلاق والتبويبات والإجراءات (القائمة، النوافذ، كلمة المرور، إغلاق شريط التحديث، تصدير Excel، إعادة المحاولة، عرض كل العملاء، أزرار خيارات/حذف الكروت) إلى **`48px`** كحد أدنى.
- **ملاحظة أداء (`dist/`):**
  - حزمة JS الأساسية `882K` خام (`161K` مضغوطة gzip)، CSS `36K` خام (`7.5K` gzip) بدون أي مكتبة Excel ثقيلة (`utils/excelExport.ts` خالية من الاعتماديات). يمكن مستقبلاً ضغط `assets/logo.jpg` (`185K`) وأيقونات `pwa-512` لتسريع أول تحميل فقط.

### 2026-12-31 — حزمة الأمان والاستقرار والسرعة وتنظيف المشروع
- **الواجهة (`services/apiService.ts`, `context/DataContext.tsx`, `types.ts`):**
  - تمرير `expectedTxId` تلقائيًا في طلب `undoTransaction` لمنع التراجع عن حركة أقدم عند النقر المزدوج أو التزامن من جهازين.
  - إضافة قفل فوري متزامن (`inFlightRef`) حول جميع عمليات الكتابة لمنع التضارب والضغط المزدوج في نفس اللحظة.
  - تمرير `requestId` اختياري عند تعديل اسم العميل (`updateCustomerName`) لمنع تكرار سجل `update_name`.
- **التوقيت (`utils/dateUtils.ts`, `utils/duplicateGuard.ts`):**
  - توحيد تحليل التواريخ بإعادة استخدام `parseCairoTimestampMs()` (يدعم التوقيت الشتوي UTC+2 والصيفي UTC+3 بدقة على أي جهاز أو منطقة زمنية).
  - تعديل استيراد النوع في `duplicateGuard.ts` إلى `import type` لتمكين الاختبار الأصلي عبر `node --test`.
- **الأمان على Vercel (`vercel.json`):**
  - إضافة رؤوس الحماية القياسية: `X-Content-Type-Options: nosniff`، `Referrer-Policy: strict-origin-when-cross-origin`، `Permissions-Policy`.
- **تسريع الخادم (`backend/Code.gs`):**
  - تخزين مؤقت لـ `monthlyMap` داخل `CacheService` (مفهرس بالشهر `monthly_map_YYYY-MM`) مع إبطال تلقائي عند أي كتابة (`touchDatabaseInCtx`) وتحديثه في `recalibrateStats()`.
  - قراءة آخر 400 صف فقط للمدير في `handleGetData` عند توفر كاش الشهر (مع بقاء الحساب دقيقًا 100%).
  - إعادة استخدام `txData` الموجودة بالذاكرة داخل `handleUndoTransaction` لاستعادة آخر دفعة بدل إعادة قراءة كامل ورقة `Transactions` مرة ثانية داخل القفل.
  - تحويل `findRowIndex()` إلى البحث بالعمود الواحد / `TextFinder` (`findRowByExactValue`) لتسريع جميع عمليات الكتابة.
  - **ملاحظة:** تم ترك سياسة قفل الدخول (5 محاولات / 5 دقائق لكل رقم مستخدم) **بدون تعديل** بناءً على طلب صاحب المشروع.
- **الاختبارات (`tests/duplicateGuard.test.mjs`, `tests/backend.test.mjs`):**
  - تحويل اختبار تنبيه التكرار إلى `tests/duplicateGuard.test.mjs` ليعمل تلقائيًا ضمن `npm test` مع تغطية التوقيت الصيفي (DST).
  - إضافة اختبار خادم للتحقق من تخزين وإبطال كاش `monthlyMap` واستعادة آخر دفعة من الذاكرة عند التراجع.
- **تنظيف المشروع والتوثيق:**
  - حذف المجلد المتبقي `ezz-box/` (كان يحتوي نسخة مكررة مطابقة من `.env.local`).
  - حذف ملف القفل المكرر `bun.lock` والاحتفاظ بـ `package-lock.json` فقط.
  - حذف تقارير التدقيق والتخطيط القديمة التي لم تعد تعكس الوضع الحالي: `AUDIT.md`, `PLAN.md`, `FEATURES.md`, `REQUIREMENTS.md`, `PROJECT_OVERVIEW.md`, `.aboutApp`.
  - إعادة كتابة `README.md` وتحديث `PROJECT.md` كمرجع وحيد ودقيق للمشروع.

### التعديلات السابقة التي تم توثيقها هنا
- **كروت الصفحة الرئيسية (`pages/LeaderDashboard.tsx`):** حذف الوصف الفرعي من كرت «الخزينة» وكرت «ديون السوق».
- **القائمة الجانبية (`components/Layout.tsx`):** حذف اسم المحصل/المدير من أسفل كلمة «القائمة» في جميع الواجهات، وحذف أزرار «إضافة عميل» و«مصروف» و«إيداع كاش» من القائمة الجانبية والاكتفاء بأزرار الصفحة الرئيسية.
- **تنبيه تكرار التحصيل (`utils/duplicateGuard.ts`, `pages/CollectorDashboard.tsx`, `pages/AllCustomers.tsx`):** تنبيه مرئي وتأكيد إضافي عند تحصيل نفس المبلغ لنفس العميل خلال دقيقتين (يدعم الدفع الزائد `Surplus`).
- **توحيد المشروع في الجذر (`/`):** إزالة بنية المجلدين (`ezz-box/`) ليصبح مشروعًا واحدًا نظيفًا يكتشفه Vercel كمجلد نشر واحد، وإضافة `min`/`max`/`step` صراحةً في `InputProps` (`components/UI.tsx`).
- **التشفير المضغوط `s2$` والمعرّفات المتسلسلة (≤ 12 حرفًا) و`_Idempotency` الدائم:** منفذة ومُختبَرة حيًا على Google Sheets الاختبارية.

## نتائج التحقق
- **فحص الاعتماديات (`npm audit`):** 0 ثغرات حرجة، 0 عالية (5 متوسطة فقط داخل أدوات بناء `vite-plugin-pwa` لا تعمل في متصفح المستخدم).
- **اختبارات الوحدة (`npm test`):** `18/18` ناجحة (`tests/backend.test.mjs`, `tests/duplicateGuard.test.mjs`, `tests/moneyUtils.test.mjs`).
- **الاختبار الحي السابق على `Code.gs` (قبل تحسين الكاش):** جميع اختبارات الصلاحيات، التشفير المضغوط، الترقيم المتسلسل، التزامن، منع السالب، الفائض، والمطابقة المالية (`cash=4602, market=348, dead=200, deadSpent=100, colWallet=250, colMonthly=250`) ناجحة بنسبة 100% مع 0 أخطاء كونسول.

> **تنبيه قبل الإنتاج:** لتفعيل تحسينات السرعة الجديدة في `backend/Code.gs` (كاش `monthlyMap`، تقليل القراءات في التراجع و`findRowIndex`)، انسخ النسخة المحدّثة من `backend/Code.gs` إلى Google Apps Script (Deploy → Manage deployments → Edit → New version → Deploy). جميع تعديلات الواجهة لا تحتاج لإعادة نشر السيرفر.

## ما يتبقى عند الإطلاق الفعلي
1. مسح بيانات الاختبار من Google Sheet الاختبارية يدويًا إن أردت بقاءها نظيفة.
2. رفع المشروع مباشرة إلى GitHub (مع التأكد من عدم رفع `.env.local`).
3. ربط Vercel مباشرة بدون حاجة لتحديد `Root Directory`، وإضافة `VITE_APP_SCRIPT_URL` في Environment Variables.
4. لا يتم لمس Google Sheet الإنتاجية إلا بموافقتك الصريحة وبعد أخذ نسخة احتياطية كاملة.
