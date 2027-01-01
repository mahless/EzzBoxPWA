# نظرة عامة على مشروع الصنـدوق (ezz-box)

> **حالة التقرير:** المرحلة الأولى (استكشاف المشروع وفهمه بالكامل) — **بدون أي تعديل على كود التطبيق أو Apps Script أو البيانات.**
> **الفرع الحالي للتطوير:** `dev/pwa-audit` (مشتق من `main` عند Commit `749adbf` دون أي تعديل على `main`).
> **المستودع:** `https://github.com/mahless/ezz-box.git`

---

## 1. ملخص التطبيق
**الصنـدوق (alsunduq / DebtFlow)** هو تطبيق عربي (RTL) لإدارة السلف والتحصيلات النقدية، يعمل حاليًا كـ **Android APK** عبر **Capacitor 8** مع واجهة **React 19 + TypeScript + Vite + Tailwind CSS v4**، وخلفية **Google Apps Script (`backend/Code.gs`)**، وقاعدة بيانات **Google Sheets**.

---

## 2. التقنيات والاعتماديات الحالية

| الطبقة | التقنية / الإصدار (من `package.json`) | ملاحظات |
|---|---|---|
| الواجهة الأمامية | React `^19.2.3`, ReactDOM `^19.2.3` | SPA بدون مكتبة routing (تبديل views عبر state) |
| اللغة | TypeScript `~5.8.2` | بعض الأخطاء/عدم التطابق النوعي (مفصلة في `AUDIT.md`) |
| البناء | Vite `^6.2.0` (`base: './'`) | يحتوي `define` غير مستخدم لـ `GEMINI_API_KEY` |
| التنسيق | Tailwind CSS `^4.3.3` + `@tailwindcss/postcss` | خط `Cairo` عبر Google Fonts CDN |
| الأيقونات | `lucide-react ^0.562.0` | — |
| السحب للتحديث | `react-simple-pull-to-refresh ^1.3.4` | — |
| تصدير Excel | `utils/excelExport.ts` | مولّد OOXML `.xlsx` محلي **بدون اعتماديات خارجية** يدعم RTL |
| غلاف الموبايل | Capacitor `8.x` (`android`, `app`, `browser`, `cli`, `filesystem`, `share`) | `@capacitor/core` مستورد مباشرة دون إدراجه في `package.json` |
| مكتبات غير مستخدمة | `html-to-image`, `html2canvas`, `jspdf`, `@capacitor/browser` | غير مستوردة في أي ملف كود حاليًا |
| الخلفية | Google Apps Script (`backend/Code.gs` — 1146 سطرًا) | نقطة وصول واحدة `doPost(e)` + `doGet(e)` لفحص التشغيل |
| قاعدة البيانات | Google Sheets (6 أوراق) | `Users`, `Customers`, `Transactions`, `Settings`, `Dead`, `Dead_actions` |
| Hosting المستهدف | Vercel | لم يُعد بعد (يحتاج `manifest` و Service Worker وإعداد env vars) |

---

## 3. هيكل الملفات الكامل

```text
ezz-box/
├── App.tsx                         # نقطة الدخول الرئيسية، ربط Providers، Offline & BackButton
├── index.tsx                       # Mount التطبيق على #root
├── index.html                      # HTML + خط Cairo + CSS أساسي (lang="en" حاليًا!)
├── index.css                       # Tailwind v4 + قفل التمرير العام + .scroll-container
├── types.ts                        # واجهات TypeScript (Role, User, Customer, Transaction, SystemState, DeadCase)
├── translations.ts                 # قاموس النصوص العربية (ar فقط؛ بعض المفاتيح ناقصة)
├── vite.config.ts                  # إعداد Vite
├── tailwind.config.js              # الألوان والخط
├── postcss.config.js               # PostCSS
├── tsconfig.json                   # إعداد TypeScript
├── capacitor.config.ts             # إعداد Capacitor (com.debtflow.app / الصنـدوق)
├── package.json / package-lock.json
├── metadata.json                   # بيانات AI Studio القديمة
├── .aboutApp                       # توثيق قديم غير محدث (يصف mocks و Tailwind CDN)
├── README.md                       # README قالب AI Studio القديم
├── debug_api.js                    # ⚠️ يحتوي رابط Apps Script إنتاجي مكشوف
├── logo_base64.txt                 # ⚠️ ملف غير مستخدم (247KB)
├── assets/logo.jpg                 # شعار التطبيق (935×931 JPEG، 185KB)
├── public/assets/logo.jpg          # نسخة مكررة من الشعار (185KB)
├── backend/
│   └── Code.gs                     # كامل كود Google Apps Script
├── components/
│   ├── Layout.tsx                  # الهيكل العام (Header + Drawer + Main Scroll + Footer)
│   ├── UI.tsx                      # مكونات واجهة (Card, Button, Input, Select, MultiSelect, RadioGroup, Modal, StatCard, LoadingOverlay)
│   ├── ActivityLog.tsx             # شاشة سجل العمليات
│   └── GlobalModal.tsx             # نافذة التنبيهات/التأكيدات العامة
├── context/
│   ├── AuthContext.tsx             # تسجيل الدخول والخروج وحفظ المستخدم في localStorage
│   ├── DataContext.tsx             # إدارة الحالة، Optimistic UI، Polling كل 7 ثوانٍ، temp_sync_action
│   ├── GlobalModalContext.tsx      # إدارة Modals و Toast ("تم")
│   └── LanguageContext.tsx         # فرض العربية و RTL
├── hooks/
│   └── useBackButton.ts            # مكدس LIFO لمعالجة حدث nativeBackButton
├── pages/
│   ├── Login.tsx                   # شاشة تسجيل الدخول
│   ├── LeaderDashboard.tsx         # لوحة المدير + إضافة عميل/مصروف/كاش + استلام التوريدات
│   ├── CollectorDashboard.tsx      # لوحة المحصل + عملاؤه + الأرشيف + التحصيل + تعديل الاسم + التراجع
│   ├── AllCustomers.tsx            # إدارة كل العملاء للمدير (نشطين/أرشيف + زيادة/تسوية/تعديل/حذف)
│   ├── ReportsPage.tsx             # تقرير شهري (دفع/لم يدفع) حسب المحصل
│   ├── ComprehensiveReport.tsx     # التقرير الشامل + تصدير Excel (.xlsx)
│   └── DeadCasesPage.tsx           # صندوق حالات الوفاة (وارد/منصرف/سجل)
├── services/
│   └── apiService.ts               # عميل HTTP للتواصل مع Apps Script عبر POST text/plain
├── utils/
│   ├── dateUtils.ts                # تنسيق ومقارنة التواريخ بتوقيت القاهرة
│   ├── excelExport.ts              # مولّد ملفات XLSX دون مكتبات
│   └── idUtils.ts                  # استخراج كود محصل من 3 أرقام (\b\d{3}\b)
└── android/                        # مشروع Capacitor Android كامل (MainActivity, Manifest, Gradle, Icons, Splash)
```

---

## 4. بنية قاعدة البيانات (Google Sheets)

تم استنتاج الأعمدة من `backend/Code.gs` (`setup()` والعمليات المختلفة):

| الورقة | الأعمدة بالترتيب | الوظيفة |
|---|---|---|
| `Users` | `ID`, `Name`, `Role`, `Password`, `WalletBalance`, `MonthlyCollected` | بيانات المستخدمين، الأدوار (`leader`/`collector`)، كلمات المرور، عهدة المحصل (جاهز للتوريد)، التحصيل الشهري المخزن (أصبح يُحسب ديناميكيًا عند القراءة) |
| `Customers` | `ID`, `Name`, `TotalDebt`, `OriginalAmount`, `CollectorIds`, `Status`, `LastPaymentAmount`, `LastPaymentDate` | العملاء، المديونية المتبقية، أصل السلفة، أكواد المحصلين مفصولة بفواصل، الحالة (`pending`/`done`/`settled`)، آخر دفعة وتاريخها |
| `Transactions` | `ID`, `Type`, `Amount`, `Date`, `UserId`, `CustomerId`, `Description` | سجل كل العمليات المالية والإدارية (`collection`, `handover`, `expense`, `add_cash`, `new_customer`, `topup`, `full_settlement`, `adjustment`, `update_name`, وأخطاء `sys_error`) |
| `Settings` | `Key`, `Value` | `CashBalance` (الخزينة)، `MarketDebt` (ديون السوق)، `LastUpdate` (رقم نسخة التحديث للـ Polling)، `DeadBalance`، `DeadSpent`، `ManagerName` |
| `Dead` | `ID`, `Name`, `TotalDispensed`, `Status`, `CreatedAt` | جدول حالات الوفاة (مُعد في الخلفية لكنه غير معروض في الواجهة الحالية) |
| `Dead_actions` | `TransactionID`, `Type`, `Amount`, `Date`, `User`, `Customer`, `Notes` | حركات صندوق حالات الوفاة (`dead_income`, `dead_expense`) |

---

## 5. أدوار المستخدمين وتدفق البيانات

### الأدوار
- **مدير الصندوق (`leader`)**: يتم توحيد القيم `'leader'`, `'مدير'`, `'ادمن'`, `'مسؤول'` إلى `'leader'`.
- **محصّل (`collector`)**: أي قيمة دور أخرى تتحول افتراضيًا إلى `'collector'`.

### تدفق تسجيل الدخول
1. المستخدم يدخل كود (يُستخرج أول رقم من 3 خانات عبر `\b\d{3}\b`) + كلمة مرور بحد أقصى 4 خانات في الواجهة (مع تحويل الأرقام العربية إلى إنجليزية).
2. يتم إرسال `POST { action: 'login', id, password }` إلى `VITE_APP_SCRIPT_URL`.
3. الخلفية تطابق الكود وكلمة المرور نصيًا (Plaintext) وتعيد كائن المستخدم **دون Session Token**.
4. الواجهة تحفظ كائن المستخدم في `localStorage` تحت المفتاح `debtflow_user`.

### تدفق المزامنة والقراءة
- عند التحقق من تسجيل الدخول (`isAuthenticated`) يتم استدعاء `getData` لتحميل المستخدمين والعملاء وآخر 151 حركة و150 حركة وفاة وإعدادات النظام وحالات الوفاة مع رقم `version` (`LastUpdate`).
- يعمل Polling كل **7 ثوانٍ** عبر `pollChanges` (يُقرأ `LastUpdate` من `CacheService` ثم من `Settings` عند انتهاء الكاش)، ويتوقف في الخلفية عند إخفاء التبويب أو التطبيق.
- إذا كان `serverVer > clientVer` يعيد تحميل `getData` كاملًا في الخلفية.

### تدفق العمليات المالية (القواعد الحالية كما هي في الكود)
- **عميل جديد (`addCustomer`)**: `CashBalance -= originalAmount`، `MarketDebt += totalDebt`، `totalDebt = originalAmount + originalAmount * interestRate` (ملاحظة: الواجهة تستخدم `Math.ceil` بينما السيرفر لا يفعل — موثق في `AUDIT.md`).
- **زيادة مديونية (`topUpDebt`)**: نفس منطق العميل الجديد مع إعادة حالة العميل إلى `pending`.
- **تحصيل (`collect`)**: `customer.totalDebt -= amount`؛ إذا `<= 0` الحالة `done` أو `settled`؛ إذا المنفّذ `leader` يزيد `CashBalance`، وإلا يزيد `walletBalance` و `monthlyCollected` للمحصل؛ ويقل `MarketDebt` بمقدار `amount`.
- **تسوية كلية (`fullSettlement`)**: `customer.totalDebt = 0`، الحالة `settled`؛ يُضاف `receivedAmount` للخزينة (للمدير) أو عهدة المحصل؛ ويُنقص `MarketDebt` بكامل `curDebt` القديم؛ يُسجل الفرق في الوصف (`Disc: X`).
- **توريد نقدية (`settle` / `handover`)**: `collector.walletBalance -= amount`، `CashBalance += amount`.
- **مصروف (`expense`)**: `CashBalance -= amount`.
- **إيداع كاش (`addCash`)**: `CashBalance += amount`.
- **تعديل مديونية (`updateCustomerDebt`)**: مسموح فقط قبل أي دفعة (`lastPaymentDate` فارغ)؛ يحافظ على نفس نسبة الفائدة القديمة ويوازن الفرق مع `CashBalance` و `MarketDebt`.
- **حالات الوفاة (`addDeadIncome` / `addDeadExpense`)**: يعدّل كلًا من `DeadBalance` و `CashBalance` (بالإضافة إلى `DeadSpent` عند الصرف).
- **تراجع (`undoTransaction`)**: يعكس آخر صف حركة للعميل فقط إذا كان `creatorUserId === params.userId` (يدعم `collection`, `topup`, `full_settlement` فقط)، ويحذف الصف ويعيد آخر دفعة من الحركة السابقة ويستدعي `syncMarketDebt`.
- **حذف عميل (`deleteCustomer`)**: ينقص `MarketDebt` بمديونية العميل، يحذف كل حركاته من `Transactions`، ثم يحذف صف العميل.

---

## 6. الاعتماد على APK / Android Wrapper
- `@capacitor/app`: زر الرجوع + حدث `appStateChange`.
- `@capacitor/filesystem` + `@capacitor/share` + `@capacitor/core`: تصدير ومشاركة ملف `.xlsx` على Android (مسار الويب موجود بالفعل عبر `Blob`).
- إعداد `Keyboard` في `capacitor.config.ts` دون تثبيت الإضافة.
- مشروع `android/` كامل مع أيقونات و Splash screen، لكن **لا يوجد أي إعداد PWA للويب حاليًا** (لا `manifest` ولا `service worker`).

---

## 7. حماية بيئة العمل وما تعذّر التحقق منه

### ما تم إنجازه لحماية بيئة العمل
- تم فحص حالة `git` وإنشاء فرع تطوير مستقل `dev/pwa-audit` دون المساس بفرع `main`.
- **لم يتم تعديل أي ملف كود أو Apps Script أو بيانات**، ولم يتم التواصل مع رابط Apps Script الإنتاجي المكتشف في `debug_api.js`.

### ما تعذّر التحقق منه ويحتاج صلاحيات/ملفات منك
1. **نسخة Google Sheet الحقيقية / الهيكل الفعلي**: لا أملك صلاحية الوصول إلى Google Drive/Sheets، لذا تم استنتاج الأعمدة من `backend/Code.gs` فقط. **يحتاج التحقق** من مطابقة الأعمدة والبيانات الفعلية (خاصة `Users`, `Customers`, `Settings`, `Transactions`, `Dead`, `Dead_actions`) وهل توجد صيغ (Formulas) أو أوراق إضافية.
2. **نشر Google Apps Script الفعلي (Deployment Settings)**: لا يمكن التحقق من إعدادات النشر الحالية (`Execute as`، `Who has access`، المنطقة الزمنية للسكربت، وهل الكود المنشور يطابق `backend/Code.gs` في المستودع حرفيًا).
3. **إعدادات البيئة المحلية (`.env.local`) و Vercel**: غير موجودة في المستودع (طبيعي أمنيًا).
4. **اختبار التشغيل الفعلي وبيانات الاختبار**: لم يتم تشغيل `npm install` / `npm run build` أو تنفيذ أي اختبارات محاسبية/API بعد التزامًا بقاعدة عدم التعديل وعدم لمس الإنتاج وبانتظار توفير نسخة مستقلة من Google Sheet و Apps Script ببيانات اصطناعية.
5. **الطريقة الآمنة المقترحة للنسخ الاحتياطي وتجهيز بيئة الاختبار** (ينفذها مالك الحساب):
   - في Google Sheets: `File -> Make a copy` لحفظ نسخة احتياطية بتاريخ اليوم، ثم إنشاء **نسخة اختبار مستقلة** مع استبدال بيانات العملاء ببيانات اصطناعية (أو إنشاء Sheet جديد فارغ وتشغيل دالة `setup()`).
   - في Apps Script المرتبط بنسخة الاختبار فقط: نشر Web App جديد للاختبار، وإعطاء الرابط الجديد لاستخدامه في متغير البيئة `VITE_APP_SCRIPT_URL` لبيئة التطوير/الاختبار فقط.
   - عدم لمس Google Sheet الإنتاجية أو النشر الإنتاجي الحالي مطلقًا.
