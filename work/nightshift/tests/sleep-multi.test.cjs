const { test } = require('node:test');
const assert = require('node:assert/strict');
const p = require('../app/src/main/assets/model.js');

const friday = '2026-11-20';
const saturday = '2026-11-21';
const sunday = '2026-11-22';
const split = () => ({
  bed: '00:30', wake: '04:30', bedAlert: true, wakeAlert: true,
  extra: [{id: 'late', bed: '22:30', wake: '02:30', bedAlarm: true, wakeAlert: true, wakeAlarm: true}]
});
function blankWeek() {
  const s = p.initial();
  s.sleep = s.sleep.map(() => ({noSleep:true}));
  return s;
}

test('split sleep totals the periods starting on the chosen date, including overnight hours', () => {
  assert.equal(p.sleepTotal(split()), 480);
  assert.equal(p.sleepDuration({bed:'23:42',wake:'00:01'}), 19);
  assert.equal(p.sleepDuration({bed:'10:00',wake:'10:00',fullDay:true}), 1440);
  assert.equal(p.sleepTotal({noSleep:true}), 0);
  assert.equal(p.wakeAfter('22:45', 240), '02:45');
});

test('timeline brings in the previous date’s wake up and respects overrides', () => {
  const s = blankWeek();
  s.sleep[6] = split();
  s.sleepOverrides[friday] = {bed:'21:00',wake:'00:15'};
  const events = p.sleepEvents(s,saturday);
  assert.deepEqual(events.map(e=>[e.time,e.kind,e.date]).sort(), [
    ['00:15','wake',friday],['00:30','bed',saturday],
    ['04:30','wake',saturday],['22:30','bed',saturday]
  ]);
  assert.equal(p.sleepEvents(s,sunday)[0].date, saturday);
  assert.equal(p.sleepEvents(s,sunday)[0].period, 2);
});

test('ordinary notification IDs survive, alarms take priority and every overnight weekly exclusion shifts', () => {
  const s = blankWeek();
  s.sleep[6] = split();
  s.sleepOverrides[saturday] = {bed:'09:00',wake:'12:00',extra:[{id:'replacement',bed:'23:00',wake:'03:00',wakeAlarm:true}]};
  const rules = p.rules(s);
  assert.equal(rules.length,5);
  assert.deepEqual(rules.find(r=>r.id==='bed-6'),{id:'bed-6',title:'Bedtime',body:'Time to settle in for sleep.',time:'00:30',days:[6],excludedDates:[saturday]});
  const recurring = rules.find(r=>r.time==='02:30');
  assert.equal(recurring.alarm,true);
  assert.deepEqual(recurring.days,[0]);
  assert.deepEqual(recurring.excludedDates,[sunday]);
  assert.deepEqual(rules.find(r=>r.time==='22:30').days,[6]);
  assert.equal(rules.find(r=>r.time==='03:00').date,sunday);
  assert.equal(new Set(rules.map(r=>r.id)).size,rules.length);
});

test('overlap checks allow touching periods and reject overlaps on either side of midnight', () => {
  const s = blankWeek();
  s.sleep[6] = split();
  s.sleep[0] = {bed:'02:30',wake:'06:30'};
  assert.equal(p.sleepConflict(s, {days:[6]}),'');
  s.sleepOverrides[sunday] = {bed:'02:00',wake:'06:00'};
  assert.ok(p.sleepConflict(s,{days:[6]}));
  assert.ok(p.sleepConflict(s,{date:sunday}));
  s.sleepOverrides[sunday] = {noSleep:true};
  s.sleep[6].extra[0].bed = '04:15';
  assert.ok(p.sleepConflict(s,{days:[6]}));
});
test('legacy adjacent overlaps permit alarm-only edits without accepting new conflicts', () => {
  const old = p.initial();
  old.sleep[6] = {bed:'01:00',wake:'08:00'};
  const s = structuredClone(old);
  s.sleep[6].bedAlarm = true;
  assert.equal(p.sleepConflict(s,{days:[6]},old),'');
  s.sleep[6].extra = [{id:'second',bed:'06:00',wake:'09:00'}];
  assert.ok(p.sleepConflict(s,{days:[6]},old));
});

test('previously enabled bedtime alarms become a single chime while wake alarms keep ringing', () => {
  const s=blankWeek();
  s.sleep[6]=split();
  s.sleepOverrides[friday]={bed:'21:30',wake:'01:30',bedAlarm:true,bedAlert:true,wakeAlarm:true};
  const rules=p.rules(s);
  const bedtime=rules.filter(r=>r.id.startsWith('bed-'));
  assert.equal(bedtime.length,3);
  assert.ok(bedtime.every(r=>!r.alarm));
  assert.ok(rules.find(r=>r.id==='wake-'+friday).alarm);
  assert.ok(rules.find(r=>r.id==='wake-6-late').alarm);
  assert.ok(p.sleepEvents(s,friday).some(e=>e.kind==='bed' && e.chime && !e.alarm));
  s.sleepOverrides[friday]={bed:'21:30',wake:'01:30',bedAlarm:false,bedAlert:false};
  assert.ok(!p.rules(s).some(r=>r.id==='bed-'+friday));
});
