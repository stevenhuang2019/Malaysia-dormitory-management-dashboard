'use strict';
const http=require('node:http'),path=require('node:path');
const {seed,candidates,valid,today}=require('./domain');
const ops=require('./operations'),notify=require('./notifications'),{createStore}=require('./storage');
const store=createStore(), channels=notify.readiness(), clients=new Set();
let state=null, writes=Promise.resolve(), running=false,lastDate=today();
function initialState(){const s=seed();if(process.env.INITIAL_DATA==='empty'){s.bookings=[];s.requests=[];s.blocks=[];s.logs=[];}return s;}
function snapshot(s){const date=today();s.reports||={};s.reports[date]=ops.summary(s,date);}
function broadcast(){for(const c of clients)c.write('event: update\ndata: {}\n\n');}
function mutate(fn){
 const task=writes.then(async()=>{
  const next=fn(state);snapshot(next);
  try{await store.save(next);}catch(e){
   if(e.code==='STALE_STATE'){const latest=await store.load();if(latest){state=latest;broadcast();}}
   throw e;
  }
  state=next;broadcast();return state;
 });
 writes=task.catch(()=>{});return task;
}
const staticFiles={'/extra.js':['extra.js','text/javascript; charset=utf-8'],'/timeline.js':['timeline.js','text/javascript; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
function json(res,status,obj){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj));}
function download(res,name,body){res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name)});res.end(body);}
const PW={admin:process.env.ADMIN_PASSWORD,staff:process.env.STAFF_PASSWORD};
function roleOf(req){
 if(!PW.admin)return 'admin';
 const t=Buffer.from((req.headers.authorization||'').replace(/^Basic /,''),'base64').toString(),i=t.indexOf(':'),u=t.slice(0,i);
 return ['admin','staff'].includes(u)&&PW[u]&&t.slice(i+1)===PW[u]?u:null;
}
function viewFor(role){
 const v={...ops.view(state,channels),role};if(role==='admin')return v;
 return {...v,bookings:v.bookings.map(b=>({...b,name:'已安排',requestId:undefined})),requests:[],logs:[],deliveries:[],transfers:[],reportDates:[],queuePlan:{},settings:{...v.settings,recipients:''},summary:{...v.summary,alertItems:[],events:[],conflicts:[]}};
}
const adminOnly=()=>{throw Error('需要管理员权限')};
async function bodyOf(req,limit=20000){req.setEncoding('utf8');let body='';for await(const chunk of req){body+=chunk;if(body.length>limit)throw Error('请求内容过大');}return JSON.parse(body);}
function reportFromSnapshot(r){return ops.csv([['日期','房间总数','空房','占用','预订','停用','新增入住安排','实际确认入住','排队','待审核','预警','超期','延期调整'],[r.date,r.total,r.free,r.occupied,r.reserved,r.blocked,r.newArrivals,r.checkins||0,r.queued,r.pending,r.alerts,r.overdue,r.extensions],[],['时间','操作'],...r.events.map(e=>[e.at,e.message])]);}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 try{
  if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{status:'ok',version:'2.2.0',storage:store.kind});
  const role=roleOf(req);
  if(!role){res.writeHead(401,{'WWW-Authenticate':'Basic realm="residence", charset="UTF-8"'});return res.end('请登录');}
  if(req.method==='POST'&&!String(req.headers['content-type']).startsWith('application/json'))throw Error('请求类型无效');
  if(req.method==='GET'&&url.pathname==='/api/state')return json(res,200,viewFor(role));
  if(req.method==='GET'&&url.pathname==='/api/progress'){
   const name=url.searchParams.get('name');
   return json(res,200,state.requests.filter(q=>q.name===name).slice(-10).reverse().map(q=>{
    const all=state.bookings.filter(b=>b.requestId===q.id),b=all.find(b=>b.status!=='closed')||all.at(-1);
    const ended={rejected:'已拒绝',cancelled:'已取消',expired:'已过期'}[q.status]||(b?.status==='cancelled'?'预订已取消':'');
    return {start:b?.start||q.start,end:b?b.end:q.end,room:state.rooms.find(r=>r.id===b?.roomId)?.name||'',ended,done:!b?1:({confirmed:3,checked:4,closed:5}[b.status]||1)};
   }));
  }
  if(req.method==='GET'&&url.pathname==='/api/events'){
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});
   res.write(': connected\n\n');clients.add(res);req.on('close',()=>clients.delete(res));return;
  }
  if(req.method==='GET'&&url.pathname==='/api/export'){
   const kind=url.searchParams.get('kind'),date=url.searchParams.get('date')||today();
   if(role!=='admin'&&kind!=='template')adminOnly();
   if(kind==='template'||kind==='requests')return download(res,kind==='template'?'住宿申请模板.csv':'住宿申请.csv',ops.requestCSV(state,kind==='template'));
   if(kind==='report'){const r=date===today()?ops.summary(state,date):state.reports?.[date];if(!r)throw Error('该日期无报表快照');return download(res,'住宿日报_'+date+'.csv',reportFromSnapshot(r));}
   throw Error('导出类型无效');
  }
  if(req.method==='POST'&&url.pathname==='/api/action'){
   const action=await bodyOf(req,role==='admin'?400000:20000);if(role!=='admin'&&action.type!=='request')adminOnly();await mutate(s=>ops.operate(s,action));return json(res,200,viewFor(role));
  }
  if(req.method==='POST'&&url.pathname==='/api/import'){
   if(role!=='admin')adminOnly();
   const p=await bodyOf(req,500000);
   if(p.commit===true){let count;await mutate(s=>{const r=ops.importRequests(s,p.csv);count=r.count;return r.state;});return json(res,200,{count,state:ops.view(state,channels)});}
   return json(res,200,{count:ops.importRequests(state,p.csv).count});
  }
  if(req.method==='POST'&&url.pathname==='/api/match'){
   const p=await bodyOf(req);
   if(!valid(p.start)||p.end&&(!valid(p.end)||p.end<=p.start)||!['男','女'].includes(p.gender))throw Error('请填写有效日期和性别');
   if(p.requestId){if(role!=='admin')adminOnly();const q=state.requests.find(q=>q.id===p.requestId);if(!q)throw Error('申请不存在');return json(res,200,ops.requestCandidates(state,q));}
   return json(res,200,candidates(state,p));
  }
  if(req.method==='GET'&&staticFiles[url.pathname]){
   const [name,type]=staticFiles[url.pathname];res.writeHead(200,{'Content-Type':type});return res.end(require('node:fs').readFileSync(path.join(__dirname,'public',name)));
  }
  json(res,404,{error:'页面不存在'});
 }catch(e){json(res,400,{error:e.message});}
});
async function tick(){
 if(running)return;running=true;
 try{
  const date=today();
  if(ops.expireQueue(state,date))await mutate(s=>ops.expireQueue(s,date)||structuredClone(s));
  if(date!==lastDate){await mutate(s=>structuredClone(s));lastDate=date;}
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
 if(!state)state=initialState();
 for(const [id,block,floor] of [['a','C',27],['b','E',20]]){const a=state.apartments.find(a=>a.id===id);if(a&&a.block===undefined)Object.assign(a,{block,floor});}
 state=ops.expireQueue(state)||state;snapshot(state);await store.save(state);
 server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>{console.log('住宿管理演示已启动，访问 http://127.0.0.1:'+server.address().port);tick();});
 setInterval(tick,60000).unref();
 setInterval(()=>{for(const c of clients)c.write(': ping\n\n');},25000).unref();
}
function shutdown(){for(const c of clients)c.end();server.close(async()=>{await writes;await store.close();process.exit(0);});setTimeout(()=>process.exit(0),5000).unref();}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
start().catch(async e=>{console.error('启动失败：请检查 ADMIN_PASSWORD 和数据库配置',e.code||e.message);await store.close().catch(()=>{});process.exitCode=1;});
