/* فحوص بيانات المصحف والتجويد. تعمل في Node (tests/data.test.js) وفي المتصفح (تُحمَّل بـ fetch ثم new Function).
   Q = quran.json (Tanzil)، H = hafs.json (نص المجمع المعروض)، T = tajweed.json.
   الفحوص لا تحتوي أي نص قرآني مكتوب باليد: هي تعريفات الأحكام (أي حروف يمكن أن يقع عليها الحكم) فقط. */
(function(root){
const RULES=['hamzat_wasl','lam_shamsiyyah','silent','madd_2','madd_246','madd_muttasil','madd_munfasil','madd_6','qalqalah','ghunnah','ikhfa','ikhfa_shafawi','iqlab','idghaam_ghunnah','idghaam_no_ghunnah','idghaam_shafawi','idghaam_mutajanisayn','idghaam_mutaqaribayn'];
const cp=c=>c.codePointAt(0);
const isLetter=c=>{const x=cp(c);return(x>=0x621&&x<=0x63A)||(x>=0x641&&x<=0x64A)||x===0x671||x===0x640||x===0x670||(x>=0x6E5&&x<=0x6E8)};
/* علامات الوقف ونهاية الآية وعلامة الحزب والسجدة والأرقام: ليست من الحرف، فلا تُلوَّن */
const isSign=c=>{const x=cp(c);return(x>=0x6D6&&x<=0x6DE)||x===0x6E9||(x>=0x660&&x<=0x669)||(x>=0x6F0&&x<=0x6F9)};
const isWs=c=>/\s/.test(c);
/* الحروف التي يمكن أن يقع عليها كل حكم (تعريف الحكم، لا نص). */
const L=s=>new Set([...s]);
const MADD=L('اويىٰۥۦۧ\u0653\u0672');
const NEED={
 hamzat_wasl:{all:L('ٱ')},lam_shamsiyyah:{all:L('ل')},
 qalqalah:{any:L('قطبجد')},ghunnah:{any:L('نم')},iqlab:{any:L('ب')},
 ikhfa:{any:L('صذثكجشقسدطزفتضظ')},ikhfa_shafawi:{any:L('مب')},idghaam_shafawi:{any:L('م')},
 idghaam_ghunnah:{any:L('ينمو')},idghaam_no_ghunnah:{any:L('لر')},
 madd_2:{any:MADD},madd_246:{any:MADD},madd_muttasil:{any:MADD},madd_munfasil:{any:MADD},madd_6:{any:MADD}};
function check(Q,H,T){const err=[],add=m=>{if(err.length<200)err.push(m)};let ayahs=0,ranges=0;const per={};RULES.forEach(r=>per[r]=0);
 if(!Q||!Q.surahs||Q.surahs.length!==114)add('quran.json: 114 surahs');
 if(!H||!H.t||H.t.length!==114)add('hafs.json: 114 surahs');
 if(!T||!T.t||T.t.length!==114)add('tajweed.json: 114 surahs');
 if(!T||!Array.isArray(T.rules)||T.rules.join()!==RULES.join())add('tajweed.json: rule list');
 if(err.length)return{err,ayahs,ranges,per};
 const pages=new Set();let lastPage=0;
 for(let s=1;s<=114;s++){const q=Q.surahs[s-1],h=H.t[s-1],t=T.t[s-1];
  if(q.n!==s)add('surah order '+s);
  if(q.a.length!==h.length||h.length!==t.length)add(`surah ${s}: ayah counts quran ${q.a.length} hafs ${h.length} tajweed ${t.length}`);
  for(let a=1;a<=h.length;a++){ayahs++;const txt=h[a-1],r=t[a-1],x=q.a[a-1];
   if(!txt||!txt.trim())add(`empty ayah ${s}:${a}`);
   if(x&&x[2]<lastPage)add(`page order ${s}:${a}`);if(x){lastPage=x[2];pages.add(x[2])}
   if(!Array.isArray(r)||r.length%3)add(`bad ranges ${s}:${a}`);
   const G=[];/* أجزاء الحكم الواحد التي تفصلها علامة وقف (تنوين ثم علامة ثم الكلمة التالية) تُفحص معاً */
   for(let i=0;i+2<r.length;i+=3){ranges++;const ri=r[i],st=r[i+1],en=r[i+2],name=RULES[ri],at=`${name} ${s}:${a}@${st}`;
    if(name===undefined){add('unknown rule '+at);continue}per[name]++;
    if(!(st>=0&&st<en&&en<=txt.length)){add('range out of text '+at);continue}
    const seg=[...txt.slice(st,en)];
    if(isWs(txt[st])||isSign(txt[st]))add('starts on a space or sign '+at);
    if(seg.some(isSign))add('covers a pause/ayah sign '+at);
    if(en<txt.length&&!isWs(txt[en])&&!isLetter(txt[en])&&!isSign(txt[en]))add('cuts a letter from its marks '+at);
    if(!seg.some(c=>!isWs(c)))add('no letter '+at);
    const g=G[G.length-1];if(g&&g.ri===ri&&[...txt.slice(g.en,st)].every(c=>isWs(c)||isSign(c))&&txt.slice(g.en,st).split('').some(isSign)){g.seg.push(...seg);g.en=en}else G.push({ri,st,en,seg,at,name})}
   for(const{seg,at,name}of G){
    const need=NEED[name],lets=seg.filter(isLetter);
    if(need&&need.all&&!(lets.length&&lets.every(c=>need.all.has(c))))add('letter does not fit the rule '+at+' '+seg.join(''));
    if(need&&need.any&&!seg.some(c=>need.any.has(c)))add('letter does not fit the rule '+at+' '+seg.join(''))}}}
 if(pages.size!==604)add('pages: '+pages.size);
 if(ayahs!==6236)add('ayahs: '+ayahs);
 if(Array.isArray(T.count))RULES.forEach((r,i)=>{if(T.count[i]!==per[r])add(`count ${r}: file says ${T.count[i]}, found ${per[r]}`)});
 RULES.forEach(r=>{if(!per[r])add('no data for '+r)});
 return{err,ayahs,ranges,per}}
const api={RULES,check,isLetter,isSign};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.QuranChecks=api;
})(typeof globalThis!=='undefined'?globalThis:this);
