const $=id=>document.getElementById(id);
const colors=['#0f766e','#2563eb','#ba4821','#8b45c1','#b81460','#087c94'];
let sessions=[],ref,active,target,tab=0,aligned=true,serial=0,busy=false;
const group=()=>sessions.filter(s=>s.view===ref.view);
const included=()=>group().filter(s=>s!==ref && s.checked);
const opt=(id,items,value)=> {
  $(id).replaceChildren(...items.map(([v,label])=>new Option(label,v)));
  $(id).value=value;
};
const fmt=(v,n=1)=>Number.isFinite(v)?v.toFixed(n):'—';
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
const span=s=>Math.max(0,...s.marks.filter(Boolean).flatMap(p=>s.marks.filter(Boolean).map(q=>dist(p,q))));
let preferAligned=true;
const estimate=s=>fit(s.marks,ref.marks);
const transform=s=>{
  const t=estimate(s);
  return usableFit(t,s.diameter,ref.diameter)?t:null;
};
const color=s=>s===ref?colors[0]:(colors[1+group().filter(p=>p!==ref).indexOf(s)]||"hsl("+((s.key*137.508)%360)+" 80% 35%)");
const byKey=id=>sessions.find(s=>s.key===Number($(id).value));
// Each view has consecutive display numbers. Internal keys stay stable across edits.
const label=s=>(group().indexOf(s)+1)+' · '+s.name;
let removed=null,viewport=null;
function resetView(){
  viewport=null;
  $('zoom').value=1;
}
const markNames=s=>s.marks.length===3?['Left earlobe','Chin feature','Right earlobe']:s.marks.map((_,i)=>i<5?'Jaw '+(i+1):'Neck '+(i-4));
function clonePoints(s){return structuredClone({marks:s.marks,xy:s.xy});}
function switchView(s){
  ref=active=s;target=null;tab=0;resetView();
}
function msg(t){$('status').textContent=t;}
async function add(file,name,view,meta={}){
  const blob=new Blob([await file.arrayBuffer()],{type:file.type});
  const fileId=JSON.stringify([view,file.name,file.size]);
  for(const previous of sessions.filter(s=>s.fileId===fileId)){
    const bytes=new Uint8Array(await previous.blob.arrayBuffer());
    if(new Uint8Array(await blob.arrayBuffer()).every((v,i)=>v===bytes[i]))return false;
  }
  const img=await decodePhoto(blob);
  if(meta.size && (meta.size[0]!==img.width||meta.size[1]!==img.height)) throw Error('Size mismatch');
  const inFrame=p=>valid(p)&&p[0]>=0&&p[1]>=0&&p[0]<img.width&&p[1]<img.height;
  const marks=[3,7].includes(meta.marks?.length)&&meta.marks.every(inFrame)?meta.marks:[null,null,null];
  const saved=Object.fromEntries(ids.filter(id=>inFrame(meta.xy?.[id])).map(id=>[id,meta.xy[id]]));
  const result=Object.keys(saved).length?{xy:saved,diameter:Number(meta.diameter)||null}:detect(img);
  const s={key:++serial,img,name,view,marks,...result,checked:true,source:Object.keys(saved).length?'Imported':'Detected'};
  s.initial=clonePoints(s);
  s.fileId=fileId;s.blob=blob;
  if(removed?.photo.fileId===s.fileId){
    sessions.splice(removed.index,0,s);
    removed=null;
  }else sessions.push(s);
  if(!ref)switchView(s);
}
async function load(files){
  if(busy||restoring||!files.length)return;
  const project=files.find(f=>/\.placement$/i.test(f.name));
  if(project){
    if(files.length!==1)return msg('Open one project at a time.');
    if(sessions.length&&!confirm('Replace this workspace with the saved project?'))return;
    busy=true;
    try{
      await unpackProject(new Blob([await project.arrayBuffer()]));
      render();msg('Project opened · '+sessions.length+' photos.');
    }catch{msg('Could not open project. Existing photos were kept.');}
    finally{busy=false;}
    return;
  }
  busy=true;
  const before=sessions.length,paths=new Map(files.map(f=>[f.webkitRelativePath||f.name,f]));
  const manifests=Array.from(paths.keys()).filter(k=>k.endsWith('/session.json')).sort();
  let skipped=0,duplicates=0;
  const attempt=async(file,name,view,m)=>{
    msg('Reading '+name+' · '+view);
    try{if(await add(file,name,view,m)===false)duplicates++;}catch(e){console.warn(e);skipped++;}
  };
  try{
    if(manifests.length){
      for(const path of manifests){
        const dir=path.slice(0,-12);
        try{
          const records=JSON.parse(await paths.get(path).text());
          for(const [v,m] of Object.entries(records)){
            const view=new Map([['중앙','Front'],['왼쪽','Left'],['오른쪽','Right']]).get(v)||v;
            await attempt(paths.get(dir+m.image),dir.split('/').at(-2),view,m);
          }
        }catch{skipped++;}
      }
    }else for(const f of files) if(/\.(jpe?g|png)$/i.test(f.name))await attempt(f,f.name,'Front');
    msg((sessions.length-before)+' images added · '+duplicates+' already loaded · '+skipped+' skipped.');
    render();
  }finally{busy=false;}
}
for(const [btn,input] of [['photos','files'],['folder','directory']]){
  $(btn).onclick=()=>$(input).click();
  $(input).onchange=e=>{load([...e.target.files]);e.target.value='';};
}
$('empty').onclick=()=>$('files').click();
document.ondragover=e=>e.preventDefault();
document.ondrop=e=>{e.preventDefault();load([...e.dataTransfer.files]);};
$('reference').onchange=()=>{
  active=ref=byKey('reference');
  ref.checked=true;
  resetView();
  render();
};
$('view').onchange=()=>{switchView(sessions.find(s=>s.view===$('view').value));render();};
$('target').onchange=()=>{target=byKey('target');render();};
$('clear').onclick=()=>{
  if(!confirm('Clear all photos and edits from this browser? Saved project files are kept.'))return;
  sessions=[];ref=active=target=removed=null;serial=0;tab=0;resetView();render();msg('Session list cleared.');
};
$('remove').onclick=()=>{
  if(!confirm('Remove '+label(active)+' ('+active.view+') from this list? The original file will stay on disk.'))return;
  removed={photo:active,index:sessions.indexOf(active),wasRef:ref===active};
  sessions=sessions.filter(s=>s!==active);
  if(active===ref)switchView(group()[0]||sessions[0]);
  active=ref;resetView();render();msg('Photo removed. Undo remove restores the photo and its edits.');
};
$('undo').onclick=()=>{
  if(!removed)return;
  const {photo,index,wasRef}=removed;
  sessions.splice(index,0,photo);
  if(wasRef||ref?.view!==photo.view)switchView(photo);
  active=photo;tab=0;removed=null;resetView();render();msg('Photo and edits restored.');
};
function missing(s){
  return [...s.marks.map((p,i)=>p?null:'m'+i).filter(Boolean),...ids.filter(id=>!s.xy[id])];
}
$('confirmPoints').onclick=()=>{
  if(!active.confirmed && ids.some(id=>!active.xy[id]))return;
  active.confirmed=!active.confirmed;
  render();
};
$('reset').onclick=()=>{if(!active.confirmed)Object.assign(active,structuredClone(active.initial));render();};
$('unset').onclick=()=>{setPoint(null);render();};
$('raw').onclick=()=>{preferAligned=false;render();};
$('aligned').onclick=()=>{preferAligned=true;render();};
$('alpha').oninput=()=>paintComparison();
$('zoom').oninput=()=>zoomAt(+$('zoom').value);
$('homeZoom').onclick=()=>{resetView();editor();};
$('point').oninput=()=>{
  const p=points(active)[$('point').value];
  if(p&&viewport&&viewport.zoom>1)viewport.center=p.slice();
  editor();
};
[...$('tabs').children].forEach((b,i)=>b.onclick=()=>{tab=i;render();});
opt('focus',ids.map(id=>[id,id]),'2');
$('pattern').innerHTML=ids.map(id=>{
  const [x,y]=layout[id],X=150+x*21,Y=73+y*19;
  return '<circle cx="'+X+'" cy="'+Y+'" r="8" fill="white" stroke="#0f766e" stroke-width="2"/><circle cx="'+(X+4)+'" cy="'+(Y-3)+'" r="4" fill="#2563eb"/>';
}).join('');
function render(){
  $('undo').hidden=!removed;
  [...$('tabs').children].forEach((b,i)=>{b.classList.toggle('on',i===tab);b.disabled=i>0&&!ref;});
  $('work').hidden=!ref;$('empty').hidden=!!ref;
  $('list').replaceChildren();$('clear').disabled=!ref;
  if(!ref){
    comparisonView=null;
    opt('reference',[],0);opt('view',[['Front','Front']],'Front');
    for(const id of ['editor','overlay','plot']){
      const c=$(id);c.width=c.width;c.hits=[];c.native=null;
    }
    saveWorkspace();
    for(const id of ['data','summary','checks','editing','legend','target'])$(id).replaceChildren();
    return;
  }
  opt('view',[...new Set(sessions.map(s=>s.view))].map(v=>[v,v]),ref.view);
  opt('reference',group().map(s=>[s.key,label(s)]),ref.key);
  for(const s of group()){
    const row=document.createElement('div'),box=document.createElement('input'),b=document.createElement('button'),small=document.createElement('small');
    row.className='item'+(s===active?' current':'');
    if(s===ref){
      const badge=document.createElement('span');
      badge.className='badge';badge.textContent='★ Reference';b.append(badge);
    }else{
      box.type='checkbox';box.checked=s.checked;
      box.ariaLabel='Include '+label(s);box.onchange=()=>{s.checked=box.checked;render();};
      row.append(box);
    }
    b.append(label(s));
    small.textContent=Object.keys(s.xy).length+'/10 points · '+s.marks.filter(Boolean).length+'/'+s.marks.length+' landmarks';
    b.append(small);
    if(s.confirmed){
      const state=document.createElement('small');
      state.className='confirmed';state.textContent='✓ Confirmed';b.append(state);
    }
    b.onclick=()=>{active=s;tab=0;resetView();render();};
    row.append(b);$('list').append(row);
  }
  ['registration','comparison','stats'].forEach((id,i)=>$(id).hidden=i!==tab);
  $('results').hidden=tab!==1;
  if(!included().includes(target))target=included()[0];
  $('export').disabled=$('save').disabled=!target;
  if(tab===0){
    $('editing').textContent=label(active)+' · '+active.source;
    const pending=missing(active),electrodes=pending.filter(k=>!k.startsWith('m'));
    const locked=!!active.confirmed;
    $('confirmPoints').textContent=locked?'Edit points':'Confirm points';
    $('confirmPoints').disabled=!locked&&electrodes.length>0;
    $('unset').disabled=$('reset').disabled=locked;
    $('progress').classList.toggle('confirmed',locked);
    $('progress').textContent=(locked?'✓ Confirmed for this photo. Points are locked until you choose Edit points.':
      electrodes.length?'Missing electrodes · '+electrodes.join(', '):'10/10 electrodes · Confirm after checking their centers.')+
      (pending.length>electrodes.length?' Missing landmarks · aligned comparison unavailable.':'');
    const options=[...markNames(active).map((name,i)=>['m'+i,name]),...ids.map(id=>[id,'Electrode '+id])];
    for(const item of options)if(pending.includes(item[0]))item[1]+=' (missing)';
    opt('point',options,options.some(o=>o[0]===$('point').value)?$('point').value:'m0');
    $('guide').textContent=active.marks.length===3?'Gold landmarks in screen order · left earlobe bottom, matching feature under the chin, right earlobe bottom. Check all three before alignment.':'Gold landmarks · five jaw points and two neck points from OpenCV V3.';
    editor();
  }
  quality();
  if(tab===1)compare();
  if(tab===2)statistics();
  saveWorkspace();
}
// All screen interactions are converted back to native image pixels.
function frame(id,s,zoom,focus,edit=false){
  const c=$(id),ctx=c.getContext('2d'),w=c.width,h=c.height;
  const pts=Object.values(edit?s.initial.xy:s.xy);
  let center=[s.img.width/2,s.img.height/2],width=Math.max(s.img.width,s.img.height*w/h);
  if(pts.length>=5){
    const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
    center=[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2];
    width=Math.max(1,(Math.max(...xs)-Math.min(...xs))*1.29,(Math.max(...ys)-Math.min(...ys))*w/h*1.45);
    if(edit)width=Math.max(width,s.img.width*1.04);
  }
  if(edit){
    if(!viewport){
      const fit=Math.min(1,width/Math.max(s.img.width,s.img.height*w/h));
      const min=Math.max(.001,Math.floor(fit*1000)/1000);
      viewport={center,zoom:1,min};
      $('zoom').min=min;
    }
    zoom=viewport.zoom;
    const half=[width/zoom/2,width/zoom*h/w/2];
    center=viewport.center=viewport.center.map((v,i)=>{
      const size=i?s.img.height:s.img.width;
      if(half[i]*2>=size)return size/2;
      return Math.max(half[i],Math.min(size-half[i],v));
    });
    $('ratio').textContent=Math.round(zoom*100)+'%';
  }else{
    if(comparisonView?.ref!==ref)comparisonView={ref,center,zoom:1};
    zoom=comparisonView.zoom;
    const half=[width/zoom/2,width/zoom*h/w/2];
    center=comparisonView.center=comparisonView.center.map((v,i)=>{
      const size=i?s.img.height:s.img.width;
      const edge=Math.min(half[i],size/2);
      return Math.max(edge,Math.min(size-edge,v));
    });
  }
  const scale=w*zoom/width;
  const screen=([x,y])=>[(x-center[0])*scale+w/2,(y-center[1])*scale+h/2];
  const native=([x,y])=>[(x-w/2)/scale+center[0],(y-h/2)/scale+center[1]];
  ctx.clearRect(0,0,w,h);
  c.hits=[];c.native=native;
  function image(photo,t=identity,opacity=1){
    ctx.save();ctx.globalAlpha=opacity;ctx.translate(...screen([0,0]));ctx.scale(scale,scale);
    ctx.transform(t.a,t.b,-t.b,t.a,t.x,t.y);ctx.drawImage(photo.img,0,0);ctx.restore();
  }
  function marker(p,key,col,selected=false,text='',radius=10){
    const [x,y]=screen(p);
    c.hits.push({x,y,key});
    ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);
    ctx.strokeStyle='white';ctx.lineWidth=7;ctx.stroke();ctx.strokeStyle=col;ctx.lineWidth=4;ctx.stroke();
    if(selected){ctx.beginPath();ctx.arc(x,y,radius+7,0,Math.PI*2);ctx.strokeStyle='#101d36';ctx.lineWidth=3;ctx.stroke();}
    if(text){
      ctx.font='bold '+(edit?25:21)+'px system-ui';
      ctx.strokeStyle='white';ctx.lineWidth=5;ctx.strokeText(text,x+13,y-14);
      ctx.fillStyle='#172033';ctx.fillText(text,x+13,y-14);
    }
  }
  return {c,ctx,w,h,screen,native,scale,image,marker};
}
function points(s){return {...s.xy,...Object.fromEntries(s.marks.map((p,i)=>['m'+i,p]))};}
function zoomAt(value,anchor=viewport.center){
  const z=Math.max(viewport.min,Math.min(8,value));
  viewport.center=anchor.map((p,i)=>p+(viewport.center[i]-p)*viewport.zoom/z);
  viewport.zoom=z;
  $('zoom').value=z;
  editor();
}
$('editor').addEventListener('wheel',e=>{
  if(!viewport||drag||!e.deltaY)return;
  e.preventDefault();
  const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?400:1);
  zoomAt(viewport.zoom*Math.exp(-Math.max(-180,Math.min(180,pixels))*.0014),locate(e).p);
},{passive:false});
function editor(){
  const key=$('point').value,pts=points(active);
  const f=frame('editor',active,+$('zoom').value,pts[key],true);
  f.c.discRadius=(active.diameter||0)*f.scale*.68;
  f.image(active);
  for(const [id,p] of Object.entries(pts))if(p)f.marker(p,id,id.startsWith('m')?'#b76b00':'#006759',key===id,id,15);
}
function locate(e){
  const c=e.currentTarget,b=c.getBoundingClientRect();
  const x=(e.clientX-b.left)*c.width/b.width,y=(e.clientY-b.top)*c.height/b.height;
  const hits=c.hits.map(p=>[p.key,Math.hypot(p.x-x,p.y-y)]).sort((a,b)=>a[1]-b[1]);
  const nearest=hits[0];
  const radius=c.id==='editor'?Math.max(24*c.width/b.width,nearest?.[0].startsWith('m')?26:c.discRadius):26;
  return {p:c.native([x,y]),key:nearest?.[1]<=radius?nearest[0]:null};
}
function setPoint(p){
  if(active.confirmed)return;
  const key=$('point').value;
  if(p&&(p[0]<0||p[1]<0||p[0]>=active.img.width||p[1]>=active.img.height))return;
  if(key.startsWith('m'))active.marks[Number(key.slice(1))]=p;
  else if(p)active.xy[key]=p;
  else delete active.xy[key];
}
let drag;
$('editor').onpointerdown=e=>{
  if(e.button!==0||drag)return;
  const {p,key}=locate(e);
  const placing=!key&&!e.shiftKey&&!active.confirmed&&!points(active)[$('point').value];
  drag={native:e.currentTarget.native,x:e.clientX,y:e.clientY,pan:e.shiftKey||!key||active.confirmed,origin:p,center:viewport.center};
  drag.start=key?points(active)[key]:p;
  drag.placing=placing;
  e.currentTarget.setPointerCapture(e.pointerId);
  if(drag.pan)return;
  if(key)$('point').value=key;
  editor();
};
$('editor').onpointermove=e=>{
  if(!drag){
    const hit=locate(e).key;
    e.currentTarget.style.cursor=e.shiftKey?'grab':hit?(active.confirmed?'pointer':'move'):
      active.confirmed||points(active)[$('point').value]?'grab':'crosshair';
    return;
  }
  if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3&&!drag.moved)return;
  drag.moved=true;
  const c=e.currentTarget,b=c.getBoundingClientRect();
  const p=drag.native([(e.clientX-b.left)*c.width/b.width,(e.clientY-b.top)*c.height/b.height]);
  if(drag.pan)viewport.center=drag.center.map((x,i)=>x+drag.origin[i]-p[i]);
  else setPoint(p.map((v,i)=>drag.start[i]+v-drag.origin[i]));
  editor();
};
$('editor').onpointerup=$('editor').onpointercancel=e=>{
  if(!drag)return;
  if(drag.placing&&!drag.moved&&e.type==='pointerup')setPoint(drag.origin);
  if(drag.placing&&!drag.moved&&points(active)[$('point').value]){
    const pending=missing(active);
    if(pending.length)$('point').value=pending[0];
  }
  drag=null;render();
};
let pan=null,comparisonView=null;
function focusPoint(id){
  $('focus').value=id;
  if(comparisonView&&ref.xy[id])comparisonView.center=ref.xy[id].slice();
  tab=1;render();
}
$('resetCompare').onclick=()=>{comparisonView=null;compare();};
for(const id of ['overlay','plot']){
  const c=$(id);
  c.onpointerdown=e=>{
    if(e.button!==0||pan)return;
    const {key,p}=locate(e);
    pan={id:e.pointerId,key,p,center:comparisonView.center,native:c.native,x:e.clientX,y:e.clientY};
    c.setPointerCapture(e.pointerId);
  };
  c.onpointermove=e=>{
    if(!pan||pan.id!==e.pointerId)return;
    if(!pan.moved&&Math.hypot(e.clientX-pan.x,e.clientY-pan.y)<3)return;
    pan.moved=true;
    const b=c.getBoundingClientRect();
    const p=pan.native([(e.clientX-b.left)*c.width/b.width,(e.clientY-b.top)*c.height/b.height]);
    comparisonView.center=pan.center.map((v,i)=>v+pan.p[i]-p[i]);
    paintComparison();
  };
  c.onpointerup=c.onpointercancel=e=>{
    if(!pan||pan.id!==e.pointerId)return;
    const {moved,key}=pan;
    pan=null;
    if(!moved&&key&&e.type==='pointerup')focusPoint(key);
  };
  c.addEventListener('wheel',e=>{
    e.preventDefault();
    if(pan||!comparisonView)return;
    const {p}=locate(e),v=comparisonView;
    const amount=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?400:1);
    const z=Math.max(.25,Math.min(10,v.zoom*Math.exp(-Math.max(-180,Math.min(180,amount))*.0014)));
    v.center=p.map((x,i)=>x+(v.center[i]-x)*v.zoom/z);
    v.zoom=z;
    paintComparison();
  },{passive:false});
}
function drawMap(f,photos,plot){
  const {ctx,w,h,screen,scale,marker}=f;
  const focus=$('focus').value;
  if(plot){
    const unit=span(ref)||ref.img.width,origin=ref.xy[2]||[ref.img.width/2,ref.img.height/2];
    const step=[.1,.2,.5,1,2,5,10,20,50,100].find(v=>v*unit*scale/100>=84)||100;
    const gap=unit*scale*step/100;
    const [ox,oy]=screen(origin);
    ctx.font='18px system-ui';ctx.fillStyle='#64758a';
    for(const [offset,end,vertical] of [[ox,w,true],[oy,h,false]]){
      for(let i=Math.ceil(-offset/gap);i<=(end-offset)/gap && gap>0;i++){
        const p=offset+i*gap;
        ctx.strokeStyle=i?'#dbe3eb':'#95a6b9';ctx.lineWidth=i?1:2;ctx.beginPath();
        if(vertical){ctx.moveTo(p,0);ctx.lineTo(p,h);ctx.fillText(+((i*step).toFixed(2))+'%',p+4,h-9);}
        else{ctx.moveTo(0,p);ctx.lineTo(w,p);ctx.fillText(+((i*step).toFixed(2))+'%',5,p-4);}
        ctx.stroke();
      }
    }
  }
  for(const [id,p] of Object.entries(ref.xy)){
    marker(p,id,color(ref),focus===id,id,13);
  }
  for(const s of photos){
    const t=aligned?transform(s):identity;
    if(!t)continue;
    for(const [id,p] of Object.entries(s.xy)){
      const q=mapPoint(t,p);
      if(ref.xy[id]){
        ctx.beginPath();ctx.moveTo(...screen(ref.xy[id]));ctx.lineTo(...screen(q));
        ctx.strokeStyle=color(s);ctx.lineWidth=3;ctx.stroke();
      }
      marker(q,id,color(s),false,'',6);
    }
  }
}
function paintComparison(){
  const photo=frame('overlay',ref,1);
  const map=frame('plot',ref,1);
  const t=target&&(aligned?transform(target):identity);
  $('compareZoom').textContent=Math.round(comparisonView.zoom*100)+'%';
  photo.image(ref);
  if(t)photo.image(target,t,+$('alpha').value/100);
  drawMap(photo,t?[target]:[],false);
  drawMap(map,included(),true);
}
function compare(){
  $('mapTitle').textContent='Position map · % of '+(span(ref)?'reference landmark span':'reference photo width');
  opt('target',included().map(s=>[s.key,label(s)]),target?.key);
  const fitResult=target&&transform(target);
  aligned=preferAligned&&!!fitResult;
  $('aligned').disabled=!fitResult;
  $('raw').classList.toggle('on',!aligned);$('aligned').classList.toggle('on',aligned);
  const t=aligned?fitResult:identity;
  $('warning').textContent=!target?'Check a photo in Sessions to compare.':
    !fitResult?'Original only · Check matching body landmarks on both photos. Alignment is unavailable or unreliable.':
    !aligned?'Original · Includes camera and pose differences.':
    included().some(s=>transform(s)&&needsReview(s,transform(s)))?'Review · Pose or landmark differences may affect these positions.':'';
  $('legend').replaceChildren();
  for(const s of [ref,...included()]){
    const el=document.createElement('span');el.style.color=color(s);
    el.textContent='● '+label(s)+(s===ref?' · Reference':aligned&&!transform(s)?' · Excluded (check landmarks)':'');
    $('legend').append(el);
  }
  paintComparison();
  if(!target){$('data').textContent='Include a comparison session.';return;}
  table('data',['ID','Original ΔX','Original ΔY','Original Δr','Aligned ΔX','Aligned ΔY','Aligned Δr','Δ spacing · '+(aligned?'aligned':'original')],
    ids.map(id=>[id,...difference(target,id,identity),...difference(target,id,fitResult),spacing(target,id,t)]),true);
}
function difference(s,id,t){
  if(!t||!s.xy[id]||!ref.xy[id])return [null,null,null];
  const [x,y]=mapPoint(t,s.xy[id]),[u,v]=ref.xy[id];
  return [x-u,y-v,Math.hypot(x-u,y-v)];
}
function spacing(s,id,t){
  if(!t||id==='2'||!s.xy[id]||!ref.xy[id]||!s.xy[2]||!ref.xy[2])return null;
  return t.scale*dist(s.xy[id],s.xy[2])-dist(ref.xy[id],ref.xy[2]);
}
function table(id,head,rows,interactive=false){
  const table=document.createElement('table');
  const heat=id==='summary'?Math.max(0,...rows.map(r=>r[4])):0;
  for(const [i,row] of [head,...rows].entries()){
    const tr=table.insertRow();
    if(i&&interactive&&row[0]===$('focus').value)tr.className='selected';
    row.forEach((v,j)=>{
      const cell=document.createElement(i?'td':'th');
      cell.textContent=typeof v==='string'?v:fmt(v);
      if(i&&interactive&&!j){
        const b=document.createElement('button');b.textContent=v;
        b.onclick=()=>focusPoint(v);
        cell.replaceChildren(b);
      }
      if(i&&j===4&&heat&&v!=null)cell.style.background='rgba(249,126,46,'+(.05+.45*v/heat)+')';
      if(v==='Review'||v==='Check landmarks')cell.className='warn';
      tr.append(cell);
    });
  }
  $(id).replaceChildren(table);
}
function needsReview(s,t){
  return Math.abs(1/t.scale-1)>.03||Math.abs(t.angle)>2||t.error>2||
    (s.diameter&&ref.diameter&&Math.abs(s.diameter*t.scale/ref.diameter-1)>.05);
}
function quality(){
  const rows=[ref,...included()].map(s=>{
    const t=estimate(s);
    const scale=t?100*(1/t.scale-1):null;
    const mismatch=t&&s.diameter&&ref.diameter?100*(s.diameter*t.scale/ref.diameter-1):null;
    const review=t&&needsReview(s,t);
    return [label(s),s.diameter,scale,t?-t.angle:null,t?.error,mismatch,s===ref?'Reference':!transform(s)?'Check landmarks':review?'Review':'Within limits'];
  });
  table('checks',['Session','Disc Ø px','Scale Δ %','Roll Δ °','Residual %','Disc Δ after fit %','Fit'],rows);
}
function statistics(){
  const sd=v=>v.length>1?Math.sqrt(v.reduce((sum,x)=>sum+(x-avg(v))**2,0)/(v.length-1)):null;
  table('summary',['ID','N incl. ref','SD X px','SD Y px','RMS px','Max px'],ids.map(id=>{
    const d=included().map(s=>difference(s,id,transform(s))).filter(v=>v[2]!=null);
    return [id,String(d.length+Number(!!ref.xy[id])),sd([0,...d.map(v=>v[0])]),sd([0,...d.map(v=>v[1])]),
      d.length?Math.sqrt(avg(d.map(v=>v[2]**2))):null,d.length?Math.max(...d.map(v=>v[2])):null];
  }),true);
}
function makeCsv(){
  const rows=[['reference','session','view','id','ref_x','ref_y','x','y','raw_dx','raw_dy','raw_dr','aligned_dx','aligned_dy','aligned_dr','spacing_change','fit_scale','fit_rotation_deg','residual_percent','disc_px']];
  for(const s of included()){
    const t=transform(s);
    for(const id of ids)rows.push([label(ref),label(s),s.view,id,...(ref.xy[id]||[null,null]),...(s.xy[id]||[null,null]),
      ...difference(s,id,identity),...difference(s,id,t),spacing(s,id,t),t?.scale,t?.angle,t?.error,s.diameter]);
  }
  const encode=x=>typeof x==='string'?'"'+x.replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""')+'"':x??'';
  return rows.map(row=>row.map(encode).join(',')).join('\r\n');
}
function download(){
  const csv=makeCsv();
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv'}));a.download='placement-pixels.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
$('export').onclick=$('save').onclick=download;
const workspaceReady=openWorkspace();
