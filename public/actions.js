'use strict';
/* 业务动作：表单弹窗、按钮事件分发、全屏与可见性监听 */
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
 select('性别','gender',[['男','男'],['女','女']])+select('人员类型','type',[['short','短期出差'],['long','长期出差']])+
 field('抵达马来西亚','arrival','date',t)+field('离开马来西亚（可选）','departure','date','',false)+
 field('住宿开始','start','date',t)+field('住宿结束（长期可留空）','end','date',add(t,7),false)+
 select('公寓偏好','apartmentId',[['','无偏好'],...apartmentOptions()],true)+
 '<label class="field full">备注<textarea name="note" rows="2"></textarea></label><div class="notice full" id="matchResult">正在查询</div>','提交申请'),p=>action('request',p));wireMatch();
}
function matchForm(){
 const t=today();
 openModal('查询可用房间', '<form><div class="form-grid">'+select('性别','gender',[['男','男'],['女','女']])+select('公寓偏好','apartmentId',[['','全部公寓'],...apartmentOptions()])+field('入住日期','start','date',t)+field('退房日期','end','date',add(t,7))+ '<div class="notice full" id="matchResult">正在查询</div></div></form>');wireMatch();
}

/* ---------- 审核分配：男女混住冲突提示（安排调房 / 安排酒店住宿确认） ---------- */
function roomCandidateLabel(r,q,released){
 const base=r.name+' · '+aptLabel(apt(r.apartmentId));
 if(r.available)return base+(r.apartmentId===q.apartmentId?'（位置首选）':'')+(released(r)?'（离境释放）':'');
 if(r.reason==='公寓性别限制')return base+' ⚠ 男女混住冲突（可安排调房 / 酒店）';
 return base+'（'+r.reason+'）';
}
async function approveForm(id){
 const q=state.requests.find(x=>x.id===id);if(!q)return;
 const rows=await api('/api/match',{start:q.start,end:q.end,gender:q.gender,requestId:q.id});
 const released=r=>state.bookings.some(b=>b.roomId===r.id&&b.type==='long'&&leaveWindows(b).some(w=>day(w.back)-day(w.out)>4*DAY&&q.start>=w.out&&q.end&&q.end<=w.back));
 const conflict=r=>r.reason==='公寓性别限制';
 const sorted=rows.filter(r=>r.available||conflict(r)).sort((a,b)=>Number(b.available)-Number(a.available)||Number(b.apartmentId===q.apartmentId)-Number(a.apartmentId===q.apartmentId)||Number(released(b))-Number(released(a)));
 if(!sorted.length){openModal('暂无可分配房间','<div class="notice error">当前没有满足时间及性别规则的房间（房间已被占用或与现有住客日期冲突）。</div><p class="sub">可协调日期或资源后重试；也可先安排酒店住宿，待有空房后在总览「到期预警 → 酒店居住人员」调房。</p><div class="actions conflict-actions">'+btn('安排酒店住宿确认','hotel-confirm',id,'primary')+btn('关闭','close-modal')+'</div>');return}
 const firstAvail=sorted.find(r=>r.available);
 const body='<form><div class="form-grid"><p class="sub full">'+esc(q.name)+' · '+esc(q.gender)+' · '+esc(q.start)+' 至 '+esc(q.end||'长期')+(q.department?' · '+esc(q.department):'')+'</p>'+
  (firstAvail?'':'<div class="notice warn full">当前没有完全可用的房间。选择带 ⚠ 的房间后会提示「不可男女混住」，可安排调房或安排酒店住宿确认。</div>')+
  select('可用房间','roomId',sorted.map(r=>[r.id,roomCandidateLabel(r,q,released)]),true,firstAvail?.id)+
  '</div><div class="form-actions"><button type="submit" class="btn primary">确认分配</button></div></form>';
 openModal('审核并分配',body,async p=>{
  const r=rows.find(x=>x.id===p.roomId);
  if(r&&conflict(r)){conflictModal(q,r);return;}
  await action('approve',{id,roomId:p.roomId},'已分配房间 '+(room(p.roomId)?.name||''));
 });
}
function conflictModal(q,r){
 const op=apt(r.apartmentId),end=q.end||'9999-12-31';
 const others=state.bookings.filter(b=>['checked','confirmed'].includes(b.status)&&room(b.roomId)?.apartmentId===r.apartmentId&&b.gender!==q.gender&&segments(b).some(([s,e])=>overlap(q.start,end,s,e)));
 const genders=[...new Set(others.map(b=>b.gender))].join('/')||'异性';
 const occ=others.length?'<div class="conflict-occ-list">'+others.map(b=>'<div class="conflict-occ"><div><b>'+esc(b.name)+'</b><small>'+esc(room(b.roomId)?.name)+' · '+esc(b.gender)+' · '+esc(b.start)+' 至 '+esc(b.end||'长期')+'</small></div>'+btn('安排调房','transfer-for',b.id+'|'+q.id,'primary')+'</div>').join('')+'</div>':'<p class="sub">该公寓当前没有其他重叠日期的异性在住记录。</p>';
 openModal('不可男女混住 · 分配冲突提示',
  '<div class="notice error full"><b>按前期规则：同一公寓不可男女混住。</b><br>拟分配 '+esc(r.name)+'（'+esc(op?aptLabel(op):'')+'）当前为'+esc(genders)+'住宿，申请人 '+esc(q.name)+' 为'+esc(q.gender)+'性，不能直接分配。</div>'+
  '<div class="conflict-block"><h3>方式一：安排调房</h3><p class="sub">先为冲突住客安排调房，调房完成后会自动返回本页重新分配。</p>'+occ+'</div>'+
  '<div class="conflict-block"><h3>方式二：安排酒店住宿（确认）</h3><p class="sub">暂不分配公寓床位，将 '+esc(q.name)+' 安排到酒店居住；可在总览「到期预警 → 酒店居住人员」查看、调房或办理酒店退宿。</p><div class="actions">'+btn('安排酒店住宿确认','hotel-confirm',q.id,'primary')+'</div></div>'+
  '<div class="actions conflict-actions">'+btn('返回重新选择','approve',q.id)+'</div>');
}
function hotelConfirm(id){
 const q=state.requests.find(x=>x.id===id);if(!q)return;
 openModal('安排酒店住宿确认','<form><div class="form-grid"><div class="notice warn full">确认将 <b>'+esc(q.name)+'</b>（'+esc(q.gender)+' · '+esc(q.department||'—')+'）安排为<b>酒店住宿</b>？<br>住宿日期 '+esc(q.start)+' 至 '+esc(q.end||'长期')+'；不占用公寓床位，安排后显示在总览「到期预警 → 酒店居住人员」。</div>'+
  '<label class="field full">酒店 / 住宿说明<input name="reason" type="text" value="公寓不可男女混住，暂住酒店" maxlength="100"></label></div><div class="form-actions"><button type="submit" class="btn primary">确认安排酒店住宿</button></div></form>',
  p=>action('approve',{id,hotel:true,reason:p.reason||'公寓不可男女混住，暂住酒店'},'已安排酒店住宿 · '+q.name));
}

/* ---------- 调房 ---------- */
function openTransfer(b,afterApproveId){
 if(!b)return;
 const live=b.status==='checked';
 openModal('调房 · '+b.name,form(select('目标房间','roomId',roomOptions(),true)+(live?'<div class="notice full">在住人员从今天起换房；仅可选择性别与日期符合规则的房间</div>':field('入住日期','date','date',b.start))+field('结束日期（长期可留空）','end','date',b.end||'',false)+field('调房原因','reason','text','',true,true),'确认调房'),async p=>{
  await action('transfer',{id:b.id,...p},'调房成功');
  if(afterApproveId)await approveForm(afterApproveId);
 });
}

/* ---------- 酒店居住人员：查看全部、调房菜单、酒店退宿 ---------- */
function hotelGuestCard(h){
 const plan=(state.hotelPlan||{})[h.id]||[],over=hotelOverdueDays(h)>0;
 return '<div class="item guest-card'+(over?' critical-item':'')+'"><div class="item-top"><h3>'+esc(h.name)+' <small>'+esc(h.gender)+' · '+esc(h.department||'—')+'</small></h3>'+badge(over?'酒店超期 '+hotelOverdueDays(h)+' 天':'酒店居住',over?'blocked':'hotel')+'</div>'+
  '<div class="guest-meta"><div><small>入住时间</small><b>'+esc(h.checkIn||h.start)+'</b></div><div><small>已居住</small><b>'+hotelDays(h)+' 天</b></div><div><small>预计结束</small><b>'+esc(h.end||'长期')+'</b></div><div><small>可调入空房</small><b>'+plan.length+' 间</b></div></div>'+
  '<p class="sub">安排原因：'+esc(h.reason||'公寓性别限制，暂住酒店')+'</p>'+
  '<div class="actions">'+btn('调房','hotel-move',h.id,'primary')+btn('酒店退宿','hotel-checkout',h.id)+'</div></div>';
}
function hotelListModal(){
 const gs=hotelGuests(),done=(state.hotels||[]).filter(h=>h.status==='moved'||h.status==='checkedout').slice().sort((a,b)=>String(b.movedAt||b.checkoutDate||'').localeCompare(String(a.movedAt||a.checkoutDate||'')));
 const plan=state.hotelPlan||{},canMove=gs.filter(h=>(plan[h.id]||[]).length>0).length;
 const body='<div class="notice'+(gs.length?'':' warn')+' full">'+(gs.length?'共 <b>'+gs.length+'</b> 人暂住酒店，其中 <b>'+canMove+'</b> 人按性别与居住日期可调入空房。点击「调房」选择可分配公寓与房间菜单，确认后自动联动更新；「酒店退宿」办理退宿。':'暂无酒店居住人员。审核分配时遇男女混住冲突，可选择「安排酒店住宿确认」。')+'</div>'+
  (gs.length?'<div class="guest-list">'+gs.map(h=>hotelGuestCard(h)).join('')+'</div>':'')+
  (done.length?'<h3 class="rd-title">最近处理记录</h3>'+done.slice(0,6).map(h=>'<div class="guest-done"><b>'+esc(h.name)+'</b><span>'+esc(h.status==='moved'?'已调入 '+(room(h.roomId)?.name||'公寓房间'):'已酒店退宿 '+(h.checkoutDate||''))+'</span><small>'+esc(h.reason||'')+'</small></div>').join(''):'');
 openModal('酒店居住人员 · 全部',body);
}
async function hotelMoveForm(id){
 const h=hotelGuests().find(x=>x.id===id);if(!h)return;
 const start=h.moveStart||today(),endDefault=h.moveEnd||'';
 let rows;try{rows=await api('/api/match',{start,end:endDefault,gender:h.gender});}catch(e){toast(e.message,'error');return;}
 const ok=rows.filter(r=>r.available);
 if(!ok.length){openModal('调房 · '+h.name,'<div class="notice error">当前没有同时满足性别与住宿日期的空房。</div><p class="sub">可先在「资源设置」新增房间，或处理到期人员释放房源后重试。</p><div class="form-actions">'+btn('关闭','close-modal')+'</div>');return;}
 const apts=[...new Set(ok.map(r=>r.apartmentId))],first=apts[0];
 const fields='<div class="notice full">酒店 → 公寓：'+esc(h.name)+' · '+esc(h.gender)+' · 已居住 '+hotelDays(h)+' 天<br>已按「不可男女混住」与日期校验筛选可分配公寓与房间；确认后自动完成酒店退宿，联动更新房间与总览。</div>'+
  '<label class="field">可分配公寓<select name="apt" id="hmApt">'+apts.map(a=>'<option value="'+esc(a)+'">'+esc(apt(a)?aptLabel(apt(a)):a)+'（'+ok.filter(r=>r.apartmentId===a).length+' 间空房）</option>').join('')+'</select></label>'+
  '<label class="field">可分配房间<select name="roomId" id="hmRoom">'+ok.filter(r=>r.apartmentId===first).map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+' · '+esc(r.type)+'</option>').join('')+'</select></label>'+
  (h.type==='long'?field('住宿结束日期（长期可留空）','end','date',endDefault,false):field('住宿结束日期','end','date',endDefault||add(start,7),true));
 openModal('调房 · '+h.name+'（酒店 → 公寓）','<form><div class="form-grid">'+fields+'</div><div class="form-actions"><button type="submit" class="btn primary">确认调房</button></div></form>',
  p=>action('hotelMove',{id,roomId:p.roomId,end:p.end||''},'已安排酒店退宿并调入 '+(room(p.roomId)?.name||'公寓房间')));
 const a=$('#hmApt'),r=$('#hmRoom');
 if(a&&r)a.onchange=()=>{const list=ok.filter(x=>x.apartmentId===a.value);r.innerHTML=list.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+' · '+esc(x.type)+'</option>').join('');};
}
function hotelCheckoutForm(id){
 const h=hotelGuests().find(x=>x.id===id);if(!h)return;
 openModal('酒店退宿 · '+h.name,form('<div class="notice full">入住时间 '+esc(h.checkIn||h.start)+' · 已居住 '+hotelDays(h)+' 天 · 预计结束 '+esc(h.end||'长期')+'</div>'+field('实际酒店退宿日期','date','date',today(),true,true),'确认酒店退宿'),
  p=>action('hotelCheckout',{id,date:p.date},'已办理酒店退宿 · '+h.name));
}
function hotelMatchAfterCheckout(roomId,guests){
 const r=room(roomId);
 openModal('酒店退宿安排提示','<div class="notice warn hotel-notice full"><b>'+esc(r?.name||'房间')+' 已退房释放。</b> 按性别与居住日期自动匹配，以下 <b>'+guests.length+'</b> 位酒店居住人员可安排酒店退宿并调入公寓：</div>'+
  guests.map(h=>{
   const over=hotelOverdueDays(h)>0;
   return '<div class="item guest-card"><div class="item-top"><h3>'+esc(h.name)+' · '+esc(h.gender)+'</h3>'+badge('可调入 '+(r?.name||''),over?'confirmed':'free')+'</div><div class="guest-meta"><div><small>入住时间</small><b>'+esc(h.checkIn||h.start)+'</b></div><div><small>已居住</small><b>'+hotelDays(h)+' 天</b></div><div><small>预计结束</small><b>'+esc(h.end||'长期')+'</b></div></div><div class="actions">'+btn('安排酒店退宿并入住','hotel-move-quick',h.id+'|'+roomId,'primary')+'</div></div>';
  }).join('')+'<div class="actions conflict-actions">'+btn('稍后处理','close-modal')+'</div>');
}

/* ---------- v2.13 办理退宿：在住人员信息表、员工提交→管理员审批 / 管理员直接确认 ---------- */
function checkoutBoardItems(){return state.checkoutBoard||[];}
function checkoutStateBadge(it){
 if(it.overdue)return badge('超期 '+it.overdueDays+' 天','blocked');
 if(it.dueToday)return badge('今日到期','confirmed');
 return it.kind==='hotel'?badge('酒店居住','hotel'):badge('在住','checked');
}
function checkoutPendingRow(c){
 return '<div class="co-pending"><div class="co-pending-main"><span class="co-avatar" aria-hidden="true">退</span><div><b>'+esc(c.name)+' <small>'+esc(c.gender||'')+' · '+esc(c.department||'—')+'</small></b><small>'+esc(c.roomName||'')+' · 申请退房日期 <b>'+esc(c.date)+'</b>'+(c.overdue?' · 已超期 '+c.overdueDays+' 天':'')+' · 员工发起 · '+esc(String(c.requestedAt||'').slice(11,16))+' 提交</small></div></div><div class="co-pending-acts"><button type="button" class="btn primary" data-act="approve-checkout" data-id="'+esc(c.id)+'">通过</button><button type="button" class="btn" data-act="reject-checkout" data-id="'+esc(c.id)+'">驳回</button></div></div>';
}
function checkoutStayCard(it){
 const place=(it.kind==='hotel'?'<b>酒店居住</b>':('<b>'+esc(it.roomName||'待分配')+'</b>'+(it.apartment?'<small>'+esc(it.apartment)+'</small>':'')));
 const action=it.pending
  ? '<div class="co-pending-tag">退宿审批中 · 申请退房日期 <b>'+esc(it.pending.date)+'</b> · 等待管理员审批</div>'
  : '<button type="button" class="btn primary" data-act="checkout-apply" data-id="'+esc(it.key)+'">办理退房</button>';
 return '<div class="item co-card'+(it.overdue?' critical-item':'')+(it.kind==='hotel'?' co-hotel':'')+'">'+
  '<div class="item-top"><h3>'+esc(it.name)+' <small>'+esc(it.gender||'')+' · '+esc(it.department||'—')+'</small></h3>'+checkoutStateBadge(it)+'</div>'+
  '<div class="guest-meta"><div><small>'+(it.kind==='hotel'?'居住地点':'房间 / 公寓')+'</small>'+place+'</div><div><small>入住日期</small><b>'+esc(it.stayStart||'—')+'</b></div><div><small>预计退房</small><b>'+esc(it.stayEnd||'长期')+'</b></div><div><small>已住</small><b>'+it.daysStayed+' 天</b></div></div>'+
  '<div class="co-actions">'+action+'</div></div>';
}
function checkoutBoardHtml(){
 const items=checkoutBoardItems(),isAdmin=state.role==='admin',reqs=isAdmin?(state.checkoutRequests||[]):[];
 const hotel=items.filter(x=>x.kind==='hotel').length,over=items.filter(x=>x.overdue).length;
 const stats='<div class="mini-stats co-stats"><div><small>当前在住人员</small><b>'+items.length+'</b></div><div><small>公寓入住</small><b>'+(items.length-hotel)+'</b></div><div><small>酒店居住</small><b>'+hotel+'</b></div><div><small>超期未退</small><b>'+over+'</b></div></div>';
 const notice=isAdmin
  ? '<div class="notice full">管理员办理退房：确认后<b>立即生效</b>，房间即时释放并联动刷新房态、到期预警与统计。员工发起的退宿申请在上方待审批区处理。</div>'
  : '<div class="notice full">员工办理退房：选择在住人员并填写实际退房日期，提交后<b>自动流转至管理员审批</b>；审批通过后释放房间并联动刷新房态与统计。</div>';
 const pending=isAdmin&&reqs.length?'<h3 class="co-sec">待审批退宿申请（'+reqs.length+'）</h3><div class="co-pending-list">'+reqs.map(checkoutPendingRow).join('')+'</div>':'';
 const list=items.length?'<h3 class="co-sec">'+(isAdmin?'全部在住人员':'在住人员信息表')+'（'+items.length+'）</h3><div class="co-grid">'+items.map(checkoutStayCard).join('')+'</div>':'<div class="empty-state">当前没有在住人员</div>';
 return '<div class="co-wrap">'+stats+notice+pending+list+'<p class="footnote">退房日期不晚于今天；超过预计退房日期退房将按规则记录「超时未退宿」违规。入住人员信息仅用于办理退宿，请勿外传。</p></div>';
}
function checkoutBoardModal(){
 openModal('办理退宿 · 在住人员',checkoutBoardHtml(),undefined,()=>{if(!$('#modal').hidden&&$('#dialogTitle').textContent==='办理退宿 · 在住人员')$('#dialogBody').innerHTML=checkoutBoardHtml();});
}
function checkoutApplyForm(key){
 const it=checkoutBoardItems().find(x=>x.key===key);
 if(!it){toast('该人员已不在住或已退宿','error');checkoutBoardModal();return;}
 if(it.pending){toast('该人员已有待审批的退宿申请','error');checkoutBoardModal();return;}
 const isAdmin=state.role==='admin';
 const info='<div class="notice full"><b>'+esc(it.name)+'</b>（'+esc(it.gender||'')+' · '+esc(it.department||'—')+'）<br>'+(it.kind==='hotel'?'酒店居住':'房间 '+esc(it.roomName||'')+(it.apartment?' · '+esc(it.apartment):''))+' · 入住 '+esc(it.stayStart||'—')+' · 预计退房 '+esc(it.stayEnd||'长期')+' · 已住 '+it.daysStayed+' 天'+(it.overdue?'<br><span class="co-warn">已超期 '+it.overdueDays+' 天，按规则将记录「超时未退宿」违规并联动 HR 统计</span>':'')+'</div>';
 const tip=isAdmin?'<div class="notice full">管理员提交后<b>直接确认退房并释放房间</b>，总览房态、预警与报表实时更新。</div>':'<div class="notice full">提交后进入<b>管理员审批</b>；审批通过前该人员仍显示为在住，房间不释放。</div>';
 openModal((isAdmin?'办理退房 · ':'申请退宿 · ')+it.name,
  form(info+'<label class="field full">实际退房日期<input name="date" type="date" value="'+today()+'" max="'+today()+'" required></label>'+tip,(isAdmin?'确认办理退房':'提交退宿申请')),
  async p=>{await submitCheckoutRequest(key,p.date);});
}
async function submitCheckoutRequest(key,date){
 const it=checkoutBoardItems().find(x=>x.key===key);if(!it)throw Error('该人员已不在住或已退宿');
 const isAdmin=state.role==='admin',rid=it.kind==='booking'?it.roomId:'',name=it.name;
 state=await api('/api/action',{type:'checkoutRequest',payload:{kind:it.kind,id:it.id,date}});
 render();
 if(isAdmin){
  toast('已办理退房 · '+name+(it.kind==='hotel'?'（酒店退宿）':'，房间已释放'));
  if(rid){const guests=hotelGuests().filter(h=>((state.hotelPlan||{})[h.id]||[]).some(r=>r.id===rid));if(guests.length){hotelMatchAfterCheckout(rid,guests);return;}}
 }else toast('已提交退宿申请 · '+name+'，等待管理员审批');
 checkoutBoardModal();
}
function approveCheckoutRequest(id){
 const c=(state.checkoutRequests||[]).find(x=>x.id===id);if(!c){toast('该退宿申请已处理','error');checkoutBoardModal();return;}
 const item=(state.checkoutBoard||[]).find(x=>x.kind===c.kind&&x.id===c.targetId),rid=c.kind==='booking'?(item?.roomId||''):'';
 openModal('通过退宿申请',form('<div class="notice full">确认通过 <b>'+esc(c.name)+'</b> 的退宿申请？<br>'+esc(c.roomName||'')+' · 实际退房日期 <b>'+esc(c.date)+'</b><br>通过后立即办理退房并释放房间，房态与总览实时刷新。</div>','确认通过（办理退房）'),async()=>{
  state=await api('/api/action',{type:'approveCheckout',payload:{id}});
  render();toast('已通过退宿申请 · '+c.name+(rid?'，房间已释放':'（酒店退宿）'));
  if(rid){const guests=hotelGuests().filter(h=>((state.hotelPlan||{})[h.id]||[]).some(r=>r.id===rid));if(guests.length){hotelMatchAfterCheckout(rid,guests);return;}}
  checkoutBoardModal();
 });
}
function rejectCheckoutRequest(id){
 const c=(state.checkoutRequests||[]).find(x=>x.id===id);if(!c){toast('该退宿申请已处理','error');checkoutBoardModal();return;}
 openModal('驳回退宿申请',form('<div class="notice full">驳回 <b>'+esc(c.name)+'</b>（'+esc(c.roomName||'')+'）的退宿申请，退房日期 '+esc(c.date)+'；该人员保持入住状态。</div>'+field('驳回原因','reason','text','',true,true),'确认驳回'),async p=>{
  state=await api('/api/action',{type:'rejectCheckout',payload:{id,reason:p.reason}});
  render();toast('已驳回退宿申请 · '+c.name);checkoutBoardModal();
 });
}

/* ---------- v2.12 到期预警全部明细表、流程节点审批与节点负责人配置 ---------- */
function alertAllModal(){
 const m=state.summary,alerts=(m.alertItems||[]).slice().sort((a,b)=>a.days-b.days),gs=hotelGuests(),ap=m.approvalItems||[];
 const sum='<div class="mini-stats ad-stats"><div><small>房间超期 / 到期预警</small><b>'+alerts.length+'</b></div><div><small>酒店居住（超期）</small><b>'+gs.length+'（'+gs.filter(h=>hotelOverdueDays(h)>0).length+'）</b></div><div><small>待审批节点</small><b>'+ap.length+'</b></div><div><small>审批逾期</small><b>'+ap.filter(a=>a.overdue).length+'</b></div></div>';
 const roomRows=alerts.length?'<div class="scroll"><table class="report-table alert-detail-table"><thead><tr><th>类型</th><th>姓名 / 部门</th><th>房间</th><th>入住</th><th>计划退房</th><th>状态</th><th>超期天数</th><th>操作</th></tr></thead><tbody>'+alerts.map(b=>'<tr class="'+(b.days<0?'ad-urgent':'ad-warn')+'"><td><span class="ad-kind">房间</span></td><td><b>'+esc(b.name)+'</b><small>'+esc(b.department||'—')+' · '+esc(b.gender||'')+'</small></td><td>'+esc(room(b.roomId)?.name||'—')+'</td><td>'+esc(b.start||'—')+'</td><td>'+esc(b.end)+'</td><td>'+badge(b.days<0?'超期 '+(-b.days)+' 天':b.days===0?'今日到期':b.days+' 天后到期',b.days<0?'blocked':'confirmed')+'</td><td>'+(b.days<0?(-b.days)+' 天':'—')+'</td><td><div class="ad-acts">'+btn('调整日期','extend',b.id)+btn('确认退房','checkout',b.id,'primary')+'</div></td></tr>').join('')+'</tbody></table></div>':'<div class="empty-state">暂无房间到期或超期预警</div>';
 const hotelRows=gs.length?'<div class="scroll"><table class="report-table alert-detail-table"><thead><tr><th>类型</th><th>姓名 / 部门</th><th>居住地点</th><th>入住时间</th><th>已居住</th><th>预计结束</th><th>状态</th><th>可调入空房</th><th>操作</th></tr></thead><tbody>'+gs.map(h=>{const over=hotelOverdueDays(h)>0,plan=(state.hotelPlan||{})[h.id]||[];return '<tr class="'+(over?'ad-urgent':'ad-hotel')+'"><td><span class="ad-kind hotel">酒店</span></td><td><b>'+esc(h.name)+'</b><small>'+esc(h.gender)+' · '+esc(h.department||'—')+'</small></td><td>酒店居住<small>'+esc(h.reason||'—')+'</small></td><td>'+esc(h.checkIn||h.start)+'</td><td>'+hotelDays(h)+' 天</td><td>'+esc(h.end||'长期')+'</td><td>'+badge(over?'酒店超期 '+hotelOverdueDays(h)+' 天':'酒店居住',over?'blocked':'hotel')+'</td><td>'+(plan.length?plan.length+' 间':'—')+'</td><td><div class="ad-acts">'+btn('调房','hotel-move',h.id,'primary')+btn('酒店退宿','hotel-checkout',h.id)+'</div></td></tr>';}).join('')+'</tbody></table></div>':'<div class="empty-state">暂无酒店居住人员</div>';
 const apRows=ap.length?'<div class="scroll"><table class="report-table alert-detail-table"><thead><tr><th>流程节点</th><th>申请人 / 住客</th><th>负责人</th><th>应完成时间</th><th>状态</th><th>逾期天数</th><th>操作</th></tr></thead><tbody>'+ap.map(a=>'<tr class="'+(a.overdue?'ad-urgent':'ad-warn')+'"><td><b>'+esc(a.nodeLabel)+'</b></td><td>'+esc(a.person)+'<small>'+esc(a.department||'—')+'</small></td><td>'+esc(a.owner)+'</td><td>'+esc(String(a.dueAt||'').slice(0,16).replace('T',' '))+'<small>已等待 '+waitLabel(a.ageHours)+'</small></td><td>'+badge(a.overdue?'审批逾期':'待审批',a.overdue?'blocked':'confirmed')+'</td><td>'+(a.overdue?a.overdueDays+' 天':'—')+'</td><td><div class="ad-acts">'+btn(a.overdue?'立即审批（已逾期）':'点击审批','node-approve',a.recordKind+'|'+a.recordId+'|'+a.node,'primary')+'</div></td></tr>').join('')+'</tbody></table></div>':'<div class="empty-state">当前无待审批节点</div>';
 openModal('到期预警 · 全部明细表','<div class="ad-wrap">'+sum+
  '<h3 class="ad-title"><span class="ad-dot red"></span>一、房间到期与超期预警（'+alerts.length+'）</h3>'+roomRows+
  '<h3 class="ad-title"><span class="ad-dot purple"></span>二、酒店居住人员（'+gs.length+'）</h3>'+hotelRows+
  '<h3 class="ad-title"><span class="ad-dot amber"></span>三、流程待审批节点（'+ap.length+'，逾期 '+ap.filter(a=>a.overdue).length+'）</h3>'+apRows+
  '<div class="actions conflict-actions">'+btn('关闭','close-modal')+'</div></div>');
}
function hotelNodeModal(id){
 const h=hotelGuests().find(x=>x.id===id);if(!h)return;
 const over=hotelOverdueDays(h)>0;
 openModal('到期/退宿确认 · '+h.name+'（酒店居住）','<div class="guest-meta"><div><small>入住时间</small><b>'+esc(h.checkIn||h.start)+'</b></div><div><small>已居住</small><b>'+hotelDays(h)+' 天</b></div><div><small>预计结束</small><b>'+esc(h.end||'长期')+'</b></div><div><small>可调入空房</small><b>'+(((state.hotelPlan||{})[h.id]||[]).length)+' 间</b></div></div>'+
  '<div class="notice '+(over?'error':'warn')+' full">'+(over?'该酒店居住人员已超期 '+hotelOverdueDays(h)+' 天。':'当前节点「到期/退宿确认」负责人 '+esc((state.workflow?.approvers||{}).checkout||'吴宸铭')+'。')+'请登记实际酒店退宿日期；如已有可分配空房，也可先「调房」由酒店调入公寓（同样完成本节点）。</div>'+
  '<div class="actions conflict-actions">'+btn('办理酒店退宿','hotel-checkout',id,'primary')+btn('调房（酒店 → 公寓）','hotel-move',id)+btn('关闭','close-modal')+'</div>');
}
function checkinConfirm(id){
 const b=state.bookings.find(x=>x.id===id);if(!b)return;
 const wf=state.workflow?.approvers||{};
 openModal('办理入住审批 · '+b.name,form('<div class="notice full">确认 <b>'+esc(b.name)+'</b>（'+esc(b.gender)+'）已到岗入住 <b>'+esc(room(b.roomId)?.name||'')+'</b>？<br>住宿 '+esc(b.start)+' 至 '+esc(b.end||'长期')+' · 本节点负责人 '+esc(wf.checkin||'吴宸铭')+'。确认后流程自动流转至「到期/退宿确认」，负责人 '+esc(wf.checkout||'吴宸铭')+'。</div>','确认办理入住'),()=>action('checkin',{id},'已确认入住，流程已流转至「到期/退宿确认」'));
}
function checkoutForm(id){
 const b=state.bookings.find(x=>x.id===id);if(!b)return;
 return openModal('确认退房 · 到期/退宿确认',form(field('实际退房日期','end','date',today(),true,true),'确认退房'),async p=>{
  const rid=b.roomId;
  await action('checkout',{id,...p},'已确认退房，流程「到期/退宿确认」已完成');
  const guests=hotelGuests().filter(h=>((state.hotelPlan||{})[h.id]||[]).some(r=>r.id===rid));
  if(guests.length)hotelMatchAfterCheckout(rid,guests);
 });
}

function simpleForm(title,fields,type,id='',label='保存'){openModal(title,form(fields,label),p=>action(type,{id,...p}));}
async function handle(act,id){
 switch(act){
 case 'go':return navigate(id);
 case 'screen':{
  document.body.classList.add('screen-mode');
  overviewAuto=true;if(page==='overview'&&state)updateOverviewMore();
  if(document.documentElement.requestFullscreen)try{await document.documentElement.requestFullscreen();}catch(e){}
  return;
 }
 case 'exit-screen':document.body.classList.remove('screen-mode');if(document.fullscreenElement)await document.exitFullscreen();return;
 case 'close-modal':return closeModal();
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
 case 'overview-tab':overviewTab=id;overviewAuto=false;return updateOverviewMore();
 case 'overview-auto':overviewAuto=!overviewAuto;return updateOverviewMore();
 case 'retry':clearTimeout(bootTimer);return refresh();
 case 'logout':try{await api('/api/logout',{});}catch(e){}return showLogin('已退出登录，可使用其他账号重新登录。',true);
 case 'room-card':return roomDetail(id);
 case 'room-calendar':{const r=room(id);if(r){calendarApartment=r.apartmentId;page='calendar';setMobileNav(false);closeModal();render();window.scrollTo({top:0,behavior:'smooth'});}return;}
 case 'layout-view':case 'layout-edit':return layoutModal(id);
 case 'layout-remove':{const a=apt(id);if(!a)return;return openModal('移除户型图',form('<p class="full">确认移除 '+esc(a.name)+' 的户型图？</p>','确认移除'),()=>action('layout',{id,image:''}));}
 case 'approve':return approveForm(id);
 case 'reject':return simpleForm('拒绝申请',field('拒绝原因','reason','text','',true,true),'reject',id,'确认拒绝');
 case 'checkin':return action('checkin',{id},'已确认入住');
 case 'cancel':return simpleForm('取消预订','<p class="full">确认取消此预订并释放房间？</p>','cancel',id,'确认取消');
 case 'checkout':return checkoutForm(id);
 case 'checkout-board':return checkoutBoardModal();
 case 'checkout-apply':return checkoutApplyForm(id);
 case 'approve-checkout':return approveCheckoutRequest(id);
 case 'reject-checkout':return rejectCheckoutRequest(id);
 case 'alert-all':return alertAllModal();
 case 'node-approve':{
  const [kind,rid,node]=String(id).split('|');
  if(node==='allocate')return approveForm(rid);
  if(kind==='booking'&&node==='checkin')return checkinConfirm(rid);
  if(kind==='booking'&&node==='checkout')return checkoutForm(rid);
  if(kind==='hotel'&&node==='checkin')return openModal('办理入住审批 · 酒店居住',form('<div class="notice full">确认该酒店居住人员已办理入住？确认后流程自动流转至「到期/退宿确认」。</div>','确认办理入住'),()=>action('hotelCheckin',{id:rid},'已确认酒店入住，流程已流转至「到期/退宿确认」'));
  if(kind==='hotel'&&node==='checkout')return hotelNodeModal(rid);
  return;
 }
 case 'workflow-config':{
  const wf=state.workflow||{approvers:{},slaHours:24},a=wf.approvers||{},cur=wf.slaHours||24;let opts=[1,2,4,8,12,24,48,72];if(!opts.includes(cur))opts.push(cur);opts.sort((x,y)=>x-y);
  return openModal('配置审批流程节点负责人',form('<div class="notice full">流程节点：入住申请 → 房间分配 → 办理入住 → 到期/退宿确认。管理员及节点负责人可点击当前节点进行审批，流程自动流入下一节点负责人并提醒；节点超过审批时限未处理视为逾期，在总览「待审批提醒」滚动提示并计入日报 / 周报违规报表。</div>'+
   field('房间分配负责人','allocate','text',a.allocate||'吴宸铭',true,true)+field('办理入住负责人','checkin','text',a.checkin||'吴宸铭',true,true)+field('到期/退宿确认负责人','checkout','text',a.checkout||'吴宸铭',true,true)+select('审批时限（SLA，小时）','slaHours',opts.map(n=>[n,n+' 小时']),true,cur),'保存节点负责人'),p=>action('workflow',p,'已更新流程节点负责人'));
 }
 case 'direct-stay':return openModal('直接登记入住（未走申请流程）',form('<div class="notice warn full">此入口不经过住宿申请流程，将自动记入「未按流程提报申请」违规，并在日报/报表中红色突显；同一人累计 2 次及以上联动 HR，不报驻外出差补贴。</div>'+
  field('姓名','name')+field('部门','department')+select('性别','gender',[['男','男'],['女','女']])+select('人员类型','type',[['short','短期出差'],['long','长期出差']])+
  select('房间','roomId',[['','请选择房间'],...roomOptions()],true)+field('住宿开始','start','date',today())+field('住宿结束（长期可留空）','end','date',add(today(),7),false),'确认登记入住'),
  p=>action('directStay',p,'已登记入住，并记录「未按流程提报申请」'));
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
 case 'transfer':{const b=state.bookings.find(x=>x.id===id);return openTransfer(b);}
 case 'transfer-for':{const [bid,qid]=id.split('|');const b=state.bookings.find(x=>x.id===bid);return openTransfer(b,qid);}
 case 'hotel-list':return hotelListModal();
 case 'hotel-move':return hotelMoveForm(id);
 case 'hotel-move-quick':{const [hid,rid]=id.split('|');return action('hotelMove',{id:hid,roomId:rid,end:''},'已安排酒店退宿并调入 '+(room(rid)?.name||'公寓房间'));}
 case 'hotel-checkout':return hotelCheckoutForm(id);
 case 'hotel-confirm':return hotelConfirm(id);
 case 'apartmentUpdate':{const a=apt(id);return simpleForm('修改公寓',field('公寓名称','name','text',a.name)+field('位置说明','location','text',a.location,false)+field('楼座 A–E','block','text',a.block||'',false)+field('楼层','floor','number',a.floor||'',false),'apartmentUpdate',id);}
 case 'contacts':return simpleForm('住房联系人','<label class="field full">每行一位：姓名,电话,备用电话,职务<textarea name="list" rows="4">'+esc((state.contacts||[]).map(c=>[c.name,c.phone||'',c.alt||'',c.role||''].join(',')).join('\n'))+'</textarea></label>','contacts');
 case 'apartment':return simpleForm('新增公寓',field('公寓名称','name','text','',true,true)+field('位置说明','location','text','',false,true),'apartment');
 case 'room':return simpleForm('新增房间',select('所属公寓','apartmentId',apartmentOptions())+field('房间编号','name')+select('房型','type',[['主卧','主卧'],['次卧','次卧'],['其他','其他']])+capacityPicker(1),'room');
 case 'roomUpdate':return simpleForm('修改 '+room(id)?.name+' 房型与床位',select('房型','type',[['主卧','主卧'],['次卧','次卧'],['其他','其他']],false,room(id)?.type)+capacityPicker(room(id)?.capacity),'roomUpdate',id);
 case 'block':return simpleForm('设置房间停用',select('房间','roomId',roomOptions(),true)+field('开始日期','start','date',today())+field('结束日期','end','date',add(today(),1))+field('原因','reason','text','',true,true),'block');
 case 'unblock':return simpleForm('取消停用','<p class="full">确认取消这条停用记录？</p>','unblock',id,'确认');
 case 'test-email':{
  const r=await api('/api/test-email',{});if(r.state)state=r.state;render();toast(r.ok?'测试邮件已提交，请查收收件箱（含垃圾邮件箱）':r.result,r.ok?'ok':'error');return;
 }
 }
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(!b)return;Promise.resolve(handle(b.dataset.act,b.dataset.id)).catch(err=>toast(err.message,'error'));});
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)document.body.classList.remove('screen-mode')});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){stopOverviewAuto();return;}
 if(state&&page==='overview'&&overviewAuto&&$('#overviewMore')&&$('#modal').hidden)updateOverviewMore();
});
