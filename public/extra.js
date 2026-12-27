'use strict';
const PLAN=[['主人房',33,427,107,231,0],['次卧2',210,427,151,171,1],['次卧3',605,427,140,178,2],['次卧4',140,668,132,127,3],['主卫',33,668,102,132],['卫浴2',280,668,85,132],['客厅',378,425,218,190],['餐厅',378,620,218,220],['阳台',320,348,290,70],['厨房',235,805,285,135],['门厅',522,890,68,50]];
const fill={free:'#2f9c7e',confirmed:'#c99245',checked:'#3f86b5',blocked:'#c4555c'};
function iso3d(a){
 const rs=state.rooms.filter(r=>r.apartmentId===a.id),P=(x,y,h=0)=>((x-y)*.6+600)+','+((x+y)*.34-h-100);
 const poly=(pts,c)=>'<polygon points="'+pts.join(' ')+'" fill="'+c+'" stroke="#0d1b27"/>';
 return '<svg viewBox="0 0 1100 560" style="width:100%" role="img" aria-label="户型三维示意">'+[...PLAN].sort((p,q)=>p[1]+p[2]-q[1]-q[2]).map(([label,x,y,w,d,i])=>{
  const r=rs[i],z=r&&roomStatus(r.id,today()),c=z?fill[z.kind]:'#3b5366',h=r?38:14;
  return poly([P(x,y+d,h),P(x+w,y+d,h),P(x+w,y+d),P(x,y+d)],'#1c3142')+poly([P(x+w,y,h),P(x+w,y+d,h),P(x+w,y+d),P(x+w,y)],'#25405a')+poly([P(x,y,h),P(x+w,y,h),P(x+w,y+d,h),P(x,y+d,h)],c)+
  '<text text-anchor="middle" fill="#fff" font-size="17" transform="translate('+P(x+w/2,y+d/2,h)+')">'+esc(r?r.name+' '+(z.booking?.name||z.label):label)+'</text>';
 }).join('')+'</svg>';
}
function tower(a){
 const f=Number(a.floor)||0,top=Math.max(30,f);
 return '<div style="display:flex;gap:8px;align-items:flex-end">'+['A','B','C','D','E'].map(k=>{const on=a.block===k;return '<div style="text-align:center"><svg width="44" height="160" viewBox="0 0 44 160"><rect x="6" width="32" height="160" fill="'+(on?'#48708c':'#263f52')+'"/>'+(on&&f?'<rect x="2" y="'+(160-f/top*160)+'" width="40" height="6" fill="#ffc36c"/>':'')+'</svg><br>'+k+' 座</div>'}).join('')+'</div>';
}
function building3d(){
 return section('公寓位置与三维户型','VERTU Resort · Batu Kawan · 示意图，非实测比例',state.apartments.map(a=>'<div class="item"><h3>'+esc(a.name)+' · '+(a.block?esc(a.block)+' 座 ':'楼座待填 ')+(a.floor?esc(a.floor)+' 层':'楼层待填')+'</h3><p>'+esc(a.location)+'</p>'+tower(a)+iso3d(a)+'</div>').join(''),'<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=Vertu+Resort+Batu+Kawan">地图位置</a>');
}
function periodStats(){
 const t=today(),weeks=[0,1,2,3].map(i=>[add(t,i*7).slice(5)+' 起一周',Array.from({length:7},(_,j)=>add(t,i*7+j))]);
 const [y,m]=t.split('-').map(Number),months=[0,1,2,3].map(i=>{const first=new Date(Date.UTC(y,m-1+i,1)).toISOString().slice(0,10),n=new Date(Date.UTC(y,m+i,0)).getUTCDate();return [first.slice(0,7),Array.from({length:n},(_,j)=>add(first,j))];});
 const row=([label,dates])=>{const c={free:0,confirmed:0,checked:0,blocked:0};for(const d of dates)for(const r of state.rooms)c[roomStatus(r.id,d).kind]++;const n=dates.length*state.rooms.length||1;
  return '<div style="margin:10px 0"><b>'+label+'</b> <small>空缺 '+c.free+' · 预订 '+c.confirmed+' · 已住 '+c.checked+' · 停用 '+c.blocked+'（间晚）</small><div style="display:flex;height:14px">'+Object.keys(c).map(k=>'<i style="width:'+c[k]/n*100+'%;background:'+fill[k]+'"></i>').join('')+'</div></div>'};
 return section('周度与月度房态','绿=空缺 · 黄=预订 · 蓝=已住 · 红=停用','<h3>未来四周</h3>'+weeks.map(row).join('')+'<h3>月度</h3>'+months.map(row).join(''));
}
function advice(){
 if(state.role!=='admin')return '';
 const t=today(),end=add(t,30),open=state.requests.filter(q=>['pending','queued'].includes(q.status));
 let peak=0,when=t;
 for(let i=0;i<30;i++){const d=add(t,i),n=state.rooms.filter(r=>roomStatus(r.id,d).kind!=='free').length+open.filter(q=>q.start<=d&&(!q.end||d<q.end)).length;if(n>peak){peak=n;when=d;}}
 const stuck=state.requests.filter(q=>q.status==='queued'&&q.start<end&&!state.queuePlan[q.id]).length;
 const gap=Math.max(peak-state.rooms.length,stuck,0);
 const stays=[...state.bookings.filter(b=>b.status!=='cancelled'),...open].filter(x=>x.end&&x.start<end&&x.end>t).map(x=>(day(x.end)-day(x.start))/DAY);
 const avg=stays.length?Math.round(stays.reduce((a,b)=>a+b,0)/stays.length):0;
 return section('房源建议（未来 30 天）','按已订房间加待处理申请估算','<div class="notice">'+(gap?'建议新增 '+Math.ceil(gap/4)+' 套 4 房公寓（缺口 '+gap+' 间）':'现有房间数量可满足，暂不需新增')+'<br>需求高峰 '+peak+' 间（'+when+'） / 现有 '+state.rooms.length+' 间 · 平均入住 '+(avg||'—')+' 天</div>');
}
function progressPage(){
 setTimeout(()=>{const f=$('#progressForm');if(f)f.onsubmit=async e=>{e.preventDefault();try{
  const rows=await api('/api/progress?name='+encodeURIComponent(f.name_.value.trim()));
  $('#progressResult').innerHTML=rows.length?rows.map(q=>'<div class="item"><h3>'+esc(q.start)+' 至 '+esc(q.end||'长期')+' '+esc(q.room)+'</h3><p>'+(q.ended?badge(q.ended,'blocked'):['入住申请','入住审核','房间分配','办理入住','退宿确认'].map((s,i)=>badge((i<q.done?'✓ ':i===q.done?'● ':'')+s,i<q.done?'free':i===q.done?'confirmed':'')).join(' → '))+'</p></div>').join(''):'<div class="empty-state">未找到，请输入申请时填写的完整姓名</div>';
 }catch(err){toast(err.message)}}});
 return section('申请进度查询','● 当前步骤 · ✓ 已完成','<form id="progressForm"><label class="field">姓名<input name="name_" required></label><button class="btn primary">查询</button></form><div id="progressResult"></div>');
}
