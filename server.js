const express=require('express'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawn,execFile}=require('child_process');
const app=express(),PORT=process.env.PORT||3000;
const DB=path.join(process.env.DATA_DIR||__dirname,'data.json'),TMP=path.join(__dirname,'tmp'),VOICE=path.join(__dirname,'voices','default.mp3');
const DATA=process.env.DATA_DIR||__dirname;
fs.mkdirSync(TMP,{recursive:true});fs.mkdirSync(path.join(DATA,'voices'),{recursive:true});
let db={users:[],sessions:{}};try{db=JSON.parse(fs.readFileSync(DB))}catch{}
const save=()=>fs.writeFileSync(DB,JSON.stringify(db,null,1));
const hash=(p,s)=>crypto.scryptSync(p,s,64).toString('hex');
const pub=u=>({id:u.id,username:u.username,role:u.role});
const pranks={},jobs={};

// ── Coin config ───────────────────────────────────────────────────────────────
const VOICE_PRICES={edge:0,clone_upload:50,clone_use:5,job_free:0,job_eleven:10};
const COIN_PACKAGES=[{id:'p100',coins:100,price:'5.000đ',desc:'Starter'},{id:'p300',coins:300,price:'12.000đ',desc:'Standard'},{id:'p1000',coins:1000,price:'35.000đ',desc:'Pro'}];
const DEFAULT_COINS=100;

app.use(express.json({limit:'50mb'}));
app.use(express.static(path.join(__dirname,'public')));

function auth(req,res,next){const t=(req.headers.authorization||'').slice(7)||req.query.t;
  const u=db.users.find(x=>x.id===db.sessions[t]);
  if(!u||u.banned)return res.status(401).json({error:'Chưa đăng nhập hoặc tài khoản bị khóa'});req.user=u;next()}
const adminOnly=(req,res,next)=>req.user.role==='admin'?next():res.status(403).json({error:'Chỉ admin'});
function session(u){const t=crypto.randomBytes(24).toString('hex');db.sessions[t]=u.id;save();return{token:t,...pub(u)}}

app.post('/api/register',(req,res)=>{const{username,password}=req.body||{};
  if(!/^\w{3,20}$/.test(username||'')||(password||'').length<6)return res.status(400).json({error:'Tên 3-20 ký tự, mật khẩu ≥6'});
  if(db.users.some(u=>u.username.toLowerCase()===username.toLowerCase()))return res.status(400).json({error:'Tên đã tồn tại'});
  const salt=crypto.randomBytes(16).toString('hex'),isFirst=db.users.length===0;
  const u={id:crypto.randomUUID(),username,salt,hash:hash(password,salt),role:isFirst?'admin':'member',banned:false,
    settings:{},created:Date.now(),coins:isFirst?999999:DEFAULT_COINS,coinHistory:[]};
  db.users.push(u);res.json(session(u))});
app.post('/api/login',(req,res)=>{const{username,password}=req.body||{};
  const u=db.users.find(x=>x.username.toLowerCase()===String(username||'').toLowerCase());
  if(!u||!crypto.timingSafeEqual(Buffer.from(hash(String(password||''),u.salt)),Buffer.from(u.hash)))return res.status(400).json({error:'Sai tên hoặc mật khẩu'});
  if(u.banned)return res.status(403).json({error:'Bị khóa'});res.json(session(u))});

app.get('/api/me',auth,(req,res)=>{const u=req.user;
  res.json({...pub(u),settings:u.settings,
    customVoice:fs.existsSync(path.join(DATA,'voices',u.id+'.mp3')),
    coins:u.coins||0,coinHistory:(u.coinHistory||[]).slice(-20)})});

const SK=['noPrank','elevenKey','geminiKey','geminiModel','translator','localModel','apiKey','baseUrl','sttModel','chatModel','edgeVoice','ttsEngine'];
app.post('/api/settings',auth,(req,res)=>{const s=req.user.settings;
  SK.forEach(k=>{if(k in req.body){if(k==='elevenKey'&&req.body[k]!==s[k])delete s.elevenVoice;s[k]=String(req.body[k]).trim()}});save();res.json({ok:1})});

// ── Poll ──────────────────────────────────────────────────────────────────────
const seen={},last={};db.auto=db.auto||{on:false,min:10,type:'ghost'};
app.get('/api/poll',auth,(req,res)=>{seen[req.user.id]=Date.now();
  const p=req.user.settings.noPrank==='1'?null:pranks[req.user.id];delete pranks[req.user.id];res.json({prank:p||null})});

// ── Coins ─────────────────────────────────────────────────────────────────────
function addCoins(u,amount,reason){u.coins=(u.coins||0)+amount;(u.coinHistory=u.coinHistory||[]).push({t:Date.now(),d:amount,r:reason,b:u.coins});save();return u.coins}
function spendCoins(u,amount,reason){if((u.coins||0)<amount)throw Error(`Không đủ xu (cần ${amount}, có ${u.coins||0})`);return addCoins(u,-amount,reason)}
app.get('/api/coins',auth,(req,res)=>res.json({coins:req.user.coins||0,history:(req.user.coinHistory||[]).slice(-30).reverse(),packages:COIN_PACKAGES,prices:VOICE_PRICES}));
app.post('/api/admin/coins',auth,adminOnly,(req,res)=>{const{username,amount,reason}=req.body||{};
  const u=db.users.find(x=>x.username.toLowerCase()===(username||'').toLowerCase());
  if(!u)return res.status(404).json({error:'Không tìm thấy user'});
  if(!Number.isInteger(amount)||amount===0)return res.status(400).json({error:'amount phải là số nguyên khác 0'});
  res.json({ok:1,username:u.username,coins:addCoins(u,amount,reason||`Admin: ${amount>0?'+':''}${amount}`)})});
app.get('/api/admin/users',auth,adminOnly,(req,res)=>res.json(db.users.map(u=>({...pub(u),banned:u.banned,created:u.created,coins:u.coins||0}))));

// ── Admin command ─────────────────────────────────────────────────────────────
const PT=['virus','ransom','bsod','hacker','lock','ghost','pixels','crt','glitch','rainbow','matrix2','deepfry'];
const HELP='/prank <loại> <tên|all> · /test <loại> · /pixels <size> <tên|all> · /pixel-all <effect> · /auto on [min] [loại] · /auto off · /ban · /unban · /coins <tên> <±n>';
app.post('/api/admin/command',auth,adminOnly,(req,res)=>{
  const a=String(req.body.cmd||'').trim().replace(/^\//,'').split(/\s+/),c=(a[0]||'').toLowerCase();
  if(c==='test'){const type=PT.includes(a[1])?a[1]:(a[1]==='random'?PT[Math.random()*PT.length|0]:'virus');
    pranks[req.user.id]={from:req.user.username+'(TEST)',type,size:parseInt(a[2])||16};return res.json({msg:`/test ${type} → gửi cho chính bạn`})}
  if(c==='auto'){if(a[1]==='off')db.auto.on=false;
    else if(a[1]==='on'){db.auto.on=true;db.auto.min=Math.max(1,+a[2]||10);const ty=(a[3]||'ghost').toLowerCase();db.auto.type=PT.includes(ty)||ty==='random'?ty:'ghost'}
    save();return res.json({msg:db.auto.on?`Auto BẬT: ~${db.auto.min} phút/lần, loại ${db.auto.type}`:'Auto TẮT'})}
  if(c==='coins'){const target=db.users.find(x=>x.username.toLowerCase()===(a[1]||'').toLowerCase()),amt=parseInt(a[2]);
    if(!target||isNaN(amt))return res.json({msg:'Dùng: /coins <tên> <±số>'});
    return res.json({msg:`${target.username}: ${amt>0?'+':''}${amt} → còn ${addCoins(target,amt,a.slice(3).join(' ')||`Admin`)} xu`})}
  if(c==='pixels'){const size=parseInt(a[1])||16,n=a[2];if(!n)return res.json({msg:'Dùng: /pixels <size> <tên|all>'});
    let t=db.users.filter(u=>u.id!==req.user.id&&(n==='all'?u.role!=='admin':u.username.toLowerCase()===n.toLowerCase()));
    const skip=t.filter(u=>u.settings.noPrank==='1');t=t.filter(u=>!skip.includes(u));
    t.forEach(u=>{pranks[u.id]={from:req.user.username,type:'pixels',size};last[u.id]=Date.now()});
    return res.json({msg:`/pixels ${size}px → ${t.map(u=>u.username).join(', ')||'(không ai)'}${skip.length?` · bỏ qua: ${skip.map(u=>u.username).join(', ')}`:'`'}`})}
  if(c==='pixel-all'){const effect=(a[1]||'pixels').toLowerCase();
    if(!PT.includes(effect))return res.json({msg:'Effect: '+PT.join(', ')});
    let t=db.users.filter(u=>u.id!==req.user.id&&u.role!=='admin'&&!u.settings.noPrank);
    t.forEach(u=>{pranks[u.id]={from:req.user.username,type:effect,size:parseInt(a[2])||16};last[u.id]=Date.now()});
    return res.json({msg:`/pixel-all ${effect} → ${t.length} người`})}
  let type='virus',n=a[1];
  if(c==='prank'){type=(a[1]||'').toLowerCase();n=a[2];if(type!=='random'&&!PT.includes(type))return res.json({msg:HELP})}
  else if(!['virus','ban','unban'].includes(c))return res.json({msg:HELP});
  const pr=c==='prank'||c==='virus';
  let t=db.users.filter(u=>u.id!==req.user.id&&(pr||u.role!=='admin')&&(n==='all'?u.role!=='admin':u.username.toLowerCase()===(n||'').toLowerCase()));
  if(!t.length)return res.json({msg:'Không tìm thấy member phù hợp'});
  const skip=pr?t.filter(u=>u.settings.noPrank==='1'):[];t=t.filter(u=>!skip.includes(u));
  t.forEach(u=>{if(pr){pranks[u.id]={from:req.user.username,type};last[u.id]=Date.now()}else u.banned=c==='ban'});save();
  res.json({msg:`/${c} ${pr?type:''} → ${t.map(u=>u.username).join(', ')||'(không ai)'}${skip.length?` · bỏ qua: ${skip.map(u=>u.username).join(', ')}`:'`'}`})});

setInterval(()=>{const a=db.auto;if(!a.on)return;const now=Date.now();
  db.users.forEach(u=>{if(u.role==='admin'||u.settings.noPrank==='1'||now-(seen[u.id]||0)>15e3||pranks[u.id]||now-(last[u.id]||0)<a.min*60e3)return;
    if(Math.random()<1/(a.min*2)){pranks[u.id]={from:'Admin (tự động)',type:a.type};last[u.id]=now}})},30e3);

// ── TTS engine ────────────────────────────────────────────────────────────────
const sh=(c,a,opt={})=>new Promise((ok,no)=>{const p=spawn(c,a,opt);let e='';p.stderr.on('data',d=>e=(e+d).slice(-600));
  p.on('error',x=>no(Error(`Chưa cài ${c}: ${x.message}`)));p.on('close',k=>k?no(Error(`${c} lỗi: ${e.slice(-200)}`)):ok())});
const probe=f=>new Promise((ok,no)=>execFile('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',f],(e,o)=>e?no(e):ok(parseFloat(o))));
async function pool(n,items,fn){let k=0;await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(k<items.length)await fn(items[k++])}))}
async function apiFetch(url,opt){const r=await fetch(url,opt),t=await r.text();if(!r.ok)throw Error(`API ${r.status}: ${t.slice(0,200)}`);return JSON.parse(t)}
const ts=s=>{const f=n=>String(n).padStart(2,'0'),h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return`${f(h)}:${f(m)}:${f(Math.floor(x))},${String(Math.round(x%1*1000)).padStart(3,'0')}`};

const LANG={vi:'tiếng Việt',en:'English',zh:'中文',ja:'日本語',ko:'한국어',th:'ไทย',fr:'Français',es:'Español'};
const VOICES={vi:'vi-VN-HoaiMyNeural',en:'en-US-JennyNeural',zh:'zh-CN-XiaoxiaoNeural',ja:'ja-JP-NanamiNeural',ko:'ko-KR-SunHiNeural',th:'th-TH-PremwadeeNeural',fr:'fr-FR-DeniseNeural',es:'es-ES-ElviraNeural'};

async function gtx(text,code){const GT={zh:'zh-CN'};
  const r=await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl='+(GT[code]||code)+'&dt=t&q='+encodeURIComponent(text));
  if(!r.ok)throw Error('Google Translate lỗi '+r.status);const d=await r.json();return d[0].map(x=>x[0]).join('')}
async function gemini(S,key,input,sys){const m=S.geminiModel||'gemini-flash-latest';
  const r=await apiFetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify({systemInstruction:{parts:[{text:sys}]},contents:[{role:'user',parts:[{text:JSON.stringify(input)}]}],generationConfig:{temperature:0.3,responseMimeType:'application/json'}})});
  return JSON.parse(r.candidates[0].content.parts[0].text.replace(/```json|```/g,'').trim())}
const localSTT=(f,model)=>new Promise((ok,no)=>execFile('python3',[path.join(__dirname,'stt.py'),f,model],{maxBuffer:50e6,timeout:3600e3},(e,o,er)=>e?no(Error('STT lỗi: '+String(er||e.message).slice(-200))):ok(JSON.parse(o.trim().split('\n').pop()))));

// Local TTS via tts_local.py (XTTS v2 → edge-tts → espeak fallback)
const sample=u=>{const f=path.join(DATA,'voices',u.id+'.wav');if(fs.existsSync(f))return f;const m=path.join(DATA,'voices',u.id+'.mp3');return fs.existsSync(m)?m:VOICE};
async function localTTS(u,text,out,lang){
  return new Promise((ok,no)=>{
    const args=[path.join(__dirname,'tts_local.py'),text,out,sample(u),lang];
    execFile('python3',args,{timeout:120000,maxBuffer:5e6},(e,stdout,stderr)=>{
      if(e)no(Error('TTS local lỗi: '+String(stderr||e.message).slice(-300)));else ok()})});}

const sample_mp3=u=>{const f=path.join(DATA,'voices',u.id+'.mp3');return fs.existsSync(f)?f:VOICE};
async function dropVoice(S,ek){if(S.elevenVoice){await fetch('https://api.elevenlabs.io/v1/voices/'+S.elevenVoice,{method:'DELETE',headers:{'xi-api-key':ek}}).catch(()=>{});delete S.elevenVoice;save()}}
async function elevenVoice(u,key){const S=u.settings;if(S.elevenVoice)return S.elevenVoice;
  const fd=new FormData();fd.append('name','DubVN-'+u.username);fd.append('files',new Blob([fs.readFileSync(sample_mp3(u))],{type:'audio/mpeg'}),'default.mp3');
  const r=await apiFetch('https://api.elevenlabs.io/v1/voices/add',{method:'POST',headers:{'xi-api-key':key},body:fd});S.elevenVoice=r.voice_id;save();return r.voice_id}

async function tts(u,text,out,code){
  const S=u.settings,ek=S.elevenKey||process.env.ELEVEN_API_KEY;
  const engine=S.ttsEngine||'auto';
  // ElevenLabs — nếu có key và engine không force local
  if(ek&&engine!=='local'){
    const id=await elevenVoice(u,ek);
    const r=await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}?output_format=mp3_44100_128`,{method:'POST',headers:{'xi-api-key':ek,'Content-Type':'application/json'},body:JSON.stringify({text,model_id:'eleven_multilingual_v2'})});
    if(!r.ok)throw Error('ElevenLabs '+r.status+': '+(await r.text()).slice(0,150));fs.writeFileSync(out,Buffer.from(await r.arrayBuffer()));return}
  // Local XTTS v2 / edge-tts / espeak — không cần key
  if(engine==='edge'||(!ek&&engine!=='xtts')){
    await sh('edge-tts',['--voice',(code==='vi'&&S.edgeVoice)||VOICES[code]||VOICES.vi,'--text',text,'--write-media',out]);return}
  // XTTS v2 (best local quality)
  await localTTS(u,text,out,code);}

// ── Voice clone upload ────────────────────────────────────────────────────────
app.post('/api/voice',auth,(req,res)=>{const S=req.user.settings,ek=S.elevenKey||process.env.ELEVEN_API_KEY;
  if(req.query.consent!=='1')return res.status(400).json({error:'Cần xác nhận quyền dùng giọng'});
  // Với XTTS local không cần key — không tốn coin
  const needCoins=!!ek&&(req.user.coins||0)<VOICE_PRICES.clone_upload&&req.user.role!=='admin';
  if(needCoins)return res.status(402).json({error:`Cần ${VOICE_PRICES.clone_upload} xu (có ${req.user.coins||0})`});
  // Lưu cả mp3 và wav
  const ext=req.headers['x-file-ext']||'mp3';
  const f=path.join(DATA,'voices',req.user.id+'.'+ext),ws=fs.createWriteStream(f);req.pipe(ws);
  ws.on('finish',async()=>{try{
    if(fs.statSync(f).size>50e6)throw Error('File quá lớn (>50MB)');
    // Convert to wav for XTTS if not already
    const wavPath=path.join(DATA,'voices',req.user.id+'.wav');
    if(ext!=='wav'){await sh('ffmpeg',['-y','-i',f,'-ar','22050','-ac','1','-f','wav',wavPath])}
    if(ek){await dropVoice(S,ek);await elevenVoice(req.user,ek);if(req.user.role!=='admin')spendCoins(req.user,VOICE_PRICES.clone_upload,'Clone giọng ElevenLabs')}
    res.json({ok:1,engine:ek?'elevenlabs':'local_xtts',coins:req.user.coins||0})}
    catch(e){fs.rm(f,()=>{});res.status(500).json({error:e.message})}})});
app.delete('/api/voice',auth,async(req,res)=>{const S=req.user.settings,ek=S.elevenKey||process.env.ELEVEN_API_KEY;
  ['mp3','wav'].forEach(ext=>fs.rm(path.join(DATA,'voices',req.user.id+'.'+ext),()=>{}));
  if(ek)await dropVoice(S,ek);else{delete S.elevenVoice;save()}res.json({ok:1})});

// ── Vocal prep (tách giọng từ nhạc) ─────────────────────────────────────────
app.post('/api/vocal-prep',auth,(req,res)=>{
  const id=crypto.randomBytes(6).toString('hex'),dir=path.join(TMP,'vp_'+id);fs.mkdirSync(dir);
  const inp=path.join(dir,'in.mp3'),ws=fs.createWriteStream(inp);req.pipe(ws);
  ws.on('finish',async()=>{try{
    let vocalPath=path.join(dir,'vocals.wav');let usedDemucs=false;
    try{await new Promise((ok,no)=>{const p=spawn('python3',['-m','demucs','--two-stems','vocals','-n','htdemucs','-o',dir,inp]);p.on('error',no);p.on('close',k=>k?no(Error('demucs fail')):ok())});
      const found=fs.readdirSync(dir,{recursive:true,withFileTypes:false}).find(f=>String(f).endsWith('vocals.wav'));
      if(found){vocalPath=path.join(dir,found);usedDemucs=true}}catch{
      await sh('ffmpeg',['-y','-i',inp,'-af','pan=stereo|c0=c0+c1|c1=c0-c1,highpass=f=100,aresample=44100',vocalPath])}
    const outPath=path.join(dir,'vocal_clean.wav');
    await sh('ffmpeg',['-y','-i',vocalPath,'-af','loudnorm=I=-20:TP=-2:LRA=7,highpass=f=80','-ac','1','-ar','44100',outPath]);
    res.setHeader('Content-Type','audio/wav');res.setHeader('Content-Disposition','attachment; filename="vocal_clean.wav"');
    fs.createReadStream(outPath).pipe(res);}
  catch(e){res.status(500).json({error:'Lỗi xử lý: '+e.message})}
  finally{setTimeout(()=>fs.rm(dir,{recursive:true,force:true},()=>{}),60e3)}})});

// ── Text overlay API ──────────────────────────────────────────────────────────
// Nhận job id + text layers JSON → burn vào video bằng ffmpeg drawtext
app.post('/api/jobs/:id/burn-text',auth,async(req,res)=>{
  const j=jobs[req.params.id];
  if(!j||j.uid!==req.user.id||j.status!=='done')return res.status(404).json({error:'Job không tồn tại hoặc chưa xong'});
  const layers=req.body.layers||[];
  if(!layers.length)return res.status(400).json({error:'Không có text layers'});
  const inp=path.join(j.dir,'out.mp4'),burnOut=path.join(j.dir,'burned.mp4');
  try{
    // Build ffmpeg drawtext filter chain
    // Each layer: {text, font, size, color, opacity, x, y, blur, shadow, stroke, strokeColor, bold, italic, align, startSec, endSec}
    // Download fonts to tmp/fonts/
    const fontsDir=path.join(TMP,'fonts');fs.mkdirSync(fontsDir,{recursive:true});
    // Build filter
    const filters=layers.map((l,i)=>{
      const esc=s=>String(s).replace(/[\\']/g,"'\\\\''").replace(/:/g,'\\:');
      const color=l.color||'white';
      const size=Math.max(8,Math.min(300,parseInt(l.size)||36));
      const x=l.align==='center'?`(w-text_w)/2`:l.align==='right'?`w-text_w-${parseInt(l.x)||20}`:String(parseInt(l.x)||20);
      const y=String(parseInt(l.y)||50);
      const alpha=Math.min(1,Math.max(0,parseFloat(l.opacity)||1));
      const fontFile=path.join(fontsDir,sanitizeFontName(l.font||'DejaVu Sans')+'.ttf');
      // ffmpeg drawtext — font file is best, fallback to fontname
      const fontArg=fs.existsSync(fontFile)?`fontfile=${fontFile}:`:`font='${esc(l.font||'DejaVu Sans')}':`;
      let filter=`drawtext=${fontArg}text='${esc(l.text)}':fontsize=${size}:fontcolor=${color}@${alpha.toFixed(2)}:x=${x}:y=${y}`;
      if(l.shadow){filter+=`:shadowx=2:shadowy=2:shadowcolor=black@0.6`}
      if(l.stroke&&l.strokeColor){filter+=`:borderw=${parseInt(l.stroke)||2}:bordercolor=${esc(l.strokeColor)}`}
      if(l.startSec!=null&&l.endSec!=null){filter+=`:enable='between(t,${parseFloat(l.startSec)},${parseFloat(l.endSec)})'`}
      return filter});
    const vf=filters.join(',');
    await sh('ffmpeg',['-y','-i',inp,'-vf',vf,'-c:a','copy','-c:v','libx264','-preset','fast','-crf','18',burnOut]);
    res.json({ok:1,url:`/api/jobs/${req.params.id}/burned?t=`});
  }catch(e){res.status(500).json({error:'Burn lỗi: '+e.message});}});
app.get('/api/jobs/:id/burned',auth,(req,res)=>{const j=jobs[req.params.id];
  if(!j||j.uid!==req.user.id)return res.sendStatus(404);
  const f=path.join(j.dir,'burned.mp4');if(!fs.existsSync(f))return res.sendStatus(404);
  res.sendFile(f)});
function sanitizeFontName(n){return n.replace(/[^a-zA-Z0-9_ -]/g,'').trim().replace(/\s+/g,'_')||'Default'}

// Download Google Font TTF to cache
const fontCache={};
app.post('/api/font-cache',auth,async(req,res)=>{const{family}=req.body||{};
  if(!family)return res.status(400).json({error:'family required'});
  const safe=sanitizeFontName(family);const dest=path.join(TMP,'fonts',safe+'.ttf');
  if(fs.existsSync(dest)){fontCache[family]=dest;return res.json({ok:1,cached:true})}
  // Fetch Google Fonts CSS to get TTF URL
  try{const css=await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;700`).then(r=>r.text());
    const urlMatch=css.match(/url\(([^)]+\.ttf)\)/i)||css.match(/url\(([^)]+\.woff2)\)/i);
    if(!urlMatch)throw Error('Font URL not found');
    const fontUrl=urlMatch[1].replace(/'/g,'');
    const buf=await fetch(fontUrl,{headers:{'User-Agent':'Mozilla/5.0'}}).then(r=>r.arrayBuffer());
    fs.mkdirSync(path.join(TMP,'fonts'),{recursive:true});fs.writeFileSync(dest,Buffer.from(buf));
    fontCache[family]=dest;res.json({ok:1,cached:false})}
  catch(e){res.json({ok:0,error:e.message,note:'Font cache thất bại, ffmpeg sẽ dùng font mặc định'})}});

// ── Main dub pipeline ─────────────────────────────────────────────────────────
async function run(j,o,u){const S=u.settings,key=S.apiKey||process.env.API_KEY;
  const base=(S.baseUrl||process.env.API_BASE||'https://api.openai.com/v1').replace(/\/$/,''),H={Authorization:'Bearer '+key};
  const ek=S.elevenKey||process.env.ELEVEN_API_KEY;
  const coinCost=ek?VOICE_PRICES.job_eleven:VOICE_PRICES.job_free;
  if(coinCost>0&&u.role!=='admin')spendCoins(u,coinCost,'Dịch video (ElevenLabs)');
  const step=(pct,msg)=>{j.pct=pct;j.msg=msg;j.status='running';const st=pct<12?1:pct<20?2:pct<45?3:pct<88?4:5;if(st!==j.stage){j.stage=st;j.st0=Date.now();j.done=0;j.total=0}};
  const d=j.dir,inp=path.join(d,'in.mp4'),aud=path.join(d,'a.mp3');
  step(5,'Tách âm thanh...');await sh('ffmpeg',['-y','-i',inp,'-vn','-ac','1','-ar','16000','-b:a','48k',aud]);
  step(12,key?'Nhận dạng (Whisper API)...':'Nhận dạng miễn phí...');let segs;
  if(key){const fd=new FormData();fd.append('file',new Blob([fs.readFileSync(aud)]),'a.mp3');fd.append('model',S.sttModel||'whisper-1');fd.append('response_format','verbose_json');
    const tr=await apiFetch(base+'/audio/transcriptions',{method:'POST',headers:H,body:fd});
    segs=(tr.segments||[]).map(s=>({s:s.start,e:s.end,t:s.text.trim()})).filter(s=>s.t)}
  else segs=(await localSTT(aud,S.localModel||'tiny')).filter(s=>s.t);
  if(!segs.length)throw Error('Không nhận ra lời nói trong video');
  const gk=S.geminiKey||process.env.GEMINI_API_KEY,mode=S.translator&&S.translator!=='auto'?S.translator:(gk?'gemini':key?'openai':'free');
  if(mode==='gemini'&&!gk)throw Error('Chưa nhập Gemini Key');if(mode==='openai'&&!key)throw Error('Chưa nhập API Key');
  const SYS=`Dịch từng câu sang ${LANG[o.code]||o.code}, tự nhiên, ngắn gọn. Chỉ trả JSON mảng chuỗi, đúng số lượng.`;
  const batches=[];for(let i=0;i<segs.length;i+=40)batches.push(segs.slice(i,i+40));
  step(20,`Dịch (${mode})...`);j.total=segs.length;j.done=0;
  await pool(mode==='free'?1:3,batches,async b=>{
    if(mode==='free')await pool(5,b,async s=>{s.v=await gtx(s.t,o.code)});
    else{const input=b.map((s,k)=>({id:k,text:s.t,max_chars:Math.max(8,Math.round((s.e-s.s)*14))}));let out;
      if(mode==='gemini')out=await gemini(S,gk,input,SYS);
      else{const c=await apiFetch(base+'/chat/completions',{method:'POST',headers:{...H,'Content-Type':'application/json'},body:JSON.stringify({model:S.chatModel||'gpt-4o-mini',temperature:0.3,messages:[{role:'system',content:SYS},{role:'user',content:JSON.stringify(input)}]})});
        out=JSON.parse(c.choices[0].message.content.replace(/```json|```/g,'').trim())}
      b.forEach((s,k)=>s.v=String(out[k]??s.t))}
    j.done+=b.length;step(20+24*j.done/segs.length,`Dịch ${j.done}/${segs.length}...`)});
  const srt=segs.map((s,i)=>`${i+1}\n${ts(s.s)} --> ${ts(s.e)}\n${s.v}\n`).join('\n');fs.writeFileSync(path.join(d,'out.srt'),srt);
  const P=Math.min(1.8,Math.max(0.8,+o.pitch||1.3));
  if(ek)await elevenVoice(u,ek);
  step(45,'Tạo giọng đọc...');j.total=segs.length;j.done=0;let nd=0;
  await pool(ek?2:3,segs.map((_,i)=>i),async i=>{const s=segs[i],raw=path.join(d,`r${i}.mp3`),wav=path.join(d,`s${i}.wav`);
    await tts(u,s.v,raw,o.code);
    const slot=(segs[i+1]?segs[i+1].s:s.e+3)-s.s,fit=Math.min(1.6,Math.max(1,(await probe(raw))/slot));
    await sh('ffmpeg',['-y','-i',raw,'-af',`aresample=48000,asetrate=${Math.round(48000*P)},aresample=48000,atempo=${(fit/P).toFixed(4)}`,wav]);s.w=wav;
    j.done=++nd;step(45+40*nd/segs.length,`Giọng đọc ${nd}/${segs.length}...`)});
  step(88,'Ghép video...');
  const args=['-y','-i',inp];segs.forEach(s=>args.push('-i',s.w));args.push('-i',path.join(d,'out.srt'));
  let fc=segs.map((s,i)=>{const ms=Math.round(s.s*1000);return`[${i+1}:a]adelay=${ms}|${ms}[d${i}]`}).join(';');
  fc+=`;${segs.map((_,i)=>`[d${i}]`).join('')}amix=inputs=${segs.length}:normalize=0:dropout_transition=0[v]`;
  fc+=+o.bg>0?`;[0:a]volume=${+o.bg}[b];[v][b]amix=inputs=2:normalize=0:duration=longest[m]`:';[v]anull[m]';
  args.push('-filter_complex',fc,'-map','0:v','-map','[m]','-map',`${segs.length+1}:0`,'-c:v','copy','-c:a','aac','-b:a','192k','-c:s','mov_text','-metadata:s:s:0','language=vie',path.join(d,'out.mp4'));
  await sh('ffmpeg',args);j.status='done';j.pct=100;j.msg='Xong!';j.segs=segs}

app.post('/api/jobs',auth,(req,res)=>{const id=crypto.randomBytes(6).toString('hex'),dir=path.join(TMP,id);fs.mkdirSync(dir);
  const ws=fs.createWriteStream(path.join(dir,'in.mp4'));req.pipe(ws);
  ws.on('finish',()=>{const j=jobs[id]={uid:req.user.id,dir,status:'queued',pct:0,msg:'Đã tải lên',t0:Date.now(),stage:0};
    run(j,{code:LANG[req.query.lang]?req.query.lang:'vi',pitch:req.query.pitch,bg:req.query.bg},req.user).catch(e=>{j.status='error';j.msg=e.message});
    setTimeout(()=>fs.rm(dir,{recursive:true,force:true},()=>{}),3600e3);res.json({id})})});
app.get('/api/jobs/:id',auth,(req,res)=>{const j=jobs[req.params.id];if(!j||j.uid!==req.user.id)return res.sendStatus(404);
  res.json({status:j.status,pct:Math.round(j.pct),msg:j.msg,stage:j.stage,done:j.done||0,total:j.total||0,el:(Date.now()-j.t0)/1000,sel:(Date.now()-(j.st0||j.t0))/1000,segs:j.segs||null})});
app.get('/api/jobs/:id/:f',auth,(req,res)=>{const j=jobs[req.params.id],f={video:'out.mp4',srt:'out.srt'}[req.params.f];
  if(!j||j.uid!==req.user.id||!f||j.status!=='done')return res.sendStatus(404);res.sendFile(path.join(j.dir,f))});
app.listen(PORT,()=>console.log('DubVN v3 chạy tại http://localhost:'+PORT));
