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
function seed() {
  const t=today(), d=n=>add(t,n);
  const apartments=[{id:'a',name:'公寓 A',location:'项目附近'},{id:'b',name:'公寓 B',location:'市区通勤'}];
  const rooms=apartments.flatMap(a=>[0,1,2,3].map(i=>({id:a.id+'0'+(i+1),apartmentId:a.id,name:a.id.toUpperCase()+'0'+(i+1),type:i?'次卧':'主卧',active:true})));
  const bookings=[
    {id:'b1',name:'陈明',gender:'男',roomId:'a01',type:'long',start:d(-30),end:'',status:'checked'},
    {id:'b2',name:'林浩',gender:'男',roomId:'a02',type:'long',start:d(-15),end:'',status:'checked',leave:{out:d(2),back:d(12)}},
    {id:'b3',name:'王凯',gender:'男',roomId:'a03',type:'short',start:d(-3),end:d(1),status:'checked'},
    {id:'b4',name:'李娜',gender:'女',roomId:'b01',type:'long',start:d(-20),end:'',status:'checked'},
    {id:'b5',name:'周敏',gender:'女',roomId:'b02',type:'short',start:d(3),end:d(10),status:'confirmed'},
    {id:'b6',name:'赵宇',gender:'男',roomId:'a04',type:'short',start:d(7),end:d(11),status:'confirmed'},
    {id:'b7',name:'许静',gender:'女',roomId:'b03',type:'short',start:d(-8),end:d(-1),status:'checked'},
    {id:'b8',name:'苏悦',gender:'女',roomId:'b04',type:'short',start:d(-4),end:d(2),status:'checked'}
  ];
  return {apartments,rooms,bookings,requests:[{id:'q1',name:'刘洋',gender:'男',type:'short',start:d(4),end:d(9),arrival:d(4),departure:d(9),apartmentId:'a',department:'项目组',status:'pending',note:''},
   {id:'q2',name:'周晨',gender:'男',type:'short',start:d(3),end:d(6),arrival:d(3),departure:d(6),apartmentId:'a',department:'交付组',status:'queued',queuedAt:new Date(Date.now()-86400000).toISOString()},
   {id:'q3',name:'林雨',gender:'女',type:'short',start:d(4),end:d(8),arrival:d(4),departure:d(8),apartmentId:'a',department:'项目组',status:'queued',queuedAt:new Date().toISOString()}],blocks:[],logs:[]};
}
function apply(state, action) {
  const s=structuredClone(state), p=action.payload||{}, id=()=>require('node:crypto').randomUUID();
  const log=message=>s.logs.unshift({id:id(),at:new Date().toISOString(),message,type:action.type});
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
      s.requests.push({id:id(),name,department,gender:p.gender,type:p.type,start:p.start,end:p.end||'',arrival:p.arrival,departure:p.departure||'',apartmentId:p.apartmentId||'',note:String(p.note||'').slice(0,500),status:'pending'});
      log('提交住宿申请');break;
    }
    case 'approve': {
      const q=s.requests.find(x=>x.id===p.id&&['pending','queued'].includes(x.status));if(!q) throw Error('申请已处理');
      const room=candidates(s,{...q,apartmentId:''}).find(r=>r.id===p.roomId&&r.available);
      if(!room) throw Error('房间已不可用，请重新选择');
      s.bookings.push({id:id(),name:q.name,gender:q.gender,roomId:room.id,type:q.type,start:q.start,end:q.end,status:'confirmed',requestId:q.id});
      q.status='approved';q.roomId=room.id;log('确认分配 '+room.name);break;
    }
    case 'reject': {
      const q=s.requests.find(x=>x.id===p.id&&['pending','queued'].includes(x.status));if(!q) throw Error('申请已处理');
      q.status='rejected';q.reason=required(p.reason,'拒绝原因');log('拒绝住宿申请');break;
    }
    case 'checkin': {const b=getBooking();if(b.status!=='confirmed'||today()<b.start||today()>=endOf(b)) throw Error('仅可在有效住宿期间确认入住');validateBooking(b);b.status='checked';log('确认入住');break;}
    case 'checkout': {
      const b=getBooking();if(!['checked','confirmed'].includes(b.status)||!valid(p.end)||p.end<=b.start||p.end>today()) throw Error('请填写有效的实际退房日期（不晚于今天）');
      b.end=p.end;b.status='closed';log('确认退房');break;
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
      s.rooms.push({id:id(),name,apartmentId:p.apartmentId,type:p.type,active:true});log('新增房间 '+name);break;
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
      if(!a||img.length>300000||!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(img))throw Error('图片无效或过大');
      a.layout=img;log('上传户型图 '+a.name);break;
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
      s.contacts=String(p.list||'').split('\n').map(x=>x.trim()).filter(Boolean).slice(0,6).map(x=>{const [name,...phone]=x.split(/[,，]/);return {name:name.trim(),phone:phone.join(' / ').trim()};});
      log('更新住房联系人');break;
    }
    default: throw Error('未知操作');
  }
  return s;
}
module.exports={today,add,valid,leaveWindows,segments,overlap,endOf,candidates,seed,apply,day,DAY};
