'use strict';
// PlayMR Anywhere - 공연자 화면 (폰/PC 브라우저)

const $ = s => document.querySelector(s);
const KEY = 'playmr.session';
let session = null;
try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { session = null; }
let team = null;
let pulse = { acceptingUploads: true, nowPlaying: null, version: 0 };
const queue = [];
let uploading = false;
let waiting = 0; // iCloud 다운로드를 기다리는 파일 수

function toast(msg, err = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), err ? 5000 : 2500);
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = s => { s = Math.floor(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.ceil(b / 1024) + 'KB';

async function api(method, url, body) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (session) headers['X-Team-Token'] = session.token;
  const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `요청 실패 (${r.status})`), { status: r.status });
  return j;
}

function saveSession(s) {
  session = s;
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
}

// ---------- 화면 ----------
function show() {
  $('#viewJoin').classList.toggle('hidden', !!session);
  $('#viewTeam').classList.toggle('hidden', !session);
  $('#closedNotice').classList.toggle('hidden', pulse.acceptingUploads);
  $('#addBtn').classList.toggle('disabled', !pulse.acceptingUploads);
}

async function loadTeam() {
  if (!session) return show();
  try {
    team = (await api('GET', `/api/teams/${session.teamId}`)).team;
  } catch (e) {
    if (e.status === 403 || e.status === 404) {
      toast('팀 정보가 없어졌습니다 (방송실에서 초기화했을 수 있어요). 다시 참여해 주세요.', true);
      saveSession(null); team = null;
    } else toast(e.message, true);
    return show();
  }
  renderTeam();
  show();
}

function renderTeam() {
  if (!team) return;
  $('#teamName').textContent = team.name;
  $('#teamCode').textContent = team.code;
  $('#trackCount').textContent = team.tracks.length ? `${team.tracks.length}곡` : '';
  const np = pulse.nowPlaying;
  $('#tracks').innerHTML = team.tracks.length ? team.tracks.map((t, i) => {
    const playing = np && np.trackId === t.id && np.status === 'playing';
    return `
    <div class="tr ${playing ? 'playing' : ''} ${t.bad ? 'bad' : ''}" data-id="${t.id}">
      <div class="n">${i + 1}</div>
      <div class="grow">
        <div class="t ellipsis">${playing ? '▶ ' : ''}${esc(t.title)}</div>
        ${t.note ? `<div class="note ellipsis">📝 ${esc(t.note)}</div>` : ''}
        ${t.bad
          ? '<div class="badmsg">⚠ 방송실에서 재생할 수 없는 파일입니다. 삭제하고 다시 보내주세요.</div>'
          : `<div class="m">${t.duration ? fmt(t.duration) + ' · ' : ''}${fmtSize(t.size)} · ${t.duration ? '✓ 재생 확인됨' : '✓ 방송실 도착'}</div>`}
        ${team.remote && !t.bad ? `<button data-act="chain" class="chain ${t.chain ? 'on' : ''}" aria-pressed="${!!t.chain}">${t.chain ? '↪ 앞 곡 끝나면 자동 시작' : '↪ 이어서 재생 꺼짐'}</button>` : ''}
      </div>
      <div class="b">
        ${team.remote && !t.bad ? `<button data-act="play" class="play" ${playing ? 'disabled' : ''} aria-label="이 곡 재생">▶</button>` : ''}
        <button data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="위로">↑</button>
        <button data-act="down" ${i === team.tracks.length - 1 ? 'disabled' : ''} aria-label="아래로">↓</button>
        <button data-act="edit" aria-label="수정">✎</button>
        <button data-act="del" class="danger" aria-label="삭제">✕</button>
      </div>
    </div>`;
  }).join('') : '<div class="empty-list">아직 보낸 곡이 없습니다</div>';

  const bar = $('#nowBar');
  if (np && (np.status === 'playing' || np.status === 'paused')) {
    const mine = np.teamId === team.id;
    bar.className = 'now-bar' + (np.status === 'paused' ? ' paused' : '');
    bar.textContent = `${np.status === 'playing' ? '▶ 방송실 재생 중' : '❚❚ 일시정지'}: ${np.title}${mine ? '' : ` (${np.teamName})`}`;
  } else bar.className = 'now-bar hidden';
  renderRemote();
}

// ---------- 폰 제어 (방송실에서 허용한 팀만) ----------
let pulseAt = Date.now(); // 재생 상태를 받은 시각 (진행 표시 계산용)
let rmBusy = false;
function rmInfo() {
  const np = pulse.nowPlaying;
  const active = np && (np.status === 'playing' || np.status === 'paused');
  const mine = np && np.teamId === team.id;
  const playable = team.tracks.filter(t => !t.bad);
  // 다음 곡: 방금(또는 지금) 재생한 우리 곡 다음, 없으면 첫 곡
  let next = playable[0] || null;
  if (mine) {
    const i = team.tracks.findIndex(t => t.id === np.trackId);
    next = i >= 0 ? team.tracks.slice(i + 1).find(t => !t.bad) || null : next;
  }
  return { np, active, mine, other: active && !mine, next };
}
function renderRemote() {
  const box = $('#remote');
  box.classList.toggle('hidden', !team || !team.remote);
  if (!team || !team.remote) return;
  const { np, active, mine, other, next } = rmInfo();
  const playing = mine && np.status === 'playing', paused = mine && np.status === 'paused';
  const st = $('#rmState');
  st.className = 'rm-state' + (playing ? ' playing' : paused ? ' paused' : '');
  st.textContent = playing ? '재생 중' : paused ? '일시정지' : other ? '다른 팀 재생 중' : '대기';
  $('#rmTitle').textContent = mine && active ? np.title : other ? `${np.title} (${np.teamName})` : next ? `다음: ${next.title}` : '재생할 곡이 없습니다';
  const play = $('#rmPlay');
  if (paused) { play.textContent = '▶ 이어서 재생'; play.disabled = rmBusy; }
  else {
    play.textContent = next ? `▶ ${next.title}` : '▶ 재생';
    play.disabled = rmBusy || playing || other || !next;
  }
  $('#rmPause').disabled = rmBusy || !playing;
  $('#rmFade').disabled = rmBusy || !playing;
  $('#rmStop').disabled = rmBusy || !(playing || paused);
  rmTick();
}
function rmTick() {
  if (!team || !team.remote) return;
  const { np, active, mine } = rmInfo();
  let pos = 0, dur = 0;
  if (mine && active) {
    dur = np.dur || 0;
    pos = (np.pos || 0) + (np.status === 'playing' ? (Date.now() - pulseAt) / 1000 : 0);
    if (dur) pos = Math.min(pos, dur);
  }
  const canSeek = mine && active && dur > 0;
  $('#rmSeek').classList.toggle('on', canSeek);
  if (seekDrag !== null && canSeek) pos = seekDrag; // 끄는 중에는 손가락 위치를 보여줌
  const pct = dur ? (pos / dur * 100) + '%' : '0';
  $('#rmEl').textContent = fmt(pos);
  $('#rmRem').textContent = '-' + fmt(Math.max(0, Math.ceil(dur - pos)));
  $('#rmFill').style.width = pct;
  $('#rmKnob').style.left = pct;
}
setInterval(rmTick, 250);

// 진행 막대를 끌어서 재생 위치 이동 (손을 떼면 방송실에 반영)
let seekDrag = null;
const seekEl = $('#rmSeek');
function seekPos(e) {
  const { np } = rmInfo();
  const r = seekEl.getBoundingClientRect();
  return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (np.dur || 0);
}
seekEl.addEventListener('pointerdown', e => {
  if (!seekEl.classList.contains('on') || rmBusy) return;
  seekEl.setPointerCapture(e.pointerId);
  seekDrag = seekPos(e);
  seekEl.classList.add('drag');
  rmTick();
});
seekEl.addEventListener('pointermove', e => {
  if (seekDrag === null) return;
  seekDrag = seekPos(e);
  rmTick();
});
function endSeek(send) {
  if (seekDrag === null) return;
  const pos = seekDrag;
  seekDrag = null;
  seekEl.classList.remove('drag');
  if (send) {
    // 방송실 응답이 오기 전까지 옮긴 위치에서 계속 진행하는 것처럼 표시
    if (pulse.nowPlaying) { pulse.nowPlaying.pos = pos; pulseAt = Date.now(); }
    remote('seek', null, pos);
  }
  rmTick();
}
seekEl.addEventListener('pointerup', () => endSeek(true));
seekEl.addEventListener('pointercancel', () => endSeek(false));
async function remote(action, trackId, pos) {
  rmBusy = true; renderRemote();
  try { await api('POST', `/api/teams/${team.id}/remote`, { action, trackId, pos }); }
  catch (e) { toast(e.message, true); }
  finally { rmBusy = false; renderRemote(); }
}
$('#rmPlay').onclick = () => {
  const { np, mine, next } = rmInfo();
  if (mine && np.status === 'paused') return remote('resume');
  if (next) remote('play', next.id);
};
$('#rmPause').onclick = () => remote('pause');
$('#rmFade').onclick = () => remote('fade');
$('#rmStop').onclick = () => remote('stop');

// ---------- 팀 만들기/참여 ----------
$('#btnCreate').onclick = async () => {
  const name = $('#inName').value.trim();
  if (!name) { $('#inName').focus(); return toast('팀 또는 공연자 이름을 입력하세요', true); }
  try {
    const r = await api('POST', '/api/teams', { name });
    saveSession({ teamId: r.team.id, token: r.token });
    toast(`팀이 만들어졌습니다. 팀 코드: ${r.team.code}`);
    loadTeam();
  } catch (e) { toast(e.message, true); }
};
$('#btnJoin').onclick = async () => {
  const code = $('#inCode').value.trim();
  if (!/^\d{4}$/.test(code)) return toast('4자리 숫자 코드를 입력하세요', true);
  try {
    const r = await api('POST', '/api/teams/join', { code });
    saveSession({ teamId: r.team.id, token: r.token });
    loadTeam();
  } catch (e) { toast(e.message, true); }
};
$('#inCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btnJoin').click(); });
$('#inName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btnCreate').click(); });

$('#btnLeave').onclick = () => {
  if (queue.length || uploading || waiting) return toast('전송 중에는 나갈 수 없습니다', true);
  if (!confirm('이 기기에서 팀을 나갈까요? (방송실에 보낸 파일은 그대로 남습니다)')) return;
  saveSession(null); team = null; show();
};
$('#btnRename').onclick = async () => {
  const name = prompt('팀 이름', team.name);
  if (!name || !name.trim()) return;
  try { await api('PATCH', `/api/teams/${team.id}`, { name }); loadTeam(); } catch (e) { toast(e.message, true); }
};

// ---------- 곡 관리 ----------
$('#tracks').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.closest('.tr').dataset.id;
  const tr = team.tracks.find(t => t.id === id);
  const act = btn.dataset.act;
  try {
    if (act === 'up' || act === 'down') {
      const ids = team.tracks.map(t => t.id);
      const i = ids.indexOf(id), j = act === 'up' ? i - 1 : i + 1;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      await api('PUT', `/api/teams/${team.id}/order`, { trackIds: ids });
    } else if (act === 'chain') {
      await api('PATCH', `/api/teams/${team.id}/tracks/${id}`, { chain: !tr.chain });
      toast(!tr.chain ? `'${tr.title}' — 앞 곡이 끝나면 자동으로 시작합니다` : `'${tr.title}' — 이어서 재생 끔`);
    } else if (act === 'play') {
      const { np, active, mine } = rmInfo();
      if (active && mine && np.trackId !== id && !confirm(`지금 곡을 멈추고 '${tr.title}'을(를) 재생할까요?`)) return;
      return remote('play', id);
    } else if (act === 'edit') {
      const title = prompt('곡 제목', tr.title);
      if (title === null) return;
      const note = prompt('방송실에 남길 메모 (예: 2절 끝나고 바로 다음 곡, 인트로 길어요)', tr.note || '');
      await api('PATCH', `/api/teams/${team.id}/tracks/${id}`, { title, note: note ?? tr.note });
    } else if (act === 'del') {
      if (!confirm(`'${tr.title}'을(를) 방송실에서 삭제할까요?`)) return;
      await api('DELETE', `/api/teams/${team.id}/tracks/${id}`);
    }
    loadTeam();
  } catch (err) { toast(err.message, true); }
});

// ---------- 업로드 ----------
$('#file').addEventListener('change', e => {
  const files = [...e.target.files];
  e.target.value = '';
  for (const f of files) enqueue(f);
});

function enqueue(file) {
  const el = document.createElement('div');
  el.className = 'up';
  el.innerHTML = `<div class="row"><span class="grow ellipsis">${esc(file.name)}</span><span class="st muted small">대기</span></div><div class="bar"><div></div></div>`;
  $('#uploads').prepend(el);
  queue.push({ file, el });
  pump();
}

async function pump() {
  if (uploading) return;
  const job = queue.shift();
  if (!job) return;
  uploading = true;
  try { await uploadOne(job); } finally { uploading = false; pump(); }
}

// ---------- 파일 검증 ----------
// iOS 파일 앱에서 iCloud에만 있는 파일을 고르면, 다운로드가 끝나기 전까지
// 크기는 맞지만 내용이 0으로 채워진 파일이 전달될 수 있음 → 미리 읽어서 확인
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return ((c ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0');
}
const headIsBlank = buf => { const n = Math.min(buf.length, 65536); for (let i = 0; i < n; i++) if (buf[i]) return false; return true; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FULL_READ_LIMIT = 400 * 1024 * 1024; // 이보다 큰 파일은 앞부분만 확인

const WAIT_TRIES = 10;  // 내용이 비어 있으면 3초 간격으로 최대 10번 다시 확인 (약 30초)

// 한 번 읽어서 확인. 아직 비어 있으면 null (iCloud 다운로드 대기)
async function prepare(file) {
  let buf;
  try {
    buf = new Uint8Array(await (file.size > FULL_READ_LIMIT ? file.slice(0, 65536) : file).arrayBuffer());
  } catch (e) {
    throw new Error('파일을 읽을 수 없습니다. 기기에 다운로드한 뒤 다시 선택하세요.');
  }
  if (!buf.length) throw new Error('빈 파일입니다');
  if (headIsBlank(buf)) return null;
  if (file.size > FULL_READ_LIMIT) return { body: file, crc: null };
  return { body: buf, crc: crc32(buf) };
}

async function uploadOne(job) {
  const { file, el } = job;
  const st = el.querySelector('.st'), bar = el.querySelector('.bar div');
  const failEarly = msg => {
    el.classList.add('fail');
    st.innerHTML = `${esc(msg)} <button class="icon retry">다시</button>`;
    st.querySelector('.retry').onclick = () => { el.remove(); enqueue(file); };
  };
  st.textContent = '파일 확인 중';
  let prepared;
  try { prepared = await prepare(file); } catch (e) { failEarly(e.message); return; }
  if (!prepared) {
    job.tries = (job.tries || 0) + 1;
    if (job.tries > WAIT_TRIES) {
      failEarly('파일 내용이 비어 있습니다. 파일 앱에서 이 파일을 길게 눌러 "다운로드"한 뒤 다시 선택하세요.');
      return;
    }
    // 다른 파일을 먼저 보내고, 3초 뒤 다시 확인
    st.textContent = `iCloud에서 받는 중… (${job.tries}/${WAIT_TRIES})`;
    waiting++;
    setTimeout(() => { waiting--; queue.push(job); pump(); }, 3000);
    return;
  }
  return new Promise(resolve => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/teams/${session.teamId}/tracks`);
    xhr.setRequestHeader('X-Team-Token', session.token);
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    if (prepared.crc) xhr.setRequestHeader('X-CRC32', prepared.crc);
    xhr.upload.onprogress = e => {
      if (!e.lengthComputable) return;
      const p = Math.round(e.loaded / e.total * 100);
      bar.style.width = p + '%';
      st.textContent = `${p}% · ${fmtSize(e.loaded)} / ${fmtSize(e.total)}`;
    };
    const fail = msg => {
      el.classList.add('fail');
      st.innerHTML = `${esc(msg)} <button class="icon retry">다시</button>`;
      st.querySelector('.retry').onclick = () => { el.remove(); enqueue(file); };
      resolve();
    };
    xhr.onload = () => {
      let j = {}; try { j = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) {
        el.classList.add('done');
        bar.style.width = '100%';
        st.textContent = '✓ 도착';
        setTimeout(() => el.remove(), 2500);
        loadTeam();
        resolve();
      } else fail(j.error || `실패 (${xhr.status})`);
    };
    xhr.onerror = () => fail('연결 끊김 — 같은 Wi-Fi인지 확인');
    st.textContent = '전송 시작';
    xhr.send(prepared.body);
  });
}
window.addEventListener('beforeunload', e => { if (uploading || queue.length || waiting) { e.preventDefault(); e.returnValue = ''; } });

// ---------- 실시간 연결 ----------
function connect() {
  const es = new EventSource('/api/events');
  es.onopen = () => { $('#connDot').className = 'dot on'; $('#connText').textContent = '방송실 연결됨'; };
  es.onerror = () => { $('#connDot').className = 'dot off'; $('#connText').textContent = '연결 끊김 · 재시도 중'; };
  es.addEventListener('pulse', ev => {
    const p = JSON.parse(ev.data);
    const changed = p.version !== pulse.version;
    pulse = p;
    pulseAt = Date.now();
    show();
    if (changed && session) loadTeam(); else renderTeam();
  });
}

show();
loadTeam();
connect();
