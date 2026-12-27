const now=new Date();
const pad=n=>String(n).padStart(2,'0');
const date=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
const state=Planner.initial();
state.sleepOverrides={
    [date]:{bed:'12:00',wake:'12:01',bedAlarm:true,wakeAlarm:true,
            extra:[{id:'regular',bed:'11:59',wake:'12:00',bedAlert:true}]}
};
const rules=[...Planner.rules(state),...Medicine.rules(state)];
const alarming=rules.find(r=>r.id==='bed-'+date);
const normal=rules.find(r=>r.id==='bed-'+date+'-regular');
const waking=rules.find(r=>r.id==='wake-'+date);
if(!alarming?.alarm||normal?.alarm||normal?.time!=='11:59'||!waking?.alarm)throw Error('Invalid v1.3 fixture '+JSON.stringify(rules));
if(!Phone.save(JSON.stringify(state),JSON.stringify(rules)))throw Error('Save failed');
const sounds=JSON.parse(Phone.status());
if(sounds.alarmSoundName!=='Sunrise-QA.wav'||sounds.soundName!=='Notice-QA.wav')throw Error('Legacy sound choices missing');
return 'PASS legacy sleep alarm and normal bedtime plus wake saved for '+date;
