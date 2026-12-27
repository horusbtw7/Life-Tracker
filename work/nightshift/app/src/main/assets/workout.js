const Workout=(()=>{
  let ui;
  const daysBetween=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000;
  function due(w,date){
    if(date<w.start||w.end&&date>w.end||w.skip.includes(date))return false;
    if(w.repeat==='weekly')return w.days.includes(new Date(date+'T12:00Z').getUTCDay());
    if(w.repeat==='interval')return daysBetween(w.start,date)%w.interval===0;
    return w.start===date;
  }
  function events(state,date){
    return (state.workouts||[]).filter(w=>due(w,date)).map(w=>({
      id:w.id,title:w.title,time:w.time,kind:'workout',edit:'workout',
      detail:['Workout',w.minutes+' min',w.done.includes(date)?'Done':''].filter(Boolean).join(' · ')
    }));
  }
  function rules(state){
    return (state.workouts||[]).filter(w=>w.alert&&w.time&& (w.repeat!=='once'||(due(w,w.start)&&!w.done.includes(w.start)))).map(w=>({
      id:'workout-'+w.id,title:w.title,time:w.time,body:'Workout · '+w.minutes+' min'+(w.moves.length?' · '+w.moves[0].name:''),
      ...(w.repeat==='once'?{date:w.start}:{startDate:w.start,endDate:w.end,excludedDates:[...w.skip,...w.done],
        ...(w.repeat==='weekly'?{days:w.days}:{intervalDays:w.interval})})
    }));
  }
  const list=()=>ui.getState().workouts||[];
  const get=id=>ui.byId(list(),id);
  const label=d=>ui.fmt(ui.asDate(d),{weekday:'short',month:'short',day:'numeric'});
  const repeatText=w=>w.repeat==='weekly'?ui.weekText(w.days):w.repeat==='once'?label(w.start):w.interval===1?'Every day':'Every '+w.interval+' days';
  const timeText=w=>formatPlannerTime(w.time)+' · '+w.minutes+' min';
  const esc=v=>ui.esc(v);
  function page(date){
    const {asDate,shift,key,weekStrip,icon,today}=ui, d=asDate(date), plans=list();
    const mon=shift(d,-((d.getDay()+6)%7)), week=Array.from({length:7},(_,i)=>key(shift(mon,i)));
    const scheduled=plans.filter(w=>due(w,date)).sort((a,b)=>(a.time||'25').localeCompare(b.time||'25'));
    const counts=week.map(k=>plans.filter(w=>due(w,k)));
    const count=counts.flat().length,done=counts.reduce((n,rows,i)=>n+rows.filter(w=>w.done.includes(week[i])).length,0);
    const strip=weekStrip(d).replace(/data-day="([^"]+)"/g,(s,k)=>s+(counts[week.indexOf(k)]?.length?' data-training="yes"':''));
    return `<div class="intro"><div><h1>Workout</h1><p class="sub">${esc(label(date))}</p></div><button class="primary" data-fit-new="${date}">${icon('plus',17)} Add</button></div>
      ${strip}
      <div class="week-progress"><div><strong>This week</strong><span>${done} of ${count} done</span></div><progress max="${count||1}" value="${done}"></progress></div>
      <div class="sectionhead"><h2>${date===today()?'Today':esc(label(date))}</h2>${date!==today()?'<button class="addlink" data-today>Today</button>':''}</div>
      ${scheduled.map(w=>`<button class="training-card" data-fit-open="${esc(w.id)}" data-on="${date}">
        <span class="smallcap">${esc(timeText(w))}${w.done.includes(date)?' · Completed':''}</span>
        <span class="fit-title">${icon(w.done.includes(date)?'check':'workout',23)} ${esc(w.title)} ${icon('next',17)}</span>
        ${w.moves.slice(0,3).map(m=>`<span class="move-line"><strong>${esc(m.name)}</strong><span>${esc(m.target)}</span></span>`).join('')}
        ${w.moves.length>3?'<span class="hint">+'+(w.moves.length-3)+' more</span>':''}
        </button>`).join('')||'<div class="timeline"><p class="med-no-doses">No workout planned. Choose a date and tap Add.</p></div>'}
      ${plans.length?`<div class="sectionhead"><h2>My plans</h2></div><div class="timeline">${plans.map(w=>`<button class="event" data-fit-edit="${esc(w.id)}"><span class="eventtext"><strong>${esc(w.title)}</strong><small>${esc(repeatText(w))} · ${esc(timeText(w))}${w.skip.includes(date)?' · Skipped this date':''}</small></span>${icon('edit',17)}</button>`).join('')}</div>`:''}`;
  }
  // Keep v18's target string as the single source of truth for cards, widgets and edits.
  const limits={sets:99,reps:999};
  function validCount(value,max){
    return /^\d+$/.test(value)&&Number(value)>=1&&Number(value)<=max;
  }
  function parseTarget(target){
    const match=/^\s*(\d+)\s*[xX×]\s*(\d+)\s*(?:·\s*(.+))?$/u.exec(target||'');
    if(match&&validCount(match[1],limits.sets)&&validCount(match[2],limits.reps)){
      return {sets:Number(match[1]),reps:Number(match[2]),detail:match[3]||'',custom:false};
    }
    return {sets:3,reps:10,detail:'',custom:target!==undefined};
  }
  function goalText(sets,reps,detail){
    return Number(sets)+' × '+Number(reps)+(detail?' · '+detail:'');
  }
  function counter(key,label,value){
    const button=(delta,sign,action)=>`<button type="button" data-step="${delta}" aria-label="${action} ${label.toLowerCase()}">${sign}</button>`;
    return `<div class="count-box"><span class="fieldtitle">${label}</span>
      <div>${button(-1,'−','Decrease')}
        <input type="number" inputmode="numeric" required min="1" max="${limits[key]}" step="1" value="${value}" aria-label="${label}" data-count="${key}">
        ${button(1,'+','Increase')}</div></div>`;
  }
  function move(m={},index=-1){
    const goal=parseTarget(m.target);
    return `<div class="move-input" data-move-index="${index}">
      <div class="move-heading"><input class="control" aria-label="Exercise" placeholder="Exercise" value="${esc(m.name)}" maxlength="80" required><button type="button" class="round" aria-label="Remove exercise" data-fit-remove>${ui.icon('close',17)}</button></div>
      <div class="pair counters">${counter('sets','Sets',goal.sets)}${counter('reps','Reps per set',goal.reps)}</div>
      <div class="move-summary"><output aria-live="polite"></output>
        <button class="addlink" type="button" data-custom-goal aria-pressed="${goal.custom}"></button></div>
      <input class="control" data-goal-extra aria-label="Weight or note" placeholder="Weight or note (optional)" maxlength="100" value="${esc(goal.detail)}">
      <input class="control" data-goal-custom aria-label="Custom target" placeholder="e.g. 12, 10, 8 reps or 60 seconds" maxlength="100" value="${esc(m.target)}">
    </div>`;
  }
  function updateMove(row){
    const mode=row.querySelector('[data-custom-goal]'),custom=mode.getAttribute('aria-pressed')==='true';
    mode.textContent=custom?'Use sets & reps':'Custom target';
    const extra=row.querySelector('[data-goal-extra]'),text=row.querySelector('[data-goal-custom]');
    extra.hidden=custom;text.hidden=!custom;
    const [sets,reps]=row.querySelectorAll('[data-count]');
    for(const input of [sets,reps]){
      if(custom&&!input.disabled){
        input.dataset.draft=input.value;
        input.value='';input.placeholder='–';
      }else if(!custom&&input.disabled){
        input.value=input.dataset.draft;
        input.placeholder='';
      }
      input.disabled=custom;
      input.previousElementSibling.disabled=custom||input.valueAsNumber<=1;
      input.nextElementSibling.disabled=custom||input.valueAsNumber>=Number(input.max);
      input.setCustomValidity(custom||validCount(input.value,input.max)?'':'Enter a whole number from 1 to '+input.max+'.');
    }
    const total=sets.valueAsNumber*reps.valueAsNumber;
    row.querySelector('output').textContent=custom?'Custom target':!sets.validity.valid?'Sets must be 1–99':
      !reps.validity.valid?'Reps must be 1–999':goalText(sets.value,reps.value)+' · '+total+(total===1?' rep':' reps');
  }
  function readMove(row,original){
    const [sets,reps]=row.querySelectorAll('[data-count]');
    const custom=row.querySelector('[data-goal-custom]');
    const detail=row.querySelector('[data-goal-extra]');
    const before=parseTarget(original?.target);
    const unchanged=original&&(before.custom?!custom.hidden&&custom.value===custom.defaultValue:
      custom.hidden&&Number(sets.value)===before.sets&&Number(reps.value)===before.reps&&detail.value===before.detail);
    const move={...original,name:row.querySelector('.move-heading input').value.trim()};
    if(!unchanged)move.target=custom.hidden?goalText(sets.value,reps.value,detail.value.trim()):custom.value;
    return move;
  }
  let sourceMoves=[];
  function edit(id,date,copy=false){
    const {openSheet,field,dayChips,switches,asDate,icon}=ui;
    const w=copy?{...get(id),start:date,title:get(id).title+' copy'}:get(id)||{title:'',start:date,end:'',time:'',minutes:45,days:[asDate(date).getDay()],repeat:'once',interval:2,moves:[],note:''};
    if(copy)id='';
    sourceMoves=w.moves;
    openSheet({kind:'fit'},id?'Edit workout':'New workout',`
      <form class="fields" id="fit-form" data-id="${esc(id)}">
      ${field('fit-title','Workout name','text',w.title,'required maxlength="100" placeholder="e.g. Upper body"')}
      <div class="pair">${field('fit-start','Start date','date',w.start,'required')}${field('fit-time','Time (optional)','time',w.time)}</div>
      <div class="pair">${field('fit-duration','Minutes','number',w.minutes,'min="1" max="1440" required')}
      <label class="field"><span class="fieldtitle">Repeat</span><select class="control" id="fit-repeat">${[['once','Once'],['weekly','Weekly'],['interval','Every N days']].map(([v,t])=>`<option value="${v}" ${w.repeat===v?'selected':''}>${t}</option>`).join('')}</select></label></div>
      <div id="fit-week" class="field">${dayChips(w.days)}</div>
      <div id="fit-gap">${field('fit-every','Repeat every (days)','number',w.interval,'required min="1" max="999"')}</div>
      <div id="fit-end-box">${field('fit-end','End date (optional)','date',w.end)}</div>
      <div class="field"><span class="fieldtitle">Exercises & targets</span><div id="moves">${w.moves.map(move).join('')}</div>
      <button class="secondary" type="button" data-fit-add>${icon('plus',16)} Add exercise</button></div>
      ${field('fit-note','Notes','text',w.note,'maxlength="500" placeholder="Rest times, equipment…"')}
      ${switches('fit-alert','Remind me at the start',w.alert)}
      ${id&&w.skip.length?'<div class="field"><strong>Skipped dates</strong>'+w.skip.map(d=>`<button type="button" class="secondary" data-fit-restore="${d}">Restore ${esc(label(d))}</button>`).join('')+'</div>':''}
      <div class="error" id="formerror" role="alert"></div>
      <div class="sheetactions">${id?'<button type="button" class="danger" data-fit-delete>Delete plan</button>':''}<button class="primary">Save</button></div>
      </form>`);
    $('moves').querySelectorAll('.move-input').forEach(updateMove);
    repeatControls();
  }
  const $=id=>document.getElementById(id);
  function repeatControls(){
    const mode=$('fit-repeat').value;
    $('fit-week').hidden=mode!=='weekly';$('fit-gap').hidden=$('fit-every').disabled=mode!=='interval';
    $('fit-end-box').hidden=$('fit-end').disabled=mode==='once';
  }
  function commit(rows,msg){
    if(!ui.write({...ui.getState(),workouts:rows}))return false;
    ui.closeSheet();ui.render();ui.toast(msg);return true;
  }
  function save(form){
    const id=form.dataset.id, old=get(id),repeat=$('fit-repeat').value, start=$('fit-start').value;
    const w={...old,id:id||ui.uid(),title:$('fit-title').value.trim(),time:$('fit-time').value,start,repeat,
      end:repeat==='once'?'':$('fit-end').value,interval:repeat==='interval'?Number($('fit-every').value):2,
      days:[...form.querySelectorAll('[data-chip][aria-pressed=true]')].map(b=>Number(b.dataset.chip)),
      minutes:Number($('fit-duration').value),alert:$('fit-alert').checked,note:$('fit-note').value.trim(),
      moves:[...form.querySelectorAll('.move-input')].map(row=>readMove(row,sourceMoves[row.dataset.moveIndex])),
      done:old?.done||[],skip:[...form.querySelectorAll('[data-fit-restore]')].map(b=>b.dataset.fitRestore)};
    if(!w.title)return ui.fail('Enter a workout name.','fit-title');
    if(w.moves.some(m=>!m.name))return ui.fail('Name each exercise or remove it.');
    if(w.end&&w.end<w.start)return ui.fail('End date must be on or after the start.','fit-end');
    if(repeat==='weekly'&&!w.days.length)return ui.fail('Choose at least one weekday.');
    if(repeat==='weekly'&&w.end&&!w.days.some(d=>(d-ui.asDate(start).getDay()+7)%7<=daysBetween(start,w.end)))return ui.fail('No selected weekday falls in this date range.');
    if(w.alert&&!w.time)return ui.fail('Choose a start time for your reminder.','fit-time');
    if(commit(old?list().map(x=>x===old?w:x):[...list(),w],'Workout saved')&&w.alert&&window.Phone&&!ui.status().allowed)ui.settings();
  }
  function open(id,date){
    const w=get(id);if(!w)return;
    ui.openSheet({kind:'session'},esc(w.title),`<div class="fields" id="fit-session" data-id="${esc(id)}" data-on="${date}">
      <p class="smallcap">${esc(label(date))} · ${esc(timeText(w))}</p>
      ${w.moves.map(m=>`<div class="move-line"><strong>${esc(m.name)}</strong><span>${esc(m.target)}</span></div>`).join('')}
      ${w.note?'<p>'+esc(w.note)+'</p>':''}
      <p class="hint">${esc(repeatText(w))} · ${w.done.length} sessions completed</p>
      ${date<=ui.today()?`<button class="primary" data-fit-done>${w.done.includes(date)?'Undo completion':'Finish workout'}</button>`:''}
      <div class="pair"><button class="secondary" data-fit-edit="${esc(id)}">Edit plan</button><button class="secondary" data-fit-copy>Duplicate</button></div>
      ${w.repeat!=='once'&&!w.done.includes(date)?'<button class="addlink" data-fit-skip>Skip this date</button>':''}</div>`);
  }
  function attach(api){
    ui=api;
    document.addEventListener('submit',e=>{if(e.target.id==='fit-form'){e.preventDefault();save(e.target);}});
    document.addEventListener('input',e=>{
      if(e.target.matches('[data-count]'))updateMove(e.target.closest('.move-input'));
    });
    document.addEventListener('change',e=>{
      if(e.target.id==='fit-repeat')repeatControls();
      if(e.target.id==='fit-start'&&$('fit-repeat').value==='once'&&e.target.value){
        for(const b of $('fit-week').querySelectorAll('[data-chip]'))if((Number(b.dataset.chip)===ui.asDate(e.target.value).getDay())!==(b.getAttribute('aria-pressed')==='true'))b.click();
      }
    });
    document.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;const a=b.dataset;
      if('fitNew'in a)return edit('',a.fitNew);
      if('fitOpen'in a)return open(a.fitOpen,a.on);
      if('fitEdit'in a)return edit(a.fitEdit);
      if('fitAdd'in a){
        $('moves').insertAdjacentHTML('beforeend',move());
        const row=$('moves').lastElementChild;
        updateMove(row);row.querySelector('input').focus();row.scrollIntoView({block:'nearest'});return;
      }
      if('step'in a&&b.closest('.count-box')){
        const input=b.parentElement.querySelector('input');
        input.value=Math.min(Number(input.max),Math.max(1,Math.trunc(input.valueAsNumber||0)+Number(a.step)));
        return updateMove(b.closest('.move-input'));
      }
      if('customGoal'in a){
        const row=b.closest('.move-input'),custom=b.getAttribute('aria-pressed')!=='true';
        b.setAttribute('aria-pressed',String(custom));updateMove(row);
        row.querySelector(custom?'[data-goal-custom]':'[data-count]').focus();return;
      }
      if('fitRemove'in a)return b.closest('.move-input').remove();
      if('fitRestore'in a)return b.remove();
      if('fitDelete'in a){
        if(!b.dataset.confirm){b.dataset.confirm='yes';b.textContent='Confirm delete';return;}
        return commit(list().filter(w=>w.id!==$('fit-form').dataset.id),'Workout plan deleted');
      }
      if(!('fitDone'in a||'fitSkip'in a||'fitCopy'in a))return;
      const {id,on}=$('fit-session').dataset,w=get(id);
      if('fitCopy'in a)return edit(id,on,true);
      const prop='fitSkip'in a?'skip':'done', dates=w[prop],undo=dates.includes(on);
      commit(list().map(x=>x!==w?x:{...w,[prop]:undo?dates.filter(d=>d!==on):[...dates,on]}),undo?'Workout reopened':prop==='skip'?'Date skipped':'Workout complete');
    });
  }
  return {attach,open,page,rules,events,due,parseTarget,validCount};
})();
if(typeof module!=='undefined')module.exports=Workout;
