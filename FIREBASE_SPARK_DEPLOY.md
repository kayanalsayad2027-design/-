# دليل نشر منصة «المحامي الشاطر» على Firebase Spark المجاني (دون حساب فوترة)

تمت تهيئة هذا المشروع ليعمل بالكامل على **خطة Firebase Spark المجانية** باستخدام:
- **Firebase Hosting** (ملفات الواجهة المبنية في `dist/`).
- **Firebase Authentication** (تسجيل الدخول عبر Google).
- **Cloud Firestore** على قاعدة البيانات الافتراضية `(default)` (مع حفظ المرفقات والبيانات دون الحاجة إلى Firebase Storage أو Cloud Functions أو Cloud Billing).

> لا يلزم تفعيل باقة **Blaze** أو ربط بطاقة ائتمان، ولا يجب إضافة أي مفاتيح سرية داخل ملفات الواجهة.

---

## الخطوة 1: تجهيز مشروع Firebase الشخصي (Spark Plan)

1. ادخل إلى [Firebase Console](https://console.firebase.google.com/) وأنشئ مشروعاً جديداً على الخطة المجانية (**Spark**).
2. فعّل **Authentication** ← **Sign-in method** ← فعّل مزوّد **Google**، وأضف النطاقات المصرح بها (**Authorized domains**) مثل نطاق الاستضافة `*.web.app` و`*.firebaseapp.com`.
3. فعّل **Firestore Database** واختر قاعدة البيانات الافتراضية `(default)` بالوضع الإنتاجي (**Production mode**) في أقرب منطقة جغرافية مناسبة.
4. من **Project settings** ← **Your apps** ← أنشئ تطبيق ويب (**Web App `</>`**) وانسخ كائن الإعداد العام (`firebaseConfig`).

---

## الخطوة 2: ربط ملفات الإعداد المحلية بمشروعك

1. انسخ ملف القالب `.firebaserc.example` إلى `.firebaserc` وضع معرف مشروعك الفعلي مكان `<YOUR_FIREBASE_PROJECT_ID>`:
   ```bash
   cp .firebaserc.example .firebaserc
   ```
2. انسخ ملف `firebase-config.example.json` إلى `firebase-applet-config.json` (أو حدّث القيم عبر متغيرات `VITE_FIREBASE_*` في بيئة البناء) وضع بيانات تطبيق الويب العامة، مع إبقاء:
   ```json
   "firestoreDatabaseId": "(default)"
   ```
   *(ملاحظة: ملف `firebase-applet-config.json` مستثنى من الرفع في `.gitignore` لمنع خلط إعداداتك الشخصية مع المستودع).*

---

## الخطوة 3: التحقق والبناء والنشر المجاني

```bash
# 1. التحقق من الأنواع وقواعد الأمان والاختبارات
npm run lint
npx eslint firestore.rules
npm test -- --run

# 2. بناء الواجهة الإنتاجية داخل مجلد dist/
npm run build

# 3. تسجيل الدخول ونشر الاستضافة وقواعد وفهارس Firestore فقط (دون Cloud Functions)
npx firebase-tools login
npx firebase-tools deploy --only hosting,firestore
```

---

## وضع التشغيل على Spark مقارنة بتشغيل الخادم الاختياري

- **على Firebase Spark المجاني (استضافة ساكنة)**:
  تعمل جميع وظائف إدارة المكتب، القضايا، الجلسات، الموكلين، الأتعاب، الوكالات، بوابة الموكل، تصدير Word (`.docx`)، Excel (`.xlsx`)، PDF، معاينة واستخراج ملفات `.docx`/`.zip`/`.txt`، التصنيف المحلي، البحث التشريعي اليمني، وتدقيق العرائض والعقود المنهجي داخل المتصفح مباشرة.
- **ميزات الذكاء الاصطناعي الاختيارية (Gemini API)**:
  تعتمد عمليات الذكاء الاصطناعي التوليدي المتقدمة (صياغة Gemini الحرة والـ OCR الضوئي للصور وملفات PDF والتفريغ الصوتي) على تشغيل خادم `server.ts` مع ضبط `GEMINI_API_KEY` على الخادم فقط، وعند غيابه تتولى طبقة **Spark المحلية** توفير القوالب والفحص الاسترجاعي بأمان ودون أخطاء.
