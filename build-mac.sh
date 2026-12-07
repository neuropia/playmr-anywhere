#!/bin/bash
# PlayMR Anywhere - Mac용 방송실 앱 빌드
# 사용법: 터미널에서 이 폴더로 이동한 뒤  bash build-mac.sh
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js가 없습니다. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행하세요."
  exit 1
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Node.js $NODE_MAJOR 버전입니다. 20 이상이 필요합니다 (https://nodejs.org)."
  exit 1
fi

echo "▶ 필요한 패키지 설치 중… (처음엔 몇 분 걸립니다)"
npm install

echo "▶ Mac 앱 빌드 중…"
npm run dist:mac

DMG=$(ls -t dist/*.dmg 2>/dev/null | head -1)
APP=$(ls -d dist/mac-universal/*.app 2>/dev/null | head -1)
echo
echo "✅ 완료"
[ -n "$DMG" ] && echo "   설치 파일: $DMG"
[ -n "$APP" ] && echo "   바로 실행: open \"$APP\""
echo
echo "다른 Mac에 복사해서 쓸 때 '손상되었습니다'가 뜨면, 응용 프로그램 폴더로 옮긴 뒤:"
echo "   xattr -cr \"/Applications/PlayMR Anywhere.app\""
