import {createPublicKey, randomUUID, sign, verify} from 'node:crypto';
import {access, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {licenseKeyDirectory, userLicensePath, verifyLicense} from './license.mjs';
import {problem} from './model.mjs';

const issuedDirectory = path.join(licenseKeyDirectory, 'issued');
const issuerFile = path.join(licenseKeyDirectory, 'issuer', 'snc-issuer-private.pem');
const issuedName = /^standard-[a-f0-9-]{36}\.snc-license$/u;
const metadata = ({id, role, expires, issuedAt}) => ({id, role, expires, issuedAt});

export function createLicenseManager(root, policy) {
  async function authorize() {
    policy.requireAnalysis();
    const file = policy.licensePath();
    const claims = await verifyLicense(root,file,'admin').catch(()=>{throw problem('현재 관리자 라이선스를 다시 열어 주세요.',403);});
    policy.requireAnalysis();
    if (policy.licensePath()!==file) throw problem('관리자 권한이 변경되었습니다.',403);
    return claims;
  }

  return {
    async status() {
      const admin = metadata(await authorize());
      const current = await verifyLicense(root,userLicensePath,'standard').then(metadata).catch(()=>null);
      const issuerAvailable = await access(issuerFile).then(()=>true,()=>false);
      const files = await readdir(issuedDirectory,{withFileTypes:true}).catch(error=>{
        if(error.code==='ENOENT')return [];
        throw error;
      });
      const issued = await Promise.all(files.filter(entry=>entry.isFile() && issuedName.test(entry.name)).map(async entry=>{
        const file = path.join(issuedDirectory,entry.name);
        // Display a local file as valid only when its signature and expiration pass.
        const claims = await verifyLicense(root,file,'standard').then(metadata).catch(()=>null);
        return {name:entry.name,file,claims};
      }));
      issued.sort((a,b)=>(b.claims?.issuedAt ?? 0)-(a.claims?.issuedAt ?? 0));
      return {admin,current,issuerAvailable,issued,directory:issuedDirectory};
    },
    async issue(days) {
      if (!Number.isInteger(days) || days<1 || days>3650) throw problem('사용 기간은 1일부터 3650일까지 입력하세요.');
      const admin = await authorize();
      const key = await readFile(issuerFile).catch(()=>{throw problem('이 사용자 폴더에서 발급용 개인키를 읽을 수 없습니다.',409);});
      const issuedAt = Date.now();
      const claims = {version:1,product:'snc-workspace',role:'standard',id:randomUUID(),issuedAt,expires:issuedAt+days*86400000};
      if (claims.expires>admin.expires) throw problem('일반 키의 만료일은 관리자 키의 만료일 이내여야 합니다.');
      const signature = sign(null,Buffer.from(JSON.stringify(claims)),key).toString('base64url');
      const publicKey = createPublicKey(await readFile(path.join(root,'config/license-public.pem')));
      if(!verify(null,Buffer.from(JSON.stringify(claims)),publicKey,Buffer.from(signature,'base64url'))){
        throw problem('발급용 개인키가 이 SNC 앱의 공개키와 일치하지 않습니다.',409);
      }
      const file = path.join(issuedDirectory,`standard-${claims.id}.snc-license`);
      await mkdir(issuedDirectory,{recursive:true,mode:0o700});
      await authorize();
      await writeFile(file,JSON.stringify({claims,signature},null,2)+'\n',{flag:'wx',mode:0o600});
      return {file,claims:metadata(claims)};
    },
  };
}
