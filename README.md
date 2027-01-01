# الصنـدوق (PWA)

تطبيق ويب تقدمي (PWA) عربي بالكامل (RTL) لإدارة السلف والتحصيل اليومي وحالات الوفاة، مبني بـ **React 19 + TypeScript + Vite 6 + Tailwind CSS v4** مع خادم **Google Apps Script** (`backend/Code.gs`) وقاعدة بيانات **Google Sheets**.

## التشغيل المحلي

```bash
npm install
cp .env.example .env.local   # أضف رابط Google Apps Script في VITE_APP_SCRIPT_URL
npm run dev
```

## الأوامر الأساسية

- `npm run dev` — تشغيل خادم التطوير
- `npm run typecheck` — فحص أنواع TypeScript
- `npm test` — تشغيل جميع الاختبارات الآلية (الخادم + الماليات + تنبيه التكرار والتوقيت)
- `npm run build` — بناء نسخة الإنتاج (`dist/`) مع Service Worker و Manifest

## النشر على Vercel

1. ارفع المشروع إلى GitHub (ملف `.env.local` مستثنى تلقائيًا من Git).
2. اربط المستودع مباشرة في Vercel بدون الحاجة لتحديد `Root Directory`.
3. أضف متغير البيئة `VITE_APP_SCRIPT_URL` في إعدادات Vercel ثم أعد النشر.

راجع [`PROJECT.md`](./PROJECT.md) للاطلاع على القواعد المحاسبية، إعداد الخادم، و**سجل التعديلات الكامل**.
