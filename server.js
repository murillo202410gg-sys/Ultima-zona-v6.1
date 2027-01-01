'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Server}=require('socket.io');
const PORT=process.env.PORT||3000,VERSION=6,MAX=4,GRACE=+process.env.GRACE||30000;
/* partida rápida: espera antes de começar sozinha */
const QUICK_WAIT=+process.env.QUICK_WAIT||10000,QUICK_AGAIN=+process.env.QUICK_AGAIN||25000;
/* replay: segundos guardados no histórico de cada partida */
const HISTORY=12;
/* aceita index.html em public/ ou na raiz (mais fácil de enviar pelo celular) */
const PAGE=[path.join(__dirname,'public','index.html'),path.join(__dirname,'index.html')].find(fs.existsSync);
const server=http.createServer((req,res)=>{
 const url=req.url.split('?')[0];
 if(url==='/health'){res.writeHead(200);return res.end('ok')}
 if(url==='/'||url==='/index.html'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});return fs.createReadStream(PAGE).pipe(res)}
 res.writeHead(404);res.end('404')});
const io=new Server(server,{cors:{origin:'*'},pingInterval:5000,pingTimeout:10000,maxHttpBufferSize:16384});

/* dano, cadência e alcance são decididos aqui, não no celular */
const W={pistol:{dmg:20,rate:.32,range:60,n:1},smg:{dmg:15,rate:.09,range:50,n:1},rifle:{dmg:24,rate:.14,range:95,n:1},shotgun:{dmg:12,rate:.85,range:28,n:8},sniper:{dmg:85,rate:1.3,range:170,n:1}};
const KINDS=Object.keys(W),ZDMG=[1,2,4,6,9,12];
/* 0 Battle Royale, 1 1v1, 2 2v2 — mesmos mapas e zonas do index.html */
const ROYALE={half:220,r:[320,200,118,64,28,3],first:60,dur:30},ARENA={half:32,r:[48,34,22,12,4,2],first:40,dur:15};
const MODES=[{...ROYALE,min:2,max:4,teams:false},{...ARENA,min:2,max:2,teams:true},{...ARENA,min:4,max:4,teams:true}];
/* acessórios permitidos por arma: [mira, cano, carregador, empunhadura, chaveiro] — igual ao index.html */
const ATT_OK={pistol:[[0,1,2],[0,1,2],[0,1,2],[0],[0,1,2,3,4]],smg:[[0,1,2,3],[0,1,2],[0,1,2],[0,1,2],[0,1,2,3,4]],
 rifle:[[0,1,2,3,4],[0,1,2],[0,1,2],[0,1,2],[0,1,2,3,4]],shotgun:[[0,1,2],[0,2,3],[0,1,2],[0,1,2],[0,1,2,3,4]],sniper:[[0,3,4],[0,1,2],[0,1,2],[0],[0,1,2,3,4]]};
const loadout=d=>Object.fromEntries(KINDS.map(k=>{const a=d&&Array.isArray(d[k])?d[k]:[];return[k,[int(a[0],64),...ATT_OK[k].map((ok,i)=>ok.includes(a[i+1])?a[i+1]:0)]]}));
const rooms=new Map();
const num=(v,a,b)=>Number.isFinite(v)?Math.max(a,Math.min(b,v)):null;
const int=(v,max)=>Number.isInteger(v)&&v>=0&&v<max?v:0;
const cleanName=s=>String(s||'').replace(/[^\w.-]/g,'').slice(0,16)||'Jogador';
function newCode(){const A='ABCDEFGHJKMNPQRSTUVWXYZ23456789';let c;do{c=Array.from({length:5},()=>A[crypto.randomInt(A.length)]).join('')}while(rooms.has(c));return c}
const list=r=>r.players.filter(Boolean).map(p=>({idx:p.idx,name:p.name,skin:p.skin,ws:p.ws,lo:p.lo,online:!!p.socket,host:p.idx===r.host,alive:p.alive}));
const lobby=r=>{if(r.public)matchmake(r);io.to(r.code).emit('lobby',{code:r.code,phase:r.phase,mode:r.mode,public:!!r.public,wait:r.startAt?Math.max(0,r.startAt-Date.now()):null,players:list(r)})};
/* partida rápida: conta regressiva quando há gente suficiente; sala cheia começa logo */
function matchmake(r){
 if(r.phase!=='lobby'){stopCount(r);return}
 const n=r.players.filter(p=>p&&p.socket).length,m=MODES[r.mode];
 if(n<m.min){stopCount(r);return}
 const wait=r.cooldown>Date.now()?r.cooldown-Date.now():n>=m.max?Math.min(3000,QUICK_WAIT):QUICK_WAIT,at=Date.now()+wait;
 if(r.startAt&&(r.startAt<=at||n<m.max))return;
 clearTimeout(r.count);r.startAt=at;
 r.count=setTimeout(()=>{r.startAt=0;if(!rooms.has(r.code)||r.phase!=='lobby')return;
  for(const q of r.players)if(q&&!q.socket)remove(r,q);
  if(r.players.filter(Boolean).length>=MODES[r.mode].min)startMatch(r);else lobby(r)},wait)}
function stopCount(r){clearTimeout(r.count);r.startAt=0}

function addPlayer(r,socket,d){
 const idx=[0,1,2,3].find(i=>!r.players[i]);
 const p={idx,token:crypto.randomBytes(16).toString('hex'),name:cleanName(d.name),skin:int(d.skin,64),ws:int(d.ws,64),lo:loadout(d.lo),socket,alive:false,timer:null};
 r.players[idx]=p;return p}
function attach(socket,r,p){socket.data.code=r.code;socket.data.idx=p.idx;p.socket=socket;socket.join(r.code);clearTimeout(p.timer)}
function fixHost(r){if(!r.players[r.host]||!r.players[r.host].socket){const h=r.players.find(p=>p&&p.socket);if(h)r.host=h.idx}}
function remove(r,p){
 clearTimeout(p.timer);
 if(r.phase==='playing'&&p.alive)eliminate(r,p,null,true);
 if(p.socket){p.socket.leave(r.code);p.socket.data.code=null}
 r.players[p.idx]=null;
 if(!r.players.some(Boolean)){clearInterval(r.loop);stopCount(r);rooms.delete(r.code);return}
 fixHost(r);lobby(r)}

/* ---------- partida ---------- */
function startMatch(r){
 stopCount(r);r.phase='playing';r.seed=crypto.randomInt(1,2**31);r.match=(r.match||0)+1;r.frames=[];r.events=[];r.ticks=0;r.taken=new Set();r.drops=[];r.dropSeq=0;r.time=0;r.zoneHurt=0;
 const m=MODES[r.mode];r.zone={x:0,z:0,r:m.r[0],i:0,t:m.first,shrink:0,nx:0,nz:0,fx:0,fz:0,fr:0};nextCircle(r.zone,m);
 for(const p of r.players)if(p)Object.assign(p,{alive:true,hp:100,armor:0,med:1,kills:0,dmg:0,state:null,at:Date.now(),tokens:3,shotAt:Date.now(),healAt:0});
 r.fighters=r.players.filter(Boolean).map(p=>p.idx);
 r.fighters.forEach((idx,k)=>{r.players[idx].team=m.teams?k%2:idx});
 for(const p of r.players)if(p&&p.socket)p.socket.emit('start',snapshotFor(r,p));
 lobby(r);
 clearInterval(r.loop);let last=Date.now();
 r.loop=setInterval(()=>{const now=Date.now(),dt=(now-last)/1000;last=now;tick(r,dt)},50)}
const snapshotFor=(r,p)=>({match:r.match,seed:r.seed,mode:r.mode,you:p.idx,players:list(r).filter(q=>r.fighters.includes(q.idx)).map(q=>{const o=r.players[q.idx];return{...q,team:o.team,hp:o.hp,armor:o.armor,kills:o.kills}}),fighters:r.fighters,
 hp:p.hp,armor:p.armor,med:p.med,kills:p.kills,alive:p.alive,time:r.time,state:p.state,taken:[...r.taken],drops:r.drops,zone:r.zone});
function nextCircle(z,m){const nr=m.r[z.i+1],room=Math.max(0,Math.min(z.r,m.half)-nr)*.6,a=Math.random()*6.283,d=Math.random()*room,L=m.half*.7;
 z.nx=Math.max(-L,Math.min(L,z.x+Math.cos(a)*d));z.nz=Math.max(-L,Math.min(L,z.z+Math.sin(a)*d))}
function zoneStep(z,dt,m){
 if(z.i>=m.r.length-1)return;z.t-=dt;
 if(z.shrink){const k=Math.max(0,Math.min(1,1-z.t/m.dur));z.r=z.fr+(m.r[z.i+1]-z.fr)*k;z.x=z.fx+(z.nx-z.fx)*k;z.z=z.fz+(z.nz-z.fz)*k;
  if(z.t<=0){z.i++;z.shrink=0;z.t=m.dur;if(z.i<m.r.length-1)nextCircle(z,m)}}
 else if(z.t<=0){z.shrink=1;z.t=m.dur;z.fx=z.x;z.fz=z.z;z.fr=z.r}}
function tick(r,dt){
 r.time+=dt;zoneStep(r.zone,dt,MODES[r.mode]);r.zoneHurt+=dt;
 if(++r.ticks%2===0)record(r);
 if(r.zoneHurt>=1){r.zoneHurt=0;
  for(const p of r.players)if(p&&p.alive&&p.state&&Math.hypot(p.state[0]-r.zone.x,p.state[2]-r.zone.z)>r.zone.r)damage(r,p,ZDMG[r.zone.i],null,false);
  if(r.phase!=='playing')return}
 io.to(r.code).volatile.emit('snap',{z:r.zone,p:r.players.filter(p=>p&&p.alive&&p.state).map(p=>[p.idx,p.socket?1:0,...p.state])})}
/* ---------- histórico para o replay (somente dados que o servidor aceitou) ---------- */
const r2=v=>Math.round(v*100)/100;
function record(r){
 const p=[];for(const q of r.players)if(q&&q.alive&&q.state){const s=q.state;p.push([q.idx,r2(s[0]),r2(s[1]),r2(s[2]),r2(s[3]),r2(s[4]),s[5],s[6]])}
 r.frames.push([r2(r.time),p]);
 const old=r.time-HISTORY;while(r.frames.length&&r.frames[0][0]<old)r.frames.shift();while(r.events.length&&r.events[0].t<old)r.events.shift()}
function event(r,e){e.t=r2(r.time);r.events.push(e);if(r.events.length>600)r.events.shift()}
function replayFor(r,v,from){
 record(r);/* quadro final, com a vítima ainda na posição da morte */
 const t=r2(r.time),actors=r.fighters.map(i=>r.players[i]).filter(Boolean).map(q=>({idx:q.idx,name:q.name,skin:q.skin,lo:q.lo,team:q.team}));
 let info={by:null,zone:!from,weapon:null,head:false,dist:0,dmg:0,hp:0};
 if(from){const hits=r.events.filter(e=>e.e==='hit'&&e.v===v.idx&&e.by===from.idx),last=hits[hits.length-1];
  info={by:from.idx,zone:false,weapon:last?last.w:null,head:!!(last&&last.head),dist:last?last.dist:0,dmg:Math.round(hits.reduce((a,e)=>a+e.dmg,0)),hp:Math.ceil(from.hp),armor:Math.ceil(from.armor)}}
 return{match:r.match,victim:v.idx,t,info,actors,frames:r.frames.slice(),events:r.events.slice()}}
function damage(r,v,amount,from,useArmor=true){
 if(!v.alive||r.phase!=='playing')return;
 if(from&&from!==v&&from.team===v.team)return;
 if(useArmor&&v.armor>0){const a=Math.min(v.armor,amount*.5);v.armor-=a;amount-=a}
 if(from)from.dmg+=Math.min(v.hp,amount);
 const before=v.hp;v.hp=Math.max(0,v.hp-amount);
 if(r.lastHit){event(r,{...r.lastHit,e:'hit',v:v.idx,by:from?from.idx:null,dmg:r2(before-v.hp)});r.lastHit=null}
 io.to(r.code).emit('hp',{idx:v.idx,hp:v.hp,armor:v.armor,from:from?from.idx:null});
 if(v.hp<=0)eliminate(r,v,from)}
function eliminate(r,v,from,left){
 if(!v.alive)return;
 const rep=!left&&v.socket&&v.state?replayFor(r,v,from):null;
 event(r,{e:'dead',v:v.idx,by:from?from.idx:null});
 if(rep)rep.events.push(r.events[r.events.length-1]);
 v.alive=false;v.hp=0;if(from)from.kills++;
 const alive=r.players.filter(p=>p&&p.alive);
 let drop=null;
 if(v.state){drop={id:'k'+v.idx,x:v.state[0],z:v.state[2],k:KINDS[v.state[6]]||'pistol'};r.drops.push({death:drop})}
 io.to(r.code).emit('dead',{idx:v.idx,by:from?from.idx:null,kills:from?from.kills:0,left:alive.length,drop});
 if(rep&&v.socket)v.socket.emit('replay',rep);
 if(new Set(alive.map(p=>p.team)).size<=1){r.phase='lobby';clearInterval(r.loop);r.frames=[];r.events=[];r.cooldown=Date.now()+QUICK_AGAIN;
  io.to(r.code).emit('over',{winner:alive[0]?alive[0].idx:null,team:alive[0]?alive[0].team:null,time:r.time});lobby(r)}}

/* ---------- conexões ---------- */
io.on('connection',socket=>{
 let budget=200;const refill=setInterval(()=>{budget=200},1000);
 /* toda mensagem passa por limite de taxa e não pode derrubar o servidor */
 const on=(ev,fn)=>socket.on(ev,(d,ack)=>{if(--budget<0)return;try{fn(d&&typeof d==='object'?d:{},typeof ack==='function'?ack:()=>{})}catch(e){console.error(ev,e)}});
 const ctx=()=>{const r=rooms.get(socket.data.code),p=r&&r.players[socket.data.idx];return p&&p.socket===socket?{r,p}:null};
 const leave=()=>{const c=ctx();if(c)remove(c.r,c.p)};
 on('create',(d,ack)=>{
  if(d.v!==VERSION)return ack({error:'Versão do jogo diferente da do servidor. Atualize a página.'});
  if(rooms.size>=200)return ack({error:'Servidor cheio.'});
  leave();open(d,ack,false)});
 const open=(d,ack,pub)=>{const r={code:newCode(),players:[null,null,null,null],host:0,phase:'lobby',mode:int(d.mode,MODES.length),public:pub};rooms.set(r.code,r);
  const p=addPlayer(r,socket,d);attach(socket,r,p);ack({code:r.code,token:p.token,you:p.idx});lobby(r)};
 /* matchmaking: entra numa sala pública do mesmo modo ou abre uma nova */
 on('quick',(d,ack)=>{
  if(d.v!==VERSION)return ack({error:'Versão do jogo diferente da do servidor. Atualize a página.'});
  leave();const mode=int(d.mode,MODES.length);
  const r=[...rooms.values()].find(r=>r.public&&r.mode===mode&&r.phase==='lobby'&&r.players.filter(Boolean).length<MODES[mode].max&&r.players.some(q=>q&&q.socket));
  if(r){const p=addPlayer(r,socket,d);attach(socket,r,p);ack({code:r.code,token:p.token,you:p.idx});return lobby(r)}
  if(rooms.size>=200)return ack({error:'Servidor cheio.'});
  open(d,ack,true)});
 on('join',(d,ack)=>{
  if(d.v!==VERSION)return ack({error:'Versão do jogo diferente da do servidor. Atualize a página.'});
  const r=rooms.get(String(d.code||'').toUpperCase());
  if(!r)return ack({error:'Sala não encontrada.'});
  if(r.phase!=='lobby')return ack({error:'A partida dessa sala já começou.'});
  if(r.players.filter(Boolean).length>=(r.public?MODES[r.mode].max:MAX))return ack({error:'Sala cheia (4 jogadores).'});
  leave();const p=addPlayer(r,socket,d);attach(socket,r,p);ack({code:r.code,token:p.token,you:p.idx});lobby(r)});
 on('rejoin',(d,ack)=>{
  const r=rooms.get(d.code),p=r&&r.players.find(q=>q&&q.token===d.token);
  if(!p)return ack({error:'Sessão da sala expirou.'});
  if(p.socket&&p.socket!==socket){p.socket.data.code=null;p.socket.disconnect(true)}
  attach(socket,r,p);fixHost(r);p.at=Date.now();
  ack({code:r.code,token:p.token,you:p.idx,match:r.phase==='playing'&&r.fighters.includes(p.idx)?snapshotFor(r,p):null});lobby(r)});
 on('leave',leave);
 on('loadout',d=>{const c=ctx();if(!c||c.r.phase!=='lobby')return;c.p.skin=int(d.skin,64);c.p.lo=loadout(d.lo);lobby(c.r)});
 on('mode',d=>{const c=ctx();if(!c||c.r.public||c.p.idx!==c.r.host||c.r.phase!=='lobby')return;c.r.mode=int(d.mode,MODES.length);lobby(c.r)});
 on('start',(d,ack)=>{const c=ctx();if(!c)return ack({error:'Fora da sala.'});const{r,p}=c;
  if(r.public)return ack({error:'A partida rápida começa sozinha.'});
  if(p.idx!==r.host)return ack({error:'Só o dono da sala pode iniciar.'});
  if(r.phase!=='lobby')return ack({error:'Partida em andamento.'});
  const n=r.players.filter(q=>q&&q.socket).length,m=MODES[r.mode];
  if(n<m.min||n>m.max)return ack({error:r.mode?`Este modo precisa de exatamente ${m.min} jogadores.`:'São necessários pelo menos 2 jogadores.'});
  for(const q of r.players)if(q&&!q.socket)remove(r,q);
  ack({});startMatch(r)});
 on('st',d=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing'||!Array.isArray(d.s))return;const{p}=c,s=d.s;
  const L=MODES[c.r.mode].half-1,x=num(s[0],-L,L),y=num(s[1],-20,60),z=num(s[2],-L,L),yaw=num(s[3],-1e6,1e6),pitch=num(s[4],-1.6,1.6);
  if([x,y,z,yaw,pitch].includes(null))return;
  const now=Date.now();
  /* rejeita teleporte */
  if(p.state&&Math.hypot(x-p.state[0],z-p.state[2])>12*Math.min(3,(now-p.at)/1000)+2.5)return;
  p.at=now;p.state=[x,y,z,yaw,pitch,int(s[5],16),int(s[6],KINDS.length),int(s[7],64)]});
 on('shot',d=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return;const{r,p}=c,w=W[d.w];
  if(!w||!Array.isArray(d.o)||!Array.isArray(d.d)||d.o.length!==3||d.d.length!==3||![...d.o,...d.d].every(Number.isFinite))return;
  /* cadência: balde de fichas com folga para atraso de rede */
  const now=Date.now();p.tokens=Math.min(3,p.tokens+(now-p.shotAt)/1000/w.rate);p.shotAt=now;
  if(p.tokens<1)return;p.tokens--;
  socket.to(r.code).emit('shot',{idx:p.idx,w:d.w,o:d.o,d:d.d});
  /* no replay o tiro sai da posição que o servidor conhece, não da que o aparelho informou */
  const len=Math.hypot(...d.d);
  if(p.state&&len>.01)event(r,{e:'shot',by:p.idx,w:d.w,o:[p.state[0],r2(p.state[1]+((p.state[5]&1)?1.08:1.68)),p.state[2]],d:d.d.map(v=>Math.round(v/len*1000)/1000)});
  if(!p.state||!Array.isArray(d.h))return;
  for(const hit of d.h.slice(0,w.n)){if(!Array.isArray(hit))continue;const v=r.players[hit[0]];
   if(!v||v===p||v.team===p.team||!v.alive||!v.state)continue;
   const dist=Math.hypot(v.state[0]-p.state[0],v.state[2]-p.state[2]);
   if(dist>w.range+4)continue;
   r.lastHit={w:d.w,head:!!hit[1],dist:Math.round(dist)};
   damage(r,v,w.dmg*(hit[1]?1.8:1)*(dist>w.range*.6?.7:1),p);r.lastHit=null}});
 on('pick',d=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return;const{r,p}=c,id=String(d.id);
  if(!/^(\d{1,4}|k[0-3][ga]|d\d{1,3})$/.test(id)||r.taken.has(id))return;
  r.taken.add(id);
  if(d.type==='med')p.med=Math.min(5,p.med+1);
  if(d.type==='vest')p.armor=100;
  io.to(r.code).emit('taken',{id,by:p.idx,armor:p.armor,med:p.med})});
 on('drop',d=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return;const{r}=c;
  const L=MODES[r.mode].half,x=num(d.x,-L,L),z=num(d.z,-L,L);if(!W[d.k]||x===null||z===null||r.dropSeq>=200)return;
  const drop={id:'d'+r.dropSeq++,k:d.k,mag:int(d.mag,61),x,z};r.drops.push({gun:drop});io.to(r.code).emit('drop',drop)});
 on('heal',()=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return;const{r,p}=c,now=Date.now();
  if(p.med<1||now-p.healAt<2500)return;p.healAt=now;p.med--;p.hp=Math.min(100,p.hp+70);
  io.to(r.code).emit('hp',{idx:p.idx,hp:p.hp,armor:p.armor,med:p.med,from:null,heal:true})});
 on('ping_',(d,ack)=>ack({}));
 socket.on('disconnect',()=>{
  clearInterval(refill);const c=ctx();if(!c)return;const{r,p}=c;
  p.socket=null;fixHost(r);lobby(r);
  /* guarda a vaga para o jogador reconectar */
  p.timer=setTimeout(()=>remove(r,p),GRACE)});
});
server.listen(PORT,()=>console.log('Última Zona online na porta '+PORT));
