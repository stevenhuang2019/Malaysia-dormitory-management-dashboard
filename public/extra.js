'use strict';
const PLAN=[['主人房',33,427,107,231,0],['次卧2',210,427,151,171,1],['次卧3',605,427,140,178,2],['次卧4',140,668,132,127,3],['主卫',33,668,102,132],['卫浴2',280,668,85,132],['客厅',378,425,218,190],['餐厅',378,620,218,220],['阳台',320,348,290,70],['厨房',235,805,285,135],['门厅',522,890,68,50]];
const fill={free:'#2f9c7e',confirmed:'#c99245',checked:'#3f86b5',blocked:'#c4555c'};
function iso3d(a){
 const rs=state.rooms.filter(r=>r.apartmentId===a.id),P=(x,y,h=0)=>((x-y)*.6+600)+','+((x+y)*.34-h-100);
 const poly=(pts,c)=>'<polygon points="'+pts.join(' ')+'" fill="'+c+'" stroke="#0d1b27"/>';
 return '<svg viewBox="205 -25 700 455" style="width:100%;display:block" role="img" aria-label="户型三维示意"><title>'+esc(aptLabel(a))+' 三维示意</title>'+[...PLAN].sort((p,q)=>p[1]+p[2]-q[1]-q[2]).map(([label,x,y,w,d,i])=>{
  const r=rs[i],z=r&&roomStatus(r.id,today()),c=z?fill[z.kind]:'#3b5366',h=r?38:14;
  return poly([P(x,y+d,h),P(x+w,y+d,h),P(x+w,y+d),P(x,y+d)],'#1c3142')+poly([P(x+w,y,h),P(x+w,y+d,h),P(x+w,y+d),P(x+w,y)],'#25405a')+poly([P(x,y,h),P(x+w,y,h),P(x+w,y+d,h),P(x,y+d,h)],c)+
  '<text text-anchor="middle" fill="#fff" font-size="23" font-weight="600" transform="translate('+P(x+w/2,y+d/2,h)+')">'+esc(r?r.name+' '+(z.all?.map(x=>x.name).join('、')||z.label):label)+'</text>';
 }).join('')+'</svg>';
}
function tower(a){
 const f=Number(a.floor)||0,top=Math.max(30,f);
 return '<div class="tower-row" role="img" aria-label="'+(a.block?esc(a.block)+' 座 '+f+' 层':'楼座待填')+'">'+['A','B','C','D','E'].map(k=>{const on=a.block===k;return '<div class="tower-col'+(on?' on':'')+'"><svg width="20" height="56" viewBox="0 0 20 56"><rect x="3" width="14" height="56" rx="1.5" fill="'+(on?'#48708c':'#263f52')+'"/>'+(on&&f?'<rect x=".5" y="'+(56-f/top*56)+'" width="19" height="4" rx="2" fill="#ffc36c"/>':'')+'</svg><span>'+k+'</span></div>'}).join('')+'</div>';
}
function building3d(){
 const cards=state.apartments.map(a=>{
  const rs=state.rooms.filter(r=>r.apartmentId===a.id),beds=rs.reduce((n,r)=>n+(r.capacity||1),0);
  return '<div class="apt-visual-card"><div class="apt-card-head"><div><h3>'+esc(aptLabel(a))+'</h3><p class="sub">'+esc(a.location||'位置待填')+' · '+rs.length+' 间房 · '+beds+' 床</p></div><div class="apt-head-side">'+tower(a)+badge(a.layout?'已传户型图':'未传户型图',a.layout?'free':'')+'</div></div>'+
   '<div class="apt-iso">'+iso3d(a)+'</div>'+layoutView(a)+'</div>';
 }).join('');
 return section('公寓位置与户型','VERTU Resort · Batu Kawan · 三维示意仅供方位参考，户型图以实际上传为准','<div class="apt-visual-grid">'+cards+'</div>','<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=Vertu+Resort+Batu+Kawan">地图位置</a>');
}
function periodStats(){
 const t=today(),weeks=[0,1,2,3].map(i=>[add(t,i*7).slice(5)+' 起一周',Array.from({length:7},(_,j)=>add(t,i*7+j))]);
 const [y,m]=t.split('-').map(Number),months=[0,1,2,3].map(i=>{const first=new Date(Date.UTC(y,m-1+i,1)).toISOString().slice(0,10),n=new Date(Date.UTC(y,m+i,0)).getUTCDate();return [first.slice(0,7),Array.from({length:n},(_,j)=>add(first,j))];});
 const row=([label,dates])=>{const c={free:0,confirmed:0,checked:0,blocked:0};for(const d of dates)for(const r of state.rooms)c[roomStatus(r.id,d).kind]++;const n=dates.length*state.rooms.length||1;
  const pct=k=>Math.round(c[k]/n*100);
  return '<div class="period-row"><div class="period-head"><b>'+label+'</b><small>空缺 '+c.free+'（'+pct('free')+'%） · 预订 '+c.confirmed+'（'+pct('confirmed')+'%） · 已住 '+c.checked+'（'+pct('checked')+'%）'+(c.blocked?' · 停用 '+c.blocked:'')+'</small></div><div class="period-bar" role="img" aria-label="'+label+' 房态占比">'+Object.keys(c).map(k=>c[k]?'<i class="'+k+'" style="width:'+c[k]/n*100+'%" title="'+timelineLabels[k]+' '+pct(k)+'%"></i>':'').join('')+'</div></div>'};
 return section('周度与月度房态','以「间晚」为单位统计 · 绿=空缺 · 黄=预订 · 蓝=已住 · 红=停用','<div class="period-group"><h3>未来四周（周度）</h3>'+weeks.map(row).join('')+'</div><div class="period-group"><h3>未来四个月（月度）</h3>'+months.map(row).join('')+'</div>');
}
function advice(){
 if(state.role!=='admin')return '';
 const t=today(),end=add(t,30),open=state.requests.filter(q=>['pending','queued'].includes(q.status));
 let peak=0,when=t;
 for(let i=0;i<30;i++){const d=add(t,i),n=state.rooms.reduce((s,r)=>{const z=roomStatus(r.id,d);return s+(z.kind==='blocked'?r.capacity||1:z.all?.length||0)},0)+open.filter(q=>q.start<=d&&(!q.end||d<q.end)).length;if(n>peak){peak=n;when=d;}}
 const queued=state.requests.filter(q=>q.status==='queued');
 const stuck=queued.filter(q=>q.start<end&&!state.queuePlan[q.id]).length;
 const beds=state.rooms.reduce((s,r)=>s+(r.capacity||1),0),gap=Math.max(peak-beds,stuck,0),units=Math.ceil(gap/4);
 const stays=[...state.bookings.filter(b=>b.status!=='cancelled'),...open].filter(x=>x.end&&x.start<end&&x.end>t).map(x=>(day(x.end)-day(x.start))/DAY);
 const avg=stays.length?Math.round(stays.reduce((a,b)=>a+b,0)/stays.length):0;
 const active=state.bookings.filter(b=>['checked','confirmed'].includes(b.status)).length;
 const tiles=[
  [gap?'建议新增 '+units+' 套公寓':'暂不需新增',gap?'缺口 '+gap+' 床 · 按每套 4 间房估算':'现有床位可满足未来 30 天需求','amber'],
  [peak+' 床','需求高峰 · '+when+'（在住/预订 '+active+' 人 + 待处理申请 '+open.length+' 条）','cyan'],
  [beds+' 床','现有床位 · '+state.apartments.length+' 套公寓 '+state.rooms.length+' 间房','mint'],
  [(avg||'—')+(avg?' 天':''),'平均计划入住时长 · 当前排队 '+queued.length+' 人','violet']
 ].map(([v,h,l])=>'<div class="advice-tile '+l+'"><strong>'+esc(v)+'</strong><small>'+esc(h)+'</small></div>').join('');
 return section('房源建议（未来 30 天）','按已订房间加待处理申请自动测算，供新增公寓决策参考','<div class="advice-grid">'+tiles+'</div><div class="notice">'+(gap?'<b>建议新增 '+units+' 套 4 房公寓</b>：需求高峰 '+peak+' 床（'+when+'）超出/缺口 '+gap+' 床；排队 '+queued.length+' 人，其中 '+stuck+' 人暂无可用房源，系统已按排队顺序给出建议房间。':'现有 '+beds+' 床可满足未来 30 天需求，暂不需要新增公寓；当前排队 '+queued.length+' 人。')+'</div>');
}
const flowSteps=['入住申请','房间分配','办理入住','到期/退宿确认'];
function flowOwners(){const a=state?.workflow?.approvers||{};return ['申请人',a.allocate||'吴宸铭',a.checkin||'吴宸铭',a.checkout||'吴宸铭'];}
function flowStepper(done,compact,withOwner){
 const d=Math.max(0,Math.min(flowSteps.length,Number(done)||0)),own=flowOwners();
 return '<ol class="flow'+(compact?' compact':'')+'" aria-label="办理流程进度">'+flowSteps.map((s,i)=>{
  const st=i<d?'done':i===d&&d<flowSteps.length?'current':'todo';
  return '<li class="flow-step '+st+'"'+(st==='current'?' aria-current="step"':'')+'><span class="flow-dot">'+(st==='done'?'✓':i+1)+'</span><span class="flow-label">'+s+'</span>'+(withOwner?'<small class="flow-owner">'+(i?'负责人 ':'')+esc(own[i])+'</small>':'')+'</li>';
 }).join('')+'</ol>';
}
function flowStrip(){return '<div class="flow-card full"><div class="flow-head"><b>办理流程与节点负责人</b><small>提交后可在左侧「进度查询」输入姓名查看实时进度；管理员及节点负责人可点击当前节点进行审批</small></div>'+flowStepper(0,false,true)+'</div>';}
function flowStepperNodes(nodes,compact){
 const list=nodes||[];if(!list.length)return '';
 return '<ol class="flow flow-nodes'+(compact?' compact':'')+'" aria-label="办理流程节点与负责人">'+list.map((n,i)=>{
  const st=n.state==='done'?'done':n.state==='current'?(n.overdue?'overdue':'current'):'todo';
  const dot=st==='done'?'✓':(st==='overdue'?'!':i+1);
  const owner=n.key==='apply'?'申请人 ':'负责人 ';
  const inner='<span class="flow-dot">'+dot+'</span><span class="flow-label">'+esc(n.label)+'</span><small class="flow-owner">'+owner+esc(n.owner||'—')+(n.overdue?' · 逾期 '+n.overdueDays+' 天':'')+'</small>';
  if(n.state==='current'&&state.role==='admin'&&n.key!=='apply')return '<li class="flow-step '+st+'"><button type="button" class="flow-node-btn" data-act="node-approve" data-id="'+esc((n.recordKind||'')+'|'+(n.recordId||'')+'|'+n.key)+'" title="点击审批「'+esc(n.label)+'」">'+inner+'<em class="flow-act">点击审批</em></button></li>';
  return '<li class="flow-step '+st+'"'+(st==='current'||st==='overdue'?' aria-current="step"':'')+'>'+inner+'</li>';
 }).join('')+'</ol>';
}
function progressPage(){
 setTimeout(()=>{const f=$('#progressForm');if(f)f.onsubmit=async e=>{e.preventDefault();try{
  const rows=await api('/api/progress?name='+encodeURIComponent(f.name_.value.trim()));
  $('#progressResult').innerHTML=rows.length?rows.map(q=>'<div class="item progress-item"><div class="item-top"><h3>'+esc(q.name||'')+' · '+esc(q.room||'待分配房间')+'</h3>'+(q.ended?badge(q.ended,'blocked'):q.done>=flowSteps.length?badge('流程已完成','free'):q.overdue?badge('已到期未退宿','blocked'):'<span></span>')+'</div>'+
   '<p>住宿日期 '+esc(q.start)+' 至 '+esc(q.end||'长期')+'</p>'+(q.nodes&&q.nodes.length?flowStepperNodes(q.nodes):flowStepper(q.done))+
   (q.nodeLabel?'<p class="node-now'+(q.nodeOverdue?' overdue':'')+'">当前节点：<b>'+esc(q.nodeLabel)+'</b> · 负责人 '+esc(q.nodeOwner)+(q.nodeOverdue?' · 已逾期 '+q.nodeOverdueDays+' 天（已计入违规报表）':'')+'</p>':'')+
   '<p class="footnote">'+(q.ended?'流程已终止。':q.done>=flowSteps.length?'已完成到期/退宿确认，感谢配合。':'当前步骤：'+(flowSteps[Math.min(q.done,flowSteps.length-1)])+'。如需加急请联系当前节点负责人。')+'</p></div>').join(''):'<div class="empty-state">未找到记录，请输入申请时填写的完整姓名</div>';
 }catch(err){toast(err.message,'error')}}});
 return section('申请进度查询','输入申请时填写的完整姓名，查看办理流程走到哪一步及各节点负责人（管理员与节点负责人可点击当前节点审批）','<form id="progressForm" class="progress-form"><label class="field">姓名<input name="name_" required placeholder="例如：吴宸铭"></label><button class="btn primary">查询进度</button></form><div id="progressResult"></div>');
}
function layoutView(a){
 const admin=state.role==='admin';
 if(a.layout)return '<div class="layout-frame"><img alt="'+esc(a.name)+'户型图" src="'+esc(a.layout)+'"></div>'+(admin?'<div class="layout-actions"><button class="btn" data-act="layout-edit" data-id="'+esc(a.id)+'">更换 / 移除户型图</button></div>':'');
 return '<div class="empty-state layout-empty">尚未上传户型图'+(admin?' <button class="btn" data-act="layout-edit" data-id="'+esc(a.id)+'">上传户型图</button>':'')+'</div>';
}
function layoutModal(id){
 const a=apt(id);if(!a)return;
 const admin=state.role==='admin';
 if(!a.layout&&!admin){toast('该公寓尚未上传户型图');return;}
 const body='<div class="layout-dialog">'+
  (a.layout?'<img class="layout-big" alt="'+esc(a.name)+'户型图" src="'+esc(a.layout)+'">':'<div class="empty-state">尚未上传户型图</div>')+
  (admin?'<div class="layout-actions"><label class="btn primary file-btn">'+(a.layout?'更换户型图':'上传户型图')+'<input type="file" accept="image/png,image/jpeg" data-layout="'+esc(a.id)+'" hidden aria-label="选择户型图文件"></label>'+(a.layout?'<button class="btn danger" data-act="layout-remove" data-id="'+esc(a.id)+'">移除</button>':'')+'</div>'+
  '<p class="footnote">支持 JPG / PNG，选择后自动压缩到长边 900px 以内；建议上传清晰、光线均匀的平面户型图。</p>':'')+'</div>';
 openModal(a.name+' · 户型图',body);
}
document.addEventListener('change',e=>{
 const id=e.target.dataset?.layout,file=e.target.files?.[0];if(!id||!file)return;
 if(file.size>15*1024*1024){toast('图片不能超过 15 MB','error');e.target.value='';return;}
 toast('正在处理户型图…');
 const img=new Image(),url=URL.createObjectURL(file);
 img.onload=()=>{const k=Math.min(1,900/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);action('layout',{id,image:c.toDataURL('image/jpeg',.75)}).catch(err=>{toast(err.message,'error');e.target.value='';});};
 img.onerror=()=>{URL.revokeObjectURL(url);toast('无法读取图片，请换一张 JPG 或 PNG','error');e.target.value='';};img.src=url;
});
