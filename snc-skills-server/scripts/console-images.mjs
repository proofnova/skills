import { createHash } from 'node:crypto';
import { ConsoleProblem } from './console-operations.mjs';

const maxImageBytes = 2 * 1024 * 1024;
const maxTotalBytes = 4 * 1024 * 1024;
export const consoleSendLimit = 6 * 1024 * 1024;

const signatures = new Map([
  ['image/png', bytes => bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'],
  ['image/jpeg', bytes => bytes.subarray(0, 3).toString('hex') === 'ffd8ff'],
  ['image/webp', bytes => bytes.toString('hex', 0, 4) === '52494646' && bytes.toString('hex', 8, 12) === '57454250'],
]);

export function readConsoleImages(input = []) {
  const invalid = () => { throw new ConsoleProblem('CONSOLE_INVALID_IMAGE'); };
  if (!Array.isArray(input) || input.length > 4) invalid();
  let total = 0;
  return input.map(image => {
    if (!image || typeof image.name !== 'string' || !image.name.trim() || image.name.length > 140 ||
        /[\\/\x00-\x1f\x7f]/u.test(image.name) || typeof image.base64 !== 'string' ||
        !image.base64.length || image.base64.length > Math.ceil(maxImageBytes / 3) * 4) invalid();
    const matchesFormat = signatures.get(image.mime);
    if (!matchesFormat) invalid();
    const bytes = Buffer.from(image.base64, 'base64');
    total += bytes.length;
    if (bytes.length > maxImageBytes || total > maxTotalBytes ||
        bytes.toString('base64') !== image.base64 || !matchesFormat(bytes)) invalid();
    return {
      url: `data:${image.mime};base64,${image.base64}`,
      evidence: { name: image.name, mime: image.mime, bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex') },
    };
  });
}
