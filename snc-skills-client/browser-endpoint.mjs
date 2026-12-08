// The SNC app records the CDP address of its open work browser here, so Playwright E2E runs
// (playwright-fixture.mjs) connect to it without copying SNC_BROWSER_CDP by hand.
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const address = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/?$/u;

// With a company proxy (HTTP(S)_PROXY and NODE_USE_ENV_PROXY=1, set by the launcher), fetch and WebSocket send
// even 127.0.0.1 to the proxy, so the work browser's CDP connection fails. This computer's own addresses always
// go direct; both spellings are set because undici reads no_proxy before NO_PROXY.
export function directLoopback(env = process.env) {
  const hosts = ['127.0.0.1','localhost','::1'];
  const listed = ['NO_PROXY','no_proxy'].flatMap(name => String(env[name] ?? '').split(',')).map(item => item.trim()).filter(Boolean);
  const value = [...new Set([...listed,...hosts])].join(',');
  env.NO_PROXY = env.no_proxy = value;
  return value;
}

export function endpointFile(env = process.env) {
  const base = process.platform === 'win32'
    ? env.LOCALAPPDATA || path.join(os.homedir(),'AppData','Local')
    : env.XDG_STATE_HOME || path.join(os.homedir(),'.local','state');
  return path.join(base,'SNC-Workspace','browser-cdp.json');
}

/** Records the address, or removes the record when no work browser is open. */
export async function writeEndpoint(endpoint,file = endpointFile()) {
  if (!endpoint) { await rm(file,{force:true}); return; }
  await mkdir(path.dirname(file),{recursive:true});
  const temporary = file+'.'+process.pid+'.tmp';
  await writeFile(temporary,JSON.stringify({endpoint,pid:process.pid,at:new Date().toISOString()}),{mode:0o600});
  await rename(temporary,file);
}

/** The recorded address while the app that wrote it is still running, otherwise null. */
export async function readEndpoint(file = endpointFile()) {
  let record;
  try { record = JSON.parse(await readFile(file,'utf8')); } catch { return null; }
  const port = Number(address.exec(record?.endpoint ?? '')?.[1]);
  if (!port || port > 65535) return null;
  try { if (Number.isInteger(record.pid)) process.kill(record.pid,0); }
  catch (error) { if (error.code === 'ESRCH') return null; }
  return record.endpoint;
}
