import {spawn} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {startServer,makeQrDataUrl} from '../dist-server/server/index.js';

const tool = '.hotel-tools/cloudflared.exe';
const digest = '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264';
if (createHash('sha256').update(readFileSync(tool)).digest('hex') !== digest)
  throw Error('Unexpected cloudflared build. Check the official download before starting.');
const key = randomBytes(16).toString('hex');
const port = Number(process.env.HOTEL_PORT || 3017);
const tv='http://127.0.0.1:'+port;
const existing = await fetch(tv+'/api/info',{signal:AbortSignal.timeout(1500)}).then(r=>r.json()).catch(()=>null);
if(existing?.joinUrl?.includes('.trycloudflare.com/play/')){
  console.log('Game already running. Use the QR in the existing TV window.');
  if(process.argv.includes('--open')) spawn('explorer.exe',[tv],{windowsHide:true});
  process.exitCode=0;
} else {
  await launch();
}
async function launch() {
const {phoneServer,engine} = await startServer(port,key);
const target = 'http://127.0.0.1:'+phoneServer.address().port;
console.log('TV:',tv);
let stopping=false;
let child;
process.on('exit',()=>child?.kill());
process.on('SIGINT',()=>{stopping=true;process.exit(0)});
process.on('SIGTERM',()=>{stopping=true;process.exit(0)});
connect();

function connect(){
child=spawn(tool,['tunnel','--no-autoupdate','--protocol','http2','--url',target],{windowsHide:true,stdio:['ignore','pipe','pipe']});
let base, ready=false;
const timeout=setTimeout(()=>{
  console.error('Could not connect. Check internet or switch the laptop to mobile data and try again.');
  child.kill();
},60000);
async function status(data){
  const line=data.toString();
  if(/ERR|failed/i.test(line))console.error(line.trim());
  base ??= line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)?.[0];
  if(!ready && base && line.includes('Registered tunnel connection')){
    ready=true;
    clearTimeout(timeout);
    const join=base+'/play/'+key;
    engine.setJoinEndpoint(join,await makeQrDataUrl(join),true);
    console.log('Phone link ready. Keep this window open. Ctrl+C ends the link.');
    if(process.argv.includes('--open')) spawn('explorer.exe',[tv],{windowsHide:true});
  }
}
child.stdout.on('data',status);
child.stderr.on('data',status);
child.on('exit',()=>{
  clearTimeout(timeout);
  if(stopping) return;
  engine.pauseForOutage();
  engine.setJoinEndpoint('','',false);
  console.error('Phone link closed. Retrying in 5 seconds. Scan the new QR when ready.');
  setTimeout(connect,5000);
});
}
}
