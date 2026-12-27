'use strict';
/* 应用外壳：按当前页面渲染内容并绑定页面级表单 */
function render(){
 if(!state)return;
 document.body.classList.remove('logged-out');
 $('#nav').innerHTML=navItems.filter(([p])=>state.role!=='staff'||['overview','calendar','request','progress'].includes(p)).map(([p,l])=>'<button class="nav-btn '+(page===p?'active':'')+'" data-act="go" data-id="'+p+'">'+icon(p)+'<span>'+l+'</span>'+(p==='alerts'&&state.summary.overdue?'<i class="nav-alert"></i>':'')+'</button>').join('');
 if(state.role==='staff'&&!['overview','calendar','request','progress'].includes(page))page='overview';
 syncTitle();
 const rc=$('#roleChip');if(rc){rc.textContent=state.role==='admin'?'管理员':'员工视图';rc.hidden=!state.role;}
 if(page==='request'){page='overview';render();requestForm();$('#title').textContent='申请住宿';return;}
 const pages={progress:progressPage,overview,calendar:calendarPage,requests,bookings,resources,queue:queuePage,alerts:alertsPage,reports:reportsPage,transfer:transferPage,notifications:notificationsPage};
 const oldScroll=$('.chart-scroll')?.scrollLeft||0;
 $('#content').innerHTML=(pages[page]||overview)();
 const newScroll=$('.chart-scroll');if(newScroll)newScroll.scrollLeft=oldScroll;
 const cd=$('#calDate');if(cd)cd.onchange=()=>{if(cd.value){calendarStart=cd.value;render()}};
 const nf=$('#notifyForm');if(nf)nf.onsubmit=async e=>{e.preventDefault();const p=Object.fromEntries(new FormData(nf));p.emailEnabled=!!p.emailEnabled;try{await action('settings',p)}catch(err){toast(err.message,'error')}};
 if(page==='overview')scheduleOverviewAuto();else stopOverviewAuto();
}
