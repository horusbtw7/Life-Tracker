const Tracker=(()=>{
  function nickname(text){
    const input=text.trim();
    if(/^[A-Za-z0-9_-]{1,32}$/.test(input))return input;
    try{
      const url=new URL(/^https?:/i.test(input)?input:'https://'+input);
      if(!['www.faceit.com','faceit.com'].includes(url.hostname)||url.username||url.password)return '';
      return url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?players\/([\w-]{1,32})(?:\/|$)/i)?.[1]||'';
    }catch{return '';}
  }
  let ui, phone, version;
  const $=id=>document.getElementById(id);
  const esc=v=>ui.esc(v);
  const read=()=>phone?JSON.parse(phone.csState()):{players:JSON.parse(localStorage.getItem('preview.cs2')||'[]'),seconds:60};
  function change(op,val=''){
    let error='';
    if(phone)error=phone.csChange(op,val);
    else{
      let {players}=read();
      const p=players.find(p=>p.name.toLowerCase()===val.toLowerCase());
      if(op==='add'||op==='muteAdd'){
        if(p)error='Already tracking that player.';
        else players.push({name:val,alerts:op==='add'});
      }else if(op==='ratings'){
        const {name,entries}=JSON.parse(val);
        const rows=players.find(x=>x.name===name).matches;
        for(const entry of entries)rows.find(m=>m.id===entry.id).enteredRating=entry.rating;
      }else if(op==='rating'){
        const entry=JSON.parse(val);
        const m=players.find(x=>x.name===entry.name)?.matches?.find(x=>x.id===entry.id);
        if(m)m.enteredRating=entry.rating;
      }else if(op==='toggle'&&p)p.alerts=!p.alerts;
      else if(op==='remove')players=players.filter(x=>x!==p);
      localStorage.setItem('preview.cs2',JSON.stringify(players));
    }
    if(error){if($('formerror'))ui.fail(error);else ui.toast(error);return false;}
    ui.closeSheet();ui.render();return true;
  }
  const stamp=n=>{
    const d=new Date(n);return ui.fmt(d,{month:'short',day:'numeric'})+' · '+formatPlannerTime([d.getHours(),d.getMinutes()].map(x=>String(x).padStart(2,'0')).join(':'));
  };
  let layout='day',opened='',nextTick=0,profileTick=0,profileVersion;
  // Unix milliseconds keep these windows independent of the planner's day start.
  function recent(matches,hours,now=Date.now()){
    const seen=new Set(),start=now-hours*3600000;
    return (matches||[]).filter(m=>m?.id&&Number.isFinite(m.finished)&&m.finished>=start&&m.finished<=now)
      .sort((a,b)=>b.finished-a.finished).filter(m=>!seen.has(m.id)&&seen.add(m.id));
  }
  function tick(rows,hours,now){
    return Math.min(now+60000,(rows[rows.length-1]?.finished??now)+hours*3600000+1);
  }
  // Match a copied FACEIT history row only if K/D/A, map and score all agree.
  function suggestedRatings(text,matches,now=Date.now()){
    const rows=recent(matches,72,now),found=new Map();
    const normalized=text.replace(/\s+/g,' ').toLowerCase();
    const numbers=/(?:^|\s)(\d[.,]\d{1,2})\s+(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)(?!\d)/g;
    let hit;
    while((hit=numbers.exec(normalized))){
      const scores=normalized.slice(Math.max(0,hit.index-65),hit.index).match(/(?:^|\s)\d{1,2}\s*:\s*\d{1,2}(?=\s|$)/g);
      if(!scores)continue;
      const before=scores[scores.length-1].replace(/\s/g,'');
      const tail=normalized.slice(numbers.lastIndex,numbers.lastIndex+60).trim().replace(/^(?:[\d.,%-]+\s+){0,2}/,'').replace(/^de_/,'');
      const same=rows.filter(m=>{
        const map=shortMap(m).toLowerCase().replace(/\s/g,'');
        const actual=score(m);
        return m.map&&
          (tail.startsWith(map+' ')||tail===map||(map==='dust2'&&/^dust 2\b/.test(tail)))&&
          (actual===before||actual.split(':').reverse().join(':')===before)&&
          kda(m)===hit.slice(2).join('/');
      });
      if(same.length===1){
        const m=same[0];
        found.set(m.id,found.has(m.id)?null:Number(hit[1].replace(',','.')).toFixed(2));
      }
    }
    return rows.filter(m=>!m.rating&&!m.enteredRating&&found.get(m.id)).map(m=>({id:m.id,rating:found.get(m.id)}));
  }

  const result=m=>m.outcome==='Win'?'W':m.outcome==='Loss'?'L':'–';
  const score=m=>String(m.score||'').replace(/\s*[:/\-]\s*/g,':');
  const rating=m=>m.rating||(m.enteredRating?m.enteredRating+'*':'—');
  const shortMap=m=>(m.map||'CS2').replace(/^de_/,'').replace(/^dust2$/i,'Dust 2');
  const kda=m=>[m.kills,m.deaths,m.assists].filter(x=>x!=null&&x!=='').join('/')||'—';
  const outcome=m=>`<b class="result" data-result="${result(m)}" aria-label="${esc(m.outcome||'Result pending')}">${result(m)}</b>`;
  function age(t){
    const mins=Math.max(0,Math.floor((Date.now()-t)/60000));
    return mins<1?'now':mins<60?mins+'m':mins<1440?Math.floor(mins/60)+'h':Math.floor(mins/1440)+'d';
  }
  function matchTable(name,rows,detail=false){
    return `<div class="match-table">
      <div class="match-grid match-head"><span>Map / score</span><span>K/D/A</span><span>K/D</span><span>Rating</span></div>
      ${rows.map(m=>{
        const stats=[['HS',m.hs!==''&&m.hs!=null?m.hs+'%':m.headshots],['MVP',m.mvps],['3K',m.triple],['4K',m.quad],['Ace',m.aces],['Entry',m.entry],['1v1',m.clutch1],['1v2',m.clutch2]]
          .filter(([key,v])=>v!=null&&v!==''&&(key==='HS'||key==='MVP'||Number(v)>0));
        const elapsed=age(m.finished);
        const when=detail?stamp(m.finished):elapsed==='now'?'Just now':elapsed+' ago';
        const label=esc(shortMap(m)+' '+stamp(m.finished));
        return `<div class="match-grid">
         <button class="open-match" data-link="match" data-id="${esc(m.id)}" aria-label="Open match ${label}">${outcome(m)}<span><strong>${esc(shortMap(m))} ${esc(score(m))}</strong><small>${esc(when)}</small></span><span>${esc(kda(m))}</span><span>${esc(m.kd||'—')}</span></button>
         ${m.rating?`<strong class="official">${esc(m.rating)}</strong>`:`<button class="enter-rating" data-owner="${esc(name)}" data-rate-match="${esc(m.id)}" aria-label="Enter FACEIT rating for ${label}">${esc(m.enteredRating?rating(m):'+')}</button>`}
         ${stats.length?`<div class="match-facts">${stats.map(([key,v])=>`<span>${key} <b>${esc(v)}</b></span>`).join('')}</div>`:''}
        </div>`;
      }).join('')}</div>`;
  }
  function card(p,connected){
    const matches=p.visible,latest=matches[0],name=esc(p.name);
    const info=p.error||(!p.checked&&phone?connected?'Waiting for first check':'Connect to sync':!latest?'No matches in 24h':'');
    const dense=layout==='list',day=layout==='day';
    const summary=['Win','Loss'].map(k=>matches.filter(m=>m.outcome===k).length+k[0]).join(' · ');
    const form=matches.slice(0,5).map(outcome).join('');
    return `<article class="player-card" data-player="${name}">
      <div class="cs-line">
        <button class="player-open" data-profile="${name}" aria-label="Open ${name} matches">
          <span class="player-heading"><strong>${name}</strong>${day&&latest?'<small class="summary">'+summary+'</small>':latest?'<small>'+age(latest.finished)+'</small>':''}${dense&&form?'<span class="streak">'+form+'</span>':''}</span>
          ${info?`<span class="cs-info">${esc(info)}</span>`:''}
          ${dense&&latest?`<span class="cs-caption"><span>${esc(shortMap(latest))}</span> ${esc(score(latest))} · K/D ${esc(latest.kd||'—')} · Rating <b>${esc(rating(latest))}</b></span>`:''}
        </button>
        <button class="cs-toggle" aria-pressed="${!!p.alerts}" aria-label="Match alerts for ${name}" data-cs-toggle="${name}">${ui.icon('bell',17)}</button>
      </div>
      ${day&&latest?matchTable(p.name,matches):!dense&&latest?`<div class="game-strip">${matches.slice(0,3).map(m=>`<button class="game-mini" data-link="match" data-id="${esc(m.id)}" aria-label="${esc(shortMap(m)+' '+score(m)+' '+stamp(m.finished))}">${outcome(m)}<strong>${esc(shortMap(m))}</strong><span>${esc(score(m))}</span><small>K/D ${esc(m.kd||'—')} · <b>${esc(rating(m))}</b></small></button>`).join('')}</div>`:''}
    </article>`;
  }
  function page(){
    version=phone?.csVersion();
    const s=read(),{players,connected,running,paused,allowed}=s;
    const now=Date.now();
    nextTick=now+60000;
    for(const p of players){
      p.visible=recent(p.matches,24,now);
      nextTick=Math.min(nextTick,tick(p.visible,24,now));
    }
    players.sort((a,b)=>(b.visible[0]?.finished||0)-(a.visible[0]?.finished||0));
    const checked=players.filter(p=>p.checked&&!p.error&&Date.now()-p.checked<Math.max(180000,s.seconds*3000,players.length*3000)).length;
    const errors=players.filter(p=>p.error).length;
    const status=!phone?'Preview only':!connected?'Connect FACEIT':paused?'Paused':!players.length?'Ready to track':!running?'Starting…':errors?errors+' failed':!checked?'Syncing…':checked+' of '+players.length+' synced';
    return `<div class="cs-heading"><h1>CS2</h1><small>FACEIT · ${players.length}</small><button class="primary" data-cs-add>${ui.icon('plus',16)} Player</button></div>
      <div class="tracker-state">
        <div class="cs-tools"><strong>${esc(status)}</strong>
        ${connected&&players.length?`<button data-cs-op="${paused?'resume':'pause'}">${paused?'Resume':'Pause'}</button>${!paused?'<button data-cs-op="refresh">Check now</button>':''}`:''}
        ${phone?`<button data-cs-setup>${connected?'Manage':'Set up'}</button>`:''}</div>
        ${s.message?'<p class="hint">'+esc(s.message)+'</p>':phone&&!connected?'<p class="hint">Connect a client-side key to start checking matches.</p>':''}
        ${phone&&players.length&&!allowed?'<button class="addlink" data-cs-access>Enable match notifications</button>':''}
      </div>
      ${players.length?`<div class="cs-views"><span>Last 24 hours</span><div role="group" aria-label="Player layout">${[['day','Stats'],['list','List'],['games','Games']].map(([key,title])=>`<button data-layout="${key}" aria-pressed="${layout===key}">${title}</button>`).join('')}</div></div>
       <section class="cs-roster ${layout==='day'?'cs-day':layout}">${players.map(p=>card(p,connected)).join('')}</section>`:`<div class="empty"><div class="emptyicon">${ui.icon('cs2',25)}</div><h2>Follow your first player</h2><p>See recent results and choose who sends alerts.</p><button class="secondary" data-cs-example>Track donk666</button></div>`}`;
  }
  function setup(){
    const s=read();
    ui.openSheet({kind:'cs'},'FACEIT connection',`<form id="cs-setup" class="fields">
      <p class="sub">Create an app in FACEIT App Studio, then choose API Keys and create a client-side key. Paste it below. It stays in Horus 0.1%’s private storage and goes only to FACEIT.</p>
      <button type="button" class="secondary" data-link="studio">Open FACEIT Developer Portal</button>
      <label class="field"><span class="fieldtitle">${s.connected?'Replace key (optional)':'Client-side API key'}</span><input type="password" class="control" autocomplete="off" autocapitalize="none" id="cs-token" ${s.connected?'':'required'}></label>
      <label class="field"><span class="fieldtitle">Check interval</span><select class="control" id="cs-rate">${[30,60,120,300].map(n=>`<option value="${n}" ${s.seconds===n?'selected':''}>${n<60?n+' seconds':n/60+' min'}</option>`).join('')}</select></label>
      <p class="hint">An ongoing notification keeps checks running. Shorter intervals use more battery and data. Large lists take longer. The first check imports recent games silently.</p>
      <p class="hint">Horus 0.1% checks player stats and match scoreboards for FACEIT Rating. Some games have no rating in the API. Tap a player to import ratings from FACEIT history.</p>
      <div id="formerror" class="error" role="alert"></div>
      <div class="sheetactions">${s.connected?'<button type="button" class="danger" data-cs-op="disconnect">Forget key</button>':''}<button class="primary">Save</button></div></form>`);
  }
  function detailBody(p){
    const now=Date.now(),rows=recent(p.matches,72,now);
    profileTick=tick(rows,72,now);
    const status=[p.profile?.elo?p.profile.elo+' Elo':'',p.checked?'Checked '+stamp(p.checked):''].filter(Boolean).join(' · ');
    const missing=rows.filter(m=>!m.rating&&!m.enteredRating);
    return `<div class="cs-tools"><strong>Last 72h · ${rows.length} ${rows.length===1?'match':'matches'}</strong><button data-link="profile" data-id="${esc(p.name)}">FACEIT ↗</button></div>
      ${status?'<span class="cs-info">'+esc(status)+'</span>':''}
      ${p.error?'<p class="error">'+esc(p.error)+'</p>':''}
      ${missing.length?`<div class="rating-help"><span>${phone&&missing.some(m=>!m.boardChecked)?'Some ratings still need a scoreboard check.':'FACEIT didn’t include every rating.'} Tap + or paste history.</span><button data-paste-ratings>Paste history</button></div>`:''}
      ${rows.length?matchTable(p.name,rows,true):'<p class="hint">'+(!p.checked&&phone?'No results synced yet.':'No matches in the last 72 hours.')+'</p>'}
      ${rows.some(m=>m.enteredRating)?'<p class="hint">* Entered from FACEIT history</p>':''}
      <button class="danger" data-cs-remove="${esc(p.name)}">Stop tracking</button>`;
  }
  let lastDetailBody='';
  function profile(name){
    profileVersion=phone?.csVersion();
    const p=read().players.find(p=>p.name===name);if(!p)return;
    opened=name;
    lastDetailBody=detailBody(p);
    ui.openSheet({kind:'cs'},esc(p.name),`<div class="cs-detail">${lastDetailBody}</div>`);
  }
  function pasteRatings(){
    ui.openSheet({kind:'cs'},'Import ratings',`<form class="fields" id="import-ratings">
      <strong>${esc(opened)} · Last 72 hours</strong>
      <button type="button" class="secondary" data-link="profile" data-id="${esc(opened)}">Open FACEIT history ↗</button>
      <label class="field"><span class="fieldtitle">Paste complete match rows with scores, ratings, K/D/A and maps</span>
      <textarea class="control" rows="4" id="history-text" maxlength="50000" placeholder="13 : 9  Unranked  1.60  25 / 17 / 3  1.47  113.8  Dust 2"></textarea></label>
      <div id="rating-review" aria-live="polite">Only unique matches with missing ratings appear here. Review them before saving.</div>
      <div class="error" id="formerror"></div>
      <div class="sheetactions"><button type="button" class="secondary" data-profile="${esc(opened)}">Back</button><button class="primary" disabled>Save selected</button></div></form>`);
    const matches=read().players.find(p=>p.name===opened)?.matches||[];
    $('history-text').oninput=e=>{
      const entries=suggestedRatings(e.target.value,matches);
      $('rating-review').innerHTML=entries.map(({id,rating})=>{
        const m=matches.find(m=>m.id===id);
        return `<label><input type="checkbox" checked value="${rating}" data-import="${esc(id)}"><span>${esc(shortMap(m)+' '+score(m)+' · '+kda(m))}<small>${esc(stamp(m.finished))}</small></span><strong>${rating}</strong></label>`;
      }).join('')||'No unique matches found. You can also use + beside a match.';
      $('import-ratings').querySelector('.primary').disabled=!entries.length;
    };
  }
  function enterRating(id){
    const m=read().players.find(p=>p.name===opened)?.matches?.find(x=>x.id===id);if(!m)return;
    ui.openSheet({kind:'cs'},'FACEIT Rating',`<form class="fields" id="rating-form" data-id="${esc(id)}">
      <strong>${esc(opened+' · '+shortMap(m)+' '+score(m))}</strong><p class="hint">${esc(stamp(m.finished))} · ${esc(kda(m))}</p>
      <button type="button" class="secondary" data-link="profile" data-id="${esc(opened)}">Open FACEIT history ↗</button>
      <label class="field"><span class="fieldtitle">Match rating from FACEIT</span><input id="match-rating" class="control" inputmode="decimal" placeholder="1.47" value="${esc(m.enteredRating||'')}" maxlength="4"></label>
      <p class="hint">Leave blank to remove an entry. Official synced ratings take priority.</p>
      <div class="error" id="formerror"></div><div class="sheetactions"><button type="button" class="secondary" data-profile="${esc(opened)}">Back</button><button class="primary">Save</button></div></form>`);
  }
  function attach(api){
    try{const view=localStorage.getItem('cs2.layout.116');if(['games','list'].includes(view))layout=view;}catch{}
    ui=api;phone=window.Phone?.csState?window.Phone:null;
    document.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      const a=b.dataset;
      if('layout'in a){
        layout=a.layout;
        try{localStorage.setItem('cs2.layout.116',layout);}catch{}
        ui.render();return;
      }
      if('rateMatch'in a){opened=a.owner;return enterRating(a.rateMatch);}
      if('pasteRatings'in a)return pasteRatings();
      if('csAdd'in a||'csExample'in a)return ui.openSheet({kind:'cs'},'Track player',`<form id="cs-player" class="fields">
        <label class="field"><span class="fieldtitle">FACEIT nickname or profile link</span><input id="cs-name" class="control" required value="${'csExample'in a?'donk666':''}" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="donk666"></label>
        ${ui.switches('cs-alert','Notify when a match ends',true)}<p class="hint">Tap a result notification to open its match room.</p><div id="formerror" class="error" role="alert"></div><button class="primary">Track player</button></form>`);
      if('csSetup'in a)return setup();
      if('csToggle'in a){
        if(change('toggle',a.csToggle)&&phone){
          const s=read();if(!s.allowed&&s.players.some(p=>p.name===a.csToggle&&p.alerts))phone.csPermission();
        }
        return;
      }
      if('profile'in a)return profile(a.profile);
      if('csRemove'in a){
        if(!a.confirm){a.confirm='yes';b.textContent='Confirm removal';return;}
        return change('remove',a.csRemove);
      }
      if('csAccess'in a)return phone.csPermission();
      if('csOp'in a){if(change(a.csOp)&&a.csOp==='refresh')ui.toast('Match check queued');return;}
      if('link'in a){
        if(phone)return phone.faceitLink(a.link,a.id||'');
        if(a.link==='match')window.open('https://www.faceit.com/en/cs2/room/'+encodeURIComponent(a.id),'_blank','noopener');
        if(a.link==='profile')window.open('https://www.faceit.com/en/players/'+encodeURIComponent(a.id)+'/cs2/history','_blank','noopener');
      }
    });
    document.addEventListener('submit',e=>{
      if(e.target.id==='import-ratings'){
        e.preventDefault();
        const entries=[...e.target.querySelectorAll('[data-import]:checked')].map(el=>({id:el.dataset.import,rating:el.value}));
        if(!entries.length)return ui.fail('Select at least one rating.');
        if(change('ratings',JSON.stringify({name:opened,entries})))profile(opened);
        return;
      }
      if(e.target.id==='rating-form'){
        e.preventDefault();
        const val=$('match-rating').value.trim().replace(',','.');
        if(val&&!/^\d(?:\.\d{1,2})?$/.test(val))return ui.fail('Use a rating like 1.47.','match-rating');
        if(change('rating',JSON.stringify({name:opened,id:e.target.dataset.id,rating:val?Number(val).toFixed(2):''})))profile(opened);
        return;
      }
      if(e.target.id==='cs-player'){
        e.preventDefault();const name=nickname($('cs-name').value);
        if(!name)return ui.fail('Enter a nickname or a faceit.com player link.','cs-name');
        const alerts=$('cs-alert').checked;
        if(change(alerts?'add':'muteAdd',name)&&phone&&alerts&&!read().allowed)phone.csPermission();
      }
      if(e.target.id==='cs-setup'){
        e.preventDefault();const token=$('cs-token').value.trim(),rate=$('cs-rate').value;
        if(token&&!change('connect',token))return;
        change('seconds',rate);
      }
    });
  }
  function refresh(){
    const now=Date.now(),current=phone?.csVersion(),detail=document.querySelector('.cs-detail');
    if(detail){
      if(now<profileTick&&profileVersion===current)return;
      profileVersion=current;
      const p=read().players.find(p=>p.name===opened);
      if(!p)return ui.closeSheet();
      const sheet=detail.closest('.sheet'),top=sheet.scrollTop;
      const body=detailBody(p);
      if(lastDetailBody!==body){
        lastDetailBody=body;
        const confirming=detail.querySelector('[data-confirm]');
        detail.innerHTML=body;sheet.scrollTop=top;
        if(confirming)detail.querySelector('[data-cs-remove]').replaceWith(confirming);
      }
      return;
    }
    if(now<nextTick&&version===current)return;
    const anchor=[...document.querySelectorAll('[data-player]')].find(el=>el.getBoundingClientRect().bottom>0);
    const y=anchor?.getBoundingClientRect().top;
    ui.render();
    if(y<0&&window.scrollY>0){
      const row=[...document.querySelectorAll('[data-player]')].find(el=>el.dataset.player===anchor.dataset.player);
      if(row)window.scrollBy(0,row.getBoundingClientRect().top-y);
    }
  }
  return {attach,page,refresh,nickname,profile,recent,suggestedRatings};
})();
if(typeof module!=='undefined')module.exports=Tracker;
