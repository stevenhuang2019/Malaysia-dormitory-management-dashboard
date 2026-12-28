'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const d=require('./domain'),o=require('./operations'),n=require('./notifications'),xlsx=require('./xlsx');
const date=k=>d.add(d.today(),k);
function base(){
 return {
  seedVersion:2,
  apartments:[{id:'a',name:'测试公寓A'},{id:'b',name:'测试公寓B'}],
  rooms:[['a01','a','主卧'],['a02','a','次卧'],['a03','a','次卧'],['a04','a','次卧'],['b01','b','主卧'],['b02','b','次卧'],['b03','b','次卧']].map(([id,apartmentId,type])=>({id,apartmentId,name:id.toUpperCase(),type,capacity:1,active:true})),
  bookings:[
   {id:'m1',name:'住客甲',department:'项目组',gender:'男',roomId:'a01',type:'long',start:date(-30),end:'',status:'checked',requestId:'r0'},
   {id:'m2',name:'住客乙',department:'项目组',gender:'男',roomId:'a02',type:'long',start:date(-15),end:'',status:'checked',leave:{out:date(2),back:date(12)},requestId:'r0'},
   {id:'f1',name:'住客丙',department:'财务部',gender:'女',roomId:'b01',type:'short',start:date(-4),end:date(2),status:'checked',requestId:'r0'}
  ],
  requests:[],blocks:[],logs:[],contacts:[],hotels:[],violations:[],transfers:[],settings:{leadDays:2},reports:{}
 };
}

test('超期未退继续占用、预警与超时违规入账',()=>{
 const s=base();s.bookings.push({id:'od',name:'超期客',department:'生产部',gender:'女',roomId:'b02',type:'short',start:date(-10),end:date(-3),status:'checked',requestId:'r0'});
 const r=o.summary(s);
 assert.equal(r.overdue,1);assert.equal(r.alertItems.find(b=>b.id==='od').level,'overdue');
 assert.equal(d.candidates(s,{start:date(5),end:date(8),gender:'女'}).find(x=>x.id==='b02').available,false,'超期未退仍占用原房间');
 assert.equal(d.candidates(s,{start:date(5),end:date(8),gender:'女'}).find(x=>x.id==='b03').available,true);
 assert.equal(r.violations,1);assert.equal(r.violators[0].name,'超期客');assert.equal(r.violators[0].overdue,1);assert.equal(r.violators[0].hrFlag,false);
 const closed=d.apply(s,{type:'checkout',payload:{id:'od',end:date(0)}});
 const r2=o.summary(closed);assert.equal(r2.overdue,0);
 assert.equal(closed.violations.filter(v=>v.recordId==='od').length,1,'退房补记超时但不应重复');
 assert.equal(r2.violators.find(p=>p.name==='超期客').items[0].days,3);
 assert.equal(o.summary(closed,date(1)).violators.length,1,'违规台账跨日保留');
});
test('排队按先后顺序匹配且不重复占用',()=>{
 const s=base();s.rooms=[s.rooms.find(r=>r.id==='a03')];
 s.bookings=[{id:'later',name:'后住客',gender:'男',roomId:'a03',type:'short',start:date(5),end:date(9),status:'confirmed',requestId:'r0'}];
 const q={name:'排队',department:'项目组',gender:'男',type:'short',start:date(1),end:date(3),arrival:date(1),apartmentId:'',status:'queued'};
 s.requests=[{...q,id:'first',queuedAt:'2026-01-01'},{...q,id:'second',queuedAt:'2026-01-02'}];
 const plan=o.queuePlan(s);
 assert.equal(plan.first,'a03');assert.equal(plan.second,null);
 assert.throws(()=>o.operate(s,{type:'approve',payload:{id:'second',roomId:'a03'}}),/排队/);
 const next=o.operate(s,{type:'approve',payload:{id:'first',roomId:'a03'}});
 assert.equal(next.requests.find(x=>x.id==='first').status,'approved');
});
test('无房申请自动排队',()=>{
 const s=base();
 const next=o.operate(s,{type:'request',payload:{name:'测试',department:'项目',gender:'女',type:'short',start:date(1),end:date(3),arrival:date(1),apartmentId:'a'}});
 assert.equal(next.requests.at(-1).status,'queued');
});
test('CSV 模板、引号、重复及原子校验',()=>{
 const s=d.seed(),csv=o.csv([['姓名','部门','性别','人员类型','住宿开始','住宿结束','抵马日期','备注'],['测试,甲','项目','男','短期出差',date(20),date(22),date(20),'两行\n备注']]);
 assert.equal(o.parseCSV(csv)[1][0],'测试,甲');const r=o.importRequests(s,csv);assert.equal(r.count,1);assert.equal(r.state.requests.at(-1).type,'short');
 assert.throws(()=>o.importRequests(r.state,csv),/重复/);
 assert.throws(()=>o.importRequests(s,'姓名,部门,性别,人员类型,住宿开始,住宿结束,抵马日期\r\n坏数据,项目,女,短期出差,错误,错误,错误'),/第 2 行/);
 assert.equal(s.requests.length,2,'失败的导入不应修改原状态');
 assert.match(o.csv([['=1+1']]),/'=1\+1/);
});
test('Excel 模板：下拉选择、灰色提示与示例行可被自动忽略',()=>{
 const s=d.seed(),buf=xlsx.buildTemplate(s);
 assert.equal(buf.slice(0,2).toString(),'PK');
 const files=xlsx.unzip(buf),sheet=files['xl/worksheets/sheet1.xml'].toString(),styles=files['xl/styles.xml'].toString();
 assert.match(sheet,/dataValidation type="list"[^>]*sqref="C5:C304"/);
 assert.match(sheet,/dataValidation type="list"[^>]*sqref="D5:D304"/);
 assert.match(sheet,/dataValidation type="list"[^>]*sqref="I5:I304"/);
 assert.match(sheet,/男,女/);assert.match(sheet,/短期出差,长期出差/);assert.match(sheet,/Vertu 公寓1,Vertu 公寓2,待分配/);
 assert.match(sheet,/dataValidation type="date"[^>]*sqref="E5:E304"/);
 assert.match(sheet,/sqref="H5:H304"/);
 assert.match(styles,/FF8A96A3/,'灰色提示字体');
 assert.match(files['xl/worksheets/sheet2.xml'].toString(),/填写说明/);
 const rows=xlsx.readXlsx(buf);
 assert.match(rows[0][0],/填写提示/);assert.deepEqual(rows[1].slice(0,9),['姓名','部门','性别','人员类型','住宿开始','住宿结束','抵马日期','离马日期','公寓']);
 assert.equal(rows[2][0],'示例：张明');
 assert.throws(()=>o.importRows(s,rows),/只有示例或说明内容/);
 rows[4]=['表格甲','项目组','女','短期出差',date(30).replace(/-/g,'/'),date(32),date(29),'','待分配',''];
 const first=o.importRows(s,rows);assert.equal(first.count,1);
 const q1=first.state.requests.at(-1);assert.equal(q1.name,'表格甲');assert.equal(q1.apartmentId,'');assert.equal(q1.start,date(30));assert.equal(q1.type,'short');
 rows[4]=['长驻甲','压铸','男','长期出差',String(xlsx.excelSerial(date(1))),'',String(xlsx.excelSerial(date(1))),'','Vertu 公寓1',''];
 const second=o.importRows(first.state,rows);assert.equal(second.count,1);
 const q2=second.state.requests.at(-1);assert.equal(q2.name,'长驻甲');assert.equal(q2.type,'long');assert.equal(q2.apartmentId,'a');assert.equal(q2.start,date(1));assert.equal(q2.end,'');
});
test('CSV 模板仍保留 # 说明与示例，原样导入会被拦截',()=>{
 const s=d.seed(),tpl=o.requestCSV(s,true);
 assert.match(tpl,/填写说明/);assert.match(tpl,/示例：张明/);
 assert.throws(()=>o.importRequests(s,tpl),/只有示例或说明内容/);
 const real=o.csv([['真实人员','项目组','男','短期出差',date(25),date(28),date(24),'','Vertu 公寓2','正常数据']]);
 const again=o.importRequests(s,tpl.split('\r\n').concat([real.replace(/^\uFEFF/,'')]).join('\r\n'));
 assert.equal(again.count,1);assert.equal(again.state.requests.at(-1).name,'真实人员');assert.equal(again.state.requests.at(-1).apartmentId,'b');
});
test('预警设置与推送去重',()=>{
 const b0=base();b0.bookings.push({id:'f2',name:'次日到期',department:'财务部',gender:'女',roomId:'b02',type:'short',start:date(-2),end:date(1),status:'checked',requestId:'r0'});
 let s=o.operate(b0,{type:'settings',payload:{leadDays:1,emailEnabled:true,recipients:'admin@example.com'}});
 assert.equal(o.summary(s).alertItems.some(b=>b.id==='f1'),false,'提前 1 天时 2 天后到期不预警');
 const jobs=o.jobs(s,date(0),10,{email:true});assert.equal(jobs.length,2);
 s.deliveries=jobs.map(j=>({key:j.key,ok:true,at:new Date().toISOString()}));
 assert.equal(o.jobs(s,date(0),10,{email:true}).length,0);
 assert.throws(()=>o.operate(s,{type:'settings',payload:{leadDays:3}}),/天数/);
 const s2=o.operate(base(),{type:'settings',payload:{leadDays:2,emailEnabled:false,recipients:''}});
 assert.ok(o.summary(s2).alertItems.some(b=>b.id==='f1'));
});
test('邮件推送适配使用模拟服务',async()=>{
 assert.deepEqual(n.readiness({}),{email:false});
 let captured;await n.send({channel:'email',kind:'alert',text:'测试'}, {...d.seed(),settings:{recipients:'admin@example.com'}},{RESEND_API_KEY:'mock',MAIL_FROM:'test@example.com'},async(url,opts)=>{captured=JSON.parse(opts.body);return {ok:true}});
 assert.equal(captured.text,'测试');assert.deepEqual(captured.to,['admin@example.com']);
 await assert.rejects(()=>n.send({channel:'email',text:'测试'},{...d.seed(),settings:{recipients:'admin@example.com'}},{RESEND_API_KEY:'mock',MAIL_FROM:'test@example.com'},async()=>({ok:false,status:429})),/429/);
 assert.deepEqual(n.readiness({RESEND_API_KEY:'k',MAIL_FROM:'from@example.com'}),{email:true});
 let testMail;await n.send({channel:'email',kind:'test',text:'测试内容 <b>'},{...d.seed(),settings:{recipients:'a@example.com, b@example.com'}},{RESEND_API_KEY:'mock',MAIL_FROM:'from@example.com'},async(url,opts)=>{testMail=JSON.parse(opts.body);return {ok:true}});
 assert.equal(testMail.subject,'马来西亚 B&E 住宿看板 · 测试邮件');assert.match(testMail.html,/测试内容 &lt;b&gt;/);assert.equal(testMail.to.length,2);
 await assert.rejects(()=>n.send({channel:'email',kind:'test',text:'x'},{...d.seed(),settings:{recipients:''}},{RESEND_API_KEY:'mock',MAIL_FROM:'from@example.com'},async()=>({ok:true})),/收件人/);
});
test('日报历史快照：按日期倒序输出指标、违规数与下载日期',()=>{
 const s=base();s.bookings.push({id:'od',name:'超时一',department:'生产部',gender:'女',roomId:'b02',type:'short',start:date(-10),end:date(-3),status:'checked',requestId:'r0'});
 s.reports={'2025-12-31':{total:7,free:1,violations:1,hrFlagged:0,events:[{at:'x',message:'a'},{at:'y',message:'b'}]},'2026-01-01':o.summary(s,'2026-01-01')};
 const v=o.view(s);
 assert.equal(v.reportHistory[0].date,d.today());
 assert.equal('reports' in v,false);
 assert.ok(v.reportHistory.some(r=>r.date==='2025-12-31'&&r.free===1&&r.violations===1&&r.events===2));
 assert.deepEqual(v.reportDates,v.reportHistory.map(r=>r.date));
 assert.equal(v.reportHistory.find(r=>r.date===d.today()).violations,1);
 assert.ok(Array.isArray(v.reportHistory.find(r=>r.date===d.today()).hrFlagged===undefined?'x':[]));
});
test('过期排队退出并保留历史，取消申请可追溯',()=>{
 const s=base();s.requests=[{id:'q1',name:'待审',department:'项目组',gender:'男',type:'short',start:date(1),end:date(3),arrival:date(1),apartmentId:'',status:'pending'},{id:'q2',name:'排队',department:'项目组',gender:'男',type:'short',start:date(-1),end:date(1),arrival:date(-1),apartmentId:'',status:'queued',queuedAt:new Date().toISOString()}];
 const next=o.expireQueue(s);assert.equal(next.requests.find(q=>q.id==='q2').status,'expired');
 assert.equal(s.requests.find(q=>q.id==='q2').status,'queued');
 const cancelled=o.operate(next,{type:'cancelRequest',payload:{id:'q1'}});
 assert.equal(cancelled.requests.find(q=>q.id==='q1').status,'cancelled');
});
test('超期影响已确认的后续预订时列出冲突',()=>{
 const s=base();s.bookings.push({id:'od',name:'超期客',gender:'女',roomId:'b02',type:'short',start:date(-10),end:date(-3),status:'checked',requestId:'r0'});
 s.bookings.push({id:'future',roomId:'b02',name:'测试',gender:'女',type:'short',start:date(3),end:date(5),status:'confirmed',requestId:'r0'});
 assert.ok(o.conflicts(s).some(c=>c.bookingId==='future'&&c.reason==='同房冲突'));
});
test('酒店居住：计划匹配可用公寓房间、调房联动与退宿',()=>{
 const s=base();s.hotels=[{id:'g1',name:'酒店客',department:'生产部',gender:'女',type:'short',start:date(0),end:date(5),checkIn:date(0),status:'staying',requestId:'r1',reason:'公寓不可男女混住'}];
 const v=o.view(s);
 assert.equal(v.hotels[0].daysStayed,0);
 assert.deepEqual((v.hotelPlan.g1||[]).map(r=>r.id).sort(),['b02','b03']);
 assert.equal(v.summary.hotelGuests,1);assert.equal(v.summary.hotelOverdue,0);
 const moved=o.operate(s,{type:'hotelMove',payload:{id:'g1',roomId:'b02',end:date(5)}});
 assert.equal(moved.hotels[0].status,'moved');
 assert.equal(o.summary(moved).hotelGuests,0);
 assert.ok(moved.bookings.some(b=>b.name==='酒店客'&&b.roomId==='b02'&&b.status==='checked'));
 const v2=o.view(moved);assert.equal(v2.summary.hotelGuests,0);assert.deepEqual(v2.hotelPlan,{});
});
test('酒店退宿后记录退宿日期；酒店超期自动计违规并可联动 HR',()=>{
 const s=base();s.hotels=[{id:'g1',name:'酒店客',department:'生产部',gender:'女',type:'short',start:date(-6),end:date(-1),checkIn:date(-6),status:'staying',requestId:'r1',reason:'混住冲突'}];
 let r=o.summary(s);assert.equal(r.hotelGuests,1);assert.equal(r.hotelOverdue,1);
 assert.equal(r.violators[0].name,'酒店客');assert.equal(r.violators[0].overdue,1);assert.equal(r.violators[0].hrFlag,false);
 const out=o.operate(s,{type:'hotelCheckout',payload:{id:'g1',date:d.today()}});
 assert.equal(out.hotels[0].status,'checkedout');assert.equal(out.hotels[0].checkoutDate,d.today());
 assert.ok(out.violations.some(v=>v.recordId==='g1'&&v.type==='overdue'&&v.days===1));
});
test('违规与 HR 联动：未按流程申请、超时未退宿累计 2 次以上并入日报',()=>{
 let s=base();
 s=o.operate(s,{type:'directStay',payload:{name:'违规甲',department:'生产部',gender:'男',type:'short',start:date(-1),end:date(2),roomId:'a03'}});
 let list=o.violators(s).filter(p=>p.name==='违规甲');
 assert.equal(list.length,1);assert.equal(list[0].count,1);assert.equal(list[0].hrFlag,false);
 assert.equal(o.syncViolations(s),true);assert.equal(s.violations.length,1);assert.equal(o.syncViolations(s),false);
 s=o.operate(s,{type:'directStay',payload:{name:'违规甲',department:'生产部',gender:'男',type:'short',start:date(-5),end:date(-2),roomId:'a04'}});
 list=o.violators(s).filter(p=>p.name==='违规甲');const p=list[0];
 assert.ok(p.count>=2);assert.equal(p.hrFlag,true);assert.ok(p.noRequest>=2);assert.ok(p.overdue>=1);
 o.syncViolations(s);
 const sum=o.summary(s);assert.equal(sum.violators.find(x=>x.name==='违规甲').hrFlag,true);assert.ok(sum.hrFlagged>=1);
 const csv=o.reportCSV(s,d.today());
 assert.match(csv,/【违规】/);assert.match(csv,/违规甲/);assert.match(csv,/不报驻外出差补贴/);assert.match(csv,/未按流程提报申请×2/);
 assert.match(o.notificationText(s,d.today(),'digest'),/违规\/超时人员/);
 const rows=o.reportRows(sum);assert.ok(rows.some(r=>r[0]==='违规甲'));
});
test('流程节点负责人默认吴宸铭、可后台配置并随审批自动流转',()=>{
 let s=d.seed();
 assert.deepEqual(o.workflow(s).approvers,{allocate:'吴宸铭',checkin:'吴宸铭',checkout:'吴宸铭'});
 assert.equal(o.workflow(s).slaHours,24);
 s=o.operate(s,{type:'workflow',payload:{allocate:'张三',checkin:'李四',checkout:'王五',slaHours:8}});
 assert.deepEqual(o.workflow(s).approvers,{allocate:'张三',checkin:'李四',checkout:'王五'});assert.equal(o.workflow(s).slaHours,8);
 assert.throws(()=>o.operate(s,{type:'workflow',payload:{allocate:'',checkin:'李四',checkout:'王五',slaHours:8}}),/房间分配负责人/);
 assert.throws(()=>o.operate(s,{type:'workflow',payload:{allocate:'甲',checkin:'乙',checkout:'丙',slaHours:0}}),/审批时限/);
 let x=o.operate(s,{type:'request',payload:{name:'流程甲',department:'项目组',gender:'男',type:'short',start:date(5),end:date(8),arrival:date(5),apartmentId:''}});
 const q=x.requests.at(-1);
 let nodes=o.recordNodes(x,'request',q);
 assert.deepEqual(nodes.map(n=>n.key),['apply','allocate','checkin','checkout']);
 assert.equal(nodes[1].state,'current');assert.equal(nodes[1].owner,'张三');
 x=o.operate(x,{type:'approve',payload:{id:q.id,roomId:'b04'}});
 let b=x.bookings.find(y=>y.requestId===q.id);
 nodes=o.recordNodes(x,'booking',b);
 assert.equal(nodes[1].state,'done');assert.equal(nodes[1].owner,'张三');
 assert.equal(nodes[2].state,'waiting');assert.equal(nodes[2].owner,'李四');assert.equal(nodes[3].owner,'王五');
 assert.ok(x.logs[0].message.includes('流程流转')&&x.logs[0].message.includes('李四'));
 x=structuredClone(x);x.bookings.find(y=>y.id===b.id).start=date(-1);
 x=o.operate(x,{type:'checkin',payload:{id:b.id}});
 nodes=o.recordNodes(x,'booking',x.bookings.find(y=>y.id===b.id));
 assert.equal(nodes[2].state,'done');assert.equal(nodes[2].owner,'李四');assert.equal(nodes[3].state,'waiting');assert.equal(nodes[3].owner,'王五');
 x=o.operate(x,{type:'checkout',payload:{id:b.id,end:date(0)}});
 nodes=o.recordNodes(x,'booking',x.bookings.find(y=>y.id===b.id));
 assert.equal(nodes[3].state,'done');assert.equal(nodes[3].owner,'王五');
 const v=o.view(s);assert.equal(v.requests.find(r=>r.id==='imp-q1').nodes[1].owner,'张三');assert.equal(v.workflow.slaHours,8);
});
test('待审批节点逾期计入违规、HR 联动并写入日报与周报',()=>{
 const s=base();s.workflow={approvers:{allocate:'吴宸铭',checkin:'吴宸铭',checkout:'吴宸铭'},slaHours:24};
 const old=new Date(Date.now()-30*3600000).toISOString();
 const mk=(id,name)=>({id,name,department:'项目组',gender:'男',type:'short',start:date(2),end:date(4),arrival:date(2),apartmentId:'',status:'pending',createdAt:old});
 s.requests=[mk('qa','待办甲')];
 let sum=o.summary(s);
 assert.equal(sum.pendingApprovals,1);assert.equal(sum.overdueApprovals,1);
 const ap=sum.approvalItems[0];assert.equal(ap.nodeLabel,'房间分配');assert.equal(ap.owner,'吴宸铭');assert.equal(ap.overdue,true);assert.equal(ap.overdueDays,1);
 assert.ok(sum.violators.some(p=>p.name==='吴宸铭'&&p.approval===1&&!p.hrFlag));assert.equal(sum.violations,1);
 s.requests.push(mk('qb','待办乙'));
 sum=o.summary(s);const wu=sum.violators.find(p=>p.name==='吴宸铭');
 assert.equal(wu.count,2);assert.equal(wu.hrFlag,true);assert.equal(sum.hrFlagged,1);
 const csv=o.reportCSV(s,d.today());
 assert.match(csv,/审批逾期未处理×2/);assert.match(csv,/【待审批】/);assert.match(csv,/待办甲/);assert.match(csv,/不报驻外出差补贴/);
 const txt=o.notificationText(s,d.today(),'digest');assert.match(txt,/待审批节点 2 条/);assert.match(txt,/逾期 2 条/);
 const wk=o.weeklyViolations(s,d.today());assert.equal(wk.at(-1).approval,2);assert.equal(wk.at(-1).hrFlagged,1);
 const wcsv=o.weeklyCSV(s,d.today());assert.match(wcsv,/周报/);assert.match(wcsv,/审批逾期/);
 const done=o.operate(s,{type:'approve',payload:{id:'qa',roomId:'a04'}});
 assert.equal(o.pendingApprovals(done,d.today()).some(x=>x.recordId==='qa'),false);
});
test('房源排队看板联动待分配申请与酒店居住人员',()=>{
 const s=base();
 s.requests=[{id:'q1',name:'待分配甲',department:'项目组',gender:'女',type:'short',start:date(1),end:date(3),arrival:date(1),apartmentId:'',status:'pending',createdAt:new Date().toISOString()},{id:'q2',name:'排队乙',department:'项目组',gender:'女',type:'short',start:date(1),end:date(3),arrival:date(1),apartmentId:'',status:'queued',queuedAt:new Date().toISOString()}];
 s.hotels=[{id:'g1',name:'酒店丙',department:'生产部',gender:'女',type:'short',start:date(0),end:date(5),checkIn:date(0),status:'staying',createdAt:new Date().toISOString()}];
 const qb=o.queueBoard(s),sum=o.summary(s);
 assert.equal(qb.counts.unassigned,1);assert.equal(qb.counts.queued,1);assert.equal(qb.counts.hotel,1);assert.equal(qb.total,3);
 assert.equal(sum.queueTotal,3);assert.equal(sum.unassigned,1);assert.equal(sum.queued,1);assert.equal(sum.hotelGuests,1);
 assert.equal(qb.unassigned[0].owner,'吴宸铭');
 assert.equal(o.view(s).queueBoard.total,3);
});
test('v2.13 办理退宿：在住人员表、员工发起→管理员审批、管理员直接确认与驳回',()=>{
 const s=base();
 const board=o.checkoutBoard(s);
 assert.equal(board.length,3);assert.ok(board.every(x=>x.kind==='booking'&&x.pending===null));
 assert.equal(o.summary(s).checkoutPending,0);
 const s1=o.operate(s,{type:'checkoutRequest',payload:{kind:'booking',id:'f1',date:date(0)}},'staff');
 const c1=s1.checkouts[0];
 assert.equal(c1.status,'pending');assert.equal(c1.requestedByRole,'staff');assert.equal(c1.requestedBy,'员工');
 assert.equal(s1.bookings.find(b=>b.id==='f1').status,'checked','审批前保持入住、不释放房间');
 assert.equal(o.summary(s1).checkoutPending,1);
 assert.equal(o.checkoutBoard(s1).find(x=>x.id==='f1').pending.id,c1.id);
 assert.equal(o.view(s1).checkoutRequests.length,1);
 assert.throws(()=>o.operate(s1,{type:'checkoutRequest',payload:{kind:'booking',id:'f1',date:date(0)}},'staff'),/待审批/);
 assert.throws(()=>o.operate(s1,{type:'approveCheckout',payload:{id:c1.id}},'staff'),/管理员权限/);
 assert.throws(()=>o.operate(s1,{type:'rejectCheckout',payload:{id:c1.id,reason:'x'}},'staff'),/管理员权限/);
 const s2=o.operate(s1,{type:'approveCheckout',payload:{id:c1.id}},'admin');
 assert.equal(s2.bookings.find(b=>b.id==='f1').status,'closed','管理员通过后办理退房并释放房间');
 assert.equal(s2.checkouts.find(c=>c.id===c1.id).status,'approved');
 assert.equal(o.summary(s2).checkoutPending,0);
 assert.equal(o.checkoutBoard(s2).some(x=>x.id==='f1'),false);
 assert.ok(o.checkoutHistory(s2).some(c=>c.id===c1.id&&c.status==='approved'));
 assert.throws(()=>o.operate(s2,{type:'approveCheckout',payload:{id:c1.id}},'admin'),/不存在或已处理/);
 const s4=o.operate(s1,{type:'rejectCheckout',payload:{id:c1.id,reason:'日期有误'}},'admin');
 assert.equal(s4.checkouts.find(c=>c.id===c1.id).status,'rejected');
 assert.equal(s4.checkouts.find(c=>c.id===c1.id).rejectReason,'日期有误');
 assert.equal(s4.bookings.find(b=>b.id==='f1').status,'checked');
 assert.equal(o.summary(s4).checkoutPending,0);
 const s3=o.operate(s,{type:'checkoutRequest',payload:{kind:'booking',id:'m1',date:date(0)}},'admin');
 assert.equal(s3.bookings.find(b=>b.id==='m1').status,'closed','管理员发起直接确认生效');
 assert.equal(s3.checkouts[0].status,'approved');assert.equal(s3.checkouts[0].auto,true);assert.equal(s3.checkouts[0].requestedByRole,'admin');
 assert.throws(()=>o.operate(s,{type:'checkoutRequest',payload:{kind:'booking',id:'f1',date:date(1)}},'staff'),/不能晚于今天/);
 assert.throws(()=>o.operate(s,{type:'checkoutRequest',payload:{kind:'booking',id:'nodoor',date:date(0)}},'staff'),/不在住/);
 const sh=structuredClone(s);sh.hotels=[{id:'h1',name:'酒店客',department:'项目组',gender:'男',type:'short',start:date(-2),end:date(1),checkIn:date(-2),status:'staying',createdAt:new Date().toISOString()}];
 assert.equal(o.checkoutBoard(sh).find(x=>x.id==='h1').roomName,'酒店居住');
 const hs1=o.operate(sh,{type:'checkoutRequest',payload:{kind:'hotel',id:'h1',date:date(0)}},'staff');
 assert.equal(o.summary(hs1).checkoutPending,1);
 const hs2=o.operate(hs1,{type:'approveCheckout',payload:{id:hs1.checkouts[0].id}},'admin');
 assert.equal(hs2.hotels[0].status,'checkedout');assert.equal(hs2.hotels[0].checkoutDate,date(0));
 assert.equal(o.checkoutBoard(hs2).some(x=>x.id==='h1'),false);
});
