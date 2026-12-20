'use strict';
{
const $=id=>document.getElementById(id);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const inFrame=(()=>{try{return window.top!==window}catch(e){return true}})();
const canLive=!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)&&!inFrame;
let pages=[];        // {id, src:canvas|null, srcBlob, quad, rot, jpg:Blob, w, h, url}
let dl=null, pdfJob=null, outJob=null;
function invalidate(){pdfJob=null;outJob=null}

/* ---------- kleine Helfer ---------- */
function toast(t,ms=2800){const e=$('toast');e.textContent=t;e.classList.remove('hid');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.add('hid'),ms)}
function busy(on,t){$('busy').classList.toggle('hid',!on);if(t)$('busyT').textContent=t}
function show(id){for(const s of ['home','rev','done'])$(s).classList.toggle('hid',s!==id);scrollTo(0,0)}
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const toBlob=(c,q=.88)=>new Promise(r=>c.toBlob(r,'image/jpeg',q));
function fit(c,M){const s=Math.min(1,M/Math.max(c.width,c.height));if(s===1)return c;const o=document.createElement('canvas');o.width=Math.round(c.width*s);o.height=Math.round(c.height*s);o.getContext('2d').drawImage(c,0,0,o.width,o.height);return o}
function loadImage(blob){return new Promise((res,rej)=>{const u=URL.createObjectURL(blob),im=new Image();
  im.onload=()=>{const c=document.createElement('canvas');const s=Math.min(1,3000/Math.max(im.naturalWidth,im.naturalHeight));c.width=Math.round(im.naturalWidth*s);c.height=Math.round(im.naturalHeight*s);c.getContext('2d').drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);res(c)};
  im.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('Bild konnte nicht geöffnet werden'))};im.src=u})}
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};

/* ---------- Speicher im Gerät (IndexedDB) ---------- */
let dbp=null;
function db(){if(dbp)return dbp;dbp=new Promise(res=>{try{const r=indexedDB.open('scanner2',1);r.onupgradeneeded=()=>r.result.createObjectStore('p',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>res(null)}catch(e){res(null)}});return dbp}
async function st(op,val){const d=await db();if(!d)return null;return new Promise(res=>{try{const s=d.transaction('p',op==='all'?'readonly':'readwrite').objectStore('p');
  const rq=op==='put'?s.put(val):op==='del'?s.delete(val):op==='clear'?s.clear():s.getAll();rq.onsuccess=()=>res(rq.result);rq.onerror=()=>res(null)}catch(e){res(null)}})}
async function persist(p){if(!p.srcBlob&&p.src)p.srcBlob=await toBlob(p.src,.9);
  await st('put',{id:p.id,t:p.t,srcBlob:p.srcBlob,quad:p.quad,rot:p.rot,jpg:p.jpg,w:p.w,h:p.h})}
async function restore(){const all=await st('all');if(!all||!all.length)return;all.sort((a,b)=>a.t-b.t);
  for(const r of all){if(!r.jpg)continue;pages.push({...r,src:null,url:URL.createObjectURL(r.jpg)})}updateHome()}

/* ---------- Seite verarbeiten ---------- */
async function makePage(src,quad,found){
  const p={id:newId(),t:Date.now()+pages.length,src,quad,rot:0,found};
  await finishPage(p);pages.push(p);persist(p);invalidate();return p;
}
async function finishPage(p){
  const out=processPage(p.src,p.quad,p.rot);
  p.w=out.width;p.h=out.height;p.jpg=await toBlob(out,.85);
  if(p.url)URL.revokeObjectURL(p.url);p.url=URL.createObjectURL(p.jpg);
}
async function ensureSrc(p){if(!p.src)p.src=await loadImage(p.srcBlob);return p.src}

/* ---------- Start ---------- */
function updateHome(){
  const n=pages.length;
  $('bReview').classList.toggle('hid',!n);
  $('bReview').textContent=n===1?'Fertig – 1 Seite speichern':`Fertig – ${n} Seiten speichern`;
  $('bScanT').textContent=n?'Weiter scannen':'Scannen';
  $('homeTxt').textContent=n?`Du hast schon ${n} ${n===1?'Seite':'Seiten'} gescannt.`:'Blatt hinlegen, auf den Knopf tippen, Handy drüber halten. Den Rest macht die App.';
}
$('bScan').onclick=()=>startScan();
$('bReview').onclick=()=>openReview();
$('bGal').onclick=()=>$('fGal').click();
$('bMore').onclick=()=>startScan();

function startScan(){if(canLive)openCamera();else $('fCam').click()}

/* ---------- Fotos aus Datei/Kamera-App ---------- */
async function importFiles(files){
  files=[...files].filter(f=>/^image\//.test(f.type)||/\.(jpe?g|png|webp|heic)$/i.test(f.name));if(!files.length)return;
  let miss=0;
  if(!CV){busy(true,'Erkennung wird geladen …');await Promise.race([cvReady,sleep(15000)])}
  for(let i=0;i<files.length;i++){busy(true,files.length>1?`Seite ${i+1} von ${files.length} wird verbessert …`:'Seite wird verbessert …');await sleep(30);
    try{const src=await loadImage(files[i]);const d=await detectBest(src);if(!d.found)miss++;await makePage(src,d.quad,d.found)}catch(e){toast(e.message)}}
  busy(false);openReview();
  if(miss)toast(miss===1?'Bei einer Seite war der Rand unklar. Tippe sie an und dann „Ecken anpassen“.':`Bei ${miss} Seiten war der Rand unklar. Tippe sie an und dann „Ecken anpassen“.`,5000);
}
$('fCam').addEventListener('change',e=>{importFiles(e.target.files);e.target.value=''});
$('fGal').addEventListener('change',e=>{importFiles(e.target.files);e.target.value=''});

/* ---------- Live-Kamera ---------- */
const vid=$('vid'),ov=$('camOv'),octx=ov.getContext('2d');
const sigC=document.createElement('canvas');sigC.width=16;sigC.height=12;const sigX=sigC.getContext('2d',{willReadFrequently:true});
let stream=null,live=false,hist=[],armed=true,capSig=null,lost=0,capturing=false,lastQuad=null;
const NEED=12;
function sig(){sigX.drawImage(vid,0,0,16,12);const d=sigX.getImageData(0,0,16,12).data,o=new Float32Array(192);for(let i=0;i<192;i++)o[i]=(d[i*4]+d[i*4+1]+d[i*4+2])/3;return o}
const sigDiff=(a,b)=>{let s=0;for(let i=0;i<a.length;i++)s+=Math.abs(a[i]-b[i]);return s/a.length};
function status(t){const e=$('camSt');if(e.textContent!==t)e.textContent=t}
async function openCamera(){
  $('cam').classList.remove('hid');status('Kamera startet …');camCount();
  try{
    const hi={width:{ideal:3840},height:{ideal:2160}};
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},...hi}});
    // 0,5-Kamera (Ultraweitwinkel) bevorzugen
    try{
      const devs=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');
      const uw=devs.find(d=>/ultra|weitwinkel/i.test(d.label)&&!/front|vorder/i.test(d.label));
      const cur=stream.getVideoTracks()[0];
      if(uw&&cur.getSettings().deviceId!==uw.deviceId){
        const s2=await navigator.mediaDevices.getUserMedia({audio:false,video:{deviceId:{exact:uw.deviceId},...hi}});
        stream.getTracks().forEach(t=>t.stop());stream=s2;
      }else{
        const caps=cur.getCapabilities?cur.getCapabilities():{};
        if(caps.zoom&&caps.zoom.min<1)await cur.applyConstraints({advanced:[{zoom:Math.max(caps.zoom.min,.5)}]});
      }
    }catch(e){}
    vid.srcObject=stream;await vid.play();
  }catch(e){
    closeCamera();toast('Die Kamera ist nicht freigegeben. Bitte in den Einstellungen erlauben oder ein Foto aufnehmen.',5000);
    $('fCam').click();return;
  }
  live=true;hist=[];armed=true;lost=0;capSig=null;tick();
}
function closeCamera(){live=false;if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}vid.srcObject=null;$('cam').classList.add('hid')}
function camCount(){const n=pages.length;$('camDone').classList.toggle('hid',!n);
  $('camThumb').innerHTML=n?`<img src="${pages[n-1].url}" alt=""><span>${n}</span>`:''}
$('camClose').onclick=()=>{closeCamera();if(pages.length)openReview();else show('home')};
$('camDone').onclick=()=>{closeCamera();openReview()};
$('shut').onclick=()=>capture(true);

function mapPt(p){ // Videopunkt -> Bildschirm (object-fit: cover)
  const cw=ov.clientWidth,ch=ov.clientHeight,s=Math.max(cw/vid.videoWidth,ch/vid.videoHeight);
  return [(cw-vid.videoWidth*s)/2+p[0]*s,(ch-vid.videoHeight*s)/2+p[1]*s];
}
function drawOv(q,prog){
  const dpr=Math.min(2,devicePixelRatio||1),W=Math.round(ov.clientWidth*dpr),H=Math.round(ov.clientHeight*dpr);
  if(ov.width!==W||ov.height!==H){ov.width=W;ov.height=H}
  octx.setTransform(dpr,0,0,dpr,0,0);octx.clearRect(0,0,W,H);if(!q)return;
  const p=q.map(mapPt);octx.beginPath();p.forEach((v,i)=>i?octx.lineTo(v[0],v[1]):octx.moveTo(v[0],v[1]));octx.closePath();
  octx.fillStyle=`rgba(255,74,28,${.1+.15*prog})`;octx.fill();octx.lineWidth=4+4*prog;octx.strokeStyle='#ff4a1c';octx.stroke();
}
function tick(){
  if(!live)return;
  if(vid.readyState>=2&&vid.videoWidth&&!capturing){
    const d=detect(vid,{live:true});
    if(!armed){const s=sig();if(capSig&&sigDiff(s,capSig)>16)armed=true}
    if(!d.found){lost++;hist=[];lastQuad=null;drawOv(null,0);
      if(lost>3&&!armed){armed=true}
      status(pages.length&&!armed?'Nächste Seite hinlegen':'Blatt ins Bild halten');}
    else{lost=0;lastQuad=d.quad;
      const n=d.quad.map(p=>[p[0]/vid.videoWidth,p[1]/vid.videoHeight]);hist.push(n);if(hist.length>NEED)hist.shift();
      let steady=0;for(let i=hist.length-1;i>0;i--){let m=0;for(let k=0;k<4;k++)m=Math.max(m,Math.hypot(hist[i][k][0]-hist[i-1][k][0],hist[i][k][1]-hist[i-1][k][1]));if(m<.018)steady++;else break}
      if(!armed){drawOv(d.quad,0);status('Nächste Seite hinlegen')}
      else{const prog=steady/(NEED-1);drawOv(d.quad,prog);status('Ruhig halten …');if(steady>=NEED-1)capture(false)}}
  }
  setTimeout(tick,70);
}
async function capture(manual){
  if(capturing||!vid.videoWidth)return;capturing=true;
  const f=$('flash');f.classList.add('on');requestAnimationFrame(()=>requestAnimationFrame(()=>f.classList.remove('on')));
  if(navigator.vibrate)try{navigator.vibrate(40)}catch(e){}
  let c=document.createElement('canvas');c.width=vid.videoWidth;c.height=vid.videoHeight;c.getContext('2d').drawImage(vid,0,0);
  capSig=sig();armed=false;hist=[];
  const lq=lastQuad;
  status('Seite wird verbessert …');await sleep(30);
  if(!CV){status('Erkennung wird geladen …');await Promise.race([cvReady,sleep(15000)])}
  c=fit(c,3000);const sc=c.width/vid.videoWidth;
  let d=await detectBest(c);
  if(!d.found&&lq)d={quad:lq.map(p=>[p[0]*sc,p[1]*sc]),found:true};
  if(!d.found)d.quad=fullQuad(c.width,c.height);
  await makePage(c,d.quad,d.found);
  camCount();status(`✓ Seite ${pages.length} gespeichert`);await sleep(900);
  capturing=false;
}

/* ---------- Übersicht ---------- */
function openReview(){
  if(!pages.length){show('home');updateHome();return}
  show('rev');drawList();buildPdf();
}
function drawList(){
  $('revH').textContent=pages.length===1?'1 Seite':`${pages.length} Seiten`;
  $('list').innerHTML=pages.map((p,i)=>`<button class="pg" data-i="${i}" aria-label="Seite ${i+1}"><span>${i+1}</span><img src="${p.url}" alt=""></button>`).join('');
}
let sel=-1;
$('list').addEventListener('click',e=>{const b=e.target.closest('.pg');if(!b)return;sel=+b.dataset.i;$('pgImg').src=pages[sel].url;$('pgSheet').classList.remove('hid')});
const closeSheet=()=>$('pgSheet').classList.add('hid');
$('pgOk').onclick=closeSheet;
$('pgSheet').addEventListener('click',e=>{if(e.target.id==='pgSheet')closeSheet()});
$('pgDel').onclick=async()=>{const [p]=pages.splice(sel,1);URL.revokeObjectURL(p.url);await st('del',p.id);invalidate();closeSheet();toast('Seite gelöscht');openReview();updateHome()};
$('pgRot').onclick=async()=>{const p=pages[sel];busy(true,'Wird gedreht …');await sleep(30);await ensureSrc(p);p.rot=(p.rot+1)%4;await finishPage(p);persist(p);invalidate();busy(false);$('pgImg').src=p.url;drawList();buildPdf()};
$('pgCorners').onclick=async()=>{const p=pages[sel];busy(true,'Moment …');await ensureSrc(p);busy(false);closeSheet();openEditor(p)};

/* ---------- Ecken anpassen ---------- */
const view=$('view'),stage=$('stage'),poly=$('poly'),loupe=$('loupe');
let ed=null,vs=1,vx=0,vy=0,handles=[],drag=-1,off=[0,0];
function openEditor(p){ed={p,quad:p.quad.map(q=>q.slice())};$('ed').classList.remove('hid');layout()}
function layout(){
  if(!ed)return;const r=stage.getBoundingClientRect(),pad=30,src=ed.p.src;
  vs=Math.min((r.width-pad*2)/src.width,(r.height-pad*2)/src.height);const dw=src.width*vs,dh=src.height*vs;vx=(r.width-dw)/2;vy=(r.height-dh)/2;
  const dpr=Math.min(2,devicePixelRatio||1);view.width=Math.round(dw*dpr);view.height=Math.round(dh*dpr);
  Object.assign(view.style,{width:dw+'px',height:dh+'px',left:vx+'px',top:vy+'px'});view.getContext('2d').drawImage(src,0,0,view.width,view.height);
  if(!handles.length)for(let i=0;i<4;i++){const h=document.createElement('div');h.className='hd';stage.appendChild(h);handles.push(h)}
  place();
}
function place(){const pts=ed.quad.map(([x,y])=>[vx+x*vs,vy+y*vs]);poly.setAttribute('points',pts.map(p=>p.join(',')).join(' '));handles.forEach((h,i)=>{h.style.left=pts[i][0]+'px';h.style.top=pts[i][1]+'px'})}
function drawLoupe(px,py){
  const [sx,sy]=ed.quad[drag],L=loupe.getContext('2d'),size=96/(2*vs); // 2-fach gegenüber der Anzeige
  L.fillStyle='#000';L.fillRect(0,0,96,96);L.drawImage(ed.p.src,sx-size/2,sy-size/2,size,size,0,0,96,96);
  L.strokeStyle='#ff4a1c';L.lineWidth=2;L.beginPath();L.moveTo(48,36);L.lineTo(48,60);L.moveTo(36,48);L.lineTo(60,48);L.stroke();
  const r=stage.getBoundingClientRect();let lx=px-48,ly=py-150;if(ly<4)ly=py+56;lx=Math.max(4,Math.min(r.width-100,lx));
  loupe.style.left=lx+'px';loupe.style.top=ly+'px';
}
stage.addEventListener('pointerdown',e=>{if(!ed)return;const r=stage.getBoundingClientRect(),px=e.clientX-r.left,py=e.clientY-r.top;
  let b=-1,bd=70;ed.quad.forEach(([x,y],i)=>{const d=Math.hypot(vx+x*vs-px,vy+y*vs-py);if(d<bd){bd=d;b=i}});if(b<0)return;
  drag=b;off=[vx+ed.quad[b][0]*vs-px,vy+ed.quad[b][1]*vs-py];stage.setPointerCapture(e.pointerId);loupe.classList.remove('hid');drawLoupe(px+off[0],py+off[1]);e.preventDefault()});
stage.addEventListener('pointermove',e=>{if(drag<0)return;const r=stage.getBoundingClientRect(),px=e.clientX-r.left+off[0],py=e.clientY-r.top+off[1];
  ed.quad[drag]=[Math.min(ed.p.src.width,Math.max(0,(px-vx)/vs)),Math.min(ed.p.src.height,Math.max(0,(py-vy)/vs))];place();drawLoupe(px,py)});
const endDrag=()=>{drag=-1;loupe.classList.add('hid')};
stage.addEventListener('pointerup',endDrag);stage.addEventListener('pointercancel',endDrag);
addEventListener('resize',()=>{if(ed)layout()});
$('edCancel').onclick=()=>{ed=null;$('ed').classList.add('hid')};
$('edOk').onclick=async()=>{const p=ed.p;p.quad=ed.quad;ed=null;$('ed').classList.add('hid');busy(true,'Seite wird verbessert …');await sleep(30);
  await finishPage(p);persist(p);invalidate();busy(false);drawList();buildPdf()};

/* ---------- Speichern ---------- */
/* Wasserzeichen: genau der eingegebene Text, schräg und halbdurchsichtig über die ganze Seite */
const wmText=()=>{const v=$('wm').value;return v.trim()?v:''};
async function stamp(p,text){
  const im=await loadImage(p.jpg),c=document.createElement('canvas');c.width=im.width;c.height=im.height;
  const x=c.getContext('2d');x.drawImage(im,0,0);
  const W=c.width,H=c.height,diag=Math.hypot(W,H);
  let fs=Math.max(W*.035,Math.min(W*.075,diag*1.1/Math.max(6,text.length)));
  x.save();x.translate(W/2,H/2);x.rotate(-Math.atan2(H,W));
  x.font=`700 ${fs}px "Instrument Sans",Arial,sans-serif`;x.textAlign='center';x.textBaseline='middle';
  x.fillStyle='rgba(110,110,110,.30)';x.strokeStyle='rgba(255,255,255,.35)';x.lineWidth=Math.max(1,fs/30);
  const tw=x.measureText(text).width+fs*2.5,gap=fs*3.2;
  for(let row=-Math.ceil(diag/gap/2),r=0;row<=Math.ceil(diag/gap/2);row++,r++){
    const off=(r%2)*tw/2;
    for(let xx=-diag/2-tw+off;xx<diag/2+tw;xx+=tw){x.strokeText(text,xx,row*gap);x.fillText(text,xx,row*gap)}}
  x.restore();
  return {jpg:await toBlob(c,.85),w:W,h:H};
}
function buildOut(){
  if(outJob)return outJob;
  const snap=pages.slice(),text=wmText();
  outJob=(async()=>{if(!text)return snap.map(p=>({jpg:p.jpg,w:p.w,h:p.h}));const o=[];for(const p of snap)o.push(await stamp(p,text));return o})();
  outJob.catch(()=>{outJob=null});
  return outJob;
}
function buildPdf(){
  if(pdfJob)return pdfJob;
  pdfJob=(async()=>{
    const snap=await buildOut();
    if(!window.jspdf)throw new Error('nolib');
    const {jsPDF}=window.jspdf;let doc=null;
    for(const p of snap){const land=p.w>p.h,pw=land?297:210,ph=land?210:297;
      if(!doc)doc=new jsPDF({orientation:land?'l':'p',unit:'mm',format:'a4',compress:true});else doc.addPage('a4',land?'l':'p');
      const s=Math.min(pw/p.w,ph/p.h),w=p.w*s,h=p.h*s,buf=new Uint8Array(await p.jpg.arrayBuffer());
      doc.addImage(buf,'JPEG',(pw-w)/2,(ph-h)/2,w,h,undefined,'FAST')}
    return doc.output('blob');
  })();
  pdfJob.catch(()=>{pdfJob=null});
  return pdfJob;
}
let wmT=0;
let wmURL=null;
$('wm').addEventListener('input',()=>{invalidate();clearTimeout(wmT);wmT=setTimeout(async()=>{buildPdf();
  const pv=$('wmPrev');if(!wmText()||!pages.length){pv.classList.add('hid');return}
  try{const o=await buildOut();if(wmURL)URL.revokeObjectURL(wmURL);wmURL=URL.createObjectURL(o[0].jpg);pv.src=wmURL;pv.classList.remove('hid')}catch(e){}},500)});
const canShareFiles=f=>{try{return !!(navigator.canShare&&navigator.canShare({files:f}))}catch(e){return false}};
function anchorSave(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000)}
function finished(kind){
  show('done');$('doneH').textContent='Fertig!';
  $('doneT').textContent=kind==='pdf'?'Das PDF ist fertig.':'Die Seiten sind bei den Fotos.';
}
async function saveFiles(files,kind){
  // 1. Handy: Teilen-Menü (dort „Bilder sichern“ bzw. „In Dateien sichern“)
  if(canShareFiles(files)){
    try{await navigator.share({files});finished(kind)}
    catch(e){if(e&&e.name==='AbortError')return;toast('Speichern hat nicht geklappt. Bitte nochmal tippen.')}
    return;
  }
  // 2. In Claude: Download-Funktion
  if(inFrame){
    if(!dl){toast('Speichern geht hier nicht. Öffne den Scanner im Browser.',4000);return}
    try{for(const f of files)await dl.save({filename:f.name,data:f});finished(kind)}
    catch(e){if(e&&e.code==='declined')return;toast(e&&e.code==='host_unavailable'?'Hier kann nicht gespeichert werden. Öffne den Scanner im Browser.':'Speichern hat nicht geklappt.',4000)}
    return;
  }
  // 3. Computer: normaler Download
  for(const f of files){anchorSave(f,f.name);await sleep(400)}
  finished(kind);
}
$('bPdf').onclick=async()=>{
  let blob;
  try{blob=await Promise.race([buildPdf(),sleep(15000).then(()=>{throw 0})])}
  catch(e){toast('PDF konnte nicht erstellt werden. Bitte nochmal tippen.');return}
  saveFiles([new File([blob],`Scan ${today()}.pdf`,{type:'application/pdf'})],'pdf');
};
$('bPics').onclick=async()=>{
  let out;
  try{out=await Promise.race([buildOut(),sleep(15000).then(()=>{throw 0})])}
  catch(e){toast('Bilder konnten nicht erstellt werden. Bitte nochmal tippen.');return}
  const files=out.map((p,i)=>new File([p.jpg],`Scan ${today()} Seite ${i+1}.jpg`,{type:'image/jpeg'}));
  saveFiles(files,'pics');
};
$('bNew').onclick=async()=>{$('wm').value='';$('wmPrev').classList.add('hid');for(const p of pages)URL.revokeObjectURL(p.url);pages=[];invalidate();await st('clear');updateHome();show('home')};
$('bBack').onclick=()=>openReview();

/* ---------- Start ---------- */
restore();
if(window.claude&&window.claude.use)window.claude.use('downloads').then(d=>{dl=d}).catch(()=>{});
}
