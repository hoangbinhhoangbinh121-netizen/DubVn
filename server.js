const express=require('express'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawn,execFile}=require('child_process');
const app=express(),PORT=process.env.PORT||3000;
const DB=path.join(__dirname,'data.json'),TMP=path.join(__dirname,'tmp'),VOICE=path.join(__dirname,'voices','default.mp3');
fs.mkdirSync(TMP,{recursive:true});
let db={users:[],sessions:{}};try{db=JSON.parse(fs.readFileSync(DB))}catch{}
const save=()=>fs.writeFileSync(DB,JSON.stringify(db,null,1));
const hash=(p,s)=>crypto.scryptSync(p,s,64).toString('hex');
const pub=u=>({id:u.id,username:u.username,role:u.role});
const pranks={},jobs={};
app.use(express.json());app.use(express.static(path.join(__dirname,'public')));

function auth(req,res,next){const t=(req.headers.authorization||'').slice(7)||req.query.t;
  const u=db.users.find(x=>x.id===db.sessions[t]);
  if(!u||u.banned)return res.status(401).json({error:'Chưa đăng nhập hoặc tài khoản bị khóa'});req.user=u;next()}
const adminOnly=(req,res,next)=>req.user.role==='admin'?next():res.status(403).json({error:'Chỉ admin'});
function session(u){const t=crypto.randomBytes(24).toString('hex');db.sessions[t]=u.id;save();return{token:t,...pub(u)}}

app.post('/api/register',(req,res)=>{const{username,password}=req.body||{};
  if(!/^\w{3,20}$/.test(username||'')||(password||'').length<6)return res.status(400).json({error:'Tên 3-20 ký tự (chữ/số/_), mật khẩu ≥ 6 ký tự'});
  if(db.users.some(u=>u.username.toLowerCase()===username.toLowerCase()))return res.status(400).json({error:'Tên đã tồn tại'});
  const salt=crypto.randomBytes(16).toString('hex');
  const u={id:crypto.randomUUID(),username,salt,hash:hash(password,salt),role:db.users.length?'member':'admin',banned:false,settings:{},created:Date.now()};
  db.users.push(u);res.json(session(u))});
app.post('/api/login',(req,res)=>{const{username,password}=req.body||{};
  const u=db.users.find(x=>x.username.toLowerCase()===String(username||'').toLowerCase());
  if(!u||!crypto.timingSafeEqual(Buffer.from(hash(String(password||''),u.salt)),Buffer.from(u.hash)))return res.status(400).json({error:'Sai tên hoặc mật khẩu'});
  if(u.banned)return res.status(403).json({error:'Tài khoản bị khóa'});res.json(session(u))});

app.get('/api/me',auth,(req,res)=>res.json({...pub(req.user),settings:req.user.settings}));
const SK=['apiKey','baseUrl','sttModel','chatModel','elevenKey','edgeVoice'];
app.post('/api/settings',auth,(req,res)=>{const s=req.user.settings;
  SK.forEach(k=>{if(k in req.body){if(k==='elevenKey'&&req.body[k]!==s[k])delete s.elevenVoice;s[k]=String(req.body[k]).trim()}});save();res.json({ok:1})});
app.get('/api/poll',auth,(req,res)=>{const p=pranks[req.user.id];delete pranks[req.user.id];res.json({prank:p||null})});

app.get('/api/admin/users',auth,adminOnly,(req,res)=>res.json(db.users.map(u=>({...pub(u),banned:u.banned,created:u.created}))));
app.post('/api/admin/command',auth,adminOnly,(req,res)=>{
  const[c,n]=String(req.body.cmd||'').trim().replace(/^\//,'').split(/\s+/);
  if(!['virus','ban','unban'].includes(c))return res.json({msg:'Lệnh: /virus <tên|all> · /ban <tên> · /unban <tên>'});
  const t=db.users.filter(u=>u.id!==req.user.id&&(c==='virus'||u.role!=='admin')&&(n==='all'?u.role!=='admin':u.username.toLowerCase()===(n||'').toLowerCase()));
  if(!t.length)return res.json({msg:'Không tìm thấy member phù hợp'});
  t.forEach(u=>{if(c==='virus')pranks[u.id]={from:req.user.username};else u.banned=c==='ban'});save();
  res.json({msg:`/${c} → ${t.map(u=>u.username).join(', ')}`})});

// ---------- Dịch video ----------
const sh=(c,a)=>new Promise((ok,no)=>{const p=spawn(c,a);let e='';p.stderr.on('data',d=>e=(e+d).slice(-400));
  p.on('error',x=>no(Error(`Chưa cài ${c}: ${x.message}`)));p.on('close',k=>k?no(Error(`${c} lỗi: ${e}`)):ok())});
const probe=f=>new Promise((ok,no)=>execFile('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',f],(e,o)=>e?no(e):ok(parseFloat(o))));
async function api(url,opt){const r=await fetch(url,opt),t=await r.text();if(!r.ok)throw Error(`API ${r.status}: ${t.slice(0,200)}`);return JSON.parse(t)}
const ts=s=>{const f=n=>String(n).padStart(2,'0'),h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return`${f(h)}:${f(m)}:${f(Math.floor(x))},${String(Math.round(x%1*1000)).padStart(3,'0')}`};

async function elevenVoice(u,key){const S=u.settings;if(S.elevenVoice)return S.elevenVoice;
  const fd=new FormData();fd.append('name','DubVN-'+u.username);fd.append('files',new Blob([fs.readFileSync(VOICE)],{type:'audio/mpeg'}),'default.mp3');
  const r=await api('https://api.elevenlabs.io/v1/voices/add',{method:'POST',headers:{'xi-api-key':key},body:fd});
  S.elevenVoice=r.voice_id;save();return r.voice_id}
async function tts(u,text,out){const S=u.settings,ek=S.elevenKey||process.env.ELEVEN_API_KEY;
  if(ek){const id=await elevenVoice(u,ek);
    const r=await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}?output_format=mp3_44100_128`,{method:'POST',headers:{'xi-api-key':ek,'Content-Type':'application/json'},body:JSON.stringify({text,model_id:'eleven_multilingual_v2'})});
    if(!r.ok)throw Error('ElevenLabs '+r.status+': '+(await r.text()).slice(0,150));fs.writeFileSync(out,Buffer.from(await r.arrayBuffer()))}
  else await sh('edge-tts',['--voice',S.edgeVoice||'vi-VN-HoaiMyNeural','--text',text,'--write-media',out])}

async function run(j,o,u){const S=u.settings,key=S.apiKey||process.env.API_KEY;
  if(!key)throw Error('Chưa nhập API Key trong tab Cài đặt');
  const base=(S.baseUrl||process.env.API_BASE||'https://api.openai.com/v1').replace(/\/$/,''),H={Authorization:'Bearer '+key};
  const step=(pct,msg)=>{j.pct=pct;j.msg=msg;j.status='running'},d=j.dir,inp=path.join(d,'in.mp4'),aud=path.join(d,'a.mp3');
  step(5,'Tách âm thanh...');await sh('ffmpeg',['-y','-i',inp,'-vn','-ac','1','-ar','16000','-b:a','48k',aud]);
  step(12,'Nhận dạng giọng nói (Whisper)...');
  const fd=new FormData();fd.append('file',new Blob([fs.readFileSync(aud)]),'a.mp3');fd.append('model',S.sttModel||'whisper-1');fd.append('response_format','verbose_json');
  const tr=await api(base+'/audio/transcriptions',{method:'POST',headers:H,body:fd});
  const segs=(tr.segments||[]).map(s=>({s:s.start,e:s.end,t:s.text.trim()})).filter(s=>s.t);
  if(!segs.length)throw Error('Không nhận ra lời nói trong video');
  for(let i=0;i<segs.length;i+=40){step(20+25*i/segs.length,'AI dịch & khớp thời lượng...');const b=segs.slice(i,i+40);
    const input=b.map((s,k)=>({id:k,text:s.t,max_chars:Math.max(8,Math.round((s.e-s.s)*14))}));
    const c=await api(base+'/chat/completions',{method:'POST',headers:{...H,'Content-Type':'application/json'},body:JSON.stringify({model:S.chatModel||'gpt-4o-mini',temperature:0.3,messages:[
      {role:'system',content:`Bạn là dịch giả phụ đề. Dịch từng câu sang ${o.lang}, tự nhiên, ngắn gọn, KHÔNG vượt max_chars để khớp thời lượng nói. Chỉ trả về JSON mảng chuỗi, đúng số lượng và thứ tự, không giải thích.`},
      {role:'user',content:JSON.stringify(input)}]})});
    const out=JSON.parse(c.choices[0].message.content.replace(/```json|```/g,'').trim());b.forEach((s,k)=>s.v=String(out[k]??s.t))}
  const srt=segs.map((s,i)=>`${i+1}\n${ts(s.s)} --> ${ts(s.e)}\n${s.v}\n`).join('\n');fs.writeFileSync(path.join(d,'out.srt'),srt);
  const P=Math.min(1.8,Math.max(0.8,+o.pitch||1.3));
  for(let i=0;i<segs.length;i++){const s=segs[i];step(45+40*i/segs.length,`Tạo giọng đọc ${i+1}/${segs.length}...`);
    const raw=path.join(d,`r${i}.mp3`),wav=path.join(d,`s${i}.wav`);await tts(u,s.v,raw);
    const slot=(segs[i+1]?segs[i+1].s:s.e+3)-s.s,fit=Math.min(1.6,Math.max(1,(await probe(raw))/slot));
    await sh('ffmpeg',['-y','-i',raw,'-af',`aresample=48000,asetrate=${Math.round(48000*P)},aresample=48000,atempo=${(fit/P).toFixed(4)}`,wav]);s.w=wav}
  step(88,'Ghép âm thanh & xuất video...');
  const args=['-y','-i',inp];segs.forEach(s=>args.push('-i',s.w));args.push('-i',path.join(d,'out.srt'));
  let fc=segs.map((s,i)=>{const ms=Math.round(s.s*1000);return`[${i+1}:a]adelay=${ms}|${ms}[d${i}]`}).join(';');
  fc+=`;${segs.map((_,i)=>`[d${i}]`).join('')}amix=inputs=${segs.length}:normalize=0:dropout_transition=0[v]`;
  fc+=+o.bg>0?`;[0:a]volume=${+o.bg}[b];[v][b]amix=inputs=2:normalize=0:duration=longest[m]`:';[v]anull[m]';
  args.push('-filter_complex',fc,'-map','0:v','-map','[m]','-map',`${segs.length+1}:0`,'-c:v','copy','-c:a','aac','-b:a','192k','-c:s','mov_text','-metadata:s:s:0','language=vie',path.join(d,'out.mp4'));
  await sh('ffmpeg',args);j.status='done';j.pct=100;j.msg='Xong!'}

app.post('/api/jobs',auth,(req,res)=>{const id=crypto.randomBytes(6).toString('hex'),dir=path.join(TMP,id);fs.mkdirSync(dir);
  const ws=fs.createWriteStream(path.join(dir,'in.mp4'));req.pipe(ws);
  ws.on('finish',()=>{const j=jobs[id]={uid:req.user.id,dir,status:'queued',pct:0,msg:'Đã tải lên'};
    run(j,{lang:req.query.lang||'tiếng Việt',pitch:req.query.pitch,bg:req.query.bg},req.user).catch(e=>{j.status='error';j.msg=e.message});
    setTimeout(()=>fs.rm(dir,{recursive:true,force:true},()=>{}),3600e3);res.json({id})})});
app.get('/api/jobs/:id',auth,(req,res)=>{const j=jobs[req.params.id];if(!j||j.uid!==req.user.id)return res.sendStatus(404);res.json({status:j.status,pct:Math.round(j.pct),msg:j.msg})});
app.get('/api/jobs/:id/:f',auth,(req,res)=>{const j=jobs[req.params.id],f={video:'out.mp4',srt:'out.srt'}[req.params.f];
  if(!j||j.uid!==req.user.id||!f||j.status!=='done')return res.sendStatus(404);res.sendFile(path.join(j.dir,f))});
app.listen(PORT,()=>console.log('DubVN chạy tại http://localhost:'+PORT));
