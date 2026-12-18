// SNC console attachments and automatic source selection omit private runtime data.
const privateParts = new Set([
  '.local','runtime','.runtime','.workbench','.codex-attachments','snc-license-keys',
  'memory','session','sessions','credentials','secrets','cookies','production','data',
  'node_modules','.git','__pycache__','.pytest_cache','.venv','.skill-links',
  'local-preserved','cache','.cache','logs','history','backup','backups','private',
]);
export function isProtectedSourcePath(relative){
  return relative.replaceAll('\\','/').toLowerCase().split('/').some(part=>
    privateParts.has(part)||/^\.(?:env|config)(?:[._~-]|$)/u.test(part)||
    /\.(?:key|pem|snc-license|log|jsonl)$/u.test(part)||part.startsWith('.tmp'));
}
