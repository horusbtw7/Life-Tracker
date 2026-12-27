const {test} = require('node:test');
const assert = require('node:assert/strict');
const M = require('../app/src/main/assets/medicine.js');

const monday = '2026-11-23';
const tuesday = '2026-11-24';
const sample = () => ({
  blocks: [], medicines: [{id:'m1', name:'Test entry', days:[1,2], remind:true,
    doses:[{id:'d1',time:'09:10',pills:'0.5',takenDates:[]},{id:'d2',time:'18:30',pills:'2',takenDates:[]}]}]
});

test('fresh and older installs have no medicine schedule', () => {
  assert.deepEqual(M.timeline({},monday),[]);
  assert.deepEqual(M.rules({}),[]);
  assert.match(M.renderPage({},monday),/Add medicine/);
});

test('dose times and amounts are distinct, honor weekdays and reach native alarms', () => {
  const s = sample();
  assert.deepEqual(M.timeline(s,'2026-11-22'),[]);
  assert.deepEqual(M.timeline(s,monday).map(e=>[e.id,e.time,e.detail,e.edit]),
    [['d1','09:10','0.5 pills','medicine'], ['d2','18:30','2 pills','medicine']]);
  assert.deepEqual(M.rules(s),[
    {id:'medicine-d1', title:'Test entry', body:'Scheduled dose · 0.5 pills', time:'09:10',days:[1,2],excludedDates:[]},
    {id:'medicine-d2', title:'Test entry', body:'Scheduled dose · 2 pills', time:'18:30',days:[1,2],excludedDates:[]}
  ]);
  s.medicines[0].remind = false;
  assert.deepEqual(M.rules(s),[]);
  assert.equal(M.timeline(s,tuesday).length,2);
});

test('marking one dose is date-specific, idempotent, immutable and reversible', () => {
  const original = sample();
  const updated = M.setTaken(original,'d1',monday,true);
  assert.equal(M.setTaken(updated,'d1',monday,true),updated);
  assert.equal(M.setTaken(updated,'d1','2026-11-22',true),updated);
  assert.match(M.timeline(updated,monday)[0].detail,/Taken/);
  assert.doesNotMatch(M.timeline(updated,tuesday)[0].detail,/Taken/);
  assert.deepEqual(M.rules(updated).map(x=>x.excludedDates),[[monday],[]]);
  assert.deepEqual(M.rules(original)[0].excludedDates,[]);
  assert.deepEqual(M.setTaken(updated,'d1',monday,false),original);
});

test('amounts accept positive decimals and fractions, reject malformed input', () => {
  for(const [raw,normalized] of [['.5','0.5'],['0,25','0.25'],['1/2','1/2'],[' 1 ','1'],['1.5','1.5']]) {
    assert.equal(M.amount(raw),normalized);
  }
  for(const raw of ['', '0', '-1','0/3','1/0','1e8','1 per day','<b>2</b>']) assert.equal(M.amount(raw),null);
});

test('visible medicine labels and control attributes safely encode names', () => {
  const s = sample();
  s.medicines[0].name='<img src=x onerror=oops>';
  const html = M.renderPage(s,monday);
  assert.doesNotMatch(html,/<img/);
  assert.match(html,/&lt;img/);
});

test('anchored every-three-days schedule crosses month ends and a leap day', () => {
  const s = sample();
  const m = s.medicines[0];
  delete m.days;
  Object.assign(m,{intervalDays:3,startDate:'2028-02-26',endDate:'2028-03-03'});
  for(const date of ['2028-02-23','2028-02-27','2028-03-02','2028-03-06']) {
    assert.deepEqual(M.timeline(s,date),[]);
    assert.equal(M.setTaken(s,'d1',date,true),s);
  }
  for(const date of ['2028-02-26','2028-02-29','2028-03-03']) assert.equal(M.timeline(s,date).length,2);
  const marked = M.setTaken(s,'d1','2028-02-29',true);
  assert.deepEqual(M.rules(marked)[0],{id:'medicine-d1',title:'Test entry',body:'Scheduled dose · 0.5 pills',
    time:'09:10',intervalDays:3,startDate:m.startDate,endDate:m.endDate,excludedDates:['2028-02-29']});
});

test('anchored weekly multiples and bounded weekdays honor the same inclusive date limits', () => {
  const s = sample();
  Object.assign(s.medicines[0],{intervalDays:14,startDate:'2027-03-07',endDate:'2027-03-21'});
  assert.deepEqual(['2027-03-07','2027-03-14','2027-03-21','2027-04-04'].map(d=>M.timeline(s,d).length),[2,0,2,0]);
  delete s.medicines[0].intervalDays;
  assert.deepEqual(['2027-03-02','2027-03-08','2027-03-21','2027-03-22'].map(d=>M.timeline(s,d).length),[0,2,0,0]);
  assert.deepEqual(M.rules(s)[0].days,[1,2]);
  assert.equal(M.rules(s)[0].endDate,'2027-03-21');
});

test('legacy dates migrate to measured history and past readings survive dose edits', () => {
  const state = sample();
  const med = state.medicines[0];
  med.initialPills = '3';
  med.doses[0].takenDates = [monday];
  assert.equal(M.remaining(med),2.5);
  const current = M.setTaken(state,'d2',tuesday,true).medicines[0];
  assert.equal(M.remaining(current),0.5);
  const edited = {...current,doses:[{...current.doses[0],pills:'1/4'}]};
  assert.deepEqual(M.history(edited).map(e=>e.pills),['0.5','2']);
  assert.equal(M.remaining(edited),0.5);
});

test('completed stock archives, suppresses future doses and can be restored by undo', () => {
  const state = sample();
  state.medicines[0].initialPills = '1/2';
  const done = M.setTaken(state,'d1',monday,true);
  assert.equal(M.archived(done.medicines[0],monday),true);
  assert.deepEqual(M.rules(done),[]);
  assert.deepEqual(M.timeline(done,tuesday),[]);
  assert.equal(M.timeline(done,monday).length,1);
  assert.equal(M.renderPage(done,monday).includes('Finished medicines'),true);
  assert.deepEqual(M.setTaken(done,'d1',monday,false),state);
});

test('untimed doses can be recorded without native alarms', () => {
  const state = sample();
  state.medicines[0].doses[0].time = '';
  assert.equal(M.timeline(state,monday)[0].time,'');
  assert.equal(M.rules(state).length,1);
  assert.equal(M.history(M.setTaken(state,'d1',monday,true).medicines[0])[0].time,'');
  assert.match(M.renderPage(state,monday),/Anytime/);
});

test('annual heatmap starts on Monday, includes leap day and uses recorded amounts', () => {
  const state = sample();
  state.medicines[0].doses[0].takenDates=['2028-02-29'];
  const list = M.renderPage(state,'2028-01-01');
  assert.doesNotMatch(list,/data-med-action="history-day"/);
  assert.match(list,/data-med-action="detail"/);
  const html = M.heatmap(state.medicines[0],'2028-01-01');
  assert.equal((html.match(/data-med-action="history-day"/g)||[]).length,366);
  assert.match(html,/level-1" style="grid-row:3;grid-column:10" data-med-action="history-day" data-med-date="2028-02-29"/);
  assert.match(html,/>Mon<.*>Tue<.*>Wed<.*>Thu<.*>Fri<.*>Sat<.*>Sun</);
});

test('end date and manually finished courses preserve history below active medicines', () => {
  const med = sample().medicines[0];
  const state={medicines:[{...med,id:'z',name:'Finished A',finishedOn:monday},{...med,id:'x',name:'Active B'},
    {...med,id:'y',name:'Finished C',endDate:monday}]};
  const html=M.renderPage(state,tuesday);
  assert.ok(html.indexOf('Finished medicines')>html.indexOf('Active B'));
  assert.ok(html.indexOf('Finished A')>html.indexOf('Finished medicines'));
  assert.ok(html.indexOf('Finished C')>html.indexOf('Finished medicines'));
});

test('routine attachments follow the series, replacement, skipped day, history and medicine recurrence', () => {
  const s=sample();
  s.blocks=[{id:'meal',title:'Dinner',days:[1,2,3,4,5],time:'18:00',skippedDates:[tuesday,'2026-11-26']},
    {id:'override',seriesId:'meal',date:tuesday,title:'Early dinner',time:'17:30'}];
  const med=s.medicines[0];
  med.doses=[{id:'d',pills:'1/2',time:'',attach:'block:meal'}];
  assert.equal(M.timeline(s,monday)[0].parentKey,'block:meal');
  assert.equal(M.timeline(s,tuesday)[0].parentKey,'block:override');
  const marked=M.setTaken(s,'d',tuesday,true);
  assert.equal(M.history(marked.medicines[0])[0].time,'17:30');
  assert.ok(!M.rules(marked).some(r=>r.date===tuesday));
  assert.deepEqual(M.rules(s).filter(r=>r.date).map(r=>[r.date,r.time]),[[tuesday,'17:30']]);
  med.days=[0,1,2,3,4,5,6];
  assert.deepEqual(M.timeline(s,'2026-11-26'),[]);
  assert.deepEqual(M.timeline(s,'2026-11-29'),[]);
  s.blocks=[{id:'once',date:monday,title:'One time',time:'12:30'}];
  med.doses[0].attach='block:once';
  assert.equal(M.rules(s).length,1);
  assert.equal(M.rules(s)[0].date,monday);
  s.blocks=[];
  assert.deepEqual(M.rules(s),[]);
  assert.equal(M.setTaken(s,'d',monday,true),s);
});

test('interval and weekly intersections for linked sleep match displayed times through all overrides', () => {
  const state=require('../app/src/main/assets/model.js').initial();
  state.sleep[0]={bed:'03:00',wake:'07:45'};
  state.sleepOverrides={'2026-11-23':{bed:'23:00',wake:'10:00'},'2026-11-26':{noSleep:true},'2026-12-05':{bed:'03:00',wake:'15:00'}};
  state.medicines=sample().medicines;
  const med=state.medicines[0];
  med.doses=[{id:'d',pills:'2',attach:'wake:1',time:''}];
  med.intervalDays=2;med.startDate='2026-11-20';med.endDate='2027-01-04';
  const native=M.rules(state);
  const occurs=(rule,date)=>rule.date?rule.date===date:
    (!rule.excludedDates.includes(date) && (!rule.startDate || date>=rule.startDate) &&
    (!rule.endDate || date<=rule.endDate) && (rule.intervalDays?
    (Date.parse(date)-Date.parse(rule.startDate))/86400000%rule.intervalDays===0:rule.days.includes(new Date(date).getUTCDay())));
  for(let ordinal=0;ordinal<60;ordinal++){
    const date=new Date(Date.parse('2026-11-15')+ordinal*86400000).toISOString().slice(0,10);
    assert.deepEqual(native.filter(r=>occurs(r,date)).map(r=>r.time),M.timeline(state,date).map(e=>e.time),date);
  }
  assert.equal(M.timeline(state,tuesday)[0].parentKey,'sleep:2026-11-23:wake:1');
  assert.equal(M.timeline(state,tuesday)[0].time,'10:00');
  med.doses[0].attach='bed:2';
  state.sleepOverrides[tuesday]={bed:'01:00',wake:'06:00',extra:[{bed:'14:00',wake:'15:00'}]};
  assert.equal(M.timeline(state,tuesday)[0].parentKey,'sleep:2026-11-24:bed:2');
  assert.deepEqual(M.rules(state).map(r=>[r.date,r.time]),[[tuesday,'14:00']]);
});
test('Medicine list shows the current jar count after taking and undoing a dose', () => {
  const state = sample();
  assert.doesNotMatch(M.renderPage(state,monday), /left in jar/);
  state.medicines[0].initialPills = '3';
  assert.match(M.renderPage(state,monday), /3 pills left in jar/);
  const taken = M.setTaken(state,'d1',monday,true);
  assert.match(M.renderPage(taken,monday), /2\.5 pills left in jar/);
  assert.match(M.renderPage(M.setTaken(taken,'d1',monday,false),monday), /3 pills left in jar/);
});
