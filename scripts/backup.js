'use strict';
const fs=require('node:fs'),path=require('node:path'),{createStore}=require('../storage');
async function main(){
 const store=createStore();
 try{
  const s=await store.load();
  if(!s||!Array.isArray(s.rooms)||!Array.isArray(s.bookings)||!Array.isArray(s.requests))throw Error('没有可备份的住宿数据');
  const targetDir=process.argv[2]||path.join(__dirname,'..','backups');
  fs.mkdirSync(targetDir,{recursive:true});
  const name='state-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
  const dest=path.join(targetDir,name);
  fs.writeFileSync(dest,JSON.stringify(s,null,2),{flag:'wx'});
  console.log('备份已生成 '+dest);
 }finally{await store.close();}
}
main().catch(e=>{console.error('备份失败，请检查数据服务');process.exitCode=1;});
