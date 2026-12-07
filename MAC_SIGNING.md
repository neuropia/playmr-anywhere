# Mac 앱 Apple 서명·공증 설정

GitHub 저장소에 아래 **비밀값(Secrets) 5개**를 넣으면, 이후 *Build* 워크플로가 돌 때마다(태그를 올리거나 직접 실행) Developer ID로 서명하고 Apple 공증까지 받습니다. 그러면 어느 Mac에서 받아도 경고 없이 바로 열립니다.

> 이 값들은 비밀번호·인증서라서 **직접** 넣어야 합니다. GitHub에 넣은 값은 다시 볼 수 없고, 빌드할 때만 사용됩니다.

| 이름 | 내용 |
|---|---|
| `CSC_LINK` | Developer ID Application 인증서(.p12)를 base64로 바꾼 문자열 |
| `CSC_KEY_PASSWORD` | .p12를 내보낼 때 정한 암호 |
| `APPLE_ID` | 개발자 계정 Apple ID (이메일) |
| `APPLE_APP_SPECIFIC_PASSWORD` | Apple ID의 **앱 암호** (일반 암호 아님) |
| `APPLE_TEAM_ID` | 팀 ID (10자리 영문·숫자) |

## 1. Developer ID Application 인증서 만들기 (Mac에서)
이미 키체인에 "Developer ID Application: 이름 (팀ID)" 인증서가 있으면 2단계로 건너뜁니다.

가장 쉬운 방법은 **Xcode**입니다.
1. Xcode → 설정(Settings) → Accounts → 개발자 Apple ID 선택 → **Manage Certificates…**
2. 왼쪽 아래 **＋** → **Developer ID Application**

> Developer ID 인증서는 팀의 **Account Holder**(계정 소유자)만 만들 수 있습니다.

## 2. 인증서를 .p12로 내보내기
1. **키체인 접근(Keychain Access)** → 로그인 → *내 인증서*
2. "Developer ID Application: …" 항목을 오른쪽 클릭 → **내보내기** → 형식 *개인 정보 교환(.p12)*
3. 저장할 때 **암호**를 정합니다 → 이 암호가 `CSC_KEY_PASSWORD`
4. 터미널에서 base64로 바꿔 클립보드에 복사 → 이 값이 `CSC_LINK`
   ```bash
   base64 -i ~/Desktop/DeveloperID.p12 | pbcopy
   ```

## 3. 앱 암호 만들기
1. https://account.apple.com → 로그인 → **로그인 및 보안** → **앱 암호**
2. 이름(예: `PlayMR notarize`)을 넣고 생성 → 나온 `xxxx-xxxx-xxxx-xxxx`가 `APPLE_APP_SPECIFIC_PASSWORD`

## 4. 팀 ID 확인
https://developer.apple.com/account → **멤버십 세부 사항(Membership details)** → *팀 ID*

## 5. GitHub에 넣기
https://github.com/neuropia/playmr-anywhere/settings/secrets/actions → **New repository secret**으로 위 5개를 하나씩 추가합니다. 이름은 표와 **똑같이** 적어야 합니다.

(터미널에 `gh`가 있다면 `gh secret set CSC_LINK -R neuropia/playmr-anywhere` 처럼 입력해도 됩니다. 값은 화면에 입력하라고 물어봅니다.)

## 6. 빌드
Actions → **Build** → **Run workflow** (또는 `v` 태그 푸시). 공증 때문에 평소보다 몇 분 더 걸립니다.
실행 기록의 *Check signature* 단계에 `accepted` / `source=Notarized Developer ID`가 보이면 성공입니다.

## 다 쓴 뒤
- 바탕화면 등에 남은 .p12 파일은 지워 두세요 (인증서는 키체인에 남아 있습니다).
- 인증서는 5년, 앱 암호는 직접 지울 때까지 유효합니다. 바꾸면 GitHub의 값도 바꿔 주세요.
