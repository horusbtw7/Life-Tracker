window.WidgetEditor=(()=>{
  const groups=['Sleep','Routines','Tasks','Medicines','Subscriptions','Workouts','CS2 results'];
  const fields=['sleep','blocks','tasks','medicines','subscriptions','workouts','csPlayers'];
  const colors=['#1a2b39','#111215','#243b35','#283660','#41325c','#692c3f','#764124','#faf8f2'];
  const presets=[['Day',63],['Up next',47],['Pills',8],['Tasks',4],['Workout',32],['CS2',64]];
  function editor(container,data,bridge){
    const {state,settings:s}=data;
    if(!state||!s){container.textContent='Could not load the planner. Reopen Horus 0.1%.';return;}
    const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const root=document.documentElement;
    if(window.Widget){
      root.dataset.theme=data.night?'night':'white';
      if(state.hue!=null&&state.hue!==''){root.style.setProperty('--hue',state.hue);root.classList.add('tinted');}
    }
    const toggle=(label,attr,on)=>`<label class="switchline"><span>${esc(label)}</span><input type="checkbox" role="switch" ${attr} ${on?'checked':''}></label>`;
    const slider=(label,name,min,max,fallback)=>`<label class="field"><span class="fieldtitle">${label} · <output></output></span><input type="range" name="${name}" min="${min}" max="${max}" value="${s[name]??fallback}"></label>`;
    const groupsHtml=groups.map((name,i)=>{
      const items=i===0?[]:(state[fields[i]]||[]).filter(item=>!item.done||Array.isArray(item.done));
      return `<div>${toggle(name,'data-group="'+i+'"',(s.mask??63)&(1<<i))}
        ${items.length?`<details class="widget-items"><summary class="hint">Choose items · ${items.length}</summary><div class="widget-bulk"><button type="button" data-bulk="all">All</button><button type="button" data-bulk="none">None</button></div>${items.map(item=>{
          const id=i===6?'cs:'+item.name:item.id;
          return toggle((item.title||item.name)+(item.time?' · '+item.time:''),'data-item="'+esc(id)+'"',!s.hidden?.includes(id));
        }).join('')}</details>`:''}</div>`;
    }).join('');
    container.innerHTML=`<form id="widget-form" class="fields">
      <div class="player-top"><h2>${data.id?'Edit widget':'Widget defaults'}</h2><button type="button" class="secondary" id="widget-close">Cancel</button></div>
      <div class="widget-demo"><div id="widget-sample"></div></div>
      <div class="widget-panes" role="group" aria-label="Widget options">
        <button type="button" data-pane="content" aria-pressed="true">Content</button>
        <button type="button" data-pane="details" aria-pressed="false">Details</button>
        <button type="button" data-pane="style" aria-pressed="false">Style</button>
      </div>
      <div data-panel="content">
        <div class="widget-presets">${presets.map(([name,mask])=>`<button type="button" data-preset-mask="${mask}">${name}</button>`).join('')}</div>
        <div class="hint">Choose a preset or mix sections below.</div>${groupsHtml}
      </div>
      <div data-panel="details" hidden>
        <label class="field"><span class="fieldtitle">Custom heading</span><input name="title" class="control" maxlength="38" placeholder="Use today’s date" value="${esc(s.title)}"></label>
        ${toggle('Show date with heading','name="date"',s.date!==false)}
        ${toggle('Hide past times','name="upcoming"',s.upcoming)}
        ${toggle('Hide taken doses & finished workouts','name="hideDone"',s.hideDone)}
        ${toggle('Medicine notes','name="notes"',s.notes!==false)}
        ${toggle('Pills left in jar','name="stock"',s.stock)}
        ${toggle('Workout exercises','name="moves"',s.moves)}
        ${toggle('CS2 match time and K/D','name="resultDetails"',s.resultDetails)}
      </div>
      <div data-panel="style" class="fields" hidden>
        <div class="swatches">${colors.map((c,i)=>`<button type="button" aria-label="${['Slate','Black','Forest','Blue','Purple','Wine','Brown','White'][i]}" data-bg="${c}" style="--color:${c}"></button>`).join('')}</div>
        ${toggle('Dark text','name="darkText"',s.darkText)}
        ${slider('Opacity','opacity',0,100,85)}
        ${slider('Text size','size',11,23,14)}
        ${slider('Row spacing','spacing',0,12,3)}
        ${slider('Maximum rows','limit',0,30,0)}
      </div>
      <p class="hint">Tap any row on the home screen to open its details.</p>
      <div class="error" role="alert"></div><div class="sheetactions"><button class="primary">Save widget</button></div>
    </form>`;
    let color=s.color||colors[0];
    const form=container.querySelector('form'), el=form.elements, sample=form.querySelector('#widget-sample');
    const all=q=>Array.from(form.querySelectorAll(q));
    function read(){
      const o={color,title:el.namedItem('title').value.trim(),mask:0,hidden:[]};
      for(const x of all('[data-group]')){
        if(x.checked)o.mask|=1<<Number(x.dataset.group);
        const items=x.closest('div').querySelector('details');
        if(items)items.hidden=!x.checked;
      }
      for(const x of all('[data-item]'))if(!x.checked)o.hidden.push(x.dataset.item);
      for(const x of all('input[type=checkbox][name]'))o[x.name]=x.checked;
      for(const x of all('input[type=range]')){
        o[x.name]=Number(x.value);
        x.parentElement.querySelector('output').value=x.name==='limit'&&!o.limit?'All':x.value+(x.name==='opacity'?'%':'');
      }
      return o;
    }
    let preview;
    function paint(){
      const o=read();
      for(const button of all('[data-preset-mask]'))button.setAttribute('aria-pressed',String(o.mask===Number(button.dataset.presetMask)));
      for(const button of all('[data-bg]'))button.setAttribute('aria-pressed',String(color===button.dataset.bg));
      sample.style.cssText='background:'+color+Math.round(o.opacity*2.55).toString(16).padStart(2,'0')+';color:'+(o.darkText?'#111b20':'#fff')+';font-size:'+o.size+'px';
      clearTimeout(preview);
      preview=setTimeout(()=>{
        const result=bridge.preview(o);
        sample.innerHTML='<strong>'+esc(result.title)+'</strong>'+(result.rows||[]).map((text,i)=>{
          const line=result.cs?.[i]?esc(text).replace(/ · ([WL]{1,5}) · /,(_,form)=>' · '+[...form].map(c=>'<b class="widget-'+(c==='W'?'win':'loss')+'">'+c+'</b>').join('')+' · '):esc(text);
          return '<p style="margin-top:'+(2+o.spacing*2)+'px">'+line+'</p>';
        }).join('');
      },75);
    }
    form.addEventListener('input',paint);
    form.addEventListener('click',e=>{
      if(e.target.id==='widget-close')return bridge.cancel();
      const a=e.target.dataset;
      if(a.pane){
        for(const panel of all('[data-panel]'))panel.hidden=panel.dataset.panel!==a.pane;
        for(const btn of all('[data-pane]'))btn.setAttribute('aria-pressed',String(a.pane===btn.dataset.pane));
        return;
      }
      if(a.presetMask){
        const mask=Number(a.presetMask);
        for(const box of all('[data-group]'))box.checked=!!(mask&(1<<Number(box.dataset.group)));
        el.namedItem('upcoming').checked=mask===47;
        el.namedItem('hideDone').checked=mask===47||mask===8;
        if(mask===8)el.namedItem('stock').checked=true;
        paint();return;
      }
      if(a.bulk){
        for(const box of e.target.closest('details').querySelectorAll('[data-item]'))box.checked=a.bulk==='all';
        paint();return;
      }
      if(e.target.dataset.bg){color=e.target.dataset.bg;el.namedItem('darkText').checked=color===colors[7];paint();}
    });
    form.onsubmit=e=>{
      e.preventDefault();const o=read();
      const error=form.querySelector('.error');
      if(!o.mask)error.textContent='Select a section to show.';
      else if(!bridge.save(o))error.textContent='Could not save the widget.';
      else return;
      error.scrollIntoView({block:'center'});
    };
    paint();
  }
  if(window.Widget){
    editor(document.getElementById('widget-editor'),JSON.parse(Widget.read()),{
      preview:o=>JSON.parse(Widget.preview(JSON.stringify(o))),save:o=>Widget.save(JSON.stringify(o)),cancel:()=>Widget.cancel()
    });
  }
  function preview({state,openSheet,closeSheet,toast}){
    openSheet({kind:'widget-demo'},'Home screen','<div class="widget-body" id="widget-editor"></div>');
    state={...state,csPlayers:JSON.parse(localStorage.getItem('preview.cs2')||'[]')};
    editor(document.getElementById('widget-editor'),{state,settings:JSON.parse(localStorage.getItem('widget.preview')||'{}')},{
      cancel:closeSheet,save:o=>{localStorage.setItem('widget.preview',JSON.stringify(o));closeSheet();toast('Preview saved');return true;},
      preview:o=>{
        const rows=[...(o.mask&1?['Sleep schedule']:[])];
        fields.slice(1).forEach((key,i)=>{
          if(o.mask&(2<<i))for(const item of state[key]||[])if(!o.hidden.includes(key==='csPlayers'?'cs:'+item.name:item.id)&&(!item.done||Array.isArray(item.done)))rows.push(item.title||item.name);
        });
        return {title:o.title||'Widget preview',rows:rows.slice(0,o.limit||rows.length)};
      }
    });
  }
  return {preview};
})();
