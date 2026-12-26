'use strict';
const {settings}=require('./operations');
function readiness(env=process.env){
 return {email:!!(env.RESEND_API_KEY&&env.MAIL_FROM),wecom:!!env.WECOM_WEBHOOK_URL};
}
async function send(job,state,env=process.env,fetcher=fetch){
 const cfg=settings(state);
 let response;
 if(job.channel==='email'){
  response=await fetcher('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM,to:cfg.recipients.split(/[,;，；\s]+/).filter(Boolean),subject:job.kind==='digest'?'马来西亚住宿日报':'马来西亚住宿预警',text:job.text})});
 }else{
  response=await fetcher(env.WECOM_WEBHOOK_URL,{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({msgtype:'text',text:{content:job.text}})});
 }
 if(!response.ok)throw Error('服务返回 HTTP '+response.status);
 if(job.channel==='wecom'){const result=await response.json();if(result.errcode!==0)throw Error('企微返回错误码 '+String(result.errcode));}
}
module.exports={readiness,send};
