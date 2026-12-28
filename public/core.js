'use strict';
/* 基础工具、全局状态、API 请求、弹窗与表单控件 */
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=86400000, day=s=>Date.parse(s+'T00:00:00Z'), add=(s,n)=>new Date(day(s)+n*DAY).toISOString().slice(0,10);
const today=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const g=t=>p.find(x=>x.type===t).value;return g('year')+'-'+g('month')+'-'+g('day')};
let state, page='overview', calendarStart=today(), calendarDays=14, timelineMode='chart', selectedChartDay=today(), calendarApartment='', modalHandler, modalLive=null, matchTimer, matchVersion=0, overviewTab='timeline', overviewAuto=true, overviewTimer=null, bootTimer=null, lastFocus=null, sse=null;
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
const badge=(label,kind='')=>'<span class="badge '+kind+'">'+esc(label)+'</span>';
const staffActs=['go','new-request','match','screen','calendar-apartment','chart-mode','chart-day','cal-prev','cal-next','cal-today','cal-days','overview-tab','overview-auto','room-card','room-calendar','layout-view','layout-edit','retry','checkout-board','checkout-apply'];
const btn=(label,act,id='',cls='')=>state?.role==='staff'&&!staffActs.includes(act)?'':'<button class="btn '+cls+'" data-act="'+act+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
const section=(title,sub,body,extra='')=>'<section class="panel"><div class="panel-head"><div><h2>'+title+'</h2><p class="sub">'+sub+'</p></div>'+extra+'</div>'+body+'</section>';
function toast(msg,type){const el=$('#toast');el.textContent=msg;el.dataset.type=type||'ok';el.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,type==='error'?5000:3500)}
async function api(path,data){
 let r;try{r=await fetch(path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});}catch(e){throw Error('网络连接失败，请检查网络后重试');}
 let v;try{v=await r.json();}catch(e){const err=Error(r.status===502||r.status===503?'服务正在启动，请稍候重试':'服务暂时不可用（'+r.status+'）');err.status=r.status;throw err;}
 if(r.status===401){const err=Error(v.error||'请先登录');err.unauthorized=true;throw err;}
 if(!r.ok)throw Error(v.error||'操作失败');return v;
}
async function action(type,payload,msg){state=await api('/api/action',{type,payload});closeModal();render();toast(msg||'操作已保存');}
function syncTitle(){const t=$('#title');if(t)t.textContent=page==='request'?'申请住宿':navItems.find(x=>x[0]===page)?.[1]||'住宿总览';}
function setMobileNav(open){const sb=$('#sidebar'),t=$('#navToggle');if(!sb||!t)return;sb.classList.toggle('open',!!open);t.setAttribute('aria-expanded',String(!!open));const l=t.querySelector('.nav-toggle-text'),i=t.querySelector('.nav-toggle-ico');if(l)l.textContent=open?'收起':'菜单';if(i)i.textContent=open?'✕':'☰';}
function navigate(p){setMobileNav(false);closeModal();page=p;if(p==='overview')overviewAuto=true;render();window.scrollTo({top:0,behavior:'smooth'});}
function openModal(title,html,handler,live){
 lastFocus=document.activeElement;
 $('#dialogTitle').textContent=title;$('#dialogBody').innerHTML=html;$('#modal').hidden=false;modalHandler=handler;modalLive=live||null;document.body.classList.add('modal-open');
 requestAnimationFrame(()=>{
  if($('#modal').hidden)return;
  const input=$('#dialogBody input:not([type=hidden]):not([hidden]):not([type=radio]), #dialogBody select, #dialogBody textarea');
  try{(input||$('#closeModal')).focus({preventScroll:true})}catch(e){}
 });
 const f=$('#dialogBody form');if(f)f.onsubmit=async e=>{e.preventDefault();const submit=f.querySelector('[type=submit]');if(submit)submit.disabled=true;try{await handler?.(Object.fromEntries(new FormData(f)))}catch(err){toast(err.message,'error')}finally{if(submit)submit.disabled=false}};
}
function closeModal(){if($('#modal').hidden)return;$('#modal').hidden=true;document.body.classList.remove('modal-open');modalLive=null;matchVersion++;clearTimeout(matchTimer);if(state&&!document.body.classList.contains('logged-out'))syncTitle();if(lastFocus&&lastFocus.isConnected)try{lastFocus.focus({preventScroll:true})}catch(e){}lastFocus=null;}
$('#closeModal').onclick=closeModal;
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal'))closeModal()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeModal();setMobileNav(false);}});
const navToggle=$('#navToggle');if(navToggle)navToggle.addEventListener('click',()=>setMobileNav(!$('#sidebar')?.classList.contains('open')));
const field=(label,name,type='text',value='',required=true,full=false)=>'<label class="field '+(full?'full':'')+'">'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(required?'required':'')+'></label>';
const select=(label,name,opts,full=false,current)=>'<label class="field '+(full?'full':'')+'">'+label+'<select name="'+name+'">'+opts.map(([v,l])=>'<option value="'+esc(v)+'" '+(current!==undefined&&String(v)===String(current)?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
function capacityPicker(current){
 const cur=Number(current)||1;
 return '<div class="field full"><span>床位数（1–6）</span><div class="pill-group" role="radiogroup" aria-label="床位数">'+[1,2,3,4,5,6].map(n=>'<label class="pill"><input type="radio" name="capacity" value="'+n+'" '+(n===cur?'checked':'')+'><span>'+n+' 床</span></label>').join('')+'</div><small class="hint">1 床为单人间；多床房可供多人同住，系统按床位校验冲突与分配。</small></div>';
}
const apartmentOptions=()=>state.apartments.map(a=>[a.id,aptLabel(a)]);
const roomOptions=()=>state.rooms.map(r=>[r.id,r.name+' · '+aptLabel(apt(r.apartmentId))]);
const form=(fields,label='保存')=>'<form><div class="form-grid">'+fields+'</div><div class="form-actions"><button type="submit" class="btn primary">'+label+'</button></div></form>';
