# PlayMR Anywhere

공연용 MR 재생 시스템. 방송실 PC 한 대에서 앱을 실행하면, 공연자는 같은 Wi-Fi/LAN에 연결된 폰이나 PC 브라우저로 MR 파일을 보냅니다. 인터넷은 필요 없습니다.

```
[공연자 폰/PC 브라우저] ──같은 Wi-Fi/LAN──▶ [방송실 PC 앱] ──▶ 오디오 출력 ──▶ 믹서
   QR 접속 · 팀 생성/참여 · 파일 전송         로컬 서버 + 큐 재생기
```

## 실행

```powershell
npm install
npm start          # 방송실 앱 (Electron)
npm run server     # 서버만 실행 (개발용, 브라우저에서 http://127.0.0.1:8080/console)
npm run dist       # Windows 설치 파일/포터블 exe 생성 (dist/)
```

> Node 24에서는 `npm install` 때 Electron 바이너리 압축 해제가 멈출 수 있습니다. 이때는 캐시된 zip을 직접 풉니다.
> `%LOCALAPPDATA%\electron\Cache\...\electron-v33*-win32-x64.zip` → `node_modules/electron/dist`, 그리고 `node_modules/electron/path.txt`에 `electron.exe`를 적습니다.

## Mac용 빌드
Mac 앱(.dmg / .zip, Intel·Apple Silicon 공용)은 **Mac에서만** 만들 수 있습니다. 둘 중 하나로 빌드합니다.

- **Mac에서 직접**: 이 폴더를 Mac에 복사한 뒤 터미널에서 (Node 20 이상 필요)
  ```bash
  bash build-mac.sh   # Node 확인 → npm install → npm run dist:mac
  ```
  `dist/`에 `PlayMR Anywhere-x.y.z-universal.dmg`가 생깁니다.
- **GitHub Actions**: 이 폴더를 GitHub 저장소에 올리고 Actions 탭 → *Build Mac app* → *Run workflow*. 끝나면 Artifacts에서 받습니다. (`.github/workflows/build-mac.yml`)

서명·공증을 하지 않은 앱이라, 인터넷에서 받은 경우 처음 열 때 "손상되었기 때문에 열 수 없습니다"가 뜰 수 있습니다. 앱을 응용 프로그램 폴더로 옮긴 뒤 터미널에서 한 번 실행하세요.
```bash
xattr -cr "/Applications/PlayMR Anywhere.app"
```
처음 실행할 때 **들어오는 네트워크 연결**과 **로컬 네트워크** 접근을 허용해야 공연자 폰이 접속할 수 있습니다. 데이터는 `~/Library/Application Support/PlayMR Anywhere/data`에 저장됩니다.

## 구성

| 파일 | 역할 |
|---|---|
| `src/main.js` | Electron 창. 종료 확인, 절전 방지, 오디오 장치 권한 처리 |
| `src/server.js` | 로컬 HTTP 서버: 팀/곡 API, 업로드, 미디어(Range) 전송, SSE 실시간 알림 |
| `public/console.*` | 방송실 콘솔 (loopback에서만 열림) |
| `public/performer.*` | 공연자 화면 (모바일 우선) |

데이터는 `%APPDATA%\PlayMR Anywhere\data`에 저장됩니다(`state.json`, `media/`).

## 권한 모델
- **방송실 콘솔**(`/console`, `/media/*`, `/api/console/*`)은 같은 PC(127.0.0.1)에서만 접근할 수 있습니다.
- **공연자**는 팀을 만들 때 받는 토큰으로 자기 팀만 수정할 수 있습니다. 팀원은 4자리 팀 코드로 같은 팀에 참여합니다.
- 팀 삭제와 행사 초기화는 방송실에서만 할 수 있습니다.

## 방송실 콘솔 단축키
| 키 | 동작 |
|---|---|
| Space / Enter | 다음 곡 재생 (재생 중이면 무시) |
| P | 일시정지/재개 |
| F | 3초 페이드아웃 |
| Esc | 즉시 정지 |
| ↑ / ↓ | 다음 곡 선택 |
| A | "다음" 곡의 "↪ 이어서" 켜기/끄기. 켜진 곡은 앞 곡이 끝나면 자동으로 시작됨(재생 불가 곡은 건너뜀). 곡마다 따로 저장됨 |

## 로드맵
- [x] 1단계: 방송실 앱 + 공연자 LAN 전송, 여러 팀 지원
- [ ] 2단계: 구글 드라이브 등 클라우드 연동 (공연자가 드라이브에서 고르기, 방송실이 미리 받아두기)
- [ ] 무음 구간 자동 건너뛰기, 파형 표시, 공연 순서표 출력
