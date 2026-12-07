// PlayMR Anywhere - 방송실 PC 앱 (Electron)
'use strict';
const path = require('path');
const { app, BrowserWindow, dialog, powerSaveBlocker, session, shell } = require('electron');
const { createServer } = require('./server');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
// 폰 제어·이어서 재생은 방송실 PC를 클릭하지 않아도 소리가 나야 함
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let win = null;
let srv = null;
let port = 8080;

async function start() {
  srv = createServer({ dataDir: path.join(app.getPath('userData'), 'data') });
  try {
    port = await srv.listen(8080);
  } catch (e) {
    dialog.showErrorBox('서버 시작 실패', `네트워크 포트를 열 수 없습니다.\n${e.message}`);
    app.quit();
    return;
  }

  // 오디오 출력 장치 이름 조회/선택에 필요한 권한만 허용
  const allowed = new Set(['media', 'speaker-selection']);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));

  // 공연 중 절전/화면보호기로 재생이 끊기지 않도록
  powerSaveBlocker.start('prevent-app-suspension');

  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 640,
    backgroundColor: '#0f1115',
    title: 'PlayMR Anywhere - 방송실',
    autoHideMenuBar: true,
    webPreferences: { backgroundThrottling: false, contextIsolation: true, sandbox: true },
  });
  win.loadURL(`http://127.0.0.1:${port}/console`);
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
  });

  // 실수로 창을 닫아 공연이 끊기는 것을 방지
  win.on('close', e => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['종료', '취소'], defaultId: 1, cancelId: 1,
      title: '종료 확인', message: 'PlayMR을 종료할까요?', detail: '재생 중인 MR이 멈추고, 공연자 접속도 끊어집니다.',
    });
    if (r !== 0) e.preventDefault();
  });
  win.on('closed', () => { win = null; });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(start);
app.on('window-all-closed', async () => { if (srv) await srv.close(); app.quit(); });
