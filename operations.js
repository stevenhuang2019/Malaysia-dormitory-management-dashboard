'use strict';
const {today,add,day,DAY,valid,candidates,apply,hotelMoveRange,workflow}=require('./domain');
const uid=()=>require('node:crypto').randomUUID();
const defaults={leadDays:2,emailEnabled:false,recipients:'',digestHour:9};
function settings(s){const c=s.settings||{};return {leadDays:c.leadDays??2,emailEnabled:!!c.emailEnabled,recipients:c.recipients||'',digestHour:9};}
const VIOLATION_LABELS={no_request:'未按流程提报申请',overdue:'超时未退宿',approval_overdue:'审批逾期未处理'};
const NODE_LABELS={allocate:'房间分配',checkin:'办理入住',checkout:'到期/退宿确认'};
const MYT_OFFSET=8*3600000;
const startOfDayMs=d=>Date.parse(d+'T00:00:00+08:00');
const mytDate=ms=>new Date(ms+MYT_OFFSET).toISOString().slice(0,10);
const refNow=date=>date===today()?Date.now():Date.parse(date+'T23:59:59+08:00');
function pendingApprovals(s,date=today(),nowMs){
 const wf=workflow(s),sla=wf.slaHours*3600000,now=nowMs===undefined?refNow(date):nowMs,out=[];
 const push=(recordKind,rec,node,sinceMs)=>{
  const dueMs=sinceMs+sla,overdue=now>dueMs;
  out.push({id:recordKind+':'+rec.id+':'+node,recordKind,recordId:rec.id,node,nodeLabel:NODE_LABELS[node],owner:wf.approvers[node],person:rec.name||'',department:rec.department||'',roomId:rec.roomId||'',start:rec.start||'',end:rec.end||'',checkIn:rec.checkIn||'',since:new Date(sinceMs).toISOString(),dueAt:new Date(dueMs).toISOString(),dueDate:mytDate(dueMs),overdue,overdueDays:overdue?Math.max(1,Math.round((now-dueMs)/DAY)):0,overdueHours:overdue?Math.max(1,Math.round((now-dueMs)/3600000)):0,ageHours:Math.max(0,Math.round((now-sinceMs)/3600000))});
 };
 for(const q of s.requests||[]){if(['pending','queued'].includes(q.status)&&q.createdAt)push('request',q,'allocate',Date.parse(q.createdAt));}
 for(const b of s.bookings||[]){
  if(b.status==='cancelled'||(!b.allocatedAt&&!b.checkedInAt))continue;
  if(b.status==='confirmed'&&b.start&&b.start<=date)push('booking',b,'checkin',startOfDayMs(b.start));
  else if(b.status==='checked'&&b.end&&b.end<=date)push('booking',b,'checkout',startOfDayMs(b.end));
 }
 for(const h of s.hotels||[]){
  if(h.status!=='staying'||!h.createdAt)continue;
  if(h.checkIn&&h.checkIn>date)continue;
  if(h.end&&h.end<=date)push('hotel',h,'checkout',startOfDayMs(h.end));
  else if(h.checkIn&&h.checkIn<=date&&!h.checkedInAt)push('hotel',h,'checkin',startOfDayMs(h.checkIn));
 }
 return out.sort((a,b)=>Number(b.overdue)-Number(a.overdue)||String(a.dueAt).localeCompare(String(b.dueAt)));
}
function recordNodes(s,kind,rec,date=today()){
 const wf=workflow(s),ap=wf.approvers,pend=pendingApprovals(s,date,refNow(date));
 const linkage={recordKind:kind,recordId:rec.id};
 const meta=node=>{const it=pend.find(x=>x.recordKind===kind&&x.recordId===rec.id&&x.node===node);return {owner:ap[node],overdue:!!(it&&it.overdue),overdueDays:it?it.overdueDays||0:0,overdueHours:it?it.overdueHours||0:0,ageHours:it?it.ageHours||0:0};};
 const mk=(key,state,owner,at,extra={})=>({key,label:NODE_LABELS[key],state,owner:owner||ap[key]||'',at:at||'',...linkage,...extra});
 const applyNode=(at)=>({key:'apply',label:'入住申请',state:'done',owner:rec.name||'',at:at||'',...linkage});
 if(kind==='request'){
  if(rec.status==='approved'){
   const b=(s.bookings||[]).find(x=>x.requestId===rec.id&&x.status!=='cancelled'),h=(s.hotels||[]).find(x=>x.requestId===rec.id);
   const target=b?recordNodes(s,'booking',b,date):h?recordNodes(s,'hotel',h,date):null;
   if(target)return [applyNode(rec.createdAt||rec.approvedAt),...target.slice(1)];
  }
  const active=['pending','queued'].includes(rec.status);
  return [applyNode(rec.createdAt),mk('allocate',active?'current':'todo',(rec.approvedBy||ap.allocate),rec.approvedAt,active?meta('allocate'):{}),mk('checkin',active?'todo':'waiting',ap.checkin,''),mk('checkout',active?'todo':'waiting',ap.checkout,'')];
 }
 if(kind==='booking'){
  const b=rec,imported=b.source==='import';
  let alloc=mk('allocate','done',b.allocatedBy||(b.source==='direct'?'直接登记':imported?'导入登记':ap.allocate),b.allocatedAt||'');
  let checkin;
  if(b.status==='cancelled')checkin=mk('checkin','todo',ap.checkin,'');
  else if(imported)checkin=mk('checkin','done','导入登记',b.checkedInAt||'');
  else if(b.status==='checked'||b.status==='closed'||b.checkedInAt)checkin=mk('checkin','done',b.checkedInBy||ap.checkin,b.checkedInAt||'');
  else if(b.status==='confirmed')checkin=b.start&&b.start>date?mk('checkin','waiting',ap.checkin,''):mk('checkin','current',ap.checkin,'',meta('checkin'));
  else checkin=mk('checkin','todo',ap.checkin,'');
  let checkout;
  if(b.status==='closed')checkout=mk('checkout','done',b.checkedOutBy||ap.checkout,b.checkedOutAt||'');
  else if(b.status==='checked'&&b.end&&b.end<=date)checkout=mk('checkout','current',ap.checkout,'',meta('checkout'));
  else if(b.status==='cancelled')checkout=mk('checkout','todo',ap.checkout,'');
  else checkout=mk('checkout','waiting',ap.checkout,'');
  return [applyNode(b.createdAt||b.allocatedAt||''),alloc,checkin,checkout];
 }
 if(kind==='hotel'){
  const h=rec,alloc=mk('allocate','done',h.allocatedBy||ap.allocate,h.allocatedAt||h.createdAt||'');
  let checkin;
  if(h.status!=='staying')checkin=mk('checkin','done',h.checkedInBy||ap.checkin,h.checkedInAt||h.movedAt||h.checkoutDate||'');
  else if(h.checkIn&&h.checkIn>date)checkin=mk('checkin','waiting',ap.checkin,'');
  else if(h.checkedInAt)checkin=mk('checkin','done',h.checkedInBy||ap.checkin,h.checkedInAt);
  else checkin=mk('checkin','current',ap.checkin,'',meta('checkin'));
  let checkout;
  if(h.status==='moved'||h.status==='checkedout')checkout=mk('checkout','done',h.checkedOutBy||ap.checkout,h.checkedOutAt||h.movedAt||h.checkoutDate||'');
  else if(h.end&&h.end<=date)checkout=mk('checkout','current',ap.checkout,'',meta('checkout'));
  else checkout=mk('checkout','waiting',ap.checkout,'');
  return [applyNode(h.createdAt||h.allocatedAt||''),alloc,checkin,checkout];
 }
 return [];
}
function queueBoard(s,date=today()){
 const plan=queuePlan(s);
 const queued=(s.requests||[]).filter(q=>q.status==='queued').sort((a,b)=>String(a.queuedAt||'').localeCompare(String(b.queuedAt||''))).map(q=>({id:q.id,name:q.name,gender:q.gender,department:q.department||'',start:q.start,end:q.end||'',queuedAt:q.queuedAt||'',plan:plan[q.id]||null,roomName:(s.rooms.find(r=>r.id===plan[q.id])||{}).name||''}));
 const unassigned=(s.requests||[]).filter(q=>q.status==='pending').slice().sort((a,b)=>String(a.start||'').localeCompare(String(b.start||''))).map(q=>{const cur=recordNodes(s,'request',q,date).find(n=>n.state==='current')||{};return {id:q.id,name:q.name,gender:q.gender,department:q.department||'',type:q.type,start:q.start,end:q.end||'',arrival:q.arrival||'',apartmentId:q.apartmentId||'',createdAt:q.createdAt||'',owner:cur.owner||'',overdue:!!cur.overdue,overdueDays:cur.overdueDays||0,ageHours:cur.ageHours||0};});
 const hotel=(s.hotels||[]).filter(h=>h.status==='staying').map(h=>{const rng=hotelMoveRange(h,date),can=candidates(s,{start:rng.start,end:rng.end,gender:h.gender}).filter(r=>r.available);return {id:h.id,name:h.name,gender:h.gender,department:h.department||'',checkIn:h.checkIn||h.start,end:h.end||'',daysStayed:h.checkIn?Math.max(0,Math.round((day(date)-day(h.checkIn))/DAY)):0,movable:can.length,moveStart:rng.start,moveEnd:rng.end,overdue:!!(h.end&&h.end<date),reason:h.reason||''};}).sort((a,b)=>Number(b.overdue)-Number(a.overdue)||String(a.checkIn).localeCompare(String(b.checkIn)));
 return {queued,unassigned,hotel,total:queued.length+unassigned.length+hotel.length,counts:{queued:queued.length,unassigned:unassigned.length,hotel:hotel.length}};
}
function weekRange(date){const ms=day(date),wd=new Date(ms).getUTCDay(),mon=ms-((wd+6)%7)*DAY,isoMs=x=>new Date(x).toISOString().slice(0,10);return {start:isoMs(mon),end:isoMs(mon+6*DAY)};}
function weeklyViolations(s,date=today()){
 const events=mergeViolations(s,date),base=weekRange(date),baseStart=day(base.start),weeks=[];
 for(let i=3;i>=0;i--){const st=baseStart-i*7*DAY,isoMs=x=>new Date(x).toISOString().slice(0,10);weeks.push({key:st,end:st+6*DAY,start:isoMs(st),endDate:isoMs(st+6*DAY),current:i===0,events:0,persons:0,hrFlagged:0,approval:0,overdue:0,noRequest:0,names:new Map()});}
 for(const e of events){
  const d=day(e.date||'');if(!Number.isFinite(d))continue;
  const w=weeks.find(x=>d>=x.key&&d<=x.end);if(!w)continue;
  w.events++;if(e.type==='approval_overdue')w.approval++;else if(e.type==='overdue')w.overdue++;else w.noRequest++;
  const p=e.person||'未知';w.names.set(p,{name:p,count:(w.names.get(p)?.count||0)+1,types:new Set([...(w.names.get(p)?.types||[]),e.type])});
 }
 return weeks.map(w=>{const list=[...w.names.values()].map(x=>({name:x.name,count:x.count,hrFlag:x.count>=2,types:[...x.types]})).sort((a,b)=>Number(b.hrFlag)-Number(a.hrFlag)||b.count-a.count);return {start:w.start,end:w.endDate,label:w.start+' 至 '+w.endDate,current:w.current,events:w.events,persons:w.persons=list.length,hrFlagged:list.filter(x=>x.hrFlag).length,approval:w.approval,overdue:w.overdue,noRequest:w.noRequest,list};});
}
function weeklyRows(s,date=today()){
 const rows=[['【周报】违规与审批逾期汇总（近 4 周，周一至周日，马来西亚时间）','生成日期 '+date],[],['周次','开始日期','结束日期','违规记录','违规人数','HR联动人数','审批逾期','未按流程申请','超时未退宿','违规人员（次数 / 处理）']];
 for(const w of weeklyViolations(s,date).reverse())rows.push([(w.current?'本周':'周报')+' '+w.label,w.start,w.end,w.events,w.persons,w.hrFlagged,w.approval,w.noRequest,w.overdue,w.list.length?w.list.map(x=>x.name+' ×'+x.count+(x.hrFlag?'（已联动 HR，不报驻外出差补贴）':'')).join('；'):'（无）']);
 return rows;
}
function liveViolations(s,date){
 const out=[],t=date;
 for(const b of s.bookings||[]){
  if(b.status==='cancelled')continue;
  if(!b.requestId&&!b.noRequestExempt&&b.start&&b.start<=t)out.push({key:b.id+'|no_request|'+b.start,type:'no_request',recordId:b.id,recordKind:'booking',person:b.name,department:b.department||'',date:b.start});
  if(b.status==='checked'&&b.end&&b.end<t)out.push({key:b.id+'|overdue|'+b.end,type:'overdue',recordId:b.id,recordKind:'booking',person:b.name,department:b.department||'',date:add(b.end,1),dueDate:b.end,days:Math.round((day(t)-day(b.end))/DAY)});
 }
 for(const h of s.hotels||[]){
  if(h.status==='cancelled')continue;
  if(!h.requestId&&!h.noRequestExempt&&h.start&&h.start<=t)out.push({key:h.id+'|no_request|'+h.start,type:'no_request',recordId:h.id,recordKind:'hotel',person:h.name,department:h.department||'',date:h.start});
  if(h.status==='staying'&&h.end&&h.end<t)out.push({key:h.id+'|overdue|'+h.end,type:'overdue',recordId:h.id,recordKind:'hotel',person:h.name,department:h.department||'',date:add(h.end,1),dueDate:h.end,days:Math.round((day(t)-day(h.end))/DAY)});
 }
 for(const a of pendingApprovals(s,t,refNow(t))) if(a.overdue) out.push({key:'approval|'+a.node+'|'+a.recordKind+'|'+a.recordId,type:'approval_overdue',recordId:a.recordId,recordKind:a.recordKind,person:a.owner,department:a.nodeLabel+'审批节点',date:a.dueDate,dueDate:a.dueDate,days:a.overdueDays,node:a.node,nodeLabel:a.nodeLabel,target:a.person});
 return out;
}
function mergeViolations(s,date=today()){
 const map=new Map();
 for(const v of s.violations||[])if(!v.date||v.date<=date){const k=v.type==='approval_overdue'?String(v.key||'').replace(/\|\d{4}-\d{2}-\d{2}$/,''):v.key;map.set(k,{...v,key:k});}
 for(const v of liveViolations(s,date)){const old=map.get(v.key);map.set(v.key,old?{...old,...v}:{id:uid(),createdAt:new Date().toISOString(),...v});}
 return [...map.values()].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
}
function syncViolations(s,date=today()){
 const before=JSON.stringify(s.violations||[]),next=mergeViolations(s,date);
 if(before!==JSON.stringify(next)){s.violations=next;return true;}
 return false;
}
function violators(s,date=today()){
 const events=mergeViolations(s,date),map=new Map();
 for(const e of events){
  const key=e.person||'未知';let p=map.get(key);
  if(!p){p={name:key,department:e.department||'',count:0,noRequest:0,overdue:0,approval:0,hrFlag:false,items:[]};map.set(key,p);}
  p.count++;if(e.type==='overdue')p.overdue++;else if(e.type==='approval_overdue')p.approval++;else p.noRequest++;
  if(!p.department&&e.department)p.department=e.department;
  p.items.push({type:e.type,typeLabel:VIOLATION_LABELS[e.type]||e.type,date:e.date||'',dueDate:e.dueDate||'',days:e.days||0,recordKind:e.recordKind,recordId:e.recordId});
 }
 const list=[...map.values()];
 for(const p of list){p.hrFlag=p.count>=2;p.items.sort((a,b)=>String(b.date).localeCompare(String(a.date)));}
 return list.sort((a,b)=>Number(b.hrFlag)-Number(a.hrFlag)||b.count-a.count||b.overdue-a.overdue||a.name.localeCompare(b.name,'zh-CN'));
}
function hotelPlan(s,date=today()){
 const plan={};
 for(const h of (s.hotels||[]).filter(x=>x.status==='staying')){
  const rng=hotelMoveRange(h,date);
  plan[h.id]=candidates(s,{start:rng.start,end:rng.end,gender:h.gender}).filter(r=>r.available).map(r=>({id:r.id,name:r.name,apartmentId:r.apartmentId}));
 }
 return plan;
}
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
 const a=alerts(s,date),vs=violators(s,date),apItem=pendingApprovals(s,date);
 const logs=s.logs.filter(l=>l.at&&new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(l.at))===date);
 const queueTotal=(s.requests||[]).filter(q=>['pending','queued'].includes(q.status)).length+(s.hotels||[]).filter(h=>h.status==='staying').length;
 return {date,total:current.length,free:current.filter(x=>x.state==='free').length,occupied:current.filter(x=>x.state==='occupied').length,reserved:current.filter(x=>x.state==='reserved').length,blocked:current.filter(x=>x.state==='blocked').length,
  conflicts:conflicts(s,date),queued:(s.requests||[]).filter(q=>q.status==='queued').length,pending:(s.requests||[]).filter(q=>q.status==='pending').length,unassigned:(s.requests||[]).filter(q=>q.status==='pending').length,queueTotal,
  pendingApprovals:apItem.length,overdueApprovals:apItem.filter(x=>x.overdue).length,approvalItems:apItem,
  newArrivals:s.bookings.filter(b=>b.start===date&&!['cancelled'].includes(b.status)).length,
  checkins:logs.filter(l=>l.type==='checkin').length,extensions:logs.filter(l=>l.type==='extend').length,alerts:a.length,overdue:a.filter(b=>b.level==='overdue').length,alertItems:a,
  events:logs.map(l=>({at:l.at,message:l.message})),
  violations:vs.length,violationEvents:vs.reduce((n,p)=>n+p.count,0),hrFlagged:vs.filter(p=>p.hrFlag).length,violators:vs,
  hotelGuests:(s.hotels||[]).filter(h=>h.status==='staying').length,hotelOverdue:(s.hotels||[]).filter(h=>h.status==='staying'&&h.end&&h.end<date).length,
  checkoutPending:pendingCheckoutRequests(s).length};
}
function reportHistory(s){
 const date=today(), rep={...(s.reports||{})};rep[date]=summary(s,date);
 return Object.keys(rep).sort().reverse().slice(0,180).map(d=>{
  const r=rep[d]||{};
  return {date:d,total:r.total||0,free:r.free||0,occupied:r.occupied||0,reserved:r.reserved||0,blocked:r.blocked||0,queued:r.queued||0,pending:r.pending||0,newArrivals:r.newArrivals||0,checkins:r.checkins||0,extensions:r.extensions||0,alerts:r.alerts||0,overdue:r.overdue||0,violations:r.violations||0,hrFlagged:r.hrFlagged||0,hotelGuests:r.hotelGuests||0,pendingApprovals:r.pendingApprovals||0,overdueApprovals:r.overdueApprovals||0,events:(r.events||[]).length};
 });
}
/* ===== v2.13 办理退宿：在住人员信息表 + 员工发起→管理员审批 / 管理员直接确认 ===== */
function stayTarget(s,kind,id){
 if(kind==='hotel'){const h=(s.hotels||[]).find(x=>x.id===id&&x.status==='staying');if(!h)throw Error('该酒店居住记录不存在或已退宿');return h;}
 const b=(s.bookings||[]).find(x=>x.id===id&&x.status==='checked');if(!b)throw Error('该人员不在住或已办理退宿');return b;
}
function checkoutDateError(s,kind,target,date){
 if(!valid(date))throw Error('请填写有效的退房日期');
 if(date>today())throw Error('退房日期不能晚于今天');
 if(kind==='hotel'){if(target.checkIn&&date<target.checkIn)throw Error('退房日期不能早于酒店入住时间');}
 else if(target.start&&date<=target.start)throw Error('退房日期须晚于入住日期');
}
function checkoutBoard(s,date=today()){
 const pend=(s.checkouts||[]).filter(c=>c.status==='pending'),out=[];
 for(const b of s.bookings||[])if(b.status==='checked'){
  const r=(s.rooms||[]).find(x=>x.id===b.roomId),a=r&&(s.apartments||[]).find(x=>x.id===r.apartmentId);
  const over=!!(b.end&&b.end<date),pc=pend.find(c=>c.kind==='booking'&&c.targetId===b.id);
  out.push({key:'booking:'+b.id,kind:'booking',id:b.id,name:b.name,department:b.department||'',gender:b.gender||'',roomId:b.roomId||'',roomName:r?.name||'待分配',apartment:a?.name||'',stayStart:b.start||'',stayEnd:b.end||'',daysStayed:b.start?Math.max(0,Math.round((day(date)-day(b.start))/DAY)):0,overdue:over,overdueDays:over?Math.round((day(date)-day(b.end))/DAY):0,dueToday:!!(b.end&&b.end===date),source:b.source||'',pending:pc?{id:pc.id,date:pc.date,requestedAt:pc.requestedAt}:null});
 }
 for(const h of s.hotels||[])if(h.status==='staying'){
  const over=!!(h.end&&h.end<date),pc=pend.find(c=>c.kind==='hotel'&&c.targetId===h.id),start=h.checkIn||h.start||'';
  out.push({key:'hotel:'+h.id,kind:'hotel',id:h.id,name:h.name,department:h.department||'',gender:h.gender||'',roomId:'',roomName:'酒店居住',apartment:h.reason||'',stayStart:start,stayEnd:h.end||'',daysStayed:start?Math.max(0,Math.round((day(date)-day(start))/DAY)):0,overdue:over,overdueDays:over?Math.round((day(date)-day(h.end))/DAY):0,dueToday:!!(h.end&&h.end===date),source:'hotel',pending:pc?{id:pc.id,date:pc.date,requestedAt:pc.requestedAt}:null});
 }
 return out.sort((a,b)=>Number(b.overdue)-Number(a.overdue)||Number(b.dueToday)-Number(a.dueToday)||String(a.roomName).localeCompare(String(b.roomName),'zh-CN')||String(a.name).localeCompare(String(b.name),'zh-CN'));
}
function pendingCheckoutRequests(s){
 const board=checkoutBoard(s);
 return (s.checkouts||[]).filter(c=>c.status==='pending').map(c=>{
  const it=board.find(x=>x.kind===c.kind&&x.id===c.targetId);if(!it)return null;
  return {id:c.id,kind:c.kind,targetId:c.targetId,name:c.name,department:it.department,gender:it.gender,roomName:it.roomName,date:c.date,stayStart:it.stayStart,stayEnd:it.stayEnd,overdue:it.overdue,overdueDays:it.overdueDays,requestedAt:c.requestedAt,requestedByRole:c.requestedByRole||'staff'};
 }).filter(Boolean).sort((a,b)=>String(a.requestedAt||'').localeCompare(String(b.requestedAt||'')));
}
function checkoutHistory(s){
 return (s.checkouts||[]).filter(c=>c.status!=='pending').slice().sort((a,b)=>String(b.handledAt||'').localeCompare(String(a.handledAt||''))).slice(0,8).map(c=>({id:c.id,kind:c.kind,name:c.name,roomName:c.roomName||'',date:c.date,status:c.status,requestedByRole:c.requestedByRole||'staff',handledAt:c.handledAt||'',rejectReason:c.rejectReason||'',auto:!!c.auto}));
}
function view(s,channels={}){
 const {reports,...visible}=s;
 const sum=summary(s),history=reportHistory(s),t=today(),plan=hotelPlan(s);
 const hotels=(s.hotels||[]).map(h=>{const rng=hotelMoveRange(h,t);return {...h,daysStayed:h.checkIn?Math.max(0,Math.round((day(t)-day(h.checkIn))/DAY)):0,moveStart:rng.start,moveEnd:rng.end,nodes:recordNodes(s,'hotel',h,t)};});
 const bookings=(s.bookings||[]).map(b=>({...b,nodes:recordNodes(s,'booking',b,t)}));
 const requests=(s.requests||[]).map(q=>({...q,nodes:recordNodes(s,'request',q,t)}));
 return {...visible,requests,bookings,hotels,hotelPlan:plan,reportDates:history.map(r=>r.date),reportHistory:history,weekly:weeklyViolations(s,t),queueBoard:queueBoard(s,t),checkoutBoard:checkoutBoard(s,t),checkoutRequests:pendingCheckoutRequests(s),checkoutHistory:checkoutHistory(s),workflow:workflow(s),settings:settings(s),queuePlan:queuePlan(s),summary:sum,channels, deliveries:(s.deliveries||[]).filter(d=>d.channel==='email').slice(-30).reverse()};
}
function submitRequest(state,p){
 const s=apply(state,{type:'request',payload:p}),q=s.requests.at(-1);
 if(!candidates(s,q).some(r=>r.available)){q.status='queued';q.queuedAt=new Date().toISOString();s.logs.unshift({id:uid(),at:new Date().toISOString(),type:'queue',message:'无可用房源，自动加入排队'});}
 return s;
}
function operate(state,action,who='admin'){
 const p=action.payload||{},role=who==='staff'?'staff':'admin';
 if(action.type==='checkoutRequest'){
  const kind=p.kind==='hotel'?'hotel':'booking',date=String(p.date||p.end||''),target=stayTarget(state,kind,p.id);
  checkoutDateError(state,kind,target,date);
  const roomName=kind==='hotel'?'酒店居住':((state.rooms||[]).find(r=>r.id===target.roomId)?.name||'待分配'),now=new Date().toISOString();
  if(role==='admin'){
   const s=apply(state,{type:kind==='hotel'?'hotelCheckout':'checkout',payload:kind==='hotel'?{id:p.id,date}:{id:p.id,end:date}});
   (s.checkouts||=[]).unshift({id:uid(),kind,targetId:p.id,name:target.name,roomName,date,status:'approved',requestedByRole:'admin',requestedBy:'管理员',requestedAt:now,approvedBy:workflow(s).approvers.checkout||'管理员',approvedAt:now,handledAt:now,auto:true});
   s.logs.unshift({id:uid(),at:now,type:'flow',message:'办理退宿（管理员直接确认）：'+target.name+' · '+roomName+' · 退房日期 '+date+'，流程完成并释放房间'});
   return s;
  }
  if((state.checkouts||[]).some(c=>c.status==='pending'&&c.kind===kind&&c.targetId===p.id))throw Error('该人员已有待审批的退宿申请，请等待管理员处理');
  const s=structuredClone(state);(s.checkouts||=[]).unshift({id:uid(),kind,targetId:p.id,name:target.name,roomName,date,status:'pending',requestedByRole:'staff',requestedBy:'员工',requestedAt:now});
  s.logs.unshift({id:uid(),at:now,type:'checkoutRequest',message:'员工提交退宿申请：'+target.name+' · '+roomName+' · 退房日期 '+date+'，待管理员审批'});
  return s;
 }
 if(action.type==='approveCheckout'){
  if(role!=='admin')throw Error('需要管理员权限');
  const c=(state.checkouts||[]).find(x=>x.id===p.id&&x.status==='pending');if(!c)throw Error('退宿申请不存在或已处理');
  const now=new Date().toISOString();
  let target;try{target=stayTarget(state,c.kind,c.targetId);}catch(e){throw Error('该人员已办理退宿或不在住，申请已失效，可驳回或忽略');}
  checkoutDateError(state,c.kind,target,c.date);
  const out=apply(state,{type:c.kind==='hotel'?'hotelCheckout':'checkout',payload:c.kind==='hotel'?{id:c.targetId,date:c.date}:{id:c.targetId,end:c.date}});
  const rec=out.checkouts.find(x=>x.id===c.id);Object.assign(rec,{status:'approved',approvedBy:workflow(out).approvers.checkout||'管理员',approvedAt:now,handledAt:now});
  out.logs.unshift({id:uid(),at:now,type:'flow',message:'流程流转：管理员批准退宿申请 '+c.name+' · '+(c.roomName||'')+' · 退房日期 '+c.date+'，流程结束并释放房间'});
  return out;
 }
 if(action.type==='rejectCheckout'){
  if(role!=='admin')throw Error('需要管理员权限');
  const c=(state.checkouts||[]).find(x=>x.id===p.id&&x.status==='pending');if(!c)throw Error('退宿申请不存在或已处理');
  const reason=String(p.reason||'').trim().slice(0,120)||'未填写原因',now=new Date().toISOString();
  const s=structuredClone(state),rec=s.checkouts.find(x=>x.id===c.id);
  Object.assign(rec,{status:'rejected',rejectReason:reason,rejectedBy:workflow(s).approvers.checkout||'管理员',rejectedAt:now,handledAt:now});
  s.logs.unshift({id:uid(),at:now,type:'flow',message:'管理员驳回退宿申请：'+c.name+' · '+(c.roomName||'')+' · 原因：'+reason});
  return s;
 }
 if(action.type==='approve'&&!p.hotel){
  const q=state.requests.find(q=>q.id===p.id),plan=queuePlan(state);
  if(q?.status==='queued'&&plan[q.id]!==p.roomId)throw Error('请按排队匹配建议分配，或先移出队列');
  if(q?.status==='pending'){
   const virtual={...state,bookings:[...state.bookings]};
   for(const w of state.requests.filter(w=>w.status==='queued'&&plan[w.id]))virtual.bookings.push({...w,id:'virtual-'+w.id,roomId:plan[w.id],status:'confirmed'});
   if(!candidates(virtual,{...q,apartmentId:''}).some(r=>r.id===p.roomId&&r.available))throw Error('该房间与在先排队建议冲突，请优先处理队列');
  }
 }
 if(action.type==='request')return submitRequest(state,p);
 if(action.type==='workflow'){
  const s=structuredClone(state),nm=(v,label)=>{const x=String(v||'').trim();if(!x||x.length>40)throw Error('请填写'+label+'（40 字以内）');return x;};
  const sla=Number(p.slaHours);if(!Number.isInteger(sla)||sla<1||sla>720)throw Error('审批时限须为 1–720 小时的整数');
  s.workflow={approvers:{allocate:nm(p.allocate,'房间分配负责人'),checkin:nm(p.checkin,'办理入住负责人'),checkout:nm(p.checkout,'到期/退宿确认负责人')},slaHours:sla};
  s.logs.unshift({id:uid(),at:new Date().toISOString(),type:'workflow',message:'更新流程节点负责人：房间分配 '+s.workflow.approvers.allocate+' · 办理入住 '+s.workflow.approvers.checkin+' · 到期/退宿确认 '+s.workflow.approvers.checkout+'（审批时限 '+sla+' 小时）'});
  return s;
 }
 if(action.type==='cancelRequest'){
  const s=structuredClone(state),q=s.requests.find(q=>q.id===p.id);
  if(!q||!['pending','queued'].includes(q.status))throw Error('申请状态不可取消');
  q.status='cancelled';s.logs.unshift({id:uid(),at:new Date().toISOString(),type:'cancelRequest',message:'取消住宿申请'});return s;
 }
 if(!['queue','dequeue','settings'].includes(action.type)){
  const out=apply(state,action),wf=workflow(out),flow=msg=>{out.logs.unshift({id:uid(),at:new Date().toISOString(),type:'flow',message:msg});return out;};
  if(action.type==='approve')return flow(p.hotel?'流程流转：「房间分配」节点已由 '+wf.approvers.allocate+' 确认（安排酒店住宿），下一节点「办理入住」负责人 '+wf.approvers.checkin:'流程流转：「房间分配」节点已由 '+wf.approvers.allocate+' 确认，下一节点「办理入住」负责人 '+wf.approvers.checkin);
  if(action.type==='checkin'||action.type==='hotelCheckin')return flow('流程流转：「办理入住」节点已由 '+wf.approvers.checkin+' 确认，下一节点「到期/退宿确认」负责人 '+wf.approvers.checkout);
  if(['checkout','hotelMove','hotelCheckout'].includes(action.type))return flow('流程流转：「到期/退宿确认」节点已由 '+wf.approvers.checkout+' 完成，流程结束');
  return out;
 }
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
const serialIso=n=>new Date(Date.UTC(1899,11,30)+Math.round(Number(n))*DAY).toISOString().slice(0,10);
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
function normDate(v){const m=String(v||'').trim().match(/^(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})日?(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);return m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):String(v||'').trim();}
function importRows(s,raw){
 const isNote=r=>{const first=String((r&&r[0])??'').trim();return first.startsWith('#')||first.startsWith('填写提示')||first.startsWith('填写说明');};
 const grid=(raw||[]).map(r=>(Array.isArray(r)?r:[]).map(x=>String(x??'').trim()));
 const head=grid.findIndex(r=>r.includes('姓名')&&r.includes('部门'));
 if(head<0)throw Error('缺少必需表头，请下载模板');
 const headers=grid[head];
 if(!['姓名','部门','性别','人员类型','住宿开始','住宿结束','抵马日期'].every(h=>headers.includes(h)))throw Error('缺少必需表头，请下载模板');
 const nameCol=headers.indexOf('姓名'),rows=[];
 for(let i=head+1;i<grid.length;i++){
  const r=grid[i];if(isNote(r))continue;
  if(!r.some(c=>c))continue;
  if(/^示例/.test(String(r[nameCol]??'')))continue;
  rows.push({r,line:i+1});
 }
 if(!rows.length)throw Error('文件中只有示例或说明内容，请把示例行改为真实申请后再导入');
 if(rows.length>300)throw Error('每次最多导入 300 行申请，当前 '+rows.length+' 行');
 let next=structuredClone(s);
 for(const {r,line} of rows){
  try{
   const p={};for(const [label,key] of columns){const n=headers.indexOf(label);p[key]=n<0?'':String(r[n]??'').trim();}
   for(const k of ['start','end','arrival','departure']){if(/^\d{5}(\.\d+)?$/.test(p[k])&&Number(p[k])>20000&&Number(p[k])<80000)p[k]=serialIso(p[k]);p[k]=normDate(p[k]);}
   if(!['男','女'].includes(p.gender))throw Error('性别请从下拉列表选择「男」或「女」');
   p.type=({'长期派驻':'long','长期出差':'long',long:'long','短期出差':'short',short:'short'})[p.type]||p.type;
   if(!['long','short'].includes(p.type))throw Error('人员类型请从下拉列表选择「短期出差」或「长期出差」');
   if(p.apartmentId){const key=p.apartmentId.replace(/\s+/g,'').toLowerCase();if(['待分配','审核时分配','审核时分配房间','不分配'].includes(key))p.apartmentId='';else{const a=next.apartments.find(a=>a.name.replace(/\s+/g,'').toLowerCase()===key||a.id===p.apartmentId);if(!a)throw Error('公寓不存在：'+p.apartmentId);p.apartmentId=a.id;}}
   if(next.requests.some(q=>q.name===p.name&&q.start===p.start&&q.end===p.end&&!['rejected','cancelled','expired'].includes(q.status)))throw Error('重复申请');
   next=submitRequest(next,p);
  }catch(e){throw Error('第 '+line+' 行：'+e.message);}
 }
 return {state:next,count:rows.length};
}
function importRequests(s,csv){return importRows(s,parseCSV(csv));}
function csvCell(v){let x=String(v??'');if(/^[\s]*[=+@-]/.test(x))x="'"+x;return '"'+x.replace(/"/g,'""')+'"';}
function csv(rows){return '\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n');}
function reportRows(r){
 const rows=[['日期','房间总数','空房','占用','预订','停用','新增入住安排','排队','待审核','待审批节点','审批逾期','预警','超期','延期调整','违规人员','HR联动'],
  [r.date,r.total,r.free,r.occupied,r.reserved,r.blocked,r.newArrivals,r.queued,r.pending,r.pendingApprovals||0,r.overdueApprovals||0,r.alerts,r.overdue,r.extensions,r.violations||0,r.hrFlagged||0],[],
  ['【违规】违规人员名单（红色突显；违规/超时/审批逾期累计 2 次及以上联动 HR，不报驻外出差补贴）'],
  ['姓名','部门','违规类型与次数','最近发生','超时天数','累计次数','处理结果']];
 for(const p of r.violators||[]){
  const items=p.items||[],last=items[0]||{};
  rows.push([p.name,p.department||'',[p.noRequest?'未按流程提报申请×'+p.noRequest:'',p.overdue?'超时未退宿×'+p.overdue:'',p.approval?'审批逾期未处理×'+p.approval:''].filter(Boolean).join('；'),last.date||'',items.length?Math.max(0,...items.map(i=>i.days||0))||'':'',p.count,p.hrFlag?'不报驻外出差补贴（已联动 HR）':'提醒整改（累计 2 次将联动 HR）']);
 }
 if(!(r.violators||[]).length)rows.push(['（今日无违规人员）']);
 rows.push([],['【待审批】流程节点待审批提醒（审批人未及时处理，逾期将计入违规并联动 HR）'],['节点','申请人/住客','负责人','应完成时间','状态','逾期天数']);
 for(const a of r.approvalItems||[])rows.push([a.nodeLabel,a.person,a.owner,String(a.dueAt||'').slice(0,16).replace('T',' '),a.overdue?'已逾期':'待审批',a.overdue?a.overdueDays:0]);
 if(!(r.approvalItems||[]).length)rows.push(['（当前无待审批节点）']);
 rows.push([],['时间','操作'],...(r.events||[]).map(e=>[e.at,e.message]));
 return rows;
}
function reportCSV(s,date){
 const r=summary(s,date);
 return csv(reportRows(r));
}
function requestCSV(s,template=false){
 const rows=[columns.map(c=>c[0])];
 if(template){
  const aptA=s.apartments[0]?.name||'公寓 A',aptB=s.apartments[1]?.name||aptA,apts=s.apartments.map(a=>a.name).join(' / ')||'公寓 A / 公寓 B';
  rows.push(['示例：张明','项目组','男','短期出差','2026-12-28','2027-01-05','2026-12-27','2027-01-06',aptA,'示例行，导入时自动忽略，可直接覆盖']);
  rows.push(['示例：李华','交付组','女','长期出差','2027-01-03','','2027-01-02','','待分配','示例行：长期出差可留空住宿结束与离马日期，公寓选待分配由管理员审核时分配']);
  rows.push(['示例：王芳','项目组','女','短期出差','2027-01-10','2027-01-20','2027-01-09','2027-01-21',aptB,'示例行，导入时自动忽略']);
  rows.push(['#填写说明（凡以 # 开头的说明行、姓名以「示例」开头的示例行，导入时都会自动忽略，可保留也可删除；在下方继续填写真实数据即可）']);
  rows.push(['#1. 必填：姓名、部门、性别、人员类型、住宿开始、抵马日期。住宿结束须晚于住宿开始（长期出差可留空）；离马日期可留空，填写时不得早于抵马日期。']);
  rows.push(['#2. 性别只填 男 或 女；人员类型只填 短期出差 或 长期出差（长期派驻同义）。']);
  rows.push(['#3. 日期用 YYYY-MM-DD 格式（例 2026-12-28）；Excel 自动显示成 2026/12/28 也能识别。']);
  rows.push(['#4. 公寓可填现有公寓：'+apts+'，或填 待分配（审核时分配）；以「资源设置」中的名称为准。']);
  rows.push(['#5. 备注可留空，最多 500 字；同一人相同入住、退房日期重复提交会提示「重复申请」。']);
  rows.push(['#6. 每次最多 300 条。推荐使用带下拉选择的 Excel 模板；保存后在「批量导入导出 → 选择文件并校验 → 确认导入」提交，导入后为待审核申请。']);
 }
 if(!template){rows[0].push('申请状态','分配房间');for(const q of s.requests)rows.push([...columns.map(([,k])=>k==='type'?(q.type==='long'?'长期出差':'短期出差'):k==='apartmentId'?(s.apartments.find(a=>a.id===q.apartmentId)?.name||''):q[k]),({pending:'待审核',queued:'排队中',approved:'已批准',rejected:'已拒绝',cancelled:'已取消',expired:'已过期'})[q.status],s.rooms.find(r=>r.id===q.roomId)?.name||'']);}
 return csv(rows);
}
function notificationText(s,date,kind){
 const r=summary(s,date);
 const lines=[kind==='digest'?'住宿日报 '+date:'住宿预警 '+date,'空房 '+r.free+' / '+r.total+'，新增入住 '+r.checkins+'，延期 '+r.extensions+'，排队 '+r.queued+'，超期 '+r.overdue];
 for(const b of r.alertItems)lines.push((s.rooms.find(x=>x.id===b.roomId)?.name||'房间')+' · '+(b.level==='overdue'?'超期 '+(-b.days)+' 天':b.days===0?'今日到期':b.days+' 天后到期'));
 if(r.hotelGuests)lines.push('酒店居住 '+r.hotelGuests+' 人'+(r.hotelOverdue?'（其中超期 '+r.hotelOverdue+' 人）':''));
 if(r.violations)lines.push('违规/超时人员 '+r.violations+' 人'+(r.hrFlagged?'，其中 HR 联动 '+r.hrFlagged+' 人（不报驻外出差补贴）':'')+((r.violators||[]).some(p=>p.approval)?'（含审批逾期 '+(r.violators||[]).reduce((n,p)=>n+(p.approval||0),0)+' 次）':''));
 if(r.pendingApprovals)lines.push('待审批节点 '+r.pendingApprovals+' 条'+(r.overdueApprovals?'，其中逾期 '+r.overdueApprovals+' 条（已计入违规报表）':''));
 for(const a of (r.approvalItems||[]).slice(0,8))lines.push('待审批 · '+a.nodeLabel+' · '+a.person+' → 负责人 '+a.owner+(a.overdue?'（逾期 '+a.overdueDays+' 天）':'（应于 '+String(a.dueAt||'').slice(0,16).replace('T',' ')+' 前完成）'));
 return lines.join('\n');
}
function jobs(s,date,hour,channels){
 const cfg=settings(s),r=summary(s,date), out=[];
 for(const channel of ['email']){
  if(!cfg[channel+'Enabled']||!channels[channel])continue;
  const delivered=new Set((s.deliveries||[]).filter(d=>d.ok).map(d=>d.key));
  const keys=[];
  if(hour>=cfg.digestHour)keys.push(['digest',date]);
  if(r.alertItems.length||r.overdueApprovals)keys.push(['alert',date+'-'+r.alertItems.map(b=>b.id+':'+b.level).sort().join(',')+(r.overdueApprovals?'-ap'+r.overdueApprovals:'')]);
  for(const [kind,stamp] of keys){const key=channel+':'+kind+':'+stamp;if(!delivered.has(key)&&(s.deliveries||[]).filter(d=>d.key===key&&!d.ok).length<3&&!(s.deliveries||[]).some(d=>d.key===key&&!d.ok&&Date.now()-Date.parse(d.at)<15*60000))out.push({key,channel,kind,text:notificationText(s,date,kind)});}
 }
 return out;
}
module.exports={settings,queuePlan,requestCandidates,alerts,conflicts,expireQueue,summary,view,reportHistory,operate,parseCSV,importRequests,importRows,csv,reportCSV,reportRows,requestCSV,jobs,notificationText,syncViolations,violators,mergeViolations,liveViolations,hotelPlan,workflow,pendingApprovals,recordNodes,queueBoard,weeklyViolations,weeklyRows,weeklyCSV,checkoutBoard,pendingCheckoutRequests,checkoutHistory,VIOLATION_LABELS,NODE_LABELS};
function weeklyCSV(s,date=today()){return csv(weeklyRows(s,date));}
