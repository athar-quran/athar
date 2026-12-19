/* بيانات المصحف والتجويد، ودالة التلوين الحقيقية من web/index.html */
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),{check,RULES,isSign}=require('./quran-checks.js');
const rd=f=>JSON.parse(fs.readFileSync(path.join(__dirname,'..','web',f),'utf8'));
const Q=rd('quran.json'),H=rd('hafs.json'),T=rd('tajweed.json');
const clone=x=>JSON.parse(JSON.stringify(x));

test('Mushaf text and tajweed data: 114 surahs, 6236 ayahs, 604 pages, every range fits its rule',()=>{
 const r=check(Q,H,T);assert.deepStrictEqual(r.err,[]);assert.strictEqual(r.ayahs,6236);
 for(const k of RULES)assert.ok(r.per[k]>0,'no data for '+k)});

test('the checks catch broken data',()=>{
 /* حكم على حرف لا يقبله، ومدى يغطي علامة وقف، ومدى خارج النص، وعدد غير مطابق */
 const t=clone(T),txt=H.t[0][0];const at=[...txt].findIndex(c=>c==='ب');t.t[0][0]=[RULES.indexOf('hamzat_wasl'),at,at+1];
 assert.ok(check(Q,H,t).err.some(e=>/does not fit/.test(e)));
 const t2=clone(T);let done=false;for(let s=0;s<114&&!done;s++)for(let a=0;a<H.t[s].length&&!done;a++){const x=H.t[s][a],k=[...x].findIndex(isSign);if(k>2){t2.t[s][a]=[RULES.indexOf('silent'),k-1,k+1];done=true}}
 assert.ok(check(Q,H,t2).err.some(e=>/sign/.test(e)));
 const t3=clone(T);t3.t[1][0]=[0,0,99999];assert.ok(check(Q,H,t3).err.some(e=>/out of text/.test(e)));
 const t4=clone(T);t4.count[3]++;assert.ok(check(Q,H,t4).err.some(e=>/^count/.test(e)));
 const h5=clone(H);h5.t[112].pop();assert.ok(check(Q,h5,T).err.length>0)});

test('the app colours exactly the data ranges, keeps the source text and spacing',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','web','index.html'),'utf8');
 const m=html.match(/function tjTok\(s,a\)\{[\s\S]*?TJC\.set\(key,o\);return o\}/);assert.ok(m,'tjTok not found in web/index.html');
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const tjTok=new Function('HF','TJ','TJC','esc',m[0]+';return tjTok')(H.t,T.t,new Map(),esc);
 const un=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
 let chars=0;
 for(let s=1;s<=114;s++)for(let a=1;a<=H.t[s-1].length;a++){const src=H.t[s-1][a-1],o=tjTok(s,a),want=new Array(src.length).fill(-1),r=T.t[s-1][a-1];
  for(let i=0;i+2<r.length;i+=3)for(let k=r[i+1];k<r[i+2];k++)want[k]=r[i];
  /* كل كلمة نص واحد: إما نص عادي، أو <span class="tw" data-tj="بداية،طول،حكم ..."> بلا أي عنصر داخلها (Safari يفصل الحروف عند حدود العناصر) */
  let pos=0;
  o.h.forEach((h,i)=>{if(i)for(const ch of o.g[i]){assert.strictEqual(ch,src[pos],`space ${s}:${a}@${pos}`);pos++;chars++}
   const sm=h.match(/^<span class="tw" data-tj="([\d, ]+)">([^<]*)<\/span>$/);assert.ok(sm||!h.includes('<'),`word markup ${s}:${a}`);
   const txt=un(sm?sm[2]:h),got=new Array(txt.length).fill(-1);if(sm){for(const x of sm[1].split(' ')){const[st,l,r]=x.split(',').map(Number);assert.ok(l>0&&st+l<=txt.length,`run ${s}:${a}`);for(let k=st;k<st+l;k++)got[k]=r}}
   for(let k=0;k<txt.length;k++){assert.strictEqual(txt[k],src[pos],`text ${s}:${a}@${pos}`);assert.strictEqual(got[k],want[pos],`rule ${s}:${a}@${pos}`);pos++;chars++}});
  assert.strictEqual(pos,src.trimEnd().length,`length ${s}:${a}`)}
 assert.ok(chars>690000)});
