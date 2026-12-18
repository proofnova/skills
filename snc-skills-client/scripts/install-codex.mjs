// Puts the pinned Codex (codex-version.json) into an app folder's codex/<platform>-<arch>: this copy's by default, or
// --app <folder> (packaging/build.sh). --platform linux-x64|win32-x64|… picks one, --platform all puts in Windows and
// Ubuntu (x64) both, so one copy of the app runs on either and each uses its own; without it, this PC's. A platform
// already there in the right version is not installed again. --quiet says nothing when it is already there
// (codex.sh / codex.cmd run it before each Codex command).
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {codexPin, installCodex, installedCodex, offlineCodex, pinnedLocations} from '../codex-install.mjs';

const args = process.argv.slice(2);
const option = name => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };
const quiet = args.includes('--quiet');
const chosen = option('--platform') ?? `${process.platform}-${process.arch}`;
const keys = chosen === 'all' ? ['linux-x64', 'win32-x64'] : [chosen];
const appDir = path.resolve(option('--app') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
for (const key of keys) {
  const [platform, arch] = key.split('-');
  const ready = await installedCodex({appDir, platform, arch});
  if (ready) { if (!quiet) console.log(`Codex ${codexPin.version} (${key}) 이미 있음: ${ready}`); continue; }
  // The offline clone's package (snc-skills-server/offline) when it is there, else the npm registry.
  const files = await offlineCodex({appDir, platform, arch});
  console.error(`Codex ${codexPin.version} (${key}) ${files ? '오프라인 묶음에서 설치' : '내려받는'} 중…`);
  const binary = await installCodex({dest: pinnedLocations({appDir, platform, arch})[0].folder, platform, arch, files});
  console.error('설치됨: ' + binary);
}
