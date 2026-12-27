(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const native = window.Phone;
  const storeKey = 'nightshift.planner.v1';
  const weekdays = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const mondayFirst = [1,2,3,4,5,6,0];
  const paths = {
    workout:'<path d="M2 10v4m3-8v12m3-10v8M5 12h14M16 8v8m3-10v12m3-8v4"/>',
    cs2:'<circle cx="12" cy="12" r="8"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/><circle cx="12" cy="12" r="1"/>',
    youtube:'<rect x="3" y="5" width="18" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>',
    subscriptions:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18m-14 5h4"/>',
    medicine:'<path d="m5 12 7-7a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-7-7Zm3.5-3.5 7 7"/>',
    gear:'<path d="m10 3-.6 2.2-1.5.9-2.2-.5-2 3.4 1.6 1.6v2.8L3.7 15l2 3.4 2.2-.5 1.5.9.6 2.2h4l.6-2.2 1.5-.9 2.2.5 2-3.4-1.6-1.6v-2.8L20.3 9l-2-3.4-2.2.5-1.5-.9L14 3z"/><circle cx="12" cy="12" r="3.2"/>',
    bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 20c.8 1.2 3.2 1.2 4 0"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h2m3 0h2m-7 3h2"/>',
    tasks:'<rect x="4" y="4" width="16" height="17" rx="3"/><path d="m7.8 12 2.7 2.7 5.7-6"/>',
    prev:'<path d="m14.5 6-6 6 6 6"/>',next:'<path d="m9 6 6 6-6 6"/>',
    moon:'<path d="M19.8 14.2A8.2 8.2 0 0 1 9.7 4.1 8.3 8.3 0 1 0 19.8 14.2Z"/>',
    sun:'<path d="M3 17h18M5 20h14M7 15a5 5 0 0 1 10 0M12 4v3M3.7 8.7 6 11m14.3-2.3L18 11M2 14h2m16 0h2"/>',
    edit:'<path d="m14.8 5.5 3.7 3.7M4 20l4.5-1L20 7.5a1.5 1.5 0 0 0 0-2.1L18.6 4a1.5 1.5 0 0 0-2.1 0L5 15.5 4 20Z"/>',
    clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
    arrow:'<path d="M3 12h15m-4-4 4 4-4 4"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',
    repeat:'<path d="M4 12V9a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 12v3a3 3 0 0 1-3 3H5m3 3-3-3 3-3"/>',
    check:'<path d="m4.5 12.5 4.5 4.5L19 7"/>',list:'<path d="M9 7h11M9 12h11M9 17h8M4 7h.1M4 12h.1M4 17h.1"/>'
  };
  const icon = (key,size=20) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[key]}</svg>`;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pad = n => String(n).padStart(2,'0');
  const key = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const asDate = k => { const [y,m,d]=k.split('-').map(Number); const dt=new Date(y,m-1,d,12); dt.setFullYear(y); return dt; };
  const shift = (d,n) => {const t=new Date(d); t.setDate(t.getDate()+n); return t;};
  const fmt = (d,options) => d.toLocaleDateString(undefined,options);
  const today = () => key(new Date());
  const uid = () => window.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2);
  const byId = (items,id) => items.find(item => String(item.id)===String(id));
  let loadFailed=false;
  function read(){
    try {
      const raw=native ? native.read() : localStorage.getItem(storeKey);
      if(!raw || raw==='null' || raw==='{}') return Planner.initial();
      const parsed=JSON.parse(raw);
      if(!Array.isArray(parsed.sleep)||parsed.sleep.length!==7||!Array.isArray(parsed.blocks)||!Array.isArray(parsed.tasks)) throw Error();
      return parsed;
    } catch {loadFailed=true;return Planner.initial();}
  }
  const viewToday=()=>tab==='schedule'?Planner.planDate(today(),clock(),state.dayStart):today();
  const clock=()=>{const d=new Date();return pad(d.getHours())+':'+pad(d.getMinutes());};
  let navOrder=HorusPrefs.loadNavOrder(), display=HorusPrefs.loadDisplay();
  const visibleTabs=()=>navOrder.filter(id=>!display.hidden.includes(id));
  const homeTab=()=>display.hidden.includes('schedule')?visibleTabs()[0]:'schedule';
  let state=read(), tab=homeTab(), selected=viewToday(), filter='open', modal=null, lastFocus=null;
  let renderedDay=viewToday(), renderedCalendar=today(), toastTimer;
  function write(next){
    try{
      if(loadFailed) throw Error();
      const encoded=JSON.stringify(next);
      if(native){
        const rules = [...Planner.rules(next), ...Medicine.rules(next), ...Workout.rules(next)];
        if(!native.save(encoded,JSON.stringify(rules))) throw Error();
      }
      else localStorage.setItem(storeKey,encoded);
      state=next;
      return true;
    } catch{
      const message=loadFailed?'Saved data could not be loaded. Reopen the app to try again.':'Couldn’t save changes. Please try again.';
      if($('formerror')) $('formerror').textContent=message; else toast(message);
      return false;
    }
  }
  function toast(message, undo){
    clearTimeout(toastTimer);
    const el=$('toast');el.replaceChildren(document.createTextNode(message));
    if(undo){
      const b=document.createElement('button');b.className='toastundo';b.textContent='Undo';
      b.onclick=()=>{if(undo()) {el.replaceChildren();render();}};el.appendChild(b);
    }
    toastTimer=setTimeout(()=>el.replaceChildren(),undo?7000:3500);
  }
  function weekText(days){
    if(days.length===7) return 'Every day';
    const ordered=mondayFirst.filter(i=>days.includes(i));
    if(ordered.join()==='1,2,3,4,5')return 'Weekdays';
    if(ordered.join()==='6,0')return 'Weekends';
    return ordered.map(i=>weekdays[i]).join(', ');
  }
  const tabMeta = {
    schedule: ['calendar', 'Schedule', 'Schedule'],
    cs2: ['cs2', 'CS2', 'CS2'],
    medicine: ['medicine', 'Medicine', 'Medicine'],
    workout: ['workout', 'Workout', 'Workout'],
    tasks: ['tasks', 'Tasks', 'Tasks'],
    subscriptions: ['subscriptions', 'Subs', 'Subscriptions'],
    youtube: ['youtube', 'YouTube', 'YouTube']
  };
  function updateDisplay(change){
    try{display=HorusPrefs.saveDisplay({...display,...change});}
    catch{toast('Couldn’t save display settings. Please try again.');return false;}
    return true;
  }
  let filmGrain = HorusPrefs.loadGrain();
  function nav(){
    $('nav').innerHTML=`<div class="navinside">${visibleTabs().map(id=>{
      const [i,label,aria]=tabMeta[id];
      return `<button class="navitem ${tab===id?'active':''}" data-tab="${id}" aria-label="${aria}" ${tab===id?'aria-current="page"':''}>${icon(i)}${label}</button>`;
    }).join('')}</div>`;
  }
  function navOrderSheet(){
    navOrder = HorusPrefs.normalizeNavOrder(navOrder);
    const rowsHtml = navOrder.map((id,idx)=>{
      const [i,label,aria]=tabMeta[id];
      return `<div class="nav-reorder-row" data-reorder-id="${id}">
        <span class="nav-drag-handle" role="img" aria-label="Drag ${aria}" title="Drag to reorder">≡</span>
        <label class="nav-reorder-label switchline">${icon(i,18)}<span>${aria}</span>
          <input type="checkbox" role="switch" aria-label="Show ${aria}" data-show-tab="${id}">
        </label>
        <div class="nav-reorder-btns">
          <button type="button" data-nav-move="-1" data-nav-id="${id}" aria-label="Move ${aria} left" ${idx===0?'disabled':''}>↑</button>
          <button type="button" data-nav-move="1" data-nav-id="${id}" aria-label="Move ${aria} right" ${idx===navOrder.length-1?'disabled':''}>↓</button>
        </div>
      </div>`;
    }).join('');
    openSheet({kind:'nav-order'},'Bottom tabs',`<div class="fields">
      <p class="sub">Drag ≡ or tap the arrows to reorder. Keep at least one tab on. Hiding a tab keeps its data and reminders.</p>
      <div class="nav-reorder-list" id="nav-reorder-list">${rowsHtml}</div>
      <button type="button" class="secondary" data-nav-show>Show all tabs</button>
      <div class="sheetactions">
        <button type="button" class="secondary" data-nav-reset>Reset order</button>
        <button type="button" class="primary" data-close>Done</button>
      </div>
    </div>`);
    syncTabSwitches();
    bindNavDrag();
  }
  function syncTabSwitches(){
    const visible=visibleTabs();
    for(const input of document.querySelectorAll('[data-show-tab]')){
      input.checked=visible.includes(input.dataset.showTab);
      input.disabled=input.checked&&visible.length===1;
    }
    document.querySelector('[data-nav-show]').disabled=!display.hidden.length;
  }
  function changeHidden(hidden){
    if(hidden.length<navOrder.length&&updateDisplay({hidden})){
      if(hidden.includes(tab)){goTab(visibleTabs()[0]);window.scrollTo(0,0);}
      else nav();
    }
    syncTabSwitches();
  }
  function persistNavOrder(nextOrder){
    navOrder = HorusPrefs.saveNavOrder(nextOrder);
    nav();
  }
  function bindNavDrag(){
    const list=$('nav-reorder-list');if(!list)return;
    let dragged=null,startY=0,baseOrder=null,activePointer=null;
    list.addEventListener('pointerdown',e=>{
      const handle=e.target.closest('.nav-drag-handle');if(!handle)return;
      const row=handle.closest('.nav-reorder-row');if(!row)return;
      e.preventDefault();
      dragged=row;startY=e.clientY;activePointer=e.pointerId;baseOrder=[...navOrder];
      row.classList.add('dragging');
      try{handle.setPointerCapture(e.pointerId);}catch{}
    });
    list.addEventListener('pointermove',e=>{
      if(!dragged||e.pointerId!==activePointer)return;
      e.preventDefault();
      dragged.style.transform=`translateY(${e.clientY-startY}px)`;
      const siblings=[...list.querySelectorAll('.nav-reorder-row')].filter(el=>el!==dragged);
      for(const sib of siblings){
        const rect=sib.getBoundingClientRect();
        const mid=rect.top+rect.height/2;
        const idx=[...list.children].indexOf(dragged);
        const sibIdx=[...list.children].indexOf(sib);
        if(idx<sibIdx&&e.clientY>mid){list.insertBefore(sib,dragged);startY+=rect.height+7;dragged.style.transform=`translateY(${e.clientY-startY}px)`;}
        else if(idx>sibIdx&&e.clientY<mid){list.insertBefore(dragged,sib);startY-=rect.height+7;dragged.style.transform=`translateY(${e.clientY-startY}px)`;}
      }
    });
    const finish=e=>{
      if(!dragged||(e.pointerId!=null&&e.pointerId!==activePointer))return;
      dragged.classList.remove('dragging');
      dragged.style.transform='';
      const next=[...list.querySelectorAll('.nav-reorder-row')].map(el=>el.dataset.reorderId);
      dragged=null;activePointer=null;
      if(JSON.stringify(next)!==JSON.stringify(baseOrder)){
        persistNavOrder(next);
        navOrderSheet();
        toast('Tab order saved');
      }
    };
    list.addEventListener('pointerup',finish);
    list.addEventListener('pointercancel',finish);
  }
  function weekStrip(d){
    const mon=shift(d,-((d.getDay()+6)%7));
    return `<div class="weekwrap"><button class="weekarrow" data-week="-1" aria-label="Previous week">${icon('prev',17)}</button><div class="daystrip" aria-label="Days of selected week">${mondayFirst.map((_,i)=>{
      const day=shift(mon,i), val=key(day);
      return `<button class="day ${val===selected?'selected':''} ${val===viewToday()?'current':''}" data-day="${val}" aria-pressed="${val===selected}" aria-label="${esc(fmt(day,{dateStyle:'full'}))}"><small>${weekdays[day.getDay()]}</small><strong>${day.getDate()}</strong></button>`;
    }).join('')}</div><button class="weekarrow" data-week="1" aria-label="Next week">${icon('next',17)}</button></div>`;
  }
  function durationText(n){
    return [Math.floor(n/60)?Math.floor(n/60)+'h':'',n%60?n%60+'m':''].filter(Boolean).join(' ')||'0h';
  }
  function nextWakeText(access) {
    if(!access.nextWakeAlarm)return 'No wake-up alarm scheduled';
    const due=new Date(access.nextWakeAlarm);
    const time=pad(due.getHours())+':'+pad(due.getMinutes());
    return 'Next alarm · '+fmt(due,{weekday:'short',month:'short',day:'numeric'})+' · '+formatPlannerTime(time);
  }
  function sleepCard(s){
    const periods=Planner.sleepPeriods(s);
    const rows=periods.map((p,i)=>`<div class="sleeptimes"><div><div class="clocklabel">${periods.length>1?'Period '+(i+1)+' · ':''}Bedtime</div><div class="clockvalue">${esc(formatPlannerTime(p.bed))}</div></div><span class="dotted">${icon('arrow',18)}</span><div><div class="clocklabel">Wake up${p.wake<=p.bed?' · next day':''}</div><div class="clockvalue">${esc(formatPlannerTime(p.wake))}</div></div>${periods.length>1?`<span class="periodlength">${durationText(Planner.sleepDuration(p))}</span>`:''}</div>`).join('');
    return `<section class="sleepcard ${periods.length>1?'splitcard':''}" aria-label="Sleep schedule"><canvas class="sleepart" id="sky" aria-hidden="true"></canvas><div class="cardhead"><div class="cardtag">${icon('moon',15)} Sleep schedule</div><button class="sleepedit" data-sleep="${selected}" aria-label="Edit sleep schedule">${icon('edit',16)}</button></div>${rows||'<p class="nosleep">No sleep periods start this day.</p>'}<div class="sleeplength">${icon('clock',14)} ${durationText(Planner.sleepTotal(s))} of sleep${periods.length>1?' total':''}</div>${native?`<div class="sleeplength next-wake">${esc(nextWakeText(status()))}</div>`:''}</section>`;
  }
  function paintSky(canvas){
    const c=canvas instanceof HTMLCanvasElement?canvas:$('sky');if(!c)return;
    const w=c.offsetWidth,h=c.offsetHeight,ratio=Math.min(3,window.devicePixelRatio||1);
    if(!w||!h)return;
    c.width=w*ratio;c.height=h*ratio;
    const ctx=c.getContext('2d');if(!ctx)return;
    ctx.scale(ratio,ratio);
    const g=ctx.createLinearGradient(0,h,w,0);g.addColorStop(0,'#253747');g.addColorStop(.55,'#263f52');g.addColorStop(1,'#53697d');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
    let seed=539; const rand=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
    for(let i=0;i<52;i++){const x=rand()*w,y=rand()*h*.78,r=rand();ctx.fillStyle='rgba(228,239,231,'+(.16+r*.49)+')';ctx.beginPath();ctx.arc(x,y,.36+r*.65,0,Math.PI*2);ctx.fill();}
    const moonX=w*.795,moonY=h*.31,radius=Math.min(h*.103,w*.052);
    const glow=ctx.createRadialGradient(moonX,moonY,radius*.5,moonX,moonY,radius*2.6);glow.addColorStop(0,'#e3e5c71c');glow.addColorStop(1,'#dce3ce00');ctx.fillStyle=glow;ctx.fillRect(moonX-radius*3,moonY-radius*3,radius*6,radius*6);
    ctx.save();ctx.translate(moonX,moonY);ctx.rotate(-.35);
    ctx.beginPath();ctx.arc(0,0,radius,-1.48,1.48,true);
    ctx.bezierCurveTo(-radius*.44,radius*.51,-radius*.42,-radius*.59,radius*.09,-radius*.997);
    ctx.fillStyle='#f6ebc8';ctx.fill();ctx.restore();
    function ridge(points,color){ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,h);for(const [x,y] of points)ctx.lineTo(x*w,y*h);ctx.lineTo(w,h);ctx.closePath();ctx.fill();}
    ridge([[0,.9],[.16,.83],[.27,.91],[.47,.72],[.55,.73],[.64,.61],[.70,.64],[.79,.48],[.85,.54],[.93,.39],[1,.46]],'#718393');
    ridge([[0,.96],[.17,.89],[.27,.91],[.40,.82],[.48,.85],[.62,.73],[.67,.76],[.80,.62],[.86,.65],[.95,.55],[1,.58]],'#526d7d');
    ridge([[0,.91],[.12,.88],[.25,.96],[.39,.91],[.5,.91],[.63,.81],[.72,.87],[.8,.76],[.87,.76],[.94,.67],[1,.64]],'#394f60');
    ridge([[0,.96],[.13,.91],[.27,.98],[.4,.92],[.54,.96],[.63,.89],[.72,.92],[.81,.83],[.90,.86],[1,.76]],'#253f4a');
    for(let i=0;i<36;i++){
      const x=(.73+rand()*.30)*w,base=h*(.957-(x/w-.73)*.49),height=(7+rand()*18)*(w>500?1.2:1);
      ctx.fillStyle='#203b43';ctx.fillRect(x-.55,base-height*.70,1.1,height*.73);
      for(let j=0;j<3;j++){const tip=base-height+j*height*.19,half=height*(.09+j*.023);ctx.beginPath();ctx.moveTo(x,tip);ctx.lineTo(x-half,tip+height*.48);ctx.lineTo(x+half,tip+height*.48);ctx.fill();}
    }
    const fade=ctx.createLinearGradient(0,0,w*.80,0);fade.addColorStop(0,'#1b2e40dd');fade.addColorStop(.58,'#1e34477d');fade.addColorStop(1,'#20344700');ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
  }
  function calendarEvents(selected){
    const d=asDate(selected);
    const i=d.getDay();
    const events=Planner.sleepEvents(state,selected).map(e=>({
      actionKey:`sleep:${e.date}:${e.kind}:${e.period}`,title:e.kind==='bed'?'Bedtime':'Wake up',time:e.time,kind:e.kind,edit:'sleep',id:e.date,period:e.period,
      detail:[e.count>1?'Sleep period '+e.period:'Sleep schedule',e.date!==selected?'Started yesterday':'',e.chime?'Chime':e.alarm?'Alarm':''].filter(Boolean).join(' · ')
    }));
    for(const b of state.blocks) if(b.date?b.date===selected:b.days.includes(i)&&!b.skippedDates?.includes(selected))events.push({actionKey:'block:'+b.id,title:b.title,time:b.time,detail:b.date?'One-time routine':weekText(b.days),kind:'block',edit:'block',id:b.id,seriesId:b.seriesId});
    for(const t of state.tasks) if(!t.done&&t.date===selected&&t.time)events.push({title:t.title,time:t.time,detail:'Task',kind:'task',edit:'task',id:t.id});
    events.push(...Workout.events(state,selected));
    const attached=new Map();
    for(const dose of Medicine.timeline(state,selected)){
      if(!dose.parentKey){events.push(dose);continue;}
      if(!attached.has(dose.parentKey))attached.set(dose.parentKey,[]);
      attached.get(dose.parentKey).push(dose);
    }
    events.sort((a,b)=>(a.time||'24:00').localeCompare(b.time||'24:00'));
    return events.map(event=>({...event,doses:attached.get(event.actionKey)||[]}));

  }
  function timelineRow(e){
    const action=`<button class="event" data-${e.edit}="${esc(e.id)}"><span class="eventtime">${esc(formatPlannerTime(e.time))}</span><span class="eventicon evt-${e.kind}">${icon(({bed:'moon',wake:'sun',block:'repeat',task:'tasks',medicine:'medicine',workout:'workout'})[e.kind],17)}</span><span class="eventtext"><strong>${esc(e.title)}</strong><small>${esc(e.detail)}</small></span><span class="chev">${icon('next',15)}</span></button>`;
    const pills=e.doses.map(dose=>`<button class="linked-pill" data-medicine="${esc(dose.id)}" aria-label="${esc(dose.title+' · '+dose.detail)}">${icon(dose.taken?'check':'medicine',13)}<span>${esc(dose.title)}</span></button>`).join('');
    return `<div class="timeline-row" data-event-date="${e.on}" data-timeline-time="${esc(e.time)}">${action}${pills?`<div class="linked-pills">${pills}</div>`:''}</div>`;
  }
  function schedule(){
    const d=asDate(selected),now=selected===viewToday(),start=state.dayStart||'00:00';
    const windowRows=Planner.timelineWindow(selected,start,calendarEvents,now?today():selected);
    const events=Planner.rotateTimeline(windowRows,display.startWith);
    const rotated=events!==windowRows;
    const caption=rotated?'Starts with '+events[0].title:start==='00:00'?'':'Starts '+formatPlannerTime(start);
    let prior=selected,previousTime='';
    const rows=events.map(e=>{
      let divider='';
      const dateLabel=()=>esc(fmt(asDate(e.on),{weekday:'short',month:'short',day:'numeric'}));
      if(!e.time&&prior!=='anytime'&&(rotated||start!=='00:00'))divider='<div class="day-divider">Anytime · '+dateLabel()+'</div>';
      else if(e.time&&(e.on!==prior||e.time<previousTime)){
        const earlier=e.on<prior||(e.on===prior&&e.time<previousTime);
        divider='<div class="day-divider">'+(earlier?'Earlier · ':'')+dateLabel()+'</div>';
      }
      prior=e.time?e.on:'anytime';
      previousTime=e.time;
      return divider+timelineRow(e);
    }).join('');
    return `<div class="intro"><div><h1>${now?'Today':esc(fmt(d,{weekday:'long'}))}</h1><p class="sub">${esc(fmt(d,now?{weekday:'long',month:'long',day:'numeric'}:{month:'long',day:'numeric',year:'numeric'}))}</p></div>${now?'':'<button class="datego" data-today>Today</button>'}</div>${weekStrip(d)}${sleepCard(Planner.sleepFor(state,selected))}<section><div class="sectionhead"><div><h2>Timeline</h2>${caption?'<p class="hint">'+esc(caption)+'</p>':''}</div><button class="addlink" data-block="">${icon('plus',17)} Add routine</button></div><div class="timeline">${rows||'<p class="med-no-doses">No events in this day.</p>'}</div></section>`;
  }
  function cadence(t){
    if(t.unit==='none'||!t.unit)return '';
    const n=Number(t.interval)||1;return n===1?'Every '+t.unit:'Every '+n+' '+t.unit+'s';
  }
  function taskSummary(t){
    const pieces=[];
    if(t.date){
      const dateName=t.date===today()?'Today':fmt(asDate(t.date),{month:'short',day:'numeric',...(asDate(t.date).getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})});
      pieces.push(!t.done&&t.date<today()?'Overdue · '+dateName:dateName);
    }
    if(t.time&&t.date)pieces.push(formatPlannerTime(t.time));
    if(cadence(t))pieces.push(cadence(t));
    if(!t.done&&t.date&&t.time) pieces.push(t.alert?'Reminder on':'Reminder off');
    return pieces.join(' · ')||'No due date';
  }
  function tasks(){
    const completed=filter==='done',rows=state.tasks.filter(t=>Boolean(t.done)===completed).sort((a,b)=>((a.date||'9999')+(a.time||'24:00')).localeCompare((b.date||'9999')+(b.time||'24:00')));
    return `<div class="intro"><div><h1>Tasks</h1><p class="sub">${esc(fmt(new Date(),{weekday:'long',month:'long',day:'numeric'}))}</p></div><button class="primary" data-task="">${icon('plus',17)} Add task</button></div><div class="filters" role="group" aria-label="Task filter">${[['open','Open'],['done','Completed']].map(([k,n])=>`<button class="filter ${filter===k?'selected':''}" data-filter="${k}" aria-pressed="${filter===k}">${n}</button>`).join('')}</div><section class="tasklist" aria-label="${completed?'Completed tasks':'Open tasks'}">${rows.length?rows.map(t=>`<div class="taskrow ${t.done?'completed':''}"><button class="taskcheck" data-toggle="${esc(t.id)}" aria-label="${t.done?'Reopen':'Complete'} ${esc(t.title)}"><span class="checkboxdraw">${t.done?icon('check',17):''}</span></button><button class="tasktext" data-task="${esc(t.id)}"><strong>${esc(t.title)}</strong><small class="${!t.done&&t.date&&t.date<today()?'overdue':''}">${esc(taskSummary(t))}</small></button><button class="taskeditchev chev" data-task="${esc(t.id)}" aria-label="Edit ${esc(t.title)}">${icon('next',15)}</button></div>`).join(''):`<div class="empty"><div class="emptyicon">${icon(completed?'check':'list',24)}</div><h2>${completed?'No completed tasks':'No open tasks'}</h2><p>${completed?'Completed one-time tasks appear here.':'Add a task to start your list.'}</p></div>`}</section>`;
  }
  function subscriptionPage(){
    const rows=[...(state.subscriptions||[])].sort((a,b)=>(Subscriptions.expires(a)+(a.startTime||'')).localeCompare(Subscriptions.expires(b)+(b.startTime||'')));
    const dateLabel=(value,time)=>esc(fmt(asDate(value),{month:'short',day:'numeric',year:'numeric'})+(time?' · '+formatPlannerTime(time):''));
    return `<div class="intro"><div><h1>Subscriptions</h1></div><button class="primary" data-subscription="">${icon('plus',17)} Add</button></div>
      <section class="tasklist" aria-label="Subscriptions">${rows.length?rows.map(item=>`<button class="sub-entry" data-subscription="${esc(item.id)}"><strong>${esc(item.name)}</strong><b data-countdown="${esc(item.id)}">${Subscriptions.countdown(item)}</b><small>Ends ${dateLabel(Subscriptions.expires(item),item.startTime)}</small></button>`).join(''):`<div class="empty"><div class="emptyicon">${icon('subscriptions',24)}</div><h2>No subscriptions yet</h2><p>Add a start date and duration to track time remaining.</p></div>`}</section>`;
  }
  function subscriptionForm(id){
    const now=new Date();
    const item=byId(state.subscriptions||[],id)||{name:'',start:today(),startTime:pad(now.getHours())+':'+pad(now.getMinutes()),duration:1,unit:'month'};
    openSheet({kind:'subscription',id},id?'Edit subscription':'Add subscription',formBody(
      field('titlefield','Subscription name','text',item.name,'required maxlength="160" placeholder="e.g. Codex Pro"')+
      field('substart','Purchase date','date',item.start,'required max="9999-12-31"')+
      field('subtime','Purchase time','time',item.startTime||'',id?'':'required')+
      `<div class="pair">${field('subduration','Duration','number',item.duration,'required min="1" max="999" step="1"')}<div class="field"><label for="subunit">Unit</label><select class="control" id="subunit">${['day','week','month','year'].map(unit=>`<option value="${unit}" ${unit===item.unit?'selected':''}>${unit[0].toUpperCase()+unit.slice(1)}s</option>`).join('')}</select></div></div>`,!!id));
  }
  function saveSubscription(){
    const name=$('titlefield').value.trim();
    if(!name)return fail('Enter a subscription name.','titlefield');
    const id=modal.id||uid(), startTime=$('subtime').value;
    const item={id,name,start:$('substart').value,...(startTime?{startTime}:{}),duration:Number($('subduration').value),unit:$('subunit').value};
    if(!/^\d{4}-\d{2}-\d{2}$/.test(item.start))return fail('Choose a purchase date.','substart');
    if(!modal.id&&!startTime)return fail('Choose a purchase time.','subtime');
    if(!Number.isInteger(item.duration)||item.duration<1||item.duration>999)return fail('Enter a duration from 1 to 999.','subduration');
    if(!/^\d{4}-/.test(Subscriptions.expires(item)))return fail('Choose an earlier end date.','subduration');
    const list=state.subscriptions||[];
    if(write({...state,subscriptions:modal.id?list.map(old=>old.id===id?item:old):[...list,item]})){
      closeSheet();render();toast('Subscription saved');
    }
  }
  function render(){
    nav();
    $('content').innerHTML=tab==='workout'?Workout.page(selected):tab==='cs2'?Tracker.page():tab==='youtube'?YouTubeTracker.page():tab==='subscriptions'?subscriptionPage():tab==='medicine'?Medicine.renderPage(state,selected):tab==='schedule'?schedule():tasks();
    if(tab==='schedule'){paintSky();dimPastTimeline();}
    if(tab==='medicine')for(const strip of document.querySelectorAll('.med-cal-scroll')){
      const cell=strip.querySelector('[data-med-date="'+strip.dataset.focusDate+'"]');
      if(cell)strip.scrollLeft=cell.getBoundingClientRect().right-strip.getBoundingClientRect().right+24;
    }
  }
  function selection(kind,id){
    return kind==='block'?byId(state.blocks,id):byId(state.tasks,id);
  }
  function field(id,label,type,value,attrs=''){
    return `<div class="field"><label for="${id}">${label}</label><input id="${id}" class="control" type="${type}" value="${esc(value)}" ${attrs}></div>`;
  }
  function switches(id,label,checked){
    return `<label class="switchline"><span>${label}</span><input id="${id}" type="checkbox" role="switch" ${checked?'checked':''}></label>`;
  }
  function dayChips(days){
    return `<div class="daypresets"><button type="button" data-preset="all">Every day</button><button type="button" data-preset="weekdays">Weekdays</button><button type="button" data-preset="weekends">Weekends</button></div><div class="chips" role="group" aria-label="Days of the week">${mondayFirst.map(i=>`<button type="button" aria-label="${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][i]}" class="chip ${days.includes(i)?'selected':''}" data-chip="${i}" aria-pressed="${days.includes(i)}">${weekdays[i]}</button>`).join('')}</div>`;
  }
  function openSheet(info,title,body){
    if(!modal)lastFocus=document.activeElement;
    modal=info;$('overlay').hidden=false;document.body.classList.add('frozen');
    $('overlay').innerHTML=`<section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheettitle"><div class="handle"></div><div class="sheethead"><h2 id="sheettitle">${title}</h2><button type="button" class="round" data-close aria-label="Close">${icon('close',19)}</button></div>${body}</section>`;
    $('sheettitle').setAttribute('tabindex','-1');$('sheettitle').focus({preventScroll:true});
  }
  function closeSheet(){
    if(!modal)return false;
    modal=null;$('overlay').hidden=true;$('overlay').replaceChildren();document.body.classList.remove('frozen');lastFocus?.focus?.({preventScroll:true});lastFocus=null;return true;
  }
  function formBody(fields,canDelete=false){
    return `<form id="editor" class="fields">${fields}<div class="error" id="formerror" role="alert"></div><div class="sheetactions">${canDelete?'<button type="button" class="danger" data-delete>Delete</button>':''}<button class="primary" type="submit">Save</button></div></form>`;
  }
  function scopePicker(mode,day){
    return `<div class="field"><span class="fieldtitle">Applies to</span><div class="scope" role="group" aria-label="Schedule scope">${[['date','This date'],['weekly','Weekly']].map(([value,label])=>`<button type="button" data-scope="${value}" aria-pressed="${value===mode}" class="${value===mode?'selected':''}">${label}</button>`).join('')}</div><p class="hint" id="scopehint" data-day="${day}">${mode==='date'?esc(fmt(asDate(day),{dateStyle:'full'})):'Changes repeat on the selected days.'}</p></div>`;
  }
  function periodEditor(p,index,rowNumber){
    const suffix=rowNumber?'-'+rowNumber:'';
    const duration=Planner.sleepDuration(p);
    return `<fieldset class="sleep-period" data-period-id="${esc(p.id||'')}" data-suffix="${suffix}">
      <legend>Sleep period ${index+1}</legend>
      <div class="pair">${field('bed'+suffix,'Bedtime','time',p.bed,'required')}${field('wake'+suffix,'Wake up','time',p.wake,'required')}</div>
      <p class="hint" id="wakehint${suffix}"></p>
      <div class="pair">${field('hours'+suffix,'Duration · hours','number',Math.floor(duration/60),'min="0" max="24" step="1" inputmode="numeric" required')}${field('minutes'+suffix,'Minutes','number',duration%60,'min="0" max="59" step="1" inputmode="numeric" required')}</div>
      <div class="period-alarms">${switches('bedAlert'+suffix,'Bedtime chime',p.bedAlert)}${switches('wakeAlarm'+suffix,'Wake-up alarm',p.wakeAlarm)}</div>
      <details class="sleep-reminders" ${p.wakeAlert?'open':''}><summary>Wake-up notification</summary>${switches('wakeAlert'+suffix,'Wake-up reminder',p.wakeAlert)}</details>
      <button type="button" class="remove-period" data-remove-period>Remove period</button>
    </fieldset>`;
  }
  function periodRows(){
    return [...$('periods').querySelectorAll('.sleep-period')];
  }
  function enteredDuration(suffix){
    const h=$('hours'+suffix).valueAsNumber, m=$('minutes'+suffix).valueAsNumber;
    return Number.isInteger(h)&&Number.isInteger(m)&&h>=0&&m>=0&&m<60?h*60+m:NaN;
  }
  function readPeriod(row){
    const s=row.dataset.suffix, id=row.dataset.periodId;
    const bed=$('bed'+s).value, wake=$('wake'+s).value;
    return {...(id?{id}:{}),bed,wake,...(bed===wake&&enteredDuration(s)===1440?{fullDay:true}:{}),
      bedAlert:$('bedAlert'+s).checked,wakeAlert:$('wakeAlert'+s).checked,
      wakeAlarm:$('wakeAlarm'+s).checked};
  }
  function updateSleepSummary(){
    let total=0;
    periodRows().forEach((row,i)=>{
      const s=row.dataset.suffix, p=readPeriod(row);
      row.querySelector('legend').textContent='Sleep period '+(i+1);
      row.querySelector('[data-remove-period]').setAttribute('aria-label','Remove sleep period '+(i+1));
      const overnight=p.wake<p.bed||p.fullDay;
      $('wakehint'+s).textContent=p.bed&&p.wake?(overnight?'Wake-up is on the following day.':'Wake-up is on the same day.'):'';
      total+=Planner.sleepDuration(p);
    });
    $('sleep-total').textContent=durationText(total)+' total';
  }
  function changeSleepTime(input,row){
    const suffix=row.dataset.suffix;
    const bed=$('bed'+suffix), wake=$('wake'+suffix);
    if((input===bed||input===wake) && bed.value && wake.value){
      const n=Planner.sleepDuration({bed:bed.value,wake:wake.value});
      $('hours'+suffix).value=String(Math.floor(n/60));
      $('minutes'+suffix).value=String(n%60);
    }else if(input===$('hours'+suffix)||input===$('minutes'+suffix)){
      const n=enteredDuration(suffix);
      if(bed.value && n>0 && n<=1440) wake.value=Planner.wakeAfter(bed.value,n);
    }
    updateSleepSummary();
  }
  function addSleepPeriod(){
    const rows=periodRows();
    const last=rows.length?readPeriod(rows[rows.length-1]):null;
    const bed=last?.bed?Planner.wakeAfter(last.bed,720):'23:00';
    const p={id:uid(),bed,wake:Planner.wakeAfter(bed,240)};
    $('periods').insertAdjacentHTML('beforeend',periodEditor(p,rows.length,modal.nextRow++));
    updateSleepSummary();
    const row=$('periods').lastElementChild;
    row.querySelector('input').focus();
  }
  function sleepForm(k){
    const index=asDate(k).getDay(),periods=Planner.sleepPeriods(Planner.sleepFor(state,k));
    const overridden=!!state.sleepOverrides?.[k],mode=overridden?'date':'weekly';
    openSheet({kind:'sleep',id:k,scope:mode,nextRow:periods.length},'Edit sleep',formBody(
      `${scopePicker(mode,k)}<div class="field" id="weeklyfields" ${mode==='date'?'hidden':''}><span class="fieldtitle">Days these periods start</span>${dayChips([index])}</div>
      <div class="periods-head"><h3>Sleep periods</h3><output id="sleep-total" aria-live="polite"></output></div>
      <p class="hint">Bedtime and wake-up save independently. Editing duration moves wake-up. Valid times save automatically.</p>
      <output id="sleep-save-status" aria-live="polite"></output><div id="periods">${periods.map((p,i)=>periodEditor(p,i,i)).join('')}</div>
      <button type="button" class="secondary add-period" data-add-period>${icon('plus',16)} Add sleep period</button>
      ${overridden?'<button type="button" class="secondary" data-revert>Use weekly schedule</button>':''}`
    ));
    updateSleepSummary();
    if(native)$('sleep-save-status').textContent=nextWakeText(status());
  }
  function blockForm(id,on=selected){
    const selected=!id&&state.dayStart>'09:00'?key(shift(asDate(on),1)):on;
    const b=selection('block',id)||{title:'',time:'09:00',days:[asDate(selected).getDay()],alert:false,date:selected};
    const mode=b.date?'date':'weekly',k=b.date||selected;
    const series = b.seriesId && byId(state.blocks,b.seriesId);
    const weeklyDays = series ? series.days : b.days;
    openSheet({kind:'block',id,scope:mode,on},id?'Edit routine':'Add routine',formBody(
      `${field('titlefield','Routine name','text',b.title,'maxlength="160" required placeholder="e.g. Morning walk"')}${field('time','Start time','time',b.time,'required')}${scopePicker(mode,k)}<div class="field" id="weeklyfields" ${mode==='date'?'hidden':''}><span class="fieldtitle">Repeat on</span>${dayChips(weeklyDays?.length?weeklyDays:[asDate(k).getDay()])}</div>${switches('alert','Remind me at this time',b.alert)}`,!!id));
  }
  function setScope(scope){
    modal.scope=scope;
    document.querySelectorAll('[data-scope]').forEach(el=>{const active=el.dataset.scope===scope;el.setAttribute('aria-pressed',String(active));el.classList.toggle('selected',active);});
    $('weeklyfields').hidden=scope==='date';
    const hint=$('scopehint'),b=modal.kind==='block'&&selection('block',modal.id);
    const text=scope==='weekly'?'Changes repeat on the selected days.':fmt(asDate(hint.dataset.day),{dateStyle:'full'});
    hint.textContent=b&&!b.date&&scope==='date'?text+'. Other dates keep the weekly routine.':text;
  }
  function taskForm(id){
    const t=selection('task',id)||{title:'',date:'',time:'',unit:'none',interval:1,alert:false};
    openSheet({kind:'task',id},id?'Edit task':'Add task',formBody(
      `${field('titlefield','Task name','text',t.title,'maxlength="160" required placeholder="e.g. Book appointment"')}<div class="pair">${field('date','Due date','date',t.date)}${field('time','Time','time',t.time)}</div><p class="hint">Leave the date and time empty for an anytime task.</p><div class="field"><label for="unit">Repeat</label><select id="unit" class="control">${[['none','Doesn’t repeat'],['day','Days'],['week','Weeks'],['month','Months']].map(([v,label])=>`<option value="${v}" ${t.unit===v?'selected':''}>${label}</option>`).join('')}</select></div><div id="intervalwrap" ${t.unit==='none'?'hidden':''}>${field('interval','Repeat every '+(t.unit==='none'?'':t.unit+'(s)'),'number',t.interval||1,'min="1" max="999" step="1" required')}</div>${switches('alert','Remind me when due',t.alert)}`,!!id));
  }
  function status(){
    if(!native)return {allowed:false,exact:false};
    try{return JSON.parse(native.status())||{};}catch{return {};}
  }
  const palette=[['Mint',''],['Ocean',205],['Blue',226],['Violet',267],['Rose',330],['Coral',8],['Amber',38]];
  function tint(hue){
    const root=document.documentElement;
    root.classList.toggle('tinted',hue!==''&&hue!=null);
    root.style.setProperty('--hue',String(hue===''||hue==null?156:hue));
    document.querySelectorAll('[data-tint]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tint===String(hue??''))));
    const color=getComputedStyle(root).backgroundColor;
    document.querySelector('meta[name="theme-color"]').content=color;
    if(native?.barColor)native.barColor(color);
  }
  function widgetMenu(){
    const items=native?.widgetList?JSON.parse(native.widgetList()):[];
    openSheet({kind:'widgets'},'Widgets',`<div class="fields"><p class="sub">Choose a home screen widget to edit. Set defaults for widgets you add later.</p>
      ${items.map(item=>`<button class="secondary" data-widget-id="${item.id}">${esc(item.label)} · #${item.id}</button>`).join('')}
      <button class="primary" data-widget-id="0">New widget defaults</button><p class="hint">Touch and hold the home screen, select Widgets, then choose Horus 0.1%, Wide or Tall. Tap Edit on a widget to customize it anytime.</p></div>`);
  }
  function startOptions(){
    const choices=new Map([['','Automatic'],['wake','Wake up'],['bed','Bedtime']]);
    function add(kind,item,title,category){
      const key=Planner.activityKey({...item,kind});
      if(item.time&&!choices.has(key))choices.set(key,title+' · '+category+' · '+formatPlannerTime(item.time));
    }
    for(const block of state.blocks)if(!block.seriesId)add('block',block,block.title,'Routine');
    for(const block of state.blocks)if(block.seriesId)add('block',block,block.title,'Routine');
    for(const task of state.tasks)if(task.date&&!task.done)add('task',task,task.title,'Task');
    for(const workout of state.workouts||[])add('workout',workout,workout.title,'Workout');
    for(const med of state.medicines||[])if(!med.finishedOn){
      for(const dose of med.doses)if(!dose.attach)add('medicine',dose,med.name,'Medicine');
    }
    if(!choices.has(display.startWith))choices.set(display.startWith,'Unavailable · using Automatic');
    return [...choices].map(([key,label])=>`<option value="${esc(key)}" ${display.startWith===key?'selected':''}>${esc(label)}</option>`).join('');
  }
  function settings(){
    const s=status();
    const volumeAvailable = native && Number.isInteger(s.notifVolume) && Number.isInteger(s.notifVolumeMax) && s.notifVolumeMax > 0;
    openSheet({kind:'settings'},'Settings',`<div class="fields">
      <h3>Schedule</h3>
      <div class="field start-choice"><label for="start-with">Start day with</label>
        <select class="control" id="start-with">${startOptions()}</select>
        <p class="hint">Show this activity first. On days without it, use Automatic. Times and reminders stay the same.</p>
      </div>
      ${field('day-start','Day starts at','time',state.dayStart||'00:00','required')}
      <p class="hint">This time sets the day boundary and the starting point for Automatic.</p>
      <button class="secondary" data-nav-order>Reorder or hide bottom tabs</button>
      <button class="secondary" data-widgets>Widgets</button>
      <h3>Appearance</h3><div class="field"><span class="fieldtitle">App color</span><div class="swatches">${palette.map(([name,h])=>`<button data-tint="${h}" aria-label="${name}" style="--color:hsl(${h===''?156:h},60%,51%)"></button>`).join('')}</div>
      <input class="huebar" type="range" id="custom-hue" aria-label="Custom color" min="0" max="359" value="${Number(state.hue===''?156:state.hue??156)}"></div>
      <div class="field volume-field"><div class="volume-label"><label for="grain-intensity">Background film grain</label><output id="grain-output" for="grain-intensity">${filmGrain.intensity===0?'Off':filmGrain.intensity+'%'}</output></div><input type="range" id="grain-intensity" min="0" max="100" step="5" value="${filmGrain.intensity}"><div class="scope" role="group" aria-label="Grain size">${HorusPrefs.GRAIN_SIZES.map(sz=>`<button type="button" data-grain-size="${sz}" class="${filmGrain.size===sz?'selected':''}" aria-pressed="${filmGrain.size===sz}">${sz[0].toUpperCase()+sz.slice(1)}</button>`).join('')}</div><p class="hint">Subtle static grain overlay across the app background. Set to 0% to turn off.</p></div>
      ${PlannerPreferences.appearanceFields()}
      <h3>Reminders</h3>
      <div class="settingrow"><div><strong>Notifications</strong><p class="statuslabel">${!native?'Available in the Android app':s.allowed?'Allowed':'Permission needed'}</p></div>${native&&!s.allowed?'<button class="secondary" data-permission="notifications">Enable</button>':''}</div>
      <div class="divider"></div>
      <div class="settingrow"><div><strong>Bedtime chime</strong><p class="statuslabel">One short chime at notification volume.</p></div>${native? (s.bedtimeAllowed?'<button class="secondary" data-test-bedtime>Test chime</button>':'<button class="secondary" data-permission="bedtime">Enable</button>'):''}</div>
      <div class="field"><span class="fieldtitle">Reminder sound</span><p class="soundname">${esc(s.soundName||'System default')}</p>${native?'<div class="pair"><button class="secondary" data-sound="tone">Choose tone</button><button class="secondary" data-sound="song">Choose song</button></div>':'<p class="hint">Choose a tone or song in the Android app.</p>'}</div>
      ${volumeAvailable?`<div class="field volume-field"><div class="volume-label"><label for="notification-volume">Notification volume</label><output id="volume-output" for="notification-volume">${s.notifVolume} / ${s.notifVolumeMax}</output></div><input type="range" id="notification-volume" min="0" max="${s.notifVolumeMax}" step="1" value="${s.notifVolume}" ${s.volumeFixed?'disabled':''}><p class="hint">${s.volumeFixed?'Your phone controls this volume.':'Changes your phone’s notification volume. Android may link it to the ringer.'} Sleep alarms use the phone’s alarm volume.</p></div>`:''}
      <div class="divider"></div>
      <div class="settingrow"><div><strong>Precise timing</strong><p class="statuslabel">${!native?'Available in the Android app':s.exact?'Allowed':'Android may delay reminders'}</p></div>${native&&!s.exact?'<button class="secondary" data-permission="exact">Enable</button>':''}</div>
      ${native?`<div class="settingrow"><div><strong>Wake-up alarms</strong><p class="statuslabel">${!s.exact?'Allow precise timing for ringing alarms. Without it, Android schedules a regular reminder.':!s.alarmAllowed?'Enable the Sleep alarms notification channel.':s.alarmVolume===0?'Alarm volume is muted. Raise it below.':'Ready · rings until dismissed or for up to 10 minutes'}</p></div>${!s.alarmAllowed?'<button class="secondary" data-permission="alarm">Enable</button>':s.exact&&native.testWakeAlarm?'<button class="secondary" data-test-wake>Test alarm</button>':''}</div>`:''}
      <div class="field"><span class="fieldtitle">Wake-up alarm sound</span><p class="soundname">${esc(s.alarmSoundName||'System alarm default')}</p>${native?'<div class="pair"><button class="secondary" data-alarm-sound="tone">Choose alarm tone</button><button class="secondary" data-alarm-sound="song">Choose alarm song</button></div>':'<p class="hint">Choose a tone or song in the Android app.</p>'}</div>
      ${PlannerPreferences.alarmFields(s)}
      ${native?'<button class="primary" data-test>Send test notification</button>':''}</div>`);
    tint(state.hue);
  }
  function fail(message,id){
    if(modal?.kind==='sleep')$('sleep-save-status').textContent=message;
    $('formerror').textContent=message;if(id)$(id).focus();return false;
  }
  function saveForm(auto=false){
    if(modal.kind==='subscription')return saveSubscription();
    const {kind,id}=modal;
    const record=kind==='sleep'?null:selection(kind,id);
    const next={...state};
    const days=[...document.querySelectorAll('[data-chip][aria-pressed="true"]')].map(el=>Number(el.dataset.chip));
    if(kind!=='task'&&modal.scope==='weekly'&&!days.length)return fail('Choose at least one day.');
    const title=$('titlefield')?.value.trim();
    if(kind!=='sleep'&&!title)return fail('Enter a name.','titlefield');
    let wantsAlarm=false;
    let wantsChime=false;
    let wantsReminder=false;
    if(kind==='sleep'){
      const rows=periodRows();
      const periods=rows.map(readPeriod);
      for(let i=0;i<rows.length;i++){
        const suffix=rows[i].dataset.suffix, n=enteredDuration(suffix);
        if(!(n>0&&n<=1440)||Planner.sleepDuration(periods[i])!==n) {
          return fail('Choose a duration from 1 minute to 24 hours for period '+(i+1)+'.','hours'+suffix);
        }
      }
      const [first,...extra]=periods;
      const s=first?{...first,extra}:{noSleep:true};
      wantsAlarm=periods.some(p=>p.wakeAlarm);
      wantsChime=periods.some(p=>p.bedAlert);
      wantsReminder=periods.some(p=>p.wakeAlert);
      if(modal.scope==='date'){
        next.sleepOverrides={...state.sleepOverrides,[id]:s};
      }else{
        next.sleep=state.sleep.map((old,i)=>days.includes(i)?s:old);
        if(days.includes(asDate(id).getDay())&&state.sleepOverrides?.[id]){
          next.sleepOverrides={...state.sleepOverrides};delete next.sleepOverrides[id];
        }
      }
      const conflict=Planner.sleepConflict(next,modal.scope==='date'?{date:id}:{days},state);
      if(conflict)return fail(conflict);
    }else{
      wantsReminder=$('alert').checked;
      const prop=kind==='task'?'tasks':'blocks';
      let item;
      if(kind==='block'){
        item={...record,id:id||uid(),title,time:$('time').value,date:modal.scope==='date'?$('scopehint').dataset.day:'',days:modal.scope==='date'?[]:days,alert:$('alert').checked};
      }else{
        const date=$('date').value,time=$('time').value,unit=$('unit').value,alert=$('alert').checked;
        if(!date&&(time||unit!=='none'||alert))return fail('Choose a due date for this task.','date');
        if(alert&&!time)return fail('Choose a time for the reminder.','time');
        const interval=unit==='none'?1:Number($('interval').value);
        if(unit!=='none'&&(!Number.isInteger(interval)||interval<1||interval>999))return fail('Choose a repeat interval from 1 to 999.','interval');
        const anchor=(record&&record.date===date&&record.unit===unit&&record.interval===interval)?record.anchor||date:date;
        item={...record,id:id||uid(),title,date,time,unit,interval,anchor,alert,done:record?.done||false};
      }
      if(kind==='block'&&record&&!record.date&&modal.scope==='date'){
        const skippedDates=[...new Set([...(record.skippedDates||[]),item.date])];
        const weekly=state.blocks.map(b=>b===record?{...b,skippedDates}:b);
        next.blocks=[...weekly,{id:uid(),seriesId:record.id,title:item.title,date:item.date,time:item.time,days:[],alert:item.alert}];
      }else if(kind==='block'&&record?.seriesId&&modal.scope==='weekly'&&byId(state.blocks,record.seriesId)){
        next.blocks=state.blocks.filter(block=>block.id!==record.id).map(block=>{
          if(block.id!==record.seriesId) return block;
          return {...block,title:item.title,time:item.time,days:item.days,alert:item.alert,
            skippedDates:(block.skippedDates||[]).filter(date=>date!==record.date)};
        });
      }else{
        next[prop]=id?state[prop].map(r=>String(r.id)===id?item:r):[...state[prop],item];
      }
    }
    if(write(next)){
      if(auto){
        $('formerror').textContent='';
        const access=native?status():{};
        const needsAccess=native&&(wantsChime&&!access.bedtimeAllowed||wantsReminder&&!access.allowed||wantsAlarm&&(!access.exact||!access.alarmAllowed));
        $('sleep-save-status').innerHTML=needsAccess?'Saved · <button type="button" class="addlink" data-sleep-permission>Enable reminders in Settings</button>':wantsAlarm&&native?'Saved · '+esc(nextWakeText(access)):'Saved';
        render();return true;
      }
      closeSheet();render();
      const access=native?status():{};
      if(native&&(wantsChime&&!access.bedtimeAllowed||wantsReminder&&!access.allowed||wantsAlarm&&(!access.exact||!access.alarmAllowed)))settings();
      else toast(kind==='sleep'?'Sleep schedule saved':kind==='block'?'Routine saved':'Task saved');
    }
  }
  function deletePrompt(){
    const {kind,scope}=modal;
    let id=modal.id,r=selection(kind,id);
    if(kind==='block' && scope==='weekly' && r.seriesId && byId(state.blocks,r.seriesId)){
      id=r.seriesId;r=selection(kind,id);
    }
    const skip=kind==='block'&&!r.date&&scope==='date';
    const date=kind==='block'?$('scopehint').dataset.day:null;
    const detail=skip?'Remove this occurrence on '+fmt(asDate(date),{dateStyle:'full'})+'? Other dates keep the weekly routine.':kind==='block'&&!r.date?'This removes the weekly routine from every day it repeats.':'';
    openSheet({kind:'delete',type:kind,id,skip,date,scope},skip?'Skip this date?':kind==='block'?'Delete routine?':'Delete task?',`<div class="fields"><p>${esc(r.title)}</p>${detail?`<p class="hint">${esc(detail)}</p>`:''}<div class="error" role="alert" id="formerror"></div><div class="sheetactions"><button class="primary" data-keep>Keep</button><button class="danger" data-confirmdelete>${skip?'Skip date':'Delete'}</button></div></div>`);
  }
  function deleteRecord(){
    const {type,id,skip,date}=modal,prop=type==='task'?'tasks':'blocks';
    const list=skip?state.blocks.map(b=>String(b.id)===id?{...b,skippedDates:[...new Set([...(b.skippedDates||[]),date])]}:b):state[prop].filter(r=>String(r.id)!==id && r.seriesId!==id);
    if(write({...state,[prop]:list})){closeSheet();render();toast(skip?'Routine skipped for this date':type==='task'?'Task deleted':'Routine deleted');}
  }
  function toggleTask(id){
    const old=byId(state.tasks,id);if(!old)return;
    const next=old.done?{...old,done:false}:Planner.complete({...old},today());
    if(!write({...state,tasks:state.tasks.map(t=>t===old?next:t)}))return;
    render();
    toast(old.done?'Task reopened':next.done?'Task completed':'Next due '+fmt(asDate(next.date),{month:'short',day:'numeric'}),()=>{
      const current=byId(state.tasks,id);if(JSON.stringify(current)!==JSON.stringify(next))return false;
      return write({...state,tasks:state.tasks.map(t=>t===current?old:t)});
    });
  }
  function displayTheme(choice){
    document.documentElement.dataset.theme = choice;
    tint(state.hue);

    for(const button of document.querySelectorAll('[data-theme-choice]')){
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === choice));
    }
  }
  function selectTheme(choice){
    try {
      if(native && typeof native.setNightTheme === 'function'){
        if(!native.setNightTheme(choice === 'night')) throw Error();
      } else {
        localStorage.setItem('nightshift.theme',choice);
      }
    } catch { toast('Theme changed for this session. Your preference could not be saved.'); }
    displayTheme(choice);
  }
  document.addEventListener('click',e=>{
    if(e.target===$('overlay'))return closeSheet();
    const b=e.target.closest('button');if(!b)return;
    const a=b.dataset;
    if('widgets'in a)return widgetMenu();
    if('navOrder'in a)return navOrderSheet();
    if('navShow'in a)return changeHidden([]);
    if('navMove'in a){
      const idx=navOrder.indexOf(a.navId),delta=Number(a.navMove);
      if(idx>=0){persistNavOrder(HorusPrefs.moveTab(navOrder,idx,idx+delta));navOrderSheet();}
      return;
    }
    if('navReset'in a){persistNavOrder(HorusPrefs.DEFAULT_TABS);navOrderSheet();toast('Default tab order restored');return;}
    if('grainSize'in a){
      filmGrain=HorusPrefs.saveGrain({...filmGrain,size:a.grainSize});
      HorusPrefs.applyGrain(filmGrain);
      document.querySelectorAll('[data-grain-size]').forEach(el=>{const on=el.dataset.grainSize===filmGrain.size;el.classList.toggle('selected',on);el.setAttribute('aria-pressed',String(on));});
      return;
    }
    if('widgetId'in a){
      if(native?.editWidget)native.editWidget(Number(a.widgetId));
      else window.WidgetEditor.preview({state,openSheet,closeSheet,esc,toast});
      return;
    }
    if('tint'in a){if(write({...state,hue:a.tint})){tint(state.hue);$('custom-hue').value=a.tint||156;}return;}
    if('themeChoice' in a)return selectTheme(a.themeChoice);
    if(b.id==='settings'||'sleepPermission'in a)return settings();
    if('close'in a)return closeSheet();
    if('tab'in a){goTab(a.tab);window.scrollTo(0,0);return;}
    if('week'in a){selected=key(shift(asDate(selected),7*Number(a.week)));render();return;}
    if('day'in a||'today'in a){selected=a.day||viewToday();render();return;}
    if('sleep'in a)return sleepForm(a.sleep);
    if('addPeriod'in a)return addSleepPeriod();
    if('removePeriod'in a){
      b.closest('.sleep-period').remove();
      updateSleepSummary();document.querySelector('[data-add-period]').focus();return;
    }
    if('subscription'in a)return subscriptionForm(a.subscription);
    if('delete'in a && modal?.kind==='subscription'){
      const id=modal.id, old=byId(state.subscriptions,id);
      if(write({...state,subscriptions:state.subscriptions.filter(item=>item.id!==id)})){
        closeSheet();render();toast('Subscription removed',()=>write({...state,subscriptions:[...state.subscriptions,old]}));
      }
      return;
    }
    const on=b.closest('[data-event-date]')?.dataset.eventDate||selected;
    if('workout'in a)return Workout.open(a.workout,on);
    if('medicine'in a)return Medicine.open(a.medicine,on);
    if('block'in a)return blockForm(a.block,on);
    if('task'in a)return taskForm(a.task);
    if('toggle'in a)return toggleTask(a.toggle);
    if('filter'in a){filter=a.filter;render();return;}
    if('scope'in a)return setScope(a.scope);
    if('revert'in a){
      const overrides={...state.sleepOverrides};delete overrides[modal.id];
      const next={...state,sleepOverrides:overrides};
      const conflict=Planner.sleepConflict(next,{date:modal.id},state);
      if(conflict)return fail(conflict);
      if(write(next)){closeSheet();render();toast('Weekly sleep schedule restored');}
      return;
    }
    if('preset'in a){
      const days=a.preset==='all'?mondayFirst:a.preset==='weekdays'?[1,2,3,4,5]:[6,0];
      document.querySelectorAll('[data-chip]').forEach(el=>{const active=days.includes(Number(el.dataset.chip));el.setAttribute('aria-pressed',String(active));el.classList.toggle('selected',active);});return;
    }
    if('chip'in a){const val=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(val));b.classList.toggle('selected',val);return;}
    if('delete'in a)return deletePrompt();
    if('keep'in a){
      const {type,id,scope}=modal;
      if(type==='task')taskForm(id);else {blockForm(id,modal.date);setScope(scope);}
      return;
    }
    if('confirmdelete'in a)return deleteRecord();
    if('permission'in a){if(a.permission==='exact')native.requestExact();else if(a.permission==='bedtime')native.requestBedtimeNotifications();else if(a.permission==='alarm')native.requestAlarmNotifications();else native.requestNotifications();return;}
    if('testWake'in a){native.testWakeAlarm();return;}
    if('testBedtime'in a){native.testBedtimeChime();return;}
    if('sound'in a){if(a.sound==='tone')native.pickTone();else native.pickSong();return;}
    if('alarmSound'in a){if(a.alarmSound==='tone')native.pickAlarmTone();else native.pickAlarmSong();return;}
    if('test'in a){
      native.testNotification();return;
    }
  });
  document.addEventListener('submit',e=>{if(e.target.id==='editor'){e.preventDefault();saveForm();}});
  document.addEventListener('change',e=>{
    if(e.target.id==='custom-hue'){write({...state,hue:e.target.value});tint(state.hue);return;}
    const tabId=e.target.dataset.showTab;
    if(tabId)return changeHidden(e.target.checked?display.hidden.filter(id=>id!==tabId):[...display.hidden,tabId]);
    if(e.target.id==='start-with'){
      if(updateDisplay({startWith:e.target.value}))render();
      else e.target.value=display.startWith;
      return;
    }
    if(e.target.id==='grain-intensity'){
      filmGrain=HorusPrefs.saveGrain({...filmGrain,intensity:Number(e.target.value)});
      HorusPrefs.applyGrain(filmGrain);
      if($('grain-output'))$('grain-output').textContent=filmGrain.intensity===0?'Off':filmGrain.intensity+'%';
      return;
    }
    if(e.target.id==='day-start'){
      if(!e.target.value||!write({...state,dayStart:e.target.value})){e.target.value=state.dayStart||'00:00';return;}
      renderedDay=viewToday();selected=renderedDay;render();return;
    }
    if(e.target.id==='notification-volume'){
      const level=native.setNotificationVolume(Number(e.target.value));
      const actual = level >= 0 ? level : status().notifVolume;
      if(Number.isInteger(actual)) e.target.value=String(actual);
      $('volume-output').textContent=e.target.value+' / '+e.target.max;
      return;
    }
    const row=e.target.closest('.sleep-period');
    if(row){changeSleepTime(e.target,row);$('sleep-save-status').textContent='';saveForm(true);}
    if(e.target.id==='time'&&modal?.kind==='block'&&!modal.id&&state.dayStart){
      const d=shift(asDate(modal.on),e.target.value<state.dayStart?1:0),hint=$('scopehint');
      hint.dataset.day=key(d);
      if(modal.scope==='date'){
        hint.textContent=fmt(d,{dateStyle:'full'});
        for(const b of document.querySelectorAll('[data-chip]'))if((Number(b.dataset.chip)===d.getDay())!==(b.getAttribute('aria-pressed')==='true'))b.click();
      }
    }
    if(e.target.id==='unit'){
      const repeating=$('unit').value!=='none';$('intervalwrap').hidden=!repeating;$('interval').disabled=!repeating;
      document.querySelector('label[for="interval"]').textContent='Repeat every '+$('unit').value+'(s)';
    }
  });
  document.addEventListener('keydown',e=>{
    if(window.PictureEditor?.active())return;
    if(e.key==='Escape'&&modal){e.preventDefault();closeSheet();}
    if(e.key==='Tab'&&modal){
      const buttons=[...document.querySelectorAll('.sheet button,.sheet input,.sheet select')].filter(el=>!!el.offsetParent&&!el.disabled);
      if(e.shiftKey&&document.activeElement===buttons[0]){e.preventDefault();buttons.at(-1)?.focus();}
      if(!e.shiftKey&&document.activeElement===buttons.at(-1)){e.preventDefault();buttons[0]?.focus();}
    }
  });
  function dimPastTimeline() {
    const now=new Date(), date=key(now);
    const time=pad(now.getHours())+':'+pad(now.getMinutes());
    for(const row of $('content').querySelectorAll('[data-timeline-time]')){
      const scheduled=row.dataset.timelineTime, selected=row.dataset.eventDate;
      row.classList.toggle('timeline-past',!!scheduled&&(selected<date||(selected===date&&scheduled<time)));
    }
  }
  function refresh(){
    const old=renderedDay;renderedDay=viewToday();renderedCalendar=today();
    if(selected===old)selected=renderedDay;
    if(!modal){render();}else if(modal.kind==='settings')settings();
  }
  document.addEventListener('input',e=>{
    if(e.target.id==='custom-hue')tint(e.target.value);
    if(e.target.id==='grain-intensity'){
      const next=HorusPrefs.normalizeGrain({...filmGrain,intensity:Number(e.target.value)});
      HorusPrefs.applyGrain(next);
      if($('grain-output'))$('grain-output').textContent=next.intensity===0?'Off':next.intensity+'%';
    }
    if(e.target.id==='notification-volume') $('volume-output').textContent=e.target.value+' / '+e.target.max;
  });
  function goTab(target){
    const current=selected===renderedDay;
    tab=target;renderedDay=viewToday();
    if(current)selected=renderedDay;
    render();
  }
  Workout.attach({getState:()=>state,write,render,toast,openSheet,closeSheet,today,asDate,key,shift,fmt,byId,uid,esc,weekStrip,dayChips,weekText,field,switches,icon,fail,settings,status});
  Tracker.attach({render,toast,openSheet,closeSheet,esc,icon,switches,fmt,fail});
  YouTubeTracker.attach({render,toast,openSheet,closeSheet,esc,icon,fmt,fail});
  window.openWidget=(section,id,day)=>{
    const target=['tasks','medicine','workout','subscriptions','cs2'].includes(section)?section:'schedule';
    const validDay=k=>/^\d{4}-\d\d-\d\d$/.test(k)&&key(asDate(k))===k;
    if(window.PictureEditor?.active())return;
    closeSheet();
    tab=target;renderedDay=viewToday();
    selected=validDay(day)&&['medicine','workout'].includes(target)?day:renderedDay;
    render();window.scrollTo(0,0);
    if(!id)return;
    if(section==='tasks'&&byId(state.tasks,id))taskForm(id);
    if(section==='routine'&&byId(state.blocks,id))blockForm(id,validDay(day)?day:today());
    if(section==='sleep'&&validDay(id))sleepForm(id);
    if(section==='medicine')Medicine.open(id,selected);
    if(section==='workout'&&Workout.events(state,selected).some(w=>w.id===id))Workout.open(id,selected);
    if(section==='subscriptions'&&byId(state.subscriptions||[],id))subscriptionForm(id);
    if(section==='cs2')Tracker.profile(id);
  };
  window.openTracker=()=>{closeSheet();goTab('cs2');};
  Medicine.attach({getState:()=>state,write,render,toast,openSheet,closeSheet,today,selected:()=>selected,
    onReminderEnabled:()=>{if(native&&!status().allowed) settings();}});
  window.onPhoneMessage=message=>{if(message)toast(String(message));};
  window.onPhoneResume=refresh;
  window.handleBack=()=>{if(window.PictureEditor?.cancel())return true;if(modal)return closeSheet();if(tab!==homeTab()){goTab(homeTab());return true;}if(selected!==viewToday()){selected=viewToday();render();return true;}return false;};
  window.addEventListener('resize',paintSky);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  setInterval(()=>{
    if(document.hidden)return;
    if((viewToday()!==renderedDay||today()!==renderedCalendar)&&!modal){refresh();return;}
    if(tab==='cs2'&&(!modal||document.querySelector('.cs-detail')))Tracker.refresh();
    if(tab==='youtube'&&(!modal||document.querySelector('.yt-detail')))YouTubeTracker.refresh();
    if(tab==='schedule')dimPastTimeline();
    if(tab==='subscriptions'&&!modal){
      const now=new Date(),items=new Map((state.subscriptions||[]).map(item=>[String(item.id),item]));
      for(const label of document.querySelectorAll('[data-countdown]')){
        const item=items.get(label.dataset.countdown);
        if(item){const next=Subscriptions.countdown(item,now);if(label.textContent!==next)label.textContent=next;}
      }
    }
  },1000);
  PlannerPreferences.attach({render,toast,schedule,paintSky});
  HorusPrefs.applyGrain(filmGrain);
  displayTheme(document.documentElement.dataset.theme || 'white');
  $('settings').innerHTML=icon('gear',21);render();
  if(loadFailed)toast('Saved data could not be loaded. Reopen the app to try again.');
})();
