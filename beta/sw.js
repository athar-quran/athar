const C='athar-beta-v54';
/* مشاريع نفس حساب GitHub تتشارك نفس المخزن: لا نقرأ ولا نحذف إلا مخازن أثر (athar-vN و athar-audio). */
const CORE=['./','index.html','../quran.json','../tafsir.json','../hafs.json','../adhkar.json','tajweed.json','manifest.json','../icon-192.png','../icon-180.png','../icon-512.png'];
const FONTS=['https://fonts.googleapis.com','https://fonts.gstatic.com'];
const base=new URL('./',self.location).href;
const hit=k=>caches.open(C).then(c=>c.match(k));
const put=(k,r)=>{const cp=r.clone();return caches.open(C).then(c=>c.put(k,cp)).catch(()=>{})};
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(CORE.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>/^athar-beta-v\d+$/.test(k)&&k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const q=e.request;if(q.method!=='GET')return;const own=q.url.startsWith(base)||CORE.some(f=>f.startsWith("../")&&new URL(f,base).href===q.url),font=FONTS.includes(new URL(q.url).origin);
 if(!own&&!font)return;
 if(q.mode==='navigate'){e.respondWith(fetch(q,{cache:'no-store'}).then(r=>{const p=new URL(q.url).pathname;if(r.ok&&(p===new URL(base).pathname||p.endsWith('/index.html')))e.waitUntil(put('index.html',r));return r}).catch(()=>hit('index.html').then(h=>h||hit('./')).then(h=>h||Response.error())));return}
 e.respondWith(hit(q).then(h=>h||fetch(q).then(r=>{if(r.ok||(font&&r.type==='opaque'))e.waitUntil(put(q,r));return r})))});
