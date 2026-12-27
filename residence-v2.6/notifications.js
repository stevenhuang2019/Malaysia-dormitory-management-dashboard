'use strict';
const {settings}=require('./operations');
function readiness(env=process.env){return {email:!!(env.RESEND_API_KEY&&env.MAIL_FROM)};}
async function send(job,state,env=process.env,fetcher=fetch){
 if(job.channel!=='email')throw Error('不支持的通知渠道');
 const cfg=settings(state);
 const response=await fetcher('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM,to:cfg.recipients.split(/[,;，；\s]+/).filter(Boolean),subject:job.kind==='digest'?'马来西亚住宿日报':'马来西亚住宿预警',text:job.text})});
 if(!response.ok)throw Error('服务返回 HTTP '+response.status);
}
module.exports={readiness,send};
