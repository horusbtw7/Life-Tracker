(() => {
  'use strict';
  let current;
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const titles={background:'App background',sleep:'Sleep schedule card',alarm:'Alarm screen'};

  function close(discard) {
    if(!current)return false;
    const {dialog,options,observer,focus}=current;
    current=null; observer.disconnect();
    dialog.close(); dialog.remove();
    if(discard)options.discard();
    if(focus?.isConnected)focus.focus({preventScroll:true});
    return true;
  }

  function scheduleScene(scene,hooks) {
    const shell=document.querySelector('.shell').cloneNode(true);
    shell.querySelector('main').innerHTML=hooks.schedule();
    const nav=document.getElementById('nav').cloneNode(true);
    nav.className='picture-preview-nav';
    const tabs=nav.querySelectorAll('[data-tab]');
    for(const tab of tabs)tab.classList.toggle('active',tab.dataset.tab==='schedule');
    scene.append(shell,nav);
    scene.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
    hooks.paintSky(shell.querySelector('canvas'));
    return shell.querySelector('.sleepcard');
  }

  async function open(options) {
    const image=new Image(); image.src=options.original; await image.decode();
    close(true);
    const {slot,frame,hooks}=options;
    const focus=document.activeElement;
    const dialog=document.createElement('dialog'); dialog.id='picture-editor';
    dialog.setAttribute('aria-labelledby','picture-title');
    dialog.innerHTML=`<div class="picture-layout"><h2 id="picture-title">Frame ${titles[slot].toLowerCase()}</h2>
      <div id="picture-stage" aria-label="Photo preview. Drag to position the picture." tabindex="0"><div class="picture-scene" inert></div></div>
      <p class="hint">Drag to position the photo. Pinch or use the slider to zoom.</p>
      <label class="picture-slider" for="picture-zoom">Zoom <output id="picture-zoom-value"></output><input id="picture-zoom" type="range" min="1" max="5" step=".01"></label>
      <label class="picture-slider" for="picture-rotation">Rotation <output id="picture-angle-value"></output><input id="picture-rotation" type="range" min="-180" max="180" step="1"></label>
      ${options.blur===null?'':`<label class="picture-slider" for="picture-blur">Blur <output id="picture-blur-value"></output><input id="picture-blur" type="range" min="0" max="30" value="${options.blur}"></label>`}
      <div class="picture-bottom"><button type="button" class="secondary" id="picture-cancel">Cancel</button><button type="button" class="primary" id="picture-apply">Use picture</button></div>
      <p class="error" role="alert"></p></div>`;
    document.body.append(dialog); dialog.showModal();
    const get=q=>dialog.querySelector(q);
    const scene=get('.picture-scene'),stage=get('#picture-stage');
    scene.dataset.slot=slot;
    const screenSize=()=>{
      const alarm=slot==='alarm' && window.Phone?.alarmPreviewSize;
      if(alarm)try{
        const {width,height}=JSON.parse(window.Phone.alarmPreviewSize());
        if(width>0&&height>0)return [width,height];
      }catch{}
      return [document.documentElement.clientWidth,window.innerHeight];
    };
    const sizeScene=()=>{
      const [width,height]=screenSize();scene.style.width=width+'px';scene.style.height=height+'px';
    };
    sizeScene();
    let surface=scene;
    if(slot==='alarm'){
      const time=document.querySelector('.clockvalue:last-child')?.textContent || '07:00';
      scene.innerHTML='<div class="alarm-preview-copy"><span></span><strong>Wake up</strong></div><div class="alarm-preview-dismiss">Dismiss alarm</div>';
      scene.querySelector('span').textContent=time;
    }else{
      const card=scheduleScene(scene,hooks);
      if(slot==='sleep')surface=card;
      if(slot==='sleep'&&document.documentElement.classList.contains('custom-background')){
        const backdrop=document.createElement('div');backdrop.className='picture-saved-background';scene.prepend(backdrop);
      }
    }
    const layer=document.createElement('div');layer.className='picture-layer';
    const canvas=document.createElement('canvas');layer.append(canvas);surface.prepend(layer);
    const ctx=canvas.getContext('2d',{alpha:false});
    const number=(value,fallback)=>Number.isFinite(value)?value:fallback;
    const settings={x:clamp(number(frame?.x,.5),0,1),y:clamp(number(frame?.y,.5),0,1),
      zoom:clamp(number(frame?.zoom,1),1,5),rotation:clamp(number(frame?.rotation,0),-180,180)};
    let width,height,fit,scale,cos,sin,originY;
    function draw() {
      width=surface.clientWidth;height=surface.clientHeight;
      const angle=settings.rotation*Math.PI/180;cos=Math.cos(angle);sin=Math.sin(angle);
      const extentX=Math.abs(cos)*width+Math.abs(sin)*height;
      const extentY=Math.abs(sin)*width+Math.abs(cos)*height;
      scale=Math.max(extentX/image.naturalWidth,extentY/image.naturalHeight)*settings.zoom;
      const marginX=Math.min(.5,extentX/(2*scale*image.naturalWidth));
      const marginY=Math.min(.5,extentY/(2*scale*image.naturalHeight));
      settings.x=clamp(settings.x,marginX,1-marginX);settings.y=clamp(settings.y,marginY,1-marginY);
      const density=Math.min(2,Math.max(1,window.devicePixelRatio),1920/Math.max(width,height));
      const w=Math.max(1,Math.round(width*density)),h=Math.max(1,Math.round(height*density));
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      ctx.setTransform(w/width,0,0,h/height,w/2,h/2);ctx.rotate(angle);ctx.scale(scale,scale);
      ctx.drawImage(image,-settings.x*image.naturalWidth,-settings.y*image.naturalHeight);
      get('#picture-zoom').value=settings.zoom;get('#picture-zoom-value').value=Math.round(settings.zoom*100)+'%';
      get('#picture-rotation').value=settings.rotation;get('#picture-angle-value').value=settings.rotation+'°';
    }
    function layout(){
      sizeScene();
      const sceneHeight=slot==='sleep'?Math.min(scene.clientHeight,surface.clientHeight+100):scene.clientHeight;
      originY=slot==='sleep'?Math.max(0,surface.offsetTop-48):0;
      fit=Math.min(stage.clientWidth/scene.clientWidth,stage.clientHeight/sceneHeight);
      scene.style.transform='scale('+fit+')';
      const clip=get('.picture-clip');
      clip.style.width=scene.clientWidth*fit+'px';clip.style.height=sceneHeight*fit+'px';
      scene.style.top=(-originY*fit)+'px';
      draw();
    }
    const clip=document.createElement('div');clip.className='picture-clip';scene.before(clip);clip.append(scene);
    const observer=new ResizeObserver(layout);
    current={dialog,options,observer,focus};layout();observer.observe(stage);
    get('#picture-zoom').oninput=e=>{settings.zoom=Number(e.target.value);draw();};
    get('#picture-rotation').oninput=e=>{settings.rotation=Number(e.target.value);draw();};
    const blurControl=get('#picture-blur');
    if(blurControl){
      blurControl.oninput=()=>{
        canvas.style.filter='blur('+blurControl.value+'px)';
        get('#picture-blur-value').value=blurControl.value+' px';
      };
      layer.classList.add('preview-edit-blur');
      blurControl.oninput();
    }
    const pointers=new Map();
    function gesture(){
      const [a,b]=pointers.values();
      return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)}:{...a,d:0};
    }
    function pan(dx,dy){
      settings.x-=(cos*dx+sin*dy)/(fit*scale*image.naturalWidth);
      settings.y-=(-sin*dx+cos*dy)/(fit*scale*image.naturalHeight);
    }
    stage.onpointerdown=e=>{
      stage.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    };
    stage.onpointermove=e=>{
      if(!pointers.has(e.pointerId))return;
      const before=gesture();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const after=gesture();
      if(before.d>0&&after.d>0){
        const oldZoom=settings.zoom,newZoom=clamp(oldZoom*after.d/before.d,1,5);
        const rect=canvas.getBoundingClientRect();
        const shift=1-oldZoom/newZoom;
        pan(-(before.x-rect.left-rect.width/2)*shift,-(before.y-rect.top-rect.height/2)*shift);
        settings.zoom=newZoom;
      }
      pan(after.x-before.x,after.y-before.y);draw();
    };
    stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=e=>pointers.delete(e.pointerId);
    stage.onkeydown=e=>{
      const directions={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]};
      if(directions[e.key]){e.preventDefault();pan(...directions[e.key]);draw();}
    };
    dialog.oncancel=e=>{e.preventDefault();close(true);};
    get('#picture-cancel').onclick=()=>close(true);
    get('#picture-apply').onclick=()=>{
      try {
        if(!options.save(canvas.toDataURL('image/jpeg',.88),settings,blurControl?Number(blurControl.value):null))throw Error();
        close(false);
      }catch{get('.error').textContent='Couldn’t save this picture. Try a smaller photo or free some space.';}
    };
  }
  window.PictureEditor={open,cancel:()=>close(true),active:()=>!!current};
})();
