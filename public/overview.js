'use strict';
/* 总览大屏：KPI、到期预警整条重点区、待审批滚动提醒、公寓资源矩阵、调房动态滚动条、分段标签自动轮播、联系人 */
function overview(){
 const t=today(), m=state.summary, reserved=m.reserved||0, rate=Math.round(((m.occupied||0)+reserved)/Math.max(1,m.total)*100);
 const qt=m.queueTotal??((m.queued||0)+(m.unassigned||0)+(m.hotelGuests||0)),alertTotal=(m.alerts||0)+(m.hotelOverdue||0);
 const kpis=[
  ['房间总量',m.total,'分布于 '+state.apartments.length+' 套公寓','resources','resources',''],
  ['已占用',m.occupied,'已预订 '+reserved+' 间待入住','bookings','bookings','cyan'],
  ['今日空房',m.free,'需核对性别与日期','calendar','calendar','mint'],
  ['排队人数',qt,'公寓排队 '+(m.queued||0)+' · 待分配 '+(m.unassigned||0)+' · 酒店 '+(m.hotelGuests||0),'queue','queue','violet'],
  ['到期预警',alertTotal,'房间 '+m.alerts+' · 酒店超期 '+(m.hotelOverdue||0)+' · 待审批 '+((m.pendingApprovals||0)+(m.checkoutPending||0)),'alerts','alerts','amber'],
  ['超期未退',m.overdue,'需管理员处理','alerts','alerts','red']
 ];
 const cards=kpis.map(([label,n,h,i,p,c])=>'<button class="kpi '+c+(p==='queue'&&qt>0?' has-count':'')+'" data-act="go" data-id="'+p+'"><div class="kpi-top"><span>'+label+'</span>'+icon(i)+'</div><strong>'+n+'</strong><small>'+h+'</small></button>').join('');
 const matrix='<div class="apt-grid">'+state.apartments.map(a=>{
  const rs=state.rooms.filter(r=>r.apartmentId===a.id);
  const thumb=a.layout?'<button type="button" class="apt-thumb" data-act="layout-view" data-id="'+esc(a.id)+'" title="查看户型图" aria-label="查看 '+esc(a.name)+' 户型图"><img src="'+esc(a.layout)+'" alt=""></button>':(state.role==='admin'?'<button type="button" class="apt-thumb empty" data-act="layout-view" data-id="'+esc(a.id)+'" title="上传户型图" aria-label="上传 '+esc(a.name)+' 户型图"><b>＋</b><span>户型图</span></button>':'');
  return '<div class="apt"><div class="apt-head"><div><h3>'+esc(aptLabel(a))+'</h3><div class="sub">'+esc(a.location)+' · '+esc(apartmentGender(a.id,t))+'</div></div><div class="apt-tools">'+thumb+badge(rs.length+' 间')+'</div></div><div class="room-grid">'+rs.map(r=>roomCard(r,t)).join('')+'</div></div>';
 }).join('')+'</div>';
 return '<div class="command-hero"><div class="hero-copy"><span class="eyebrow">RESOURCE SITUATION / MY</span><h2>马来西亚住宿资源态势</h2><p>'+t+' · 资源、预警、排队与审批待办实时汇总</p><div class="actions">'+btn('＋ 申请住宿','new-request','','primary')+btn('查询空房','match')+btn('大屏模式','screen')+checkoutEntryBtn()+'</div></div><div class="gauge" style="--rate:'+rate+'%"><div><strong>'+rate+'<em>%</em></strong><small>占用率（含预订）</small></div></div></div>'+
 '<div class="kpi-grid">'+cards+'</div><div class="command-grid">'+section('公寓资源矩阵','今日入住情况 · 点击房间查看详情，点击指标进入对应页面',matrix)+'</div>'+
 alertBand()+
 transferTicker()+
 overviewMore();
}
const hotelGuests=()=>(state.hotels||[]).filter(h=>h.status==='staying').slice().sort((a,b)=>(Number(!!(b.end&&b.end<today()))-Number(!!(a.end&&a.end<today())))||String(a.checkIn||a.start).localeCompare(String(b.checkIn||b.start)));
function checkoutEntryBtn(){
 const n=state.role==='admin'?(state.summary?.checkoutPending||0):0;
 return '<button type="button" class="btn hero-checkout'+(n?' has-pending':'')+'" data-act="checkout-board" title="查看目前所有在住人员并办理退房">办理退宿'+(n?'<i class="btn-count" aria-label="待审批退宿申请 '+n+' 条">'+n+'</i>':'')+'</button>';
}
function hotelDays(h){return h.daysStayed??(h.checkIn?Math.max(0,Math.round((day(today())-day(h.checkIn))/DAY)):0);}
function hotelOverdueDays(h){return h.end&&h.end<today()?Math.round((day(today())-day(h.end))/DAY):0;}

/* ===== v2.12 到期预警整条重点区（位于调房动态上方）：红色图标突显 + 酒店居住 + 待审批滚动提醒 + 查看全部下钻 ===== */
function waitLabel(hours){
 const h=Number(hours)||0;
 return h>=24?Math.round(h/24)+' 天':Math.max(1,h)+' 小时';
}
function approvalTicker(){
 const ap=state.summary.approvalItems||[];if(!ap.length)return '';
 const items=ap.slice(0,12).map(a=>'<span class="at-item'+(a.overdue?' over':'')+'"><i class="at-tag">'+(a.overdue?'逾期':'待审批')+'</i><b>'+esc(a.nodeLabel)+' · '+esc(a.person)+'</b><em>负责人 '+esc(a.owner)+' · '+(a.overdue?'逾期 '+a.overdueDays+' 天（已计入违规报表）':'已等待 '+waitLabel(a.ageHours))+'</em></span>').join('<span class="ticker-sep" aria-hidden="true">◆</span>');
 const over=ap.filter(a=>a.overdue).length,dur=Math.max(18,Math.min(80,ap.length*9));
 return '<div class="approval-ticker'+(over?' has-overdue':'')+'" role="group" aria-label="待审批滚动提醒"><div class="at-label"><span class="at-ico" aria-hidden="true">!</span><div><b>待审批提醒</b><small>'+(over?'逾期 '+over+' 条 / 共 '+ap.length+' 条':'共 '+ap.length+' 条')+'</small></div></div><button type="button" class="at-window" data-act="alert-all" title="点击查看待审批节点并审批"><div class="at-track" style="--ticker-dur:'+dur+'s"><div class="at-group">'+items+'</div><div class="at-group" aria-hidden="true">'+items+'</div></div></button></div>';
}
function alertBandCard(c){
 return '<button type="button" class="ab-card'+(c.urgent?' urgent':'')+(c.kind==='hotel'?' hotel':'')+(c.kind==='co'?' co':'')+'" data-act="'+(c.act||'alert-all')+'" title="点击查看全部明细表"><span class="ab-ico">'+(c.kind==='hotel'?'<span aria-hidden="true">🏨</span>':icon('alerts'))+'</span><span class="ab-text"><b>'+c.title+'</b><small>'+c.sub+'</small></span><em class="ab-tag">'+c.tag+'</em></button>';
}
function alertBand(){
 const m=state.summary,alerts=(m.alertItems||[]).slice().sort((a,b)=>a.days-b.days),gs=hotelGuests(),ap=m.approvalItems||[],coPending=state.role==='admin'?(state.checkoutRequests||[]):[];
 const over=alerts.filter(a=>a.days<0),todayA=alerts.filter(a=>a.days===0),soon=alerts.filter(a=>a.days>0);
 const hotelOver=gs.filter(h=>hotelOverdueDays(h)>0),apOver=ap.filter(a=>a.overdue);
 const list=[];
 for(const c of coPending)list.push({kind:'co',urgent:false,act:'checkout-board',title:esc(c.name)+' · '+esc(c.roomName||''),sub:'员工发起退宿申请 · 退房日期 '+esc(c.date)+' · 待管理员审批',tag:'退宿待审批'});
 for(const b of over)list.push({kind:'room',urgent:true,title:esc(room(b.roomId)?.name||'房间')+' · '+esc(b.name),sub:'超期 '+(-b.days)+' 天未退 · 计划退房 '+esc(b.end),tag:'超期 '+(-b.days)+' 天'});
 for(const h of hotelOver)list.push({kind:'hotel',urgent:true,title:esc(h.name)+' · '+esc(h.gender),sub:'酒店居住超期 '+hotelOverdueDays(h)+' 天 · 已居住 '+hotelDays(h)+' 天',tag:'酒店超期'});
 for(const b of todayA)list.push({kind:'room',urgent:true,title:esc(room(b.roomId)?.name||'房间')+' · '+esc(b.name),sub:'今日到期 · 请确认退房或调整结束日期',tag:'今日到期'});
 for(const b of soon)list.push({kind:'room',urgent:false,title:esc(room(b.roomId)?.name||'房间')+' · '+esc(b.name),sub:esc(b.days)+' 天后到期 · '+esc(b.end),tag:b.days+' 天后'});
 for(const h of gs.filter(x=>hotelOverdueDays(x)<=0))list.push({kind:'hotel',urgent:false,title:esc(h.name)+' · '+esc(h.gender),sub:'酒店居住 · 已居住 '+hotelDays(h)+' 天 · 结束 '+esc(h.end||'长期'),tag:'酒店居住'});
 const total=list.length,cards=list.slice(0,8).map(alertBandCard).join('')+(total>8?'<button type="button" class="ab-card ab-more" data-act="alert-all"><span class="ab-ico">＋</span><span class="ab-text"><b>还有 '+(total-8)+' 条预警 / 酒店记录</b><small>点击查看全部明细表</small></span><em class="ab-tag">查看全部</em></button>':'');
 const coCount=coPending.length,apTotal=ap.length+coCount;
 const stats=[
  ['房间超期',over.length,'red'],['今日到期',todayA.length,todayA.length?'red':''],['临近到期',soon.length,soon.length?'amber':''],
  ['酒店居住',gs.length+(hotelOver.length?' · 超期 '+hotelOver.length:''),hotelOver.length?'red':'hotel'],['待审批',apTotal+(apOver.length?' · 逾期 '+apOver.length:''),apOver.length?'red':(apTotal?'amber':'')]
 ].map(([l,v,c])=>'<div class="ab-stat '+(c||'')+(String(v).match(/[1-9]/)?' on':'')+'"><small>'+l+'</small><b>'+v+'</b></div>').join('');
 const urgent=over.length+hotelOver.length+todayA.length+apOver.length;
 return '<section class="alert-band'+(urgent?' has-urgent':'')+'" aria-label="到期预警与待审批重点提示">'+
  '<div class="ab-head"><div class="ab-title"><span class="ab-pulse" aria-hidden="true">'+icon('alerts')+'</span><div><h2>到期预警 <em>重点提示区</em></h2><p class="sub">超期与临近到期房间 · 酒店居住人员 · 流程待审批滚动提醒 · 红色突显需优先处理</p></div></div><div class="ab-actions">'+(state.role==='admin'?btn('预警中心','go','alerts'):'')+'<button type="button" class="btn ab-all" data-act="alert-all">查看全部明细 →</button></div></div>'+
  '<div class="ab-stats">'+stats+'</div>'+
  approvalTicker()+
  (total?'<div class="ab-cards">'+cards+'</div>':'<div class="ab-empty"><span class="ab-empty-ico" aria-hidden="true">✓</span>当前无到期预警、无酒店居住人员、无待审批事项</div>')+
 '</section>';
}
/* 保留酒店居住人员卡片块（供旧调用/独立弹窗复用） */
function hotelBlock(){
 const gs=hotelGuests(),plan=state.hotelPlan||{},canMove=gs.filter(h=>(plan[h.id]||[]).length).length;
 const rows=gs.slice(0,4).map(h=>{const over=hotelOverdueDays(h)>0;return '<button type="button" class="hotel-row'+(over?' urgent':'')+'" data-act="hotel-list"><span class="hotel-mark" aria-hidden="true">🏨</span><span class="hotel-row-text"><b>'+esc(h.name)+' · '+esc(h.gender)+'</b><small>入住 '+esc(h.checkIn||h.start)+' · 已居住 '+hotelDays(h)+' 天 · '+(over?'已超期 '+hotelOverdueDays(h)+' 天':'结束 '+esc(h.end||'长期'))+'</small></span>'+badge(over?'酒店超期':'酒店居住',over?'blocked':'hotel')+'</button>';}).join('');
 return '<div class="hotel-block"><div class="hotel-block-head"><span class="hotel-block-title"><i aria-hidden="true">🏨</i><b>酒店居住人员</b><em>'+gs.length+' 人</em></span><button type="button" class="hotel-all" data-act="hotel-list">查看全部 →</button></div>'+
  (gs.length?'<div class="hotel-list">'+rows+'</div>'+(gs.length>4?'<p class="hotel-more-tip">还有 '+(gs.length-4)+' 人，点击「查看全部」下钻查询</p>':'')+'<p class="hotel-foot">'+(canMove?'<b>'+canMove+' 人</b>可按性别与居住日期自动匹配空房 · 点击查看全部可调房或酒店退宿':'暂无可调入空房 · 点击查看全部可查看入住时间、已居住时间或办理酒店退宿')+'</p>':'<div class="hotel-empty">暂无酒店居住人员。分配房间遇男女混住冲突时，可安排酒店住宿。</div>')+'</div>';
}
const overviewTabs=[['timeline','入住时间线'],['arrivals','近期入住'],['advice','房源建议'],['building','公寓与户型'],['period','周期统计']];
const OVERVIEW_MS=5000;
function overviewTabList(){return overviewTabs.filter(([k])=>k!=='advice'||state.role==='admin');}
function stopOverviewAuto(){if(overviewTimer){clearTimeout(overviewTimer);overviewTimer=null;}}
function scheduleOverviewAuto(){
 stopOverviewAuto();
 if(!overviewAuto||!state||page!=='overview'||document.hidden)return;
 overviewTimer=setTimeout(()=>{
  overviewTimer=null;
  if(!state||page!=='overview'||!overviewAuto)return;
  if(document.hidden||!$('#modal').hidden||!$('#overviewMore')){scheduleOverviewAuto();return;}
  const tabs=overviewTabList(),i=tabs.findIndex(([k])=>k===overviewTab);
  overviewTab=tabs[(i+1)%tabs.length][0];
  updateOverviewMore();
 },OVERVIEW_MS);
}
function updateOverviewMore(){
 const cur=$('#overviewMore');
 if(!cur||page!=='overview'||!state){render();return;}
 cur.outerHTML=overviewMore();
 const cd=$('#calDate');if(cd)cd.onchange=()=>{if(cd.value){calendarStart=cd.value;render()}};
 scheduleOverviewAuto();
}
function overviewMore(){
 const tabs=overviewTabList();
 if(!tabs.some(([k])=>k===overviewTab))overviewTab='timeline';
 const bodies={
  timeline:()=>section('房间入住时间线','入住日计入，退房日可交接；超期未退持续占用',timeline(),btn('完整日历','go','calendar')),
  arrivals:()=>{const t=today(),list=state.bookings.filter(b=>['confirmed','checked'].includes(b.status)&&b.start>=t&&b.start<=add(t,7)).sort((a,b)=>a.start.localeCompare(b.start));return section('近期入住安排','未来 7 天已确认的入住安排',list.length?'<div class="arrival-grid">'+list.map(b=>'<div class="arrival"><span class="eyebrow">'+esc(b.start)+'</span><b>'+esc(b.name)+'</b><small>'+esc(room(b.roomId)?.name)+' · '+esc(b.gender)+'</small></div>').join('')+'</div>':'<div class="empty-state">未来 7 天暂无已确认入住</div>',btn('排队 '+(state.summary.queueTotal??state.summary.queued)+' 人','go','queue'));},
  advice:()=>advice(),
  building:()=>building3d(),
  period:()=>periodStats()
 };
 return '<div class="overview-more" id="overviewMore"><div class="overview-bar"><div class="seg-tabs" role="tablist" aria-label="总览展示内容">'+tabs.map(([k,l])=>'<button type="button" class="seg-tab '+(overviewTab===k?'active':'')+'" role="tab" aria-selected="'+(overviewTab===k)+'" data-act="overview-tab" data-id="'+k+'"><span class="seg-label">'+l+'</span>'+(overviewTab===k&&overviewAuto?'<i class="seg-progress" aria-hidden="true" style="--seg-ms:'+OVERVIEW_MS+'ms"></i>':'')+'</button>').join('')+'</div>'+
  '<button type="button" class="auto-toggle '+(overviewAuto?'on':'')+'" data-act="overview-auto" aria-pressed="'+overviewAuto+'" title="'+(overviewAuto?'每 5 秒自动切换下一项；点击任意标签可停留查看':'点击恢复每 5 秒自动循环展示')+'"><span aria-hidden="true">'+(overviewAuto?'❚❚':'▶')+'</span>'+(overviewAuto?'暂停轮播':'自动轮播')+'</button>'+
  '<span class="auto-hint">'+(overviewAuto?'约 5 秒自动切换 · 点击标签可停留':'已暂停轮播 · 点击标签查看，或恢复自动轮播')+'</span></div>'+
  '<div class="tab-body" role="tabpanel">'+bodies[overviewTab]()+'</div></div>';
}
function tickerTime(at){
 try{return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Kuala_Lumpur',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(at));}catch(e){return '';}
}
function tickerItems(){
 const list=(state.transfers||[]).slice(0,12);
 if(list.length)return list.map(x=>({tag:'调房',cls:'move',text:(x.name||'住客')+' · '+x.from+' → '+x.to,meta:(x.date||'')+' 起'+(x.end?' 至 '+x.end:' · 长期')+(x.reason?' · '+x.reason:'')}));
 if(state.role!=='admin')return [{tag:'提示',cls:'idle',text:'调房动态仅管理员可见',meta:'员工可查看总览、房间入住日历、申请住宿与进度查询'}];
 const labels={transfer:['调房','move'],checkin:['入住','in'],checkout:['退房','out'],extend:['续住','in'],adjust:['改期','move'],queue:['排队','idle']};
 const logs=(state.logs||[]).filter(l=>labels[l.type]).slice(0,12);
 if(logs.length)return logs.map(l=>{const [tag,cls]=labels[l.type];return {tag,cls,text:l.message,meta:tickerTime(l.at)};});
 return [{tag:'动态',cls:'idle',text:'暂无调房及住客变动记录',meta:'发生调房、入住、退房或续住后将在此实时滚动播报'}];
}
function transferTicker(){
 const items=tickerItems();
 const group=items.map(x=>'<span class="ticker-item"><i class="ticker-tag '+x.cls+'">'+esc(x.tag)+'</i><b>'+esc(x.text)+'</b>'+(x.meta?'<em>'+esc(x.meta)+'</em>':'')+'</span>').join('<span class="ticker-sep" aria-hidden="true">◆</span>');
 const idle=items.length===1&&items[0].cls==='idle';
 const dur=Math.max(16,Math.min(72,items.length*8));
 return '<div class="ticker" role="group" aria-label="调房动态" tabindex="0">'+
  '<div class="ticker-label"><span class="ticker-ico" aria-hidden="true">⇄</span><div><b>调房动态</b><small>实时滚动</small></div></div>'+
  '<div class="ticker-window"><div class="ticker-track'+(idle?' static':'')+'" style="--ticker-dur:'+dur+'s"><div class="ticker-group">'+group+'</div>'+(idle?'':'<div class="ticker-group" aria-hidden="true">'+group+'</div>')+'</div></div>'+
 '</div>';
}
function persona(name,i){
 const pal=[['#123c52','#58d9f2'],['#1c4034','#56dfb6'],['#352f55','#b4a2ff']][i%3];
 return '<svg class="persona" viewBox="0 0 64 64" role="img" aria-label="'+esc(name)+' 虚拟人像"><circle cx="32" cy="32" r="31" fill="'+pal[0]+'"/><path d="M9 61c1.5-12 11-18 23-18s21.5 6 23 18" fill="'+pal[1]+'" opacity=".9"/><path d="M26.5 42h11l-1.5 9h-8z" fill="#e9f2f8"/><circle cx="32" cy="26" r="11.5" fill="#f3d2b6"/><path d="M20.5 26.5c-.5-8 4.5-13 11.5-13s12 5 11.5 13c-1.5-4.5-5-6.5-11.5-6.5s-10 2-11.5 6.5z" fill="#1c2a36"/><circle cx="28" cy="26.5" r="1.5" fill="#1c2a36"/><circle cx="36" cy="26.5" r="1.5" fill="#1c2a36"/><path d="M28 31.5c2.5 2 5.5 2 8 0" stroke="#a3654b" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>';
}
function contactPanel(){
 const cs=state.contacts||[];
 const body=cs.length?'<div class="contact-grid">'+cs.map((c,i)=>{
  const phones=[String(c.phone||''),String(c.alt||'')].flatMap(x=>x.split(/[\/、,，;；]+/)).map(x=>x.trim()).filter(Boolean);
  const main=phones[0]||'';
  return '<div class="contact-card">'+persona(c.name,i)+'<div class="contact-body"><h3>'+esc(c.name)+(c.role?'<span class="contact-role">'+esc(c.role)+'</span>':'')+'</h3>'+phones.map((ph,j)=>'<a class="contact-phone'+(j?' alt':'')+'" href="tel:'+esc(ph.replace(/[^\d+]/g,''))+'">'+(j?'备用 ':'')+esc(ph)+'</a>').join('')+(phones.length?'':'<small class="sub">电话待补充</small>')+'</div>'+(main?'<a class="btn primary contact-call" href="tel:'+esc(main.replace(/[^\d+]/g,''))+'" aria-label="拨打 '+esc(c.name)+' 的电话">拨打</a>':'')+'</div>';
 }).join('')+'</div>':'<div class="empty-state">管理员尚未设置住房联系人</div>';
 return section('住房管理联系人','流程跟催 · 入住协调 · 到期提醒，点击电话可直接拨打',body,btn('编辑联系人','contacts'));
}
