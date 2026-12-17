const test=require('node:test'),eng=require('../web/sync.js'),{fakeDb}=require('./fake-db.js'),{syncCases}=require('./sync-cases.js');
const mk=opt=>{const d=fakeDb();return{db:()=>d,stamp:d.stamp,ts:x=>x,now:()=>d.now(),skip:n=>d.tick(n),reads:()=>d.reads,mid:f=>{d.beforeCommit=f},offline:v=>{d.offline=v},opt}};
const C=syncCases(eng,mk);for(const k in C)test(k,async t=>{if(await C[k]()==='skip')t.skip()});
