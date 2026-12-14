export const reportTemplates = [
  {id:'brief',name:'에디토리얼',description:'이미지 표지와 큰 제목을 쓰는 보고서'},
  {id:'handoff',name:'업무 인계',description:'단계별 담당과 산출물을 따라 읽는 문서'},
  {id:'review',name:'검토 기록',description:'단계 상태와 근거를 구획한 검토 문서'},
  {id:'summary',name:'임원 요약',description:'핵심 지표를 크게 보여 주고 본문을 간결하게 배치한 보고서'},
  {id:'technical',name:'테크 브리프',description:'기술 변경과 검증 근거를 읽기 쉬운 구성으로 정리한 문서'},
  {id:'formal',name:'포멀 보고',description:'중앙 제목과 절제된 구분선을 사용하는 대외 보고서'},
];

export const defaultReportTemplate = reportTemplates[0].id;
export const hasReportTemplate = id => reportTemplates.some(template=>template.id === id);
