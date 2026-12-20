'use strict';
/* Seitenerkennung, Entzerrung, Druckerscan-Verbesserung */
/* ---------- page detection ---------- */
function boxBlur(a,w,h,r){
  const t=new Float32Array(a.length),o=new Float32Array(a.length),d=2*r+1;
  for(let y=0;y<h;y++){let s=0,row=y*w;for(let x=-r;x<=r;x++)s+=a[row+Math.min(w-1,Math.max(0,x))];
    for(let x=0;x<w;x++){t[row+x]=s/d;s+=a[row+Math.min(w-1,x+r+1)]-a[row+Math.max(0,x-r)]}}
  for(let x=0;x<w;x++){let s=0;for(let y=-r;y<=r;y++)s+=t[Math.min(h-1,Math.max(0,y))*w+x];
    for(let y=0;y<h;y++){o[y*w+x]=s/d;s+=t[Math.min(h-1,y+r+1)*w+x]-t[Math.max(0,y-r)*w+x]}}
  return o;
}
function morph(m,w,h,r,isMax){ // separable max/min on Uint8 mask
  const t=new Uint8Array(m.length),o=new Uint8Array(m.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=isMax?0:1;for(let k=-r;k<=r;k++){const xx=x+k;if(xx<0||xx>=w)continue;const q=m[y*w+xx];if(isMax?q:!q){v=isMax?1:0;break}}t[y*w+x]=v}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=isMax?0:1;for(let k=-r;k<=r;k++){const yy=y+k;if(yy<0||yy>=h)continue;const q=t[yy*w+x];if(isMax?q:!q){v=isMax?1:0;break}}o[y*w+x]=v}
  return o;
}
function otsu(a){
  const hist=new Float64Array(256);for(const v of a)hist[Math.max(0,Math.min(255,v|0))]++;
  const n=a.length;let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
  let sB=0,wB=0,best=0,th=128;
  for(let i=0;i<256;i++){wB+=hist[i];if(!wB)continue;const wF=n-wB;if(!wF)break;sB+=i*hist[i];
    const mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)**2;if(v>best){best=v;th=i}}
  return th;
}
function components(m,w,h){ // labels, returns list of {pts:rowExtremes, area(rowspan), border}
  const lab=new Int32Array(m.length).fill(-1),out=[],st=new Int32Array(m.length);
  for(let i=0;i<m.length;i++){if(!m[i]||lab[i]>=0)continue;
    const id=out.length;let sp=0;st[sp++]=i;lab[i]=id;
    const minX=new Int32Array(h).fill(w),maxX=new Int32Array(h).fill(-1);let border=0,cnt=0;
    while(sp){const p=st[--sp],x=p%w,y=(p/w)|0;cnt++;
      if(x<minX[y])minX[y]=x;if(x>maxX[y])maxX[y]=x;
      if(x===0||y===0||x===w-1||y===h-1)border++;
      if(x>0&&m[p-1]&&lab[p-1]<0){lab[p-1]=id;st[sp++]=p-1}
      if(x<w-1&&m[p+1]&&lab[p+1]<0){lab[p+1]=id;st[sp++]=p+1}
      if(y>0&&m[p-w]&&lab[p-w]<0){lab[p-w]=id;st[sp++]=p-w}
      if(y<h-1&&m[p+w]&&lab[p+w]<0){lab[p+w]=id;st[sp++]=p+w}}
    if(cnt<w*h*.05){out.push(null);continue}
    const pts=[];let area=0;
    for(let y=0;y<h;y++)if(maxX[y]>=0){pts.push([minX[y],y],[maxX[y]+1,y]);area+=maxX[y]-minX[y]+1}
    out.push({pts,area,border});
  }
  return out.filter(Boolean);
}
function hull(p){
  p=p.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const lo=[],up=[];
  for(const q of p){while(lo.length>1&&cr(lo[lo.length-2],lo[lo.length-1],q)<=0)lo.pop();lo.push(q)}
  for(let i=p.length-1;i>=0;i--){const q=p[i];while(up.length>1&&cr(up[up.length-2],up[up.length-1],q)<=0)up.pop();up.push(q)}
  up.pop();lo.pop();return lo.concat(up);
}
const triA=(a,b,c)=>Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;
function maxQuad(H){
  if(H.length>48){const s=[];for(let i=0;i<48;i++)s.push(H[Math.floor(i*H.length/48)]);H=s}
  const n=H.length;if(n<4)return null;let best=0,q=null;
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    // best k between i,j side and l between j,i side, independent given diagonal i-j
    let bk=0,ki=-1;for(let k=i+1;k<j;k++){const a=triA(H[i],H[j],H[k]);if(a>bk){bk=a;ki=k}}
    let bl=0,li=-1;for(let l=j+1;l<n+i;l++){const L=H[l%n],a=triA(H[i],H[j],L);if(a>bl){bl=a;li=l%n}}
    if(ki<0||li<0)continue;
    if(bk+bl>best){best=bk+bl;q=[H[i],H[ki],H[j],H[li]]}
  }
  return q?{q,area:best}:null;
}
function orderQuad(q){ // tl,tr,br,bl
  const c=[q.reduce((s,p)=>s+p[0],0)/4,q.reduce((s,p)=>s+p[1],0)/4];
  const s=q.slice().sort((a,b)=>Math.atan2(a[1]-c[1],a[0]-c[0])-Math.atan2(b[1]-c[1],b[0]-c[0]));
  // s is clockwise from angle -pi (left). find tl = min x+y
  let k=0;for(let i=1;i<4;i++)if(s[i][0]+s[i][1]<s[k][0]+s[k][1])k=i;
  return [0,1,2,3].map(i=>s[(k+i)%4]);
}
function detectFast(src,size=420,live=false,retAll=false){
  const W=src.width||src.videoWidth,Hh=src.height||src.videoHeight,sc=Math.min(1,size/Math.max(W,Hh));
  const w=Math.max(8,Math.round(W*sc)),h=Math.max(8,Math.round(Hh*sc));
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});
  x.drawImage(src,0,0,w,h);const d=x.getImageData(0,0,w,h).data;
  const g=new Float32Array(w*h),wh=new Float32Array(w*h);
  for(let i=0,j=0;i<g.length;i++,j+=4){const r=d[j],gg=d[j+1],b=d[j+2],mx=Math.max(r,gg,b),mn=Math.min(r,gg,b);
    g[i]=.299*r+.587*gg+.114*b;wh[i]=Math.max(0,g[i]-(mx-mn)*.6)}
  const gb=boxBlur(boxBlur(g,w,h,1),w,h,1),wb=boxBlur(boxBlur(wh,w,h,2),w,h,1);
  const cands=[];const tot=w*h;
  const consider=(mask,tag)=>{
    for(const cp of components(mask,w,h)){
      const per=2*(w+h);if(cp.border>per*.35)continue;
      const H=hull(cp.pts),mq=maxQuad(H);if(!mq)continue;
      const ratio=mq.area/tot,fill=Math.min(cp.area/mq.area,mq.area/cp.area);
      if(ratio<.1||ratio>.985||fill<.82)continue;
      cands.push({q:mq.q,score:fill+ratio*.25,tag});
    }
  };
  // A: brightness segmentation
  let m=new Uint8Array(tot);const t=otsu(wb);for(let i=0;i<tot;i++)m[i]=wb[i]>t?1:0;
  m=morph(morph(m,w,h,2,true),w,h,2,false);m=morph(morph(m,w,h,2,false),w,h,2,true);
  consider(m,'hell');
  // B: edges + flood from border
  const mag=new Float32Array(tot);
  for(let y=1;y<h-1;y++)for(let xx=1;xx<w-1;xx++){const i=y*w+xx;
    const gx=gb[i-w+1]+2*gb[i+1]+gb[i+w+1]-gb[i-w-1]-2*gb[i-1]-gb[i+w-1];
    const gy=gb[i+w-1]+2*gb[i+w]+gb[i+w+1]-gb[i-w-1]-2*gb[i-w]-gb[i-w+1];mag[i]=Math.hypot(gx,gy)}
  const sorted=Float32Array.from(mag).sort();
  for(const pc of (live?[.86]:[.8,.88,.94])){
    const th=Math.max(12,sorted[Math.floor(tot*pc)]);
    let e=new Uint8Array(tot);for(let i=0;i<tot;i++)e[i]=mag[i]>th?1:0;e=morph(e,w,h,1,true);
    const seen=new Uint8Array(tot),st=[];
    for(let xx=0;xx<w;xx++){st.push(xx,(h-1)*w+xx)}for(let y=0;y<h;y++){st.push(y*w,y*w+w-1)}
    while(st.length){const p=st.pop();if(seen[p]||e[p])continue;seen[p]=1;const px=p%w,py=(p/w)|0;
      if(px>0)st.push(p-1);if(px<w-1)st.push(p+1);if(py>0)st.push(p-w);if(py<h-1)st.push(p+w)}
    const r=new Uint8Array(tot);for(let i=0;i<tot;i++)r[i]=seen[i]?0:1;
    consider(r,'kante');
  }
  if(retAll)return cands.map(c=>({q:c.q.map(p=>[p[0]/sc,p[1]/sc]),tag:c.tag}));
  if(!cands.length)return {quad:fullQuad(W,Hh,.04),found:false};
  cands.sort((a,b)=>b.score-a.score);
  const oq=orderQuad(cands[0].q),cx=oq.reduce((s,p)=>s+p[0],0)/4,cy=oq.reduce((s,p)=>s+p[1],0)/4;
  const q=oq.map(p=>{const dx=cx-p[0],dy=cy-p[1],l=Math.hypot(dx,dy)||1,k=2.2/l;return [p[0]+dx*k,p[1]+dy*k]})
    .map(p=>[Math.min(W,Math.max(0,p[0]/sc)),Math.min(Hh,Math.max(0,p[1]/sc))]);
  return {quad:q,found:true};
}
function fullQuad(w,h,ins=0){const a=w*ins,b=h*ins;return [[a,b],[w-a,b],[w-a,h-b],[a,h-b]]}

/* ---------- perspective warp ---------- */
function solve(A,b){const n=b.length;for(let i=0;i<n;i++){let p=i;for(let r=i+1;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[p][i]))p=r;
  [A[i],A[p]]=[A[p],A[i]];[b[i],b[p]]=[b[p],b[i]];for(let r=i+1;r<n;r++){const f=A[r][i]/A[i][i];for(let k=i;k<n;k++)A[r][k]-=f*A[i][k];b[r]-=f*b[i]}}
  const x=new Array(n);for(let i=n-1;i>=0;i--){let s=b[i];for(let k=i+1;k<n;k++)s-=A[i][k]*x[k];x[i]=s/A[i][i]}return x}
function homography(from,to){const A=[],b=[];
  for(let i=0;i<4;i++){const [x,y]=from[i],[u,v]=to[i];
    A.push([x,y,1,0,0,0,-u*x,-u*y]);b.push(u);A.push([0,0,0,x,y,1,-v*x,-v*y]);b.push(v)}
  const h=solve(A,b);return [...h,1]}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function warp(src,q){
  const r=(typeof pageAspect==='function')?pageAspect(q,src.width,src.height):(dist(q[0],q[1])+dist(q[3],q[2]))/(dist(q[0],q[3])+dist(q[1],q[2]));
  const ed=Math.max(dist(q[0],q[1]),dist(q[3],q[2]),dist(q[0],q[3]),dist(q[1],q[2]));
  let ow=r>=1?ed:ed*r,oh=r>=1?ed/r:ed;
  const s=Math.min(2200/Math.max(ow,oh),1.6);ow=Math.max(1,Math.round(ow*s));oh=Math.max(1,Math.round(oh*s));
  const H=homography([[0,0],[ow,0],[ow,oh],[0,oh]],q);
  const sd=src.getContext('2d',{willReadFrequently:true}).getImageData(0,0,src.width,src.height),S=sd.data,SW=src.width,SH=src.height;
  const out=document.createElement('canvas');out.width=ow;out.height=oh;const ox=out.getContext('2d');
  const od=ox.createImageData(ow,oh),O=od.data;
  for(let y=0;y<oh;y++){const yy=y+.5;
    for(let x=0;x<ow;x++){const xx=x+.5,z=H[6]*xx+H[7]*yy+1;
      let u=(H[0]*xx+H[1]*yy+H[2])/z-.5,v=(H[3]*xx+H[4]*yy+H[5])/z-.5;
      if(u<0)u=0;if(v<0)v=0;if(u>SW-1.001)u=SW-1.001;if(v>SH-1.001)v=SH-1.001;
      const x0=u|0,y0=v|0,fx=u-x0,fy=v-y0,i0=(y0*SW+x0)*4,i1=i0+SW*4,o=(y*ow+x)*4;
      for(let c=0;c<3;c++){const a=S[i0+c]+(S[i0+4+c]-S[i0+c])*fx,b=S[i1+c]+(S[i1+4+c]-S[i1+c])*fx;O[o+c]=a+(b-a)*fy}
      O[o+3]=255}}
  ox.putImageData(od,0,0);return out;
}
function rotate(c,r){if(!r)return c;const o=document.createElement('canvas'),sw=r%2;o.width=sw?c.height:c.width;o.height=sw?c.width:c.height;
  const x=o.getContext('2d');x.translate(o.width/2,o.height/2);x.rotate(r*Math.PI/2);x.drawImage(c,-c.width/2,-c.height/2);return o}


/* Druckerscan: Schatten weg, Papier weiß, Schrift kräftig schwarz, Farben bleiben */
function enhance(c){
  const w=c.width,h=c.height,x=c.getContext('2d',{willReadFrequently:true}),id=x.getImageData(0,0,w,h),D=id.data;
  // Hintergrund (Papierhelligkeit) grob schätzen: Maximum in Kacheln, dann glätten
  const s=Math.max(1,Math.round(Math.max(w,h)/160)),sw=Math.ceil(w/s),sh=Math.ceil(h/s),g=new Uint8Array(sw*sh),st=Math.max(1,s>>1);
  const ch=new Uint8Array(sw*sh);
  for(let y=0;y<sh;y++)for(let xx=0;xx<sw;xx++){let m=0,c=0;
    for(let yy=y*s;yy<Math.min(h,y*s+s);yy+=st)for(let x2=xx*s;x2<Math.min(w,xx*s+s);x2+=st){const j=(yy*w+x2)*4,v=(D[j]+D[j+1]+D[j+2])/3;if(v>m){m=v;c=Math.max(D[j],D[j+1],D[j+2])-Math.min(D[j],D[j+1],D[j+2])}}
    g[y*sw+xx]=m;ch[y*sw+xx]=Math.min(255,c)}
  // Nur papierartige Kacheln (hell, kaum Farbe) zählen; Bilder/Farbflächen werden von den Nachbarn aufgefüllt
  const srt=Array.from(g).sort((p,q)=>p-q),lvl=srt[Math.floor(srt.length*.9)]||255;
  const mf=new Float32Array(sw*sh),ok=new Uint8Array(sw*sh);
  for(let i=0;i<mf.length;i++){ok[i]=(g[i]>lvl*.72&&ch[i]<45)?1:0;mf[i]=ok[i]?g[i]:0}
  for(let it=0;it<200;it++){let left=0;const nm=mf.slice(),no=ok.slice();
    for(let y=0;y<sh;y++)for(let xx=0;xx<sw;xx++){const i=y*sw+xx;if(ok[i])continue;let sum=0,n=0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const yy=y+dy,x2=xx+dx;if(yy<0||yy>=sh||x2<0||x2>=sw)continue;const k=yy*sw+x2;if(ok[k]){sum+=mf[k];n++}}
      if(n){nm[i]=sum/n;no[i]=1}else left++}
    mf.set(nm);ok.set(no);if(!left)break}
  for(let i=0;i<mf.length;i++)if(!ok[i])mf[i]=lvl;
  const bg=boxBlur(boxBlur(mf,sw,sh,2),sw,sh,2);
  // leichte Schärfung über Helligkeit
  const L=new Float32Array(w*h);for(let i=0,j=0;i<L.length;i++,j+=4)L[i]=D[j]*.299+D[j+1]*.587+D[j+2]*.114;
  const Lb=boxBlur(L,w,h,1);
  // 1. Helligkeit relativ zum Papier (Schatten weg)
  const N=new Float32Array(w*h),BG=new Float32Array(w*h);
  for(let y=0;y<h;y++){const gy=Math.min(sh-1,y/s),y0=gy|0,y1=Math.min(sh-1,y0+1),fy=gy-y0;
    for(let xx=0;xx<w;xx++){const gx=Math.min(sw-1,xx/s),x0=gx|0,x1=Math.min(sw-1,x0+1),fx=gx-x0;
      const i=y*w+xx,b=Math.max(40,(bg[y0*sw+x0]*(1-fx)+bg[y0*sw+x1]*fx)*(1-fy)+(bg[y1*sw+x0]*(1-fx)+bg[y1*sw+x1]*fx)*fy);
      BG[i]=b;N[i]=(L[i]+(L[i]-Lb[i])*.6)/b}}
  // Weißabgleich: Papierfarbe (helle Stellen) wird neutral weiß
  let pr=0,pg=0,pb=0,pn=0;for(let i=0,j=0;i<N.length;i+=7,j+=28)if(N[i]>.9){pr+=D[j];pg+=D[j+1];pb+=D[j+2];pn++}
  const wb=pn?[ (pr+pg+pb)/3/pr,(pr+pg+pb)/3/pg,(pr+pg+pb)/3/pb ].map(v=>Math.min(1.4,Math.max(.7,v))):[1,1,1];
  const C=new Uint8Array(w*h);for(let i=0,j=0;i<C.length;i++,j+=4){const r=D[j]*wb[0],g2=D[j+1]*wb[1],b2=D[j+2]*wb[2],k=255/BG[i];C[i]=Math.min(255,(Math.max(r,g2,b2)-Math.min(r,g2,b2))*k)}
  {const Cb=boxBlur(boxBlur(C,w,h,3),w,h,3);for(let i=0;i<C.length;i++)C[i]=Cb[i]}
  const N0=N.slice();
  // 2. Örtlicher Dunkelwert (wie dunkel ist die Schrift hier?) -> auch blasse, kleine Schrift wird schwarz
  const mn=new Float32Array(sw*sh).fill(1);
  for(let y=0;y<h;y+=2)for(let xx=0;xx<w;xx+=2){const i=y*w+xx;if(C[i]>25)continue;const k=Math.min(sh-1,y/s|0)*sw+Math.min(sw-1,xx/s|0),v=N[i];if(v<mn[k])mn[k]=v}
  const mn2=new Float32Array(sw*sh);
  for(let y=0;y<sh;y++)for(let xx=0;xx<sw;xx++){let m=1;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const yy=y+dy,x2=xx+dx;if(yy<0||yy>=sh||x2<0||x2>=sw)continue;const v=mn[yy*sw+x2];if(v<m)m=v}mn2[y*sw+xx]=Math.min(.6,m)}
  const LM=boxBlur(boxBlur(mn2,sw,sh,2),sw,sh,2);
  for(let y=0;y<h;y++){const gy=Math.min(sh-1,y/s),y0=gy|0,y1=Math.min(sh-1,y0+1),fy=gy-y0;
    for(let xx=0;xx<w;xx++){const gx=Math.min(sw-1,xx/s),x0=gx|0,x1=Math.min(sw-1,x0+1),fx=gx-x0;
      const lm=(LM[y0*sw+x0]*(1-fx)+LM[y0*sw+x1]*fx)*(1-fy)+(LM[y1*sw+x0]*(1-fx)+LM[y1*sw+x1]*fx)*fy,i=y*w+xx;
      N[i]=(N[i]-lm)/(1-lm)}}
  const bp=.08,wp=.9;
  const lut=new Float32Array(1024);for(let k=0;k<1024;k++){const n=k/800;let t=(n-bp)/(wp-bp);t=Math.max(0,Math.min(1,t));lut[k]=Math.pow(t,1.5)}
  // 3. Farben behalten, aber dezent (leicht entsättigt), Papier rein weiß
  for(let i=0,j=0;i<N.length;i++,j+=4){const cw=Math.max(0,Math.min(1,(C[i]-15)/25)),n=Math.max(.001,N[i]*(1-cw)+Math.min(1,N0[i]*1.05)*cw);
    const o=cw>0?(1-cw)*lut[Math.max(0,Math.min(1023,n*800|0))]+cw*Math.pow(Math.min(1,n),1.7):lut[Math.max(0,Math.min(1023,n*800|0))],k=255/BG[i];
    let R=D[j]*k*wb[0],G=D[j+1]*k*wb[1],B=D[j+2]*k*wb[2];const m=(R+G+B)/3,mx=Math.max(R,G,B),mn=Math.min(R,G,B);
    const sat=(mx-mn)<30?0:.85;R=m+(R-m)*sat;G=m+(G-m)*sat;B=m+(B-m)*sat;
    const f=o*255/Math.max(1,m);D[j]=Math.min(255,R*f);D[j+1]=Math.min(255,G*f);D[j+2]=Math.min(255,B*f)}
  x.putImageData(id,0,0);return c;
}
function processPage(src,quad,rot){return enhance(rotate(warp(src,quad),rot))}
