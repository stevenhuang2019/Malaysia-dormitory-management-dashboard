'use strict';
/* 启动、登录 / 退出、SSE 实时连接与断线重试 */
function bootFailed(msg){
 $('#connection').textContent='连接失败';
 const c=$('#content');if(!c)return;
 c.innerHTML='<div class="boot boot-error"><div class="boot-mark" aria-hidden="true">!</div><strong>暂时无法连接服务</strong><small>'+esc(msg||'网络异常')+'</small><button type="button" class="btn primary" data-act="retry">重新连接</button><small class="boot-hint">页面每 5 秒自动重试，服务恢复后会自动进入看板</small></div>';
}
const brandSvg='<svg viewBox="0 0 32 32" fill="none"><path d="M4 15 16 5l12 10v12H4z M11 27V16h10v11 M16 5v7" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
function setConn(text){const c=$('#connection');if(c)c.textContent=text;}
function showLogin(msg,ok){
 stopOverviewAuto();setMobileNav(false);
 if(sse){sse.close();sse=null;}
 state=undefined;clearTimeout(bootTimer);closeModal();
 document.body.classList.add('logged-out');
 const nav=$('#nav');if(nav)nav.innerHTML='';
 const chip=$('#roleChip');if(chip)chip.hidden=true;
 $('#title').textContent='登录';
 $('#content').innerHTML='<div class="login-wrap"><form id="loginForm" class="login-card" autocomplete="on" novalidate>'+
  '<div class="login-brand"><span class="brand-icon" aria-hidden="true">'+brandSvg+'</span><div><strong>马来西亚 B&amp;E 住宿管理看板</strong><small>B&amp;E RESIDENCE MANAGEMENT · MALAYSIA</small></div></div>'+
  '<h2>登录看板</h2><p class="sub">管理员与员工使用同一入口，不同账号看到的功能菜单不同。</p>'+
  (msg?'<div class="notice'+(ok?'':' error')+'" role="alert">'+esc(msg)+'</div>':'')+
  '<label class="field">账号<input name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required placeholder="输入账号，如 admin / staff"></label>'+
  '<label class="field">密码<input name="password" type="password" autocomplete="current-password" required placeholder="请输入密码"></label>'+
  '<button class="btn primary login-btn" type="submit">登录</button>'+
  '<p class="footnote">员工账号可查看总览、房间入住日历、提交住宿申请与进度查询；管理员可使用全部功能。</p></form></div>';
 const f=$('#loginForm');
 f.onsubmit=async e=>{
  e.preventDefault();
  const p=Object.fromEntries(new FormData(f));
  if(!String(p.username||'').trim()||!p.password){toast('请输入账号和密码','error');return;}
  const b=f.querySelector('button[type=submit]');b.disabled=true;b.textContent='正在登录…';
  try{
   state=await api('/api/login',{username:p.username,password:p.password});
   document.body.classList.remove('logged-out');
   setConn('实时连接');render();connectEvents();
  }catch(err){
   showLogin(err.message||'登录失败');
   const nf=$('#loginForm');if(nf){nf.querySelector('[name=username]').value=p.username;nf.querySelector('[name=password]').focus();}
  }
 };
 const u=f.querySelector('[name=username]');if(u)u.focus();
}
function connectEvents(){
 if(sse){sse.close();sse=null;}
 sse=new EventSource('/api/events');
 sse.onopen=()=>{if(!state){refresh();return;}setConn('实时连接');};
 sse.onerror=()=>setConn('连接恢复中');
 sse.addEventListener('update',async()=>{try{state=await api('/api/state');if(!$('#modal').hidden){if(modalLive)modalLive();}else if(page!=='progress')render();}catch(e){if(e.unauthorized)showLogin('登录已过期，请重新登录');else toast('同步失败，正在重试…','error');}});
}
async function refresh(){
 try{state=await api('/api/state');clearTimeout(bootTimer);setConn('实时连接');render();return true;}
 catch(e){
  if(e.unauthorized){showLogin();return false;}
  if(!state)bootFailed(e.message);else toast(e.message,'error');
  clearTimeout(bootTimer);bootTimer=setTimeout(refresh,5000);return false;
 }
}
(async()=>{
 const ok=await refresh();
 if(ok)connectEvents();
})();
