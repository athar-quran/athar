# إعدادات Firebase

ضع هنا `firebase.prod.json` و`firebase.dev.json` بعد إنشاء المشروعين من https://console.firebase.google.com
(Project settings ← Your apps ← Web app ← firebaseConfig). الشكل:

    {"apiKey":"…","authDomain":"…","projectId":"…","storageBucket":"…","messagingSenderId":"…","appId":"…","appCheckKey":"…"}

- `appCheckKey` مفتاح الموقع من reCAPTCHA v3، واختياري حتى تفعيل App Check.
- هذه القيم معرّفات علنية تظهر داخل أي تطبيق ويب. الحماية في `firebase/firestore.rules`.
- لا تضع هنا أبداً ملف Service Account (فيه `private_key`). أداة البناء ترفضه.
- `firebase.emulator.json` للاختبار على المحاكي فقط، وليس مشروعاً حقيقياً.