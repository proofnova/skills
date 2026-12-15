import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {defaultReportTemplate,hasReportTemplate} from './web/report-templates.mjs';

const kindNames = {project:'프로젝트',employee:'직원',workflow:'업무',task:'업무 기록',document:'문서'};
const escape = value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

function normalizeReport(input) {
  const invalid = ()=>{throw new Error('PDF로 저장할 문서 정보를 확인하세요.');};
  const text = (value,limit=500) => typeof value === 'string' && value.length <= limit ? value.trim() : invalid();
  const items = (value,limit,map) => Array.isArray(value) && value.length <= limit ? value.map(map) : invalid();
  if (!input || !Object.hasOwn(kindNames,input.kind) || !input.title) invalid();
  const field = item => ({label:text(item?.label),value:text(item?.value,16000)});
  return {kind:input.kind,title:text(input.title),summary:text(input.summary,12000),
    facts:items(input.facts,12,field),sections:items(input.sections,180,section=>({
      heading:text(section?.heading),rows:items(section?.rows,250,row=>({title:text(row?.title),fields:items(row?.fields,32,field)})),
    }))};
}

export function renderReport(report, template, stamp = new Intl.DateTimeFormat('sv-SE').format(new Date())) {
  if (!hasReportTemplate(template)) throw new Error('PDF 양식을 확인하세요.');
  const details = input=>input.length ? `<dl>${input.map(({label,value})=>`<div${value.length>500?' class="report-long-field"':''}><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>` : '';
  const sections = report.sections.map(({heading,rows})=>`<section><h2>${escape(heading)}</h2>${rows.map(row=>`<article><h3>${escape(row.title)}</h3>${details(row.fields)}</article>`).join('')}</section>`).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escape(report.title)}</title><link rel="stylesheet" href="/report-print.css"></head><body class="report-${template}"><main><header class="report-head"><div class="report-art" aria-hidden="true"></div><div class="report-meta"><strong>SNC</strong><span>${kindNames[report.kind]} · <time>${escape(stamp)}</time></span></div><div class="report-intro"><h1>${escape(report.title)}</h1>${report.summary ? `<p>${escape(report.summary)}</p>` : ''}</div></header><div class="report-facts">${details(report.facts)}</div>${sections}</main></body></html>`;
}

async function atomicWrite(file, data) {
  const temp = path.join(path.dirname(file),`.snc-pdf-${randomUUID()}.tmp`);
  try { await writeFile(temp,data,{flag:'wx',mode:0o600}); await rename(temp,file); }
  finally { await unlink(temp).catch(()=>{}); }
}

export function createReportService({directory,chooseFile,print}) {
  const file = path.join(directory,'document-preferences.json');
  let exporting = false;
  async function preferences() {
    try {
      const template = JSON.parse(await readFile(file,'utf8'))?.template;
      if (hasReportTemplate(template)) return {template};
    } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
    return {template:defaultReportTemplate};
  }

  return {
    preferences,
    async select(template) {
      if (!hasReportTemplate(template)) throw new Error('PDF 양식을 확인하세요.');
      await mkdir(directory,{recursive:true,mode:0o700});
      await atomicWrite(file,JSON.stringify({template}));
      return {template};
    },
    // A report as PDF bytes in the chosen template, without asking where to save it (Codex saves it in the work folder).
    async render(input) {
      const report = normalizeReport(input);
      const {template} = await preferences();
      return {bytes:await print(renderReport(report,template)),template};
    },
    async export(input) {
      if (exporting) throw new Error('다른 PDF를 저장하는 중입니다.');
      const report = normalizeReport(input);
      exporting = true;
      try {
        const {template} = await preferences();
        const title = report.title.replace(/[<>:"/\\|?*\x00-\x1f]/gu,' ').trim().slice(0,85) || kindNames[report.kind];
        const selected = await chooseFile(`SNC ${title}.pdf`);
        if (!selected) return {saved:false};
        const target = path.extname(selected).toLowerCase() === '.pdf' ? selected : selected+'.pdf';
        const bytes = await print(renderReport(report,template));
        await atomicWrite(target,bytes);
        return {saved:true,template};
      } finally { exporting = false; }
    },
  };
}
