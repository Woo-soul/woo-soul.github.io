const layout = {22:[0,-3],0:[0,-1.5],2:[0,0],23:[0,2],1:[-2.35,0],3:[2.35,0],
  4:[-4.35,-.8],5:[4.35,-.8],20:[-5.55,-.65],21:[5.55,-.65]};
const ids = ['22','0','20','4','1','2','3','5','21','23'];
const dist = (p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
const avg = a=>a.reduce((v,x)=>v+x,0)/a.length;
const median = a=>a.length ? a.sort((x,y)=>x-y)[Math.floor(a.length/2)] : null;
const identity = {a:1,b:0,x:0,y:0,scale:1,angle:0};
function mapPoint(t,[x,y]){
  return [t.a*x-t.b*y+t.x,t.b*x+t.a*y+t.y];
}
// Least-squares similarity fit using only corresponding body landmarks.
function fit(src,dst){
  if(src.length<3 || src.length!==dst.length || !src.every(Boolean) || !dst.every(Boolean)) return null;
  const center = pts=>[0,1].map(i=>avg(pts.map(p=>p[i])));
  const [x,y]=center(src),[u,v]=center(dst);
  let dot=0,cross=0,n=0;
  src.forEach(([px,py],i)=>{
    const X=px-x,Y=py-y,U=dst[i][0]-u,V=dst[i][1]-v;
    dot+=X*U+Y*V; cross+=X*V-Y*U; n+=X*X+Y*Y;
  });
  const a=dot/n,b=cross/n,scale=Math.hypot(a,b);
  if(!(n>1 && scale>0.01 && scale<100)) return null;
  const t={a,b,scale,x:u-a*x+b*y,y:v-b*x-a*y,angle:Math.atan2(b,a)*180/Math.PI};
  t.rms=Math.sqrt(avg(src.map((p,i)=>dist(mapPoint(t,p),dst[i])**2)));
  t.error=100*t.rms/Math.max(...dst.flatMap(p=>dst.map(q=>dist(p,q))));
  return t;
}
// Provisional image-quality limits, independent of electrode displacement.
function usableFit(t,diameter,referenceDiameter){
  if(!t||!Number.isFinite(t.error)||t.error>8)return false;
  return !(diameter&&referenceDiameter&&Math.abs(diameter*t.scale/referenceDiameter-1)>.15);
}
function detect(img){
  const c=document.createElement('canvas'),s=Math.min(1,640/img.width,1200/img.height);
  const w=c.width=Math.round(img.width*s),h=c.height=Math.round(img.height*s);
  const ctx=c.getContext('2d');
  ctx.drawImage(img,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h).data;
  const gray=new Uint8Array(w*h),seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
  for(let i=0;i<gray.length;i++) gray[i]=(pixels[4*i]+2*pixels[4*i+1]+pixels[4*i+2])/4;
  const groups=[];
  // Collect compact dark components that persist across intensity thresholds.
  for(let t=70;t<=205;t+=9){
    seen.fill(0);
    for(let i=0;i<gray.length;i++){
      if(seen[i] || gray[i]>=t) continue;
      let l=w,r=0,top=h,bottom=0,k=1;
      queue[0]=i; seen[i]=1;
      for(let j=0;j<k;j++){
        const p=queue[j],x=p%w,y=(p/w)|0;
        l=Math.min(l,x);r=Math.max(r,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        for(const q of [p-1,p+1,p-w,p+w]){
          if(gray[q]<t && !seen[q]){seen[q]=1;queue[k++]=q;}
        }
      }
      const W=r-l+1,H=bottom-top+1,d=Math.max(W,H),x=(r+l+1)/2,y=(top+bottom+1)/2;
      if(d<Math.max(7,w*.015)||d>w*.115||W<.26*H||W>1.85*H||k<.33*W*H||k>.94*W*H) continue;
      let light=0;
      for(let j=0;j<16;j++){
        const a=j*Math.PI/8;
        if(gray[Math.floor(y+.69*H*Math.sin(a))*w+Math.floor(x+.69*W*Math.cos(a))]>t+8) light++;
      }
      if(light<9) continue;
      let g=groups.find(g=>dist(g[0],[x,y])<d*.29 && Math.abs(g[0][2]-d)<d*.39);
      if(!g) groups.push(g=[]);
      g.push([x,y,d]);
    }
  }
  const points=groups.filter(g=>g.length>=3).sort((a,b)=>b.length-a.length).slice(0,100)
    .map(g=>[...[0,1,2].map(i=>median(g.map(p=>p[i]))/s),g.length]);
  let best=0,xy={},diameter=null;
  // Use the cross layout to label detections, never to replace their coordinates.
  for(const [x,y,d] of points){
    for(const mult of [.94,1,1.06]){
      const D=d*mult,used=new Set(),trial={},sizes=[];
      let score=0;
      for(const id of ids){
        const [dx,dy]=layout[id],target=[x+D*dx,y+D*dy];
        let pick,high=0;
        for(const p of points){
          if(used.has(p)||p[2]<D*.59||p[2]>D*1.36) continue;
          const delta=dist(p,target)/D;
          const value=1+.04*p[3]-.8*delta-.75*Math.abs(p[2]/D-1);
          if(delta<.93 && value>high){pick=p;high=value;}
        }
        if(pick){
          trial[id]=pick.slice(0,2);used.add(pick);score+=high;
          if(['0','1','2','3','22','23'].includes(id)) sizes.push(pick[2]);
        }
      }
      if(score>best && used.size>=5){best=score;xy=trial;diameter=median(sizes);}
    }
  }
  // Side snaps look narrow and the projecting stud hides part of the outer edge.
  // Search the visible oblique rim and flag both ends for manual inspection.
  if(diameter && xy[2]) for(const side of [-1,1]){
    const id=side<0?'20':'21',neighbor=xy[side<0?'4':'5'];
    if(!neighbor) continue;
    const D=diameter*s,X=neighbor[0]*s+side*D*1.22,Y=neighbor[1]*s;
    let high=12;
    for(const slope of [.3,.5,.7]) for(const radius of [.41,.49,.55]){
      const rim=Array.from({length:24},(_,i)=>{
        const t=i*Math.PI/12,dy=Math.sin(t)*D*radius;
        return [side*(Math.cos(t)*D*.16-slope*dy),dy];
      });
      for(let x=Math.round(X-.6*D);x<=X+.6*D;x++) for(let y=Math.round(Y-.85*D);y<=Y+.92*D;y++){
        if(x<D||x>w-D||y<D||y>h-D) continue;
        let score=0;
        for(const [u,v] of rim){
          const sample=m=>gray[Math.round(y+v*m)*w+Math.round(x+u*m)];
          score+=Math.min(95,sample(1.34)-sample(.72),sample(1.34)-130);
        }
        score=score/24-14*Math.hypot(x-X,y-Y)/D;
        if(score>high){high=score;xy[id]=[(x+.5)/s,(y+.5)/s];}
      }
    }
  }
  return {xy,diameter};
}
