# PlayMR Anywhere

**⬇ [설치 파일 받기 (Windows · macOS · Linux)](https://github.com/neuropia/playmr-anywhere/releases/latest)** · 📖 [사용 설명서](docs/USER_GUIDE.md)

공연용 MR 재생 시스템. 방송실 PC 한 대에서 앱을 실행하면, 공연자는 같은 Wi-Fi/LAN에 연결된 폰이나 PC 브라우저로 MR 파일을 보냅니다. 인터넷은 필요 없습니다.

```
[공연자 폰/PC 브라우저] ──같은 Wi-Fi/LAN──▶ [방송실 PC 앱] ──▶ 오디오 출력 ──▶ 믹서
   QR 접속 · 팀 생성/참여 · 파일 전송         로컬 서버 + 큐 재생기
```

📖 **처음 쓰는 분은 [사용 설명서](docs/USER_GUIDE.md)부터 보세요.** 설치, 방송실 준비, 공연자 접속, 공연 진행, 폰 제어, 문제 해결까지 화면 사진과 함께 정리되어 있습니다.

## 받는 방법

방송실 PC에만 설치합니다. 공연자는 아무것도 설치하지 않고, 방송실 화면의 QR을 찍어 폰 브라우저로 접속합니다.

| 환경 | 방법 |
|---|---|
| **Windows 10/11** | [릴리스](https://github.com/neuropia/playmr-anywhere/releases/latest)에서 `PlayMR-Anywhere-0.1.9-portable.exe`(설치 없이 실행) 또는 `PlayMR-Anywhere-Setup-0.1.9.exe`(설치형)를 받습니다. 처음 실행할 때 "Windows의 PC 보호" 창이 뜨면 **추가 정보 → 실행**을 누르고, 방화벽 창에서는 **개인·공용 네트워크 모두** 허용합니다. |
| **macOS** (Intel·Apple Silicon) | [릴리스](https://github.com/neuropia/playmr-anywhere/releases/latest)에서 `PlayMR-Anywhere-0.1.9-universal.dmg`를 받아 앱을 응용 프로그램 폴더로 끌어다 놓습니다. Apple 공증을 받은 앱이라 경고 없이 열립니다. **로컬 네트워크**와 **들어오는 네트워크 연결**을 물으면 모두 허용합니다. dmg 대신 `-universal-mac.zip`을 받아 풀어도 됩니다. |
| **Linux** (x64) | [릴리스](https://github.com/neuropia/playmr-anywhere/releases/latest)에서 `PlayMR-Anywhere-0.1.9-linux-x86_64.AppImage`(실행 권한을 주고 바로 실행: `chmod +x` 후 더블클릭) 또는 `PlayMR-Anywhere-0.1.9-linux-amd64.deb`(Debian·Ubuntu 설치형: `sudo apt install ./파일이름.deb`)를 받습니다. 방화벽(ufw 등)을 쓰고 있다면 8080 포트를 열어야 합니다: `sudo ufw allow 8080/tcp` |

방화벽이나 네트워크 접근을 허용하지 않으면 공연자 폰이 접속하지 못합니다. 자세한 준비 과정은 [사용 설명서](docs/USER_GUIDE.md)에 있습니다.

## 소스에서 실행 (개발)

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
  `dist/`에 `PlayMR-Anywhere-x.y.z-universal.dmg`가 생깁니다.
- **GitHub Actions**: Actions 탭 → *Build* → *Run workflow*. Windows·Mac·Linux를 함께 빌드하고, 끝나면 실행 결과 페이지 아래 Artifacts에서 받습니다. (`.github/workflows/build.yml`)

**Apple 서명·공증**: 저장소에 Apple 인증서 비밀값을 넣으면 빌드할 때 Developer ID 서명과 공증까지 해서, 어느 Mac에서든 경고 없이 열립니다. 설정 방법은 [MAC_SIGNING.md](MAC_SIGNING.md). 비밀값이 없으면 아래처럼 ad-hoc 서명만 합니다.

ad-hoc 서명 앱은 Apple 공증은 받지 않았습니다 (공증은 유료 개발자 계정 필요). 그래서 인터넷·AirDrop으로 받은 앱을 처음 열면 **"Apple은 … 악성 코드가 없음을 확인할 수 없습니다"** 창이 뜹니다. *완료*를 누른 뒤 둘 중 하나로 한 번만 허용하면 됩니다.
- **시스템 설정 → 개인정보 보호 및 보안** → 아래쪽 "PlayMR Anywhere이(가) 차단되었습니다" 옆 **그래도 열기** → Mac 암호 입력
- 또는 앱을 응용 프로그램 폴더로 옮긴 뒤 터미널에서
  ```bash
  xattr -cr "/Applications/PlayMR Anywhere.app"
  ```
처음 실행할 때 **들어오는 네트워크 연결**과 **로컬 네트워크** 접근을 허용해야 공연자 폰이 접속할 수 있습니다. 데이터는 `~/Library/Application Support/PlayMR Anywhere/data`에 저장됩니다.

## 릴리스 만들기

아래 두 줄이면 됩니다.

```powershell
npm version patch -m "Release %s"   # 0.1.9 → 0.1.10 (기능 추가는 minor, 큰 변경은 major)
git push --follow-tags              # main과 v0.1.10 태그를 함께 올림 → 릴리스 빌드 시작
```

- `npm version`은 package.json 버전을 올리고, README의 설치 파일 이름 버전도 새 버전으로 바꾼 뒤(`scripts/sync-readme-version.js`) 커밋과 `v` 태그를 한 번에 만듭니다.
- 태그가 올라가면 *Build* 워크플로가 Windows·Mac·Linux를 빌드하고(Mac은 서명·공증 포함), 끝나면 GitHub Releases에 설치 파일 6개를 올립니다. 릴리스 설명은 지난 릴리스 이후의 커밋으로 자동 작성되니, 필요하면 릴리스 페이지에서 고칩니다.
- 태그와 package.json 버전이 다르면 빌드하지 않고 멈춥니다. 태그는 `git tag`로 직접 만들지 말고 `npm version`으로 만드세요.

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

## 문의
사용 중 궁금한 점, 버그, 기능 제안은 [Issues](https://github.com/neuropia/playmr-anywhere/issues)에 남겨 주세요. 오른쪽 위 **New issue**를 누르고 어떤 상황에서 무엇이 안 되는지 적어 주시면 됩니다. 사용 중인 버전(예: 0.1.9)과 운영체제(Windows/Mac)를 함께 적어 주시면 빨리 확인할 수 있습니다.
