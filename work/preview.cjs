const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const { chromium } = require('playwright');
const assets = path.join(__dirname,'nightshift/app/src/main/assets');
const output = path.resolve(__dirname,'../outputs');
const read = name => fs.readFileSync(path.join(assets,name),'utf8');
const state = require(path.join(assets,'model.js')).initial();
const week = [0,1,2,3,4,5,6];
state.sleep = week.map(()=>({bed:'01:00',wake:'05:00',wakeAlarm:true,
  extra:[{id:'afternoon',bed:'13:00',wake:'17:00',wakeAlarm:true}]}));
state.blocks.push({id:'walk',title:'Morning walk',time:'07:00',days:week,alert:false});
const anchor = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Qyzylorda'}).format(new Date());
state.medicines = [{id:'sample',name:'Example medicine',intervalDays:2,startDate:anchor,remind:true,
  doses:[{id:'sample-am',time:'08:00',pills:'1',takenDates:[]},{id:'sample-pm',time:'20:00',pills:'1',takenDates:[]}]}];
state.workouts=[{id:'sample-fit',title:'Upper body',start:anchor,repeat:'interval',interval:2,time:'18:30',days:week,minutes:45,moves:[{name:'Pull-ups',target:'3 × 8'},{name:'Dumbbell press',target:'3 × 10'},{name:'Rows',target:'4 × 10'}],done:[],skip:[]}];
state.subscriptions=[{id:'demo',name:'Codex Pro',start:anchor,unit:'month',duration:1}];
state.medicines[0].initialPills='180';
state.medicines[0].doses[0].attach='block:walk';
state.medicines[0].doses[0].takenDates=Array.from({length:23},(_,i)=>new Date(Date.parse(anchor)-(i+1)*2*86400000).toISOString().slice(0,10));
state.medicines[0].startDate=state.medicines[0].doses[0].takenDates.at(-1);
state.tasks.push({id:'laundry',title:'Do laundry',date:'',time:'',unit:'none',interval:1,alert:false,done:false});
const key = 'nightshift.interactive-preview.v1';
let html = read('index.html');
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,file)=>'<style>'+read(file)+'</style>');
const scripts = [...html.matchAll(/<script defer src="([^"]+)"><\/script>/g)].map(x=>x[1]);
html = html.replace(/<script defer src="[^"]+"><\/script>/g,'');
const seed = 'try{const key='+JSON.stringify(key)+';if(!localStorage.getItem(key))localStorage.setItem(key,'+JSON.stringify(JSON.stringify(state))+');}catch(e){}';
const js = scripts.map(file=>read(file).replaceAll('nightshift.planner.v1',key));
html = html.replace('</body>',()=>[seed,...js].map(s=>'<script>'+s.replace(/<\/script/gi,'<\\/script')+'</script>').join('\n')+'</body>');
const preview = path.join(output,'Nightshift Preview.html');
fs.writeFileSync(preview,html);

(async()=>{
  const browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1171,height:842},deviceScaleFactor:1.3});
    const sheet=path.join(__dirname,'preview-sheet.html');
    const src = pathToFileURL(preview).href;
    fs.writeFileSync(sheet,'<style>*{box-sizing:border-box}body{margin:0;display:flex;gap:13px;padding:12px;background:#d8dfd9}iframe{background:#f7f6f1;flex:1;min-width:0;height:818px;border:1px solid #bbc7bd;border-radius:17px}</style>'+Array.from({length:3},()=>'<iframe src="'+src+'"></iframe>').join(''));
    await page.goto(pathToFileURL(sheet).href);
    const frames=page.frames().filter(f=>f.parentFrame());
    for(const f of frames) await f.getByText('8h of sleep total',{exact:true}).waitFor({timeout:6000});
    for(const f of frames.slice(1)){
      await f.locator('#settings').click();await f.locator('[data-theme-choice=night]').click();await f.locator('[data-close]').click();
    }
    await frames[1].locator('#settings').click();
    await frames[1].locator('[aria-label=Violet]').click();
    await frames[1].locator('[data-close]').click();
    await frames[1].locator('[data-tab=workout]').click();
    await frames[2].getByRole('button',{name:'Medicine',exact:true}).click();
    await frames[2].getByText('Scheduled doses',{exact:true}).waitFor();
    await page.screenshot({path:path.join(output,'Nightshift Preview.png')});
    const test=frames[1];
    await test.goto(src);
    await test.locator('html[data-theme="night"]').waitFor();
    await test.getByRole('button',{name:'Tasks',exact:true}).click();
    await test.getByRole('button',{name:'Add task'}).click();
    const scheme=await test.locator('.sheet input').first().evaluate(e=>getComputedStyle(e).colorScheme);
    if(scheme!=='dark') throw Error('Night editor did not inherit the dark palette');
    await test.getByRole('button',{name:'Close',exact:true}).click();
    await test.locator('#settings').click();await test.getByRole('button',{name:'Day',exact:true}).click();
    await test.goto(src);
    await test.locator('html[data-theme="white"]').waitFor();
    console.log('Verified Day and Night persistence and dark editor controls.');
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
