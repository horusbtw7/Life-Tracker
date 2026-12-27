/* Calendar arithmetic uses UTC midnight as a civil date, independent of DST. */
const Planner = (() => {
  const dayMs = 86_400_000;

  function initial() {
    return {
      sleep: Array.from({length: 7}, () => ({
        bed: '23:00', wake: '07:00', bedAlert: false, wakeAlert: false
      })),
      sleepOverrides: {},
      blocks: [],
      tasks: []
    };
  }

  function civil(dateString) {
    return new Date(dateString + 'T00:00:00Z');
  }

  function monthIndex(date) {
    return date.getUTCFullYear() * 12 + date.getUTCMonth();
  }

  function inMonth(index, day) {
    const year = Math.floor(index / 12);
    const month = index % 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(day, lastDay)));
  }

  function complete(task, today) {
    if (task.unit === 'none' || !task.unit) return {...task, done: true};
    const anchor = civil(task.anchor || task.date || today);
    const cutoff = Math.max(civil(task.date || today), civil(today));
    const interval = Math.max(1, Math.trunc(Number(task.interval)) || 1);
    let next;
    if (task.unit === 'month') {
      const start = monthIndex(anchor);
      const elapsed = monthIndex(new Date(cutoff)) - start;
      const index = start + Math.max(0, Math.floor(elapsed / interval)) * interval;
      next = inMonth(index, anchor.getUTCDate());
      if (next.getTime() <= cutoff) next = inMonth(index + interval, anchor.getUTCDate());
    } else {
      const period = interval * (task.unit === 'week' ? 7 : 1) * dayMs;
      const count = Math.max(1, Math.floor((cutoff - anchor.getTime()) / period) + 1);
      next = new Date(anchor.getTime() + count * period);
    }
    return {...task, anchor: task.anchor || task.date || today, date: next.toISOString().slice(0, 10), done: false};
  }

  function sleepFor(state, date) {
    return state.sleepOverrides?.[date] || state.sleep[civil(date).getUTCDay()];
  }

  function moveDate(date, days) {
    return new Date(civil(date).getTime() + days * dayMs).toISOString().slice(0, 10);
  }

  function sleepPeriods(night) {
    if (!night || night.noSleep) return [];
    const {extra, ...first} = night;
    return [first, ...(extra || [])].map(period => {
      if (!('bedAlarm' in period)) return period;
      const {bedAlarm, ...current} = period;
      return {...current, bedAlert: !!(bedAlarm || current.bedAlert)};
    });
  }

  function minutes(time) {
    const [hour, minute] = time.split(':').map(Number);
    return hour * 60 + minute;
  }

  function wakeAfter(bed, duration) {
    const end = (minutes(bed) + duration) % 1440;
    return [Math.floor(end / 60), end % 60].map(n => String(n).padStart(2, '0')).join(':');
  }

  function sleepDuration(period) {
    if (!period.bed || !period.wake) return 0;
    if (period.fullDay && period.bed === period.wake) return 1440;
    return (minutes(period.wake) - minutes(period.bed) + 1440) % 1440;
  }

  function sleepTotal(night) {
    return sleepPeriods(night).reduce((sum, period) => sum + sleepDuration(period), 0);
  }

  function sleepEvents(state, date) {
    const events = [];
    for (const startDate of [moveDate(date,-1), date]) {
      const periods = sleepPeriods(sleepFor(state,startDate));
      periods.forEach((p,i) => {
        const meta = {date:startDate, period:i+1, count:periods.length};
        if (startDate === date) events.push({...meta, kind:'bed', time:p.bed, chime:!!p.bedAlert});
        const wakeDay = p.wake <= p.bed ? moveDate(startDate,1) : startDate;
        if (wakeDay === date) events.push({...meta, kind:'wake', time:p.wake, alarm:!!p.wakeAlarm});
      });
    }
    return events;
  }

  function sleepConflict(state, {date, days = []}, original) {
    function ranges(nights) {
      const ordered = [];
      nights.forEach((night,i) => {
        sleepPeriods(night).forEach(p => {
          const start = (i-1)*1440 + minutes(p.bed);
          ordered.push({start, end:start+sleepDuration(p), day:i});
        });
      });
      return ordered;
    }
    function conflict(nights, oldNights, label) {
      const ordered = ranges(nights);
      const previous = ranges(oldNights);
      for (const period of ordered.filter(p=>p.day===1)) {
        for (const other of ordered) {
          if (period===other || other.start>=period.end || period.start>=other.end) continue;
          // V1 allowed adjacent dates to overlap. Keep existing reminders editable.
          const sameRange = (a,b) => a.start===b.start && a.end===b.end;
          if (previous.some(a=>sameRange(a,period) && previous.some(b=>a!==b && sameRange(b,other)))) continue;
          if (other.day === 1) return 'Two sleep periods overlap on '+label+'. Adjust their times.';
          return 'Sleep on '+label+' overlaps a period starting the '+(other.day===0?'previous':'following')+' day.';
        }
      }
      return '';
    }
    function atDate(d) {
      const nights = s => s ? [-1,0,1].map(n=>sleepFor(s,moveDate(d,n))) : [];
      return conflict(nights(state), nights(original), d);
    }
    if (date) return atDate(date);
    const names = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    for (const d of days) {
      const nights = s => s ? [s.sleep[(d+6)%7],s.sleep[d],s.sleep[(d+1)%7]] : [];
      const error = conflict(nights(state), nights(original), names[d]);
      if (error) return error;
    }
    const affected = new Set();
    for (const override of Object.keys(state.sleepOverrides || {})) {
      for (const d of [moveDate(override,-1), moveDate(override,1)]) {
        if (days.includes(civil(d).getUTCDay()) && !state.sleepOverrides[d]) affected.add(d);
      }
    }
    for (const d of affected) {
      const error = atDate(d);
      if (error) return error;
    }
    return '';
  }

  function rules(state) {
    const result = [];
    const overrides = Object.entries(state.sleepOverrides || {});
    const skippedNights = Array.from({length:7}, () => []);
    function periodRules(night, day, date) {
      for (const p of sleepPeriods(night)) {
        for (const end of ['bed','wake']) {
          const alarm = end === 'wake' && !!p.wakeAlarm;
          if (!p[end+'Alert'] && !alarm) continue;
          const wake = end === 'wake';
          const offset = wake && p.wake <= p.bed ? 1 : 0;
          const when = date ? {date:moveDate(date,offset)} :
            {days:[(day+offset)%7], excludedDates:skippedNights[day].map(d=>moveDate(d,offset))};
          const id = end+'-'+(date || day)+(p.id ? '-'+p.id : '');
          result.push({id, title:wake?'Wake up':'Bedtime',
            body:wake?'Your scheduled sleep has ended.':'Time to settle in for sleep.',
            time:p[end], ...when, ...(alarm?{alarm:true}:{})});
        }
      }
    }
    for (const [date, night] of overrides) {
      const day = civil(date).getUTCDay();
      skippedNights[day].push(date);
      periodRules(night, day, date);
    }
    state.sleep.forEach((night,day)=>periodRules(night,day,null));
    for (const block of state.blocks) {
      if (block.alert && (block.date || block.days.length)) {
        const when = block.date ? {date:block.date} : {days:block.days, excludedDates:block.skippedDates || []};
        result.push({id:'block-' + block.id, title:block.title, body:'On your schedule now.', time:block.time, ...when});
      }
    }
    for (const task of state.tasks) {
      if (task.alert && !task.done && task.date && task.time) {
        result.push({id:'task-' + task.id, title:task.title, body:'Your task is due.', time:task.time, date:task.date});
      }
    }
    return result;
  }
  function planDate(date,time,start='00:00'){
    return time<start?moveDate(date,-1):date;
  }

  function timelineWindow(date,start,events,untimed=date){
    const next=moveDate(date,1);
    const first=events(date), rows=first.filter(e=>e.time && e.time>=start).map(e=>({...e,on:date}));
    const second=start==='00:00'?[]:events(next);
    if(start!=='00:00') rows.push(...second.filter(e=>e.time && e.time<start).map(e=>({...e,on:next})));
    return rows.concat((untimed===date?first:second).filter(e=>!e.time).map(e=>({...e,on:untimed})));
  }
  function activityKey(event){
    if(event.kind==='wake'||event.kind==='bed')return event.kind;
    return event.kind+':'+(event.seriesId||event.id);
  }

  // Rotate the existing window, keeping every occurrence's original date, links and ID.
  function rotateTimeline(rows,key){
    if(!key)return rows;
    const matches=e=>e.time&&activityKey(e)===key;
    const anchor=rows.find(e=>matches(e)&&e.period===1)||rows.find(matches);
    if(!anchor)return rows;
    const timed=rows.filter(e=>e.time);
    const first=timed.findIndex(e=>e.on===anchor.on&&e.time===anchor.time);
    const cycle=timed.slice(first).concat(timed.slice(0,first));
    // Put the selected row ahead of simultaneous activities, keeping ties together.
    cycle.unshift(...cycle.splice(cycle.indexOf(anchor),1));
    return cycle.concat(rows.filter(e=>!e.time));
  }

  return {planDate,timelineWindow,activityKey,rotateTimeline,initial, complete, rules, sleepFor, sleepPeriods, sleepDuration, sleepTotal, sleepEvents, sleepConflict, wakeAfter};
})();

if (typeof window !== 'undefined') window.Planner = Planner;
if (typeof module !== 'undefined') module.exports = Planner;
