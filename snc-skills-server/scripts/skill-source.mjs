import {readFile,realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {problem} from './model.mjs';

export const clientSkillsRoot = root => path.resolve(process.env.SNC_SKILLS_SOURCE || path.join(root,'../snc-skills-client/knowledge/skills'));
export const skillPath = id => `skills/${id}/SKILL.md`;

export async function openSkillSource(directory) {
  try {
    const root=await realpath(directory);
    if((await stat(root)).isDirectory())return root;
  } catch(error) {
    if(error.code!=='ENOENT' && error.code!=='ENOTDIR')throw error;
  }
  throw problem('클라이언트 스킬 원본 폴더를 찾을 수 없습니다. snc-skills-client를 함께 두거나 SNC_SKILLS_SOURCE를 지정하세요.',503);
}

export async function readSkill(root,id) {
  if(typeof id!=='string' || !/^[a-z0-9][a-z0-9-]{0,100}$/u.test(id))throw problem('스킬 ID를 확인하세요.');
  const file=path.join(root,id,'SKILL.md');
  const resolved=await realpath(file);
  if(resolved!==file)throw problem('클라이언트 스킬 원본 경로가 올바르지 않습니다.',409);
  const meta=await stat(resolved);
  if(!meta.isFile()||meta.nlink!==1||meta.size>131072)throw problem('클라이언트 스킬 원본 형식을 확인하세요.',409);
  return readFile(resolved);
}
