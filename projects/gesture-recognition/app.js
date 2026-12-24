'use strict';
const ui=Object.fromEntries([...document.querySelectorAll('[id]')].map(el=>[el.id,el]));
const points=[[180,93],[113,87],[180,44],[247,87],[180,165],[115,147],[245,147],[39,116],[321,116]];
for(const panel of [ui.left,ui.right]){
  panel.innerHTML=`<svg viewBox="0 0 360 220" aria-hidden="true">
    <path fill="#f9e6df" stroke="#e2bcaf" stroke-width="2" d="M60 92C60 -20 300 -20 300 92Q326 210 180 215Q34 210 60 92Z"/>
    <path fill="#f5cdc4" d="M75 121Q180 95 285 121Q269 194 180 198Q91 194 75 121"/>
    <path stroke="#deaea5" fill="none" d="M180 116V186M143 60Q180 43 217 60M143 69Q180 52 217 69"/>
    <path fill="none" stroke="white" stroke-width="15" stroke-dasharray="17 2" d="M76 114C66 -16 294 -16 284 114M79 131C83 223 277 223 281 131"/>
    ${order.map((g,i)=>`<g transform="translate(${points[i]})"><circle r="20"/><text y="5">${g}</text></g>`).join('')}
  </svg>`;
}
function show(side,label){
  ui[side==='left'?'target':'prediction'].textContent=label||'—';
  ui[side].querySelectorAll('g').forEach((g,i)=>g.classList.toggle('on',order[i]===label));
}
ui.chart.innerHTML='<i></i>'.repeat(51);
function plot(delta){
  const max=Math.max(.001,...delta.map(Math.abs));
  [...ui.chart.children].forEach((bar,i)=>{
    const h=delta[i]/max*48;
    bar.style.height=Math.abs(h)+'%';
    bar.style.top=-h/2+'%';
    bar.style.background=h<0?'#5079c8':'#129980';
    bar.title='Ch '+(i+1)+' · '+delta[i].toFixed(5);
  });
  ui.range.textContent='± '+max.toFixed(4)+' · mean |Δ| '+(delta.reduce((s,v)=>s+Math.abs(v),0)/51).toFixed(4);
}
function scores(values){
  if(!model){ui.scoreTitle.textContent='Class scores';ui.scores.replaceChildren();return}
  const ann=ui.model.value==='ANN';
  ui.scoreTitle.textContent=ann?'ANN · Softmax scores':'SVM · pairwise votes (out of 8)';
  ui.scores.innerHTML=order.map((g,i)=>`<div>${g}<meter max="${ann?1:8}" value="${values?.[i]||0}"></meter>${!values?'—':ann?values[i].toFixed(3):values[i]}</div>`).join('');
}
let port,reader,model,running=false,loading=false,busy=false,times=[],last=-Infinity;
let list=[],index=0,phase,begin,neutral,base,votes,trial,frames,rows=[],matrix,total,hits;
const instructions=(text,bad=false)=>{
  ui.notice.textContent=text;
  ui.notice.classList.toggle('bad',bad);
};
let free=false,roundSize=order.length;
ui.choices.innerHTML=order.map(g=>`<label><input type="checkbox" checked value="${g}">${g}</label>`).join('');
const selected=()=>Array.from(ui.choices.querySelectorAll(':checked'),el=>el.value);
function switchMode(next){
  if(running||next===free)return;
  if(rows.length&&!confirm('Switching modes clears previous results. Continue?'))return;
  free=next;
  document.body.classList.toggle('free',free);
  ui.freeMode.setAttribute('aria-pressed',String(free));
  ui.testMode.setAttribute('aria-pressed',String(!free));
  ui.settingsTitle.textContent=free?'Free settings':'Test settings';
  ui.start.textContent=free?'Start Free':'Start Test';
  reset();
  instructions(free?'Start in neutral. Predictions continue even at rest.':'Follow the target after each neutral interval.');
}
ui.freeMode.onclick=()=>switchMode(true);
ui.testMode.onclick=()=>switchMode(false);
ui.calibrate.onclick=()=>{if(free&&running)nextNeutral(performance.now())};
function controls(){
  ui.freeMode.disabled=ui.testMode.disabled=running;
  ui.calibrate.hidden=!free||!running||phase==='Neutral';
  ui.connect.disabled=busy;
  ui.connect.textContent=port?'Disconnect':'Connect UART';
  ui.start.disabled=busy||loading||running||!model||!port||performance.now()-last>1200;
  ui.stop.disabled=!running;
  ui.reset.disabled=running;
  ui.save.disabled=!rows.length||running;
  ui.model.disabled=running||!model||loading;
  ui.load.disabled=running||loading;
  for(const el of document.querySelectorAll('details input,details select'))
    el.disabled=running||(el.id==='baud'&&!!port);
  ui.format.disabled=running;
  const summary=free?['Continuous prediction']:[ui.sequence.value,selected().length+' targets',ui.rounds.value+' round(s)',ui.hold.value+' s hold'];
  ui.summary.textContent=[...summary,ui.neutral.value+' s neutral','Voting '+ui.vote.selectedOptions[0].text].join(' · ');
}
ui.load.onclick=()=>ui.file.click();
ui.file.onchange=async()=>{
  const file=ui.file.files[0];
  if(!file||running)return;
  loading=true;controls();
  try{
    model=validate(JSON.parse(await file.text()));
    const names=['SVM','ANN'].filter(name=>model[name]);
    ui.model.replaceChildren(...names.map(name=>new Option(name,name)));
    ui.model.hidden=names.length===1;
    ui.filename.textContent=file.name+(names.length===1?' · '+names[0]:'');
    scores();
    instructions('Model loaded. '+(!port?'Connect UART.':performance.now()-last>1200?'Waiting for valid frames.':'Ready to start.'));
  }catch(e){
    model=null;ui.model.hidden=true;ui.filename.textContent='Select a local .tci.json file';
    clearPrediction();instructions('Model rejected · '+e.message,true);
  }
  finally{loading=false;ui.file.value='';controls()}
};
ui.model.onchange=()=>scores();
function parse(line,format){
  const parts=line.trim().split(',');
  if(format==='auto')format=parts.length===102?'pair':'mag';
  if(parts.length!==(format==='mag'?51:102)||parts.some(s=>!s.trim()))return;
  const values=parts.map(Number);
  if(!values.every(Number.isFinite))return;
  return format==='pair'?values.filter((_,i)=>i%2===0):values.slice(0,51);
}
let rx;
function resetReceiver(){
  rx={bytes:0,good:0,bad:0,fields:0,lastByte:-Infinity,error:'',layout:''};
  times=[];last=-Infinity;
  ui.magnitudes.innerHTML='<i></i>'.repeat(51);
  ui.values.innerHTML='<span></span>'.repeat(51);
  ui.linePreview.textContent='—';
  ui.limits.textContent='Waiting for UART · No model required';
  ui.rxStats.textContent='0 bytes · 0 valid frames · 0 rejected';
}
resetReceiver();
ui.format.onchange=()=>{
  resetReceiver();controls();
  instructions(port?'Waiting for the next frame…':'Connect UART to preview magnitudes.');
};
function displayFrame(a){
  const min=Math.min(...a),max=Math.max(...a),span=max-min;
  ui.limits.textContent='Min '+min.toFixed(4)+' · Max '+max.toFixed(4);
  a.forEach((v,i)=>{
    const bar=ui.magnitudes.children[i];
    bar.style.height=(span?3+97*(v-min)/span:50)+'%';
    bar.title='Ch '+(i+1)+' · '+v;
    ui.values.children[i].textContent=bar.title;
  });
}
function receiverStatus(now){
  if(!port)return 'Offline';
  if(!rx.bytes)return 'Port open · No bytes';
  if(now-rx.lastByte>1200)return 'UART idle';
  if(rx.error)return rx.error;
  if(now-last>1200)return 'Receiving · Waiting for line ending';
  return 'Connected · '+rx.layout;
}
function receiveLine(line,now){
  const n=line.split(',').length;
  rx.fields=n;
  ui.linePreview.textContent=line.slice(0,4096);
  const a=parse(line,ui.format.value);
  if(!a){
    const expected={auto:'51 or 102',mag:'51',pair:'102',group:'102'}[ui.format.value];
    rx.bad++;
    rx.error=expected.split(' or ').includes(String(n))?'Empty or non-numeric field':
      'Received '+n+' values · Expected '+expected;
    last=-Infinity;times=[];
    if(running)finish(rx.error,true);
    else instructions('UART data received. Check UART format and baud rate.',true);
    return;
  }
  const layout=n===51?'51 Mag':ui.format.value==='group'?'102 Grouped':'102 Interleaved'+(ui.format.value==='auto'?' (assumed)':'');
  if(running&&rx.layout!==layout)finish('UART layout changed. Restart calibration.',true);
  rx.layout=layout;rx.good++;rx.error='';
  displayFrame(a);
  if(running&&now-last>1200)finish('UART timeout',true);
  if(!times.length)instructions(model?'Ready to start.':'UART live · Load a model to start recognition.');
  last=now;times.push(now);
  if(times.length>20)times.shift();
  if(running){tick(now);if(running)sample(a,now)}
}
ui.connect.onclick=async()=>{
  if(port){
    busy=true;controls();
    await reader?.cancel().catch(()=>{});
    return;
  }
  if(!navigator.serial)return instructions('Open in Chrome or Edge over HTTPS or localhost.',true);
  if(!ui.baud.reportValidity()||!+ui.baud.value)return;
  busy=true;controls();
  let device;
  try{
    device=await navigator.serial.requestPort();
    await device.open({baudRate:+ui.baud.value});
    port=device;
    reader=port.readable.getReader();
    resetReceiver();
    busy=false;controls();
    instructions('Waiting for valid UART frames…');
    const decoder=new TextDecoder();
    let buffer='';
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      rx.bytes+=value.byteLength;rx.lastByte=performance.now();
      const lines=(buffer+decoder.decode(value,{stream:true})).split(/[\r\n]+/);
      buffer=lines.pop();
      if(!lines.length&&performance.now()-last>1200)ui.linePreview.textContent=buffer.slice(-512);
      if(buffer.length>16384){
        buffer=buffer.slice(-512);rx.error='No line ending · Check baud rate';
      }
      for(const line of lines){
        if(!line.trim())continue;
        receiveLine(line,performance.now());
      }
    }
    instructions('UART disconnected.',true);
  }catch(e){instructions(e.message,true)}
  finally{
    if(running)finish('UART disconnected. Test stopped.',true);
    reader?.releaseLock();reader=null;
    if(port)await port.close().catch(()=>{});
    port=null;busy=false;times=[];last=-Infinity;controls();
  }
};
function statistics(){
  ui.accuracy.textContent='Frame accuracy · '+(total?(100*hits/total).toFixed(1)+'% ('+hits+'/'+total+')':'—');
  ui.matrix.innerHTML='<tr><th>Target ↓ / Pred →</th>'+order.map(g=>'<th>'+g+'</th>').join('')+'</tr>'+
    matrix.map((row,i)=>'<tr><th>'+order[i]+'</th>'+row.map((n,j)=>'<td style="background:'+(i===j?'#dff4ee':'white')+'">'+n+'</td>').join('')+'</tr>').join('');
}
function clearPrediction(){
  show('right');scores();ui.raw.textContent='';
  ui.result.className='';ui.result.textContent='Waiting for gesture';
}
function reset(){
  rows=[];index=total=hits=0;list=[];
  matrix=order.map(()=>order.map(()=>0));
  ui.liveHistory.replaceChildren();ui.history.replaceChildren();ui.bar.value=0;ui.progress.textContent='';
  ui.clock.textContent='Ready';show('left');clearPrediction();statistics();
  plot(Array(51).fill(0));controls();
}
ui.reset.onclick=()=>{reset();instructions('Results cleared.')};
function nextNeutral(now){
  phase='Neutral';begin=now;neutral=[];votes=[];trial=[];frames=0;
  show('left',phase);clearPrediction();plot(Array(51).fill(0));
  instructions('Rest your tongue in the neutral position.');
  ui.progress.textContent=free?'Calibrating…':'Round '+(1+Math.floor(index/roundSize))+' · Gesture '+(index+1)+' / '+list.length;
}
ui.start.onclick=()=>{
  for(const el of document.querySelectorAll('details input[type=number]')){
    if(free&&el!==ui.neutral)continue;
    if(!el.value||!el.checkValidity())return instructions('Check test settings · '+el.id,true);
  }
  const targets=selected();
  if(!free&&!targets.length)return instructions('Select at least one target gesture.',true);
  if(rows.length&&!confirm('Starting a new session clears previous results. Continue?'))return;
  reset();
  if(free){running=true;nextNeutral(performance.now());controls();return}
  roundSize=targets.length;
  for(let r=0;r<+ui.rounds.value;r++){
    const round=targets.slice();
    if(ui.sequence.value==='Random')for(let i=round.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));[round[i],round[j]]=[round[j],round[i]];
    }
    list.push(...round);
  }
  ui.bar.max=list.length;running=true;controls();nextNeutral(performance.now());
};
function finish(msg,bad=false){
  running=false;ui.clock.textContent='Ended';instructions(msg,bad);controls();
}
ui.stop.onclick=()=>finish('Stopped · Export CSV to save results.');
function majority(arr){
  const counts={};
  for(const g of arr)counts[g]=(counts[g]||0)+1;
  const max=Math.max(...Object.values(counts));
  return arr.findLast(g=>counts[g]===max);
}
function tick(now){
  if(phase==='Free')return;
  if(free)ui.progress.textContent='Neutral · '+neutral.length+'/10 frames';
  const rest=phase==='Neutral';
  const remaining=+(rest?ui.neutral:ui.hold).value-(now-begin)/1000;
  ui.clock.textContent=phase+' · '+Math.max(0,remaining).toFixed(1)+' s'+(rest?' · '+neutral.length+'/10':'');
  if(remaining>0)return;
  if(rest){
    if(neutral.length<10)return;
    base=neutral[0].map((_,i)=>neutral.reduce((s,a)=>s+a[i],0)/10);
    if(free){
      phase='Free';begin=now;ui.progress.textContent='Live';
      instructions('Continuous prediction · Neutral is not a trained class.');
      return;
    }
    phase='Hold';begin=now;show('left',list[index]);
    instructions('Hold '+list[index]+' until the next cue.');
  }else{
    const target=list[index],n=trial.length,correct=trial.filter(g=>g===target).length;
    const tr=ui.history.insertRow(0);
    for(const v of [1+Math.floor(index/roundSize),target,n?majority(trial):'Unscored',correct+'/'+n,n?(100*correct/n).toFixed(1)+'%':'—'])
      tr.insertCell().textContent=v;
    ui.bar.value=++index;
    if(index===list.length)finish('Test complete · Export CSV to save results.');
    else nextNeutral(now);
  }
}
function sample(a,now){
  const row=[Date.now(),ui.model.value,free?'':1+Math.floor(index/roundSize),free?'':index+1,phase,Math.round(now-begin)];
  if(phase==='Neutral'){
    neutral.push(a);if(neutral.length>10)neutral.shift();
    rows.push([...row,'','','',0,'','']);return;
  }
  const delta=a.map((v,i)=>v-base[i]);
  const start=performance.now();
  const pred=infer(model,ui.model.value,delta);
  const ms=(performance.now()-start).toFixed(3);
  const scored=!free&&++frames>2;
  if(free||scored)votes.push(pred.label);
  if(votes.length>+ui.vote.value)votes.shift();
  const final=free||scored?majority(votes):pred.label;
  const correct=final===list[index];
  if(scored){
    trial.push(final);total++;hits+=Number(correct);
    matrix[order.indexOf(list[index])][order.indexOf(final)]++;statistics();
  }
  rows.push([...row,list[index],pred.label,final,+scored,scored?+correct:'',ms]);
  show('right',final);plot(delta);scores(pred.scores);
  ui.raw.textContent='Raw '+pred.label+' · '+ms+' ms';
  if(free){
    ui.result.textContent='Live · Raw '+pred.label+' · '+ms+' ms';
    const tr=ui.liveHistory.insertRow(0);
    for(const v of [new Date(row[0]).toLocaleTimeString(),pred.label,final])tr.insertCell().textContent=v;
    if(ui.liveHistory.rows.length>50)ui.liveHistory.deleteRow(-1);
    return;
  }
  ui.result.textContent=!scored?'Transition':correct?'✓ Correct':'Mismatch';
  ui.result.classList.toggle('bad',scored&&!correct);
}
function historyFilename(value){
  let name=value.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')
    .replace(/[. ]+$/,'').replace(/(?:\.csv\s*)+$/i,'').replace(/[. ]+$/,'');
  if(!name)name='gesture-'+Date.now();
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))name='_'+name;
  return name+'.csv';
}
ui.save.onclick=()=>{
  const csv=['timestamp_ms,model,round,trial,phase,elapsed_ms,target,raw,final,scored,correct,inference_ms',...rows.map(r=>r.join(','))].join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  a.download=historyFilename(ui.exportName.value);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&running)finish('Session stopped because the tab was hidden.',true);
});
setInterval(()=>{
  const now=performance.now();
  const recent=times.filter(t=>now-t<2500);
  const fps=recent.length>1?(recent.length-1)*1000/(recent.at(-1)-recent[0]||1):0;
  const live=port&&now-last<=1200;
  ui.status.textContent=(live?'● Connected':port?'Port open':'Offline')+' · '+(live?fps.toFixed(1):'0')+' FPS';
  ui.signal.textContent=receiverStatus(now);
  ui.signal.classList.toggle('bad',!!port&&!live);
  ui.rxStats.textContent=rx.bytes+' bytes · '+rx.good+' valid frames · '+rx.bad+' rejected · '+rx.fields+' values in last line';
  ui.magnitudes.style.opacity=live?'1':'.3';
  if(running&&now-last>1200)finish('UART timeout',true);
  if(running)tick(now);
  controls();
},80);
reset();
