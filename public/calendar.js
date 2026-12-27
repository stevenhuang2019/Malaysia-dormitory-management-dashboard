'use strict';
/* 房间入住日历：日汇总、时间线图表、表格视图 */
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
 '<div class="tabs" role="group" aria-label="时间范围">'+[[7,'周度'],[14,'半月'],[30,'月度']].map(([n,l])=>'<button class="btn '+(n===calendarDays?'active':'')+'" data-act="cal-days" data-id="'+n+'" title="'+l+'视图（'+n+' 天）">'+l+'</button>').join('')+'</div>'+
 '<div class="tabs timeline-switch">'+[['chart','图表'],['table','表格']].map(([v,l])=>'<button class="btn '+(timelineMode===v?'active':'')+'" data-act="chart-mode" data-id="'+v+'" aria-pressed="'+(timelineMode===v)+'">'+l+'</button>').join('')+'</div></div>'+
 dailySummary(selectedChartDay)+(timelineMode==='chart'?timelineChart(dates):table)+
 '<div class="legend timeline-legend"><span style="--c:#56dfb6">可用</span><span style="--c:#58b7f2">已占用</span><span style="--c:#ffc36c">已预订</span><span style="--c:#ff747c">停用</span></div>';
}
function calendarPage(){
 return section('房间入住日历','按日期查看可用、预订、入住和停用状态',timeline(),btn('查询空房','match'))+
 section('房间调整','选择在住或已预订人员调房',state.bookings.filter(b=>['checked','confirmed'].includes(b.status)).map(b=>btn(room(b.roomId)?.name+' · '+b.name,'transfer',b.id)).join(' '))+
 contactPanel();
}
