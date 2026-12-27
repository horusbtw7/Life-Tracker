const test = require('node:test');
const assert = require('node:assert/strict');
const {countdown,expires} = require('../app/src/main/assets/subscriptions.js');

const item = {start:'2028-01-31', startTime:'19:45', duration:1, unit:'month'};

test('monthly purchase keeps its wall-clock time at the leap-year month end', () => {
  assert.equal(expires(item),'2028-02-29');
  assert.equal(countdown(item,'2028-02-28T16:45'),'1 day 3 hours left');
  assert.equal(countdown(item,'2028-02-29T19:44'),'Less than 1 hour left');
  assert.equal(countdown(item,'2028-02-29T19:45'),'Expired now');
  assert.equal(countdown(item,'2028-03-01T21:45'),'Expired 1 day 2 hours ago');
  assert.equal(countdown(item,'2028-01-30T17:45'),'Starts in 1 day 2 hours');
});

test('legacy subscriptions keep their civil-day countdown', () => {
  const old = {...item}; delete old.startTime;
  assert.equal(countdown(old,'2028-02-28T23:50'),'1 day left');
  assert.equal(countdown(old,'2028-02-29T08:00'),'Expired today');
});
