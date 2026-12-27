(() => {
  'use strict';
  const orderedDays = [1,2,3,4,5,6,0];
  const dayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const meds = state => state.medicines || [];
  const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const weekday = date => new Date(date + 'T00:00:00Z').getUTCDay();
  const fullDate = new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
  const shortMonth = new Intl.DateTimeFormat(undefined,{month:'short',timeZone:'UTC'});
  const dateLabel = date => fullDate.format(new Date(date+'T12:00:00Z'));
  const pill = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.1 18.9a5 5 0 0 1 0-7.1l6.7-6.7a5 5 0 0 1 7.1 7.1l-6.7 6.7a5 5 0 0 1-7.1 0Z"/><path d="m8.6 8.3 7.1 7.1"/></svg>';
  let api;
  const displayTime = time => time ? (globalThis.window?.formatPlannerTime?.(time) || time) : 'Anytime';
  const yearByMedicine = new Map();
  const dayMs = 86400000;
  const planner = typeof window==='undefined' ? require('./model.js') : window.Planner;

  function shifted(date,days) {
    const d = new Date(Date.parse(date+'T00:00:00Z') + days*dayMs);
    return Number.isFinite(d.getTime()) && d.getUTCFullYear()>=1 && d.getUTCFullYear()<=9999 ? d.toISOString().slice(0,10) : '';
  }

  function resolveDose(state,dose,date) {
    if (!dose.attach) return {time:dose.time || ''};
    if (dose.attach.startsWith('block:')) {
      const id = dose.attach.slice(6);
      const blocks = state.blocks || [];
      const block = blocks.find(b=>b.date===date && (b.id===id || b.seriesId===id)) ||
        blocks.find(b=>b.id===id && !b.date && b.days.includes(weekday(date)) && !b.skippedDates?.includes(date));
      return block ? {time:block.time,parentKey:'block:'+block.id,parentTitle:block.title} : null;
    }
    if (!state.sleep) return null;
    const [kind,slot] = dose.attach.split(':');
    const event = planner.sleepEvents(state,date).find(e=>e.kind===kind && e.period===Number(slot));
    return event ? {time:event.time,parentKey:'sleep:'+event.date+':'+kind+':'+slot,
      parentTitle:(kind==='wake'?'Wake up':'Bedtime')+(event.count>1?' · Period '+slot:'')} : null;
  }

  function attachmentOptions(state,selected) {
    const options = [['','Independent time']];
    const count = Math.max(1,...(state.sleep || []).concat(Object.values(state.sleepOverrides || {})).map(n=>planner.sleepPeriods(n).length));
    for (let i=1;i<=count;i++) {
      for (const [kind,label] of [['bed','Bedtime'],['wake','Wake up']]) {
        options.push([kind+':'+i, label+(count>1?' · Period '+i:'')]);
      }
    }
    const blocks = state.blocks || [];
    for (const b of blocks) {
      if (b.seriesId && blocks.some(s=>s.id===b.seriesId)) continue;
      const when = b.date ? b.date : daysText(b.days);
      options.push(['block:'+b.id,b.title+' · '+when+' · '+displayTime(b.time)]);
    }
    if (selected && !options.some(([value])=>value===selected)) options.push([selected,'Unavailable schedule item']);
    return options.map(([value,label])=>`<option value="${esc(value)}" ${value===(selected || '')?'selected':''}>${esc(label)}</option>`).join('');
  }

  function units(value) {
    const [whole,denominator] = String(value).split('/');
    return Number(whole) / (denominator ? Number(denominator) : 1);
  }

  // Legacy doses store dates only. Snapshot their quantities before an edit can change them.
  function history(med) {
    if (Array.isArray(med.history)) return med.history;
    return med.doses.flatMap(dose => [...new Set(dose.takenDates || [])].map(date =>
      ({date, doseId:dose.id, pills:dose.pills, time:dose.time || ''})));
  }

  function remaining(med) {
    if (med.initialPills == null || med.initialPills === '') return null;
    const used = history(med).reduce((total, entry) => total + units(entry.pills), 0);
    return Math.max(0, Number((units(med.initialPills) - used).toFixed(9)));
  }

  function archived(med,date) {
    return !!med.finishedOn || !!(med.endDate && date > med.endDate) || remaining(med) === 0;
  }

  function amount(value) {
    const raw = String(value ?? '').trim().replace(',', '.');
    if (/^\d+\s*\/\s*\d+$/.test(raw)) {
      const [top,bottom] = raw.split('/').map(Number);
      return Number.isSafeInteger(top) && Number.isSafeInteger(bottom) && top > 0 && bottom > 0 ? top + '/' + bottom : null;
    }
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return null;
    const [whole,fraction = ''] = raw.split('.');
    const normalized = whole.replace(/^0+/, '') || '0';
    const digits = fraction.replace(/0+$/, '');
    return digits ? normalized + '.' + digits : normalized;
  }

  const notePresets = ['During meals','In the morning','At night'];

  function dailyTotal(doses) {
    return Number(doses.reduce((total,dose)=>total+units(dose.pills),0).toFixed(9));
  }

  function quantity(count) {
    return count + (String(count) === '1' || /^1\/\d+$/.test(count) ? ' pill' : ' pills');
  }

  function daysText(days) {
    if (days.length === 7) return 'Every day';
    if (days.length === 5 && [1,2,3,4,5].every(i=>days.includes(i))) return 'Weekdays';
    if (days.length === 2 && [0,6].every(i=>days.includes(i))) return 'Weekends';
    return orderedDays.filter(i=>days.includes(i)).map(i=>dayNames[i].slice(0,3)).join(', ');
  }

  function nextDate(med,date) {
    const first = med.startDate && date < med.startDate ? med.startDate : date;
    if (med.endDate && first > med.endDate) return null;
    const base = Date.parse(first + 'T00:00:00Z');
    let offset;
    if (med.intervalDays) {
      const elapsed = (base - Date.parse(med.startDate + 'T00:00:00Z')) / 86400000;
      offset = (med.intervalDays - elapsed % med.intervalDays) % med.intervalDays;
    } else {
      const firstDay = weekday(first);
      offset = [0,1,2,3,4,5,6].find(n=>med.days.includes((firstDay+n)%7));
    }
    const candidate = new Date(base + offset * 86400000);
    if (!Number.isFinite(candidate.getTime()) || candidate.getUTCFullYear() > 9999) return null;
    const result = candidate.toISOString().slice(0,10);
    return med.endDate && result > med.endDate ? null : result;
  }

  function scheduleSummary(med,date) {
    let repeat;
    if (!med.intervalDays) repeat = daysText(med.days);
    else if (med.intervalDays === 2) repeat = 'Every other day';
    else if (med.intervalDays % 7 === 0) {
      const weeks = med.intervalDays / 7;
      repeat = weeks === 1 ? 'Every week' : 'Every ' + weeks + ' weeks';
    } else repeat = 'Every ' + med.intervalDays + ' days';
    const next = nextDate(med,date);
    const parts = [repeat, med.remind ? 'Reminders on' : 'Reminders off'];
    if (next && next !== date) {
      const shortDate = new Date(next + 'T12:00:00').toLocaleDateString(undefined,
        {month:'short', day:'numeric', ...(next.slice(0,4)!==date.slice(0,4) ? {year:'numeric'} : {})});
      parts.push('Next ' + shortDate);
    } else if (!next && med.endDate) parts.push(date > med.endDate ? 'Schedule ended' : 'No more doses');
    return parts.join(' · ');
  }

  function findDose(state,id) {
    for (const med of meds(state)) {
      const dose = med.doses.find(d=>d.id===id);
      if (dose) return {med,dose};
    }
    return null;
  }

  function timeline(state,date) {
    const events = [];
    for (const med of meds(state)) {
      if (med.finishedOn && date > med.finishedOn) continue;
      if (nextDate(med,date)!==date) continue;
      for (const dose of med.doses) {
        const taken = dose.takenDates?.includes(date);
        if (!taken && (remaining(med) === 0 || (med.finishedOn && date >= med.finishedOn))) continue;
        const occurrence = resolveDose(state,dose,date);
        if (!occurrence && !taken) continue;
        const logged = taken && history(med).find(h=>h.doseId===dose.id && h.date===date);
        events.push({id:dose.id, title:med.name, ...(taken?{taken:true}:{}), ...(occurrence || {time:logged?.time || ''}),
          detail:quantity(logged?.pills || dose.pills) + (med.note ? ' · '+med.note : '') + (taken ? ' · Taken' : ''), kind:'medicine',edit:'medicine'});
      }
    }
    return events.sort((a,b)=>a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  }

  function doseRules(state,med,dose) {
    const base = {id:'medicine-'+dose.id,title:med.name,body:'Scheduled dose · '+quantity(dose.pills)+(med.note?' · '+med.note:'')};
    const bounds = {...(med.startDate?{startDate:med.startDate}:{}),...(med.endDate?{endDate:med.endDate}:{})};
    const taken = dose.takenDates || [];
    if (!dose.attach) return dose.time ? [{...base,time:dose.time,...(med.intervalDays?{intervalDays:med.intervalDays}:{days:[...med.days]}),...bounds,excludedDates:[...taken]}] : [];

    const exceptions = new Set();
    const weekly = {...state,sleepOverrides:{},blocks:[]};
    if (dose.attach.startsWith('block:')) {
      for (const b of state.blocks || []) {
        if (b.id!==dose.attach.slice(6) && b.seriesId!==dose.attach.slice(6)) continue;
        if (b.date) exceptions.add(b.date);
        else {
          weekly.blocks.push({...b,skippedDates:[]});
          for (const date of b.skippedDates || []) exceptions.add(date);
        }
      }
    } else {
      for (const date of Object.keys(state.sleepOverrides || {})) {
        exceptions.add(date);
        if (dose.attach.startsWith('wake:') && shifted(date,1)) exceptions.add(shifted(date,1));
      }
    }
    const rules = [];
    for (const date of exceptions) {
      if (resolveDose(weekly,dose,date)?.time === resolveDose(state,dose,date)?.time) exceptions.delete(date);
    }
    const excludedDates = [...new Set([...exceptions,...taken])];
    // Resolve weekly parent times on a representative Sunday through Saturday.
    for (let day=0;day<7;day++) {
      const source = resolveDose(weekly,dose,shifted('2000-01-02',day));
      if (!source) continue;
      const rule = {...base,id:base.id+'-w'+day,time:source.time,...bounds,excludedDates};
      if (!med.intervalDays) {
        if (med.days.includes(day)) rules.push({...rule,days:[day]});
        continue;
      }
      // A weekday repeats after at most seven steps in the medicine's interval.
      const cycle = med.intervalDays%7===0 ? 1 : 7;
      for (let step=0;step<cycle;step++) {
        const first = shifted(med.startDate,step*med.intervalDays);
        if (!first || (med.endDate && first>med.endDate)) break;
        if (weekday(first)!==day) continue;
        const stride = cycle*med.intervalDays;
        if (!shifted(first,stride)) {
          if (!excludedDates.includes(first)) rules.push({...base,id:rule.id,time:source.time,date:first});
        } else rules.push({...rule,startDate:first,intervalDays:stride});
        break;
      }
    }
    for (const date of exceptions) {
      if (taken.includes(date) || nextDate(med,date)!==date) continue;
      const actual = resolveDose(state,dose,date);
      if (actual) rules.push({...base,id:base.id+'-d'+date,time:actual.time,date});
    }
    return rules;
  }

  function rules(state) {
    return meds(state).filter(m=>m.remind && !m.finishedOn && remaining(m)!==0)
      .flatMap(med=>med.doses.flatMap(dose=>doseRules(state,med,dose)));
  }

  function setTaken(state,id,date,value) {
    const found = findDose(state,id);
    if (!found || nextDate(found.med,date)!==date) return state;
    const {med,dose} = found;
    const taken = dose.takenDates || [];
    if (taken.includes(date) === value) return state;
    const occurrence = resolveDose(state,dose,date);
    if (value && (med.finishedOn || remaining(med) === 0 || !occurrence)) return state;
    const entries = history(med).filter(entry=>entry.doseId!==id || entry.date!==date);
    if (value) entries.push({date,doseId:id,pills:dose.pills,time:occurrence.time});
    const updated = {...dose, takenDates:value ? [...taken,date] : taken.filter(d=>d!==date)};
    const updatedMed = {...med, doses:med.doses.map(d=>d===dose ? updated : d), history:entries};
    if (!entries.length) delete updatedMed.history;
    return {...state, medicines:meds(state).map(m=>m===med ? updatedMed : m)};
  }

  function heatmap(med,date) {
    const entries = history(med);
    const year = yearByMedicine.get(med.id) || Number(date.slice(0,4));
    const yearStart = Date.parse(String(year).padStart(4,'0') + '-01-01T00:00:00Z');
    const nextStart = new Date(yearStart);
    nextStart.setUTCFullYear(year+1);
    const days = (nextStart.getTime()-yearStart)/dayMs;
    const offset = (new Date(yearStart).getUTCDay()+6)%7;
    const totals = new Map();
    for (const entry of entries) totals.set(entry.date,(totals.get(entry.date)||0)+units(entry.pills));
    const labels = [];
    const cells = [];
    for (let i=0;i<days;i++) {
      const day = new Date(yearStart+i*dayMs);
      const key = day.toISOString().slice(0,10);
      const row = (offset+i)%7+2;
      const col = Math.floor((offset+i)/7)+1;
      if (day.getUTCDate()===1) labels.push(`<span class="med-month" style="grid-column:${col};grid-row:1">${shortMonth.format(day)}</span>`);
      const total = totals.get(key) || 0;
      const level = total===0?0:total<=1?1:total<=2?2:total<=3?3:4;
      cells.push(`<button type="button" class="med-cell level-${level}" style="grid-row:${row};grid-column:${col}" data-med-action="history-day" data-med-date="${key}" data-med-id="${esc(med.id)}" aria-label="${esc(dateLabel(key))}, ${total?esc(quantity(Number(total.toFixed(6))))+' taken':'no doses recorded'}"></button>`);
    }
    const recordedDays = [...totals.keys()].filter(key=>Number(key.slice(0,4))===year).length;
    const years = new Set([year, Number(date.slice(0,4)), ...entries.map(e=>Number(e.date.slice(0,4)))]);
    const selectors = [...years].sort((a,b)=>b-a).map(y=>`<option ${y===year?'selected':''}>${y}</option>`).join('');
    return `<div class="med-history" data-med-context="${esc(date)}"><div class="med-hist-head"><strong>Intake history</strong><div class="med-year-controls"><button aria-label="Previous year" data-med-action="year-back" data-med-id="${esc(med.id)}" ${year<=1?'disabled':''}>‹</button><select aria-label="History year" data-med-year="${esc(med.id)}">${selectors}</select><button aria-label="Next year" data-med-action="year-next" data-med-id="${esc(med.id)}" ${year>=9999?'disabled':''}>›</button></div></div>
      <div class="med-cal-wrap"><div class="med-week-labels">${orderedDays.map(d=>`<span>${dayNames[d].slice(0,3)}</span>`).join('')}</div><div class="med-cal-scroll" data-focus-date="${esc(date)}"><div class="med-cal">${labels.join('')}${cells.join('')}</div></div></div><div class="med-key"><span>${recordedDays} ${recordedDays===1?'day':'days'} logged</span> Fewer ${[0,1,2,3,4].map(n=>`<i class="med-cell level-${n}"></i>`).join('')} More</div></div>`;
  }

  function jarCount(left, tag = 'small') {
    return left == null ? '' : `<${tag} class="jar-count">${esc(quantity(left))} left in jar</${tag}>`;
  }

  function medicineCard(med,date,finished) {
    const left = remaining(med);
    const status = finished ? (med.finishedOn ? 'Finished '+med.finishedOn : left===0 ? 'Supply finished' : 'Schedule ended') : scheduleSummary(med,date);
    return `<button class="event" data-med-action="detail" data-med-id="${esc(med.id)}" data-med-date="${esc(date)}"><span class="eventtext"><strong>${esc(med.name)}</strong><small>${esc(quantity(dailyTotal(med.doses)))} per scheduled day · ${esc(status)}</small>${jarCount(left)}</span><span class="chev" aria-hidden="true">›</span></button>`;
  }

  function renderPage(state,date) {
    const list = meds(state);
    const head = `<div class="intro med-intro"><div><h1>Medicine</h1><p class="sub">${esc(dateLabel(date))}</p></div><button class="primary" data-med-action="add">Add medicine</button></div>`;
    if (!list.length) return head + `<section class="tasklist"><div class="empty"><div class="emptyicon">${pill}</div><h2>No medicines yet</h2><p>Add a medicine to schedule your doses.</p></div></section>`;
    const events = timeline(state,date);
    const stockByDose = new Map(list.flatMap(med=>{
      const left = remaining(med);
      return med.doses.map(dose=>[dose.id,left]);
    }));
    const doses = events.map(e=>`<button class="event" data-med-action="open" data-med-id="${esc(e.id)}" data-med-date="${esc(date)}"><span class="eventtime">${esc(displayTime(e.time))}</span><span class="eventtext"><strong>${esc(e.title)}</strong><small>${esc(e.detail)}</small>${jarCount(stockByDose.get(e.id))}</span><span class="chev" aria-hidden="true">›</span></button>`).join('');
    const today = api?.today() || date;
    const sorted = [...list].sort((a,b)=>a.name.localeCompare(b.name));
    const shown = new Set(events.map(e=>e.id));
    const offDay = sorted.filter(m=>!archived(m,today) && !m.doses.some(d=>shown.has(d.id))).map(m=>medicineCard(m,date,false)).join('');
    const finished = sorted.filter(m=>archived(m,today)).map(m=>medicineCard(m,date,true)).join('');
    return head + `<section><div class="sectionhead"><h2>Scheduled doses</h2></div><div class="timeline">${doses || '<p class="med-no-doses">No doses scheduled for this day.</p>'}</div>${offDay?`<details class="offday"><summary>Not scheduled today</summary><div class="timeline">${offDay}</div></details>`:''}</section><section><div class="sectionhead"><h2>Finished medicines</h2></div><div class="timeline">${finished || '<p class="med-no-doses">No finished medicines yet.</p>'}</div></section>`;

  }

  function focusCalendar(root) {
    const strip = root?.querySelector('.med-cal-scroll');
    if (!strip) return;
    const cell = strip.querySelector('[data-med-date="'+strip.dataset.focusDate+'"]');
    if (cell) strip.scrollLeft += cell.getBoundingClientRect().right-strip.getBoundingClientRect().right+24;
  }

  function changeYear(element,med,year) {
    yearByMedicine.set(med.id,Math.max(1,Math.min(9999,year)));
    const panel = element.closest('.med-history');
    const date = panel.dataset.medContext;
    const parent = panel.parentElement;
    panel.outerHTML = heatmap(med,date);
    focusCalendar(parent);
  }

  function detail(med,date) {
    const state = api.getState();
    const entries = history(med).filter(e=>e.date===date);
    const logged = new Set(entries.map(e=>e.doseId));
    const due = timeline({...state,medicines:[med]},date).filter(d=>!logged.has(d.id));
    const rows = [
      ...entries.map(e=>({id:e.doseId,time:e.time,pills:e.pills,taken:true})),
      ...due.map(e=>({id:e.id,time:e.time,pills:med.doses.find(d=>d.id===e.id).pills,taken:false}))
    ].sort((a,b)=>(a.time || '').localeCompare(b.time || ''));
    const log = rows.map(r=>`<div class="med-log-row"><div><strong>${esc(quantity(r.pills))}</strong><small>${esc(displayTime(r.time))}${r.taken?' · Taken':''}</small></div>${date<=api.today()?`<button class="secondary" data-med-action="${r.taken?'history-undo':'history-take'}" data-med-id="${esc(med.id)}" data-med-dose="${esc(r.id)}" data-med-date="${esc(date)}">${r.taken?'Undo taken':'Mark as taken'}</button>`:''}</div>`).join('');
    const left = remaining(med);
    yearByMedicine.set(med.id,Number(date.slice(0,4)));
    api.openSheet({kind:'medicine-detail',id:med.id},esc(med.name),`<div class="fields med-info">
      <div><strong>${esc(quantity(dailyTotal(med.doses)))} per scheduled day</strong><p class="hint">${esc(scheduleSummary(med,date))}</p>${med.note?`<p class="hint">${esc(med.note)}</p>`:''}${left!==null?`<p class="hint">${esc(quantity(left))} remaining of ${esc(med.initialPills)}</p>`:''}</div>
      <button class="secondary" data-med-action="edit" data-med-id="${esc(med.id)}">Edit schedule</button>
      ${heatmap(med,date)}<div><strong>${esc(dateLabel(date))}</strong>${log || '<p class="hint">No doses recorded or scheduled for this day.</p>'}</div></div>`);
    focusCalendar(document.querySelector('.sheet'));
  }

  function open(id,date) {
    const found = findDose(api.getState(),id);
    if (!found || nextDate(found.med,date)!==date) return;
    const {med,dose} = found;
    const occurrence = resolveDose(api.getState(),dose,date);
    const taken = !!dose.takenDates?.includes(date);
    if (!occurrence && !taken) return;
    const logged = taken && history(med).find(h=>h.date===date && h.doseId===id);
    yearByMedicine.set(med.id,Number(date.slice(0,4)));
    const toggle = date <= api.today() ?
      `<button type="button" class="primary" data-med-action="${taken?'undo':'take'}" data-med-id="${esc(id)}" data-med-date="${esc(date)}">${taken?'Undo taken':'Mark as taken'}</button>` : '';
    api.openSheet({kind:'medicine-dose',id}, esc(med.name),
      `<div class="fields med-info"><div class="med-dose-detail"><div class="eventicon evt-medicine">${pill}</div><div><strong>${esc(quantity(logged?.pills || dose.pills))} · ${esc(displayTime(logged?.time || occurrence?.time))}</strong><p class="hint">${esc(dateLabel(date))}${taken?' · Taken':''}</p>${occurrence?.parentTitle?`<p class="hint">${esc(occurrence.parentTitle)}</p>`:''}${med.note?`<p class="hint">${esc(med.note)}</p>`:''}${jarCount(remaining(med),'p')}</div></div><div class="sheetactions"><button class="secondary" data-med-action="edit" data-med-id="${esc(med.id)}">Edit schedule</button>${toggle}</div>${heatmap(med,date)}</div>`);
    focusCalendar(document.querySelector('.sheet'));
  }

  function doseRow(dose={id:uid(),time:'',pills:''}) {
    return `<div class="med-dose-row" data-med-slot="${esc(dose.id)}">
      <label class="field" style="grid-column:1/-1"><span class="fieldtitle">Link dose to</span><select class="control" data-med-attach>${attachmentOptions(api.getState(),dose.attach)}</select></label>
      <label class="field" ${dose.attach?'hidden':''}><span class="fieldtitle">Time (optional)</span><input class="control" type="time" data-med-time value="${esc(dose.time)}"></label>
      <label class="field"><span class="fieldtitle" data-dose-label>Pills in this dose</span><input class="control" type="text" inputmode="decimal" data-med-pills required maxlength="24" value="${esc(dose.pills)}"></label>
      <button type="button" class="med-remove" data-med-action="remove-time" aria-label="Remove this dose time">×</button></div>`;
  }

  function edit(id='') {
    const med = meds(api.getState()).find(m=>m.id===id);
    if (id && !med) return;
    const days = med?.days || orderedDays;
    const step = med?.intervalDays;
    const repeat = step ? ([2,3].includes(step) ? String(step) : 'custom') : days.length===7?'daily':'weekly';
    const weeks = !!step && step % 7 === 0;
    const options = [['daily','Every day'],['weekly','Selected weekdays'],['2','Every other day'],['3','Every 3 days'],['custom','Custom interval']]
      .map(([v,title])=>`<option value="${v}" ${v===repeat?'selected':''}>${title}</option>`).join('');
    const chips = orderedDays.map(day=>`<button type="button" data-med-action="day" data-med-day="${day}" class="chip ${days.includes(day)?'selected':''}" aria-pressed="${days.includes(day)}" aria-label="${dayNames[day]}">${dayNames[day].slice(0,3)}</button>`).join('');
    api.openSheet({kind:'medicine-edit',id}, med?'Edit medicine':'Add medicine',
      `<form class="fields" id="med-editor" data-med-id="${esc(id)}">
      <label class="field"><span class="fieldtitle">Medicine name</span><input class="control" type="text" data-med-name required maxlength="160" value="${esc(med?.name)}" autocomplete="off"></label>
      <div class="field" data-daily-field><label for="medicine-daily">Pills per scheduled day</label><input id="medicine-daily" class="control" type="text" maxlength="24" inputmode="decimal" placeholder="e.g. 2" value="${med?.doses.length===1?esc(med.doses[0].pills):''}"><small class="hint" data-daily-hint></small></div>
      <label class="field"><span class="fieldtitle">Medicine note (optional)</span><input class="control" type="text" data-med-note maxlength="240" value="${esc(med?.note)}" placeholder="Write a note or choose below"></label>
      <div class="daypresets" role="group" aria-label="Suggested medicine notes">${notePresets.map((text,i)=>`<button type="button" data-med-action="add-note" data-preset-index="${i}">${text}</button>`).join('')}</div>
      <label class="field"><span class="fieldtitle">Starting pill count (optional)</span><input class="control" type="text" inputmode="decimal" data-med-stock maxlength="24" value="${esc(med?.initialPills)}"><small class="hint">Taken doses are subtracted from this total.</small></label>
      <label class="field"><span class="fieldtitle">Repeat</span><select class="control" data-med-repeat>${options}</select></label>
      <div class="chips" data-med-weekdays role="group" aria-label="Days of the week">${chips}</div>
      <div class="pair" data-med-custom><label class="field"><span class="fieldtitle">Repeat every</span><input class="control" type="number" inputmode="numeric" data-med-interval min="1" step="1" value="${repeat==='custom'?(weeks?step/7:step):''}"></label>
      <label class="field"><span class="fieldtitle">Unit</span><select class="control" data-med-unit><option value="days">Days</option><option value="weeks" ${weeks?'selected':''}>Weeks</option></select></label></div>
      <div class="pair"><label class="field"><span class="fieldtitle">Start date</span><input class="control" type="date" min="0001-01-01" max="9999-12-31" data-med-start value="${esc(med ? med.startDate : api.selected())}"></label>
      <label class="field"><span class="fieldtitle">End date (optional)</span><input class="control" type="date" min="0001-01-01" max="9999-12-31" data-med-end value="${esc(med?.endDate)}"></label></div>
      <div class="field"><div class="med-slots">${med?med.doses.map(doseRow).join(''):doseRow()}</div><div class="med-row-footer"><span class="hint">Pill counts can include decimals or fractions.</span><button type="button" class="addlink" data-med-action="add-time">+ Add dose</button></div></div>
      <label class="switchline"><span>Remind me at set dose times</span><input type="checkbox" role="switch" data-med-remind ${med?.remind?'checked':''}></label>
      ${med && !archived(med,api.today())?`<button class="secondary" type="button" data-med-action="finish" data-med-id="${esc(id)}">Finish medicine</button>`:''}
      <div class="error" data-med-error role="alert"></div><div class="sheetactions">${med?`<button class="danger" type="button" data-med-action="delete" data-med-id="${esc(id)}">Delete</button>`:''}<button class="primary" type="submit">Save medicine</button></div></form>`);
    const form = document.querySelector('#med-editor');
    updateRepeat(form);
    updateReminders(form);
    syncDaily(form);
  }

  function syncDaily(form) {
    const fields = [...form.querySelectorAll('[data-med-pills]')];
    const daily = form.querySelector('#medicine-daily');
    const single = fields.length===1;
    daily.readOnly = !single;
    fields.forEach(input=>{
      input.closest('label').hidden=single;
      input.required=!single;
    });
    daily.required=single;
    daily.value=single?fields[0].value:fields.every(input=>amount(input.value))?
      String(dailyTotal(fields.map(input=>({pills:input.value})))):'';
    form.querySelector('[data-daily-hint]').textContent=single?
      'Taken in one dose. Use + Add dose to split the day.':'Daily total of the dose amounts below.';
  }

  function updateReminders(form) {
    const hasTime = [...form.querySelectorAll('[data-med-slot]')].some(row=>row.querySelector('[data-med-time]').value || row.querySelector('[data-med-attach]').value);
    form.querySelector('[data-med-remind]').disabled = !hasTime;
  }

  function updateRepeat(form) {
    const mode = form.querySelector('[data-med-repeat]').value;
    const custom = mode==='custom';
    form.querySelector('[data-med-weekdays]').hidden = mode!=='weekly';
    form.querySelector('[data-med-custom]').hidden = !custom;
    const number = form.querySelector('[data-med-interval]');
    number.disabled = !custom;
    number.required = custom;
    const start = form.querySelector('[data-med-start]');
    start.required = mode!=='weekly' && mode!=='daily';
    if (start.required && !start.value) start.value = api.selected();
  }

  function commit(next,message) {
    if (!api.write(next)) return false;
    api.closeSheet();
    api.render();
    api.toast(message);
    return true;
  }

  function save(form) {
    const state = api.getState();
    const id = form.dataset.medId;
    const old = meds(state).find(m=>m.id===id);
    const name = form.querySelector('[data-med-name]').value.trim();
    const note = form.querySelector('[data-med-note]').value.trim();
    const mode = form.querySelector('[data-med-repeat]').value;
    const startDate = form.querySelector('[data-med-start]').value;
    const endDate = form.querySelector('[data-med-end]').value;
    const weekly = mode==='daily' || mode==='weekly';
    const days = mode==='daily' ? [0,1,2,3,4,5,6] :
      [...form.querySelectorAll('[data-med-day][aria-pressed="true"]')].map(el=>Number(el.dataset.medDay)).sort((a,b)=>a-b);
    const multiplier = form.querySelector('[data-med-unit]').value === 'weeks' ? 7 : 1;
    const intervalDays = mode==='custom' ? Number(form.querySelector('[data-med-interval]').value)*multiplier : Number(mode);
    const doses = [...form.querySelectorAll('[data-med-slot]')].map(el=>{
      const id = el.dataset.medSlot;
      const previous = old?.doses.find(d=>d.id===id);
      const attach = el.querySelector('[data-med-attach]').value;
      return {id, ...(attach ? {attach} : {}), time:attach ? '' : el.querySelector('[data-med-time]').value, pills:amount(el.querySelector('[data-med-pills]').value),
        takenDates:previous?.takenDates || []};
    });
    const err = message => {form.querySelector('[data-med-error]').textContent=message;};
    if (id && !old) return err('This medicine is no longer on your schedule.');
    const rawStock = form.querySelector('[data-med-stock]').value.trim();
    const initialPills = rawStock ? amount(rawStock) : null;
    if (rawStock && !initialPills) return err('Enter a positive starting pill count.');
    if (!name) return err('Enter a medicine name.');
    if (weekly && !days.length) return err('Choose at least one day.');
    if (!weekly && (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 2147483647)) return err('Enter a valid whole-number interval.');
    if (!weekly && !startDate) return err('Choose a start date for this interval.');
    if (endDate && startDate && endDate < startDate) return err('Choose an end date on or after the start date.');
    if (!doses.length || doses.some(d=>d.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time) || !d.pills))
      return err('Enter a positive pill count for each dose and check any dose times.');
    const timed = doses.filter(d=>d.time || d.attach);
    if (new Set(timed.map(d=>d.attach || d.time)).size !== timed.length) return err('Choose a different time or schedule item for each dose.');
    const med = {id:id || uid(), name, ...(note ? {note} : {}), ...(initialPills ? {initialPills} : {}),
      ...(old ? {history:history(old)} : {}), ...(old?.finishedOn ? {finishedOn:old.finishedOn} : {}), ...(weekly ? {days} : {intervalDays}),
      ...(startDate ? {startDate} : {}), ...(endDate ? {endDate} : {}),
      doses:doses.sort((a,b)=>a.time.localeCompare(b.time)), remind:timed.length>0 && form.querySelector('[data-med-remind]').checked};
    const saved = commit({...state, medicines:old ? meds(state).map(m=>m===old?med:m) : [...meds(state),med]}, 'Medicine saved');
    if (saved && med.remind) api.onReminderEnabled?.();
  }

  function click(event) {
    const button = event.target.closest('button[data-med-action]');
    if (!button) return;
    const {medAction:action,medId:id,medDate:date} = button.dataset;
    const state = api.getState();
    const med = meds(state).find(m=>m.id===id);
    switch(action) {
      case 'add-note': {
        const input = button.form.querySelector('[data-med-note]');
        const preset = notePresets[Number(button.dataset.presetIndex)];
        const existing = input.value.trim();
        if (existing.split(' · ').includes(preset)) break;
        const text = existing ? existing+' · '+preset : preset;
        if (text.length <= input.maxLength) input.value = text;
        else api.toast('Shorten the note to add a suggestion.');
        break;
      }
      case 'add': edit(); break;
      case 'edit': edit(id); break;
      case 'open': open(id,date); break;
      case 'detail':
      case 'history-day':
        if (med) detail(med,date);
        break;
      case 'history-take':
      case 'history-undo': {
        if (!med || date>api.today()) break;
        const doseId = button.dataset.medDose;
        let next;
        if (action==='history-take') next=setTaken(state,doseId,date,true);
        else {
          const entries = history(med).filter(e=>e.doseId!==doseId || e.date!==date);
          const doses = med.doses.map(d=>d.id===doseId?{...d,takenDates:(d.takenDates || []).filter(day=>day!==date)}:d);
          next = {...state,medicines:meds(state).map(m=>m===med?{...med,history:entries,doses}:m)};
        }
        if (next!==state && api.write(next)) {
          api.render();
          detail(meds(next).find(m=>m.id===id),date);
        }
        break;
      }
      case 'take':
      case 'undo': {
        if (date > api.today()) break;
        const next = setTaken(state,id,date,action==='take');
        if (next!==state) commit(next,action==='take'?'Dose marked as taken':'Dose marked as untaken');
        break;
      }
      case 'finish':
        if (med) commit({...state,medicines:meds(state).map(m=>m===med ? {...m,finishedOn:api.today()} : m)}, 'Medicine moved to finished');
        break;
      case 'year-back':
      case 'year-next': {
        const year = yearByMedicine.get(id) || Number(api.selected().slice(0,4));
        if (med) changeYear(button,med,year+(action==='year-next'?1:-1));
        break;
      }
      case 'day': {
        const selected = button.getAttribute('aria-pressed') !== 'true';
        button.setAttribute('aria-pressed',String(selected));
        button.classList.toggle('selected',selected);
        break;
      }
      case 'add-time': {
        const list = button.form.querySelector('.med-slots');
        list.insertAdjacentHTML('beforeend',doseRow());
        syncDaily(button.form);
        list.lastElementChild.querySelector('input').focus();
        break;
      }
      case 'remove-time': {
        const row = button.closest('[data-med-slot]');
        const form = button.form;
        if (row.parentElement.children.length>1) row.remove();
        updateReminders(form);
        syncDaily(form);
        break;
      }
      case 'delete':
        if (med) api.openSheet({kind:'medicine-delete',id}, 'Delete medicine?',
          `<p class="sub">Remove ${esc(med.name)}, its dose records and its reminders?</p><div class="sheetactions"><button class="secondary" data-med-action="edit" data-med-id="${esc(id)}">Keep</button><button class="danger" data-med-action="confirm-delete" data-med-id="${esc(id)}">Delete medicine</button></div>`);
        break;
      case 'confirm-delete':
        if (med) commit({...state,medicines:meds(state).filter(m=>m!==med)}, 'Medicine deleted');
        break;
    }
  }

  function attach(bridge) {
    if (!api) {
      document.addEventListener('click',click);
      document.addEventListener('input',event=>{
        const input=event.target;
        if(input.id==='medicine-daily'&&!input.readOnly)input.form.querySelector('[data-med-pills]').value=input.value;
        if(input.matches('[data-med-pills]'))syncDaily(input.form);
      });
      document.addEventListener('change',event=>{
        if (event.target.matches('[data-med-attach]')) {
          event.target.closest('[data-med-slot]').querySelector('[data-med-time]').closest('label').hidden=!!event.target.value;
          updateReminders(event.target.form);
        }
        if (event.target.matches('[data-med-year]')) {
          const med = meds(api.getState()).find(m=>m.id===event.target.dataset.medYear);
          if (med) changeYear(event.target,med,Number(event.target.value));
        }
        if (event.target.matches('[data-med-time]')) updateReminders(event.target.form);
        if (event.target.matches('[data-med-repeat]')) updateRepeat(event.target.form);
      });
      document.addEventListener('submit',event=>{
        if (event.target.id==='med-editor') {
          event.preventDefault();
          save(event.target);
        }
      });
    }
    api = bridge;
  }

  const Medicine = {attach,open,renderPage,timeline,rules,setTaken,amount,nextDate,history,heatmap,remaining,archived};
  if (typeof window !== 'undefined') window.Medicine = Medicine;
  if (typeof module !== 'undefined') module.exports = Medicine;
})();
