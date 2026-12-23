/* Keep image bytes separate so adjusting a point writes only a small record. */
const workspaceId=location.pathname;
let db,lastState,lastImages=[],restoring=true;
function saveStatus(text,error=false){
  $('autosave').textContent=text;
  $('autosave').classList.toggle('warn',error);
}
function snapshot(){
  return JSON.stringify({
    version:1,ref:ref?.key,active:active?.key,target:target?.key,tab,preferAligned,
    photos:sessions.map(({img,blob,...s})=>({...s,size:blob.size,type:blob.type}))
  });
}
function saveWorkspace(){
  $('backup').disabled=!sessions.length;
  if(restoring||!db)return;
  const state=snapshot();
  if(lastState===state)return;
  const images=sessions.map(s=>s.blob);
  try{
    const tx=db.transaction('work','readwrite'),store=tx.objectStore('work');
    if(!images.length){
      store.delete([workspaceId,'state']);
      store.delete([workspaceId,'images']);
    }else{
      if(images.length!==lastImages.length||images.some((blob,i)=>blob!==lastImages[i]))
        store.put(images,[workspaceId,'images']);
      store.put(state,[workspaceId,'state']);
    }
    lastImages=images;lastState=state;
    saveStatus('Saving…');
    tx.oncomplete=()=>{
      if(state===lastState)saveStatus(images.length?'✓ Photos & points saved in this browser':'Local autosave on');
    };
    tx.onabort=saveFailure;
  }catch{saveFailure();}
}
function saveFailure(){
  lastImages=[];lastState=null;
  saveStatus('Local save failed · Use Save project',true);
}
async function decodePhoto(blob){
  const img=new Image(),url=URL.createObjectURL(blob);
  try{img.src=url;await img.decode();return img;}finally{URL.revokeObjectURL(url);}
}
async function restoreState(state,images){
  if(state.version!==1||!state.photos.length||state.photos.length!==images.length)throw Error('Invalid project');
  const restored=[];
  for(const [i,row] of state.photos.entries()){
    const blob=images[i],img=await decodePhoto(blob);
    const check=p=>valid(p)&&p[0]>=0&&p[0]<img.width&&p[1]>=0&&p[1]<img.height;
    if(!Number.isSafeInteger(row.key)||row.key<1||restored.some(s=>s.key===row.key)||
      typeof row.name!=='string'||typeof row.view!=='string'||blob.size!==row.size)throw Error('Invalid entry');
    for(const pts of [row,row.initial]){
      if(!Array.isArray(pts.marks)||![3,7].includes(pts.marks.length)||
         !pts.marks.every(p=>p===null||check(p))||
         !Object.entries(pts.xy).every(([id,p])=>ids.includes(id)&&check(p)))throw Error('Invalid points');
    }
    restored.push({...row,blob,img});
  }
  const find=k=>restored.find(s=>s.key===k);
  sessions=restored;serial=Math.max(...sessions.map(s=>s.key));
  switchView(find(state.ref)||sessions[0]);
  active=find(state.active)?.view===ref.view?find(state.active):ref;
  target=find(state.target);
  preferAligned=state.preferAligned!==false;
  tab=[0,1,2].includes(state.tab)?state.tab:0;
  removed=comparisonView=null;
}
async function openWorkspace(){
  const main=document.querySelector('main');
  main.inert=true;
  try{
    const saved=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('StudioPlacementV1',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('work');
      req.onerror=reject;
      req.onsuccess=()=>{
        db=req.result;
        const tx=db.transaction('work'),store=tx.objectStore('work');
        const state=store.get([workspaceId,'state']),images=store.get([workspaceId,'images']);
        tx.oncomplete=()=>resolve({state:state.result,images:images.result});
        tx.onabort=reject;
      };
    });
    if(saved.state){
      await restoreState(JSON.parse(saved.state),saved.images);
      lastState=saved.state;lastImages=saved.images;
      msg('Restored '+sessions.length+' photos and edits.');
    }
    saveStatus(saved.state?'✓ Photos & points saved in this browser':'Local autosave on');
  }catch{
    db=null;saveStatus('Local restore unavailable · Use Save project',true);
  }finally{
    main.inert=false;restoring=false;render();
  }
}
// Portable project: decimal header length, JSON metadata, then original images.
function packProject(){
  const header=new TextEncoder().encode(snapshot());
  return new Blob([String(header.length).padStart(10,'0'),header,...sessions.map(s=>s.blob)]);
}
document.getElementById('backup').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(packProject());
  a.download='electrodes-'+new Date().toISOString().slice(0,10)+'.placement';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
async function unpackProject(file){
  const length=Number(await file.slice(0,10).text());
  if(!Number.isSafeInteger(length)||length<1||length>10000000)throw Error('Invalid header');
  let offset=10+length;
  const state=JSON.parse(await file.slice(10,offset).text());
  const images=state.photos.map(row=>{
    if(!Number.isSafeInteger(row.size)||row.size<1)throw Error('Invalid size');
    const start=offset;offset+=row.size;
    return file.slice(start,offset,row.type);
  });
  if(offset!==file.size)throw Error('Incomplete project');
  await restoreState(state,images);
}
