// PlayMR Anywhere - 방송실 PC에서 동작하는 로컬 서버
// - 공연자(폰/PC 브라우저)는 LAN으로 접속해 MR 파일을 전송
// - 방송실 콘솔(같은 PC, loopback)만 재생/관리 권한을 가짐
'use strict';

const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1GB / 파일
const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.oga', '.opus', '.wma', '.aif', '.aiff', '.mp4', '.webm']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.webm': 'audio/webm',
  '.wma': 'audio/x-ms-wma',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
};

// CRC32 (업로드 무결성 확인용, 공연자 화면과 같은 알고리즘)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32Update(crc, buf) {
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return crc;
}
const HEAD_CHECK_BYTES = 64 * 1024;

const newId = () => crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(18).toString('base64url');

function isLoopback(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function lanAddresses() {
  const out = [];
  const virtual = /vEthernet|VMware|VirtualBox|Hyper-V|WSL|Loopback|Docker|vboxnet|Tailscale|ZeroTier|^utun|^awdl|^llw|^anpi|^gif|^stf/i;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      out.push({ name, address: a.address, score: (priv ? 2 : 0) + (virtual.test(name) ? -3 : 0) + (/Wi-?Fi|무선|Wireless|Local Area Connection\*|^en0$|^bridge/i.test(name) ? 1 : 0) });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.mediaDir = path.join(dataDir, 'media');
    this.file = path.join(dataDir, 'state.json');
    fs.mkdirSync(this.mediaDir, { recursive: true });
    this.state = { version: 1, acceptingUploads: true, teams: [], nowPlaying: null };
    try {
      const loaded = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      Object.assign(this.state, loaded);
    } catch { /* 첫 실행 */ }
    this._saveTimer = null;
  }
  touch() {
    this.state.version++;
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.saveNow(), 300);
  }
  saveNow() {
    clearTimeout(this._saveTimer);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.file);
  }
  team(id) { return this.state.teams.find(t => t.id === id); }
  findTrack(trackId) {
    for (const t of this.state.teams) {
      const tr = t.tracks.find(x => x.id === trackId);
      if (tr) return { team: t, track: tr };
    }
    return null;
  }
  uniqueCode() {
    for (;;) {
      const c = String(Math.floor(1000 + Math.random() * 9000));
      if (!this.state.teams.some(t => t.code === c)) return c;
    }
  }
  createTeam(name) {
    const team = {
      id: newId(),
      name: String(name || '').trim().slice(0, 60) || `팀 ${this.state.teams.length + 1}`,
      code: this.uniqueCode(),
      token: newToken(),
      createdAt: Date.now(),
      tracks: [],
    };
    this.state.teams.push(team);
    this.touch();
    return team;
  }
  async removeTrackFile(track) {
    try { await fsp.unlink(path.join(this.mediaDir, track.stored)); } catch { /* 이미 없음 */ }
  }
}

function publicTeam(t, { withTracks = true, withSecrets = false } = {}) {
  const o = { id: t.id, name: t.name, trackCount: t.tracks.length, remote: !!t.remote };
  if (withSecrets) { o.code = t.code; }
  if (withTracks) {
    o.tracks = t.tracks.map(tr => ({
      id: tr.id, title: tr.title, fileName: tr.fileName, size: tr.size,
      duration: tr.duration || null, note: tr.note || '', addedAt: tr.addedAt, bad: !!tr.bad, chain: !!tr.chain,
    }));
  }
  return o;
}

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readJson(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('요청이 너무 큽니다'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('잘못된 JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function serveFile(req, res, filePath, { download = false } = {}) {
  let stat;
  try { stat = fs.statSync(filePath); } catch { return send(res, 404, 'Not found'); }
  if (!stat.isFile()) return send(res, 404, 'Not found');
  const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': download ? 'no-store' : 'no-cache' };
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let end = m && m[2] ? parseInt(m[2], 10) : stat.size - 1;
    if (m && !m[1] && m[2]) { start = Math.max(0, stat.size - parseInt(m[2], 10)); end = stat.size - 1; }
    if (start >= stat.size || end >= stat.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(filePath, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...base, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
}

function createServer({ dataDir, log = console.log }) {
  const store = new Store(dataDir);
  const clients = new Set(); // SSE
  const consoles = new Set(); // 방송실 콘솔의 SSE (폰 제어 명령 전달용)

  function pulse() {
    const s = store.state;
    const msg = `event: pulse\ndata: ${JSON.stringify({ version: s.version, acceptingUploads: s.acceptingUploads, nowPlaying: s.nowPlaying })}\n\n`;
    for (const c of clients) c.write(msg);
  }
  const changed = () => { store.touch(); pulse(); };

  // 팀 권한: 해당 팀 토큰 또는 방송실 콘솔(loopback)
  function authTeam(req, teamId) {
    const team = store.team(teamId);
    if (!team) return { error: [404, { error: '팀을 찾을 수 없습니다' }] };
    if (isLoopback(req)) return { team, console: true };
    const tok = req.headers['x-team-token'];
    if (tok && typeof tok === 'string' && crypto.timingSafeEqual(
      crypto.createHash('sha256').update(tok).digest(),
      crypto.createHash('sha256').update(team.token).digest())) return { team, console: false };
    return { error: [403, { error: '이 팀에 대한 권한이 없습니다. 팀 코드로 다시 참여하세요.' }] };
  }

  async function handleUpload(req, res, team, isConsole) {
    if (!isConsole && !store.state.acceptingUploads) {
      req.resume();
      return send(res, 423, { error: '방송실에서 파일 받기를 잠시 멈췄습니다.' });
    }
    let fileName = 'audio';
    try { fileName = decodeURIComponent(String(req.headers['x-filename'] || 'audio')); } catch { /* keep */ }
    fileName = path.basename(fileName).slice(0, 200);
    const ext = path.extname(fileName).toLowerCase();
    if (!AUDIO_EXT.has(ext)) {
      req.resume();
      return send(res, 415, { error: `지원하지 않는 형식입니다 (${ext || '확장자 없음'}). mp3, wav, m4a, flac 등을 보내주세요.` });
    }
    const declared = parseInt(req.headers['content-length'] || '0', 10);
    if (declared > MAX_UPLOAD_BYTES) { req.resume(); return send(res, 413, { error: '파일이 너무 큽니다 (최대 1GB)' }); }

    const id = newId();
    const stored = id + ext;
    const tmp = path.join(store.mediaDir, stored + '.part');
    const out = fs.createWriteStream(tmp);
    let size = 0; let aborted = false;
    let crc = 0xFFFFFFFF;
    let headNonZero = false; // 앞부분 64KB에 0이 아닌 바이트가 있는지
    req.on('data', c => {
      if (!headNonZero && size < HEAD_CHECK_BYTES) {
        const n = Math.min(c.length, HEAD_CHECK_BYTES - size);
        for (let i = 0; i < n; i++) if (c[i] !== 0) { headNonZero = true; break; }
      }
      crc = crc32Update(crc, c);
      size += c.length;
      if (size > MAX_UPLOAD_BYTES && !aborted) { aborted = true; req.unpipe(out); out.destroy(); req.destroy(); }
    });
    req.pipe(out);
    await new Promise(resolve => { out.on('close', resolve); req.on('aborted', () => { aborted = true; out.destroy(); }); });
    if (aborted || size === 0) {
      try { await fsp.unlink(tmp); } catch { /* ignore */ }
      if (!res.headersSent && !res.destroyed) send(res, 400, { error: '전송이 중단되었거나 빈 파일입니다' });
      return;
    }
    // iOS 등에서 아직 다운로드되지 않은 파일은 크기만 맞고 내용이 0으로 채워져 올 수 있음
    if (!headNonZero) {
      try { await fsp.unlink(tmp); } catch { /* ignore */ }
      log(`[upload] 거부(빈 데이터) ${team.name} ← ${fileName}`);
      return send(res, 422, { error: '파일 내용이 비어 있습니다. iCloud 등에서 아직 다운로드되지 않은 파일일 수 있어요. 기기에 다운로드한 뒤 다시 보내주세요.', code: 'blank' });
    }
    const expected = String(req.headers['x-crc32'] || '').toLowerCase();
    const actual = ((crc ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0');
    if (expected && expected !== actual) {
      try { await fsp.unlink(tmp); } catch { /* ignore */ }
      log(`[upload] 거부(체크섬 불일치) ${team.name} ← ${fileName}`);
      return send(res, 422, { error: '전송 중 파일이 손상되었습니다. 다시 보내주세요.', code: 'crc' });
    }
    await fsp.rename(tmp, path.join(store.mediaDir, stored));
    let title = '';
    try { title = decodeURIComponent(String(req.headers['x-title'] || '')); } catch { /* keep */ }
    const track = {
      id, stored, fileName, size,
      title: (title || path.basename(fileName, ext)).slice(0, 120),
      note: '', addedAt: Date.now(), duration: null,
    };
    // 같은 팀이 업로드 도중 삭제되었을 수 있음
    if (!store.team(team.id)) { await store.removeTrackFile(track); return send(res, 410, { error: '팀이 삭제되었습니다' }); }
    team.tracks.push(track);
    log(`[upload] ${team.name} ← ${fileName} (${(size / 1048576).toFixed(1)}MB)`);
    changed();
    send(res, 201, { track: publicTeam({ tracks: [track] }).tracks[0] });
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const M = req.method;
    const local = isLoopback(req);
    let m;

    // ---------- 정적 페이지 ----------
    if (M === 'GET' && (p === '/' || p === '/index.html')) return serveFile(req, res, path.join(PUBLIC_DIR, 'performer.html'));
    if (M === 'GET' && p === '/console') {
      if (!local) return send(res, 403, '방송실 콘솔은 방송실 PC에서만 열 수 있습니다.');
      return serveFile(req, res, path.join(PUBLIC_DIR, 'console.html'));
    }
    if ((M === 'GET' || M === 'HEAD') && p.startsWith('/static/')) {
      const rel = path.normalize(p.slice('/static/'.length)).replace(/^([.][.][\\/])+/, '');
      const fp = path.join(PUBLIC_DIR, rel);
      if (!fp.startsWith(PUBLIC_DIR)) return send(res, 403, 'Forbidden');
      return serveFile(req, res, fp);
    }

    // ---------- 실시간 알림 (SSE) ----------
    if (M === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      clients.add(res);
      if (local && url.searchParams.get('role') === 'console') consoles.add(res);
      const s = store.state;
      res.write(`event: pulse\ndata: ${JSON.stringify({ version: s.version, acceptingUploads: s.acceptingUploads, nowPlaying: s.nowPlaying })}\n\n`);
      const ka = setInterval(() => res.write(': ka\n\n'), 15000);
      req.on('close', () => { clearInterval(ka); clients.delete(res); consoles.delete(res); });
      return;
    }

    // ---------- 공연자 API ----------
    if (M === 'GET' && p === '/api/public/state') {
      const s = store.state;
      return send(res, 200, {
        acceptingUploads: s.acceptingUploads,
        nowPlaying: s.nowPlaying,
        teams: s.teams.map(t => publicTeam(t, { withTracks: false })),
      });
    }
    if (M === 'POST' && p === '/api/teams') {
      if (!local && !store.state.acceptingUploads) return send(res, 423, { error: '방송실에서 새 팀 등록을 잠시 멈췄습니다.' });
      const body = await readJson(req);
      const team = store.createTeam(body.name);
      log(`[team] 새 팀: ${team.name} (코드 ${team.code})`);
      pulse();
      return send(res, 201, { team: publicTeam(team, { withSecrets: true }), token: team.token });
    }
    if (M === 'POST' && p === '/api/teams/join') {
      const body = await readJson(req);
      const team = store.state.teams.find(t => t.code === String(body.code || '').trim());
      if (!team) return send(res, 404, { error: '팀 코드를 찾을 수 없습니다' });
      return send(res, 200, { team: publicTeam(team, { withSecrets: true }), token: team.token });
    }
    if ((m = /^\/api\/teams\/([\w-]+)$/.exec(p))) {
      const a = authTeam(req, m[1]); if (a.error) return send(res, ...a.error);
      if (M === 'GET') return send(res, 200, { team: publicTeam(a.team, { withSecrets: true }) });
      if (M === 'PATCH') {
        const body = await readJson(req);
        if (typeof body.name === 'string' && body.name.trim()) a.team.name = body.name.trim().slice(0, 60);
        if (a.console && typeof body.remote === 'boolean') a.team.remote = body.remote;
        changed();
        return send(res, 200, { team: publicTeam(a.team, { withSecrets: true }) });
      }
      if (M === 'DELETE') {
        if (!a.console) return send(res, 403, { error: '팀 삭제는 방송실에서만 가능합니다' });
        for (const tr of a.team.tracks) await store.removeTrackFile(tr);
        store.state.teams = store.state.teams.filter(t => t !== a.team);
        changed();
        return send(res, 200, { ok: true });
      }
    }
    if ((m = /^\/api\/teams\/([\w-]+)\/tracks$/.exec(p)) && M === 'POST') {
      const a = authTeam(req, m[1]); if (a.error) { req.resume(); return send(res, ...a.error); }
      return handleUpload(req, res, a.team, a.console);
    }
    // 폰에서 자기 팀 MR 재생 제어 (방송실에서 이 팀에 '폰 제어'를 켠 경우만)
    if ((m = /^\/api\/teams\/([\w-]+)\/remote$/.exec(p)) && M === 'POST') {
      const a = authTeam(req, m[1]); if (a.error) return send(res, ...a.error);
      const team = a.team;
      if (!team.remote) return send(res, 403, { error: '방송실에서 이 팀의 폰 제어를 허용하지 않았습니다' });
      const body = await readJson(req);
      const action = String(body.action || '');
      if (!['play', 'pause', 'resume', 'stop', 'fade', 'seek'].includes(action)) return send(res, 400, { error: '알 수 없는 명령입니다' });
      const pos = Number(body.pos);
      if (action === 'seek' && !(Number.isFinite(pos) && pos >= 0)) return send(res, 400, { error: '잘못된 위치입니다' });
      if (!consoles.size) return send(res, 503, { error: '방송실 콘솔이 열려 있지 않습니다' });
      const np = store.state.nowPlaying;
      const active = np && (np.status === 'playing' || np.status === 'paused');
      let track = null;
      if (action === 'play') {
        track = team.tracks.find(t => t.id === body.trackId);
        if (!track) return send(res, 404, { error: '곡을 찾을 수 없습니다' });
        if (track.bad) return send(res, 422, { error: '재생할 수 없는 파일입니다. 다시 보내주세요.' });
        if (active && np.teamId !== team.id) return send(res, 409, { error: `지금 다른 팀(${np.teamName}) 곡이 재생 중입니다` });
      } else if (!active || np.teamId !== team.id) {
        return send(res, 409, { error: '지금 재생 중인 우리 팀 곡이 없습니다' });
      }
      const msg = `event: remote\ndata: ${JSON.stringify({ action, teamId: team.id, trackId: track ? track.id : null, pos: action === 'seek' ? pos : undefined })}\n\n`;
      for (const c of consoles) c.write(msg);
      log(`[remote] ${team.name}: ${action}${track ? ' ' + track.title : ''}`);
      return send(res, 200, { ok: true });
    }
    if ((m = /^\/api\/teams\/([\w-]+)\/order$/.exec(p)) && M === 'PUT') {
      const a = authTeam(req, m[1]); if (a.error) return send(res, ...a.error);
      const body = await readJson(req);
      const ids = Array.isArray(body.trackIds) ? body.trackIds : [];
      const byId = new Map(a.team.tracks.map(t => [t.id, t]));
      const next = ids.map(id => byId.get(id)).filter(Boolean);
      for (const t of a.team.tracks) if (!next.includes(t)) next.push(t);
      a.team.tracks = next;
      changed();
      return send(res, 200, { ok: true });
    }
    if ((m = /^\/api\/teams\/([\w-]+)\/tracks\/([\w-]+)$/.exec(p))) {
      const a = authTeam(req, m[1]); if (a.error) return send(res, ...a.error);
      const track = a.team.tracks.find(t => t.id === m[2]);
      if (!track) return send(res, 404, { error: '곡을 찾을 수 없습니다' });
      if (M === 'PATCH') {
        const body = await readJson(req);
        if (typeof body.title === 'string' && body.title.trim()) track.title = body.title.trim().slice(0, 120);
        if (typeof body.note === 'string') track.note = body.note.slice(0, 300);
        if (a.console && typeof body.duration === 'number' && isFinite(body.duration)) { track.duration = body.duration; track.bad = false; }
        if (a.console && typeof body.bad === 'boolean') track.bad = body.bad;
        // 이어서 재생: 방송실, 또는 방송실이 '폰 제어'를 허용한 팀
        if ((a.console || a.team.remote) && typeof body.chain === 'boolean') track.chain = body.chain;
        changed();
        return send(res, 200, { ok: true });
      }
      if (M === 'DELETE') {
        const np = store.state.nowPlaying;
        if (np && np.trackId === track.id && np.status === 'playing' && !a.console) {
          return send(res, 409, { error: '지금 재생 중인 곡은 삭제할 수 없습니다' });
        }
        a.team.tracks = a.team.tracks.filter(t => t !== track);
        await store.removeTrackFile(track);
        changed();
        return send(res, 200, { ok: true });
      }
    }

    // ---------- 방송실 콘솔 전용 ----------
    if (p.startsWith('/api/console/') || p.startsWith('/media/')) {
      if (!local) return send(res, 403, { error: '방송실 PC 전용 기능입니다' });
    }
    if ((m = /^\/media\/([\w-]+)$/.exec(p)) && (M === 'GET' || M === 'HEAD')) {
      const f = store.findTrack(m[1]);
      if (!f) return send(res, 404, 'Not found');
      return serveFile(req, res, path.join(store.mediaDir, f.track.stored));
    }
    if (M === 'GET' && p === '/api/console/state') {
      const s = store.state;
      return send(res, 200, {
        version: s.version, acceptingUploads: s.acceptingUploads, nowPlaying: s.nowPlaying,
        teams: s.teams.map(t => publicTeam(t, { withSecrets: true })),
      });
    }
    if (M === 'GET' && p === '/api/console/info') {
      const port = req.socket.localPort;
      const addrs = lanAddresses();
      const urls = await Promise.all(addrs.map(async a => {
        const u = `http://${a.address}:${port}/`;
        return { ...a, url: u, qr: await QRCode.toDataURL(u, { margin: 1, width: 320 }) };
      }));
      return send(res, 200, { port, urls, dataDir: store.dataDir, hostname: os.hostname() });
    }
    if (M === 'PUT' && p === '/api/console/teams/order') {
      const body = await readJson(req);
      const ids = Array.isArray(body.teamIds) ? body.teamIds : [];
      const byId = new Map(store.state.teams.map(t => [t.id, t]));
      const next = ids.map(id => byId.get(id)).filter(Boolean);
      for (const t of store.state.teams) if (!next.includes(t)) next.push(t);
      store.state.teams = next;
      changed();
      return send(res, 200, { ok: true });
    }
    if (M === 'POST' && p === '/api/console/nowplaying') {
      const body = await readJson(req);
      store.state.nowPlaying = body && body.trackId ? {
        trackId: String(body.trackId), teamId: String(body.teamId || ''),
        title: String(body.title || '').slice(0, 120), teamName: String(body.teamName || '').slice(0, 60),
        status: ['playing', 'paused', 'cued', 'stopped'].includes(body.status) ? body.status : 'stopped',
        pos: Number.isFinite(body.pos) ? body.pos : 0, dur: Number.isFinite(body.dur) ? body.dur : 0,
        at: Date.now(),
      } : null;
      store.state.version++; // 저장 불필요, 알림만
      pulse();
      return send(res, 200, { ok: true });
    }
    if (M === 'POST' && p === '/api/console/settings') {
      const body = await readJson(req);
      if (typeof body.acceptingUploads === 'boolean') store.state.acceptingUploads = body.acceptingUploads;
      changed();
      return send(res, 200, { ok: true });
    }
    if (M === 'POST' && p === '/api/console/reset') {
      for (const t of store.state.teams) for (const tr of t.tracks) await store.removeTrackFile(tr);
      store.state.teams = [];
      store.state.nowPlaying = null;
      // 남은 조각 파일 정리
      try { for (const f of await fsp.readdir(store.mediaDir)) await fsp.unlink(path.join(store.mediaDir, f)); } catch { /* ignore */ }
      changed();
      log('[reset] 행사 초기화');
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: 'Not found' });
  }

  const server = http.createServer((req, res) => {
    route(req, res).catch(err => {
      log('[error]', err && err.stack || err);
      if (!res.headersSent) send(res, err.status || 500, { error: err.message || '서버 오류' });
      else res.end();
    });
  });
  server.requestTimeout = 0; // 큰 파일 업로드 허용
  server.headersTimeout = 60000;

  function listen(preferredPort = 8080, host = '0.0.0.0') {
    return new Promise((resolve, reject) => {
      let port = preferredPort;
      const tryListen = () => {
        server.once('error', err => {
          if (err.code === 'EADDRINUSE' && port < preferredPort + 20) { port++; tryListen(); }
          else reject(err);
        });
        server.listen(port, host, () => { server.removeAllListeners('error'); resolve(port); });
      };
      tryListen();
    });
  }

  function close() {
    for (const c of clients) c.end();
    store.saveNow();
    return new Promise(r => server.close(() => r()));
  }

  return { server, store, listen, close };
}

module.exports = { createServer, lanAddresses };
