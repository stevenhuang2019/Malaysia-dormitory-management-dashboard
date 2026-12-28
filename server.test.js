'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),xlsx=require('./xlsx');
test('HTTP 导入导出、共享状态与实时事件',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'residence-test-'));
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir};
 delete env.RESEND_API_KEY;delete env.MAIL_FROM;delete env.DATABASE_URL;delete env.REQUIRE_DATABASE;
 const child=spawn(process.execPath,['server.js'],{cwd:__dirname,env,stdio:['ignore','pipe','pipe']});
 let reader;
 try{
  const port=await new Promise((resolve,reject)=>{child.stdout.once('data',d=>resolve(String(d).match(/:(\d+)/)[1]));child.once('error',reject);child.once('exit',code=>reject(Error('服务提前退出 '+code)));});
  const base='http://127.0.0.1:'+port;
  const get=async p=>(await fetch(base+p)).json();
  const post=async(p,v)=>fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v)});
  const st0=await get('/api/state');
  assert.equal(st0.summary.total,8);assert.equal(st0.bookings.length,7);assert.equal(st0.requests.length,2);
  assert.ok(st0.bookings.some(b=>b.name==='吴宸铭')&&st0.bookings.some(b=>b.name==='金业华'));
  assert.equal(st0.bookings.some(b=>/测试|周晨/.test(b.name)),false,'旧测试数据已清除');
  assert.ok(Array.isArray(st0.hotels)&&Array.isArray(st0.violations));
  assert.ok(st0.workflow&&st0.workflow.approvers.allocate==='吴宸铭'&&st0.workflow.approvers.checkin==='吴宸铭'&&st0.workflow.approvers.checkout==='吴宸铭'&&st0.workflow.slaHours===24);
  assert.ok(st0.requests.every(q=>Array.isArray(q.nodes)&&q.nodes.length===4&&q.nodes[1].label==='房间分配'&&q.nodes[1].owner==='吴宸铭'&&q.nodes[1].state==='current'));
  assert.equal(st0.summary.queueTotal,2);assert.equal(st0.queueBoard.total,2);assert.equal(st0.summary.unassigned,2);
  const stream=await fetch(base+'/api/events');reader=stream.body.getReader();await reader.read();
  const response=await post('/api/action',{type:'apartment',payload:{name:'测试公寓'}});
  assert.equal(response.status,200);assert.match(new TextDecoder().decode((await reader.read()).value),/update/);
  assert.equal((await get('/api/state')).apartments.length,3);
  const tplRes=await fetch(base+'/api/export?kind=template');
  assert.equal(tplRes.status,200);assert.match(tplRes.headers.get('content-type')||'',/spreadsheetml/);
  const tplBuf=Buffer.from(await tplRes.arrayBuffer());assert.equal(tplBuf.slice(0,2).toString(),'PK');
  const files=xlsx.unzip(tplBuf),sheet=files['xl/worksheets/sheet1.xml'].toString();
  assert.match(sheet,/dataValidation type="list"[^>]*sqref="I5:I304"/);
  const template=await (await fetch(base+'/api/export?kind=template&format=csv')).text();assert.match(template,/住宿开始/);
  assert.equal((await post('/api/import',{csv:template,commit:false})).status,400);
  assert.equal((await post('/api/import',{xlsx:tplBuf.toString('base64'),name:'模板.xlsx',commit:false})).status,400,'仅含示例的模板应被拦截');
  const rowXml=vals=>'<row r="5" ht="21" customHeight="1">'+vals.map((v,i)=>'<c r="'+String.fromCharCode(65+i)+'5" s="4" t="inlineStr"><is><t>'+v+'</t></is></c>').join('')+'</row>';
  files['xl/worksheets/sheet1.xml']=Buffer.from(sheet.replace(/<row r="5"[^>]*>[\s\S]*?<\/row>/,rowXml(['表单甲','项目组','女','短期出差','2027-02-01','2027-02-10','2027-01-30','2027-02-11','待分配','接口测试'])));
  const zbuf=xlsx.zip(Object.entries(files).map(([name,data])=>({name,data})));
  const check=await post('/api/import',{xlsx:zbuf.toString('base64'),name:'名单.xlsx',commit:false});
  assert.equal(check.status,200);assert.equal((await check.json()).count,1);
  assert.equal((await get('/api/state')).requests.length,2,'校验模式不应写入');
  const commit=await post('/api/import',{xlsx:zbuf.toString('base64'),name:'名单.xlsx',commit:true});
  assert.equal(commit.status,200);assert.equal((await commit.json()).count,1);
  const afterImport=await get('/api/state');const qa=afterImport.requests.find(x=>x.name==='表单甲');
  assert.ok(qa);assert.equal(qa.apartmentId,'');assert.equal(qa.start,'2027-02-01');assert.equal(afterImport.requests.length,3);
  assert.equal((await post('/api/import',{xlsx:zbuf.toString('base64'),name:'名单.xlsx',commit:false})).status,400,'重复导入应被拦截');
  assert.equal((await fetch(base+'/api/export?kind=report')).status,200);
  const wk=await (await fetch(base+'/api/export?kind=weekly')).text();assert.match(wk,/周报/);assert.match(wk,/审批逾期/);
  const testMail=await post('/api/test-email',{});
  assert.equal(testMail.status,400);assert.match((await testMail.json()).error,/邮件服务未配置/);
 }finally{if(reader)await reader.cancel();child.kill();await new Promise(resolve=>child.once('close',resolve));fs.rmSync(dir,{recursive:true,force:true});}
});
test('账号登录、角色权限、退出与进度步骤',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'residence-auth-'));
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir,ADMIN_PASSWORD:'Adm1n#Test',STAFF_PASSWORD:'Staff#Test'};
 delete env.RESEND_API_KEY;delete env.MAIL_FROM;delete env.DATABASE_URL;delete env.REQUIRE_DATABASE;
 const child=spawn(process.execPath,['server.js'],{cwd:__dirname,env,stdio:['ignore','pipe','pipe']});
 try{
  const port=await new Promise((resolve,reject)=>{child.stdout.once('data',d=>resolve(String(d).match(/:(\d+)/)[1]));child.once('error',reject);child.once('exit',c=>reject(Error('服务提前退出 '+c)));});
  const base='http://127.0.0.1:'+port;
  const unauth=await fetch(base+'/api/state');assert.equal(unauth.status,401);assert.equal(unauth.headers.get('www-authenticate'),null);
  assert.equal((await fetch(base+'/')).status,200);
  const login=async(u,p)=>{const r=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:u,password:p})});return {r,cookie:(r.headers.get('set-cookie')||'').split(';')[0]};};
  assert.equal((await login('STAFF','wrong')).r.status,400);
  const staff=await login('STAFF','Staff#Test');assert.equal(staff.r.status,200);assert.equal((await staff.r.json()).role,'staff');
  const st=await (await fetch(base+'/api/state',{headers:{Cookie:staff.cookie}})).json();
  assert.equal(st.role,'staff');assert.equal(st.requests.length,0);assert.ok(st.contacts.some(c=>c.name==='吴宸铭'&&c.alt==='017969-1177'));
  assert.equal(st.queueBoard.total,0);assert.equal(st.summary.approvalItems.length,0);assert.equal(st.summary.pendingApprovals,0);
  assert.ok(Array.isArray(st.checkoutBoard)&&st.checkoutBoard.length>=1,'员工可查看在住人员信息表');assert.equal(st.checkoutBoard[0].name.length>0,true);assert.equal(st.checkoutRequests.length,0);assert.equal(st.checkoutHistory.length,0);
  assert.equal((await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json',Cookie:staff.cookie},body:JSON.stringify({type:'workflow',payload:{allocate:'员工改',checkin:'甲',checkout:'乙',slaHours:1}})})).status,400);
  assert.equal((await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json',Cookie:staff.cookie},body:JSON.stringify({type:'apartment',payload:{name:'员工不可建'}})})).status,400);
  const admin=await login('ADMIN','Adm1n#Test');assert.equal(admin.r.status,200);assert.equal((await admin.r.json()).role,'admin');
  const adm=await (await fetch(base+'/api/state',{headers:{Cookie:admin.cookie}})).json();
  assert.equal(adm.requests.length,2);assert.ok(adm.rooms.every(r=>r.capacity>=1));assert.equal(adm.contacts[0].phone,'13612717862');
  assert.ok(Array.isArray(adm.hotels)&&adm.requests.every(r=>r.status==='pending'&&r.apartmentId===''));
  const q=await (await fetch(base+'/api/progress?name='+encodeURIComponent('赖兰兰'),{headers:{Cookie:admin.cookie}})).json();
  assert.equal(q[0].done,1);assert.equal(q[0].ended,'');assert.equal(q[0].room,'');
  assert.equal(q[0].nodeLabel,'房间分配');assert.equal(q[0].nodeOwner,'吴宸铭');assert.equal(q[0].nodes[1].state,'current');assert.equal(q[0].nodes[2].owner,'吴宸铭');
  const wfRes=await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json',Cookie:admin.cookie},body:JSON.stringify({type:'workflow',payload:{allocate:'测试负责人',checkin:'吴宸铭',checkout:'吴宸铭',slaHours:12}})});
  assert.equal(wfRes.status,200);const wfState=await wfRes.json();
  assert.equal(wfState.workflow.approvers.allocate,'测试负责人');assert.equal(wfState.workflow.slaHours,12);
  assert.equal(wfState.requests.find(x=>x.id==='imp-q1').nodes[1].owner,'测试负责人');
  const mytToday=require('./domain').today();
  const coReq=await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json',Cookie:staff.cookie},body:JSON.stringify({type:'checkoutRequest',payload:{kind:'booking',id:'imp-03',date:mytToday}})});
  assert.equal(coReq.status,200);
  const coState=await coReq.json();
  assert.equal(coState.bookings.find(b=>b.id==='imp-03').status,'checked','员工发起退宿后需管理员审批，不直接退房');
  const pend=coState.checkoutBoard.find(x=>x.id==='imp-03').pending;assert.ok(pend&&pend.id&&pend.date===mytToday);
  const adminBoard=await (await fetch(base+'/api/state',{headers:{Cookie:admin.cookie}})).json();
  assert.equal(adminBoard.checkoutRequests.length,1);assert.equal(adminBoard.summary.checkoutPending,1);
  const approveRes=await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json',Cookie:admin.cookie},body:JSON.stringify({type:'approveCheckout',payload:{id:pend.id}})});
  assert.equal(approveRes.status,200);
  const apState=await approveRes.json();
  assert.equal(apState.bookings.find(b=>b.id==='imp-03').status,'closed','管理员审批通过后办理退房并释放房间');
  assert.equal(apState.checkoutRequests.length,0);assert.equal(apState.summary.checkoutPending,0);
  const directRes=await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json',Cookie:admin.cookie},body:JSON.stringify({type:'checkoutRequest',payload:{kind:'booking',id:'imp-02',date:mytToday}})});
  assert.equal(directRes.status,200);const directState=await directRes.json();
  assert.equal(directState.bookings.find(b=>b.id==='imp-02').status,'closed','管理员发起直接确认生效');
  assert.ok(directState.checkoutHistory.some(c=>c.name==='唐成双'&&c.auto===true&&c.status==='approved'));
  await fetch(base+'/api/logout',{method:'POST',headers:{Cookie:admin.cookie,'Content-Type':'application/json'},body:'{}'});
  assert.equal((await fetch(base+'/api/state',{headers:{Cookie:admin.cookie}})).status,401);
  const basic=await fetch(base+'/api/state',{headers:{Authorization:'Basic '+Buffer.from('admin:Adm1n#Test').toString('base64')}});assert.equal(basic.status,200);
 }finally{child.kill();await new Promise(r=>child.once('close',r));fs.rmSync(dir,{recursive:true,force:true});}
});
test('会话持久化：重启后保持登录，退出后立即失效',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'residence-session-'));
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir,ADMIN_PASSWORD:'Adm1n#Test',STAFF_PASSWORD:'Staff#Test'};
 delete env.RESEND_API_KEY;delete env.MAIL_FROM;delete env.DATABASE_URL;delete env.REQUIRE_DATABASE;
 let child;
 async function start(){
  child=spawn(process.execPath,['server.js'],{cwd:__dirname,env,stdio:['ignore','pipe','pipe']});
  return new Promise((resolve,reject)=>{child.stdout.once('data',d=>resolve('http://127.0.0.1:'+String(d).match(/:(\d+)/)[1]));child.once('error',reject);child.once('exit',c=>reject(Error('服务提前退出 '+c)));});
 }
 async function stop(){if(child&&child.exitCode===null){const done=new Promise(r=>child.once('close',r));child.kill();await done;}}
 const login=async(base,u,p)=>{const r=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:u,password:p})});return (r.headers.get('set-cookie')||'').split(';')[0];};
 try{
  let base=await start();
  const adminCookie=await login(base,'ADMIN','Adm1n#Test'),staffCookie=await login(base,'STAFF','Staff#Test');
  assert.equal((await fetch(base+'/api/state',{headers:{Cookie:adminCookie}})).status,200);
  await stop();base=await start();
  const afterAdmin=await fetch(base+'/api/state',{headers:{Cookie:adminCookie}});assert.equal(afterAdmin.status,200);assert.equal((await afterAdmin.json()).role,'admin');
  const afterStaff=await fetch(base+'/api/state',{headers:{Cookie:staffCookie}});assert.equal(afterStaff.status,200);assert.equal((await afterStaff.json()).role,'staff');
  const raw=fs.readFileSync(path.join(dir,'sessions.json'),'utf8');
  assert.ok(raw.includes('"role":"admin"')&&raw.includes('"role":"staff"'));
  assert.equal(raw.includes(adminCookie.split('=')[1]),false,'会话文件不应保存明文令牌');
  await fetch(base+'/api/logout',{method:'POST',headers:{Cookie:adminCookie,'Content-Type':'application/json'},body:'{}'});
  assert.equal((await fetch(base+'/api/state',{headers:{Cookie:adminCookie}})).status,401);
  await stop();base=await start();
  assert.equal((await fetch(base+'/api/state',{headers:{Cookie:adminCookie}})).status,401);
  assert.equal((await fetch(base+'/api/state',{headers:{Cookie:staffCookie}})).status,200);
 }finally{await stop();fs.rmSync(dir,{recursive:true,force:true});}
});
test('空台账初始化、重启持久化与备份',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'residence-persist-'));
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir,INITIAL_DATA:'empty'};
 delete env.RESEND_API_KEY;delete env.MAIL_FROM;delete env.DATABASE_URL;delete env.REQUIRE_DATABASE;
 let child;
 async function start(){
  child=spawn(process.execPath,['server.js'],{cwd:__dirname,env,stdio:['ignore','pipe','pipe']});
  return new Promise((resolve,reject)=>{child.stdout.once('data',d=>resolve('http://127.0.0.1:'+String(d).match(/:(\d+)/)[1]));child.once('error',reject);child.once('exit',c=>reject(Error('退出 '+c)));});
 }
 async function stop(){if(child&&child.exitCode===null){const done=new Promise(r=>child.once('close',r));child.kill();await done;}}
 try{
  let base=await start();let s=await (await fetch(base+'/api/state')).json();assert.equal(s.bookings.length,0);
  assert.equal((await fetch(base+'/health')).status,200);
  await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'apartment',payload:{name:'重启测试'}})});
  await stop();base=await start();s=await (await fetch(base+'/api/state')).json();assert.ok(s.apartments.some(a=>a.name==='重启测试'));assert.equal(s.workflow&&s.workflow.slaHours,24);
  const {execFileSync}=require('node:child_process');
  execFileSync(process.execPath,['scripts/backup.js',path.join(dir,'copies')],{cwd:__dirname,env});
  assert.equal(fs.readdirSync(path.join(dir,'copies')).length,1);
 }finally{await stop();fs.rmSync(dir,{recursive:true,force:true});}
});
test('旧版数据升级：清除旧测试数据并保留设置与联系人',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'residence-migrate-'));
 fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify({seedVersion:1,apartments:[{id:'a',name:'旧公寓'}],rooms:[{id:'a01',apartmentId:'a',name:'A01',capacity:1,active:true}],bookings:[{id:'old1',name:'测试甲',department:'测试',gender:'男',roomId:'a01',type:'short',start:'2026-01-01',end:'2026-01-05',status:'checked'}],requests:[{id:'oldq',name:'测试乙',status:'pending'}],blocks:[],logs:[],contacts:[{name:'老管理员',role:'住房管理员',phone:'13800000000',alt:''}],settings:{leadDays:3,emailEnabled:false,recipients:'ops@example.com'}}));
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir};delete env.RESEND_API_KEY;delete env.MAIL_FROM;delete env.DATABASE_URL;delete env.REQUIRE_DATABASE;
 const child=spawn(process.execPath,['server.js'],{cwd:__dirname,env,stdio:['ignore','pipe','pipe']});
 try{
  const port=await new Promise((resolve,reject)=>{child.stdout.once('data',d=>resolve(String(d).match(/:(\d+)/)[1]));child.once('error',reject);child.once('exit',c=>reject(Error('服务提前退出 '+c)));});
  const s=await (await fetch('http://127.0.0.1:'+port+'/api/state')).json();
  assert.equal(s.seedVersion,2);
  assert.equal(s.apartments.length,2);assert.equal(s.bookings.length,7);assert.equal(s.requests.length,2);
  assert.equal(s.bookings.some(b=>/测试/.test(b.name))||s.requests.some(q=>/测试/.test(q.name)),false);
  assert.ok(s.bookings.some(b=>b.name==='吴宸铭'&&b.roomId==='a01'));
  assert.equal(s.settings.leadDays,3);assert.equal(s.settings.recipients,'ops@example.com');
  assert.equal(s.contacts[0].name,'老管理员');
  assert.match(s.logs[0].message,/版本升级/);
  assert.ok(Array.isArray(s.hotels)&&Array.isArray(s.violations)&&Array.isArray(s.transfers));
  assert.equal(s.workflow&&s.workflow.approvers.allocate,'吴宸铭');
 }finally{child.kill();await new Promise(r=>child.once('close',r));fs.rmSync(dir,{recursive:true,force:true});}
});
