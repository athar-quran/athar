/* اختبار محرك التلاوة (v18). يُلصق في console صفحة أثر المحلية (tools/serve.ps1). النتيجة في window.__T.
   يغيّر التقدّم المحفوظ في هذا المتصفح، فلا تشغّله على بيانات حقيقية.
   clean: كل آية بقراءة صحيحة، يجب أن يكون bad = 0. sub/drop: كلمة مبدلة أو ناقصة، يجب أن يقف عندها. fixed: يكمل بعد التصحيح. */
window.__T={clean:{n:0,bad:0,list:[]},sub:{n:0,stop:0},drop:{n:0,stop:0},fixed:{n:0,ok:0}};
(async()=>{try{const nap=t=>new Promise(r=>setTimeout(r,t)),fk={start(){return Promise.resolve()},stop(){return Promise.resolve()},onFinal(f){this.fin=f},onPartial(f){this.par=f},onState(f){this.st=f}};wireDict(fk);
const plain=x=>x.split(' ')[0].replace(/ٰ/g,'ا').replace(/[^ء-غف-يٱ]/g,'').replace(/ٱ/g,'ا').replace(/ـ/g,'');
for(let s=1;s<=114;s++){const n=surProg(s).n;startRecite(s,1,n,true);await nap(s===1?1200:5);let end=0;for(let a=1;a<=n;a++){const ws=wordsFor(s,a);end+=ws.length;if(!recDump())break;fk.fin({text:ws.map(x=>plain(x.w)).join(' ')});const d=recDump();__T.clean.n++;if(d&&d.p<end){__T.clean.bad++;if(__T.clean.list.length<30)__T.clean.list.push(s+':'+a+' '+d.n[d.p]);if(a<n)jumpAyah(1)}}endRecite(false);await nap(0)}
let seed=777;const rnd=n=>Math.floor((seed=(seed*16807)%2147483647)/2147483647*n);
for(let i=0;i<800;i++){if(i%25===0)await nap(0);const s=1+rnd(114),a=1+rnd(surProg(s).n),ws=wordsFor(s,a);if(ws.length<5||ws.length>60)continue;const k=1+rnd(ws.length-3),t=ws.map(x=>plain(x.w)),g=t.slice(),b=__T[i%2?'drop':'sub'];if(i%2)g.splice(k,1);else g[k]='كركدن';
 startRecite(s,a,a,true);fk.fin({text:g.join(' ')});const d=recDump();b.n++;if(d.p===k&&/bad|rev/.test(d.w[k])){b.stop++;__T.fixed.n++;fk.fin({text:t.slice(k-1).join(' ')});const e=recDump();if(!e||e.p>=ws.length)__T.fixed.ok++}endRecite(false)}
}catch(e){__T.err=e.message}__T.fin=true;console.log(__T)})();
