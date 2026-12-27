const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const src=pathToFileURL(path.resolve(__dirname,'nightshift/app/src/main/assets/index.html')).href;
const players=['Gridline','Southwind','aim_77','Stronghold','Knightfall','Copper','venom','NORTH','Crosswave','Pioneer','Long_username_123456','Player_12'].map((name,i)=>({
 name,profile:{elo:2400-i*23},alerts:i%3!==2,checked:Date.now()-60000,
 matches:Array.from({length:i===10?26:12},(_,j)=>{
  const k=(i*3+j)%7,w=[true,true,false,true,false,false,true][k],kills=13+(i+5*j)%17,deaths=12+(i+3*j)%12;
  return {id:'1-fixture-'+i+'-'+j,finished:Date.now()-(3+i*15+(i===11?10080:i===10?j*48:j*245+(j>8?3500:0)))*60000,map:['mirage','nuke','dust2','ancient','anubis','inferno','overpass'][k],
   outcome:w?'Win':'Loss',score:w?'13 / 9':'10 / 13',rating:k===3?'':(kills/20).toFixed(2),kd:(kills/deaths).toFixed(2),kills:String(kills),deaths:String(deaths),assists:'4',hs:43+k,entry:j%4,triple:1,quad:k===2?1:0,mvps:k+1,aces:k===5?1:0,adr:'130',kr:'0.7'};
 })
}));
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const errors=[];
  const page=await browser.newPage({viewport:{width:360,height:800}});
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(3500);
  const q=s=>page.locator(s),click=s=>q(s).first().click();
  await page.goto(src);
  await click('.sleepedit');
  await q('#bed').fill('22:30');assert.equal(await q('#wake').inputValue(),'07:00');
  assert.equal(await q('#hours').inputValue(),'8');assert.equal(await q('#minutes').inputValue(),'30');
  await q('#wake').fill('06:15');assert.equal(await q('#bed').inputValue(),'22:30');
  await page.reload();await click('.sleepedit');
  assert.equal(await q('#wake').inputValue(),'06:15');assert.equal(await q('#bed').inputValue(),'22:30');
  await q('#hours').fill('6');await q('#hours').blur();assert.equal(await q('#wake').inputValue(),'05:15');
  await click('[data-add-period]');await q('#bed-1').fill('11:20');assert.equal(await q('#wake-1').inputValue(),'14:30');
  await q('#wake-1').fill('15:55');assert.equal(await q('#bed-1').inputValue(),'11:20');
  await page.reload();await click('.sleepedit');assert.equal(await q('#wake-1').inputValue(),'15:55');
  await click('[data-close]');
  await page.evaluate(ps=>localStorage.setItem('preview.cs2',JSON.stringify(ps)),players);
  await click('[data-tab=cs2]');
  assert.equal(await q('.player-card').count(),12);assert.equal(await q('.cs-day .player-card').first().locator('.open-match').count(),6);
  assert.equal(await q('[data-player="Long_username_123456"] .open-match').count(),26);
  assert.equal(await q('[data-player=Player_12] .open-match').count(),0);
  assert.match(await q('.match-facts').first().innerText(),/HS 43%/);
  await click('[data-player=Player_12] [data-profile]');
  assert.match(await q('.cs-detail').innerText(),/No matches in the last 72/);
  await click('[data-close]');
  await click('[data-player=Gridline] [data-profile]');
  assert.equal(await q('.cs-detail .open-match').count(),9);
  await click('[data-paste-ratings]');
  await q('#history-text').fill('Fri 18 Dec 03:12 W 13 : 9 Unranked 1.60 28 / 21 / 4 1.33 113.8 Ancient');
  assert.equal(await q('[data-import]').count(),1);
  await click('#import-ratings .primary');
  assert.equal(await q('.cs-detail [data-rate-match]').first().textContent(),'1.60*');
  await click('[data-close]');
  await click('[data-layout=list]');assert.equal(await q('.streak .result').count(),55);
  assert.ok((await q('.player-card').first().boundingBox()).height<67);
  assert.doesNotMatch(await q('#content').innerText(),/K\/R|ADR/);
  await click('[data-profile]');assert.equal(await q('.cs-detail .open-match').count(),9);
  assert.equal(await q('.official').first().textContent(),'0.65');
  await click('[data-rate-match]');await q('#match-rating').fill('1,71');await click('#rating-form .primary');
  assert.equal(await q('[data-rate-match]').first().textContent(),'1.71*');
  await click('[data-close]');await click('[data-layout=games]');
  assert.equal(await q('.game-mini').count(),33);
  await page.reload();await click('[data-tab=cs2]');assert.equal(await q('.game-mini').count(),33);
  await click('#settings');await click('[data-widgets]');await click('[data-widget-id]');
  await click('[data-preset-mask="64"]');assert.equal(await q('[data-group]:checked').count(),1);
  await click('[data-group="6"] >> xpath=../..//summary');await click('[data-bulk=none]');assert.equal(await q('[data-item]:checked').count(),0);
  await click('[data-bulk=all]');assert.equal(await q('[data-item]:checked').count(),12);
  await click('#widget-form .primary');assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('widget.preview')).mask),64);
  await page.evaluate(()=>window.openWidget('cs2','Southwind',''));assert.equal(await q('#sheettitle').textContent(),'Southwind');
  await click('[data-close]');
  for(const width of [320,360,393,440]){
    await page.setViewportSize({width,height:780});
    for(const t of ['list','games','day','profile']){
      await click(t==='profile'?'[data-profile]':'[data-layout='+t+']');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.sheet,.game-mini,.player-card,.cs-tools,.open-match')].every(e=>e.scrollWidth<=e.clientWidth+1)),width+' '+t);
    }
    await click('[data-close]');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS independent times and duration changes in split sleep, autosave, 12 players, 24h stats, 72h profiles, 26 recent matches, bulk paste, ratings, widgets and four widths');
  const p=await browser.newPage({viewport:{width:1170,height:838},deviceScaleFactor:1.2});
  const sheet=path.join(__dirname,'preview-116.html');
  require('node:fs').writeFileSync(sheet,'<style>*{box-sizing:border-box}body{margin:0;display:flex;gap:12px;padding:12px;background:#ccd5db}iframe{border:0;flex:1;min-width:0;height:814px;border-radius:18px}</style>'+Array(3).fill('<iframe src="'+src+'"></iframe>').join(''));
  await p.goto(pathToFileURL(sheet).href);
  p.setDefaultTimeout(4000);
  const frames=p.frames().slice(1);
  await frames[0].evaluate(ps=>localStorage.setItem('preview.cs2',JSON.stringify(ps)),players);
  for(const [idx,f] of frames.entries()){
    await f.locator('[data-tab=cs2]').click();
    await f.locator('#settings').click();await f.locator('[data-theme-choice=night]').click();await f.locator('[data-close]').click();
    await f.locator('[data-layout='+(idx===1?'list':'day')+']').click();
    if(idx===2)await f.locator('[data-profile]').first().click();
  }
  await p.screenshot({path:path.join(__dirname,'../outputs/Nightshift CS2 Preview.png')});
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
