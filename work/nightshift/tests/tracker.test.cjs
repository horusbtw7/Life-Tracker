const test=require('node:test');
const assert=require('node:assert/strict');
const {recent,suggestedRatings}=require('../app/src/main/assets/tracker.js');
const now=Date.parse('2026-12-21T02:00:00Z'), hour=3600000;
const row=(id,h)=>({id,finished:now-h*hour});
const match={...row('a',2),map:'dust2',score:'13 / 9',kills:'25',deaths:'17',assists:'3'};
const sample='Fri 18 Dec 03:12 W 13 : 9 Unranked 1.60 25 / 17 / 3 1.47 113.8 Dust 2';
test('rolling windows include boundary and exclude earlier, invalid, duplicate and future matches',()=>{
 const list=[row('old',72.00001),row('two',72),row('one',24),row('two',75),row('last',0),row('one',25),row('invalid',NaN),row('future',-1),row('older',24.00001),null];
 assert.deepEqual(recent(list,24,now).map(m=>m.id),['last','one']);
 assert.deepEqual(recent(list,72,now).map(m=>m.id),['last','one','older','two']);
 assert.equal(list[0].id,'old');
 assert.deepEqual(recent(undefined,24,now),[]);
});
test('a busy player can show all games, which age out even offline',()=>{
 const list=Array.from({length:36},(_,i)=>row('m'+i,i/2));
 assert.equal(recent(list,24,now).length,36);
 assert.equal(recent(list,24,now+25*hour).length,0);
 assert.equal(recent(list,72,now+73*hour).length,0);
});
test('pasted history binds the rating preceding K/D/A and requires matching score and map',()=>{
 const other={...match,id:'b',map:'ancient'};
 const text=sample+'\n'+sample.replace('Dust 2','Ancient').replace('1.60','0,98').replace('13 : 9','9:13').replaceAll(' ','\n');
 assert.deepEqual(suggestedRatings(text,[match,other],now),[{id:'a',rating:'1.60'},{id:'b',rating:'0.98'}]);
 for(const s of [sample.replace('Dust 2','Nuke'),sample.replace('13 : 9','13 : 7'),sample.replace('25 /','21 /'),sample+' '+sample]){
  assert.deepEqual(suggestedRatings(s,[match],now),[]);
 }
});
test('ambiguous, old and already rated matches stay untouched',()=>{
 for(const rows of [[match,{...match,id:'b'}],[{...match,rating:'1.01'}],[{...match,enteredRating:'1.31'}],[{...match,finished:now-73*hour}]]){
  assert.deepEqual(suggestedRatings(sample,rows,now),[]);
 }
});
