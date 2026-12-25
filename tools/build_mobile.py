"""OLD. Use tools/build_mobile.ps1: this script does not add the Content-Security-Policy."""
raise SystemExit('Use tools/build_mobile.ps1 (this old script would drop the security policy)')
import json, shutil, os
ROOT='/mnt/user-data/outputs/athar'
s=open(f'{ROOT}/web/index.html',encoding='utf-8').read()
WS=r"""function webSpeech(){const R=window.SpeechRecognition||window.webkitSpeechRecognition;if(!R)return null;let r=null,fin=null,par=null,st=null,want=false;
 const mk=()=>{r=new R();r.lang='ar-SA';r.continuous=true;r.interimResults=true;
  r.onresult=e=>{let p='';for(let i=e.resultIndex;i<e.results.length;i++){const x=e.results[i];if(x.isFinal){if(fin)fin({text:x[0].transcript})}else p+=x[0].transcript}if(par)par({text:p})};
  r.onerror=e=>{if(e.error==='not-allowed'||e.error==='service-not-allowed'){want=false;if(st)st({state:'idle',reason:'not_granted'})}};
  r.onend=()=>{if(want){try{r.start();return}catch(e){}}if(st)st({state:'idle',reason:'stopped'})}};
 return {start(){want=true;mk();r.start();return Promise.resolve()},stop(){want=false;try{if(r)r.stop()}catch(e){}return Promise.resolve()},onFinal(f){fin=f},onPartial(f){par=f},onState(f){st=f}}}
function wireDict(d){DICT=d;try{DICT.onFinal(({text})=>handleText(text||''));DICT.onPartial(({text})=>partialText(text||''));DICT.onState(({state})=>{if(RC&&state==='idle'&&RC.run){closeSeg();setRun(false)}})}catch(e){}const n=$('#rnoDict');if(n)n.hidden=true}
function initWebSpeech(){const w=webSpeech();if(w)wireDict(w)}
if('serviceWorker' in navigator){const hadSW=!!navigator.serviceWorker.controller;let reloaded=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadSW&&!reloaded){reloaded=true;location.reload()}});addEventListener('load',()=>navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{}))}
"""
rep=[
('<meta name="viewport" content="width=device-width, initial-scale=1">',
 '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<link rel="manifest" href="manifest.json">\n<meta name="theme-color" content="#0f0f10">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n<meta name="apple-mobile-web-app-title" content="أثر">\n<link rel="apple-touch-icon" href="icon-180.png">\n<link rel="icon" href="icon-192.png">'),
('.hdr{position:sticky;top:0;z-index:20;background:var(--bg)}','.hdr{position:sticky;top:0;z-index:20;background:var(--bg);padding-top:env(safe-area-inset-top)}\nmain{padding-bottom:calc(100px + env(safe-area-inset-bottom))!important}\n.sheet{padding-bottom:calc(28px + env(safe-area-inset-bottom))}'),
('تنبيه صادق: التعرف يعتمد على خدمة عامة لتحويل الكلام إلى نص (من Claude)','تنبيه صادق: التعرف يعتمد على خدمة تحويل الكلام إلى نص الموجودة في متصفح جهازك'),
('التعرف على الصوت غير متاح في هذا العرض (يعمل في متصفح Chrome أو تطبيق Claude على الكمبيوتر وأنت مسجّل الدخول).','التعرف على الصوت غير متاح في هذا المتصفح. على الآيفون: افتح أثر من Safari واسمح باستخدام الميكروفون والتعرف على الكلام.'),
('المجموعات تحتاج تسجيل الدخول إلى Claude لحفظ البيانات المشتركة، وهي غير متاحة في هذا العرض.','المجموعات تحتاج خادماً لحفظ البيانات المشتركة بين الأعضاء، وسنربطها في المرحلة القادمة. باقي التطبيق يعمل كاملاً على جهازك.'),
('يُحفظ في متصفحك، ويُزامَن بشكل خاص مع حسابك في Claude عند تسجيل الدخول، ولا يراه غيرك.','يُحفظ على جهازك فقط، ولا يراه غيرك.'),
('وضع الضيف — التقدم محفوظ في هذا المتصفح فقط','تقدمك محفوظ على هذا الجهاز'),
('/* ===== البدء ===== */','/* ===== التعرف على الصوت من المتصفح (نسخة الجوال) ===== */\n'+WS+'\n/* ===== البدء ===== */'),
('(async()=>{try{if(!window.claude||!window.claude.use)return;','(async()=>{try{if(!window.claude||!window.claude.use){initWebSpeech();return}'),
("if(dict){DICT=dict;try{","if(!dict)initWebSpeech();if(dict){DICT=dict;try{"),
("نسخة الويب التجريبية','Web preview')} 0.2","نسخة الجوال','Mobile')} 0.4"),
]
for a,b in rep:
    assert s.count(a)==1,('MISSING',a[:50]); s=s.replace(a,b)
M=f'{ROOT}/mobile'; os.makedirs(M,exist_ok=True)
open(f'{M}/index.html','w',encoding='utf-8').write(s)
for f in ('quran.json','tafsir.json','hafs.json'): shutil.copy(f'{ROOT}/web/{f}',f'{M}/{f}')
sw=open(f'{M}/sw.js').read() if os.path.exists(f'{M}/sw.js') else ''
import re
open(f'{M}/sw.js','w').write(re.sub(r"const C='athar-v\d+'","const C='athar-v10'",sw))
print('built mobile', len(s))
