'use strict';
/* 房间占用规则与房间卡片 / 详情 */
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
function apartmentGender(id,d){const genders=[...new Set(state.bookings.filter(b=>room(b.roomId)?.apartmentId===id&&segments(b).some(([s,e])=>s<=d&&d<e)).map(b=>b.gender))];return genders.length===1?genders[0]+'士住宿':genders.length?'需协调':'当前无性别占用限制';}
function roomCard(r,t){
 const z=roomStatus(r.id,t),b=z.booking,over=b?.status==='checked'&&b.end&&b.end<t,cap=r.capacity||1,n=z.all?.length||0;
 const dots=Array.from({length:cap},(_,i)=>'<i'+(i<n?' class="on"':'')+'></i>').join('');
 return '<button type="button" class="room-card '+(over?'overdue':z.kind)+'" data-act="room-card" data-id="'+esc(r.id)+'" title="点击查看 '+esc(r.name)+' 房间详情" aria-label="'+esc(r.name+' '+r.type+' '+(over?'超期':z.label)+'，已住 '+n+' / '+cap+' 床')+'">'+
  '<div class="room-line"><strong>'+esc(r.name)+'</strong>'+badge(over?'超期':z.label,over?'blocked':z.kind)+'</div>'+
  '<div class="room-meta"><span>'+esc(r.type)+'</span><span class="beds" title="已住 '+n+' / 共 '+cap+' 床">'+dots+'</span><span class="bed-count">'+n+'/'+cap+' 床</span></div>'+
  (z.all?.length?'<small class="room-people">'+esc(z.all.map(x=>x.name).join('、'))+'</small>':'<small class="room-people empty">空房可安排</small>')+
 '</button>';
}
function roomDetail(id){
 const r=room(id);if(!r)return;
 const t=today(),z=roomStatus(id,t),a=apt(r.apartmentId),cap=r.capacity||1,list=z.all||[];
 const people=list.length?list.map(b=>'<div class="item"><div class="item-top"><b>'+esc(b.name)+'</b>'+badge(b.status==='confirmed'?'已预订':'已入住',b.status==='confirmed'?'confirmed':'checked')+'</div><p>'+esc(b.start)+' 至 '+esc(b.end||'长期')+' · '+esc(b.gender)+'</p></div>').join(''):'<div class="empty-state">今日空房，可安排入住</div>';
 openModal(r.name+' · 房间详情',
  '<div class="rd-grid"><div><small>所属公寓</small><b>'+esc(aptLabel(a))+'</b></div><div><small>房型</small><b>'+esc(r.type)+'</b></div><div><small>床位数</small><b>'+cap+' 床</b></div><div><small>今日状态</small><span>'+badge(z.label,z.kind)+'</span></div></div>'+
  '<h3 class="rd-title">今日在住 / 预订</h3>'+people+
  '<div class="layout-actions">'+btn('查看该公寓日历','room-calendar',r.id,'primary')+btn('房型与床位','roomUpdate',r.id)+'</div>');
}
