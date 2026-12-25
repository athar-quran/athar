/* النسخة القديمة (v20) توقفت، والرابط يحوّل إلى beta/.
   هذا الملف يزيل كاش النسخة القديمة فقط ثم يلغي نفسه. لا يلمس بيانات المستخدم ولا كاش beta. */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(/^athar-v\d+$/.test(k))await caches.delete(k);
  await self.registration.unregister();
})()));