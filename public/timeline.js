(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.TimelineData=api;
})(globalThis,function(){
 'use strict';
 const kinds=['checked','confirmed','free','blocked'];
 function groupRuns(statuses){
  const runs=[];
  statuses.forEach((status,index)=>{
   const last=runs[runs.length-1];
   const key=status.kind+'|'+(status.booking?.id||'');
   if(last&&last.key===key){last.length++;return;}
   runs.push({key,start:index,length:1,status});
  });
  return runs;
 }
 function dailyTotals(rows,days){
  return Array.from({length:days},(_,i)=>{
   const counts={checked:0,confirmed:0,free:0,blocked:0};
   for(const row of rows)if(kinds.includes(row[i]?.kind))counts[row[i].kind]++;
   return counts;
  });
 }
 return {kinds,groupRuns,dailyTotals};
});
