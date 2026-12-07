'use strict';
// PlayMR Anywhere - 방송실 콘솔

const $ = s => document.querySelector(s);
const main = $('#main');
const cue = $('#cue');

const S = {
  data: { teams: [], acceptingUploads: true, version: 0 },
  nowId: null,        // main 오디오에 로드된 곡
  nextId: null,       // 다음 재생할 곡
  cueId: null,        // 미리듣기 중인 곡
  played: new Set(),  // 이번 행사에서 재생한 곡
  locked: localStorage.getItem('locked') === '1',
  fading: false,
  info: null,
  uploadTeamId: null,
};

// ---------- 공통 ----------
function toast(msg, err = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), err ? 5000 : 2500);
}
async function api(method, url, body) {
  const r = await fetch(url, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `요청 실패 (${r.status})`);
  return j;
}
const fmt = s => {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.ceil(b / 1024) + 'KB';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function allTracks() {
  const out = [];
  for (const t of S.data.teams) for (const tr of t.tracks) out.push({ team: t, track: tr });
  return out;
}
function find(id) { return allTracks().find(x => x.track.id === id) || null; }
function nextAfter(id) {
  const list = allTracks();
  const i = list.findIndex(x => x.track.id === id);
  return i >= 0 && i + 1 < list.length ? list[i + 1].track.id : null;
}

// ---------- 데이터 동기화 ----------
async function refresh() {
  try {
    S.data = await api('GET', '/api/console/state');
  } catch (e) { toast('상태를 불러오지 못했습니다: ' + e.message, true); return; }
  // 삭제된 곡 정리
  if (S.nextId && !find(S.nextId)) S.nextId = null;
  if (S.cueId && !find(S.cueId)) stopCue();
  if (!S.nextId) {
    // 아직 재생 안 한 첫 곡을 다음 곡으로
    const first = allTracks().find(x => !S.played.has(x.track.id) && !x.track.bad && x.track.id !== S.nowId);
    S.nextId = first ? first.track.id : null;
  }
  render();
  detectDurations();
}

function connectEvents() {
  const es = new EventSource('/api/events?role=console');
  es.addEventListener('pulse', ev => {
    const p = JSON.parse(ev.data);
    if (p.version !== S.data.version) refresh();
  });
  es.addEventListener('remote', ev => onRemote(JSON.parse(ev.data)));
  es.onerror = () => { /* 자동 재연결 */ };
}

// 길이 정보가 없는 곡은 메타데이터를 읽어서 저장
const durBusy = new Set();
function detectDurations() {
  for (const { team, track } of allTracks()) {
    if (track.duration || track.bad || durBusy.has(track.id)) continue;
    durBusy.add(track.id);
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      if (isFinite(a.duration)) api('PATCH', `/api/teams/${team.id}/tracks/${track.id}`, { duration: a.duration }).catch(() => {});
      a.onerror = null;
      a.removeAttribute('src'); a.load();
    };
    a.onerror = () => {
      toast(`재생할 수 없는 파일입니다: ${track.title}`, true);
      api('PATCH', `/api/teams/${team.id}/tracks/${track.id}`, { bad: true }).catch(() => {});
    };
    a.src = `/media/${track.id}`;
  }
}

// ---------- 렌더링 ----------
function render() {
  const list = $('#list');
  const teams = S.data.teams;
  $('#empty').classList.toggle('hidden', teams.some(t => t.tracks.length) || teams.length > 0);
  $('#chkAccept').checked = !!S.data.acceptingUploads;

  let n = 0;
  list.innerHTML = teams.map((t, ti) => `
    <section class="team" data-team="${t.id}">
      <div class="team-head">
        <div class="team-idx">${ti + 1}</div>
        <div class="grow">
          <div class="team-name">${esc(t.name)}</div>
          <div class="team-code">팀 코드 ${esc(t.code)} · ${t.tracks.length}곡 · ${fmt(t.tracks.reduce((a, x) => a + (x.duration || 0), 0))}</div>
        </div>
        <button data-act="remote" class="remote-btn ${t.remote ? 'on' : ''}" title="이 팀이 QR로 연 폰에서 자기 팀 MR을 재생·일시정지·정지할 수 있게 허용">📱 폰 제어${t.remote ? ' 켜짐' : ''}</button>
        <button class="edit-only" data-act="addfile" title="이 팀에 파일 추가">＋ 파일</button>
        <button class="edit-only icon" data-act="renameteam" title="이름 변경">✎</button>
        <button class="edit-only icon" data-act="teamup" ${ti === 0 ? 'disabled' : ''} title="팀 순서 위로">↑</button>
        <button class="edit-only icon" data-act="teamdown" ${ti === teams.length - 1 ? 'disabled' : ''} title="팀 순서 아래로">↓</button>
        <button class="edit-only icon danger" data-act="delteam" title="팀 삭제">✕</button>
      </div>
      ${t.tracks.length ? t.tracks.map((tr, i) => {
        n++;
        const isNow = tr.id === S.nowId && (!main.paused || main.currentTime > 0);
        const cls = ['track', tr.bad ? 'bad' : '', isNow ? 'now' : '', isNow && main.paused ? 'paused' : '', tr.id === S.nextId ? 'next' : '', S.played.has(tr.id) && !isNow ? 'played' : ''].join(' ');
        const tag = isNow ? (main.paused ? '일시정지' : '재생 중') : tr.id === S.nextId ? '다음' : '';
        return `
        <div class="${cls}" data-track="${tr.id}" data-team="${t.id}">
          <div class="num">${n}</div>
          <div class="grow">
            <div class="title ellipsis">${tag ? `<span class="tag">${tag}</span>` : ''}${tr.bad ? '<span class="tag badtag">재생 불가</span>' : ''}${esc(tr.title)}</div>
            ${tr.bad ? '<div class="small" style="color:#fca5a5">파일이 손상되었거나 비어 있습니다. 공연자에게 다시 보내달라고 요청하세요.</div>' : ''}
            ${tr.note ? `<div class="note ellipsis">📝 ${esc(tr.note)}</div>` : ''}
          </div>
          <div class="meta">${tr.duration ? fmt(tr.duration) : '…'}<br><span class="small">${fmtSize(tr.size)}</span></div>
          <div class="acts">
            <button data-act="chain" class="chain-btn ${tr.chain ? 'on' : ''}" title="앞 곡이 끝나면 이 곡을 자동으로 이어서 시작 (단축키 A: 다음 곡)">↪ 이어서</button>
            <button data-act="cue" class="${tr.id === S.cueId ? 'cueing' : ''}" title="미리듣기 장치로 듣기">🎧</button>
            <button class="edit-only" data-act="edit" title="제목/메모 수정">✎</button>
            <button class="edit-only" data-act="up" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button class="edit-only" data-act="down" ${i === t.tracks.length - 1 ? 'disabled' : ''}>↓</button>
            <button class="edit-only danger" data-act="del" title="삭제">✕</button>
          </div>
        </div>`;
      }).join('') : `<div class="team-empty">아직 받은 파일이 없습니다. 공연자가 팀 코드 <b>${esc(t.code)}</b>로 접속해 보내거나, 파일을 이 칸에 끌어다 놓으세요.</div>`}
    </section>`).join('') + (teams.length ? `<section id="joinCard" class="join-card">${joinCardHtml()}</section>` : '');

  const nx = S.nextId && find(S.nextId);
  $('#nextTitle').textContent = nx ? `${nx.track.title}  —  ${nx.team.name}` : '-';
  const auto = !!autoTarget();
  $('#chainInfo').textContent = auto ? '↪ 앞 곡이 끝나면 자동 시작' : nx ? '수동 시작 (Space)' : '';
  $('#chainInfo').classList.toggle('on', auto);
  renderDeck();
}

function renderDeck() {
  const cur = S.nowId && find(S.nowId);
  const playing = !main.paused && !!cur;
  const paused = main.paused && cur && main.currentTime > 0;
  const deck = $('.deck');
  deck.classList.toggle('playing', playing);
  deck.classList.toggle('paused', !!paused);
  const badge = $('#nowBadge');
  badge.className = 'badge ' + (playing ? 'playing' : paused ? 'paused' : '');
  badge.textContent = playing ? '재생 중' : paused ? '일시정지' : cur ? '정지' : '대기';
  $('#nowTitle').textContent = cur ? cur.track.title : '재생할 곡을 선택하세요';
  $('#nowTeam').textContent = cur ? cur.team.name : '';
  $('#btnPause').disabled = !cur || (!playing && !paused);
  $('#btnPause').firstChild.textContent = paused ? '▶ 재개' : '❚❚ 일시정지';
  $('#btnFade').disabled = !playing;
  $('#btnStop').disabled = !playing && !paused;
  $('#btnGo').disabled = playing || (!S.nextId && !paused);
  tick();
}

function tick() {
  const d = main.duration, t = main.currentTime;
  const has = S.nowId && isFinite(d) && d > 0;
  $('#tElapsed').textContent = fmt(has ? t : 0);
  $('#tTotal').textContent = fmt(has ? d : 0);
  const rem = has ? d - t : 0;
  const r = $('#tRemain');
  r.textContent = '-' + fmt(Math.ceil(rem));
  r.classList.toggle('warn', has && !main.paused && rem <= 30 && rem > 10);
  r.classList.toggle('end', has && !main.paused && rem <= 10);
  $('#progressFill').style.width = has ? (t / d * 100) + '%' : '0';
}
setInterval(() => { if (!main.paused) tick(); }, 200);

// ---------- 재생 제어 ----------
function reportNow(status) {
  const cur = S.nowId && find(S.nowId);
  api('POST', '/api/console/nowplaying', cur ? {
    trackId: cur.track.id, teamId: cur.team.id, title: cur.track.title, teamName: cur.team.name, status,
    pos: main.currentTime || 0, dur: isFinite(main.duration) ? main.duration : (cur.track.duration || 0),
  } : {}).catch(() => {});
}
// 탐색하면 폰의 진행 표시도 맞춤
main.addEventListener('seeked', () => {
  if (S.nowId && main.src) reportNow(!main.paused ? 'playing' : main.currentTime > 0 ? 'paused' : 'stopped');
});

// ---------- 폰 제어 ----------
async function toggleRemote(team) {
  const v = !team.remote;
  team.remote = v; render();
  try {
    await api('PATCH', `/api/teams/${team.id}`, { remote: v });
    toast(v ? `'${team.name}' — 팀 폰에서 자기 팀 MR을 재생/정지할 수 있습니다` : `'${team.name}' — 폰 제어 끔`);
  } catch (e) { team.remote = !v; render(); toast('설정 실패: ' + e.message, true); }
}
async function onRemote(r) {
  const team = S.data.teams.find(t => t.id === r.teamId);
  if (!team || !team.remote) return;
  const cur = S.nowId && find(S.nowId);
  const busy = cur && (!main.paused || main.currentTime > 0);
  const label = { play: '재생', pause: '일시정지', resume: '재개', stop: '정지', fade: '페이드아웃', seek: '위치 이동' }[r.action];
  if (r.action === 'play') {
    const f = find(r.trackId);
    if (!f || f.team.id !== team.id || f.track.bad) return;
    if (busy && cur.team.id !== team.id) return; // 다른 팀 곡은 건드리지 않음
    if (!main.paused && S.nowId === r.trackId) return; // 이미 재생 중
    if (!main.paused) stop();
    if (S.nowId !== r.trackId && main.paused && main.currentTime > 0) stop(); // 다른 곡이 일시정지 중이면 처음으로
    S.nextId = r.trackId;
    await go();
    toast(`📱 ${team.name}: ${label} — ${f.track.title}`);
    return;
  }
  if (!busy || cur.team.id !== team.id) return;
  if (r.action === 'pause' && !main.paused) pauseToggle();
  else if (r.action === 'resume' && main.paused && main.currentTime > 0) resume();
  else if (r.action === 'stop') stop();
  else if (r.action === 'fade') fadeOut();
  else if (r.action === 'seek' && isFinite(main.duration)) {
    main.currentTime = Math.min(Math.max(0, r.pos), Math.max(0, main.duration - 0.5));
    tick();
  }
  else return;
  toast(`📱 ${team.name}: ${label}${r.action === 'seek' ? ' ' + fmt(r.pos) : ''}`);
}

let fadeTimer = null;
function cancelFade() {
  if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; }
  S.fading = false;
  main.volume = $('#vol').value / 100;
}

async function go() {
  cancelFade();
  const cur = S.nowId && find(S.nowId);
  // 일시정지된 현재 곡이 있고 다음 곡을 따로 고르지 않았다면 재개
  if (cur && main.paused && main.currentTime > 0 && (!S.nextId || S.nextId === S.nowId)) {
    return resume();
  }
  if (!main.paused) return toast('재생 중입니다. 정지 또는 페이드 후 다음 곡을 재생하세요.');
  if (!S.nextId) return;
  const nx = find(S.nextId);
  if (!nx) return;
  if (nx.track.bad) return toast(`'${nx.track.title}'은(는) 재생할 수 없는 파일입니다. ↑↓로 다른 곡을 선택하세요.`, true);
  S.nowId = nx.track.id;
  main.src = `/media/${nx.track.id}`;
  main.currentTime = 0;
  try {
    await main.play();
  } catch (e) {
    toast('재생 실패: ' + e.message, true);
    return;
  }
  S.played.add(nx.track.id);
  S.nextId = nextAfter(nx.track.id);
  reportNow('playing');
  render();
}
async function resume() {
  try { await main.play(); reportNow('playing'); } catch (e) { toast('재생 실패: ' + e.message, true); }
  render();
}
function pauseToggle() {
  if (!S.nowId) return;
  if (main.paused) { if (main.currentTime > 0) resume(); return; }
  cancelFade();
  main.pause();
  reportNow('paused');
  render();
}
function stop() {
  cancelFade();
  main.pause();
  if (S.nowId) main.currentTime = 0;
  reportNow('stopped');
  render();
}
function fadeOut(sec = 3) {
  if (main.paused || S.fading) return;
  S.fading = true;
  const start = main.volume, steps = sec * 20;
  let i = 0;
  fadeTimer = setInterval(() => {
    i++;
    main.volume = Math.max(0, start * (1 - i / steps));
    if (i >= steps) stop();
  }, 50);
}
main.addEventListener('ended', () => {
  cancelFade(); main.currentTime = 0;
  // 다음 곡이 '이어서'로 표시돼 있으면 앞 곡이 끝나자마자 자동 시작
  const id = autoTarget();
  if (id) { S.nextId = id; go(); return; }
  reportNow('stopped'); render();
});
// 자동으로 시작될 곡 id (다음 곡부터 재생 불가 곡을 건너뛴 첫 곡이 '이어서'면), 없으면 null
function autoTarget() {
  let id = S.nextId;
  while (id && find(id) && find(id).track.bad) id = nextAfter(id);
  const f = id && id !== S.nowId && find(id);
  return f && f.track.chain ? id : null;
}
// 곡별 '이어서 자동 재생' 켜기/끄기
async function toggleChain(trackId) {
  const f = trackId && find(trackId);
  if (!f) return;
  const v = !f.track.chain;
  f.track.chain = v; render();
  try {
    await api('PATCH', `/api/teams/${f.team.id}/tracks/${f.track.id}`, { chain: v });
    toast(v ? `'${f.track.title}' — 앞 곡이 끝나면 자동 시작` : `'${f.track.title}' — 자동 시작 끔 (Space로 시작)`);
  } catch (e) { f.track.chain = !v; render(); toast('설정 실패: ' + e.message, true); }
}
main.addEventListener('pause', () => renderDeck());
main.addEventListener('play', () => renderDeck());
main.addEventListener('loadedmetadata', tick);
main.addEventListener('error', () => { if (S.nowId) toast('파일을 재생할 수 없습니다 (손상되었거나 지원하지 않는 형식)', true); });

// 미리듣기
function stopCue() { cue.pause(); cue.removeAttribute('src'); cue.load(); S.cueId = null; }
function toggleCue(id) {
  if (S.cueId === id) { stopCue(); render(); return; }
  S.cueId = id;
  cue.src = `/media/${id}`;
  cue.play().catch(e => toast('미리듣기 실패: ' + e.message, true));
  render();
}
cue.addEventListener('ended', () => { S.cueId = null; render(); });

// 탐색
const prog = $('#progress');
prog.addEventListener('click', e => {
  if (S.locked || !S.nowId || !isFinite(main.duration)) return;
  const r = prog.getBoundingClientRect();
  main.currentTime = (e.clientX - r.left) / r.width * main.duration;
  tick();
});
prog.addEventListener('mousemove', e => {
  const r = prog.getBoundingClientRect();
  $('#progressHover').style.left = (e.clientX - r.left) + 'px';
});

// 볼륨
$('#vol').addEventListener('input', e => {
  $('#volVal').textContent = e.target.value;
  if (!S.fading) main.volume = e.target.value / 100;
});

// ---------- 출력 장치 ----------
async function loadDevices() {
  let devs = await navigator.mediaDevices.enumerateDevices();
  if (devs.some(d => d.kind === 'audiooutput' && !d.label)) {
    // 장치 이름을 얻기 위한 권한 요청 (마이크는 즉시 해제)
    try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch { /* 이름 없이 진행 */ }
    devs = await navigator.mediaDevices.enumerateDevices();
  }
  const outs = devs.filter(d => d.kind === 'audiooutput');
  for (const [sel, el, key] of [[$('#selOut'), main, 'outDevice'], [$('#selCue'), cue, 'cueDevice']]) {
    const saved = localStorage.getItem(key) || 'default';
    sel.innerHTML = outs.map(d => `<option value="${esc(d.deviceId)}">${esc(d.label || (d.deviceId === 'default' ? '기본 장치' : '오디오 장치'))}</option>`).join('');
    if (outs.some(d => d.deviceId === saved)) sel.value = saved;
    await applySink(el, sel.value, false);
  }
}
async function applySink(el, id, notify = true) {
  if (!el.setSinkId) return;
  try { await el.setSinkId(id); if (notify) toast('출력 장치를 변경했습니다'); }
  catch (e) { toast('출력 장치 변경 실패: ' + e.message, true); }
}
$('#selOut').addEventListener('change', e => { localStorage.setItem('outDevice', e.target.value); applySink(main, e.target.value); });
$('#selCue').addEventListener('change', e => { localStorage.setItem('cueDevice', e.target.value); applySink(cue, e.target.value); });
navigator.mediaDevices.addEventListener('devicechange', () => loadDevices());

// ---------- 목록 조작 ----------
$('#list').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-act]');
  const row = e.target.closest('.track');
  const sec = e.target.closest('.team');
  const teamId = sec && sec.dataset.team;
  const team = teamId && S.data.teams.find(t => t.id === teamId);
  if (!btn) {
    if (row) { S.nextId = row.dataset.track; render(); }
    return;
  }
  const act = btn.dataset.act;
  const trackId = row && row.dataset.track;
  if (act === 'bigqr') return showBigQr();
  if (act === 'allqr') return $('#modalConnect').classList.remove('hidden');
  try {
    if (act === 'cue') return toggleCue(trackId);
    if (act === 'chain') return toggleChain(trackId);
    if (act === 'remote') return toggleRemote(team);
    if (S.locked) return;
    if (act === 'addfile') { S.uploadTeamId = teamId; $('#fileInput').click(); }
    else if (act === 'renameteam') {
      const name = prompt('팀 이름', team.name);
      if (name && name.trim()) await api('PATCH', `/api/teams/${teamId}`, { name });
    } else if (act === 'teamup' || act === 'teamdown') {
      const ids = S.data.teams.map(t => t.id);
      const i = ids.indexOf(teamId), j = act === 'teamup' ? i - 1 : i + 1;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      await api('PUT', '/api/console/teams/order', { teamIds: ids });
    } else if (act === 'delteam') {
      if (team.tracks.some(t => t.id === S.nowId) && !main.paused) return toast('재생 중인 곡이 있는 팀은 삭제할 수 없습니다', true);
      if (!confirm(`'${team.name}' 팀과 파일 ${team.tracks.length}개를 삭제할까요?`)) return;
      if (team.tracks.some(t => t.id === S.nowId)) clearNow();
      await api('DELETE', `/api/teams/${teamId}`);
    } else if (act === 'edit') {
      const tr = team.tracks.find(t => t.id === trackId);
      const title = prompt('곡 제목', tr.title);
      if (title === null) return;
      const note = prompt('메모 (예: 2절 후 바로 다음 곡)', tr.note || '');
      await api('PATCH', `/api/teams/${teamId}/tracks/${trackId}`, { title, note: note ?? tr.note });
    } else if (act === 'up' || act === 'down') {
      const ids = team.tracks.map(t => t.id);
      const i = ids.indexOf(trackId), j = act === 'up' ? i - 1 : i + 1;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      await api('PUT', `/api/teams/${teamId}/order`, { trackIds: ids });
    } else if (act === 'del') {
      if (trackId === S.nowId && !main.paused) return toast('재생 중인 곡은 삭제할 수 없습니다', true);
      const tr = team.tracks.find(t => t.id === trackId);
      if (!confirm(`'${tr.title}'을(를) 삭제할까요?`)) return;
      if (trackId === S.nowId) clearNow();
      if (trackId === S.nextId) S.nextId = nextAfter(trackId);
      await api('DELETE', `/api/teams/${teamId}/tracks/${trackId}`);
    }
  } catch (err) { toast(err.message, true); }
});
$('#list').addEventListener('dblclick', e => {
  const row = e.target.closest('.track');
  if (row && !e.target.closest('button')) { S.nextId = row.dataset.track; render(); }
});
function clearNow() { main.pause(); main.removeAttribute('src'); main.load(); S.nowId = null; reportNow('stopped'); }

// ---------- 파일 업로드 (방송실에서 직접) ----------
async function uploadFiles(teamId, files) {
  for (const f of files) {
    toast(`업로드 중: ${f.name}`);
    const r = await fetch(`/api/teams/${teamId}/tracks`, { method: 'POST', headers: { 'X-Filename': encodeURIComponent(f.name) }, body: f });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) toast(`${f.name}: ${j.error || r.status}`, true);
  }
}
$('#fileInput').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (files.length && S.uploadTeamId) await uploadFiles(S.uploadTeamId, files);
});
let dragDepth = 0;
document.addEventListener('dragenter', e => { if (S.locked || !e.dataTransfer.types.includes('Files')) return; dragDepth++; $('#dropOverlay').classList.remove('hidden'); });
document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropOverlay').classList.add('hidden'); } });
document.addEventListener('dragover', e => {
  e.preventDefault();
  document.querySelectorAll('.team.drop').forEach(x => x.classList.remove('drop'));
  const sec = e.target.closest && e.target.closest('.team');
  if (sec) sec.classList.add('drop');
});
document.addEventListener('drop', async e => {
  e.preventDefault();
  dragDepth = 0; $('#dropOverlay').classList.add('hidden');
  document.querySelectorAll('.team.drop').forEach(x => x.classList.remove('drop'));
  if (S.locked) return;
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  const sec = e.target.closest && e.target.closest('.team');
  let teamId = sec && sec.dataset.team;
  try {
    if (!teamId) {
      const name = prompt('어느 팀으로 추가할까요? 새 팀 이름을 입력하세요', '방송실');
      if (!name) return;
      const existing = S.data.teams.find(t => t.name === name.trim());
      teamId = existing ? existing.id : (await api('POST', '/api/teams', { name })).team.id;
    }
    await uploadFiles(teamId, files);
  } catch (err) { toast(err.message, true); }
});

// ---------- 상단 메뉴 ----------
function setLocked(v) {
  S.locked = v;
  localStorage.setItem('locked', v ? '1' : '0');
  document.body.classList.toggle('locked', v);
  $('#btnLock').classList.toggle('locked', v);
  $('#btnLock').textContent = v ? '🔒 잠금 중' : '🔓 편집 가능';
  prog.classList.toggle('locked', v);
}
$('#btnLock').onclick = () => setLocked(!S.locked);
$('#chkAccept').onchange = e => api('POST', '/api/console/settings', { acceptingUploads: e.target.checked })
  .then(() => toast(e.target.checked ? '공연자 파일 받기 켜짐' : '공연자 파일 받기 꺼짐')).catch(err => toast(err.message, true));
$('#btnMenu').onclick = e => { e.stopPropagation(); $('#menu').classList.toggle('hidden'); };
document.addEventListener('click', () => $('#menu').classList.add('hidden'));
$('#btnAddTeam').onclick = async () => {
  const name = prompt('새 팀 이름');
  if (name && name.trim()) api('POST', '/api/teams', { name }).catch(err => toast(err.message, true));
};
$('#btnReset').onclick = async () => {
  if (S.locked) return toast('잠금을 먼저 해제하세요', true);
  if (!main.paused) return toast('재생 중에는 초기화할 수 없습니다', true);
  if (!confirm('행사를 초기화할까요?\n모든 팀과 받은 MR 파일이 이 PC에서 삭제됩니다. 되돌릴 수 없습니다.')) return;
  clearNow(); stopCue(); S.played.clear(); S.nextId = null;
  await api('POST', '/api/console/reset').catch(err => toast(err.message, true));
};
$('#btnHelp').onclick = () => $('#modalHelp').classList.remove('hidden');
$('#btnConnect').onclick = () => $('#modalConnect').classList.remove('hidden');
document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => {
  if (e.target === m || e.target.closest('[data-close]')) m.classList.add('hidden');
}));

// 팀 목록 맨 아래: 새 팀이 접속할 QR (항상 보임)
function joinCardHtml() {
  const u = S.info && S.info.urls[0];
  if (!u) return `<div class="grow"><b>＋ 새 팀 접속</b><div class="muted small">${S.info ? '네트워크 연결이 없습니다. Wi-Fi/LAN에 연결하거나 핫스팟을 켜세요.' : '접속 주소 확인 중…'}</div></div>`;
  return `
    <img src="${u.qr}" alt="접속 QR">
    <div class="grow">
      <b>＋ 새 팀 접속</b>
      <div class="muted small">다른 팀(공연자)은 같은 Wi-Fi에 연결한 뒤 이 QR을 찍거나 주소를 입력하세요.</div>
      <div class="join-url">${esc(u.url)}</div>
    </div>
    <div class="join-acts">
      <button data-act="bigqr" class="primary">⛶ QR 크게 보기</button>
      ${S.info.urls.length > 1 ? '<button data-act="allqr">다른 주소</button>' : ''}
    </div>`;
}
function showBigQr() {
  const u = S.info && S.info.urls[0];
  if (!u) return toast('네트워크 연결이 없습니다', true);
  $('#bigQrImg').src = u.qr;
  $('#bigQrUrl').textContent = u.url;
  $('#modalBigQr').classList.remove('hidden');
}

async function loadInfo() {
  try {
    const info = S.info = await api('GET', '/api/console/info');
    const items = info.urls.map(u => `
      <div class="qr-item"><img src="${u.qr}" alt="QR"><div class="u">${esc(u.url)}</div><div class="small muted">${esc(u.name)}</div></div>`).join('');
    const none = '<p>네트워크 연결이 없습니다. Wi-Fi/LAN에 연결하거나 모바일 핫스팟을 켠 뒤 다시 여세요.</p>';
    $('#connList').innerHTML = items || none;
    $('#emptyQr').innerHTML = info.urls.slice(0, 1).map(u => `
      <div class="qr-item"><img src="${u.qr}" alt="QR"><div class="u">${esc(u.url)}</div></div>`).join('') || none;
    $('#connUrl').textContent = info.urls[0] ? info.urls[0].url.replace('http://', '').replace(/\/$/, '') : '네트워크 없음';
    const jc = $('#joinCard'); if (jc) jc.innerHTML = joinCardHtml();
  } catch (e) { $('#connUrl').textContent = '확인 실패'; }
}
setInterval(loadInfo, 15000); // 네트워크 변경 반영

// ---------- 키보드 ----------
document.addEventListener('keydown', e => {
  if (e.target.matches('input[type=text], textarea, select') || e.ctrlKey || e.altKey || e.metaKey) return;
  if ([...document.querySelectorAll('.modal')].some(m => !m.classList.contains('hidden'))) {
    if (e.key === 'Escape') document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
    return;
  }
  const k = e.key;
  if (k === ' ' || k === 'Enter') { e.preventDefault(); go(); }
  else if (k === 'Escape') { e.preventDefault(); stop(); }
  else if (k === 'p' || k === 'P' || k === 'ㅔ') pauseToggle();
  else if (k === 'f' || k === 'F' || k === 'ㄹ') fadeOut();
  else if (k === 'a' || k === 'A' || k === 'ㅁ') toggleChain(S.nextId);
  else if (k === 'ArrowDown' || k === 'ArrowUp') {
    e.preventDefault();
    const ids = allTracks().map(x => x.track.id);
    if (!ids.length) return;
    let i = ids.indexOf(S.nextId);
    i = k === 'ArrowDown' ? Math.min(ids.length - 1, i + 1) : Math.max(0, i - 1);
    S.nextId = ids[i];
    render();
    const el = document.querySelector(`.track[data-track="${S.nextId}"]`);
    el && el.scrollIntoView({ block: 'nearest' });
  }
});

$('#btnGo').onclick = go;
$('#btnPause').onclick = pauseToggle;
$('#btnStop').onclick = stop;
$('#btnFade').onclick = () => fadeOut();

// ---------- 시작 ----------
setLocked(S.locked);
refresh();
connectEvents();
loadInfo();
loadDevices().catch(e => toast('오디오 장치 목록을 읽지 못했습니다: ' + e.message, true));
