'use strict';
const http=require('node:http'),path=require('node:path'),crypto=require('node:crypto');
const {seed,defaultContacts,candidates,valid,today,add}=require('./domain');
const ops=require('./operations'),notify=require('./notifications'),xlsx=require('./xlsx'),{createStore}=require('./storage');
const store=createStore(), channels=notify.readiness(), clients=new Set(), APP_VERSION=require('./package.json').version;
const sessions=new Map(), loginFails=new Map(), SESSION_MS=7*86400000;
let state=null, writes=Promise.resolve(), running=false,lastDate=today();
const SEED_VERSION=2;
function initialState(){const s=seed();if(process.env.INITIAL_DATA==='empty'){s.bookings=[];s.requests=[];s.blocks=[];s.logs=[];s.hotels=[];s.violations=[];s.transfers=[];}return s;}
function migrateLoaded(s){
 if((s.seedVersion||0)<SEED_VERSION){
  const fresh=seed();
  if(s.settings)fresh.settings=s.settings;
  if(Array.isArray(s.contacts)&&s.contacts.length)fresh.contacts=s.contacts;
  fresh.logs=[{id:'migrate-'+Date.now(),at:new Date().toISOString(),type:'seed',message:'版本升级：已清除旧测试数据并导入正式住宿名单 9 人（7 人已分配房间，2 人待分配）'}];
  return fresh;
 }
 return s;
}
function snapshot(s,date=today()){const d=date||today();s.reports||={};s.reports[d]=ops.summary(s,d);}
function pruneReports(s){const cut=add(today(),-180);for(const k of Object.keys(s.reports||{}))if(k<cut)delete s.reports[k];}
const sessionKey=token=>crypto.createHash('sha256').update(String(token)).digest('hex');
function broadcast(){for(const c of clients)c.write('event: update\ndata: {}\n\n');}
function mutate(fn){
 const task=writes.then(async()=>{
  const next=fn(state);ops.syncViolations(next);snapshot(next);
  try{await store.save(next);}catch(e){
   if(e.code==='STALE_STATE'){const latest=await store.load();if(latest){state=latest;broadcast();}}
   throw e;
  }
  state=next;broadcast();return state;
 });
 writes=task.catch(()=>{});return task;
}
const jsFile=n=>[n,'text/javascript; charset=utf-8'];
const staticFiles={'/extra.js':jsFile('extra.js'),'/timeline.js':jsFile('timeline.js'),'/core.js':jsFile('core.js'),'/rooms.js':jsFile('rooms.js'),'/calendar.js':jsFile('calendar.js'),'/overview.js':jsFile('overview.js'),'/pages.js':jsFile('pages.js'),'/actions.js':jsFile('actions.js'),'/app.js':jsFile('app.js'),'/auth.js':jsFile('auth.js'),'/':['index.html','text/html; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
function json(res,status,obj){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj));}
function download(res,name,body){res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name)});res.end(body);}
const PW={admin:process.env.ADMIN_PASSWORD,staff:process.env.STAFF_PASSWORD};
function cookieOf(req,name){const raw=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='));return raw?decodeURIComponent(raw.slice(name.length+1)):'';}
function roleOf(req){
 if(!PW.admin)return 'admin';
 const token=cookieOf(req,'residence_sid'),sess=token&&sessions.get(sessionKey(token));
 if(sess){if(sess.exp>Date.now())return sess.role;sessions.delete(sessionKey(token));}
 const t=Buffer.from((req.headers.authorization||'').replace(/^Basic /,''),'base64').toString(),i=t.indexOf(':'),u=t.slice(0,i).trim().toLowerCase();
 if(['admin','staff'].includes(u)&&PW[u]&&t.slice(i+1)===PW[u])return u;
 return null;
}
function loginRole(req,p){
 const ip=req.socket.remoteAddress||'unknown',now=Date.now(),fail=loginFails.get(ip);
 if(fail&&fail.until>now&&fail.count>=10)throw Error('尝试次数过多，请 10 分钟后再试');
 const u=String(p.username||'').trim().toLowerCase(),pw=String(p.password||''),ok=!PW.admin||(['admin','staff'].includes(u)&&PW[u]&&pw===PW[u]);
 if(!ok){loginFails.set(ip,{count:(fail&&fail.until>now?fail.count:0)+1,until:now+600000});throw Error('账号或密码错误，请检查后重试');}
 loginFails.delete(ip);return PW.admin?u:'admin';
}
function cookieHeader(req,token,maxAge){return 'residence_sid='+token+'; HttpOnly; Path=/; SameSite=Lax; Max-Age='+maxAge+((req.headers['x-forwarded-proto']==='https'||req.socket.encrypted)?'; Secure':'');}
function viewFor(role){
 const v={...ops.view(state,channels),role};if(role==='admin')return v;
 return {...v,hotels:[],hotelPlan:{},bookings:v.bookings.map(b=>({...b,name:'已安排',requestId:undefined,nodes:undefined})),requests:[],logs:[],deliveries:[],transfers:[],weekly:[],reportDates:[],reportHistory:[],checkoutRequests:[],checkoutHistory:[],queuePlan:{},queueBoard:{queued:[],unassigned:[],hotel:[],total:0,counts:{queued:0,unassigned:0,hotel:0}},settings:{...v.settings,recipients:''},summary:{...v.summary,alertItems:[],events:[],conflicts:[],violators:[],violations:0,violationEvents:0,hrFlagged:0,hotelGuests:0,hotelOverdue:0,approvalItems:[],pendingApprovals:0,overdueApprovals:0}};
}
const adminOnly=()=>{throw Error('需要管理员权限')};
async function bodyOf(req,limit=20000){req.setEncoding('utf8');let body='';for await(const chunk of req){body+=chunk;if(body.length>limit)throw Error('请求内容过大');}return JSON.parse(body);}
function reportFromSnapshot(r){return ops.csv(ops.reportRows({...r,events:r.events||[]}));}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 try{
  if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{status:'ok',version:APP_VERSION,storage:store.kind});
  if(req.method==='POST'&&url.pathname==='/api/login'){
   if(!String(req.headers['content-type']).startsWith('application/json'))throw Error('请求类型无效');
   const role=loginRole(req,await bodyOf(req,2000));
   const token=crypto.randomBytes(24).toString('hex'),sid=sessionKey(token),sess={role,exp:Date.now()+SESSION_MS};
   sessions.set(sid,sess);
   try{await store.saveSession({id:sid,...sess});}catch(e){console.error('会话持久化暂未完成');}
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Set-Cookie':cookieHeader(req,token,Math.floor(SESSION_MS/1000))});
   return res.end(JSON.stringify(viewFor(role)));
  }
  if(req.method==='POST'&&url.pathname==='/api/logout'){
   const token=cookieOf(req,'residence_sid');if(token){const sid=sessionKey(token);sessions.delete(sid);try{await store.deleteSession(sid);}catch(e){console.error('会话清理暂未完成');}}
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Set-Cookie':cookieHeader(req,'',0)});
   return res.end('{"ok":true}');
  }
  if(req.method==='GET'&&staticFiles[url.pathname]){
   const [name,type]=staticFiles[url.pathname];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'});return res.end(require('node:fs').readFileSync(path.join(__dirname,'public',name)));
  }
  const role=roleOf(req);
  if(!role)return json(res,401,{error:'请先登录'});
  if(req.method==='POST'&&!String(req.headers['content-type']).startsWith('application/json'))throw Error('请求类型无效');
  if(req.method==='GET'&&url.pathname==='/api/state')return json(res,200,viewFor(role));
  if(req.method==='GET'&&url.pathname==='/api/progress'){
   const name=url.searchParams.get('name');
   return json(res,200,state.requests.filter(q=>q.name===name).slice(-10).reverse().map(q=>{
    const all=state.bookings.filter(b=>b.requestId===q.id),b=all.find(x=>x.status!=='closed')||all.at(-1);
    const h=(state.hotels||[]).find(x=>x.requestId===q.id);
    const nodes=b?ops.recordNodes(state,'booking',b):h?ops.recordNodes(state,'hotel',h):ops.recordNodes(state,'request',q);
    const ended=({rejected:'申请未通过',cancelled:'申请已取消',expired:'申请已过期'})[q.status]||(b?.status==='cancelled'?'预订已取消':'');
    const overdue=b?.status==='checked'&&b.end&&b.end<today();
    const done=nodes.filter(n=>n.state==='done').length,cur=nodes.find(n=>n.state==='current')||{};
    return {name:q.name,start:b?.start||q.start,end:b?b.end:(h?h.end:q.end),room:state.rooms.find(r=>r.id===b?.roomId)?.name||(h&&h.status==='staying'?'酒店居住':'')||'',ended,overdue,done,status:q.status,nodes,nodeLabel:cur.label||'',nodeOwner:cur.owner||'',nodeOverdue:!!cur.overdue,nodeOverdueDays:cur.overdueDays||0};
   }));
  }
  if(req.method==='GET'&&url.pathname==='/api/events'){
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});
   res.write(': connected\n\n');clients.add(res);req.on('close',()=>clients.delete(res));return;
  }
  if(req.method==='GET'&&url.pathname==='/api/export'){
   const kind=url.searchParams.get('kind'),date=url.searchParams.get('date')||today();
   if(role!=='admin'&&kind!=='template')adminOnly();
   if(kind==='template'&&url.searchParams.get('format')!=='csv'){
    const buf=xlsx.buildTemplate(state);
    res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent('住宿申请模板.xlsx'),'Cache-Control':'no-store'});
    return res.end(buf);
   }
   if(kind==='template'||kind==='requests')return download(res,kind==='template'?'住宿申请模板.csv':'住宿申请.csv',ops.requestCSV(state,kind==='template'));
   if(kind==='report'){const r=date===today()?ops.summary(state,date):state.reports?.[date];if(!r)throw Error('该日期无报表快照');return download(res,'住宿日报_'+date+'.csv',reportFromSnapshot(r));}
   if(kind==='weekly')return download(res,'住宿周报_'+today()+'.csv',ops.weeklyCSV(state,today()));
   throw Error('导出类型无效');
  }
  if(req.method==='POST'&&url.pathname==='/api/test-email'){
   if(role!=='admin')adminOnly();
   if(!channels.email)throw Error('邮件服务未配置：请在服务端设置 RESEND_API_KEY 与 MAIL_FROM 后重试');
   if(!ops.settings(state).recipients)throw Error('请先填写邮箱收件人并保存设置');
   const job={key:'email:test:'+Date.now(),channel:'email',kind:'test',text:ops.notificationText(state,today(),'digest')};
   let ok=false,result='已提交至服务商，请查收收件箱（含垃圾邮件箱）';
   try{await notify.send(job,state);ok=true;}catch(e){result='发送失败：'+e.message;}
   await mutate(s=>{const next=structuredClone(s);next.deliveries||=[];next.deliveries.push({key:job.key,channel:job.channel,kind:job.kind,at:new Date().toISOString(),ok,result});next.deliveries=next.deliveries.slice(-1000);return next;});
   return json(res,200,{ok,result,state:viewFor(role)});
  }
  if(req.method==='POST'&&url.pathname==='/api/action'){
   const action=await bodyOf(req,role==='admin'?400000:20000);if(role!=='admin'&&!['request','checkoutRequest'].includes(action.type))adminOnly();await mutate(s=>ops.operate(s,action,role));return json(res,200,viewFor(role));
  }
  if(req.method==='POST'&&url.pathname==='/api/import'){
   if(role!=='admin')adminOnly();
   const p=await bodyOf(req,3000000);
   let rows;
   try{rows=p.xlsx?xlsx.readXlsx(Buffer.from(String(p.xlsx).replace(/^data:[^,]*,/,''),'base64')):ops.parseCSV(p.csv||'');}
   catch(e){throw Error('无法读取上传的文件，请使用最新下载的 Excel 模板（.xlsx）或 CSV 文件');}
   if(p.commit===true){let count;await mutate(s=>{const r=ops.importRows(s,rows);count=r.count;return r.state;});return json(res,200,{count,state:ops.view(state,channels)});}
   return json(res,200,{count:ops.importRows(state,rows).count});
  }
  if(req.method==='POST'&&url.pathname==='/api/match'){
   const p=await bodyOf(req);
   if(!valid(p.start)||p.end&&(!valid(p.end)||p.end<=p.start)||!['男','女'].includes(p.gender))throw Error('请填写有效日期和性别');
   if(p.requestId){if(role!=='admin')adminOnly();const q=state.requests.find(q=>q.id===p.requestId);if(!q)throw Error('申请不存在');return json(res,200,ops.requestCandidates(state,q));}
   return json(res,200,candidates(state,p));
  }
  json(res,404,{error:'页面不存在'});
 }catch(e){json(res,400,{error:e.message});}
});
async function tick(){
 if(running)return;running=true;
 try{
  const date=today();
  if(ops.expireQueue(state,date))await mutate(s=>ops.expireQueue(s,date)||structuredClone(s));
  if(date!==lastDate){const prev=lastDate;await mutate(s=>{const next=structuredClone(s);snapshot(next,prev);pruneReports(next);return next;});lastDate=date;}
  for(const [id,sess] of sessions)if(sess.exp<=Date.now()){sessions.delete(id);try{await store.deleteSession(id);}catch(e){}}
  const probe=structuredClone(state);if(ops.syncViolations(probe,date))await mutate(s=>{ops.syncViolations(s,date);return s;});
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  for(const job of ops.jobs(state,date,hour,channels)){
   let ok=false,result='已提交至服务商';
   try{await notify.send(job,state);ok=true;}catch(e){result='发送失败，请检查服务配置或网络';}
   await mutate(s=>{const next=structuredClone(s);next.deliveries||=[];next.deliveries.push({key:job.key,channel:job.channel,kind:job.kind,at:new Date().toISOString(),ok,result});next.deliveries=next.deliveries.slice(-1000);return next;});
  }
 }catch(e){console.error('定时任务暂未完成');}finally{running=false;}
}
async function start(){
 if(!PW.admin&&process.env.HOST&&process.env.HOST!=='127.0.0.1')throw Error('缺少 ADMIN_PASSWORD');
 state=await store.load();
 if(!state)state=initialState();else state=migrateLoaded(state);
 for(const [id,block,floor] of [['a','C',27],['b','E',20]]){const a=state.apartments.find(a=>a.id===id);if(a&&a.block===undefined)Object.assign(a,{block,floor});}
 if(!Array.isArray(state.contacts))state.contacts=defaultContacts();
 if(!Array.isArray(state.hotels))state.hotels=[];
 if(!Array.isArray(state.violations))state.violations=[];
 state.workflow=ops.workflow(state);
 for(const r of state.rooms)if(!r.capacity)r.capacity=1;
 state=ops.expireQueue(state)||state;ops.syncViolations(state);snapshot(state);pruneReports(state);await store.save(state);
 sessions.clear();try{for(const s of await store.loadSessions())if(s.exp>Date.now())sessions.set(s.id,{role:s.role,exp:s.exp});await store.purgeSessions();}catch(e){console.error('历史会话读取失败，已忽略');}
 server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>{console.log('马来西亚 B&E 住宿管理看板已启动，访问 http://127.0.0.1:'+server.address().port);tick();});
 setInterval(tick,60000).unref();
 setInterval(()=>{for(const c of clients)c.write(': ping\n\n');},25000).unref();
}
function shutdown(){for(const c of clients)c.end();server.close(async()=>{await writes;await store.close();process.exit(0);});setTimeout(()=>process.exit(0),5000).unref();}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
start().catch(async e=>{console.error('启动失败：请检查 ADMIN_PASSWORD 和数据库配置',e.code||e.message);await store.close().catch(()=>{});process.exitCode=1;});
