'use strict';
const DAY = 86400000;
const iso = d => new Date(d).toISOString().slice(0,10);
const day = s => Date.parse(s + 'T00:00:00Z');
function valid(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(day(s)) && iso(day(s)) === s; }
function today() { const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()); const get=t=>parts.find(p=>p.type===t).value; return get('year')+'-'+get('month')+'-'+get('day'); }
function add(s,n) { return iso(day(s)+n*DAY); }
const overlap = (a,b,c,d) => a < d && c < b;
const endOf = b => b.end || '9999-12-31';
function leaveWindows(b) { return b.leaves || (b.leave ? [b.leave] : []); }
function segments(b) {
  const end = b.status==='checked' && b.end && b.end<today() ? '9999-12-31' : endOf(b);
  if (b.status === 'cancelled' || b.status === 'closed' && !b.end) return [];
  const windows=b.type==='long'?leaveWindows(b).filter(w=>day(w.back)-day(w.out)>4*DAY).sort((a,c)=>a.out.localeCompare(c.out)):[];
  const result=[];let cursor=b.start;
  for(const w of windows){
    if(w.back<=cursor||w.out>=end)continue;
    if(cursor<w.out)result.push([cursor,w.out<end?w.out:end]);
    if(w.back>cursor)cursor=w.back;
  }
  if(cursor<end)result.push([cursor,end]);
  return result.filter(([s,e])=>s<e);
}
function candidates(state, req, excludeId) {
  const end = req.end || '9999-12-31';
  return state.rooms.filter(r=>r.active && (!req.apartmentId || r.apartmentId===req.apartmentId)).map(r=>{
    let reason = '';
    const spans=[];
    for (const block of state.blocks || []) if (block.roomId===r.id && overlap(req.start,end,block.start,block.end)) reason='维修或停用';
    for (const b of state.bookings) {
      if (b.id===excludeId || b.status==='cancelled') continue;
      const room=state.rooms.find(x=>x.id===b.roomId);
      if (!room || room.apartmentId!==r.apartmentId) continue;
      if (!segments(b).some(([s,e])=>overlap(req.start,end,s,e))) continue;
      if (r.id===b.roomId) spans.push(...segments(b));
      if (r.id===b.roomId) {if(req.gender&&b.gender!==req.gender)reason='公寓性别限制';}
      else if (req.gender && b.gender!==req.gender) reason='公寓性别限制';
    }
    const points=[req.start,...spans.map(x=>x[0]).filter(x=>x>req.start&&x<end)];
    if(points.some(d=>spans.filter(([a,e])=>a<=d&&d<e).length>=(r.capacity||1))) reason='房间时间冲突';
    return {...r, available:!reason, reason};
  }).sort((a,b)=> Number(b.available)-Number(a.available) || a.name.localeCompare(b.name,'zh-CN'));
}
function checkDates(start,end,allowOpen=false) {
  if (!valid(start) || (!end && !allowOpen) || (end && (!valid(end) || end<=start))) throw Error('请填写有效日期，退房日期须晚于入住日期');
}
function defaultContacts(){return [{name:'吴宸铭',role:'住房管理员',phone:'13612717862',alt:'017969-1177'},{name:'Steven',role:'住房管理员',phone:'13827240338',alt:''}];}
const NODE_KEYS=['allocate','checkin','checkout'];
function workflow(s){
 const w=(s&&s.workflow)||{},a=w.approvers||{},nm=v=>typeof v==='string'&&v.trim()?v.trim().slice(0,40):'吴宸铭';
 const sla=Number(w.slaHours);
 return {approvers:{allocate:nm(a.allocate),checkin:nm(a.checkin),checkout:nm(a.checkout)},slaHours:Number.isInteger(sla)&&sla>=1&&sla<=720?sla:24};
}
function hotelMoveRange(h,date=today()){
 const start=h.checkIn&&h.checkIn>date?h.checkIn:date;
 const end=h.end&&h.end>start?h.end:(h.type==='long'?'':add(start,7));
 return {start,end};
}
function seed() {
  const apartments=[
    {id:'a',name:'Vertu 公寓1',location:'Batu Kawan · 项目附近',block:'C',floor:27},
    {id:'b',name:'Vertu 公寓2',location:'Batu Kawan · 项目附近',block:'E',floor:20}
  ];
  const rooms=apartments.flatMap(a=>[0,1,2,3].map(i=>({id:a.id+'0'+(i+1),apartmentId:a.id,name:a.id.toUpperCase()+'0'+(i+1),type:i?'次卧':'主卧',capacity:1,active:true})));
  const imp={source:'import',noRequestExempt:true};
  const bookings=[
    {id:'imp-01',name:'吴宸铭',department:'总裁办',gender:'男',roomId:'a01',type:'long',start:'2026-12-20',end:'2027-12-30',arrival:'2026-12-20',departure:'2027-12-30',status:'checked',...imp},
    {id:'imp-02',name:'唐成双',department:'检测部',gender:'男',roomId:'a02',type:'short',start:'2026-12-25',end:'2027-01-23',arrival:'2026-12-22',departure:'2027-01-24',status:'checked',...imp},
    {id:'imp-03',name:'杨文杰',department:'财务部',gender:'男',roomId:'a03',type:'short',start:'2026-12-20',end:'2027-01-06',arrival:'2026-12-20',departure:'2027-01-07',status:'checked',...imp},
    {id:'imp-04',name:'黄怀兵',department:'项目组',gender:'男',roomId:'a04',type:'short',start:'2026-12-21',end:'2027-12-28',arrival:'2026-12-31',departure:'2027-12-28',status:'confirmed',...imp},
    {id:'imp-05',name:'王健',department:'CNC',gender:'男',roomId:'b01',type:'short',start:'2026-12-26',end:'2027-01-06',arrival:'2026-12-25',departure:'2027-01-07',status:'checked',...imp},
    {id:'imp-06',name:'符英党',department:'压铸',gender:'男',roomId:'b02',type:'short',start:'2026-12-26',end:'2027-01-24',arrival:'2026-12-25',departure:'2027-01-24',status:'checked',...imp},
    {id:'imp-07',name:'金业华',department:'压铸',gender:'男',roomId:'b03',type:'short',start:'2026-12-26',end:'2027-01-24',arrival:'2026-12-25',departure:'2027-01-24',status:'checked',...imp}
  ];
  const seededAt=new Date().toISOString();
  const requests=[
    {id:'imp-q1',name:'赖兰兰',department:'PPC',gender:'女',type:'short',start:'2026-12-26',end:'2027-01-20',arrival:'2026-12-27',departure:'2027-01-21',apartmentId:'',note:'原表未填写公寓，待管理员分配（不可男女混住，可安排调房或酒店住宿）',status:'pending',createdAt:seededAt},
    {id:'imp-q2',name:'明卉',department:'体系文控',gender:'女',type:'short',start:'2026-12-27',end:'2027-01-10',arrival:'2026-12-29',departure:'2027-01-10',apartmentId:'',note:'原表未填写公寓，待管理员分配（不可男女混住，可安排调房或酒店住宿）',status:'pending',createdAt:seededAt}
  ];
  return {seedVersion:2,apartments,rooms,bookings,requests,blocks:[],logs:[{id:'seed-import',at:seededAt,type:'seed',message:'已清除原测试数据并导入正式住宿名单 9 人（7 人已分配房间，2 人待分配）'}],contacts:defaultContacts(),hotels:[],violations:[],transfers:[],workflow:{approvers:{allocate:'吴宸铭',checkin:'吴宸铭',checkout:'吴宸铭'},slaHours:24}};
}
function apply(state, action) {
  const s=structuredClone(state), p=action.payload||{}, id=()=>require('node:crypto').randomUUID();
  const log=message=>s.logs.unshift({id:id(),at:new Date().toISOString(),message,type:action.type});
  s.hotels||=[];s.violations||=[];
  const now=new Date().toISOString(),wf=workflow(s);
  const addViolation=v=>{if(!s.violations.some(x=>x.key===v.key))s.violations.push({id:id(),createdAt:new Date().toISOString(),...v});};
  const required=(v,label)=>{if(typeof v!=='string'||!v.trim()||v.length>200) throw Error('请填写'+label);return v.trim();};
  const getBooking=()=>{const b=s.bookings.find(x=>x.id===p.id);if(!b) throw Error('找不到住宿记录');return b;};
  function validateBooking(b) {
    for (const [start,end] of segments(b)) {
      const room=candidates(s,{start,end,gender:b.gender},b.id).find(r=>r.id===b.roomId);
      if(!room||!room.available) throw Error('变更后的时间与现有住宿或公寓限制冲突');
    }
  }
  switch(action.type) {
    case 'request': {
      const name=required(p.name,'姓名'), department=required(p.department,'部门');
      if(!['男','女'].includes(p.gender)||!['short','long'].includes(p.type)) throw Error('请选择性别和人员类型');
      checkDates(p.start,p.end,p.type==='long');
      if(!valid(p.arrival)||p.departure && (!valid(p.departure)||p.departure<p.arrival)) throw Error('请填写有效的驻马日期');
      if(p.apartmentId&&!s.apartments.some(a=>a.id===p.apartmentId)) throw Error('公寓不存在');
      s.requests.push({id:id(),name,department,gender:p.gender,type:p.type,start:p.start,end:p.end||'',arrival:p.arrival,departure:p.departure||'',apartmentId:p.apartmentId||'',note:String(p.note||'').slice(0,500),status:'pending',createdAt:now});
      log('提交住宿申请');break;
    }
    case 'approve': {
      const q=s.requests.find(x=>x.id===p.id&&['pending','queued'].includes(x.status));if(!q) throw Error('申请已处理');
      if(p.hotel){
        const t=today(),checkIn=q.start>t?q.start:t;
        const h={id:id(),name:q.name,department:q.department||'',gender:q.gender,type:q.type,start:q.start,end:q.end||'',arrival:q.arrival||'',departure:q.departure||'',checkIn,status:'staying',requestId:q.id,reason:String(p.reason||'公寓不可男女混住，安排酒店住宿').slice(0,200),createdAt:now,allocatedBy:wf.approvers.allocate,allocatedAt:now};
        if(checkIn<=t){h.checkedInBy=wf.approvers.checkin;h.checkedInAt=now;}
        s.hotels.unshift(h);q.status='approved';q.roomId='';q.hotelId=h.id;q.approvedBy=wf.approvers.allocate;q.approvedAt=now;log('安排酒店住宿 '+q.name);break;
      }
      const room=candidates(s,{...q,apartmentId:''}).find(r=>r.id===p.roomId&&r.available);
      if(!room) throw Error('房间已不可用，请重新选择');
      s.bookings.push({id:id(),name:q.name,department:q.department||'',gender:q.gender,roomId:room.id,type:q.type,start:q.start,end:q.end,arrival:q.arrival||'',departure:q.departure||'',status:'confirmed',requestId:q.id,allocatedBy:wf.approvers.allocate,allocatedAt:now});
      q.status='approved';q.roomId=room.id;q.approvedBy=wf.approvers.allocate;q.approvedAt=now;log('确认分配 '+room.name);break;
    }
    case 'directStay': {
      const name=required(p.name,'姓名'), department=required(p.department,'部门');
      if(!['男','女'].includes(p.gender)||!['short','long'].includes(p.type)) throw Error('请选择性别和人员类型');
      checkDates(p.start,p.end,p.type==='long');
      const room=candidates(s,{start:p.start,end:p.end||'',gender:p.gender}).find(r=>r.id===p.roomId);
      if(!room) throw Error('请选择房间');
      if(!room.available) throw Error('房间不可用：'+room.reason);
      const nowChecked=p.start<=today();
      s.bookings.push({id:id(),name,department,gender:p.gender,roomId:room.id,type:p.type,start:p.start,end:p.end||'',status:nowChecked?'checked':'confirmed',arrival:p.start,departure:p.end||'',source:'direct',allocatedBy:'直接登记',allocatedAt:now,...(nowChecked?{checkedInBy:wf.approvers.checkin,checkedInAt:now}:{})});
      log('直接登记入住 '+room.name+'（未走申请流程）');break;
    }
    case 'hotelMove': {
      const h=s.hotels.find(x=>x.id===p.id);if(!h||h.status!=='staying') throw Error('酒店居住记录不存在或已处理');
      const rng=hotelMoveRange(h);
      const start=rng.start;
      const end=p.end!==undefined&&p.end!==''?p.end:rng.end;
      if(p.end&&p.end<=start) throw Error('结束日期须晚于调入日期');
      checkDates(start,end,h.type==='long');
      const room=candidates(s,{start,end,gender:h.gender}).find(r=>r.id===p.roomId);
      if(!room||!room.active) throw Error('请选择目标房间');
      if(!room.available) throw Error('目标房间不可用：'+room.reason);
      const future=start>today();
      const booking={id:id(),name:h.name,department:h.department||'',gender:h.gender,roomId:room.id,type:h.type,start,end,arrival:h.arrival||h.start,departure:h.departure||'',status:future?'confirmed':'checked',requestId:h.requestId,source:'hotel',allocatedBy:wf.approvers.allocate,allocatedAt:now,...(future?{}:{checkedInBy:wf.approvers.checkin,checkedInAt:now})};
      s.bookings.push(booking);
      h.status='moved';h.roomId=room.id;h.movedAt=now;h.movedBookingId=booking.id;h.moveEnd=end;h.checkedOutBy=wf.approvers.checkout;h.checkedOutAt=now;
      log((future?'酒店预订调入 ':'酒店退宿并调入 ')+room.name+' · '+h.name);break;
    }
    case 'hotelCheckin': {
      const h=s.hotels.find(x=>x.id===p.id);if(!h||h.status!=='staying') throw Error('酒店居住记录不存在或已处理');
      if(h.checkIn&&h.checkIn>today()) throw Error('尚未到酒店入住日期');
      h.checkedInBy=wf.approvers.checkin;h.checkedInAt=now;log('确认酒店入住 '+h.name);break;
    }
    case 'hotelCheckout': {
      const h=s.hotels.find(x=>x.id===p.id);if(!h||h.status!=='staying') throw Error('酒店居住记录不存在或已处理');
      if(!valid(p.date)||p.date>today()) throw Error('请填写有效的酒店退宿日期（不晚于今天）');
      if(h.checkIn&&p.date<h.checkIn) throw Error('退宿日期不能早于入住时间');
      if(h.end&&p.date>h.end) addViolation({key:h.id+'|overdue|'+h.end,type:'overdue',recordId:h.id,recordKind:'hotel',person:h.name,department:h.department||'',date:add(h.end,1),dueDate:h.end,days:Math.round((day(p.date)-day(h.end))/DAY)});
      h.status='checkedout';h.checkoutDate=p.date;h.end=p.date;h.checkedOutBy=wf.approvers.checkout;h.checkedOutAt=now;log('酒店退宿 '+h.name);break;
    }
    case 'reject': {
      const q=s.requests.find(x=>x.id===p.id&&['pending','queued'].includes(x.status));if(!q) throw Error('申请已处理');
      q.status='rejected';q.reason=required(p.reason,'拒绝原因');log('拒绝住宿申请');break;
    }
    case 'checkin': {const b=getBooking();if(b.status!=='confirmed'||today()<b.start||today()>=endOf(b)) throw Error('仅可在有效住宿期间确认入住');validateBooking(b);b.status='checked';b.checkedInBy=wf.approvers.checkin;b.checkedInAt=now;log('确认入住');break;}
    case 'checkout': {
      const b=getBooking();if(!['checked','confirmed'].includes(b.status)||!valid(p.end)||p.end<=b.start||p.end>today()) throw Error('请填写有效的实际退房日期（不晚于今天）');
      if(b.end&&p.end>b.end) addViolation({key:b.id+'|overdue|'+b.end,type:'overdue',recordId:b.id,recordKind:'booking',person:b.name,department:b.department||'',date:add(b.end,1),dueDate:b.end,days:Math.round((day(p.end)-day(b.end))/DAY)});
      b.end=p.end;b.status='closed';b.checkedOutBy=wf.approvers.checkout;b.checkedOutAt=now;log('确认退房');break;
    }
    case 'cancel': {const b=getBooking();if(b.status!=='confirmed') throw Error('仅可取消已确认预订');b.status='cancelled';log('取消预订');break;}
    case 'extend': {
      const b=getBooking();if(!['checked','confirmed'].includes(b.status)) throw Error('状态不可操作');
      checkDates(b.start,p.end,b.type==='long');
      if(leaveWindows(b).some(w=>p.end&&p.end<w.back)) throw Error('结束日期早于返程日期');
      const previous=b.end;b.end=p.end||'';validateBooking(b);const extended=!!previous&&(!b.end||b.end>previous);log(extended?'延长住宿':'调整住宿结束日期');s.logs[0].type=extended?'extend':'adjust';break;
    }
    case 'leave': {
      const b=getBooking();if(b.type!=='long'||!['checked','confirmed'].includes(b.status)) throw Error('仅长期住宿可登记离境');
      if(!valid(p.out)||!valid(p.back)||p.out<b.start||p.back<=p.out||p.back>endOf(b)) throw Error('离境日期须在住宿期内，返程须晚于离境');
      const windows=structuredClone(leaveWindows(b));
      const index=p.index===undefined||p.index===''?-1:Number(p.index);
      if(index>=0&&(!Number.isInteger(index)||index>=windows.length))throw Error('离境记录不存在');
      if(index>=0)windows[index]={out:p.out,back:p.back};else windows.push({out:p.out,back:p.back});
      windows.sort((a,c)=>a.out.localeCompare(c.out));
      if(windows.some((w,i)=>i>0&&w.out<windows[i-1].back))throw Error('离境窗口重叠，请编辑原记录');
      b.leaves=windows;delete b.leave;validateBooking(b);log('登记长期人员离境');break;
    }
    case 'removeLeave': {
      const b=getBooking(),windows=structuredClone(leaveWindows(b)),index=Number(p.index);
      if(!['checked','confirmed'].includes(b.status)||!Number.isInteger(index)||index<0||index>=windows.length)throw Error('离境记录不存在');
      windows.splice(index,1);b.leaves=windows;delete b.leave;validateBooking(b);log('取消离境记录');break;
    }
    case 'apartment': {
      const name=required(p.name,'公寓名称');if(s.apartments.some(a=>a.name===name)) throw Error('公寓名称已存在');
      s.apartments.push({id:id(),name,location:String(p.location||'').slice(0,200)});log('新增公寓 '+name);break;
    }
    case 'room': {
      const name=required(p.name,'房间编号');if(!s.apartments.some(a=>a.id===p.apartmentId)||s.rooms.some(r=>r.name===name)||!['主卧','次卧','其他'].includes(p.type)) throw Error('请选择公寓及房型，房间编号不可重复');
      const cap=p.capacity===undefined?1:Number(p.capacity);
      if(!Number.isInteger(cap)||cap<1||cap>6)throw Error('床位数须为 1–6');
      s.rooms.push({id:id(),name,apartmentId:p.apartmentId,type:p.type,capacity:cap,active:true});log('新增房间 '+name);break;
    }
    case 'block': {
      if(!s.rooms.some(r=>r.id===p.roomId)) throw Error('房间不存在');
      checkDates(p.start,p.end);
      if(s.bookings.some(b=>b.roomId===p.roomId&&segments(b).some(([a,e])=>overlap(a,e,p.start,p.end)))) throw Error('维修时间与住宿安排冲突');
      s.blocks.push({id:id(),roomId:p.roomId,start:p.start,end:p.end,reason:required(p.reason,'停用原因')});log('设置房间停用');break;
    }
    case 'unblock': {s.blocks=s.blocks.filter(b=>b.id!==p.id);log('取消房间停用');break;}
    case 'roomUpdate': {
      const r=s.rooms.find(x=>x.id===p.id);if(!r||!['主卧','次卧','其他'].includes(p.type)) throw Error('房间或房型无效');
      const cap=p.capacity===undefined?r.capacity||1:Number(p.capacity);
      if(!Number.isInteger(cap)||cap<1||cap>6)throw Error('床位数须为 1–6');
      const own=s.bookings.filter(b=>b.roomId===r.id&&b.status!=='cancelled').flatMap(segments).filter(([,e])=>e>today());
      if(own.some(([d])=>own.filter(([a,e])=>a<=d&&d<e).length>cap))throw Error('现有安排超过该床位数');
      r.type=p.type;r.capacity=cap;log('修改房型 '+r.name);break;
    }
    case 'layout': {
      const a=s.apartments.find(a=>a.id===p.id),img=String(p.image||'');
      if(!a||(img&&(img.length>300000||!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(img))))throw Error('图片无效或过大');
      if(img){a.layout=img;log('上传户型图 '+a.name);}else{delete a.layout;log('移除户型图 '+a.name);}break;
    }
    case 'transfer': {
      const b=getBooking(),t=today(),from=s.rooms.find(r=>r.id===b.roomId),to=s.rooms.find(r=>r.id===p.roomId&&r.active);
      if(!['checked','confirmed'].includes(b.status)||!to)throw Error('记录或房间无效');
      if(leaveWindows(b).length)throw Error('请先取消离境记录再调房');
      const live=b.status==='checked',start=live?t:p.date,end=p.end||'';
      checkDates(start,end,b.type==='long');
      const room=candidates(s,{start,end,gender:b.gender},b.id).find(r=>r.id===to.id);
      if(!room.available)throw Error('目标房间不可用：'+room.reason);
      const reason=required(p.reason,'调房原因');
      if(live&&b.start<t){s.bookings.push({...b,id:id(),roomId:to.id,start:t,end});b.end=t;b.status='closed';}
      else Object.assign(b,{roomId:to.id,start:live?b.start:start,end});
      (s.transfers||=[]).unshift({id:id(),at:new Date().toISOString(),name:b.name,from:from.name,to:to.name,date:start,end,reason});
      log('调房 '+from.name+' → '+to.name);break;
    }
    case 'apartmentUpdate': {
      const a=s.apartments.find(a=>a.id===p.id),name=required(p.name,'公寓名称');
      if(!a||s.apartments.some(x=>x.id!==a.id&&x.name===name))throw Error('公寓无效或名称重复');
      a.name=name;a.block=['A','B','C','D','E'].includes(String(p.block).trim().toUpperCase())?String(p.block).trim().toUpperCase():'';a.floor=Math.min(60,Math.max(0,parseInt(p.floor)||0))||'';a.location=String(p.location||'').slice(0,200);log('修改公寓 '+name);break;
    }
    case 'contacts': {
      s.contacts=String(p.list||'').split('\n').map(x=>x.trim()).filter(Boolean).slice(0,6).map(x=>{
        const [name,phone='',alt='',role='']=x.split(/[,，]/).map(t=>t.trim());
        if(!name)throw Error('联系人姓名不能为空');
        return {name,phone,alt,role:role||'住房管理员'};
      });
      log('更新住房联系人');break;
    }
    default: throw Error('未知操作');
  }
  return s;
}
module.exports={today,add,valid,leaveWindows,segments,overlap,endOf,candidates,seed,apply,day,DAY,defaultContacts,hotelMoveRange,workflow,NODE_KEYS};
