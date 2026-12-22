'use strict';
const order = 'UC UL UB UR LU LL LR CL CR'.split(' ');
function validate(m) {
  const vector = (v,n) => Array.isArray(v) && v.length===n && v.every(Number.isFinite);
  const matrix = (v,n,k) => Array.isArray(v) && v.length===n && v.every(row=>vector(row,k));
  const a=m.ANN, s=m.SVM;
  if (m.format!=='tci-hold-1' || !Array.isArray(m.labels) || m.labels.length!==9 ||
      !order.every(g=>m.labels.includes(g)) || !vector(m.mean,51) || !vector(m.scale,51) ||
      m.scale.some(x=>x<=0) || !(a||s)) throw Error('Invalid model or scaler');
  if (a) {
    const h=a.b[0].length;
    if (!h || !matrix(a.w[0],51,h) || !matrix(a.w[1],h,9) ||
        !vector(a.b[0],h) || !vector(a.b[1],9)) throw Error('Invalid ANN');
  }
  if (s && (!vector(s.counts,9) || !s.counts.every(n=>Number.isSafeInteger(n)&&n>0) ||
      !matrix(s.sv,s.counts.reduce((a,b)=>a+b),51) || !matrix(s.dual,8,s.sv.length) ||
      !vector(s.bias,36) || !Number.isFinite(s.gamma) || s.gamma<=0)) throw Error('Invalid SVM');
  return m;
}
function dense(x,w,b) {
  return b.map((v,j)=>x.reduce((sum,t,i)=>sum+t*w[i][j],v));
}
function infer(m,name,delta) {
  const x=delta.map((v,i)=>(v-m.mean[i])/m.scale[i]);
  let scores;
  if(name==='ANN'){
    const {w,b}=m.ANN;
    const hidden=dense(x,w[0],b[0]).map(v=>Math.max(v,0));
    const logits=dense(hidden,w[1],b[1]);
    const max=Math.max(...logits);
    const exp=logits.map(v=>Math.exp(v-max));
    const sum=exp.reduce((a,b)=>a+b);
    scores=exp.map(v=>v/sum);
  } else {
    const {sv,dual,bias,gamma,counts}=m.SVM;
    const kernel=sv.map(row=>Math.exp(-gamma*row.reduce((sum,v,i)=>sum+(v-x[i])**2,0)));
    const start=[0];
    for(const n of counts) start.push(start.at(-1)+n);
    scores=Array(9).fill(0);
    let p=0;
    for(let i=0;i<9;i++) for(let j=i+1;j<9;j++){
      let v=bias[p++];
      for(let k=start[i];k<start[i+1];k++) v+=dual[j-1][k]*kernel[k];
      for(let k=start[j];k<start[j+1];k++) v+=dual[i][k]*kernel[k];
      scores[v>0?i:j]++;
    }
  }
  if(!scores.every(Number.isFinite)) throw Error('Invalid model output');
  return {label:m.labels[scores.indexOf(Math.max(...scores))],
          scores:order.map(g=>scores[m.labels.indexOf(g)])};
}
if(typeof module!=='undefined') module.exports={validate,infer};
