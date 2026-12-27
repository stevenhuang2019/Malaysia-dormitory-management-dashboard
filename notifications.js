'use strict';
const {settings}=require('./operations');
function readiness(env=process.env){return {email:!!(env.RESEND_API_KEY&&env.MAIL_FROM)};}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function subjectOf(kind){return kind==='digest'?'马来西亚 B&E 住宿日报':kind==='alert'?'马来西亚 B&E 住宿预警':'马来西亚 B&E 住宿看板 · 测试邮件';}
function htmlOf(subject,text){
 return '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',\'PingFang SC\',\'Microsoft YaHei\',sans-serif;font-size:14px;line-height:1.7;color:#14212b">'+
  '<h2 style="font-size:17px;margin:0 0 10px">'+esc(subject)+'</h2>'+
  '<pre style="font-family:inherit;white-space:pre-wrap;margin:0;padding:12px 14px;background:#f2f7fa;border:1px solid #d6e4ec;border-radius:8px">'+esc(text)+'</pre>'+
  '<p style="font-size:12px;color:#6b8294;margin:12px 0 0">此邮件由马来西亚 B&amp;E 住宿管理看板自动发送。</p></div>';
}
async function send(job,state,env=process.env,fetcher=fetch){
 if(job.channel!=='email')throw Error('不支持的通知渠道');
 const cfg=settings(state),to=cfg.recipients.split(/[,;，；\s]+/).filter(Boolean);
 if(!to.length)throw Error('未填写邮件收件人');
 const subject=subjectOf(job.kind);
 const response=await fetcher('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM,to,subject,text:job.text,html:htmlOf(subject,job.text)})});
 if(!response.ok)throw Error('服务返回 HTTP '+response.status);
}
module.exports={readiness,send,htmlOf,subjectOf};
