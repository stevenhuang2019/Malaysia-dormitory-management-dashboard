'use strict';
const {today,add,day,DAY,valid,candidates,apply}=require('./domain');
const uid=()=>require('node:crypto').randomUUID();
const defaults={leadDays:2,emailEnabled:false,recipients:'',digestHour:9};
function settings(s){const c=s.settings||{};return {leadDays:c.leadDays??2,emailEnabled:!!c.emailEnabled,recipients:c.recipients||'',digestHour:9};}
function queuePlan(s){
 const virtual={...s,bookings:[...s.bookings]};
 const plan={};
 const waiting=s.requests.filter(q=>q.status==='queued').sort((a,b)=>(a.queuedAt||'').localeCompare(b.queuedAt||''));
 for(const q of waiting){
  const r=candidates(virtual,{...q,apartmentId:q.apartmentId||''}).find(r=>r.available);
  plan[q.id]=r? r.id:null;
  if(r)virtual.bookings.push({id:'virtual-'+q.id,roomId:r.id,gender:q.gender,start:q.start,end:q.end,type:q.type,status:'confirmed'});
 }
 return plan;
}
function requestCandidates(s,q){
 const plan=queuePlan(s);
 if(q.status==='queued')return candidates(s,{...q,apartmentId:''}).map(r=>r.available&&r.id!==plan[q.id]?{...r,available:false,reason:'按队列顺序等待'}:r);
 const virtual={...s,bookings:[...s.bookings]};
 for(const w of s.requests.filter(w=>w.status==='queued'&&plan[w.id]))virtual.bookings.push({...w,id:'virtual-'+w.id,roomId:plan[w.id],status:'confirmed'});
 return candidates(virtual,{...q,apartmentId:''});
}
function alerts(s,date=today()){
 const lead=settings(s).leadDays;
 return s.bookings.filter(b=>b.status==='checked'&&b.end).map(b=>{
  const days=Math.round((day(b.end)-day(date))/DAY);
  return {...b,days,level:days<0?'overdue':days===0?'today':days<=lead?'soon':null};
 }).filter(b=>b.level);
}
function conflicts(s,date=today()){
 const {segments,overlap}=require('./domain'), out=[];
 for(const b of alerts(s,date).filter(b=>b.level==='overdue')){
  const r=s.rooms.find(r=>r.id===b.roomId);if(!r)continue;
  for(const other of s.bookings.filter(x=>x.id!==b.id&&['confirmed','checked'].includes(x.status))){
   const rr=s.rooms.find(r=>r.id===other.roomId);if(!rr||rr.apartmentId!==r.apartmentId)continue;
   if((rr.id===r.id&&s.bookings.filter(x=>x.id!==b.id&&x.roomId===r.id&&['confirmed','checked'].includes(x.status)&&segments(x).some(([a,e])=>overlap(date,'9999-12-31',a,e))).length>=(r.capacity||1)||other.gender!==b.gender)&&segments(other).some(([a,e])=>overlap(date,'9999-12-31',a,e)))
    out.push({overdueId:b.id,bookingId:other.id,roomId:other.roomId,start:other.start,reason:rr.id===r.id?'同房冲突':'公寓性别冲突'});
  }
 }
 return out;
}
function expireQueue(s,date=today()){
 const stale=s.requests.filter(q=>q.status==='queued'&&q.start<date);
 if(!stale.length)return null;
 const next=structuredClone(s);
 for(const q of next.requests.filter(q=>q.status==='queued'&&q.start<date)){q.status='expired';next.logs.unshift({id:uid(),at:new Date().toISOString(),type:'expire',message:'排队申请已超过开始日期'});}
 return next;
}
function summary(s,date=today()){
 if(!valid(date))throw Error('日期无效');
 const current=s.rooms.map(r=>{
  const b=s.bookings.find(b=>b.roomId===r.id&&require('./domain').segments(b).some(([a,e])=>a<=date&&date<e));
  const block=s.blocks.some(x=>x.roomId===r.id&&x.start<=date&&date<x.end);
  return {id:r.id,state:block?'blocked':b?(b.status==='confirmed'?'reserved':'occupied'):'free'};
 });
 const a=alerts(s,date);
 const logs=s.logs.filter(l=>l.at&&new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(l.at))===date);
 return {date,total:current.length,free:current.filter(x=>x.state==='free').length,occupied:current.filter(x=>x.state==='occupied').length,reserved:current.filter(x=>x.state==='reserved').length,blocked:current.filter(x=>x.state==='blocked').length,
  conflicts:conflicts(s,date),queued:s.requests.filter(q=>q.status==='queued').length,pending:s.requests.filter(q=>q.status==='pending').length,
  newArrivals:s.bookings.filter(b=>b.start===date&&!['cancelled'].includes(b.status)).length,
  checkins:logs.filter(l=>l.type==='checkin').length,extensions:logs.filter(l=>l.type==='extend').length,alerts:a.length,overdue:a.filter(b=>b.level==='overdue').length,alertItems:a,
  events:logs.map(l=>({at:l.at,message:l.message}))};
}
function view(s,channels={}){
 const {reports,...visible}=s;
 return {...visible,reportDates:Object.keys(reports||{}).sort().reverse(),settings:settings(s),queuePlan:queuePlan(s),summary:summary(s),channels, deliveries:(s.deliveries||[]).filter(d=>d.channel==='email').slice(-30).reverse()};
}
function submitRequest(state,p){
 const s=apply(state,{type:'request',payload:p}),q=s.requests.at(-1);
 if(!candidates(s,q).some(r=>r.available)){q.status='queued';q.queuedAt=new Date().toISOString();s.logs.unshift({id:uid(),at:new Date().toISOString(),type:'queue',message:'无可用房源，自动加入排队'});}
 return s;
}
function operate(state,action){
 const p=action.payload||{};
 if(action.type==='approve'){
  const q=state.requests.find(q=>q.id===p.id),plan=queuePlan(state);
  if(q?.status==='queued'&&plan[q.id]!==p.roomId)throw Error('请按排队匹配建议分配，或先移出队列');
  if(q?.status==='pending'){
   const virtual={...state,bookings:[...state.bookings]};
   for(const w of state.requests.filter(w=>w.status==='queued'&&plan[w.id]))virtual.bookings.push({...w,id:'virtual-'+w.id,roomId:plan[w.id],status:'confirmed'});
   if(!candidates(virtual,{...q,apartmentId:''}).some(r=>r.id===p.roomId&&r.available))throw Error('该房间与在先排队建议冲突，请优先处理队列');
  }
 }
 if(action.type==='request')return submitRequest(state,p);
 if(action.type==='cancelRequest'){
  const s=structuredClone(state),q=s.requests.find(q=>q.id===p.id);
  if(!q||!['pending','queued'].includes(q.status))throw Error('申请状态不可取消');
  q.status='cancelled';s.logs.unshift({id:uid(),at:new Date().toISOString(),type:'cancelRequest',message:'取消住宿申请'});return s;
 }
 if(!['queue','dequeue','settings'].includes(action.type))return apply(state,action);
 const s=structuredClone(state);
 if(action.type==='queue'||action.type==='dequeue'){
  const q=s.requests.find(q=>q.id===p.id);
  if(!q||q.status!==(action.type==='queue'?'pending':'queued'))throw Error('申请状态已变化');
  q.status=action.type==='queue'?'queued':'pending';
  if(q.status==='queued')q.queuedAt=new Date().toISOString();
 }else{
  if(![1,2].includes(Number(p.leadDays)))throw Error('预警提前天数只能为 1 或 2');
  const recipients=String(p.recipients||'').trim();
  if(recipients&&recipients.split(/[,;，；\s]+/).some(x=>!/^\S+@[^\s@]+\.[^\s@]+$/.test(x)))throw Error('请输入有效的邮箱地址');
  if(p.emailEnabled&&!recipients)throw Error('启用邮件时需填写收件人');
  s.settings={leadDays:Number(p.leadDays),emailEnabled:!!p.emailEnabled,recipients,digestHour:9};
 }
 s.logs.unshift({id:uid(),at:new Date().toISOString(),type:action.type,message:({queue:'加入房源排队',dequeue:'移出房源排队',settings:'更新预警与推送设置'})[action.type]});
 return s;
}
const columns=[['姓名','name'],['部门','department'],['性别','gender'],['人员类型','type'],['住宿开始','start'],['住宿结束','end'],['抵马日期','arrival'],['离马日期','departure'],['公寓','apartmentId'],['备注','note']];
function parseCSV(input){
 const str=String(input).replace(/^\uFEFF/,'');const rows=[];let row=[],cell='',quoted=false,after=false;
 for(let i=0;i<str.length;i++){
  const c=str[i];
  if(quoted){if(c==='"'){if(str[i+1]==='"'){cell+='"';i++;}else{quoted=false;after=true;}}else cell+=c;}
  else if(c==='"'&&!cell&&!after)quoted=true;
  else if(c===','){row.push(cell);cell='';after=false;}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&str[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';after=false;}
  else{if(after&&c.trim())throw Error('CSV 引号格式错误');cell+=c;}
 }
 if(quoted)throw Error('CSV 引号未闭合');
 row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows;
}
function importRequests(s,csv){
 const rows=parseCSV(csv);if(rows.length<2||rows.length>301)throw Error('请提供表头及 1 至 300 行数据');
 const headers=rows.shift().map(x=>x.trim());
 if(!['姓名','部门','性别','人员类型','住宿开始','住宿结束','抵马日期'].every(h=>headers.includes(h)))throw Error('缺少必需表头，请下载模板');
 let next=structuredClone(s);
 for(let i=0;i<rows.length;i++){
  try{
   const p={};for(const [label,key] of columns){const n=headers.indexOf(label);p[key]=n<0?'':(rows[i][n]||'').trim();}
   p.type=({'长期派驻':'long','短期出差':'short',long:'long',short:'short'})[p.type]||p.type;
   if(p.apartmentId){const a=s.apartments.find(a=>a.name===p.apartmentId||a.id===p.apartmentId);if(!a)throw Error('公寓不存在');p.apartmentId=a.id;}
   if(next.requests.some(q=>q.name===p.name&&q.start===p.start&&q.end===p.end&&!['rejected','cancelled','expired'].includes(q.status)))throw Error('重复申请');
   next=submitRequest(next,p);
  }catch(e){throw Error('第 '+(i+2)+' 行：'+e.message);}
 }
 return {state:next,count:rows.length};
}
function csvCell(v){let x=String(v??'');if(/^[\s]*[=+@-]/.test(x))x="'"+x;return '"'+x.replace(/"/g,'""')+'"';}
function csv(rows){return '\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n');}
function reportCSV(s,date){
 const r=summary(s,date);
 return csv([['日期','房间总数','空房','占用','预订','停用','新增入住安排','排队','待审核','预警','超期','延期调整'],[date,r.total,r.free,r.occupied,r.reserved,r.blocked,r.newArrivals,r.queued,r.pending,r.alerts,r.overdue,r.extensions],[],['时间','操作'],...r.events.map(e=>[e.at,e.message])]);
}
function requestCSV(s,template=false){
 const rows=[columns.map(c=>c[0])];
 if(!template){rows[0].push('申请状态','分配房间');for(const q of s.requests)rows.push([...columns.map(([,k])=>k==='type'?(q.type==='long'?'长期派驻':'短期出差'):k==='apartmentId'?(s.apartments.find(a=>a.id===q.apartmentId)?.name||''):q[k]),({pending:'待审核',queued:'排队中',approved:'已批准',rejected:'已拒绝',cancelled:'已取消',expired:'已过期'})[q.status],s.rooms.find(r=>r.id===q.roomId)?.name||'']);}
 return csv(rows);
}
function notificationText(s,date,kind){
 const r=summary(s,date);
 const lines=[kind==='digest'?'住宿日报 '+date:'住宿预警 '+date,'空房 '+r.free+' / '+r.total+'，新增入住 '+r.checkins+'，延期 '+r.extensions+'，排队 '+r.queued+'，超期 '+r.overdue];
 for(const b of r.alertItems)lines.push((s.rooms.find(x=>x.id===b.roomId)?.name||'房间')+' · '+(b.level==='overdue'?'超期 '+(-b.days)+' 天':b.days===0?'今日到期':b.days+' 天后到期'));
 return lines.join('\n');
}
function jobs(s,date,hour,channels){
 const cfg=settings(s),r=summary(s,date), out=[];
 for(const channel of ['email']){
  if(!cfg[channel+'Enabled']||!channels[channel])continue;
  const delivered=new Set((s.deliveries||[]).filter(d=>d.ok).map(d=>d.key));
  const keys=[];
  if(hour>=cfg.digestHour)keys.push(['digest',date]);
  if(r.alertItems.length)keys.push(['alert',date+'-'+r.alertItems.map(b=>b.id+':'+b.level).sort().join(',')]);
  for(const [kind,stamp] of keys){const key=channel+':'+kind+':'+stamp;if(!delivered.has(key)&&(s.deliveries||[]).filter(d=>d.key===key&&!d.ok).length<3&&!(s.deliveries||[]).some(d=>d.key===key&&!d.ok&&Date.now()-Date.parse(d.at)<15*60000))out.push({key,channel,kind,text:notificationText(s,date,kind)});}
 }
 return out;
}
module.exports={settings,queuePlan,requestCandidates,alerts,conflicts,expireQueue,summary,view,operate,parseCSV,importRequests,csv,reportCSV,requestCSV,jobs,notificationText};
