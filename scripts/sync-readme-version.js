// `npm version <새 버전>`이 package.json 버전을 올린 직후 실행됩니다 (package.json의 "version" 스크립트).
// README의 `코드` 표기 중 릴리스 파일 이름(제품 이름이 들어간 것)과 `git tag v…` 예시의 버전을 새 버전으로 바꿉니다.
// 이전 버전은 아직 커밋되지 않은 HEAD의 package.json에서 읽습니다. 직접 실행할 때는 이전 버전을 인자로 줄 수 있습니다:
//   node scripts/sync-readme-version.js 0.1.9
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const next = pkg.version;
const prev = process.argv[2]
  || JSON.parse(execSync('git show HEAD:package.json', { cwd: root, encoding: 'utf8' })).version;

if (prev === next) {
  console.log(`README: 버전이 그대로입니다 (${next})`);
  process.exit(0);
}

const prefix = ((pkg.build && pkg.build.productName) || pkg.name).replace(/\s+/g, '-');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ver = new RegExp(`(?<![\\d.])${esc(prev)}(?!\\d)`, 'g');

const file = path.join(root, 'README.md');
let count = 0;
const text = fs.readFileSync(file, 'utf8').replace(/`[^`\n]+`/g, span =>
  span.includes(prefix) || /^`git tag v/.test(span)
    ? span.replace(ver, () => { count++; return next; })
    : span);
fs.writeFileSync(file, text);
console.log(`README: ${prev} → ${next} (${count}곳)`);
