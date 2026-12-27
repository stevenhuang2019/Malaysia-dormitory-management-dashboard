'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {groupRuns,dailyTotals}=require('./public/timeline');
test('连续房态合并，人员变更时分开',()=>{
 const checked=id=>({kind:'checked',booking:{id}});
 const runs=groupRuns([checked('a'),checked('a'),checked('b'),{kind:'free'},{kind:'free'}]);
 assert.deepEqual(runs.map(({start,length})=>[start,length]),[[0,2],[2,1],[3,2]]);
 assert.deepEqual(groupRuns([]),[]);
});
test('按日汇总四类房态，空资源返回零',()=>{
 assert.deepEqual(dailyTotals([[{kind:'checked'},{kind:'free'}],[{kind:'confirmed'},{kind:'blocked'}]],2),[
  {checked:1,confirmed:1,free:0,blocked:0},{checked:0,confirmed:0,free:1,blocked:1}
 ]);
 assert.deepEqual(dailyTotals([],1),[{checked:0,confirmed:0,free:0,blocked:0}]);
});
