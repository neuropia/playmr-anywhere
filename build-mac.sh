#!/bin/bash
# PlayMR Anywhere - Mac용 방송실 앱 빌드
# 사용법: 터미널에서 이 폴더로 이동한 뒤  bash build-mac.sh
#
# 키체인에 "Developer ID Application" 인증서가 있으면 그것으로 서명합니다.
# 이때 APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID 환경 변수가 있으면 Apple 공증까지 받습니다.
# 인증서가 없으면 ad-hoc 서명만 합니다 (다른 Mac에서 처음 열 때 "그래도 열기" 필요).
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
if security find-identity -v -p codesigning 2>/dev/null | grep -q "Developer ID Application"; then
  echo "  Developer ID 인증서로 서명합니다"
  if [ -n "$APPLE_ID" ] && [ -n "$APPLE_APP_SPECIFIC_PASSWORD" ] && [ -n "$APPLE_TEAM_ID" ]; then
    echo "  Apple 공증도 받습니다 (몇 분 걸립니다)"
    npx electron-builder --mac --publish never -c.mac.notarize=true
  else
    npx electron-builder --mac --publish never
  fi
else
  echo "  Developer ID 인증서가 없어 ad-hoc 서명만 합니다"
  CSC_IDENTITY_AUTO_DISCOVERY=false PLAYMR_ADHOC=1 npx electron-builder --mac --publish never
fi

DMG=$(ls -t dist/*.dmg 2>/dev/null | head -1)
APP=$(ls -d dist/mac-universal/*.app 2>/dev/null | head -1)
echo
echo "✅ 완료"
[ -n "$DMG" ] && echo "   설치 파일: $DMG"
[ -n "$APP" ] && echo "   바로 실행: open \"$APP\""
