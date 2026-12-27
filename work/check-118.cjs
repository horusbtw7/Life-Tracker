// Run with Playwright and Chrome. Only ephemeral browser data is used.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const Planner = require('./nightshift/app/src/main/assets/model.js');
const src = pathToFileURL(path.join(__dirname,'nightshift/app/src/main/assets/index.html')).href;
const store = 'nightshift.planner.v1';
const fixture = Planner.initial();
const week = [0,1,2,3,4,5,6];
fixture.sleep = week.map(()=>({bed:'06:00', wake:'16:00', wakeAlarm:true}));
fixture.blocks = [
  {id:'lunch',title:'Lunch',time:'12:00',days:week,alert:true},
  {id:'dinner',title:'Dinner',time:'21:00',days:week},
  {id:'night',title:'Night walk',time:'01:00',days:week}
];
fixture.workouts = [{id:'old',title:'Existing',time:'18:00',minutes:40,start:'2025-01-01',
  repeat:'weekly',days:week,skip:['2025-01-12'],done:['2025-01-11'],alert:true,
  moves:[{name:'Pull-ups',target:'3 x 8 · 20 kg'},{name:'Rows',target:'12, 10, 8',perSet:[12,10,8]}, {name:'Stretch',target:''}]}];

async function check(browser,width,theme){
  const page=await browser.newPage({viewport:{width,height:740},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(3500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const q=s=>page.locator(s),tap=s=>q(s).first().tap();
  const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),store);
  const seed=async state=>{await page.evaluate(([key,state])=>localStorage.setItem(key,JSON.stringify(state)),[store,state]);await page.reload();};
  const fit=async name=>{
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.sheet,.fields,.nav-reorder-row,.move-input,.count-box,.move-summary,.start-choice')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(overflow,[],name+' '+width+' '+JSON.stringify(overflow));
    if(process.env.QA_SHOTS)await page.screenshot({path:path.join(process.env.QA_SHOTS,name+'-'+width+'-'+theme+'.png')});
  };
  await page.goto(src);
  await page.evaluate(theme=>localStorage.setItem('nightshift.theme',theme),theme);
  await seed(fixture);
  assert.equal(await q('html').getAttribute('data-theme'),theme);
  const titles=()=>q('.timeline-row .eventtext strong').allTextContents();
  const automatic=await titles();
  await tap('#settings');await fit('settings');
  await q('#start-with').selectOption('wake');
  await tap('[data-close]');await page.reload();
  assert.deepEqual(await titles(),['Wake up','Existing','Dinner','Night walk','Bedtime','Lunch']);
  await fit('timeline');
  const changed=await read();
  assert.deepEqual(changed,fixture);
  changed.sleep=week.map(()=>({bed:'23:00',wake:'15:00',wakeAlarm:true}));
  await seed(changed);
  assert.deepEqual(await titles(),['Wake up','Existing','Dinner','Bedtime','Night walk','Lunch']);
  await tap('#settings');await q('#start-with').selectOption('block:lunch');await tap('[data-close]');
  assert.equal((await titles())[0],'Lunch');
  await tap('[data-block=lunch]');await q('#time').fill('22:00');await tap('#editor .primary');
  await page.reload();assert.equal((await titles())[0],'Lunch');
  await seed(fixture);
  await tap('#settings');await q('#start-with').selectOption('');await tap('[data-close]');
  assert.deepEqual(await titles(),automatic);
  await tap('#settings');await tap('[data-nav-order]');
  await tap('[data-nav-id=medicine][data-nav-move="-1"]');
  const order=()=>q('.navitem').evaluateAll(items=>items.map(b=>b.dataset.tab));
  const reordered=await order();
  assert.equal(reordered[1],'medicine');
  for(const id of reordered.filter(id=>id!=='workout'))await tap('[data-show-tab='+id+']');
  assert.equal(await q('[data-show-tab=workout]').isDisabled(),true);
  await fit('tabs');
  await tap('[data-close]');await page.reload();
  assert.deepEqual(await order(),['workout']);
  assert.equal(await q('.navitem.active').getAttribute('data-tab'),'workout');
  assert.equal(await page.evaluate(()=>window.handleBack()),false);
  await tap('#settings');await tap('[data-nav-order]');await tap('[data-nav-show]');await tap('[data-close]');
  assert.deepEqual(await order(),reordered);assert.deepEqual(await read(),fixture);
  await tap('[data-fit-edit=old]');
  const moves=q('.move-input');
  assert.equal(await moves.nth(0).locator('[data-count=reps]').inputValue(),'8');
  assert.equal(await moves.nth(1).locator('[data-goal-custom]').inputValue(),'12, 10, 8');
  await fit('legacy');
  await tap('#fit-form .primary');
  const saved=(await read()).workouts[0];
  for(const field of ['moves','done','skip','alert'])assert.deepEqual(saved[field],fixture.workouts[0][field]);
  await tap('[data-fit-new]');await q('#fit-title').fill('Strength');
  await tap('[data-fit-add]');await q('[aria-label="Exercise"]').fill('Bench');
  const sets=q('[data-count=sets]'), reps=q('[data-count=reps]');
  await tap('[aria-label="Increase sets"]');await tap('[aria-label="Decrease reps per set"]');
  assert.equal(await q('.move-summary output').innerText(),'4 × 9 · 36 reps');
  await sets.fill('0');await reps.fill('1.5');await tap('#fit-form .primary');
  assert.equal((await read()).workouts.length,1);
  await sets.fill('99');await reps.fill('999');await fit('counts');
  assert.equal(await q('[aria-label="Increase reps per set"]').isDisabled(),true);
  const boxes=await q('.count-box').evaluateAll(els=>els.map(el=>el.getBoundingClientRect()));
  assert.equal(boxes[0].y,boxes[1].y);assert.ok(boxes[0].right<boxes[1].left);
  await sets.fill('4');await reps.fill('12');await q('[data-goal-extra]').fill('15 kg');
  await tap('#fit-form .primary');await page.reload();
  await tap('[data-tab=workout]');
  const plan=(await read()).workouts[1];
  assert.equal(plan.moves[0].target,'4 × 12 · 15 kg');
  await tap('[data-fit-edit="'+plan.id+'"]');
  assert.equal(await reps.inputValue(),'12');await tap('[aria-label="Increase reps per set"]');
  await tap('#fit-form .primary');assert.equal((await read()).workouts[1].moves[0].target,'4 × 13 · 15 kg');
  await tap('[data-fit-edit="'+plan.id+'"]');await tap('[data-custom-goal]');
  await q('[data-goal-custom]').fill('13, 12, 10, 8');
  await tap('[data-custom-goal]');assert.equal(await reps.inputValue(),'13');
  await tap('[data-custom-goal]');await fit('custom');
  await tap('#fit-form .primary');assert.equal((await read()).workouts[1].moves[0].target,'13, 12, 10, 8');
  await tap('[data-fit-edit=old]');await tap('[data-fit-remove]');await tap('#fit-form .primary');
  assert.deepEqual((await read()).workouts[0].moves,fixture.workouts[0].moves.slice(1));
  assert.deepEqual(errors,[]);
  await page.close();console.log('PASS',width,theme);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  try{for(const width of [320,360,393])for(const theme of ['white','night'])await check(browser,width,theme);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
