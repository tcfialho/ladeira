#!/usr/bin/env node
// Start the local game with PRIME when Chromium is closed. Never restart it.
import {readFileSync, readlinkSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {homedir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PROFILE = homedir() + '/.config/chromium';
const GAME = 'http://127.0.0.1:8765/game/';
const URL_HIGH = GAME + '?q=high';
function start(command, args) {
  const child = spawn(command, args, {cwd: ROOT, detached:true, stdio:'ignore'});
  child.unref();
}
async function serverReady() {
  try {
    const response = await fetch(GAME, {signal:AbortSignal.timeout(1200)});
    return response.ok && (await response.text()).includes('Ladeira');
  } catch { return false; }
}
function browserRunning() {
  try {
    const pid = Number(readlinkSync(PROFILE + '/SingletonLock').split('-').at(-1));
    return readlinkSync('/proc/' + pid + '/exe').endsWith('/chrome');
  } catch { return false; }
}
async function connect() {
  const [port,path] = readFileSync(PROFILE + '/DevToolsActivePort','utf8').trim().split('\n');
  const socket = new WebSocket('ws://127.0.0.1:' + port + path);
  await new Promise((resolve,reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('Chromium sem conexão CDP'));
  });
  return socket;
}
async function openGame() {
  if (!await serverReady()) {
    start('python3',['tools/servidor.py','--port','8765']);
    await wait(500);
    if (!await serverReady()) throw new Error('Servidor local indisponível na porta 8765');
  }
  if (!browserRunning()) {
    start('prime-run',[homedir()+'/.local/bin/chromium','--ozone-platform=x11','--use-gl=angle','--use-angle=gl']);
  }
  let socket;
  for (let i=0;i<50 && !socket;i++) {
    try { socket=await connect(); } catch { await wait(200); }
  }
  if (!socket) throw new Error('Não foi possível conectar ao Chromium modificado');
  let id=0;
  function send(method,params={}) {
    return new Promise((resolve,reject)=>{
      socket.onmessage=({data})=>{
        const reply=JSON.parse(data);
        if (reply.id!==id) return;
        if (reply.error) reject(new Error(reply.error.message));
        else resolve(reply.result);
      };
      socket.send(JSON.stringify({id:++id,method,params}));
    });
  }
  try {
    const {gpu}=await send('SystemInfo.getInfo');
    const renderer=gpu.auxAttributes?.glRenderer || '';
    if (!/NVIDIA/i.test(renderer)) {
      console.warn('Chromium está usando '+renderer+'. Para ativar a RTX, feche o Chromium pelo menu e abra este atalho novamente.');
    }
    const {targetInfos}=await send('Target.getTargets');
    const tab=targetInfos.find(t=>t.type==='page' && t.url===URL_HIGH);
    const {targetId}=tab || await send('Target.createTarget',{url:URL_HIGH});
    await send('Target.activateTarget',{targetId});
    console.log(renderer, URL_HIGH);
  } finally { socket.close(); }
}
await openGame();
