const test=require('node:test');
const assert=require('node:assert/strict');
const Planner=require('../app/src/main/assets/model.js');
const Prefs=require('../app/src/main/assets/horus-prefs.js');
const Workout=require('../app/src/main/assets/workout.js');

test('hidden tabs and activity persist independently of full order and old planner state',()=>{
  const map=new Map([['nightshift.planner.v1','unchanged']]);
  const storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
  const order=Prefs.saveNavOrder(['medicine','tasks','workout'],storage);
  assert.deepEqual(Prefs.loadDisplay(storage),{hidden:[],startWith:''});
  Prefs.saveDisplay({hidden:['youtube','cs2','youtube','unknown'],startWith:'block:a'},storage);
  const display=Prefs.loadDisplay(storage);
  assert.deepEqual(display,{hidden:['cs2','youtube'],startWith:'block:a'});
  Prefs.saveDisplay({...display,hidden:[]},storage);
  assert.deepEqual(Prefs.loadNavOrder(storage),order);
  assert.equal(Prefs.loadDisplay(storage).startWith,'block:a');
  assert.equal(map.get('nightshift.planner.v1'),'unchanged');
  Prefs.saveDisplay({hidden:Prefs.DEFAULT_TABS},storage);
  assert.deepEqual(Prefs.loadDisplay(storage).hidden,[]);
  for(const key of map.keys())map.set(key,'bad json');
  assert.deepEqual(Prefs.loadDisplay(storage),{hidden:[],startWith:''});
});

test('Wake up leads after sleep shifts across midnight, with no changes to rules or records',()=>{
  const state=Planner.initial(),date='2027-01-02';
  state.blocks=[{id:'lunch',title:'Lunch',time:'12:00',days:[6],alert:true}];
  for(const [bed,wake,expected] of [
    ['06:00','16:00',['wake','bed','block']],
    ['23:00','15:00',['wake','bed','block']],
    ['23:30','08:00',['wake','block','bed']]
  ]){
    state.sleep=state.sleep.map(()=>({bed,wake,wakeAlarm:true,bedAlert:true}));
    const before=Planner.rules(state), original=JSON.stringify(state);
    const rows=Planner.timelineWindow(date,'00:00',day=>[
      ...Planner.sleepEvents(state,day),{...state.blocks[0],kind:'block'}
    ].sort((a,b)=>a.time.localeCompare(b.time)));
    const rotated=Planner.rotateTimeline(rows,'wake');
    assert.deepEqual(rotated.map(e=>e.kind),expected);
    assert.equal(rotated[0].time,wake);
    assert.equal(rotated[0].date,bed>wake?'2027-01-01':date);
    assert.ok(rotated.every(e=>e.on===date));
    assert.deepEqual(Planner.rules(state),before);
    assert.equal(JSON.stringify(state),original);
  }
});

test('a non-midnight boundary retains both dates, linked doses, completed rows, ties and anytime',()=>{
  const events=day=>[
    {kind:'block',id:'override',seriesId:'run',time:'01:00',doses:[{taken:true}]},
    {kind:'task',id:'a',time:'08:00'},
    {kind:'wake',period:1,time:'08:00'},
    {kind:'workout',id:'a',time:'19:00',done:[day]},
    {kind:'bed',time:'23:30'},
    {kind:'workout',id:'untimed',time:''}
  ];
  const rows=Planner.timelineWindow('2026-12-31','18:00',events,'2027-01-01');
  const original=JSON.stringify(rows);
  const rotated=Planner.rotateTimeline(rows,'wake');
  assert.deepEqual(rotated.map(e=>e.kind),['wake','task','workout','bed','block','workout']);
  assert.deepEqual(rotated.map(e=>e.on.slice(-5)),['01-01','01-01','12-31','12-31','01-01','01-01']);
  assert.equal(rotated.length,rows.length);
  assert.ok(rows.every(e=>rotated.includes(e)));
  assert.equal(Planner.rotateTimeline(rows,'block:run')[0].id,'override');
  assert.equal(Planner.rotateTimeline(rows,'workout:a')[0].kind,'workout');
  assert.equal(Planner.rotateTimeline(rows,'task:a')[0].kind,'task');
  assert.equal(JSON.stringify(rows),original);
});

test('split sleep prioritizes the main wake, missing activities use Automatic',()=>{
  const split=[{kind:'wake',period:2,time:'06:00'},{kind:'bed',period:1,time:'11:00'},{kind:'wake',period:1,time:'17:00'}];
  assert.deepEqual(Planner.rotateTimeline(split,'wake').map(e=>e.time),['17:00','06:00','11:00']);
  for(const choice of ['',undefined,'block:removed','medicine:deleted'])assert.equal(Planner.rotateTimeline(split,choice),split);
  assert.deepEqual(Planner.rotateTimeline([],'wake'),[]);
});

test('v18 goal parsing is conservative and stepper limits reject invalid direct entry',()=>{
  assert.deepEqual(Workout.parseTarget(),{sets:3,reps:10,detail:'',custom:false});
  for(const text of ['4 × 12 · 10 kg','4x12 · 10 kg','4 X 12 · 10 kg']){
    assert.deepEqual(Workout.parseTarget(text),{sets:4,reps:12,detail:'10 kg',custom:false});
  }
  for(const text of ['','3 x 20 sec','10/8/6','12, 10, 8','3x10-12','100 × 3','2 × 1000','0 × 10']){
    assert.ok(Workout.parseTarget(text).custom,text);
  }
  for(const value of ['0','-1','3.5','1e1','',' ','100'])assert.equal(Workout.validCount(value,99),false);
  for(const value of ['1','15','99'])assert.equal(Workout.validCount(value,99),true);
});
