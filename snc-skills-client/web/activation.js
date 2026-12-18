const server = document.querySelector('#server');
const key = document.querySelector('#license');
const file = document.querySelector('#file');
const status = document.querySelector('#status');
const form = document.querySelector('form');
const controls = [...form.querySelectorAll('button,textarea,input')];
document.querySelector('#choose').addEventListener('click',()=>file.click());
file.addEventListener('change',async ()=>{
  const selected = file.files[0];
  file.value = '';
  if (!selected) return;
  if (selected.size > 4096) {
    status.textContent = '라이선스 파일 크기를 확인하세요.';
    return;
  }
  try {
    key.value = await selected.text();
    status.textContent = '파일을 선택했습니다. 등록하고 시작을 누르세요.';
  } catch { status.textContent = '라이선스 파일을 읽을 수 없습니다.'; }
});
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const payload = JSON.stringify({server:server.value,license:key.value});
  controls.forEach(control=>{control.disabled=true;});
  status.textContent = '라이선스를 확인하고 있습니다.';
  try {
    const token = document.querySelector('meta[name="activation-token"]').content;
    const response = await fetch('/activation/install', {
      method:'POST', headers:{'Content-Type':'application/json','X-SNC-Activation':token}, body:payload,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    key.value = '';
    status.textContent = '등록했습니다. SNC Workspace를 여는 중입니다.';
  } catch (error) {
    status.textContent = error.message || '라이선스를 등록할 수 없습니다.';
    controls.forEach(control=>{control.disabled=false;});
    key.focus();
  }
});
