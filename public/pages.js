'use strict';
/* 业务页面：申请审核、入住记录、资源设置、排队、预警、日报、批量导入导出、推送设置 */
function requests(){
 const labels={pending:'待审核',queued:'排队中',approved:'已批准',rejected:'已拒绝',cancelled:'已取消',expired:'已过期'};
 return section('住宿申请','流程节点：入住申请 → 房间分配 → 办理入住 → 到期/退宿确认 · 管理员及节点负责人可点击当前节点进行审批',
 state.requests.length?state.requests.slice().reverse().map(q=>{
  const nodes=q.nodes||[],cur=nodes.find(n=>n.state==='current');
  return '<div class="item req-item"><div class="item-top"><h3>'+esc(q.name)+' · '+esc(q.gender)+'</h3>'+badge(labels[q.status],q.status==='pending'?'confirmed':'')+'</div><p>'+esc(q.department)+' · '+(q.type==='long'?'长期出差':'短期出差')+'</p><p>住宿 '+esc(q.start)+' 至 '+esc(q.end||'待定')+' · '+esc(q.apartmentId?apt(q.apartmentId)?.name:'无位置偏好')+'</p><p>驻马 '+esc(q.arrival)+' 至 '+esc(q.departure||'待定')+'</p>'+(q.note?'<p>备注 '+esc(q.note)+'</p>':'')+(q.roomId?'<p>分配房间 '+esc(room(q.roomId)?.name)+'</p>':'')+(q.reason?'<p>原因 '+esc(q.reason)+'</p>':'')+
   (nodes.length?flowStepperNodes(nodes,false):'')+
   (cur?'<p class="node-now'+(cur.overdue?' overdue':'')+'">当前节点：<b>'+esc(cur.label)+'</b> · 负责人 '+esc(cur.owner)+(cur.overdue?' · 已逾期 '+cur.overdueDays+' 天（已计入违规报表）':'')+'</p>':'')+
   (['pending','queued'].includes(q.status)?'<div class="actions">'+btn('查看推荐与分配','approve',q.id,'primary')+(q.status==='pending'?btn('加入排队','queue',q.id):btn('移出排队','dequeue',q.id))+btn('拒绝','reject',q.id,'danger')+btn('取消申请','cancel-request',q.id)+'</div>':'')+'</div>';
 }).join(''):'<div class="empty-state">暂无申请</div>',btn('＋ 新申请','new-request','','primary'));
}
function bookings(){
 return section('入住与保留记录','长期离境超过 4 天时，离境至返程窗口可供匹配 · 酒店居住人员在总览「到期预警」整条区域查看、调房或退宿',state.bookings.slice().reverse().map(b=>{
 const r=room(b.roomId), labels={checked:'已入住',confirmed:'已确认',closed:'已退房',cancelled:'已取消'};
 let actions='';
 if(b.status==='confirmed')actions+=btn('确认入住','checkin',b.id)+btn('取消预订','cancel',b.id,'danger');
 if(['checked','confirmed'].includes(b.status))actions+=btn('调房','transfer',b.id,'primary')+btn('调整结束日期','extend',b.id);
 if(b.status==='checked'||(b.status==='confirmed'&&b.start<=today()))actions+=btn('确认退房','checkout',b.id);
 if(b.type==='long'&&b.status==='checked')actions+=btn('登记离境','leave',b.id);
 const nodes=b.nodes||[],cur=nodes.find(n=>n.state==='current');
 return '<div class="item"><div class="item-top"><h3>'+esc(b.name)+' · '+esc(r?.name)+'</h3>'+badge(labels[b.status],b.status==='checked'?'checked':b.status==='confirmed'?'confirmed':'')+'</div><p>'+esc(apt(r?.apartmentId)?.name)+' · '+esc(b.gender)+' · '+(b.type==='long'?'长期出差':'短期出差')+'</p><p>'+esc(b.start)+' 至 '+esc(b.end||'长期保留')+'</p>'+
 (leaveWindows(b).map((w,i)=>'<div class="notice">'+(day(w.back)-day(w.out)>4*DAY?'可释放窗口 ':'保留房间 ')+esc(w.out)+' 至 '+esc(w.back)+'（返程日恢复占用） '+(day(w.back)-day(w.out)>4*DAY?btn('查看匹配建议','leave-match',b.id+'|'+i):'')+(['checked','confirmed'].includes(b.status)?btn('编辑','leave-edit',b.id+'|'+i)+btn('取消记录','remove-leave',b.id+'|'+i):'')+'</div>').join(''))+
 (nodes.length?flowStepperNodes(nodes,true):'')+
 (cur?'<p class="node-now'+(cur.overdue?' overdue':'')+'">当前节点：<b>'+esc(cur.label)+'</b> · 负责人 '+esc(cur.owner)+(cur.overdue?' · 已逾期 '+cur.overdueDays+' 天（已计入违规报表）':'')+'</p>':'')+
 '<div class="actions">'+actions+'</div></div>'
 }).join(''),state.role==='admin'?btn('＋ 直接登记入住','direct-stay','','primary'):'');
}
const WF_NODES=[['allocate','房间分配','审核申请并分配公寓房间，或确认安排酒店住宿'],['checkin','办理入住','确认人员到岗入住（公寓 / 酒店）'],['checkout','到期/退宿确认','到期提醒、确认退房或酒店退宿']];
function resources(){
 const wf=state.workflow||{approvers:{},slaHours:24},apv=wf.approvers||{};
 return section('公寓与房间配置','房间按公寓管理，每间房可设 1–6 个床位；可为每套公寓上传户型图', '<div class="actions" style="margin-bottom:15px">'+btn('新增公寓','apartment','','primary')+btn('新增房间','room')+btn('设置停用','block')+'</div>'+
 state.apartments.map(a=>{const rs=state.rooms.filter(r=>r.apartmentId===a.id);return '<div class="item res-apt"><div class="item-top res-apt-head"><div><h3>'+esc(aptLabel(a))+'</h3><p>'+esc(a.location)+'</p></div><div class="res-apt-tools">'+(a.layout?'<button type="button" class="apt-thumb" data-act="layout-view" data-id="'+esc(a.id)+'" title="查看户型图" aria-label="查看 '+esc(a.name)+' 户型图"><img src="'+esc(a.layout)+'" alt=""></button>':'')+ (state.role==='admin'?btn(a.layout?'更换户型图':'上传户型图','layout-view',a.id):(a.layout?btn('查看户型图','layout-view',a.id):''))+btn('修改名称与位置','apartmentUpdate',a.id)+'</div></div>'+
  '<div class="res-rooms">'+(rs.length?rs.map(r=>'<div class="res-room"><div><b>'+esc(r.name)+'</b><span class="res-type">'+esc(r.type)+'</span><span class="bed-count">'+(r.capacity||1)+' 床</span></div>'+btn('房型与床位','roomUpdate',r.id)+'</div>').join(''):'<div class="empty-state">暂无房间</div>')+'</div></div>';}).join('')+
 '<h3 style="margin:16px 0 8px">停用记录</h3>'+(state.blocks.length?state.blocks.map(b=>'<div class="item"><div class="row">'+esc(room(b.roomId)?.name)+' · '+esc(b.start)+' 至 '+esc(b.end)+' · '+esc(b.reason)+btn('取消停用','unblock',b.id)+'</div></div>').join(''):'<p class="sub">暂无停用记录</p>'))+
 section('审批流程节点负责人','后台配置 · 默认均为 吴宸铭 · 节点超时未审批将进入总览「待审批滚动提醒」，逾期计入日报 / 周报违规报表并标记 HR 联动',
 '<div class="wf-grid">'+WF_NODES.map(([k,l,d])=>'<div class="wf-card"><small>'+l+'</small><b>'+esc(apv[k]||'吴宸铭')+'</b><p>'+d+'</p><span class="wf-badge">节点负责人</span></div>').join('')+
 '<div class="wf-card sla"><small>审批时限（SLA）</small><b>'+(wf.slaHours||24)+' 小时</b><p>节点到期后超过时限未处理即视为逾期</p><span class="wf-badge">超时即逾期</span></div></div>',
 '<div class="actions">'+btn('配置节点负责人','workflow-config','','primary')+'</div>')+
 section('操作记录','最近的业务变更',state.logs.length?state.logs.slice(0,30).map(l=>'<div class="item"><p>'+esc(new Date(l.at).toLocaleString('zh-CN'))+' · '+esc(l.message)+'</p></div>').join(''):'<div class="empty-state">暂无操作记录</div>');
}
function waitText(h){h=Number(h)||0;return h>=24?Math.round(h/24)+' 天':Math.max(0,h)+' 小时';}
function queuePage(){
 const qb=state.queueBoard||{queued:[],unassigned:[],hotel:[],counts:{},total:0},c=qb.counts||{},tot=qb.total||0;
 const stats='<div class="mini-stats queue-stats"><div class="qs-total"><small>排队总人数（大屏联动）</small><b>'+tot+'</b></div><div><small>公寓房源排队</small><b>'+(c.queued||0)+'</b></div><div><small>申请待分配人员</small><b>'+(c.unassigned||0)+'</b></div><div><small>酒店居住待调入</small><b>'+(c.hotel||0)+'</b></div></div>'+
  '<p class="footnote queue-note">总览大屏「排队人数」与房源排队页同步联动：公寓房源排队 '+(c.queued||0)+' 人 + 待分配申请 '+(c.unassigned||0)+' 人 + 酒店居住人员 '+(c.hotel||0)+' 人 = <b>'+tot+' 人</b>。审核分配、安排酒店、酒店调房或退宿后人数自动同步更新。</p>';
 const queued=section('公寓房源排队','按进入队列的先后顺序，为符合日期与性别规则的申请推荐房间。推荐需管理员确认。',
  qb.queued.length?qb.queued.map((q,i)=>'<div class="item queue-item"><div class="item-top"><h3><span class="queue-number">'+String(i+1).padStart(2,'0')+'</span> '+esc(q.name)+' · '+esc(q.gender)+'</h3>'+badge(q.roomName?'可匹配':'等待房源',q.roomName?'free':'confirmed')+'</div><p>'+esc(q.start)+' 至 '+esc(q.end||'待定')+' · '+esc(q.department||'—')+'</p><p>建议房间 '+esc(q.roomName||'暂无')+'</p><div class="actions">'+(q.plan?btn('确认匹配','approve',q.id,'primary'):'')+btn('移出排队','dequeue',q.id)+'</div></div>').join(''):'<div class="empty-state">暂无公寓房源排队申请</div>',btn('申请审核','go','requests'));
 const unassigned=section('申请待分配人员','已提交申请、尚未分配房间（也未安排酒店）的人员；审核分配或安排酒店后自动从本列表流出。',
  qb.unassigned.length?qb.unassigned.map((q,i)=>'<div class="item queue-item'+(q.overdue?' critical-item':'')+'"><div class="item-top"><h3><span class="queue-number">'+String(i+1).padStart(2,'0')+'</span> '+esc(q.name)+' · '+esc(q.gender)+'</h3>'+badge(q.overdue?'待分配 · 节点逾期 '+q.overdueDays+' 天':'待分配',q.overdue?'blocked':'confirmed')+'</div><p>'+esc(q.department||'—')+' · '+(q.type==='long'?'长期出差':'短期出差')+' · 住宿 '+esc(q.start)+' 至 '+esc(q.end||'待定')+'</p><p>房间分配节点负责人 '+esc(q.owner||'—')+' · 已等待 '+waitText(q.ageHours)+'</p><div class="actions">'+btn('审核分配','approve',q.id,'primary')+btn('拒绝','reject',q.id,'danger')+'</div></div>').join(''):'<div class="empty-state">暂无待分配申请</div>',btn('进入申请审核','go','requests'));
 const hotel=section('酒店居住人员（暂住待调入公寓）','与排队联动：按性别与居住日期自动匹配空房，可调入 N 间空房；点击「调房」选择可分配公寓与房间，点击「酒店退宿」办理退宿。',
  qb.hotel.length?qb.hotel.map((h,i)=>'<div class="item queue-item'+(h.overdue?' critical-item':'')+' hotel-queue"><div class="item-top"><h3><span class="queue-number">'+String(i+1).padStart(2,'0')+'</span> 🏨 '+esc(h.name)+' · '+esc(h.gender)+'</h3>'+badge(h.overdue?'酒店超期':'酒店居住',h.overdue?'blocked':'hotel')+'</div><p>'+esc(h.department||'—')+' · 入住 '+esc(h.checkIn)+' · 已居住 '+h.daysStayed+' 天 · 预计结束 '+esc(h.end||'长期')+'</p><p>'+(h.movable?'可调入空房 <b>'+h.movable+'</b> 间 · 按性别与居住日期自动匹配':'暂无可调入空房 · 可在总览「到期预警」查看全部明细')+'</p><div class="actions">'+btn('调房','hotel-move',h.id,'primary')+btn('酒店退宿','hotel-checkout',h.id)+'</div></div>').join(''):'<div class="empty-state">暂无酒店居住人员</div>',btn('查看全部酒店明细','hotel-list'));
 return stats+queued+unassigned+hotel;
}
function alertsPage(){
 const a=state.summary.alertItems.slice().sort((x,y)=>x.days-y.days),conf=state.summary.conflicts||[];
 return section('到期与超期预警','预警提前 '+state.settings.leadDays+' 天 · 超期房间保留占用，直至确认退房 · 酒店居住与待审批节点同步在总览「到期预警」整条区域展示',
 a.length?a.map(b=>'<div class="item '+(b.days<0?'critical-item':'')+'"><div class="item-top"><h3>'+esc(room(b.roomId)?.name)+' · '+esc(b.name)+'</h3>'+badge(b.days<0?'超期 '+(-b.days)+' 天':b.days===0?'今日到期':b.days+' 天后到期',b.days<0?'blocked':'confirmed')+'</div><p>计划退房 '+esc(b.end)+'</p><div class="actions">'+btn('调整结束日期','extend',b.id)+btn('确认退房','checkout',b.id,'primary')+'</div></div>').join(''):'<div class="empty-state">暂无预警</div>','<div class="actions">'+btn('全部明细表','alert-all','','primary')+' '+btn('推送设置','go','notifications')+'</div>')+
 section('后续安排冲突','超期占用可能影响同房间或同公寓的后续安排，需管理员协调。',
 conf.length?conf.map(c=>'<div class="item critical-item"><h3>'+esc(room(c.roomId)?.name)+' · '+esc(c.reason)+'</h3><p>计划入住 '+esc(c.start)+'</p></div>').join(''):'<div class="empty-state">暂无受影响的后续安排</div>',btn('查看入住记录','go','bookings'));
}
function violationTable(vs){
 if(!vs||!vs.length)return '<div class="empty-state">今日无违规人员。未按流程提报申请、超时未退宿或审批节点逾期将自动记入本表并红色突显。</div>';
 return '<div class="scroll"><table class="report-table violation-table"><thead><tr><th>姓名 / 部门</th><th>违规类型</th><th>最近发生</th><th>超时天数</th><th>累计次数</th><th>处理状态</th></tr></thead><tbody>'+vs.map(p=>{
  const types=[];if(p.noRequest)types.push('未按流程提报申请 ×'+p.noRequest);if(p.overdue)types.push('超时未退宿 ×'+p.overdue);if(p.approval)types.push('审批逾期未处理 ×'+p.approval);
  const items=(p.items||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))),last=items[0]||{};
  const maxDays=items.reduce((m,i)=>Math.max(m,i.days||0),0);
  return '<tr class="v-row'+(p.hrFlag?' hr':'')+'"><td><b class="v-name">'+esc(p.name)+'</b><small>'+esc(p.department||'—')+'</small></td><td>'+types.map(t=>'<span class="v-type">'+esc(t)+'</span>').join('')+'</td><td>'+esc(last.date||'—')+(last.dueDate?'<small>到期 '+esc(last.dueDate)+'</small>':'')+'</td><td>'+(maxDays?maxDays+' 天':'—')+'</td><td><b>'+p.count+'</b> 次</td><td>'+(p.hrFlag?'<span class="hr-flag">不报驻外出差补贴 · 已联动 HR</span>':'<span class="v-remind">提醒整改（累计 2 次联动 HR）</span>')+'</td></tr>';
 }).join('')+'</tbody></table></div>';
}
function weeklyTable(){
 const ws=state.weekly||[];
 if(!ws.length)return '<div class="empty-state">暂无周报数据</div>';
 return '<div class="scroll"><table class="report-table weekly-table"><thead><tr><th>周次</th><th>日期范围</th><th>违规记录</th><th>违规人数</th><th>HR 联动</th><th>审批逾期</th><th>未按流程申请</th><th>超时未退宿</th><th>违规人员（次数 / 处理）</th></tr></thead><tbody>'+ws.slice().reverse().map(w=>'<tr class="'+(w.current?'today-row':'')+(w.hrFlagged?'':'')+'"><td><b>'+(w.current?'本周':'周报')+'</b></td><td>'+esc(w.start)+' 至 '+esc(w.end)+'</td><td'+(w.events?' class="danger-cell"':'')+'>'+w.events+'</td><td'+(w.persons?' class="danger-cell"':'')+'>'+w.persons+'</td><td'+(w.hrFlagged?' class="danger-cell"':'')+'>'+w.hrFlagged+'</td><td'+(w.approval?' class="danger-cell"':'')+'>'+w.approval+'</td><td>'+w.noRequest+'</td><td>'+w.overdue+'</td><td class="wk-names">'+(w.list.length?w.list.map(x=>'<span class="wk-name'+(x.hrFlag?' hr':'')+'">'+esc(x.name)+' ×'+x.count+(x.hrFlag?' · 不报驻外出差补贴 / 已联动 HR':'')+'</span>').join(''):'—')+'</td></tr>').join('')+'</tbody></table></div>';
}
function reportsPage(){
 const t=today(),rows=state.reportHistory&&state.reportHistory.length?state.reportHistory:state.reportDates.map(d=>({date:d})),vs=state.summary.violators||[],m=state.summary;
 return section('违规与超时人员','规则：未按流程提报申请、超时未退宿、审批节点逾期未处理每次记 1 次并红色突显；同一人累计 2 次及以上 → 联动 HR，不报驻外出差补贴（同步记入日报、周报与报表）',
  violationTable(vs)+'<div class="toolbar"><span class="sub">今日违规 <b>'+vs.length+'</b> 人 · 违规记录 <b>'+(m.violationEvents||0)+'</b> 条 · 其中审批逾期 <b class="hr-text">'+vs.reduce((n,p)=>n+(p.approval||0),0)+'</b> 次 · HR 联动 <b class="hr-text">'+(m.hrFlagged||0)+'</b> 人</span></div>')+
 section('周报 · 违规与审批逾期（近 4 周）','按马来西亚时间周一至周日汇总；审批人未及时审批（逾期）重点展示并计入违规报表，同一人累计 2 次及以上立即联动 HR。',
  weeklyTable()+'<div class="toolbar"><a class="btn primary" href="/api/export?kind=weekly">下载周报 CSV</a><span class="sub">包含每周违规人数、HR 联动、审批逾期与违规人员明细</span></div>')+
 section('每日住宿简报','马来西亚自然日 · 每日自动更新当日快照，跨天后定格前一日终版；历史快照保留 180 天',
 '<div class="mini-stats">'+[['今日空房',m.free],['今日确认入住',m.checkins||0],['预警',m.alerts],['待审批节点',m.pendingApprovals||0],['审批逾期',m.overdueApprovals||0],['违规人员',vs.length],['HR 联动',m.hrFlagged||0]].map(([l,n])=>'<div><small>'+l+'</small><b>'+n+'</b></div>').join('')+'</div>'+
 '<div class="toolbar"><a class="btn primary" href="/api/export?kind=report&date='+t+'">下载今日日报 CSV</a><span class="sub">共 '+rows.length+' 天历史快照</span></div>'+
 (rows.length?'<div class="scroll"><table class="report-table"><thead><tr><th>日期</th><th>空房 / 总数</th><th>占用</th><th>预订</th><th>停用</th><th>排队</th><th>待审核</th><th>待审批</th><th>审批逾期</th><th>预警</th><th>超期</th><th>违规</th><th>HR联动</th><th>确认入住</th><th>延期</th><th>操作</th><th>导出</th></tr></thead><tbody>'+rows.map(r=>'<tr'+(r.date===t?' class="today-row"':'')+'><td><b>'+esc(r.date)+'</b>'+(r.date===t?' '+badge('今日','confirmed'):'')+'</td><td>'+r.free+' / '+r.total+'</td><td>'+r.occupied+'</td><td>'+r.reserved+'</td><td>'+r.blocked+'</td><td>'+r.queued+'</td><td>'+r.pending+'</td><td'+((r.pendingApprovals||0)?' class="danger-cell"':'')+'>'+(r.pendingApprovals||0)+'</td><td'+((r.overdueApprovals||0)?' class="danger-cell"':'')+'>'+(r.overdueApprovals||0)+'</td><td>'+r.alerts+'</td><td'+(r.overdue?' class="danger-cell"':'')+'>'+r.overdue+'</td><td'+((r.violations||0)?' class="danger-cell"':'')+'>'+(r.violations||0)+'</td><td'+((r.hrFlagged||0)?' class="danger-cell"':'')+'>'+(r.hrFlagged||0)+'</td><td>'+r.checkins+'</td><td>'+r.extensions+'</td><td>'+r.events+' 条</td><td><a class="btn" href="/api/export?kind=report&date='+esc(r.date)+'">CSV</a></td></tr>').join('')+'</tbody></table></div>':'<div class="empty-state">暂无日报快照</div>')+
 '<p class="footnote">日报包含空房、占用、预订、排队、待审批节点与审批逾期、预警、超期、违规人员与 HR 联动、当日确认入住与延期调整及操作记录。自动邮件推送需先在服务端配置 RESEND_API_KEY 与 MAIL_FROM。</p>',btn('推送设置','go','notifications'));
}
function transferPage(){
 return section('表格批量处理','Excel 模板可直接点击单元格下拉选择；导入前先校验，校验通过后统一提交。',
 '<div class="item"><h3>批量导入申请（Excel 下拉选择版）</h3><p>新版 Excel 模板：只需手动输入「姓名」「部门」；<b>性别、人员类型、公寓</b>直接点击单元格右侧下拉箭头选择；日期按 YYYY-MM-DD 填写。填写提示与说明为<b class="gray-hint">灰色字体</b>，灰色示例行导入时自动忽略。也兼容旧版 CSV，每次最多 300 行，重复申请与日期错误会提示行号。</p><div class="actions"><a class="btn primary" href="/api/export?kind=template">下载 Excel 模板（.xlsx）</a>'+btn('选择文件并校验','import')+'</div></div>'+
 '<div class="item"><h3>导出申请表</h3><p>导出全部申请的基本字段，适用于汇总与复核。</p><div class="actions"><a class="btn" href="/api/export?kind=requests">下载申请 CSV</a></div></div>');
}
function notificationsPage(){
 const c=state.settings, ready=!!state.channels.email;
 return section('预警与推送配置','定时任务使用马来西亚时间（MYT）：每日 09:00 发送日报，新增预警（含审批逾期）每分钟检查；同一预警当天只发送一次，失败最多重试 3 次。',
 '<form id="notifyForm"><div class="form-grid">'+select('提前预警天数','leadDays',[[1,'1 天'],[2,'2 天']],false,c.leadDays)+field('邮件收件人','recipients','text',c.recipients,false,true)+
 '<label class="check-field"><input type="checkbox" name="emailEnabled" '+(c.emailEnabled?'checked':'')+'>启用邮件推送</label></div>'+
 '<div class="notice'+(ready?'':' warn')+'">邮件服务 <b>'+(ready?'已配置':'未配置')+'</b>。'+(ready?'保存设置后点击「发送测试邮件」可验证收件箱；提交成功不代表最终送达，请同时检查垃圾邮件箱。':'请在服务端环境变量设置 <code>RESEND_API_KEY</code> 与 <code>MAIL_FROM</code>（发件地址需为 Resend 已验证域名），重启服务后自动启用。')+'</div>'+
 '<div class="form-actions"><button class="btn primary" type="submit">保存设置</button><button class="btn" type="button" data-act="test-email"'+(ready?'':' disabled')+'>发送测试邮件</button></div></form>')+
 section('推送记录','显示最近 30 条服务商提交结果，提交成功不代表最终送达',
 state.deliveries.length?state.deliveries.map(d=>'<div class="item"><div class="item-top"><h3>'+esc('邮件')+' · '+esc({digest:'日报',alert:'预警',test:'测试邮件'}[d.kind]||d.kind)+'</h3>'+badge(d.ok?'已提交':'失败',d.ok?'free':'blocked')+'</div><p>'+esc(new Date(d.at).toLocaleString('zh-CN'))+' · '+esc(d.result)+'</p></div>').join(''):'<div class="empty-state">暂无推送记录</div>');
}
function importForm(){
 let payload=null;
 openModal('导入住宿申请','<form><label class="field">选择 Excel（.xlsx）或 CSV 文件<input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" id="csvFile" required></label><div class="notice" id="importResult">先选择文件进行校验（灰色示例行与说明会自动忽略）</div><div class="form-actions"><button type="submit" class="btn primary" disabled>确认导入</button></div></form>',async()=>{if(!payload)return;const result=await api('/api/import',{...payload,commit:true});state=result.state;closeModal();render();toast('已导入 '+result.count+' 条申请');});
 const file=$('#csvFile'),submit=$('#dialogBody [type=submit]'),out=$('#importResult');
 file.onchange=async()=>{submit.disabled=true;payload=null;out.textContent='校验中';out.className='notice';try{
  if(!file.files[0])return;const f=file.files[0];if(f.size>2*1024*1024)throw Error('文件不能超过 2 MB');
  if(/\.xlsx$/i.test(f.name)||/sheet/i.test(f.type)){const buf=await f.arrayBuffer(),bytes=new Uint8Array(buf);let bin='';for(let i=0;i<bytes.length;i+=0x8000)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));payload={xlsx:btoa(bin),name:f.name};}
  else if(/\.csv$/i.test(f.name)||/csv/i.test(f.type)||!f.type){payload={csv:await f.text(),name:f.name};}
  else throw Error('仅支持 .xlsx 模板或 .csv 文件');
  const r=await api('/api/import',{...payload,commit:false});out.textContent='校验通过，共 '+r.count+' 条申请（灰色示例行与说明已自动忽略）';submit.disabled=false;
 }catch(e){out.textContent=e.message;out.className='notice error';}};
}
