import {createHash,timingSafeEqual} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyLicenseText,maxLicenseBytes} from './scripts/license.mjs';

export const root = path.resolve(fileURLToPath(new URL('./',import.meta.url)));
export const dataBank = path.resolve(process.env.SNC_DATA_BANK || path.join(root,'../ai-data-bank'));
const keyID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const fingerprint = text => {
  const {claims,signature}=JSON.parse(text);
  return createHash('sha256').update(JSON.stringify({claims,signature})).digest('hex');
};

async function signedKey(text,licenseRoot){
  const claims = await verifyLicenseText(licenseRoot,text,'standard');
  if(!keyID.test(claims.id))throw new Error('라이선스 ID가 유효하지 않습니다.');
  return claims;
}

export async function registerLicense(bank,text,licenseRoot=root){
  const claims = await signedKey(text,licenseRoot);
  const directory=path.join(bank,'.local/client-access');
  await mkdir(directory,{recursive:true,mode:0o700});
  const file=path.join(directory,claims.id+'.json');
  await writeFile(file,JSON.stringify({fingerprint:fingerprint(text)})+'\n',{flag:'wx',mode:0o600});
  return {id:claims.id,expires:claims.expires};
}

export async function authenticate(bank,authorization,licenseRoot=root){
  const match=/^Bearer ([a-zA-Z0-9_-]+)$/u.exec(authorization || '');
  if(!match || match[1].length>Math.ceil(maxLicenseBytes*4/3))throw new Error('일반 라이선스가 필요합니다.');
  const text=Buffer.from(match[1],'base64url').toString('utf8');
  const claims=await signedKey(text,licenseRoot);
  const record=JSON.parse(await readFile(path.join(bank,'.local/client-access',claims.id+'.json'),'utf8'));
  const verify=Buffer.from(record.fingerprint,'hex');
  if(verify.length!==32 || !timingSafeEqual(verify,Buffer.from(fingerprint(text),'hex')))throw new Error('등록한 라이선스와 일치하지 않습니다.');
  return claims;
}
