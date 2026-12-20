'use strict';
/* Genaue Seitenerkennung: OpenCV-Kanten + Konturen, Bewertung über Kantenstärke
   entlang der vier Seiten, danach Feinjustierung jeder Seite auf Subpixel-Genauigkeit. */

let CV=null;
const cvReady=new Promise(res=>{
  // Wichtig: nie mit dem OpenCV-Objekt selbst auflösen (es hat ein eigenes then)
  const s=document.createElement('script');s.src='opencv.js';s.async=true;s.onerror=()=>res(false);
  document.head.appendChild(s);
  const t0=Date.now(),poll=()=>{const c=window.cv;
    if(c&&c.Mat&&c.matFromImageData){CV=c;res(true)}else if(Date.now()-t0>90000)res(false);else setTimeout(poll,150)};
  poll();
});

function srcSize(src){return [src.videoWidth||src.width,src.videoHeight||src.height]}
function grabGray(src,scale){
  const [W,H]=srcSize(src),w=Math.max(8,Math.round(W*scale)),h=Math.max(8,Math.round(H*scale));
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});
  x.drawImage(src,0,0,w,h);const id=x.getImageData(0,0,w,h),d=id.data,g=new Float32Array(w*h);
  for(let i=0,j=0;i<g.length;i++,j+=4)g[i]=.299*d[j]+.587*d[j+1]+.114*d[j+2];
  return {w,h,g,id};
}
function gradAt(G,w,h,x,y){ // bilinear gradient (central difference)
  if(x<1||y<1||x>w-2||y>h-2)return [0,0];
  const x0=x|0,y0=y|0,fx=x-x0,fy=y-y0;
  const v=(xx,yy)=>G[yy*w+xx];
  const gx=(xx,yy)=>(v(xx+1,yy)-v(xx-1,yy))/2,gy=(xx,yy)=>(v(xx,yy+1)-v(xx,yy-1))/2;
  const bl=f=>(f(x0,y0)*(1-fx)+f(x0+1,y0)*fx)*(1-fy)+(f(x0,y0+1)*(1-fx)+f(x0+1,y0+1)*fx)*fy;
  return [bl(gx),bl(gy)];
}
function polyArea(q){let a=0;for(let i=0;i<4;i++){const p=q[i],n=q[(i+1)%4];a+=p[0]*n[1]-n[0]*p[1]}return Math.abs(a)/2}
function isConvexOk(q){
  let sign=0;
  for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4],c=q[(i+2)%4];
    const cr=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);if(Math.abs(cr)<1e-6)return false;
    const s=Math.sign(cr);if(sign&&s!==sign)return false;sign=s;
    const v1=[a[0]-b[0],a[1]-b[1]],v2=[c[0]-b[0],c[1]-b[1]];
    const ang=Math.acos((v1[0]*v2[0]+v1[1]*v2[1])/(Math.hypot(...v1)*Math.hypot(...v2)))*180/Math.PI;
    if(ang<35||ang>145)return false}
  return true;
}
/* Anteil der Seitenpunkte mit kräftiger Kante quer zur Seite */
function support(q,G,w,h){
  const fr=[];
  for(let s=0;s<4;s++){const a=q[s],b=q[(s+1)%4],L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(L<8)return 0;
    const nx=-(b[1]-a[1])/L,ny=(b[0]-a[0])/L,N=40;let pos=0,neg=0;
    for(let k=0;k<N;k++){const t=.06+.88*k/(N-1),px=a[0]+(b[0]-a[0])*t,py=a[1]+(b[1]-a[1])*t;let best=0,sg=0;
      for(let o=-2;o<=2;o++){const [gx,gy]=gradAt(G,w,h,px+nx*o,py+ny*o),m=gx*nx+gy*ny;if(Math.abs(m)>best){best=Math.abs(m);sg=Math.sign(m)}}
      // Kante muss quer zur Seite stehen und stärker sein als ihre direkte Nachbarschaft entlang der Seite
      if(best>2.2){const [ax,ay]=gradAt(G,w,h,px+nx*5,py+ny*5),[bx,by]=gradAt(G,w,h,px-nx*5,py-ny*5);
        const around=Math.max(Math.abs(ax*nx+ay*ny),Math.abs(bx*nx+by*ny));
        if(best>around*1.3){if(sg>0)pos++;else neg++}}}
    fr.push(Math.max(pos,neg)/N)}
  const mean=fr.reduce((x,y)=>x+y,0)/4,min=Math.min(...fr);
  return .5*mean+.5*min;
}
/* Jede Seite genau auf die Kante legen, Ecken = Schnitt der Geraden */
function refineQuad(q,G,w,h,rf=.012,maxMove=.03){
  const lines=[],diag=Math.hypot(w,h),R=Math.max(4,Math.round(diag*rf));
  for(let s=0;s<4;s++){const a=q[s],b=q[(s+1)%4],L=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const tx=(b[0]-a[0])/L,ty=(b[1]-a[1])/L,nx=-ty,ny=tx,N=Math.min(120,Math.max(30,L/6|0));
    // Vorzeichen der Kante bestimmen (hell innen / dunkel außen oder umgekehrt)
    let pts=[],sgnSum=0;const raw=[];
    for(let k=0;k<N;k++){const t=.07+.86*k/(N-1),px=a[0]+(b[0]-a[0])*t,py=a[1]+(b[1]-a[1])*t;
      let best=0,bo=0,bs=0;
      for(let o=-R;o<=R;o+=.5){const [gx,gy]=gradAt(G,w,h,px+nx*o,py+ny*o),m=gx*nx+gy*ny;if(Math.abs(m)>best){best=Math.abs(m);bo=o;bs=Math.sign(m)}}
      if(best>6){raw.push([px+nx*bo,py+ny*bo,bs,best]);sgnSum+=bs}}
    const sg=Math.sign(sgnSum)||1;pts=raw.filter(p=>p[2]===sg);
    if(pts.length<N*.3){lines.push(null);continue}
    let ln=null;
    for(let it=0;it<4;it++){
      let mx=0,my=0;for(const p of pts){mx+=p[0];my+=p[1]}mx/=pts.length;my/=pts.length;
      let sxx=0,sxy=0,syy=0;for(const p of pts){const dx=p[0]-mx,dy=p[1]-my;sxx+=dx*dx;sxy+=dx*dy;syy+=dy*dy}
      const th=.5*Math.atan2(2*sxy,sxx-syy),dx=Math.cos(th),dy=Math.sin(th);ln={mx,my,dx,dy};
      const lim=it<2?3:1.5,keep=pts.filter(p=>Math.abs((p[0]-mx)*-dy+(p[1]-my)*dx)<lim);
      if(keep.length<8)break;pts=keep}
    lines.push(ln)}
  const out=[];
  for(let i=0;i<4;i++){const l1=lines[(i+3)%4],l2=lines[i];
    if(!l1||!l2){out.push(q[i]);continue}
    const det=l1.dx*l2.dy-l1.dy*l2.dx;if(Math.abs(det)<1e-3){out.push(q[i]);continue}
    const t=((l2.mx-l1.mx)*l2.dy-(l2.my-l1.my)*l2.dx)/det,p=[l1.mx+l1.dx*t,l1.my+l1.dy*t];
    out.push(Math.hypot(p[0]-q[i][0],p[1]-q[i][1])<diag*maxMove?p:q[i])}
  return out;
}

/* Kandidaten aus geraden Linien (hilft bei Mustern und hellem Untergrund) */
function lineCands(edges,w,h,G){
  const cv=CV,L=new cv.Mat(),md=Math.min(w,h);
  cv.HoughLinesP(edges,L,1,Math.PI/180,Math.round(md*.12),md*.18,Math.round(md*.03));
  const segs=[];for(let i=0;i<L.rows;i++){const d=L.data32S;segs.push([d[4*i],d[4*i+1],d[4*i+2],d[4*i+3]])}L.delete();
  const lines=[];
  for(const [x1,y1,x2,y2] of segs){const len=Math.hypot(x2-x1,y2-y1);let th=Math.atan2(y2-y1,x2-x1)+Math.PI/2;if(th<0)th+=Math.PI;if(th>=Math.PI)th-=Math.PI;
    const rho=((x1+x2)/2)*Math.cos(th)+((y1+y2)/2)*Math.sin(th);
    let m=lines.find(l=>{let dt=Math.abs(l.th-th);dt=Math.min(dt,Math.PI-dt);if(dt>.05)return false;
      const r2=Math.abs(dt)===Math.abs(l.th-th)?rho:-rho;return Math.abs(l.rho-r2)<md*.015});
    if(m)m.wt+=len;else lines.push({th,rho,wt:len})}
  // Gewicht = gleichgerichtete Kante entlang der ganzen Linie (Muster wie Karos heben sich auf)
  for(const l of lines){const c=Math.cos(l.th),s=Math.sin(l.th),x0=c*l.rho,y0=s*l.rho;let pos=0,neg=0;
    for(let t=-(w+h);t<w+h;t+=2){const x=x0-s*t,y=y0+c*t;if(x<2||y<2||x>w-3||y>h-3)continue;
      let best=0,sg=0;for(let o=-1.5;o<=1.5;o+=.75){const [gx,gy]=gradAt(G,w,h,x+c*o,y+s*o),m=gx*c+gy*s;if(Math.abs(m)>best){best=Math.abs(m);sg=Math.sign(m)}}
      if(best>2.2){if(sg>0)pos++;else neg++}}
    l.wt=Math.abs(pos-neg)}
  lines.sort((a,b)=>b.wt-a.wt);const top=lines.slice(0,12),out=[];
  const inter=(a,b)=>{const d=Math.cos(a.th)*Math.sin(b.th)-Math.sin(a.th)*Math.cos(b.th);if(Math.abs(d)<.15)return null;
    return [(a.rho*Math.sin(b.th)-b.rho*Math.sin(a.th))/d,(b.rho*Math.cos(a.th)-a.rho*Math.cos(b.th))/d]};
  const n=top.length;
  for(let a=0;a<n;a++)for(let b=a+1;b<n;b++)for(let c=b+1;c<n;c++)for(let d=c+1;d<n;d++){
    const s4=[top[a],top[b],top[c],top[d]];
    for(const [p,q,r,t] of [[0,1,2,3],[0,2,1,3],[0,3,1,2]]){ // p||q gegenüber, r||t gegenüber
      const A=s4[p],B=s4[q],C=s4[r],D=s4[t];
      const pts=[inter(A,C),inter(C,B),inter(B,D),inter(D,A)];
      if(pts.some(x=>!x||x[0]<-w*.05||x[1]<-h*.05||x[0]>w*1.05||x[1]>h*1.05))continue;
      out.push(pts)}}
  return out;
}
function cvQuads(id,w,h,live,G){
  const cv=CV,out=[],tot=w*h;
  const src=cv.matFromImageData(id),gray=new cv.Mat(),cl=new cv.Mat(),bl=new cv.Mat(),ed=new cv.Mat(),th=new cv.Mat();
  const ks=Math.max(3,(Math.round(Math.max(w,h)/90)|1)),k=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(ks,ks)),k3=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(3,3));
  try{
    cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);
    cv.morphologyEx(gray,cl,cv.MORPH_CLOSE,k);          // Schrift entfernen
    cv.GaussianBlur(cl,bl,new cv.Size(5,5),0);
    const take=(mask,mode)=>{
      const cs=new cv.MatVector(),hi=new cv.Mat();cv.findContours(mask,cs,hi,mode,cv.CHAIN_APPROX_SIMPLE);
      for(let i=0;i<cs.size();i++){const c=cs.get(i);
        if(Math.abs(cv.contourArea(c))<tot*.04&&cv.arcLength(c,false)<(w+h)*.6){c.delete();continue}
        const hu=new cv.Mat();cv.convexHull(c,hu,false,true);
        if(cv.contourArea(hu)>tot*.07){
          const peri=cv.arcLength(hu,true);let got=false;
          for(const e of [.012,.02,.03,.045,.065]){const ap=new cv.Mat();cv.approxPolyDP(hu,ap,e*peri,true);
            if(ap.rows===4){const d=ap.data32S;out.push([[d[0],d[1]],[d[2],d[3]],[d[4],d[5]],[d[6],d[7]]]);got=true}
            ap.delete();if(got)break}
          if(!got){const d=hu.data32S,pts=[];for(let j=0;j<hu.rows;j++)pts.push([d[2*j],d[2*j+1]]);const mq=maxQuad(pts);if(mq)out.push(mq.q)}}
        hu.delete();c.delete()}
      cs.delete();hi.delete();
    };
    for(const [lo,hi2] of (live?[[12,36],[30,90]]:[[6,18],[12,36],[30,90],[60,160]])){
      cv.Canny(bl,ed,lo,hi2);if(lo<=12){for(const q of lineCands(ed,w,h,G))out.push(q)}cv.dilate(ed,ed,k3);take(ed,cv.RETR_LIST)}
    cv.threshold(bl,th,0,255,cv.THRESH_BINARY+cv.THRESH_OTSU);take(th,cv.RETR_EXTERNAL);
  }finally{[src,gray,cl,bl,ed,th,k,k3].forEach(m=>m.delete())}
  return out;
}

/* Liegt weiter außen noch eine gleich gerichtete Kante (z. B. Kopfzeile statt Blattrand)? Dann dorthin. */
function sideFrac(a,b,G,w,h,want){const L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(L<8)return [0,0];
  const nx=-(b[1]-a[1])/L,ny=(b[0]-a[0])/L,N=30;let pos=0,neg=0;
  for(let k=0;k<N;k++){const t=.08+.84*k/(N-1),px=a[0]+(b[0]-a[0])*t,py=a[1]+(b[1]-a[1])*t;
    if(px<2||py<2||px>w-3||py>h-3)continue;let best=0,sg=0;
    for(let o=-1.5;o<=1.5;o+=.75){const [gx,gy]=gradAt(G,w,h,px+nx*o,py+ny*o),m=gx*nx+gy*ny;if(Math.abs(m)>best){best=Math.abs(m);sg=Math.sign(m)}}
    if(best>2.2){if(sg>0)pos++;else neg++}}
  return [pos/N,neg/N]}
function expandSides(q,G,w,h){
  q=q.map(p=>p.slice());const cx=q.reduce((s,p)=>s+p[0],0)/4,cy=q.reduce((s,p)=>s+p[1],0)/4,D=Math.min(w,h)*.14;
  for(let s=0;s<4;s++){const a=q[s],b=q[(s+1)%4],L=Math.hypot(b[0]-a[0],b[1]-a[1]);
    let nx=-(b[1]-a[1])/L,ny=(b[0]-a[0])/L;const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;
    if((mx-cx)*nx+(my-cy)*ny<0){nx=-nx;ny=-ny} // n zeigt nach außen
    const [p0,n0]=sideFrac(a,b,G,w,h),pol=p0>=n0?0:1,base=Math.max(p0,n0);if(base<.4)continue;
    let bestD=0;
    for(let d=4;d<=D;d+=1.5){const A=[a[0]+nx*d,a[1]+ny*d],B=[b[0]+nx*d,b[1]+ny*d];
      if(A[0]<1||A[1]<1||B[0]<1||B[1]<1||A[0]>w-2||B[0]>w-2||A[1]>h-2||B[1]>h-2)break;
      const f=sideFrac(A,B,G,w,h)[pol];if(f>=Math.max(.55,base*.8))bestD=d}
    if(bestD){q[s]=[a[0]+nx*bestD,a[1]+ny*bestD];q[(s+1)%4]=[b[0]+nx*bestD,b[1]+ny*bestD]}}
  return q}
/* Hauptfunktion. live=true: schnell für die Vorschau. */
function detect(src,opt={}){
  const live=!!opt.live,size=opt.size||(live?360:900);
  const [W,H]=srcSize(src),sc=Math.min(1,size/Math.max(W,H));
  const {w,h,g,id}=grabGray(src,sc);
  const G=boxBlur(g,w,h,1);
  let cands=[];
  if(CV){try{cands=cvQuads(id,w,h,live,G)}catch(e){}}
  try{for(const c of detectFast(src,live?240:420,live,true))cands.push(c.q.map(p=>[p[0]*sc,p[1]*sc]))}catch(e){}
  let best=null,bs=0;const tot=w*h;
  for(const c of cands){const q=orderQuad(c),r=polyArea(q)/tot;
    if(r<.07||r>.995||!isConvexOk(q))continue;
    const s=support(q,G,w,h)*(.85+.15*Math.sqrt(r));if(s>bs){bs=s;best=q}}
  if(!best||bs<.33)return {quad:fullQuad(W,H,.04),found:false,score:bs};
  best=expandSides(best,G,w,h);
  if(!live){ // Feinjustierung auf höherer Auflösung
    const hs=Math.min(1,1800/Math.max(W,H)),hi=grabGray(src,hs),HG=boxBlur(hi.g,hi.w,hi.h,1),f=hs/sc;
    let q=best.map(p=>[p[0]*f,p[1]*f]);q=refineQuad(q,HG,hi.w,hi.h);q=refineQuad(q,HG,hi.w,hi.h);
    return {quad:q.map(p=>[Math.min(W,Math.max(0,p[0]/hs)),Math.min(H,Math.max(0,p[1]/hs))]),found:true,score:bs};
  }
  return {quad:best.map(p=>[p[0]/sc,p[1]/sc]),found:true,score:bs};
}

/* Echtes Seitenverhältnis aus der Perspektive schätzen (Zhang & He), A4/Letter einrasten */
function pageAspect(q,W,H){
  const u0=W/2,v0=H/2,[tl,tr,br,bl]=q;
  const m=p=>[p[0]-u0,p[1]-v0,1];
  const m1=m(tl),m2=m(tr),m3=m(bl),m4=m(br);
  const cr=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dt=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const k2=dt(cr(m1,m4),m3)/dt(cr(m2,m4),m3),k3=dt(cr(m1,m4),m2)/dt(cr(m3,m4),m2);
  const n2=[k2*m2[0]-m1[0],k2*m2[1]-m1[1],k2*m2[2]-m1[2]],n3=[k3*m3[0]-m1[0],k3*m3[1]-m1[1],k3*m3[2]-m1[2]];
  const M=Math.max(W,H);let f2=-(n2[0]*n3[0]+n2[1]*n3[1])/(n2[2]*n3[2]);
  if(!(f2>0)||Math.sqrt(f2)<.5*M||Math.sqrt(f2)>2.5*M)f2=(.85*M)**2;   // typische Handykamera
  let r=Math.sqrt((n2[0]**2/f2+n2[1]**2/f2+n2[2]**2)/(n3[0]**2/f2+n3[1]**2/f2+n3[2]**2)); // Breite/Höhe
  if(!isFinite(r)||r<=0){const d=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);r=(d(tl,tr)+d(bl,br))/(d(tl,bl)+d(tr,br))}
  const L=Math.max(r,1/r);
  for(const t of [Math.SQRT2,11/8.5]){if(Math.abs(L-t)/t<.06)return r>=1?t:1/t}
  return r;
}

/* Trainierte KI (DocCornerNet über scanic, MIT): findet das Blatt auch in schwierigen Fotos.
   Danach legen wir die Kanten wieder genau auf die echten Blattkanten. */
let mlMod=null;
function mlLoad(){return mlMod||(mlMod=import(new URL('ml/scanic-mlDetector.js',location.href).href).then(async m=>{await m.initializeMl({assetBaseUrl:new URL('ml/',location.href).href});return m}).catch(e=>{mlMod=null;throw e}))}
async function mlCorners(src){
  try{const m=await mlLoad();const r=await m.detectDocumentMl(src,{assetBaseUrl:new URL('ml/',location.href).href,minScore:0});
    if(!r||!r.corners)return null;const c=r.corners;
    return {q:[[c.topLeft.x,c.topLeft.y],[c.topRight.x,c.topRight.y],[c.bottomRight.x,c.bottomRight.y],[c.bottomLeft.x,c.bottomLeft.y]],score:r.score==null?1:r.score}}
  catch(e){return null}
}
async function detectBest(src){
  const [W,H]=srcSize(src),base=detect(src);
  const ml=await mlCorners(src);
  if(!ml||ml.score<.5)return base;
  const hs=Math.min(1,1800/Math.max(W,H)),hi=grabGray(src,hs),HG=boxBlur(hi.g,hi.w,hi.h,1);
  const mq=orderQuad(ml.q).map(p=>[p[0]*hs,p[1]*hs]);
  let mr=refineQuad(mq,HG,hi.w,hi.h,.03,.06);mr=refineQuad(mr,HG,hi.w,hi.h,.012,.03);
  const cands=[{q:mr,b:.02,ml:true},{q:mq,b:0,ml:true}];
  // Klassische Erkennung nur, wenn sie nicht bloß einen Teil innerhalb des Blatts gefunden hat
  if(base.found){const bq=base.quad.map(p=>[p[0]*hs,p[1]*hs]);if(polyArea(bq)>=polyArea(mq)*.75)cands.push({q:bq,b:.01,ml:false})}
  let best=null,bs=-1;
  for(const c of cands){if(!isConvexOk(c.q))continue;const sc=support(c.q,HG,hi.w,hi.h)+c.b;if(sc>bs){bs=sc;best=c}}
  if(!best)return base;
  return {quad:best.q.map(p=>[Math.min(W,Math.max(0,p[0]/hs)),Math.min(H,Math.max(0,p[1]/hs))]),found:true,score:bs,ml:best.ml};
}
setTimeout(()=>{mlLoad().catch(()=>{})},1500);
