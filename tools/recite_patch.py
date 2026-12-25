p='/mnt/user-data/outputs/athar/web/index.html';s=open(p,encoding='utf-8').read()
i=s.find('function handleText(text){');j=s.find('function addMistake(',i)
NEW=r"""function wordsFor(s,a){return ayText(s,a).split(/\s+/).filter(Boolean).map((w,i)=>({w,n:wn(w),a,i,st:'',hint:false}))}
function extendRC(){if(!RC)return false;const len=SUR(RC.s).a.length;if(RC.to>=len)return false;const from=RC.to+1,to=Math.min(len,RC.to+3),rw=$('#rw');
 for(let a=from;a<=to;a++){const ws=wordsFor(RC.s,a);ws.forEach((x,i)=>{const k=RC.words.length;RC.words.push(x);if(rw)rw.insertAdjacentHTML('beforeend',`<span class="w" data-k="${k}">${esc(x.w)}</span>${i===ws.length-1?` <span class="am">${ad(a)}</span>`:''} `)})}
 RC.to=to;const h=$('#rhead');if(h)h.textContent=num(RC.f)+'–'+num(RC.to);toast(tr('متابعة تلقائية: الآيات ','Continuing: ayahs ')+num(from)+'–'+num(to));return true}
function alertSkip(list){if(S.prefs.errAlert){beep(300,.25);buzz()}const a=list[0];
 $('#rfix').innerHTML=`<div class="fix" role="alert"><b class="red">${tr('تجاوزت ','Skipped ')}${list.length>1?tr('الآيات','ayahs'):tr('الآية','ayah')} ${list.map(x=>num(x)).join('، ')}</b><div class="qtx">${esc(ayText(RC.s,a))}</div></div>`}
function handleText(text){if(!RC||!RC.run)return;const ws=String(text).split(/\s+/).map(wn).filter(Boolean);
 for(let j=0;j<ws.length;j++){const w=ws[j];if(RC.p>=RC.words.length&&!(S.prefs.autoNext&&extendRC()))break;let found=-1;
  for(let k=RC.p;k<Math.min(RC.words.length,RC.p+4);k++){if(sim(RC.words[k].n,w)>=.7){found=k;break}}
  if(found<0&&w.length>=3&&ws[j+1]){for(let k=RC.p+4;k<Math.min(RC.words.length-1,RC.p+60);k++){if(sim(RC.words[k].n,w)>=.88&&sim(RC.words[k+1].n,ws[j+1])>=.7){found=k;break}}}
  if(found>=0){const skipped=RC.words.slice(RC.p,found);
   const fullAy=[...new Set(skipped.map(x=>x.a))].filter(a=>RC.words.filter(x=>x.a===a).every(x=>skipped.includes(x)));
   if(fullAy.length){skipped.forEach(x=>{x.st='miss';RC.mistakes.push({s:RC.s,a:x.a,w:x.i,kind:'missed',exp:x.w,got:''})});alertSkip(fullAy)}
   else skipped.forEach(x=>{x.st='miss';addMistake(x,'missed','')});
   RC.words[found].st='ok';RC.p=found+1}
  else if(sim(RC.words[RC.p].n,w)>=.34){const x=RC.words[RC.p];x.st='bad';addMistake(x,'wrong',w);RC.p++}
  else{RC.extra++;RC.mistakes.push({s:RC.s,a:RC.words[Math.max(0,RC.p-1)].a,w:-1,kind:'extra',exp:'',got:w})}}
 progress()}
"""
s=s[:i]+NEW+s[j:]
rep=[
("if(!silent&&RC.p>=RC.words.length){$('#rstate')","if(!silent&&RC.p>=RC.words.length&&S.prefs.autoNext&&RC.run&&extendRC()){paint();return}\n if(!silent&&RC.p>=RC.words.length){$('#rstate')"),
("if(x&&!x.hint){x.hint=true;paint();","if(x&&!x.hint){x.hint=true;paint();beep(520,.12);"),
("<b>${esc(sName(s))} <span class=\"mute\">${num(f)}–${num(to)}</span></b>","<b>${esc(sName(s))} <span class=\"mute\" id=\"rhead\">${num(f)}–${num(to)}</span></b>"),
("<button class=\"pill\" id=\"rHint\">","<button class=\"pill ${S.prefs.autoNext?'on':''}\" id=\"rAuto\">${ic('play')} ${tr('متابعة تلقائية','Auto-continue')}</button><button class=\"pill\" id=\"rHint\">"),
("$('#rHint').onclick=","$('#rAuto').onclick=e=>{S.prefs.autoNext=!S.prefs.autoNext;save();e.currentTarget.classList.toggle('on',S.prefs.autoNext);toast(S.prefs.autoNext?tr('المتابعة التلقائية: تشغيل — يكمل التسميع للآيات التالية دون لمس الشاشة','Auto-continue on'):tr('المتابعة التلقائية: إيقاف','Auto-continue off'))};\n $('#rHint').onclick="),
("hint:true,rHide:true","hint:true,autoNext:true,rHide:true"),
]
for a,b in rep:
    assert s.count(a)==1,('MISSING',a[:50]); s=s.replace(a,b)
open(p,'w',encoding='utf-8').write(s);print('ok')
