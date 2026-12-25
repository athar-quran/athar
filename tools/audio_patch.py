p='/mnt/user-data/outputs/athar/web/index.html';s=open(p,encoding='utf-8').read()
JS=r"""/* ===== الاستماع للتلاوة ===== */
const IN_CLAUDE=!!(window.claude&&window.claude.use);
const RECITERS=[['ar.alafasy','مشاري العفاسي'],['ar.abdulbasitmurattal','عبد الباسط عبد الصمد (مرتل)'],['ar.husary','محمود خليل الحصري'],['ar.husarymujawwad','محمود خليل الحصري (مجود)'],['ar.minshawi','محمد صديق المنشاوي'],['ar.minshawimujawwad','محمد صديق المنشاوي (مجود)'],['ar.mahermuaiqly','ماهر المعيقلي'],['ar.abdurrahmaansudais','عبد الرحمن السديس'],['ar.saoodshuraym','سعود الشريم'],['ar.shaatree','أبو بكر الشاطري'],['ar.ahmedajamy','أحمد بن علي العجمي'],['ar.hudhaify','علي بن عبدالرحمن الحذيفي'],['ar.muhammadayyoub','محمد أيوب'],['ar.muhammadjibreel','محمد جبريل'],['ar.abdullahbasfar','عبد الله بصفر'],['ar.hanirifai','هاني الرفاعي'],['ar.ibrahimakhbar','إبراهيم الأخضر'],['ar.abdulsamad','عبدالباسط عبدالصمد']];
const SPEEDS=[.5,.75,1,1.25,1.5,2],REPS=[1,2,3,0];
let GI=null;const gnum=(s,a)=>{if(!GI){GI=[];let n=0;Q.surahs.forEach(x=>{GI[x.n]=n;n+=x.a.length})}return GI[s]+a};
const fidx=(s,a)=>gnum(s,a)-1;
const aURL=(ed,s,a,br)=>`https://cdn.islamic.network/quran/audio/${br||128}/${ed}/${gnum(s,a)}.mp3`;
const recName=ed=>(RECITERS.find(r=>r[0]===ed)||[ed,ed])[1];
function auDefaults(){if(!S.audio)S.audio={ed:'ar.alafasy',speed:2,repA:0,repR:0};return S.audio}
let AU=null;const AEL=new Audio();AEL.preload='auto';
function curPage(){const l=S.last||[1,1];return pageOf(l[0],l[1])}
function auStart(from,to){if(IN_CLAUDE){toast(tr('الاستماع يعمل في نسخة الجوال من أثر','Listening works in the phone version'));return}
 let i0=fidx(from[0],from[1]),i1=fidx(to[0],to[1]);if(i1<i0){const x=i0;i0=i1;i1=x}
 AU={q:FLAT.slice(i0,i1+1),i:0,ra:0,rr:0,playing:false};auPlay()}
async function srcFor(s,a){const u=aURL(auDefaults().ed,s,a);try{const c=await caches.open('athar-audio');const m=await c.match(u);if(m)return URL.createObjectURL(await m.blob())}catch(e){}return u}
async function auPlay(){if(!AU)return;const[s,a]=AU.q[AU.i];const src=await srcFor(s,a);if(!AU)return;
 if(src.startsWith('https:')&&navigator.onLine===false){toast(tr('غير متصل بالإنترنت','You are offline'));auStop();return}
 if(AEL._blob){URL.revokeObjectURL(AEL._blob);AEL._blob=null}if(src.startsWith('blob:'))AEL._blob=src;
 AEL.src=src;AEL.playbackRate=SPEEDS[auDefaults().speed];
 try{await AEL.play();AU.playing=true}catch(e){if(AU)AU.playing=false}
 markPlaying(s,a);player()}
AEL.onerror=()=>{if(!AU)return;const[s,a]=AU.q[AU.i];if(AEL.src.includes('/128/')){AEL.src=aURL(auDefaults().ed,s,a,64);AEL.play().catch(()=>{});return}
 toast(tr('تعذّر تشغيل التلاوة. تأكد من الاتصال بالإنترنت.','Could not play audio.'));auStop()};
AEL.onended=()=>{if(!AU)return;const P=auDefaults(),ra=REPS[P.repA],rr=REPS[P.repR];AU.ra++;
 if(ra===0||AU.ra<ra){auPlay();return}AU.ra=0;AU.i++;
 if(AU.i>=AU.q.length){AU.rr++;if(rr===0||AU.rr<rr){AU.i=0;auPlay();return}auStop();toast(tr('انتهت التلاوة','Playback finished'));return}auPlay()};
AEL.onplay=AEL.onpause=()=>{if(AU){AU.playing=!AEL.paused;player()}};
function auToggle(){if(!AU)return;if(AEL.paused)AEL.play().catch(()=>{});else AEL.pause()}
function auStop(){try{AEL.pause()}catch(e){}AU=null;$$('.qa.play').forEach(e=>e.classList.remove('play'));player()}
function auStep(d){if(!AU)return;AU.i=Math.max(0,Math.min(AU.q.length-1,AU.i+d));AU.ra=0;auPlay()}
function markPlaying(s,a){$$('.qa.play').forEach(e=>e.classList.remove('play'));const el=$(`.qa[data-s="${s}"][data-a="${a}"]`);
 const inM=/^(m|p\d+|s\d+(-\d+)?)$/.test(location.hash.slice(1));
 if(!el&&inM){go(S.prefs.mode==='page'?'#p'+pageOf(s,a):'#s'+s+'-'+a);return}
 if(el){el.classList.add('play');el.scrollIntoView({block:'center',behavior:'smooth'})}}
function player(){let p=$('#player');if(!p){p=document.createElement('div');p.id='player';document.body.appendChild(p)}
 if(!AU){p.innerHTML='';p.hidden=true;return}const[s,a]=AU.q[AU.i];p.hidden=false;
 p.innerHTML=`<div class="pl"><button class="plb" id="plP" aria-label="${tr('تشغيل أو إيقاف مؤقت','Play/pause')}">${ic(AEL.paused?'play':'pause')}</button><div class="tx"><b>${esc(sName(s))} ${num(s)}:${num(a)}</b><small>${esc(recName(auDefaults().ed))} • ${num(AU.i+1)}/${num(AU.q.length)}</small></div><button class="ic" id="plB" aria-label="${tr('الآية السابقة','Previous')}">${ic('next')}</button><button class="ic" id="plN" aria-label="${tr('الآية التالية','Next')}">${ic('prev')}</button><button class="ic" id="plX" aria-label="${tr('إيقاف','Stop')}">${ic('x')}</button></div>`;
 $('#plX').onclick=auStop;$('#plP').onclick=auToggle;$('#plN').onclick=()=>auStep(1);$('#plB').onclick=()=>auStep(-1)}
function audioSheet(){const P=auDefaults(),rs=PAGES[curPage()],from=rs[0],to=rs[rs.length-1];
 const surOpts=sel=>Q.surahs.map(x=>`<option value="${x.n}" ${x.n===sel?'selected':''}>${num(x.n)}. ${esc(sName(x.n))}</option>`).join('');
 const rl=v=>v===0?tr('لانهائي','∞'):v===1?tr('مرة','Once'):v===2?tr('مرتين','Twice'):num(v)+tr(' مرات',' times');
 const seg=(k,arr,lab)=>`<div class="segs" data-k="${k}">${arr.map((v,i)=>`<button class="${P[k]===i?'on':''}" data-i="${i}">${lab(v)}</button>`).join('')}</div>`;
 sheet(tr('إعدادات التشغيل الصوتي','Playback settings'),`${IN_CLAUDE?`<div class="fix" style="border-color:var(--gold);margin-bottom:12px">${tr('صفحة الويب داخل Claude لا تستطيع تشغيل تلاوات من الإنترنت. الاستماع يعمل في نسخة الجوال من أثر.','Audio works in the phone version.')}</div>`:''}
 <p class="mute" style="margin:0 0 6px">${tr('نطاق الآيات','Ayah range')}</p>
 <div class="rng"><label>${tr('يبدأ من','From')}</label><select class="inp" id="aS1">${surOpts(from[0])}</select><input class="inp" id="aA1" type="number" min="1" inputmode="numeric" value="${from[1]}" aria-label="${tr('آية البداية','From ayah')}"></div>
 <div class="rng"><label>${tr('ينتهي عند','To')}</label><select class="inp" id="aS2">${surOpts(to[0])}</select><input class="inp" id="aA2" type="number" min="1" inputmode="numeric" value="${to[1]}" aria-label="${tr('آية النهاية','To ayah')}"></div>
 <p class="mute" style="margin:12px 0 6px">${tr('تحديد سريع','Quick select')}</p><div class="chips"><button class="pill" data-q="page">${tr('هذه الصفحة','This page')}</button><button class="pill" data-q="surah">${tr('السورة كاملة','Whole surah')}</button><button class="pill" data-q="juz">${tr('الجزء كامل','Whole juz')}</button></div>
 <p class="mute" style="margin:14px 0 6px">${tr('القارئ','Reciter')}</p><select class="inp" id="aEd">${RECITERS.map(r=>`<option value="${r[0]}" ${r[0]===P.ed?'selected':''}>${r[1]}</option>`).join('')}</select>
 <a class="ri" href="#reciters" data-cl style="border:1px solid var(--line);border-radius:12px;margin-top:8px"><span class="si">${ic('radio')}</span><span class="tx">${tr('إدارة التنزيلات','Manage downloads')}</span><span class="chev">‹</span></a>
 <p class="mute" style="margin:14px 0 6px">${tr('سرعة التلاوة','Speed')}</p>${seg('speed',SPEEDS,v=>num(v)+'x')}
 <p class="mute" style="margin:14px 0 6px">${tr('كرر كل آية','Repeat each ayah')}</p>${seg('repA',REPS,rl)}
 <p class="mute" style="margin:14px 0 6px">${tr('كرر الآيات','Repeat range')}</p>${seg('repR',REPS,rl)}
 <button class="btn w" id="aGo" style="margin-top:18px;background:var(--ink);color:var(--bg);border:0">${ic('play')} ${tr('تشغيل التلاوة','Play recitation')}</button>`,()=>{
  const fix=(sid,aid)=>{const len=SUR(+$(sid).value).a.length,e=$(aid);e.max=len;e.value=Math.max(1,Math.min(len,+e.value||1))};
  $('#aS1').onchange=()=>{$('#aA1').value=1;fix('#aS1','#aA1')};$('#aS2').onchange=()=>{$('#aA2').value=SUR(+$('#aS2').value).a.length};
  $$('#sheetRoot [data-q]').forEach(b=>b.onclick=()=>{let f,t;if(b.dataset.q==='page'){f=from;t=to}else if(b.dataset.q==='surah'){f=[from[0],1];t=[from[0],SUR(from[0]).a.length]}else{const j=A(from[0],from[1])[1];f=JUZ[j];t=JUZ[j+1]?FLAT[fidx(JUZ[j+1][0],JUZ[j+1][1])-1]:FLAT[FLAT.length-1]}
   $('#aS1').value=f[0];$('#aA1').value=f[1];$('#aS2').value=t[0];$('#aA2').value=t[1]});
  $$('#sheetRoot .segs').forEach(g=>g.querySelectorAll('button').forEach(b=>b.onclick=()=>{P[g.dataset.k]=+b.dataset.i;save();g.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));if(g.dataset.k==='speed')AEL.playbackRate=SPEEDS[P.speed]}));
  $('#aEd').onchange=e=>{P.ed=e.target.value;save()};$$('#sheetRoot [data-cl]').forEach(a=>a.addEventListener('click',closeSheet));
  $('#aGo').onclick=()=>{fix('#aS1','#aA1');fix('#aS2','#aA2');const f=[+$('#aS1').value,+$('#aA1').value],t=[+$('#aS2').value,+$('#aA2').value];closeSheet();auStart(f,t)}})}
function mushafDock(){const d=document.createElement('div');d.className='dock';
 d.innerHTML=`<button class="fab" id="dFab" aria-label="${tr('استمع، تلاوة، اختبار','Listen, recite, test')}">${ic('mic')}</button><div class="dl"><button class="ic sm" id="dTf" aria-label="${tr('التفسير','Tafsir')}">${ic('tafsir')}</button><button class="ic sm" id="dMark" aria-label="${tr('الإشارات المرجعية','Bookmarks')}">${ic('mark')}</button><button class="ic sm ${S.prefs.hidden?'on':''}" id="dHid" aria-label="${tr('إخفاء الآيات','Hide ayahs')}">${ic('eye')}</button></div>`;
 $('#view').appendChild(d);
 $('#dHid').onclick=()=>{S.prefs.hidden=!S.prefs.hidden;save();$$('.qa').forEach(e=>{e.classList.toggle('hid',S.prefs.hidden);e.classList.remove('rev')});$('#dHid').classList.toggle('on',S.prefs.hidden);toast(tr('الآيات المخفية: ','Hidden ayahs: ')+(S.prefs.hidden?tr('تشغيل','on'):tr('إيقاف','off')))};
 $('#dMark').onclick=()=>{idxTab='b';indexSheet()};$('#dTf').onclick=()=>{if(S.last)ayahSheet(S.last[0],S.last[1])};$('#dFab').onclick=dial;
 if(AU){const[s,a]=AU.q[AU.i];const e=$(`.qa[data-s="${s}"][data-a="${a}"]`);if(e){e.classList.add('play');e.scrollIntoView({block:'center'})}}}
function dial(){const l=S.last||[1,1],rs=PAGES[curPage()],same=rs.filter(r=>r[0]===l[0]),st=same.length?same[0][1]:l[1],en=same.length?same[same.length-1][1]:l[1];
 $('#sheetRoot').innerHTML=`<div class="dialbg" id="dialbg"><div class="dial"><button data-d="listen"><i>${ic('play')}</i><span>${tr('استمع','Listen')}</span></button><button data-d="recite"><i>${ic('mic')}</i><span>${tr('تلاوة','Recite')}</span></button><button data-d="test"><i>${ic('head')}</i><span>${tr('اختبار','Test')}</span></button></div><button class="fab fx" id="dialX" aria-label="${tr('إغلاق','Close')}">${ic('x')}</button></div>`;
 $('#dialbg').onclick=e=>{if(e.target.id==='dialbg')closeSheet()};$('#dialX').onclick=closeSheet;
 $$('.dial [data-d]').forEach(b=>b.onclick=()=>{const k=b.dataset.d;closeSheet();if(k==='listen')audioSheet();else if(k==='recite')go(`#r${l[0]}-${st}-${en}`);else randomTest()})}
function randomTest(){const pool=[];Object.keys(S.mem).forEach(s=>S.mem[s].forEach(a=>pool.push([+s,a])));const src=pool.length?pool:FLAT,r=src[Math.floor(Math.random()*src.length)],len=SUR(r[0]).a.length;
 S.prefs.rHide=true;save();toast(pool.length?tr('اختبار عشوائي من محفوظاتك','Random test from your memorized ayahs'):tr('اختبار عشوائي من القرآن','Random test'));go(`#r${r[0]}-${r[1]}-${Math.min(len,r[1]+2)}`)}
function vReciters(){subHeader(tr('القراء','Reciters'),'#m');const P=auDefaults(),dl=S.dls||(S.dls=[]);
 $('#view').innerHTML=`${IN_CLAUDE?`<div class="fix" style="border-color:var(--gold);margin-bottom:12px">${tr('الاستماع والتنزيل يعملان في نسخة الجوال من أثر، لا داخل Claude.','Works in the phone version.')}</div>`:''}
 <h3 class="s" style="margin-top:0">${tr('تم التنزيل','Downloaded')}</h3>
 ${dl.length?dl.map((d,i)=>`<div class="li"><div class="tx"><b>${esc(sName(d.s))}</b><small>${esc(recName(d.ed))} • ${d.done>=d.n?tr('مكتمل ✓','Complete ✓'):num(d.done)+'/'+num(d.n)}</small><div class="bar" style="margin-top:6px;height:4px"><i style="width:${d.done/d.n*100}%"></i></div></div><button class="ic" data-del="${i}" aria-label="${tr('حذف','Delete')}">${ic('trash')}</button></div>`).join(''):`<div class="empty">${tr('لا يوجد تنزيلات بعد','No downloads yet')}</div>`}
 <h3 class="s">${tr('تنزيل سورة للاستماع دون إنترنت','Download a surah for offline')}</h3>
 <div class="card"><div class="fld"><label for="dS">${tr('السورة','Surah')}</label><select class="inp" id="dS">${Q.surahs.map(x=>`<option value="${x.n}" ${S.last&&S.last[0]===x.n?'selected':''}>${num(x.n)}. ${esc(sName(x.n))}</option>`).join('')}</select></div><p class="mute" style="margin:0 0 10px;font-size:14px">${tr('القارئ: ','Reciter: ')}<b>${esc(recName(P.ed))}</b></p><button class="btn e w" id="dGo" ${IN_CLAUDE?'disabled':''}>${tr('تنزيل','Download')}</button><div id="dProg" style="margin-top:10px"></div></div>
 <h3 class="s">${tr('اختر القارئ','Choose reciter')}</h3>
 <div class="grp">${RECITERS.map(r=>`<button class="ri" data-ed="${r[0]}"><span class="si">${ic('radio')}</span><span class="tx">${r[1]}</span>${r[0]===P.ed?'<span class="em" style="font-weight:800">✓</span>':''}</button>`).join('')}</div>
 <p class="mute" style="font-size:13px;margin-top:12px">${tr('مصدر التلاوات: Al-Quran Cloud (cdn.islamic.network)','Audio source: Al-Quran Cloud')}</p>`;
 $$('[data-ed]').forEach(b=>b.onclick=()=>{P.ed=b.dataset.ed;save();toast(recName(P.ed));vReciters()});
 $$('[data-del]').forEach(b=>b.onclick=()=>confirmBox(tr('حذف هذا التنزيل من الجهاز؟','Delete this download?'),async()=>{const d=dl[+b.dataset.del];try{const c=await caches.open('athar-audio');for(let a=1;a<=d.n;a++)await c.delete(aURL(d.ed,d.s,a))}catch(e){}dl.splice(+b.dataset.del,1);save();vReciters()}));
 $('#dGo').onclick=async()=>{const s=+$('#dS').value,n=SUR(s).a.length,ed=P.ed;if(navigator.onLine===false)return toast(tr('غير متصل بالإنترنت','You are offline'));
  let c;try{c=await caches.open('athar-audio')}catch(e){$('#dProg').textContent=tr('المتصفح لا يدعم التنزيل','Not supported');return}
  let d=dl.find(x=>x.s===s&&x.ed===ed);if(!d){d={s,ed,n,done:0};dl.push(d)}$('#dGo').disabled=true;let ok=0;
  for(let a=1;a<=n;a++){const u=aURL(ed,s,a);try{if(!(await c.match(u))){const r=await fetch(u,{mode:'cors'});if(!r.ok)throw 0;await c.put(u,r)}ok++}catch(e){}
   d.done=ok;const pr=$('#dProg');if(pr)pr.innerHTML=`<div class="bar"><i style="width:${a/n*100}%"></i></div><small class="mute">${num(a)}/${num(n)}</small>`}
  save();toast(ok<n?tr('تعذّر تنزيل بعض الآيات','Some ayahs failed'):tr('تم التنزيل ✓','Downloaded ✓'));if(location.hash==='#reciters')vReciters()}}

"""
CSS='''
.dock{position:fixed;bottom:calc(14px + env(safe-area-inset-bottom));left:0;right:0;max-width:640px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;padding:0 16px;pointer-events:none;z-index:15}
.dock>*{pointer-events:auto}
.dl{display:flex;gap:2px;background:var(--card);border:1px solid var(--line);border-radius:999px;padding:3px}
.ic.sm{width:42px;height:42px;color:var(--mute)}.ic.sm.on{color:var(--em)}
.fab{width:64px;height:64px;border-radius:50%;background:var(--grad);display:grid;place-items:center;box-shadow:0 6px 18px #000a;color:#1a1305;flex:none}
.fab svg,.dial i svg,.plb svg{width:28px;height:28px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.dialbg{position:fixed;inset:0;background:#000c;z-index:60}
.dial{position:fixed;bottom:calc(96px + env(safe-area-inset-bottom));inset-inline-start:max(16px,calc((100vw - 640px)/2 + 16px));display:grid;gap:16px}
.dial button{display:flex;align-items:center;gap:14px;color:#fff;font-size:17px;font-weight:500}
.dial i{width:58px;height:58px;border-radius:50%;background:#2a2a2e;display:grid;place-items:center;color:#fff}
.fab.fx{position:fixed;bottom:calc(14px + env(safe-area-inset-bottom));inset-inline-start:max(16px,calc((100vw - 640px)/2 + 16px));background:#2a2a2e;color:#fff}
#player{position:fixed;left:0;right:0;bottom:calc(88px + env(safe-area-inset-bottom));z-index:16;max-width:620px;margin:0 auto;padding:0 12px}
.pl{display:flex;align-items:center;gap:4px;background:var(--card2);border:1px solid var(--line);border-radius:18px;padding:6px 8px;box-shadow:0 8px 22px #000a}
.pl .tx{flex:1;padding:0 6px}.pl small{display:block;color:var(--mute);font-size:12px}
.plb{width:46px;height:46px;border-radius:50%;background:var(--em);color:#1a1305;display:grid;place-items:center;flex:none}.plb svg{width:22px;height:22px}
.qa.play{background:#d9b45a38}
.qa.hid{filter:none;opacity:1;color:transparent}.qa.hid.rev{color:inherit}
.rng{display:grid;grid-template-columns:auto minmax(0,1fr) 84px;gap:8px;align-items:center;margin-bottom:8px}.rng label{font-size:14px;color:var(--mute);min-width:62px}
.segs{display:flex;gap:6px;flex-wrap:wrap}.segs button{flex:1;min-width:52px;min-height:42px;border:1px solid var(--line);border-radius:10px;font-size:14px;background:var(--bg)}.segs button.on{background:var(--ink);color:var(--bg);border-color:var(--ink);font-weight:700}
'''
rep=[('/* ===== التسميع ===== */',JS+'/* ===== التسميع ===== */'),
('</style>',CSS+'</style>'),
("}else scrollTo(0,0);\n wireMushaf();let sx=null;","}else scrollTo(0,0);\n wireMushaf();mushafDock();let sx=null;"),
("w({block:'start'}))}}else scrollTo(0,0);wireMushaf()}","w({block:'start'}))}}else scrollTo(0,0);wireMushaf();mushafDock()}"),
("${info('play',tr('الاستماع','Listening'),tr('غير متاح في نسخة الويب: الصفحة لا تستطيع تشغيل تلاوات من مواقع خارجية. سيتوفر في تطبيق الموبايل.','Not available on web; coming in the mobile app.'))}","${row('play',tr('الاستماع والقراء','Listening & reciters'),esc(recName(auDefaults().ed)),'#reciters')}"),
("${info('radio',tr('القراء','Reciters'),tr('غير متاح في نسخة الويب','Not on web'))}","${row('radio',tr('القراء وتنزيل التلاوات','Reciters & downloads'),'','#reciters')}"),
("else if(h==='search')vSearch();","else if(h==='search')vSearch();else if(h==='reciters')vReciters();"),
("pause:'<rect","next:'<path d=\"M15 6l-6 6 6 6\"/>',prev:'<path d=\"M9 6l6 6-6 6\"/>',pause:'<rect"),
]
for a,b in rep:
    assert s.count(a)==1,('MISSING',a[:60]); s=s.replace(a,b)
open(p,'w',encoding='utf-8').write(s);print('patched')
