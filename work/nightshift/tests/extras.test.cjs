const test=require('node:test'),assert=require('node:assert/strict');
const Planner=require('../app/src/main/assets/model.js');
const Workout=require('../app/src/main/assets/workout.js');
const Tracker=require('../app/src/main/assets/tracker.js');
test('11 pm moves the active day back before the cutoff, including New Year',()=>{
  assert.equal(Planner.planDate('2027-01-01','22:59','23:00'),'2026-12-31');
  assert.equal(Planner.planDate('2027-01-01','23:00','23:00'),'2027-01-01');
  assert.equal(Planner.planDate('2027-01-01','00:00'),'2027-01-01');
});
test('the schedule crosses midnight exactly once and keeps civil dates',()=>{
  const events=k=>['00:00','09:00','23:00','23:55',''].map(time=>({time,id:k}));
  const rows=Planner.timelineWindow('2028-02-28','23:00',events);
  assert.deepEqual(rows.map(x=>x.time),['23:00','23:55','00:00','09:00','']);
  assert.equal(rows[2].on,'2028-02-29');assert.ok(rows.every(x=>x.on===x.id));
  assert.deepEqual(Planner.timelineWindow('2028-02-28','00:00',events).map(e=>e.time),events().map(e=>e.time));
});
const w={id:'1',title:'Pull',start:'2026-12-21',time:'04:00',alert:true,repeat:'weekly',days:[1,3,5],minutes:30,end:'2027-01-04',skip:['2026-12-23'],done:['2026-12-25'],moves:[]};
test('weekly workouts respect bounds, skipped dates and completed reminders',()=>{
  const state={workouts:[w]};
  for(const d of ['2026-12-18','2026-12-22','2026-12-23','2027-01-06'])assert.equal(Workout.events(state,d).length,0);
  for(const d of ['2026-12-21','2026-12-25','2027-01-04'])assert.equal(Workout.events(state,d).length,1);
  assert.match(Workout.events(state,'2026-12-25')[0].detail,/Done/);
  const rule=Workout.rules(state)[0];
  assert.deepEqual(rule.days,w.days);assert.equal(rule.startDate,w.start);assert.equal(rule.endDate,w.end);
  assert.deepEqual(rule.excludedDates,[...w.skip,...w.done]);
});
test('one-off and 3-day training use the same native reminder cadence',()=>{
  const item={...w,repeat:'interval',interval:3};
  assert.equal(Workout.rules({workouts:[item]})[0].intervalDays,3);
  assert.equal(Workout.due(item,'2026-12-24'),true);
  assert.equal(Workout.due(item,'2026-12-25'),false);
  item.repeat='once';assert.equal(Workout.rules({workouts:[item]})[0].date,item.start);
  assert.equal(Workout.due(item,'2026-12-24'),false);
  assert.equal(Workout.rules({workouts:[{...item,done:[item.start]}]}).length,0);
});
test('FACEIT profile link or nickname only',()=>{
  assert.equal(Tracker.nickname('https://www.faceit.com/en/players/donk666/cs2/history'),'donk666');
  assert.equal(Tracker.nickname('faceit.com/players/donk666?ref=demo'),'donk666');
  assert.equal(Tracker.nickname('  donk666 '),'donk666');
  for(const value of ['faceit.com.invalid/en/players/donk666','https://faceit.com@invalid/players/donk666','https://faceit.com/cs2/room/a','<b>test</b>'])assert.equal(Tracker.nickname(value),'');
});
