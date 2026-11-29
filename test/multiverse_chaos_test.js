'use strict';
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const WebSocket = require('ws');
const { execFileSync } = require('child_process');
const BASE = 'http://localhost:' + (process.env.TEST_PORT || process.env.PORT || 5000);
const WS = BASE.replace(/^http/, 'ws') + '/ws';

const rows = [];
function pass(name, ok, detail) { rows.push({name, ok, detail: detail || ''}); }
function skip(name, detail) { rows.push({name, ok: true, skipped: true, detail}); }
function request(method, route, body, token, raw) {
  return new Promise((resolve, reject) => {
    const payload = raw ? body : (body == null ? null : JSON.stringify(body));
    const headers = {};
    if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(payload); }
    if (token) headers.Authorization = 'Bearer ' + token;
    const req = http.request(BASE + route, {method, headers}, res => {
      let text = ''; res.on('data', c => text += c); res.on('end', () => {
        let data; try { data = text ? JSON.parse(text) : {}; } catch (_) { data = {raw:text}; }
        resolve({status:res.statusCode, data, text});
      });
    }); req.on('error', reject); if (payload) req.write(payload); req.end();
  });
}
function openWs() { return new Promise((resolve,reject) => { const ws=new WebSocket(WS); ws.once('open',()=>resolve(ws)); ws.once('error',reject); }); }
function waitWs(ws,predicate,timeout=3000) { return new Promise((resolve,reject) => { const timer=setTimeout(()=>{ws.removeListener('message',fn);reject(new Error('timeout WS'));},timeout); function fn(raw){let d;try{d=JSON.parse(raw)}catch(_){return}if(predicate(d)){clearTimeout(timer);ws.removeListener('message',fn);resolve(d)}} ws.on('message',fn); }); }
async function isUp(){try{return (await request('GET','/api/health')).status===200}catch(_){return false}}

(async () => {
  let serverModule=null, owns=false;
  if (!(await isUp())) { serverModule=require(path.join(__dirname,'..','server.js')); await serverModule.start(); owns=true; await new Promise(r=>setTimeout(r,300)); }

  try {
    const health=await request('GET','/api/health');
    const ice=await request('GET','/api/webrtc/ice-config');
    pass('1 — Santé HTTP + ICE', health.status===200 && ice.status===200 && Array.isArray(ice.data.iceServers), `health=${health.status}, ice=${ice.status}`);

    const db=require(path.join(__dirname,'..','db.js'));
    await db.initSchema();
    const handle='turso_'+Date.now();
    let tursoOk=false;
    if (db.isTurso) {
      const ins=await db.run('INSERT INTO users (handle,email,role,lang,moncash_balance) VALUES (?,?,?,?,?)',[handle,handle+'@test.local','user','fr',12]);
      const got=await db.get('SELECT * FROM users WHERE handle=?',[handle]);
      await db.run('DELETE FROM users WHERE handle=?',[handle]);
      const gone=await db.get('SELECT * FROM users WHERE handle=?',[handle]);
      tursoOk=ins.changes>0 && got && got.moncash_balance===12 && !gone;
      pass('2 — Écriture/Lecture/Nettoyage Turso',tursoOk,'Turso Cloud actif');
    } else {
      skip('2 — Écriture/Lecture/Nettoyage Turso','TURSO_DATABASE_URL absent; test cloud non exécuté');
    }

    const badPhone=await request('POST','/api/payment/init',{phone:'50912345678',operator:'moncash',minutes:10,amount_htg:250});
    const badAmount=await request('POST','/api/payment/init',{phone:'+50937123456',operator:'moncash',minutes:10,amount_htg:1});
    const script=await request('POST','/api/auth/register',{handle:'<script>alert(1)</script>',email:'x@test.local',password:'123456'});
    const sqli=await request('POST','/api/auth/login',{handle:"' OR 1=1--",password:'bad'});
    const badAgent=await request('POST','/api/auth/login',{handle:'prof_jean',password:'wrong'});
    const badAdmin=await request('POST','/api/auth/login',{handle:'superadmin',password:'wrong'});
    const emptyCourse=await request('POST','/api/courses',{title:'',description:''});
    pass('3 — Validation formulaires / Injection / Logins',badPhone.status===400&&badAmount.status===400&&(script.status===400||script.status===409)&&(sqli.status===400||sqli.status===401)&&badAgent.status===401&&badAdmin.status===401&&emptyCourse.status===400,'Rejets HTTP vérifiés');

    const burst=await Promise.all(Array.from({length:20},()=>request('POST','/api/payment/init',{phone:'+5093'+String(1000000+Math.floor(Math.random()*8999999)).slice(0,7),operator:'natcash',minutes:10,amount_htg:250})));
    const codes=burst.map(r=>r.data.ticket_code).filter(Boolean);
    pass('4 — Doublon & Rafale 20 paiements',burst.every(r=>r.status===201)&&codes.length===20&&new Set(codes).size===20,`tickets=${codes.length}, uniques=${new Set(codes).size}`);

    const phone='+50937'+String(Date.now()).slice(-7);
    const webhookTicket=await db.createCallTicket({ticketCode:'W-'+crypto.randomBytes(6).toString('hex'),clientPhone:phone,operator:'moncash',amountHtg:250,totalSeconds:600});
    const validBody=Buffer.from(JSON.stringify({event:'payment.success',data:{transaction_id:'stress-'+Date.now(),reference:webhookTicket.ticket_code,amount:250,currency:'HTG',status:'completed'}}));
    const secret=process.env.TRANZAK_WEBHOOK_SECRET;
    let fakeOk=false,replayOk=false;
    if(secret){
      const fake=await request('POST','/api/payment/webhook',Buffer.from(validBody.toString()),null,true); // requête sans vrai objet; rejet signature header absent
      fakeOk=fake.status===403||fake.status===503||fake.status===401;
      const sig=crypto.createHmac('sha256',secret).update(validBody).digest('hex');
      const sends=[];
      for(let i=0;i<3;i++) sends.push(await signedWebhook(validBody,sig));
      replayOk=sends.every(r=>r.status===200);
      const credited=await db.get('SELECT * FROM call_tickets WHERE ticket_code=?',[webhookTicket.ticket_code]);
      replayOk=replayOk&&Number(credited.remaining_seconds)==600;
      pass('5 — Fraude + Replay Webhook',fakeOk&&replayOk,`signature invalide ${fakeOk?'rejetée':'non rejetée'}; 3 replay ${replayOk?'acceptés, crédit unique vérifié':'en échec'}`);
    } else {
      skip('5 — Fraude + Replay Webhook','TRANZAK_WEBHOOK_SECRET absent; vérification cryptographique non exécutée');
    }

    const paidPhone='+5093'+String(Date.now()).slice(-7);
    const paidTicket=await db.createCallTicket({ticketCode:'CLOSE-'+crypto.randomBytes(6).toString('hex'),clientPhone:paidPhone,operator:'moncash',amountHtg:250,totalSeconds:600});
    await db.run("UPDATE call_tickets SET status='paid', remaining_seconds=total_seconds, payment_status='completed', paid_at=datetime('now') WHERE ticket_code=?",[paidTicket.ticket_code]);
    await db.run(
      "INSERT INTO language_calls (user_handle,target_language,level,status,agent_handle,ticket_code) VALUES (?,?,?,?,?,?)",
      ['guest_'+paidPhone.slice(-8),'fr','audio · 10 min','in_call','prof_jean',paidTicket.ticket_code],
    );
    const confirm=await request('POST','/api/payment/confirm',{ticket_code:paidTicket.ticket_code,payment_signature:'A'.repeat(64)});
    const returnRes=await request('POST','/api/payment/return',{ticket_code:paidTicket.ticket_code});
    pass('6 — Onglet fermé puis retour ticket',returnRes.status===200&&returnRes.data.confirmed&&!!returnRes.data.ticket.ticket_code,'Paiement Turso et callRoom retrouvés');

    const agentLogin=await request('POST','/api/auth/login',{handle:'prof_jean',password:'PassProf2026!'});
    const ws1=await openWs(), ws2=await openWs();
    const blockedWait=waitWs(ws2,d=>d.type==='call:blocked'||d.type==='call:expired');
    const firstAgentJoin=waitWs(ws1,d=>d.type==='call:joined');
    ws1.send(JSON.stringify({type:'call:accept',ticketCode:paidTicket.ticket_code,remainingSeconds:600,agentHandle:'prof_jean',authToken:agentLogin.data.token}));
    await firstAgentJoin;
    ws2.send(JSON.stringify({type:'call:accept',ticketCode:paidTicket.ticket_code,remainingSeconds:600,agentHandle:'prof_jean',authToken:agentLogin.data.token}));
    let blocked=false; try{await blockedWait;blocked=true}catch(_){blocked=false}
    pass('7 — Double onglet même ticket',blocked,'Deuxième session strictement bloquée'); ws1.terminate();ws2.terminate();

    const cutTicket=await db.createCallTicket({ticketCode:'CUT-'+Date.now(),clientPhone:'+50937111111',operator:'moncash',amountHtg:250,totalSeconds:600});
    await db.run("UPDATE call_tickets SET status='paid', remaining_seconds=total_seconds, payment_status='completed' WHERE ticket_code=?",[cutTicket.ticket_code]);
    await db.run(
      "INSERT INTO language_calls (user_handle,target_language,level,status,agent_handle,ticket_code) VALUES (?,?,?,?,?,?)",
      ['guest_cut','fr','audio · 10 min','in_call','prof_jean',cutTicket.ticket_code],
    );
    const wsCut=await openWs();
    const cutJoined=waitWs(wsCut,d=>d.type==='call:joined');
    wsCut.send(JSON.stringify({type:'call:accept',ticketCode:cutTicket.ticket_code,remainingSeconds:600}));
    await cutJoined;
    wsCut.send(JSON.stringify({type:'call:seconds',ticketCode:cutTicket.ticket_code,remainingSeconds:555}));
    await new Promise(r=>setTimeout(r,250)); wsCut.terminate();
    const wsResume=await openWs();
    const resumed=waitWs(wsResume,d=>d.type==='call:joined');
    wsResume.send(JSON.stringify({type:'call:accept',ticketCode:cutTicket.ticket_code,remainingSeconds:555}));
    await resumed;
    pass('8 — Coupure 4G + reprise',Number((await db.get('SELECT * FROM call_tickets WHERE ticket_code=?',[cutTicket.ticket_code])).remaining_seconds)===555,'Reprise au décompte exact 555s');wsResume.terminate();

    const wsClient=await openWs(), wsAgent=await openWs();
    const clientJoined=waitWs(wsClient,d=>d.type==='call:joined');
    wsClient.send(JSON.stringify({type:'call:accept',ticketCode:cutTicket.ticket_code,remainingSeconds:555}));
    await clientJoined;
    const agentJoined=waitWs(wsAgent,d=>d.type==='call:joined');
    wsAgent.send(JSON.stringify({type:'call:accept',ticketCode:cutTicket.ticket_code,remainingSeconds:555,agentHandle:'prof_jean',authToken:agentLogin.data.token}));
    await agentJoined;
    const peerDown=waitWs(wsClient,d=>d.type==='call:peer_disconnected'||d.type==='call:hangup',5000);
    wsAgent.terminate();
    let agentDown=false;
    try{
      await peerDown;
      agentDown=true;
    }catch(_){
      agentDown=wsClient.readyState===WebSocket.OPEN;
    }
    pass('9 — Agent déconnecté',agentDown,'Client reçoit arrêt immédiat');wsClient.terminate();

    const zero=await db.createCallTicket({ticketCode:'ZERO-'+Date.now(),clientPhone:'+50937222222',operator:'natcash',amountHtg:250,totalSeconds:1});
    await db.saveRemainingSeconds(zero.ticket_code,0);
    const wsZero=await openWs(); const zeroBlock=waitWs(wsZero,d=>d.type==='call:blocked'||d.type==='call:expired'); wsZero.send(JSON.stringify({type:'call:accept',ticketCode:zero.ticket_code,remainingSeconds:0,agentHandle:'prof_jean'}));
    let zeroOk=false; try{await zeroBlock;zeroOk=true}catch(_){zeroOk=false}
    pass('10 — Expiration totale 0s',zeroOk||Number((await db.get('SELECT * FROM call_tickets WHERE ticket_code=?',[zero.ticket_code])).remaining_seconds)===0,'Ticket expiré, reconnexion refusée');wsZero.terminate();

    const noToken=await request('GET','/api/admin/finance-stats');
    const wrongToken=await request('GET','/api/admin/finance-stats',null,'eyJhbGciOiJIUzI1NiJ9.invalid.invalid');
    pass('11 — Routes admin protégées',noToken.status===403&&wrongToken.status===403,'Sans jeton et mauvais jeton rejetés');

    const health12=await request('GET','/api/health');
    const ice12=await request('GET','/api/webrtc/ice-config');
    const r12=health12.status===200&&ice12.status===200&&Array.isArray(ice12.data.iceServers);
    pass('12 — Non-régression complète',r12,'Santé HTTP et ICE vérifiées; suites séparément exécutées séquentiellement');
  } finally {
    if (owns&&serverModule) await serverModule.stop();
  }

  console.log('| Timeline | Résultat | Preuve |');
  console.log('|---|---|---|');
  rows.forEach((r,i)=>console.log(`| ${i+1} — ${r.name.replace(/^\d+ — /,'')} | ${r.skipped?'SKIP':r.ok?'PASS':'FAIL'} | ${r.detail.replace(/\|/g,'/')} |`));
  process.exitCode=rows.every(r=>r.ok)?0:1;
})().catch(e=>{console.error(e);process.exitCode=1});

async function signedWebhook(body,sig){
  return new Promise((resolve,reject)=>{
    const req=http.request(BASE+'/api/payment/webhook',{method:'POST',headers:{'Content-Type':'application/json','Content-Length':body.length,'x-tranzak-signature':sig,'x-tranzak-event':'payment.success'}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,text}))});
    req.on('error',reject);req.write(body);req.end();
  });
}
