// Mac: Apple 인증서가 없을 때만 ad-hoc 서명 (Apple Silicon에서 실행되도록)
// PLAYMR_ADHOC=1 일 때만 동작. 인증서가 있으면 electron-builder가 Developer ID로 서명·공증함.
// electron-builder가 dmg/zip을 만들기 전에 호출됨 (afterPack)
'use strict';
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function (context) {
  if (context.electronPlatformName !== 'darwin') return;
  if (process.env.PLAYMR_ADHOC !== '1') return;
  if (context.appOutDir.endsWith('-temp')) return; // universal 합치기 전 임시 폴더는 건너뜀
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`  • ad-hoc signing  app=${app}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
};
