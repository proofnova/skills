import {createPublicKey, randomUUID, verify} from 'node:crypto';
import {mkdir, readFile, rename, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';

export const licenseKeyDirectory = path.join(
  process.platform === 'win32' ? process.env.LOCALAPPDATA || os.homedir() : process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'),
  'SNC-License-Keys',
);
export const userLicensePath = path.join(licenseKeyDirectory, 'installed', 'standard.snc-license');
export const maxLicenseBytes = 4096;

export async function verifyLicense(root, file, allowedRole) {
  if (!file) throw new Error('SNC 라이선스 파일을 선택하세요.');
  return verifyLicenseText(root, await readFile(file, 'utf8'), allowedRole);
}

export async function verifyLicenseText(root, encoded, allowedRole) {
  if (Buffer.byteLength(encoded) > maxLicenseBytes) throw new Error('SNC 라이선스 형식을 확인하세요.');
  let document;
  try { document = JSON.parse(encoded.trim()); }
  catch { throw new Error('일반 라이선스 파일의 전체 내용을 입력하세요.'); }
  const {claims, signature} = document ?? {};
  const publicKey = createPublicKey(await readFile(path.join(root, 'config/license-public.pem')));
  if (!claims || claims.product !== 'snc-workspace' || claims.version !== 1 || claims.role !== allowedRole ||
      !Number.isSafeInteger(claims.expires) || claims.expires <= Date.now() ||
      typeof signature !== 'string' || !verify(null, Buffer.from(JSON.stringify(claims)), publicKey, Buffer.from(signature, 'base64url'))) {
    throw new Error('SNC 라이선스가 유효하지 않거나 권한 또는 유효 기간이 일치하지 않습니다.');
  }
  return Object.freeze(claims);
}

export async function installUserLicense(root, encoded) {
  await verifyLicenseText(root, encoded, 'standard');
  await mkdir(path.dirname(userLicensePath), {recursive:true, mode:0o700});
  const temporary = `${userLicensePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, encoded.trim(), {flag:'wx', mode:0o600});
    await rename(temporary,userLicensePath);
  } finally {
    await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});
  }
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    await verifyLicense(path.resolve(fileURLToPath(new URL('../',import.meta.url))),process.argv[2],'admin');
  } catch {
    process.exitCode=1;
  }
}
