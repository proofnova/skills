import {mkdir, open, readFile, stat, unlink} from 'node:fs/promises';
import {hostname} from 'node:os';
import path from 'node:path';
import {atomicJson, problem, readJson} from './model.mjs';

/** Workspace uses its existing atomic files. Remote requests use a caller-owned record in memory. */
export async function stateRecord(file, lockFile, conflict, records, key) {
  if (records) return {
    read: async fallback => structuredClone(records[key] ?? fallback),
    write: async value => { records[key] = structuredClone(value); },
    verify: async value => JSON.stringify(records[key])===JSON.stringify(value),
    lock: async () => async () => {},
  };
  await mkdir(path.dirname(file), {recursive:true});
  return {
    read: fallback => readJson(file, fallback),
    write: value => atomicJson(file,value),
    verify: async value => await readFile(file,'utf8')===JSON.stringify(value,null,2)+'\n',
    async lock() {
      let handle;
      for (let attempt=0; !handle; attempt++) {
        try { handle=await open(lockFile,'wx'); }
        catch (error) {
          if(error.code!=='EEXIST') throw error;
          // A crash leaves the lock behind; take it over when its owner is gone, otherwise report the conflict.
          if(attempt || !await staleLock(lockFile)) throw problem(conflict,409);
          await unlink(lockFile).catch(error => { if(error.code!=='ENOENT') throw error; });
        }
      }
      try { await handle.writeFile(JSON.stringify({pid:process.pid,host:hostname(),at:Date.now()})); }
      catch (error) { await handle.close(); await unlink(lockFile); throw error; }
      return async () => { try { await handle.close(); } finally { await unlink(lockFile); } };
    },
  };
}

// Locks are held for one save (milliseconds). Stale: the owning process on this computer has exited,
// or the lock is older than ten minutes (another computer, or an old lock without an owner record).
export async function staleLock(lockFile, now=Date.now()) {
  let owner;
  try { owner=JSON.parse(await readFile(lockFile,'utf8')); } catch { owner=undefined; }
  if (owner?.host===hostname() && Number.isSafeInteger(owner.pid)) {
    try { process.kill(owner.pid,0); return owner.pid===process.pid ? false : now-owner.at>10*60*1000; }
    catch (error) { return error.code==='ESRCH'; }
  }
  try { return now-(await stat(lockFile)).mtimeMs>10*60*1000; } catch { return false; }
}

/** Identifies the saved record's current version without reading it: the in-memory value, or the file's identity and times. */
export async function recordVersion(file, records, key) {
  if (records) return records[key];
  return stat(file, {bigint:true}).then(s => `${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`, () => null);
}
/** Reads through `load` only when the record changed since the last read; the kept value is frozen so callers cannot alter it. */
export function changeCache(version, load) {
  let cached;
  return async () => {
    const key = await version();
    if (!cached || key === null || cached.key !== key) cached = {key, value: deepFreeze(await load())};
    return cached.value;
  };
}
export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
}
