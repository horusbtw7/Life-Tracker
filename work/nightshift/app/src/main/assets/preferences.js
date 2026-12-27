/* Planner presentation preferences are independent of reminder and schedule records. */
(() => {
  'use strict';
  const phone = window.Phone;
  const root = document.documentElement;
  const slots = ['background','sleep','alarm'];
  const pictures = {};
  let hooks, pickerNumber = 0, pendingTime;
  const storageKey = key => 'nightshift.' + key;
  function stored(key,fallback) {
    try { return localStorage.getItem(storageKey(key)) ?? fallback; } catch { return fallback; }
  }
  let clock12 = phone?.clock12 ? phone.clock12() : stored('clock12','false') === 'true';
  window.formatPlannerTime = value => {
    if (!value) return 'Anytime';
    if (!clock12 || !/^\d\d:\d\d$/.test(value)) return value;
    const hour = Number(value.slice(0,2));
    return (hour % 12 || 12) + value.slice(2) + (hour < 12 ? ' AM' : ' PM');
  };
  function supportsBlur(slot) {
    return slot!=='alarm' || !phone || typeof phone.setAlarmBlur==='function' && phone.alarmBlur()>=0;
  }
  function blur(slot) {
    if(slot==='alarm' && phone?.alarmBlur)return Math.max(0,phone.alarmBlur());
    return Math.max(0,Math.min(30,Number(stored(slot+'Blur',0)) || 0));
  }
  function applyPicture(slot) {
    const data = pictures[slot];
    if (data && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data)) {
      root.style.setProperty('--'+slot+'-picture','url("'+data+'")');
      root.classList.add('custom-'+slot);
    } else {
      root.style.removeProperty('--'+slot+'-picture');
      root.classList.remove('custom-'+slot);
    }
    root.style.setProperty('--'+slot+'-blur',blur(slot)+'px');
    const slider=document.querySelector('[data-picture-blur="'+slot+'"]');
    if(slider){slider.value=blur(slot);slider.parentNode.querySelector('output').value=slider.value+' px';}
    const clear=document.querySelector('[data-picture-clear="'+slot+'"]');
    if (clear) clear.hidden=!data;
    const edit=document.querySelector('[data-picture-edit='+slot+']');
    if(edit)edit.hidden=!data;
  }
  function readPicture(slot) {
    pictures[slot] = phone?.picture ? phone.picture(slot) : browserPhoto(slot).photo;
    applyPicture(slot);
  }
  function pictureFields(slot,title) {
    const value=blur(slot);
    return `<div class="field picture-field"><span class="fieldtitle">${title}</span>
      <div class="picture-actions"><button type="button" class="secondary" data-picture-choose="${slot}">Choose picture</button><button type="button" class="secondary" data-picture-edit="${slot}" ${pictures[slot]?'':'hidden'}>Adjust framing</button><button type="button" class="secondary" data-picture-clear="${slot}" ${pictures[slot]?'':'hidden'}>Restore default</button></div>
      ${!supportsBlur(slot)?'':`<div class="volume-field"><div class="volume-label"><label for="${slot}-blur">Blur</label><output for="${slot}-blur">${value} px</output></div>
      <input id="${slot}-blur" data-picture-blur="${slot}" type="range" min="0" max="30" value="${value}"></div>`}</div>`;
  }
  function appearanceFields() {
    return `<div class="settingrow"><strong>Theme</strong><div class="theme-switch" role="group" aria-label="Theme">${[["white","Day"],["night","Night"]].map(([v,label])=>`<button type="button" data-theme-choice="${v}" aria-pressed="${root.dataset.theme===v}">${label}</button>`).join("")}</div></div><div class="field"><label for="clock-format">Time format</label><select id="clock-format" class="control"><option value="24" ${clock12?'':'selected'}>24-hour</option><option value="12" ${clock12?'selected':''}>12-hour (AM/PM)</option></select></div>
      ${pictureFields('background','App background')}${pictureFields('sleep','Sleep schedule card')}${pictureFields('alarm','Alarm screen')}<div class="divider"></div>`;
  }
  function alarmFields(s) {
    if (!phone) return '';
    const available=Number.isInteger(s.alarmVolume) && s.alarmVolumeMax>0;
    return `${available?`<div class="field volume-field"><div class="volume-label"><label for="alarm-volume">Alarm volume</label><output for="alarm-volume">${s.alarmVolume} / ${s.alarmVolumeMax}</output></div>
      <input id="alarm-volume" type="range" min="${s.alarmVolumeMin||0}" max="${s.alarmVolumeMax}" value="${s.alarmVolume}" ${s.volumeFixed?'disabled':''}><p class="hint">Changes your phone’s alarm volume.</p></div>`:''}
      ${phone.setAlarmRamp?`<div><label class="switchline"><span>Gradually increase alarm volume</span><input id="alarm-ramp" role="switch" type="checkbox" ${s.alarmRamp?'checked':''}></label><p class="hint">Start quietly and reach the selected alarm volume over 60 seconds.</p></div>`:''}`;
  }
  function browserPhoto(slot) {
    const record=stored(slot+'PhotoRecord','');
    if(record)try{return JSON.parse(record);}catch{}
    const photo=stored(slot+'Photo','');
    return {photo,original:photo,frame:null};
  }
  function saveBlur(slot,value) {
    if(slot==='alarm' && phone?.setAlarmBlur){
      if(!phone.setAlarmBlur(value))throw Error();
    }else localStorage.setItem(storageKey(slot+'Blur'),value);
  }
  async function framePhoto(slot,original,frame) {
    if(!original){phone?.cancelPicture?.(slot);hooks.toast('Picture unavailable. Choose it again.');return;}
    try {
      await PictureEditor.open({slot,original,frame,hooks,blur:supportsBlur(slot)?blur(slot):null,
        discard:()=>phone?.cancelPicture?.(slot),
        save:(photo,settings,value)=>{
          if(phone?.applyPicture){
            if(!phone.applyPicture(slot,photo,JSON.stringify(settings)))return false;
          }else{
            localStorage.setItem(storageKey(slot+'PhotoRecord'),JSON.stringify({photo,original,frame:settings}));
            localStorage.removeItem(storageKey(slot+'Photo'));
          }
          if(value!==null)saveBlur(slot,value);
          readPicture(slot);return true;
        }});
    }catch{phone?.cancelPicture?.(slot);hooks.toast('Couldn’t open that picture. Choose another image.');}
  }
  window.onPictureDraft=slot=>{
    if(slots.includes(slot))framePhoto(slot,phone.draftPicture(slot),null);
  };
  function editPhoto(slot) {
    if(phone?.originalPicture){
      phone.cancelPicture?.(slot);
      let frame;
      try{frame=JSON.parse(phone.pictureFrame(slot));}catch{}
      framePhoto(slot,phone.originalPicture(slot)||pictures[slot],frame);
    }else{
      const entry=browserPhoto(slot);
      framePhoto(slot,entry.original||entry.photo,entry.frame);
    }
  }
  function chooseBrowserPhoto(slot) {
    const input=document.createElement('input');
    input.type='file'; input.accept='image/*';
    input.onchange=async()=>{
      const file=input.files?.[0]; if(!file)return;
      const url=URL.createObjectURL(file);
      try {
        const img=new Image(); img.src=url; await img.decode();
        const scale=Math.min(1,1440/Math.max(img.width,img.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(img.width*scale)); canvas.height=Math.max(1,Math.round(img.height*scale));
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        const data=canvas.toDataURL('image/jpeg',.82);
        await framePhoto(slot,data,null);
      } catch { hooks.toast('Couldn’t save that picture. Try a smaller image.'); }
      finally { URL.revokeObjectURL(url); }
    };
    input.click();
  }
  document.addEventListener('click',e=>{
    const button=e.target.closest('button'); if(!button)return;
    const {pictureChoose,pictureClear,pictureEdit}=button.dataset;
    if(slots.includes(pictureEdit))editPhoto(pictureEdit);
    if(slots.includes(pictureChoose)) {
      if(phone?.choosePicture)phone.choosePicture(pictureChoose); else chooseBrowserPhoto(pictureChoose);
    }
    if(slots.includes(pictureClear)){
      if(phone?.clearPicture)phone.clearPicture(pictureClear);
      else {localStorage.removeItem(storageKey(pictureClear+'PhotoRecord'));localStorage.removeItem(storageKey(pictureClear+'Photo'));readPicture(pictureClear);}
    }
  });
  document.addEventListener('input',e=>{
    const input=e.target, slot=input.dataset.pictureBlur;
    if(slot){
      input.parentNode.querySelector('output').value=input.value+' px';
      root.style.setProperty('--'+slot+'-blur',input.value+'px');
    } else if(input.id==='alarm-volume'){
      document.querySelector('output[for="alarm-volume"]').value=input.value+' / '+input.max;
    }
  });
  document.addEventListener('change',e=>{
    const input=e.target;
    try {
      if(input.dataset.pictureBlur) saveBlur(input.dataset.pictureBlur,Number(input.value));
      if(input.id==='clock-format'){
        const next=input.value==='12';
        if(phone?.setClock12){if(!phone.setClock12(next))throw Error();}
        else localStorage.setItem(storageKey('clock12'),String(next));
        clock12=next; root.classList.toggle('clock12',clock12); hooks.render();
      }
      if(input.id==='alarm-ramp' && !phone.setAlarmRamp(input.checked)){input.checked=!input.checked;throw Error();}
      if(input.id==='alarm-volume'){
        const actual=phone.setAlarmVolume(Number(input.value));
        input.value=String(actual>=0?actual:JSON.parse(phone.status()).alarmVolume);
        document.querySelector('output[for="alarm-volume"]').value=input.value+' / '+input.max;
      }
    } catch { if(input.id==='clock-format')input.value=clock12?'12':'24'; hooks.toast('Couldn’t save that setting.'); }
    if(phone?.chooseTime)queueMicrotask(syncTimeControls);
  });
  function syncTimeControls() {
    for(const input of document.querySelectorAll('#overlay input[type=time]')){
      let wrap=input.parentNode;
      if(!wrap.classList.contains('planner-time')){
        const span=document.createElement('span');span.className='planner-time';
        input.before(span);span.appendChild(input);wrap=span;
      }
      wrap.dataset.value=input.value?window.formatPlannerTime(input.value):'Select time';
    }
  }
  function openTime(e) {
    const input=e.target;
    if(!input.matches('input[type=time]') || input.disabled || (e.type==='keydown' && !['Enter',' '].includes(e.key)))return;
    e.preventDefault();
    const now=new Date(), [hour,minute]=input.value ? input.value.split(':').map(Number) : [now.getHours(),now.getMinutes()];
    pendingTime={token:String(++pickerNumber),input};
    phone.chooseTime(pendingTime.token,hour,minute,!input.required);
  }
  window.onPlannerTime=(token,value)=>{
    if(!pendingTime || pendingTime.token!==token || !pendingTime.input.isConnected)return;
    const input=pendingTime.input;pendingTime=null;
    input.value=value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
  };
  window.onPlannerPicture=slot=>{if(slots.includes(slot))readPicture(slot);};
  function attach(callbacks) {
    hooks=callbacks; slots.forEach(readPicture);
    root.classList.toggle('clock12',clock12);
    if(phone?.chooseTime){
      new MutationObserver(syncTimeControls).observe(document.getElementById('overlay'),{subtree:true,childList:true});
      document.addEventListener('click',openTime,true);
      document.addEventListener('keydown',openTime,true);
    }
  }
  window.PlannerPreferences={appearanceFields,alarmFields,attach};
})();
