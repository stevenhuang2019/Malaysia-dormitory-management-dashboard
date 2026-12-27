'use strict';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=86400000, day=s=>Date.parse(s+'T00:00:00Z'), add=(s,n)=>new Date(day(s)+n*DAY).toISOString().slice(0,10);
const today=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const g=t=>p.find(x=>x.type===t).value;return g('year')+'-'+g('month')+'-'+g('day')};
let state, page='overview', calendarStart=today(), calendarDays=14, timelineMode='chart', selectedChartDay=today(), calendarApartment='', modalHandler, matchTimer, matchVersion=0;
const navItems=[['overview','总览大屏'],['calendar','房间入住日历'],['request','申请住宿'],['requests','申请审核'],['progress','进度查询'],['queue','房源排队'],['alerts','预警中心'],['bookings','入住记录'],['reports','日报与报表'],['transfer','批量导入导出'],['resources','资源设置'],['notifications','推送设置']];
const paths={
 overview:'M3 3h8v8H3z M14 3h7v5h-7z M14 11h7v10h-7z M3 14h8v7H3z',
 calendar:'M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16',
 request:'M6 3h9l5 5v13H6z M14 3v6h6 M9 15h8 M13 11v8',
 requests:'M4 4h16v16H4z M8 12l3 3 6-7',
 queue:'M4 6h16 M4 12h12 M4 18h8 M18 15v6 M15 18h6',
 alerts:'M12 3 2 20h20z M12 9v5 M12 17v1',
 bookings:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v6l4 2',
 reports:'M5 3h14v18H5z M8 17v-4 M12 17V8 M16 17v-6',
 transfer:'M4 8h15l-4-4 M20 16H5l4 4',
 resources:'M3 10 12 3l9 7v11H3z M8 21v-8h8v8',
 notifications:'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20h4',
 users:'M8 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M2 20v-2c0-5 12-5 12 0v2 M16 5c5 0 5 7 0 7 M17 14c4 0 5 2 5 6'
};
const icon=k=>'<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(paths[k]||paths.overview)+'"/></svg>';
function clockTick(){const el=$('#clock');if(el)el.textContent=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Kuala_Lumpur',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date())+' MYT';}
setInterval(clockTick,15000);clockTick();
const room=id=>state.rooms.find(r=>r.id===id);
const apt=id=>state.apartments.find(a=>a.id===id);
const unit=a=>a?.block?a.block+'座'+(a.floor?a.floor+'层':''):'';
const aptLabel=a=>a?a.name+(unit(a)?'（'+unit(a)+'）':''):'';
const overlap=(a,b,c,d)=>a<d&&c<b;
const leaveWindows=b=>b.leaves||(b.leave?[b.leave]:[]);
function segments(b){
 if(b.status==='cancelled')return [];
 const end=b.status==='checked'&&b.end&&b.end<today()?'9999-12-31':b.end||'9999-12-31';
 const windows=b.type==='long'?leaveWindows(b).filter(w=>day(w.back)-day(w.out)>4*DAY).slice().sort((a,c)=>a.out.localeCompare(c.out)):[];
 const result=[];let cursor=b.start;
 for(const w of windows){if(w.back<=cursor||w.out>=end)continue;if(cursor<w.out)result.push([cursor,w.out<end?w.out:end]);if(w.back>cursor)cursor=w.back;}
 if(cursor<end)result.push([cursor,end]);return result.filter(([a,e])=>a<e);
}
function roomStatus(id,d){
 if(state.blocks.some(b=>b.roomId===id&&b.start<=d&&d<b.end))return {kind:'blocked',label:'停用'};
 const all=state.bookings.filter(b=>b.roomId===id&&segments(b).some(([s,e])=>s<=d&&d<e)),b=all[0];
 if(!b)return {kind:'free',label:'可用'};
 return {kind:b.status==='confirmed'?'confirmed':'checked',label:b.status==='confirmed'?'已预订':'已占用',booking:b,all};
}
const badge=(label,kind='')=>'<span class="badge '+kind+'">'+esc(label)+'</span>';
const staffActs=['go','new-request','match','screen','calendar-apartment','chart-mode','chart-day','cal-prev','cal-next','cal-today','cal-days'];
const btn=(label,act,id='',cls='')=>state?.role==='staff'&&!staffActs.includes(act)?'':'<button class="btn '+cls+'" data-act="'+act+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
const section=(title,sub,body,extra='')=>'<section class="panel"><div class="panel-head"><div><h2>'+title+'</h2><p class="sub">'+sub+'</p></div>'+extra+'</div>'+body+'</section>';
function toast(msg){const el=$('#toast');el.textContent=msg;el.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,3500)}
async function api(path,data){const r=await fetch(path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const v=await r.json();if(!r.ok)throw Error(v.error||'操作失败');return v}
async function action(type,payload){state=await api('/api/action',{type,payload});closeModal();render();toast('操作已保存')}
function navigate(p){page=p;render();window.scrollTo({top:0,behavior:'smooth'});}
const timelineLabels={checked:'已占用',confirmed:'已预订',free:'可用',blocked:'停用'};
function calendarApartments(){return state.apartments.filter(a=>!calendarApartment||a.id===calendarApartment);}
function calendarRooms(){return calendarApartments().flatMap(a=>state.rooms.filter(r=>r.apartmentId===a.id));}
function countsForRooms(rooms,date){
 return TimelineData.dailyTotals(rooms.map(r=>[roomStatus(r.id,date)]),1)[0];
}
function statusGradient(c,total){
 if(!total)return '#254557';
 let at=0;return 'conic-gradient('+TimelineData.kinds.map(k=>{
  const start=at;at+=c[k]/total*100;return 'var(--room-'+k+') '+start+'% '+at+'%';
 }).join(',')+')';
}
function dailySummary(date){
 const rooms=calendarRooms(),counts=countsForRooms(rooms,date),total=rooms.length;
 const percent=total?Math.round(counts.checked/total*100):0;
 const dayName=['日','一','二','三','四','五','六'][new Date(day(date)).getUTCDay()];
 const legend=TimelineData.kinds.map(k=>'<div class="summary-key '+k+'"><i></i><span>'+timelineLabels[k]+'</span><b>'+counts[k]+'</b></div>').join('');
 const apartments=state.apartments.map(a=>{
  const rs=state.rooms.filter(r=>r.apartmentId===a.id),c=countsForRooms(rs,date),n=rs.length;
  const bars=TimelineData.kinds.map(k=>'<i class="'+k+'" style="width:'+(n?c[k]/n*100:0)+'%"></i>').join('');
  return '<button class="apartment-summary '+(calendarApartment===a.id?'selected':'')+'" data-act="calendar-apartment" data-id="'+esc(a.id)+'" aria-pressed="'+(calendarApartment===a.id)+'">'+
   '<span class="apartment-summary-head"><b>'+esc(a.name)+'</b><small>'+c.free+' / '+n+' 间可用</small></span><span class="apartment-stack">'+bars+'</span>'+
   '<span class="apartment-caption">已占用 '+c.checked+' · 已预订 '+c.confirmed+' · 停用 '+c.blocked+'</span></button>';
 }).join('');
 const overdue=date===today()?rooms.filter(r=>{const z=roomStatus(r.id,date);return z.kind==='checked'&&z.booking?.end&&z.booking.end<date;}).length:0;
 return '<div class="daily-summary"><div class="daily-summary-head"><div><span class="eyebrow">入住情况汇总</span><h3>'+date+' · 周'+dayName+'</h3></div>'+
  '<div class="summary-scope-group"><span class="summary-scope">'+esc(calendarApartment?apt(calendarApartment)?.name:'全部公寓')+' · '+total+' 间房</span>'+(calendarApartment?btn('查看全部公寓','calendar-apartment',''):'')+'</div></div>'+
  '<div class="daily-summary-body"><div class="summary-overview"><div class="summary-ring" style="background:'+statusGradient(counts,total)+'"><div><b>'+percent+'%</b><small>占用率</small></div></div>'+
  '<div class="summary-keys">'+legend+'</div></div><div class="summary-apartments"><div class="summary-section-label">各公寓分布 · 点击筛选</div><div class="apartment-summaries">'+apartments+'</div></div></div>'+
  (overdue?'<button class="summary-overdue" data-act="go" data-id="alerts">今日有 '+overdue+' 间超期未退 · 查看预警 →</button>':'')+
  '<p class="footnote">点击时间线日期同步汇总。可用房间仍需核对入住日期及公寓性别限制。</p></div>';
}
function timelineChart(dates){
 const rooms=calendarRooms();
 const rows=rooms.map(r=>dates.map(d=>roomStatus(r.id,d)));
 const totals=TimelineData.dailyTotals(rows,dates.length);
 const selected=dates.includes(selectedChartDay)?selectedChartDay:dates[0];
 
 const weekdays=['日','一','二','三','四','五','六'];
 const dayName=d=>weekdays[new Date(day(d)).getUTCDay()];
 const headers=dates.map(d=>'<button class="chart-date '+(d===selected?'selected ':'')+(d===today()?'today':'')+'" data-act="chart-day" data-id="'+d+'" aria-pressed="'+(d===selected)+'" title="查看 '+d+' 入住汇总"><b>'+d.slice(5).replace('-','/')+'</b><small>周'+dayName(d)+'</small></button>').join('');
 const columns=totals.map((c,i)=>'<button class="chart-column '+(dates[i]===selected?'selected':'')+'" data-act="chart-day" data-id="'+dates[i]+'" aria-label="'+dates[i]+' '+TimelineData.kinds.map(k=>timelineLabels[k]+c[k]).join('，')+'">'+
 '<span class="stack">'+TimelineData.kinds.map(k=>'<i class="'+k+'" style="height:'+((c[k]/Math.max(1,rooms.length))*100)+'%"></i>').join('')+'</span></button>').join('');
 const rowsHtml=calendarApartments().map(a=>'<div class="chart-group"><div class="chart-group-label">'+esc(aptLabel(a))+'</div></div>'+
 state.rooms.filter(r=>r.apartmentId===a.id).map(r=>{
  const row=rows[rooms.indexOf(r)];
  const bars=TimelineData.groupRuns(row).map(run=>{
   const start=dates[run.start],end=add(start,run.length),z=run.status;
   const label=timelineLabels[z.kind]+(z.booking?' · '+z.booking.name:'');
   return '<button class="chart-bar '+z.kind+'" style="left:'+(run.start/dates.length*100)+'%;width:'+(run.length/dates.length*100)+'%" data-act="chart-detail" data-id="'+esc(r.id+'|'+start)+'" title="'+esc(r.name+' · '+start+' 至 '+end+' · '+label)+'" aria-label="'+esc(r.name+' '+start+' 至 '+end+' '+label)+'"><span>'+esc(label)+'</span></button>';
  }).join('');
  const todayIndex=dates.indexOf(today()),selectedIndex=dates.indexOf(selected);
  return '<div class="chart-row"><div class="chart-room"><b>'+esc(r.name)+'</b><small>'+esc(r.type)+'</small></div><div class="chart-track">'+bars+
   (selectedIndex>=0?'<i class="chart-selected-column" style="left:'+(selectedIndex/dates.length*100)+'%;width:'+(100/dates.length)+'%"></i>':'')+
   (todayIndex>=0?'<i class="chart-today-line" style="left:'+(todayIndex/dates.length*100)+'%"></i>':'')+'</div></div>';
 }).join('')).join('');
 return  '<div class="chart-scroll" tabindex="0" aria-label="入住时间图，可横向滚动"><div class="chart-canvas" style="--days:'+dates.length+';--chart-min:'+(112+dates.length*44)+'px">'+
 '<div class="chart-header"><div class="chart-room chart-corner">房间 / 日期</div><div class="chart-dates">'+headers+'</div></div>'+
 rowsHtml+'</div></div>'+
 '<p class="footnote">点击日期查看当天汇总，点击色条查看房间时段。色条按实际房态连续合并，退房日可交接。</p>';
}
function chartDetail(id){
 const [rid,start]=id.split('|'),r=room(rid);if(!r||!start)return;
 const dates=Array.from({length:calendarDays},(_,i)=>add(calendarStart,i));
 const index=dates.indexOf(start);if(index<0)return;
 const runs=TimelineData.groupRuns(dates.map(d=>roomStatus(rid,d)));
 const run=runs.find(x=>x.start===index);if(!run)return;
 const z=run.status,end=add(start,run.length);
 openModal(r.name+' · 入住详情','<div class="item"><div class="item-top"><b>'+esc(apt(r.apartmentId)?.name)+' · '+esc(r.type)+'</b>'+badge(timelineLabels[z.kind],z.kind)+'</div><p>图表时段 '+esc(start)+' 至 '+esc(end)+'（不含结束日）</p>'+
 (z.booking?'<p>入住人员 '+esc(z.booking.name)+'</p><p>登记时间 '+esc(z.booking.start)+' 至 '+esc(z.booking.end||'长期')+'</p>':'')+'</div><p class="footnote">时段按当前图表范围显示。</p>');
}
function timeline(){
 const dates=Array.from({length:calendarDays},(_,i)=>add(calendarStart,i));
 if(!dates.includes(selectedChartDay))selectedChartDay=dates[0];
 if(calendarApartment&&!state.apartments.some(a=>a.id===calendarApartment))calendarApartment='';
 const table='<div class="scroll"><table class="timeline"><thead><tr><th>房间</th>'+dates.map(d=>'<th><button class="table-date '+(d===selectedChartDay?'selected':'')+'" data-act="chart-day" data-id="'+d+'">'+d.slice(5).replace('-','/')+'</button></th>').join('')+'</tr></thead><tbody>'+
 calendarRooms().map(r=>'<tr><td>'+esc(r.name)+'</td>'+dates.map(d=>{const s=roomStatus(r.id,d);return '<td class="'+({checked:'occupied',confirmed:'reserved',free:'empty',blocked:'blocked'}[s.kind])+'" title="'+esc(d+' '+r.name+' '+s.label)+'">'+({checked:'住',confirmed:'订',free:'空',blocked:'停'}[s.kind])+'</td>'}).join('')+'</tr>').join('')+'</tbody></table></div>';
 return '<div class="toolbar timeline-tools">'+btn('‹ 上段','cal-prev')+'<input aria-label="起始日期" id="calDate" type="date" value="'+calendarStart+'">'+btn('下段 ›','cal-next')+btn('今天','cal-today')+
 '<div class="tabs">'+[7,14,30].map(n=>'<button class="btn '+(n===calendarDays?'active':'')+'" data-act="cal-days" data-id="'+n+'">'+n+'天</button>').join('')+'</div>'+
 '<div class="tabs timeline-switch">'+[['chart','图表'],['table','表格']].map(([v,l])=>'<button class="btn '+(timelineMode===v?'active':'')+'" data-act="chart-mode" data-id="'+v+'" aria-pressed="'+(timelineMode===v)+'">'+l+'</button>').join('')+'</div></div>'+
 dailySummary(selectedChartDay)+(timelineMode==='chart'?timelineChart(dates):table)+
 '<div class="legend timeline-legend"><span style="--c:#56dfb6">可用</span><span style="--c:#58b7f2">已占用</span><span style="--c:#ffc36c">已预订</span><span style="--c:#ff747c">停用</span></div>';
}
function apartmentGender(id,d){const genders=[...new Set(state.bookings.filter(b=>room(b.roomId)?.apartmentId===id&&segments(b).some(([s,e])=>s<=d&&d<e)).map(b=>b.gender))];return genders.length===1?genders[0]+'士住宿':genders.length?'需协调':'当前无性别占用限制';}
function overview(){
 const t=today(), m=state.summary, rate=Math.round(m.occupied/Math.max(1,m.total)*100);
 const kpis=[['资源总量',m.total,'套公寓 '+state.apartments.length,'resources','resources',''],['已占用',m.occupied,'今日占用','bookings','bookings','cyan'],['今日空房',m.free,'需核对性别与日期','calendar','calendar','mint'],['排队人数',m.queued,'点击查看队列','queue','queue','violet'],['到期预警',m.alerts,'提前 '+state.settings.leadDays+' 天及到期','alerts','alerts','amber'],['超期未退',m.overdue,'需管理员处理','alerts','alerts','red']];
 const cards=kpis.map(([label,n,h,i,p,c])=>'<button class="kpi '+c+'" data-act="go" data-id="'+p+'"><div class="kpi-top"><span>'+label+'</span>'+icon(i)+'</div><strong>'+n+'</strong><small>'+h+'</small></button>').join('');
 const matrix='<div class="apt-grid">'+state.apartments.map(a=>'<div class="apt"><div class="apt-head"><div><h3>'+esc(aptLabel(a))+'</h3><div class="sub">'+esc(a.location)+' · '+esc(apartmentGender(a.id,t))+'</div></div>'+badge(state.rooms.filter(r=>r.apartmentId===a.id).length+' 间')+'</div><div class="room-grid">'+state.rooms.filter(r=>r.apartmentId===a.id).map(r=>{const z=roomStatus(r.id,t),b=z.booking,over=b?.status==='checked'&&b.end&&b.end<t;return '<div class="room-card '+(over?'overdue':z.kind)+'"><div class="room-line"><strong>'+esc(r.name)+'</strong>'+badge(over?'超期':z.label,over?'blocked':z.kind)+'</div><small>'+esc(r.type)+' · '+(z.all?.length||0)+'/'+(r.capacity||1)+' 床'+(b?' · '+esc(z.all.map(x=>x.name).join('、')):'')+'</small></div>'}).join('')+'</div></div>').join('')+'</div>';
 const warnings=m.alertItems.slice().sort((a,b)=>a.days-b.days);
 const alertList=warnings.length?warnings.slice(0,5).map(b=>'<button class="alert-row '+(b.days<0?'urgent':'')+'" data-act="go" data-id="alerts"><span class="alert-mark">'+(b.days<0?'!':'◷')+'</span><span><b>'+esc(room(b.roomId)?.name)+' · '+esc(b.name)+'</b><small>'+(b.days<0?'超期 '+(-b.days)+' 天':b.days===0?'今日到期':b.days+' 天后到期')+' · '+esc(b.end)+'</small></span></button>').join(''):'<div class="empty-state">暂无到期预警</div>';
 const arrivals=state.bookings.filter(b=>['confirmed','checked'].includes(b.status)&&b.start>=t&&b.start<=add(t,7)).sort((a,b)=>a.start.localeCompare(b.start));
 return '<div class="command-hero"><div class="hero-copy"><span class="eyebrow">RESOURCE SITUATION / MY</span><h2>马来西亚住宿资源态势</h2><p>'+t+' · 资源、预警与人员安排实时汇总</p><div class="actions">'+btn('＋ 申请住宿','new-request','','primary')+btn('查询空房','match')+btn('大屏模式','screen')+'</div></div><div class="gauge" style="--rate:'+rate+'%"><div><strong>'+rate+'<em>%</em></strong><small>房间占用率</small></div></div></div>'+
 (m.overdue?'<button class="critical-banner" data-act="go" data-id="alerts"><span>!</span><b>超期未退 '+m.overdue+' 间</b><small>房间持续占用，请优先确认退房或延期</small><strong>查看预警 →</strong></button>':'')+'<div class="kpi-grid">'+cards+'</div><div class="command-grid">'+section('公寓资源矩阵','今日入住情况 · 点击上方指标进入对应管理页面',matrix)+'<div>'+section('到期预警','需优先处理超期与临近到期',alertList,btn('查看全部','go','alerts'))+transferPanel()+'</div>'+'</div>'+
 advice()+building3d()+section('近期入住安排','未来 7 天已确认的入住安排',arrivals.length?'<div class="arrival-grid">'+arrivals.map(b=>'<div class="arrival"><span class="eyebrow">'+esc(b.start)+'</span><b>'+esc(b.name)+'</b><small>'+esc(room(b.roomId)?.name)+' · '+esc(b.gender)+'</small></div>').join('')+'</div>':'<div class="empty-state">未来 7 天暂无已确认入住</div>',btn('排队 '+m.queued+' 人','go','queue'))+
 section('房间入住时间线','入住日计入，退房日可交接；超期未退持续占用',timeline(),btn('完整日历','go','calendar'))+periodStats();
}
function transferPanel(){
 const list=(state.transfers||[]).slice(0,4);
 return section('调房动态','最近调房记录',list.length?list.map(x=>'<div class="item"><h3>'+esc(x.from)+' → '+esc(x.to)+' · '+esc(x.name)+'</h3><p>'+esc(x.date)+' 起 · 至 '+esc(x.end||'长期')+'</p><p>'+esc(x.reason)+'</p></div>').join(''):'<div class="empty-state">暂无调房</div>');
}
function contactPanel(){
 return section('住房管理联系人','流程跟催请联系',(state.contacts||[]).map(c=>'<div class="item" style="display:flex;gap:12px;align-items:center"><span style="width:44px;height:44px;border-radius:50%;background:#48708c;display:grid;place-items:center;font-size:20px">'+esc(c.name.slice(0,1))+'</span><div><h3>'+esc(c.name)+'</h3><p>'+esc(c.phone)+'</p></div></div>').join('')||'<div class="empty-state">管理员尚未设置</div>',btn('编辑联系人','contacts'));
}
function requests(){
 const labels={pending:'待审核',queued:'排队中',approved:'已批准',rejected:'已拒绝',cancelled:'已取消',expired:'已过期'};
 return section('住宿申请','审核时重新检查房间时间和公寓性别限制',state.requests.length?state.requests.slice().reverse().map(q=>'<div class="item"><div class="item-top"><h3>'+esc(q.name)+' · '+esc(q.gender)+'</h3>'+badge(labels[q.status],q.status==='pending'?'confirmed':'')+'</div><p>'+esc(q.department)+' · '+(q.type==='long'?'长期派驻':'短期出差')+'</p><p>住宿 '+esc(q.start)+' 至 '+esc(q.end||'待定')+' · '+esc(q.apartmentId?apt(q.apartmentId)?.name:'无位置偏好')+'</p><p>驻马 '+esc(q.arrival)+' 至 '+esc(q.departure||'待定')+'</p>'+(q.note?'<p>备注 '+esc(q.note)+'</p>':'')+(q.roomId?'<p>分配房间 '+esc(room(q.roomId)?.name)+'</p>':'')+(q.reason?'<p>原因 '+esc(q.reason)+'</p>':'')+(['pending','queued'].includes(q.status)?'<div class="actions">'+btn('查看推荐与分配','approve',q.id,'primary')+(q.status==='pending'?btn('加入排队','queue',q.id):btn('移出排队','dequeue',q.id))+btn('拒绝','reject',q.id,'danger')+btn('取消申请','cancel-request',q.id)+'</div>':'')+'</div>').join(''):'<div class="empty-state">暂无申请</div>',btn('＋ 新申请','new-request','','primary'));
}
function bookings(){
 return section('入住与保留记录','长期离境超过 4 天时，离境至返程窗口可供匹配',state.bookings.slice().reverse().map(b=>{
 const r=room(b.roomId), labels={checked:'已入住',confirmed:'已确认',closed:'已退房',cancelled:'已取消'};
 let actions='';
 if(b.status==='confirmed')actions+=btn('确认入住','checkin',b.id)+btn('取消预订','cancel',b.id,'danger');
 if(['checked','confirmed'].includes(b.status)){
 actions+=btn('调房','transfer',b.id,'primary')+btn('调整结束日期','extend',b.id)+btn('确认退房','checkout',b.id);
 if(b.type==='long')actions+=btn('登记离境','leave',b.id);
 }
 return '<div class="item"><div class="item-top"><h3>'+esc(b.name)+' · '+esc(r?.name)+'</h3>'+badge(labels[b.status],b.status==='checked'?'checked':b.status==='confirmed'?'confirmed':'')+'</div><p>'+esc(apt(r?.apartmentId)?.name)+' · '+esc(b.gender)+' · '+(b.type==='long'?'长期派驻':'短期出差')+'</p><p>'+esc(b.start)+' 至 '+esc(b.end||'长期保留')+'</p>'+
 (leaveWindows(b).map((w,i)=>'<div class="notice">'+(day(w.back)-day(w.out)>4*DAY?'可释放窗口 ':'保留房间 ')+esc(w.out)+' 至 '+esc(w.back)+'（返程日恢复占用） '+(day(w.back)-day(w.out)>4*DAY?btn('查看匹配建议','leave-match',b.id+'|'+i):'')+(['checked','confirmed'].includes(b.status)?btn('编辑','leave-edit',b.id+'|'+i)+btn('取消记录','remove-leave',b.id+'|'+i):'')+'</div>').join(''))+
 '<div class="actions">'+actions+'</div></div>'
 }).join(''));
}
function resources(){
 return section('公寓与房间配置','房间按公寓管理，每间房限住一人', '<div class="actions" style="margin-bottom:15px">'+btn('新增公寓','apartment','','primary')+btn('新增房间','room')+btn('设置停用','block')+'</div>'+
 state.apartments.map(a=>'<div class="item"><h3>'+esc(aptLabel(a))+'</h3><p>'+esc(a.location)+'</p>'+btn('修改名称与位置','apartmentUpdate',a.id)+state.rooms.filter(r=>r.apartmentId===a.id).map(r=>'<div class="row" style="justify-content:space-between;margin-top:9px"><span>'+esc(r.name)+' · '+esc(r.type)+' · '+(r.capacity||1)+' 床</span>'+btn('房型与床位','roomUpdate',r.id)+'</div>').join('')+'</div>').join('')+
 '<h3 style="margin:16px 0 8px">停用记录</h3>'+(state.blocks.length?state.blocks.map(b=>'<div class="item"><div class="row">'+esc(room(b.roomId)?.name)+' · '+esc(b.start)+' 至 '+esc(b.end)+' · '+esc(b.reason)+btn('取消停用','unblock',b.id)+'</div></div>').join(''):'<p class="sub">暂无停用记录</p>'))+
 section('操作记录','最近的业务变更',state.logs.length?state.logs.slice(0,30).map(l=>'<div class="item"><p>'+esc(new Date(l.at).toLocaleString('zh-CN'))+' · '+esc(l.message)+'</p></div>').join(''):'<div class="empty-state">暂无操作记录</div>');
}
function render(){
 if(!state)return;
 $('#nav').innerHTML=navItems.filter(([p])=>state.role!=='staff'||['overview','calendar','request','progress'].includes(p)).map(([p,l])=>'<button class="nav-btn '+(page===p?'active':'')+'" data-act="go" data-id="'+p+'">'+icon(p)+'<span>'+l+'</span>'+(p==='alerts'&&state.summary.overdue?'<i class="nav-alert"></i>':'')+'</button>').join('');
 $('#title').textContent=page==='overview'?'住宿指挥中心':navItems.find(x=>x[0]===page)?.[1]||'住宿指挥中心';
 if(state.role==='staff'&&!['overview','calendar','request','progress'].includes(page))page='overview';
 if(page==='request'){page='overview';render();requestForm();return;}
 const pages={progress:progressPage,overview,calendar:()=>section('房间入住日历','按日期查看可用、预订、入住和停用状态',timeline(),btn('查询空房','match'))+section('房间调整','选择在住或已预订人员调房',state.bookings.filter(b=>['checked','confirmed'].includes(b.status)).map(b=>btn(room(b.roomId)?.name+' · '+b.name,'transfer',b.id)).join(' '))+contactPanel(),requests,bookings,resources,queue:queuePage,alerts:alertsPage,reports:reportsPage,transfer:transferPage,notifications:notificationsPage};
 const oldScroll=$('.chart-scroll')?.scrollLeft||0;
 $('#content').innerHTML=(pages[page]||overview)();
 const newScroll=$('.chart-scroll');if(newScroll)newScroll.scrollLeft=oldScroll;
 const cd=$('#calDate');if(cd)cd.onchange=()=>{if(cd.value){calendarStart=cd.value;render()}};
 const rd=$('#reportDate');if(rd)rd.onchange=()=>{const a=$('#reportDownload');a.href='/api/export?kind=report&date='+encodeURIComponent(rd.value)};
 const nf=$('#notifyForm');if(nf)nf.onsubmit=async e=>{e.preventDefault();const p=Object.fromEntries(new FormData(nf));p.emailEnabled=!!p.emailEnabled;try{await action('settings',p)}catch(err){toast(err.message)}};
}
function openModal(title,html,handler){$('#dialogTitle').textContent=title;$('#dialogBody').innerHTML=html;$('#modal').hidden=false;modalHandler=handler;const f=$('#dialogBody form');if(f)f.onsubmit=async e=>{e.preventDefault();const submit=f.querySelector('[type=submit]');if(submit)submit.disabled=true;try{await handler?.(Object.fromEntries(new FormData(f)))}catch(err){toast(err.message)}finally{if(submit)submit.disabled=false}};}
function closeModal(){if(!$('#modal').hidden){$('#modal').hidden=true;matchVersion++;clearTimeout(matchTimer);}}
$('#closeModal').onclick=closeModal;
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal'))closeModal()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
const field=(label,name,type='text',value='',required=true,full=false)=>'<label class="field '+(full?'full':'')+'">'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(required?'required':'')+'></label>';
const select=(label,name,opts,full=false)=>'<label class="field '+(full?'full':'')+'">'+label+'<select name="'+name+'">'+opts.map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')+'</select></label>';
const apartmentOptions=()=>state.apartments.map(a=>[a.id,aptLabel(a)]);
const roomOptions=()=>state.rooms.map(r=>[r.id,r.name+' · '+aptLabel(apt(r.apartmentId))]);
const form=(fields,label='保存')=>'<form><div class="form-grid">'+fields+'</div><div class="form-actions"><button type="submit" class="btn primary">'+label+'</button></div></form>';
function wireMatch(){
 const f=$('#dialogBody form');if(!f)return;
 const update=()=>{clearTimeout(matchTimer);const v=++matchVersion;matchTimer=setTimeout(async()=>{
 const p=Object.fromEntries(new FormData(f)), target=$('#matchResult');if(!target||!p.start||!p.gender)return;
 try{const rows=await api('/api/match',{start:p.start,end:p.end||'',gender:p.gender,apartmentId:p.apartmentId||''});if(v!==matchVersion||!target.isConnected)return;
 const ok=rows.filter(r=>r.available);target.innerHTML='<strong>全程可用 '+ok.length+' 间</strong><br>'+ (ok.length?ok.map(r=>esc(r.name)+' · '+esc(apt(r.apartmentId)?.name)).join('、'):'当前条件下无可用房间')+
 (rows.some(r=>!r.available)?'<details><summary>查看不可用原因</summary>'+rows.filter(r=>!r.available).map(r=>esc(r.name)+' · '+esc(r.reason)).join('<br>')+'</details>':'');
 }catch(e){if(v===matchVersion&&target.isConnected)target.textContent=e.message}
 },180)};
 f.addEventListener('input',update);f.addEventListener('change',update);update();
}
function requestForm(...args){requestFormBase(...args);$('#modal').querySelector('form')?.insertAdjacentHTML('afterbegin',flowStrip());}
function requestFormBase(){
 const t=today();
 openModal('提交住宿申请',form(field('员工姓名','name')+field('部门 / 项目','department')+
 select('性别','gender',[['男','男'],['女','女']])+select('人员类型','type',[['short','短期出差'],['long','长期派驻']])+
 field('抵达马来西亚','arrival','date',t)+field('离开马来西亚（可选）','departure','date','',false)+
 field('住宿开始','start','date',t)+field('住宿结束（长期可留空）','end','date',add(t,7),false)+
 select('公寓偏好','apartmentId',[['','无偏好'],...apartmentOptions()],true)+
 '<label class="field full">备注<textarea name="note" rows="2"></textarea></label><div class="notice full" id="matchResult">正在查询</div>','提交申请'),p=>action('request',p));wireMatch();
}
function matchForm(){
 const t=today();
 openModal('查询可用房间', '<form><div class="form-grid">'+select('性别','gender',[['男','男'],['女','女']])+select('公寓偏好','apartmentId',[['','全部公寓'],...apartmentOptions()])+field('入住日期','start','date',t)+field('退房日期','end','date',add(t,7))+ '<div class="notice full" id="matchResult">正在查询</div></div></form>');wireMatch();
}
async function approveForm(id){
 const q=state.requests.find(x=>x.id===id);if(!q)return;
 const rows=await api('/api/match',{start:q.start,end:q.end,gender:q.gender,requestId:q.id});
 const released=r=>state.bookings.some(b=>b.roomId===r.id&&b.type==='long'&&leaveWindows(b).some(w=>day(w.back)-day(w.out)>4*DAY&&q.start>=w.out&&q.end&&q.end<=w.back));
 const sorted=rows.filter(r=>r.available&&(q.status!=='queued'||state.queuePlan[q.id]===r.id)).sort((a,b)=>Number(b.apartmentId===q.apartmentId)-Number(a.apartmentId===q.apartmentId)||Number(released(b))-Number(released(a)));
 if(!sorted.length){openModal('暂无可分配房间','<div class="notice error">当前没有满足时间及性别规则的房间。可协调日期或资源后重试。</div>');return}
 openModal('审核并分配', '<p class="sub">'+esc(q.name)+' · '+esc(q.gender)+' · '+esc(q.start)+' 至 '+esc(q.end||'长期')+'</p>'+form(select('可用房间','roomId',sorted.map(r=>[r.id,r.name+' · '+apt(r.apartmentId)?.name+(r.apartmentId===q.apartmentId?'（位置首选）':'')+(released(r)?'（离境释放）':'')]),true),'确认分配'),p=>action('approve',{id,...p}));
}
function simpleForm(title,fields,type,id='',label='保存'){openModal(title,form(fields,label),p=>action(type,{id,...p}));}
async function handle(act,id){
 switch(act){
 case 'go':return navigate(id);
 case 'screen':{
  document.body.classList.add('screen-mode');
  if(document.documentElement.requestFullscreen)try{await document.documentElement.requestFullscreen();}catch(e){}
  return;
 }
 case 'exit-screen':document.body.classList.remove('screen-mode');if(document.fullscreenElement)await document.exitFullscreen();return;
 case 'queue':case 'dequeue':return action(act,{id});
 case 'cancel-request':return openModal('取消申请',form('<p class="full">确认取消该住宿申请？</p>','确认取消'),()=>action('cancelRequest',{id}));
 case 'import':return importForm();
 case 'new-request':return requestForm();
 case 'match':return matchForm();
 case 'calendar-apartment':calendarApartment=calendarApartment===id?'':id;return render();
 case 'chart-mode':timelineMode=id;return render();
 case 'chart-day':selectedChartDay=id;return render();
 case 'chart-detail':return chartDetail(id);
 case 'cal-today':calendarStart=today();selectedChartDay=today();return render();
 case 'cal-prev':calendarStart=add(calendarStart,-calendarDays);return render();
 case 'cal-next':calendarStart=add(calendarStart,calendarDays);return render();
 case 'cal-days':calendarDays=Number(id);return render();
 case 'approve':return approveForm(id);
 case 'reject':return simpleForm('拒绝申请',field('拒绝原因','reason','text','',true,true),'reject',id,'确认拒绝');
 case 'checkin':return action('checkin',{id});
 case 'cancel':return simpleForm('取消预订','<p class="full">确认取消此预订并释放房间？</p>','cancel',id,'确认取消');
 case 'checkout':return simpleForm('确认退房',field('实际退房日期','end','date',today(),true,true),'checkout',id,'确认退房');
 case 'extend':return simpleForm('调整住宿结束日期',field('新的结束日期（长期可留空）','end','date',state.bookings.find(b=>b.id===id)?.end||'',false,true),'extend',id);
 case 'leave':return simpleForm('登记长期人员离境',field('离境日期','out','date',today())+field('返程日期','back','date',add(today(),5))+'<div class="notice full">超过 4 天可释放房间；4 天及以内继续保留。返程日恢复占用。</div>','leave',id);
 case 'leave-edit':{
 const [bid,index]=id.split('|'),b=state.bookings.find(x=>x.id===bid),w=b&&leaveWindows(b)[Number(index)];if(!w)return;
 return openModal('编辑离境记录',form(field('离境日期','out','date',w.out)+field('返程日期','back','date',w.back)),p=>action('leave',{id:bid,index,...p}));
 }
 case 'remove-leave':{
 const [bid,index]=id.split('|');return openModal('取消离境记录',form('<p class="full">取消后该时间段将恢复占用。</p>','确认取消'),()=>action('removeLeave',{id:bid,index}));
 }
 case 'leave-match':{
 const [bid,index]=id.split('|'),b=state.bookings.find(x=>x.id===bid),w=b&&leaveWindows(b)[Number(index)];if(!w)return;
 const qs=state.requests.filter(q=>['pending','queued'].includes(q.status)&&q.type==='short'&&q.gender===b.gender&&q.start>=w.out&&q.end&&q.end<=w.back&&(!q.apartmentId||q.apartmentId===room(b.roomId)?.apartmentId));
 openModal('离境窗口匹配建议','<div class="notice">'+esc(w.out)+' 至 '+esc(w.back)+' · '+esc(room(b.roomId)?.name)+'</div><p>日期与性别符合的短期申请</p>'+(qs.length?qs.map(q=>'<div class="item"><h3>'+esc(q.name)+'</h3><p>'+esc(q.start)+' 至 '+esc(q.end)+'</p>'+btn('审核分配','approve',q.id)+'</div>').join(''):'<p class="sub">暂无符合日期及性别的申请。</p>')+'<p class="footnote">分配时将再次核对所有房间和公寓限制。</p>');return;
 }
 case 'transfer':{const b=state.bookings.find(x=>x.id===id),live=b.status==='checked';return simpleForm('调房 · '+esc(b.name),select('目标房间','roomId',roomOptions(),true)+(live?'<div class="notice full">在住人员从今天起换房</div>':field('入住日期','date','date',b.start))+field('结束日期（长期可留空）','end','date',b.end||'',false)+field('调房原因','reason','text','',true,true),'transfer',id,'确认调房');}
 case 'apartmentUpdate':{const a=apt(id);return simpleForm('修改公寓',field('公寓名称','name','text',a.name)+field('位置说明','location','text',a.location,false)+field('楼座 A–E','block','text',a.block||'',false)+field('楼层','floor','number',a.floor||'',false),'apartmentUpdate',id);}
 case 'contacts':return simpleForm('住房联系人','<label class="field full">每行一位：姓名,电话,备用电话<textarea name="list" rows="4">'+esc((state.contacts||[]).map(c=>c.name+','+c.phone).join('\n'))+'</textarea></label>','contacts');
 case 'apartment':return simpleForm('新增公寓',field('公寓名称','name','text','',true,true)+field('位置说明','location','text','',false,true),'apartment');
 case 'room':return simpleForm('新增房间',select('所属公寓','apartmentId',apartmentOptions())+field('房间编号','name')+select('房型','type',[['主卧','主卧'],['次卧','次卧'],['其他','其他']]),'room');
 case 'roomUpdate':return simpleForm('修改 '+room(id)?.name+' 房型与床位',select('房型','type',[['主卧','主卧'],['次卧','次卧'],['其他','其他']])+field('床位数（1–6）','capacity','number',room(id)?.capacity||1),'roomUpdate',id);
 case 'block':return simpleForm('设置房间停用',select('房间','roomId',roomOptions(),true)+field('开始日期','start','date',today())+field('结束日期','end','date',add(today(),1))+field('原因','reason','text','',true,true),'block');
 case 'unblock':return simpleForm('取消停用','<p class="full">确认取消这条停用记录？</p>','unblock',id,'确认');
 }
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(!b)return;Promise.resolve(handle(b.dataset.act,b.dataset.id)).catch(err=>toast(err.message));});
async function refresh(){try{state=await api('/api/state');render();}catch(e){$('#connection').textContent='连接失败';}}
(async()=>{await refresh();const events=new EventSource('/api/events');events.onopen=()=>$('#connection').textContent='实时连接';events.onerror=()=>$('#connection').textContent='连接恢复中';events.addEventListener('update',async()=>{try{state=await api('/api/state');if($('#modal').hidden&&page!=='progress')render();}catch(e){toast('同步失败，请重试')}});})();
function queuePage(){
 const qs=state.requests.filter(q=>q.status==='queued').sort((a,b)=>(a.queuedAt||'').localeCompare(b.queuedAt||''));
 return section('房源排队','按进入队列的先后顺序，为符合日期与性别规则的申请推荐房间。推荐需管理员确认。',
 '<div class="mini-stats"><div><small>排队人数</small><b>'+qs.length+'</b></div><div><small>已有匹配建议</small><b>'+qs.filter(q=>state.queuePlan[q.id]).length+'</b></div></div>'+
 (qs.length?qs.map((q,i)=>'<div class="item"><div class="item-top"><h3><span class="queue-number">'+String(i+1).padStart(2,'0')+'</span> '+esc(q.name)+' · '+esc(q.gender)+'</h3>'+badge(state.queuePlan[q.id]?'可匹配':'等待房源',state.queuePlan[q.id]?'free':'confirmed')+'</div><p>'+esc(q.start)+' 至 '+esc(q.end||'待定')+' · '+esc(q.apartmentId?apt(q.apartmentId)?.name:'不限公寓')+'</p><p>建议房间 '+esc(room(state.queuePlan[q.id])?.name||'暂无')+'</p><div class="actions">'+(state.queuePlan[q.id]?btn('确认匹配','approve',q.id,'primary'):'')+btn('移出排队','dequeue',q.id)+'</div></div>').join(''):'<div class="empty-state">暂无排队申请</div>'),btn('申请审核','go','requests'));
}
function alertsPage(){
 const a=state.summary.alertItems.slice().sort((x,y)=>x.days-y.days),conf=state.summary.conflicts||[];
 return section('到期与超期预警','预警提前 '+state.settings.leadDays+' 天 · 超期房间保留占用，直至确认退房',
 a.length?a.map(b=>'<div class="item '+(b.days<0?'critical-item':'')+'"><div class="item-top"><h3>'+esc(room(b.roomId)?.name)+' · '+esc(b.name)+'</h3>'+badge(b.days<0?'超期 '+(-b.days)+' 天':b.days===0?'今日到期':b.days+' 天后到期',b.days<0?'blocked':'confirmed')+'</div><p>计划退房 '+esc(b.end)+'</p><div class="actions">'+btn('调整结束日期','extend',b.id)+btn('确认退房','checkout',b.id,'primary')+'</div></div>').join(''):'<div class="empty-state">暂无预警</div>',btn('推送设置','go','notifications'))+
 section('后续安排冲突','超期占用可能影响同房间或同公寓的后续安排，需管理员协调。',
 conf.length?conf.map(c=>'<div class="item critical-item"><h3>'+esc(room(c.roomId)?.name)+' · '+esc(c.reason)+'</h3><p>计划入住 '+esc(c.start)+'</p></div>').join(''):'<div class="empty-state">暂无受影响的后续安排</div>',btn('查看入住记录','go','bookings'));
}
function reportsPage(){
 const t=today(),dates=[...new Set([t,...(state.reportDates||[])])];
 return section('每日住宿简报','马来西亚自然日 · 每日保留最新快照，历史仅从服务运行之日起记录',
 '<div class="mini-stats">'+[['空房',state.summary.free],['今日确认入住',state.summary.checkins||0],['预警',state.summary.alerts],['延期调整',state.summary.extensions]].map(([l,n])=>'<div><small>'+l+'</small><b>'+n+'</b></div>').join('')+'</div>'+
 '<div class="toolbar"><label class="field">报表日期<select id="reportDate">'+dates.map(d=>'<option>'+esc(d)+'</option>').join('')+'</select></label><a class="btn primary" id="reportDownload" href="/api/export?kind=report&date='+t+'">下载日报 CSV</a></div>'+
 '<p class="footnote">日报包含空房、占用、预订、排队、预警及当日操作记录。自动推送需先配置渠道。</p>',btn('推送设置','go','notifications'));
}
function transferPage(){
 return section('表格批量处理','CSV 可用 Excel 打开。导入会创建待审核申请，校验通过后统一提交。',
 '<div class="item"><h3>批量导入申请</h3><p>下载模板，填写后选择 CSV 文件。每次最多 300 行，重复申请和日期错误会提示行号。</p><div class="actions"><a class="btn" href="/api/export?kind=template">下载模板</a>'+btn('选择文件并校验','import','','primary')+'</div></div>'+
 '<div class="item"><h3>导出申请表</h3><p>导出全部申请的基本字段，适用于汇总与复核。</p><div class="actions"><a class="btn" href="/api/export?kind=requests">下载申请 CSV</a></div></div>');
}
function notificationsPage(){
 const c=state.settings;
 return section('预警与推送配置','定时任务使用马来西亚时间。每日 09:00 发送日报，新增预警每分钟检查。',
 '<form id="notifyForm"><div class="form-grid">'+select('提前预警天数','leadDays',[[1,'1 天'],[2,'2 天']])+field('邮件收件人','recipients','text',c.recipients,false,true)+
 '<label class="check-field"><input type="checkbox" name="emailEnabled" '+(c.emailEnabled?'checked':'')+'>启用邮件推送</label></div>'+
 '<div class="notice">邮件服务 '+(state.channels.email?'已配置':'未配置')+'。启用后将向所配置的收件人发送房间及汇总信息。</div>'+
 '<div class="form-actions"><button class="btn primary" type="submit">保存设置</button></div></form>')+
 section('推送记录','显示最近 30 条服务商提交结果，提交成功不代表最终送达',
 state.deliveries.length?state.deliveries.map(d=>'<div class="item"><div class="item-top"><h3>'+esc('邮件')+' · '+(d.kind==='digest'?'日报':'预警')+'</h3>'+badge(d.ok?'已提交':'失败',d.ok?'free':'blocked')+'</div><p>'+esc(new Date(d.at).toLocaleString('zh-CN'))+' · '+esc(d.result)+'</p></div>').join(''):'<div class="empty-state">暂无推送记录</div>');
}
function importForm(){
 let csv='';
 openModal('导入住宿申请','<form><label class="field">选择 CSV 文件<input type="file" accept=".csv,text/csv" id="csvFile" required></label><div class="notice" id="importResult">先选择文件进行校验</div><div class="form-actions"><button type="submit" class="btn primary" disabled>确认导入</button></div></form>',async()=>{const result=await api('/api/import',{csv,commit:true});state=result.state;closeModal();render();toast('已导入 '+result.count+' 条申请');});
 const file=$('#csvFile'),submit=$('#dialogBody [type=submit]'),out=$('#importResult');
 file.onchange=async()=>{submit.disabled=true;csv='';out.textContent='校验中';out.className='notice';try{
  if(!file.files[0])return;if(file.files[0].size>500000)throw Error('文件不能超过 500 KB');
  csv=await file.files[0].text();const r=await api('/api/import',{csv,commit:false});out.textContent='校验通过，共 '+r.count+' 条申请';submit.disabled=false;
 }catch(e){out.textContent=e.message;out.className='notice error';}};
}

document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)document.body.classList.remove('screen-mode')});
