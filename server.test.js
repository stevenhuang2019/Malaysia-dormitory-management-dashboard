'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process');
test('HTTP 导入导出、共享状态与实时事件',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'residence-test-'));
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir};
 delete env.RESEND_API_KEY;delete env.MAIL_FROM;delete env.DATABASE_URL;delete env.REQUIRE_DATABASE;
 const child=spawn(process.execPath,['server.js'],{cwd:__dirname,env,stdio:['ignore','pipe','pipe']});
 let reader;
 try{
  const port=await new Promise((resolve,reject)=>{child.stdout.once('data',d=>resolve(String(d).match(/:(\d+)/)[1]));child.once('error',reject);child.once('exit',code=>reject(Error('服务提前退出 '+code)));});
  const base='http://127.0.0.1:'+port;
  const get=async p=>(await fetch(base+p)).json();
  const post=async(p,v)=>fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v)});
  assert.equal((await get('/api/state')).summary.total,8);
  const stream=await fetch(base+'/api/events');reader=stream.body.getReader();await reader.read();
  const response=await post('/api/action',{type:'apartment',payload:{name:'测试公寓'}});
  assert.equal(response.status,200);assert.match(new TextDecoder().decode((await reader.read()).value),/update/);
  assert.equal((await get('/api/state')).apartments.length,3);
  const template=await (await fetch(base+'/api/export?kind=template')).text();assert.match(template,/住宿开始/);
  assert.equal((await post('/api/import',{csv:template,commit:false})).status,400);
  assert.equal((await fetch(base+'/api/export?kind=report')).status,200);
 }finally{if(reader)await reader.cancel();child.kill();await new Promise(resolve=>child.once('close',resolve));fs.rmSync(dir,{recursive:true,force:true});}
});
test('空台账初始化、重启持久化与备份',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'residence-persist-'));
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir,INITIAL_DATA:'empty'};
 delete env.RESEND_API_KEY;delete env.MAIL_FROM;delete env.DATABASE_URL;delete env.REQUIRE_DATABASE;
 let child;
 async function start(){
  child=spawn(process.execPath,['server.js'],{cwd:__dirname,env,stdio:['ignore','pipe','pipe']});
  return new Promise((resolve,reject)=>{child.stdout.once('data',d=>resolve('http://127.0.0.1:'+String(d).match(/:(\d+)/)[1]));child.once('error',reject);child.once('exit',c=>reject(Error('退出 '+c)));});
 }
 async function stop(){if(child&&child.exitCode===null){const done=new Promise(r=>child.once('close',r));child.kill();await done;}}
 try{
  let base=await start();let s=await (await fetch(base+'/api/state')).json();assert.equal(s.bookings.length,0);
  assert.equal((await fetch(base+'/health')).status,200);
  await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'apartment',payload:{name:'重启测试'}})});
  await stop();base=await start();s=await (await fetch(base+'/api/state')).json();assert.ok(s.apartments.some(a=>a.name==='重启测试'));
  const {execFileSync}=require('node:child_process');
  execFileSync(process.execPath,['scripts/backup.js',path.join(dir,'copies')],{cwd:__dirname,env});
  assert.equal(fs.readdirSync(path.join(dir,'copies')).length,1);
 }finally{await stop();fs.rmSync(dir,{recursive:true,force:true});}
});
