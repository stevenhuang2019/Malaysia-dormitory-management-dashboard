'use strict';
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const {seed,candidates,valid,today}=require('./domain');
const ops=require('./operations'), notify=require('./notifications');
const dataDir=process.env.DATA_DIR||path.join(__dirname,'data');
fs.mkdirSync(dataDir,{recursive:true});
const file=path.join(dataDir,'state.json');
function initialState(){const s=seed();if(process.env.INITIAL_DATA==='empty'){s.bookings=[];s.requests=[];s.blocks=[];s.logs=[];}return s;}
let state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):initialState();
function persist(s){fs.writeFileSync(file+'.tmp',JSON.stringify(s,null,2));fs.renameSync(file+'.tmp',file);}
function snapshot(s){
 const date=today();s.reports||={};s.reports[date]=ops.summary(s,date);
}
state=ops.expireQueue(state)||state;snapshot(state);persist(state);
const clients=new Set(), channels=notify.readiness();
function broadcast(){for(const c of clients)c.write('event: update\ndata: {}\n\n');}
function commit(next){snapshot(next);persist(next);state=next;broadcast();}
const staticFiles={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
function json(res,status,obj){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj));}
function download(res,name,body){res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name)});res.end(body);}
async function bodyOf(req,limit=20000){let body='';for await(const chunk of req){body+=chunk;if(body.length>limit)throw Error('请求内容过大');}return JSON.parse(body);}
function reportFromSnapshot(r){return ops.csv([['日期','房间总数','空房','占用','预订','停用','新增入住安排','实际确认入住','排队','待审核','预警','超期','延期调整'],[r.date,r.total,r.free,r.occupied,r.reserved,r.blocked,r.newArrivals,r.checkins||0,r.queued,r.pending,r.alerts,r.overdue,r.extensions],[],['时间','操作'],...r.events.map(e=>[e.at,e.message])]);}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 try{
  if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{status:'ok',version:'2.1.0'});
  if(req.method==='GET'&&url.pathname==='/api/state')return json(res,200,ops.view(state,channels));
  if(req.method==='GET'&&url.pathname==='/api/events'){
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});
   res.write(': connected\n\n');clients.add(res);req.on('close',()=>clients.delete(res));return;
  }
  if(req.method==='GET'&&url.pathname==='/api/export'){
   const kind=url.searchParams.get('kind'),date=url.searchParams.get('date')||today();
   if(kind==='template'||kind==='requests')return download(res,kind==='template'?'住宿申请模板.csv':'住宿申请.csv',ops.requestCSV(state,kind==='template'));
   if(kind==='report'){const r=date===today()?ops.summary(state,date):state.reports?.[date];if(!r)throw Error('该日期无报表快照');return download(res,'住宿日报_'+date+'.csv',reportFromSnapshot(r));}
   throw Error('导出类型无效');
  }
  if(req.method==='POST'&&url.pathname==='/api/action'){
   const action=await bodyOf(req);commit(ops.operate(state,action));return json(res,200,ops.view(state,channels));
  }
  if(req.method==='POST'&&url.pathname==='/api/import'){
   const p=await bodyOf(req,500000), result=ops.importRequests(state,p.csv);
   if(p.commit===true){commit(result.state);return json(res,200,{count:result.count,state:ops.view(state,channels)});}
   return json(res,200,{count:result.count});
  }
  if(req.method==='POST'&&url.pathname==='/api/match'){
   const p=await bodyOf(req);
   if(!valid(p.start)||p.end&&(!valid(p.end)||p.end<=p.start)||!['男','女'].includes(p.gender))throw Error('请填写有效日期和性别');
   if(p.requestId){const q=state.requests.find(q=>q.id===p.requestId);if(!q)throw Error('申请不存在');return json(res,200,ops.requestCandidates(state,q));}
   return json(res,200,candidates(state,p));
  }
  if(req.method==='GET'&&staticFiles[url.pathname]){
   const [name,type]=staticFiles[url.pathname];res.writeHead(200,{'Content-Type':type});return res.end(fs.readFileSync(path.join(__dirname,'public',name)));
  }
  json(res,404,{error:'页面不存在'});
 }catch(e){json(res,400,{error:e.message});}
});
let running=false,lastDate=today();
async function tick(){
 if(running)return;running=true;
 try{
  const date=today();const expired=ops.expireQueue(state,date);if(expired)commit(expired);
  if(date!==lastDate){lastDate=date;snapshot(state);persist(state);broadcast();}
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  for(const job of ops.jobs(state,date,hour,channels)){
   let ok=false,result='已提交至服务商';
   try{await notify.send(job,state);ok=true;}catch(e){result='发送失败，请检查服务配置或网络';}
   state.deliveries||=[];state.deliveries.push({key:job.key,channel:job.channel,kind:job.kind,at:new Date().toISOString(),ok,result});
   state.deliveries=state.deliveries.slice(-1000);persist(state);broadcast();
  }
 }finally{running=false;}
}
setInterval(()=>{tick().catch(()=>{});},60000).unref();
setInterval(()=>{for(const c of clients)c.write(': ping\n\n');},25000).unref();
server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>{console.log('住宿管理演示已启动，访问 http://127.0.0.1:'+server.address().port);tick().catch(()=>{});});

function shutdown(){for(const c of clients)c.end();server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),5000).unref();}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
