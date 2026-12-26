'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const d=require('./domain'),o=require('./operations'),n=require('./notifications');
const date=k=>d.add(d.today(),k);
test('超期未退继续占用且进入红色预警',()=>{
 const s=d.seed(),r=o.summary(s);
 assert.equal(r.overdue,1);assert.equal(r.alertItems.find(b=>b.id==='b7').level,'overdue');
 assert.equal(d.candidates(s,{start:date(5),end:date(8),gender:'女'}).find(r=>r.id==='b03').available,false);
 const closed=d.apply(s,{type:'checkout',payload:{id:'b7',end:date(0)}});
 assert.equal(o.summary(closed).overdue,0);
 assert.equal(d.candidates(closed,{start:date(1),end:date(3),gender:'女'}).find(r=>r.id==='b03').available,true);
});
test('排队按先后顺序匹配且不重复占用',()=>{
 const s=d.seed();s.rooms=[s.rooms.find(r=>r.id==='a02')];s.bookings=[s.bookings.find(b=>b.id==='b2')];
 const q=s.requests.find(q=>q.id==='q2');s.requests=[{...q,id:'first',queuedAt:'2026-01-01'},{...q,id:'second',queuedAt:'2026-01-02'}];
 assert.equal(o.queuePlan(s).first,'a02');assert.equal(o.queuePlan(s).second,null);
 assert.throws(()=>o.operate(s,{type:'approve',payload:{id:'second',roomId:'a02'}}),/排队/);
 const next=o.operate(s,{type:'approve',payload:{id:'first',roomId:'a02'}});
 assert.equal(next.requests[0].status,'approved');
});
test('无房申请自动排队',()=>{
 const s=d.seed(),next=o.operate(s,{type:'request',payload:{name:'测试',department:'项目',gender:'女',type:'short',start:date(1),end:date(3),arrival:date(1),apartmentId:'a'}});
 assert.equal(next.requests.at(-1).status,'queued');
});
test('CSV 模板、引号、重复及原子校验',()=>{
 const s=d.seed(),csv=o.csv([['姓名','部门','性别','人员类型','住宿开始','住宿结束','抵马日期','备注'],['测试,甲','项目','男','短期出差',date(20),date(22),date(20),'两行\n备注']]);
 assert.equal(o.parseCSV(csv)[1][0],'测试,甲');const r=o.importRequests(s,csv);assert.equal(r.count,1);
 assert.throws(()=>o.importRequests(r.state,csv),/重复/);
 assert.throws(()=>o.importRequests(s,csv+'\r\n坏数据,项目,女,短期出差,错误,错误,错误'),/第 3 行/);
 assert.equal(s.requests.length,3);
 assert.match(o.csv([['=1+1']]),/'=1\+1/);
});
test('预警设置与推送去重',()=>{
 let s=o.operate(d.seed(),{type:'settings',payload:{leadDays:1,emailEnabled:true,recipients:'admin@example.com'}});
 assert.equal(o.summary(s).alertItems.some(b=>b.id==='b8'),false);
 const jobs=o.jobs(s,date(0),10,{email:true});assert.equal(jobs.length,2);
 s.deliveries=jobs.map(j=>({key:j.key,ok:true,at:new Date().toISOString()}));
 assert.equal(o.jobs(s,date(0),10,{email:true}).length,0);
 assert.throws(()=>o.operate(s,{type:'settings',payload:{leadDays:3}}),/天数/);
});
test('邮件推送适配使用模拟服务',async()=>{
 assert.deepEqual(n.readiness({}),{email:false});
 let captured;await n.send({channel:'email',kind:'alert',text:'测试'}, {...d.seed(),settings:{recipients:'admin@example.com'}},{RESEND_API_KEY:'mock',MAIL_FROM:'test@example.com'},async(url,opts)=>{captured=JSON.parse(opts.body);return {ok:true}});
 assert.equal(captured.text,'测试');assert.deepEqual(captured.to,['admin@example.com']);
 await assert.rejects(()=>n.send({channel:'email',text:'测试'},d.seed(),{RESEND_API_KEY:'mock',MAIL_FROM:'test@example.com'},async()=>({ok:false,status:429})),/429/);
});
test('过期排队退出并保留历史，取消申请可追溯',()=>{
 const s=d.seed();s.requests.find(q=>q.id==='q2').start=date(-1);
 const next=o.expireQueue(s);assert.equal(next.requests.find(q=>q.id==='q2').status,'expired');
 assert.equal(s.requests.find(q=>q.id==='q2').status,'queued');
 const cancelled=o.operate(next,{type:'cancelRequest',payload:{id:'q1'}});
 assert.equal(cancelled.requests.find(q=>q.id==='q1').status,'cancelled');
});
test('超期影响已确认的后续预订时列出冲突',()=>{
 const s=d.seed();s.bookings.push({id:'future',roomId:'b03',name:'测试',gender:'女',type:'short',start:date(3),end:date(5),status:'confirmed'});
 assert.ok(o.conflicts(s).some(c=>c.bookingId==='future'&&c.reason==='同房冲突'));
});
