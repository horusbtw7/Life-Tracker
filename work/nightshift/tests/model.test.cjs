const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, '../app/src/main/assets/model.js');
const model = fs.existsSync(file) ? require(file) : {};
const task = (date, unit, interval = 1) => ({id:'t', title:'Laundry', date, anchor:date,
  time:'09:30', unit, interval, done:false, alert:true});

test('a fresh planner has seven independent sleep settings, no invented tasks', () => {
  assert.equal(typeof model.initial, 'function');
  const s = model.initial();
  assert.equal(s.sleep.length, 7);
  s.sleep[0].bed = '22:30';
  assert.equal(s.sleep[1].bed, '23:00');
  assert.deepEqual(s.tasks, []);
});
test('late completion skips missed repeats and preserves a three-day cadence', () => {
  assert.equal(model.complete(task('2026-11-01','day',3),'2026-11-19').date, '2026-11-22');
  assert.equal(model.complete(task('2026-11-01','day',3),'2026-11-20').date, '2026-11-22');
});
test('an early completion advances exactly one occurrence', () => {
  assert.equal(model.complete(task('2026-12-01','week',2),'2026-11-19').date,'2026-12-15');
});
test('month ends clamp then recover the original day including leap years', () => {
  const t = model.complete(task('2028-01-31','month'), '2028-02-01');
  assert.equal(t.date,'2028-02-29');
  assert.equal(model.complete(t, '2028-02-29').date, '2028-03-31');
  assert.equal(model.complete(task('2026-04-30','month',2),'2027-02-28').date, '2027-04-30');
});
test('civil dates stay correct through a DST boundary', () => {
  assert.equal(model.complete(task('2026-03-07','day',3),'2026-03-07').date, '2026-03-10');
});
test('once-only tasks persist until explicitly completed', () => {
  const t = task('2026-11-01','none');
  const result = model.complete(t, '2026-11-19');
  assert.equal(t.done, false);
  assert.equal(result.done, true);
});
test('notification rules match active settings, selected days and overnight wake dates', () => {
  const s = model.initial();
  s.sleep[6] = {bed:'23:30',wake:'07:30',bedAlert:true,wakeAlert:true};
  s.sleep[2] = {bed:'01:00',wake:'08:00',bedAlert:false,wakeAlert:true};
  s.blocks = [{id:'a',title:'Read',time:'21:20',days:[1,4],alert:true}];
  s.tasks = [task('2026-11-20','none'), {...task('2026-11-20','none'), id:'b',done:true}];
  const rules = model.rules(s);
  assert.equal(rules.length,5);
  assert.deepEqual(rules.find(r=>r.time==='07:30').days,[0]);
  assert.deepEqual(rules.find(r=>r.time==='08:00').days,[2]);
  assert.deepEqual(rules.find(r=>r.time==='23:30').days,[6]);
  assert.deepEqual(rules.find(r=>r.time==='21:20').days,[1,4]);
  assert.equal(rules.find(r=>r.title==='Laundry').date,'2026-11-20');
  assert.equal(new Set(rules.map(r=>r.id)).size,5);
});
test('a sleep override suppresses both old weekly reminders for just that night', () => {
  const s = model.initial();
  s.sleep[6] = {bed:'22:30',wake:'06:30',bedAlert:true,wakeAlert:true};
  s.sleepOverrides = {'2026-11-21':{bed:'01:00',wake:'09:00',bedAlert:false,wakeAlert:true}};
  assert.equal(model.sleepFor(s,'2026-11-21').wake,'09:00');
  assert.equal(model.sleepFor(s,'2026-11-28').wake,'06:30');
  const r = model.rules(s);
  assert.deepEqual(r.find(x=>x.time==='22:30').excludedDates,['2026-11-21']);
  assert.deepEqual(r.find(x=>x.time==='06:30').excludedDates,['2026-11-22']);
  assert.equal(r.find(x=>x.time==='09:00').date,'2026-11-21');
  assert.equal(r.length,3);
});
test('date-only routines use a single notification and never repeat by weekday', () => {
  const s = model.initial();
  s.blocks.push({id:'dentist',title:'Dentist',date:'2026-11-20',days:[],time:'12:00',alert:true});
  const [r] = model.rules(s);
  assert.equal(r.date,'2026-11-20');
  assert.equal(r.days,undefined);
});
test('changing one occurrence excludes its old weekly alert', () => {
  const s = model.initial();
  s.blocks.push({id:'a',title:'Walk',days:[5],time:'07:00',alert:true,skippedDates:['2026-11-20']});
  s.blocks.push({id:'b',title:'Walk',date:'2026-11-20',days:[],time:'10:15',alert:true});
  const r = model.rules(s);
  assert.deepEqual(r[0].excludedDates,['2026-11-20']);
  assert.equal(r[1].date,'2026-11-20');
});
