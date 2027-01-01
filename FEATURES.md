# خريطة وظائف تطبيق الصنـدوق (FEATURES.md)

> **الهدف:** مرجع شامل لجميع الوظائف الظاهرة وغير الظاهرة (بما في ذلك وظائف الخلفية والوظائف المعطلة أو المخفية) لمنع فقدان أي ميزة أثناء التحويل إلى PWA.

---

## جدول الوظائف الشامل

| الشاشة | الوظيفة | المستخدم المسموح | مصدر البيانات | طريقة التنفيذ | الحالة |
|---|---|---|---|---|---|
| تسجيل الدخول (`Login`) | إدخال كود المستخدم (3 أرقام) + كلمة مرور (4 خانات كحد أقصى) مع تحويل الأرقام العربية | الجميع | `Users` | `POST login` → حفظ في `localStorage` | موجود ويعمل مع ثغرات أمنية (انظر `AUDIT.md`) |
| تسجيل الدخول (`Login`) | التحقق التلقائي من جلسة سابقة عند فتح التطبيق | الجميع | `localStorage (debtflow_user)` | قراءة محلية دون تحقق من السيرفر | موجود ويحتاج تحسينًا |
| عام (`App`) | تنبيه انقطاع / عودة الإنترنت | الجميع | أحداث `online`/`offline` بالمتصفح | Modal عبر `GlobalModal` | موجود ويحتاج تحسينًا (لا يمنع الحفظ ولا يتحقق من Backend) |
| عام (`App` / `useBackButton`) | زر الرجوع في Android (إغلاق Modal → القائمة → الشاشة الفرعية → الرئيسية) | الجميع | `@capacitor/app` | `nativeBackButton` + LIFO stack | يعتمد على APK؛ لا يعمل في المتصفح/PWA |
| عام (`DataContext`) | تحميل البيانات الأولي ومزامنة تلقائية كل 7 ثوانٍ | المسجّل | `getData`, `pollChanges` | `POST` + `CacheService (LastUpdate)` | موجود وسليم وظيفيًا (بدون مصادقة) |
| عام (`DataContext`) | استئناف المزامنة عند العودة من الخلفية والسحب للتحديث | المسجّل | `visibilitychange`, `appStateChange`, PullToRefresh | `runPoll` / `loadData(true)` | موجود وسليم وظيفيًا |
| عام (`DataContext`) | استعادة عملية معلقة (`temp_sync_action`) عند إعادة فتح التطبيق | المسجّل | `localStorage` | إعادة إرسال تلقائية عند `init()` | يتعارض مع متطلب عدم إنشاء طابور عمليات مؤجلة/مزامنة تلقائية |
| عام (`Layout`) | القائمة الجانبية (Drawer) + عرض اسم المستخدم + اسم مدير الصندوق | حسب الدور | `AuthContext`, `Settings.ManagerName` | UI React | موجود وسليم |
| عام (`Layout`) | تسجيل الخروج | الجميع | `AuthContext` | مسح `debtflow_user` وتصفير الحالة | موجود وسليم |
| لوحة المدير (`LeaderDashboard`) | عرض رصيد الخزينة وإجمالي ديون السوق | المدير | `Settings (CashBalance, MarketDebt)` | `StatCard` | موجود وسليم (البيانات دون مصادقة) |
| لوحة المدير (`LeaderDashboard`) | عرض قائمة المحصلين وإجمالي الشهر والعهدة الجاهزة للتوريد | المدير | `Users` + حساب ديناميكي من `Transactions` | بطاقات المحصلين | موجود ويحتاج تحسينًا (عدم مطابقة `recalibrateStats`) |
| لوحة المدير (`LeaderDashboard`) | استلام توريد نقدية من محصل (`handover` / `settle`) | المدير | `Users`, `Settings`, `Transactions` | Modal تأكيد → `POST settle` | موجود ويحتاج تحسينًا (بدون تحقق مبلغ أو دور بالسيرفر) |
| لوحة المدير (`LeaderDashboard`) | إضافة مصروف جديد | المدير | `Settings`, `Transactions` | Modal → `POST expense` | موجود ويحتاج تحسينًا (بدون `try/catch` بالواجهة ولا تحقق مبلغ) |
| لوحة المدير (`LeaderDashboard`) | عرض سجل مصروفات السنة الحالية داخل نافذة المصروف | المدير | `Transactions` | `POST getYearExpenses` | موجود ويحتاج تحسينًا (يتوقف مبكرًا + حد 200 صف) |
| لوحة المدير (`LeaderDashboard`) | إضافة كاش للخزينة (`addCash`) | المدير | `Settings`, `Transactions` | Modal → `POST addCash` | موجود ويحتاج تحسينًا (بدون تحقق مبلغ أو دور بالسيرفر) |
| لوحة المدير (`LeaderDashboard`) | إضافة عميل جديد / سلفة جديدة مع نسبة فائدة (12.5% / 25% أو يدوي) وتعيين محصل أو أكثر | المدير | `Customers`, `Settings`, `Transactions` | Modal → `POST addCustomer` | موجود ويحتاج تحسينًا (فرق تقريب `Math.ceil` بين الواجهة والسيرفر) |
| لوحة المدير (`LeaderDashboard` / `Layout`) | بدء يوم جديد (`resetDaily`) | المدير | `Customers`, `Users` | دالة `handleResetDay` + Backend `resetDaily` | **مخفي / غير موصول في القائمة الجانبية** + يمسح حالة الأرشيف `done`/`settled`! |
| كل العملاء (`AllCustomers`) | عرض العملاء النشطين / الأرشيف مع البحث والترتيب (لم يدفع هذا الشهر أولًا) | المدير | `Customers` | Filter/Sort محلي | موجود وسليم |
| كل العملاء (`AllCustomers`) | تحصيل قسط من عميل | المدير | `Customers`, `Settings`, `Transactions` | Modal → `POST collect` | موجود ويحتاج تحسينًا (يستخدم `alert()` + بدون تحقق مبلغ) |
| كل العملاء (`AllCustomers`) | عرض تفاصيل العميل وسجل حركاته الكامل | المدير | محلي + `POST getCustomerTransactions` | Modal (آخر 100 حركة) | موجود ويحتاج تحسينًا (لا يعرض `full_settlement`/`update_name` بشكل صحيح) |
| كل العملاء (`AllCustomers`) | تعديل اسم العميل | المدير | `Customers`, `Transactions` | Modal → `POST updateCustomerName` | موجود ويحتاج تحسينًا (`update_name` يمنع التراجع لاحقًا!) |
| كل العملاء (`AllCustomers`) | تغيير المحصلين المعيّنين للعميل | المدير | `Customers` | MultiSelect → `POST updateCustomerCollectors` | موجود ويحتاج تحسينًا (بدون تحقق دور بالسيرفر) |
| كل العملاء (`AllCustomers`) | زيادة مديونية عميل (`topUpDebt`) | المدير | `Customers`, `Settings`, `Transactions` | Modal → `POST topUpDebt` | موجود ويحتاج تحسينًا (فرق تقريب `Math.ceil` + بدون `try/catch`) |
| كل العملاء (`AllCustomers`) | تسوية كلية / سداد كامل مع خصم (`fullSettlement`) | المدير | `Customers`, `Settings`, `Transactions` | Modal → `POST fullSettlement` | موجود ويحتاج تحسينًا (بدون `try/catch` + فرق تحديث متفائل للمحصل) |
| كل العملاء (`AllCustomers`) | تعديل مديونية العميل (أصل الدين فقط قبل أول دفعة) | المدير | `Customers`, `Settings`, `Transactions` | Modal تأكيد → `POST updateCustomerDebt` | موجود ويحتاج تحسينًا (يسمح بـ `0` مما يسبب قسمة على صفر لاحقًا!) |
| كل العملاء (`AllCustomers`) | التراجع عن آخر عملية (`undo`) من الخيارات أو الأرشيف | المدير (في الواجهة) / منشئ العملية فقط (في السيرفر) | `Customers`, `Users`, `Settings`, `Transactions` | Modal تأكيد → `POST undoTransaction` | **تعارض/خلل**: المدير لا يستطيع التراجع عن تحصيل محصل + أخطاء أخرى |
| كل العملاء (`AllCustomers`) | حذف عميل (يظهر فقط في الأرشيف عند `totalDebt <= 0`) | المدير | `Customers`, `Settings`, `Transactions` | Modal تأكيد → `POST deleteCustomer` | موجود ويحتاج تحسينًا (يمسح سجل الحركات فيُفسد إحصائية التحصيل الشهري!) |
| لوحة المحصل (`CollectorDashboard`) | عرض العهدة الجاهزة للتوريد وإجمالي تحصيل الشهر | المحصل | `Users` + حساب ديناميكي | `StatCard` | موجود وسليم |
| لوحة المحصل (`CollectorDashboard`) | عرض العملاء المعيّنين للمحصل (نشطين / أرشيف) مع البحث والترتيب | المحصل | `Customers` | Filter/Sort محلي | موجود وسليم (يعرض `General` لأن `area` غير موجودة) |
| لوحة المحصل (`CollectorDashboard`) | تحصيل قسط من عميل | المحصل | `Customers`, `Users`, `Settings`, `Transactions` | Modal → `POST collect` | موجود ويحتاج تحسينًا (بدون تحقق مبلغ) |
| لوحة المحصل (`CollectorDashboard`) | عرض تفاصيل العميل وسجل حركاته | المحصل | محلي + `POST getCustomerTransactions` | Modal (آخر 100 حركة) | موجود ويحتاج تحسينًا (تصنيف خاطئ لأنواع الحركات) |
| لوحة المحصل (`CollectorDashboard`) | تعديل اسم العميل | المحصل | `Customers`, `Transactions` | Modal → `POST updateCustomerName` | موجود ويحتاج تحسينًا (بدون `try/catch` + يعطل undo) |
| لوحة المحصل (`CollectorDashboard`) | التراجع عن آخر عملية قام بها المحصل | المحصل | `Customers`, `Users`, `Settings`, `Transactions` | Modal تأكيد → `POST undoTransaction` | موجود ويحتاج تحسينًا (راجع `AUDIT.md`) |
| لوحة المحصل (`CollectorDashboard`) | حذف عميل مسدد من الأرشيف (`totalDebt <= 0`) | المحصل (حسب commit `88c6f8e`) | `Customers`, `Settings`, `Transactions` | Modal تأكيد → `POST deleteCustomer` | موجود — يحتاج تأكيد سياسة الصلاحية + حماية السيرفر |
| سجل العمليات (`ActivityLog`) | عرض آخر ~151 عملية مالية (المدير: الكل؛ المحصل: عملياته فقط) | الجميع (مفلتر بالواجهة فقط!) | `Transactions` + `Dead_actions` | قائمة مرتبة زمنيًا | موجود ويحتاج تحسينًا (يفتقد أيقونات/عناوين حالات الوفاة، ويعرض `sys_error`!) |
| التقارير (`ReportsPage`) | تقرير شهري (دفع / لم يدفع) حسب الشهر والسنة والمحصل | المدير (أي محصل) / المحصل (نفسه فقط بالواجهة) | `Customers`, `Transactions` | `POST getReport` | موجود ويحتاج تحسينًا (مفاتيح ترجمة ناقصة، `alert()`، سنوات ثابتة 2026–2030) |
| التقرير الشامل (`ComprehensiveReport`) | جدول بكل العملاء وآخر قسط وتاريخه والمتبقي وإجمالي المتبقي | الجميع | `Customers` (محلي) | حساب وترتيب محلي | موجود وسليم |
| التقرير الشامل (`ComprehensiveReport`) | تصدير ومشاركة التقرير الشامل بصيغة Excel (`.xlsx` RTL) | الجميع | `Customers` (محلي) | `utils/excelExport.ts` + Capacitor Filesystem/Share أو Blob download | موجود (على الويب يعمل التنزيل عبر Blob؛ المشاركة تحتاج بديل Web Share اختياري) |
| حالات الوفاة (`DeadCasesPage`) | عرض المتبقي والمنصرف وسجل وارد/منصرف حالات الوفاة | الجميع (قراءة) | `Settings`, `Dead_actions` | UI React | موجود وسليم (البيانات غير معزولة للمحصل في السيرفر) |
| حالات الوفاة (`DeadCasesPage`) | إضافة وارد / صرف مبلغ من صندوق حالات الوفاة | المدير فقط (بالواجهة) | `Settings`, `Dead_actions` | Modal → `POST addDeadIncome` / `addDeadExpense` | موجود ويحتاج تحسينًا (بدون تحقق دور أو رصيد بالسيرفر + يعدّل `CashBalance`) |
| حالات الوفاة (`DeadCasesPage`) | إضافة حالة وفاة جديدة (`addDeadCase`) وعرض جدول `Dead` | المدير (غير مكتمل) | `Dead` | Backend + DataContext جاهزان | **ناقص / غير موصول في الواجهة** (كود ميت) |
| الخلفية فقط (`backend/Code.gs`) | `setup()` إنشاء الأوراق والإعدادات الافتراضية | مالك السكربت | Google Sheets | تشغيل يدوي من محرر GAS | موجود ويحتاج تحديثًا (لا ينشئ ورقة `Dead_actions`) |
| الخلفية فقط (`backend/Code.gs`) | `recalibrateStats()` إعادة حساب ديون السوق والتحصيل الشهري | مالك السكربت | `Customers`, `Transactions`, `Users`, `Settings` | تشغيل يدوي من محرر GAS | موجود ويحتوي خللًا (يتجاهل `full_settlement` ومنطقة القاهرة) |
| الخلفية فقط (`backend/Code.gs`) | `doGet(e)` رسالة حالة تشغيل API | عام | — | GET | موجود وسليم |
