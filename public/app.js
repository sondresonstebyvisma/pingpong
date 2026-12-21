const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const SECTIONS = ['rankings', 'record', 'history', 'h2h', 'profile'];

// Free hosting sleeps when idle: if a request is slow, tell people why.
let pending = 0, wakeTimer;
function busy(delta) {
  pending += delta;
  clearTimeout(wakeTimer);
  if (pending > 0) wakeTimer = setTimeout(() => ($('wake').hidden = false), 3000);
  else $('wake').hidden = true;
}
async function api(url, opts) {
  busy(1);
  try {
    const res = await fetch(url, opts && { ...opts, headers: { 'Content-Type': 'application/json' }, body: opts.body && JSON.stringify(opts.body) });
    const data = await res.json();
    if (res.status === 401 && url !== '/api/login') { showLogin(); throw new Error('Login required'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    return data;
  } finally { busy(-1); }
}

// ---- Login ----
function showLogin() {
  for (const s of SECTIONS) $(s).hidden = true;
  $('login').hidden = false;
}
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  try {
    await api('/api/login', { method: 'POST', body: { password: $('pw').value } });
    $('login').hidden = true; $('pw').value = ''; $('loginMsg').textContent = '';
    route();
  } catch (err) { $('loginMsg').textContent = err.message; }
};

// ---- Routing: every view has its own link (#/rankings, #/player/3, ...) ----
const LOADERS = { rankings: loadRankings, record: loadRecord, history: loadHistory, h2h: loadH2H };
function show(tab) {
  $('login').hidden = true;
  for (const s of SECTIONS) $(s).hidden = s !== tab;
  const nav = tab === 'profile' ? 'rankings' : tab;
  document.querySelectorAll('nav a').forEach(a => {
    const on = a.dataset.tab === nav;
    a.classList.toggle('active', on);
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
}
async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const tab = parts[0] || 'rankings';
  try {
    if (tab === 'player' && /^\d+$/.test(parts[1] || '')) { show('profile'); await loadProfile(Number(parts[1])); }
    else if (LOADERS[tab]) { show(tab); await LOADERS[tab](); }
    else location.hash = '#/rankings';
    window.scrollTo(0, 0);
  } catch (err) {
    if (err.message !== 'Login required') $(tab === 'player' ? 'profile' : tab in LOADERS ? tab : 'rankings').innerHTML = `<p class="msg err">${esc(err.message)}</p>`;
  }
}
window.addEventListener('hashchange', route);

const playerLink = (id, name) => `<a class="player" href="#/player/${id}">${esc(name)}</a>`;
// Timestamps from the database are UTC without a zone marker.
const parseDate = s => new Date(s.replace(' ', 'T') + 'Z');
function ago(s) {
  const days = Math.floor((Date.now() - parseDate(s)) / 864e5);
  return days < 1 ? 'today' : days === 1 ? 'yesterday' : days < 30 ? `${days}d ago` : parseDate(s).toLocaleDateString([], { dateStyle: 'medium' });
}

// ---- Rankings ----
function arrow(r) {
  if (r.isNew) return '<span class="up">new</span>';
  if (r.change > 0) return `<span class="up" title="Up ${r.change} since the previous match">▲${r.change}</span>`;
  if (r.change < 0) return `<span class="down" title="Down ${-r.change} since the previous match">▼${-r.change}</span>`;
  return '<span class="flat" title="No change since the previous match">–</span>';
}
async function loadRankings() {
  const { rankings, unranked } = await api('/api/rankings');
  let html = '<h2>Rankings</h2>';
  if (!rankings.length) html += '<p class="muted">No matches yet. Add players and record your first match!</p>';
  else {
    html += `<table><tr><th>#</th><th><span class="sr">Movement</span></th><th>Player</th><th class="num">Elo</th><th class="num">W–L</th>
      <th class="num hide-sm">Win %</th><th class="hide-sm">Last 5</th><th class="num hide-sm">Streak</th><th class="num hide-sm">Last played</th></tr>`;
    for (const r of rankings) {
      const st = r.streak > 0 ? `${r.streak}W` : `${-r.streak}L`;
      const form = r.form.map(f => `<i class="f${f}" title="${f === 'W' ? 'Win' : 'Loss'}">${f}</i>`).join('');
      const few = r.games < 5 ? ' class="num hide-sm muted" title="Fewer than 5 games: not a reliable percentage yet"' : ' class="num hide-sm"';
      html += `<tr class="${r.rank === 1 ? 'first' : ''}"><td class="rank">${r.rank === 1 ? '👑' : r.rank}</td><td>${arrow(r)}</td>
        <td>${playerLink(r.id, r.name)}</td><td class="num">${r.elo}</td>
        <td class="num">${r.wins}–${r.losses}</td><td${few}>${r.winPct}%</td><td class="hide-sm form">${form}</td>
        <td class="num hide-sm">${st}</td><td class="num hide-sm muted">${ago(r.lastPlayed)}</td></tr>`;
    }
    html += '</table>';
  }
  if (unranked.length) html += `<p class="muted">Not yet played: ${unranked.map(u => playerLink(u.id, u.name)).join(', ')}.
    <a class="cta" href="#/record">Record a first match →</a></p>`;
  $('rankings').innerHTML = html;
}

// ---- Record match / players ----
function msg(id, text, err) { $(id).textContent = text; $(id).className = 'msg' + (err ? ' err' : ''); }
let players = [];
function fillPlayerSelects() {
  // Most recently active players first: they are the ones who play next.
  const sorted = [...players].sort((a, b) => (b.last_match || 0) - (a.last_match || 0) || a.name.localeCompare(b.name));
  for (const [id, other] of [['winner', 'loser'], ['loser', 'winner']]) {
    const keep = $(id).value, skip = $(other).value;
    $(id).innerHTML = '<option value="">Choose…</option>' + sorted.map(p =>
      `<option value="${p.id}"${String(p.id) === skip ? ' disabled' : ''}>${esc(p.name)}</option>`).join('');
    $(id).value = keep;
  }
}
async function loadRecord() {
  players = await api('/api/players');
  fillPlayerSelects();
}
$('winner').onchange = $('loser').onchange = fillPlayerSelects;
$('matchForm').onsubmit = async e => {
  e.preventDefault();
  const btn = $('saveMatch');
  if (btn.disabled) return;
  btn.disabled = true;               // stops an accidental double-tap saving the match twice
  try {
    const ws = $('ws').value, ls = $('ls').value;
    const r = await api('/api/matches', { method: 'POST', body: {
      winner_id: $('winner').value, loser_id: $('loser').value, winner_score: ws, loser_score: ls } });
    msg('matchMsg', `Saved: ${r.winner} ${ws}–${ls} ${r.loser}. ${r.winner} +${r.delta} → ${r.winner_elo}, ${r.loser} −${r.delta} → ${r.loser_elo}.`);
    $('winner').value = ''; $('loser').value = ''; $('ws').value = 11; $('ls').value = 0;
    await loadRecord();
  } catch (err) { msg('matchMsg', err.message, true); }
  finally { btn.disabled = false; }
};
$('playerForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const p = await api('/api/players', { method: 'POST', body: { name: $('newName').value } });
    msg('playerMsg', `Added ${p.name}.`); $('newName').value = ''; loadRecord();
  } catch (err) { msg('playerMsg', err.message, true); }
};
$('undo').onclick = async () => {
  try {
    const [last] = await api('/api/matches');
    if (!last) return msg('matchMsg', 'No matches to undo.', true);
    if (!confirm(`Delete the most recent match?\n\n${last.winner} ${last.winner_score}–${last.loser_score} ${last.loser}\n\nThis cannot be undone.`)) return;
    await api('/api/matches/last', { method: 'DELETE' });
    msg('matchMsg', `Removed: ${last.winner} ${last.winner_score}–${last.loser_score} ${last.loser}.`);
  } catch (err) { msg('matchMsg', err.message, true); }
};

// ---- History ----
const PAGE = 25;
let historyRows = [], historyShown = PAGE, historyFilter = '';
function renderHistory() {
  const names = [...new Set(historyRows.flatMap(m => [m.winner, m.loser]))].sort((a, b) => a.localeCompare(b));
  const rows = historyRows.filter(m => !historyFilter || m.winner === historyFilter || m.loser === historyFilter);
  let html = `<h2>Match history</h2>
    <label class="filter">Player <select id="histFilter"><option value="">Everyone</option>${names.map(n =>
      `<option${n === historyFilter ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
  if (!rows.length) html += '<p class="muted">No matches yet.</p>';
  else {
    html += '<table><tr><th>When</th><th>Winner</th><th class="num">Score</th><th>Loser</th><th class="num">Elo ±</th></tr>';
    for (const m of rows.slice(0, historyShown)) {
      const when = parseDate(m.played_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
      html += `<tr><td class="muted">${when}</td><td>${playerLink(m.winner_id, m.winner)}</td>
        <td class="num">${m.winner_score}–${m.loser_score}</td><td>${playerLink(m.loser_id, m.loser)}</td>
        <td class="num"><span class="up">+${m.delta}</span> / <span class="down">−${m.delta}</span></td></tr>`;
    }
    html += '</table>';
    if (rows.length > historyShown) html += `<button id="more" class="secondary">Show more (${rows.length - historyShown} left)</button>`;
  }
  $('history').innerHTML = html;
  $('histFilter').onchange = e => { historyFilter = e.target.value; historyShown = PAGE; renderHistory(); };
  if ($('more')) $('more').onclick = () => { historyShown += PAGE; renderHistory(); };
}
async function loadHistory() {
  historyRows = await api('/api/matches');
  historyShown = PAGE;
  renderHistory();
}

// ---- Head-to-head grid (row player's wins – losses against column player) ----
async function loadH2H() {
  const [{ rankings, unranked }, rows] = await Promise.all([api('/api/rankings'), api('/api/headtohead')]);
  const wins = {}; rows.forEach(r => (wins[`${r.winner_id}-${r.loser_id}`] = r.n));
  let html = '<h2>Head-to-head</h2><p class="muted">Read across: the row player\'s wins–losses against the column player. Players are in ranking order.</p>';
  if (rankings.length < 2) html += '<p class="muted">Play some matches first.</p>';
  else {
    html += '<div class="grid"><table><tr><th></th>' + rankings.map(p => `<th scope="col">${esc(p.name)}</th>`).join('') + '</tr>';
    for (const a of rankings) {
      html += `<tr><th scope="row">${playerLink(a.id, a.name)}</th>`;
      for (const b of rankings) {
        if (a.id === b.id) { html += '<td class="diag"></td>'; continue; }
        const w = wins[`${a.id}-${b.id}`] || 0, l = wins[`${b.id}-${a.id}`] || 0;
        const cls = w > l ? 'win' : w < l ? 'loss' : w ? 'even' : 'none';
        html += `<td class="${cls}">${w + l ? `${w}–${l}` : '·'}</td>`;
      }
      html += '</tr>';
    }
    html += '</table></div>';
  }
  if (unranked.length) html += `<p class="muted">Not shown, no matches yet: ${unranked.map(u => esc(u.name)).join(', ')}.</p>`;
  $('h2h').innerHTML = html;
}

// ---- Player profile with Elo chart ----
function chart(values, log) {
  if (values.length < 2) return '<p class="muted">No matches yet.</p>';
  const W = 600, H = 190, padL = 38, padR = 14, padT = 14, padB = 28;
  const base = values[0];
  const min = Math.min(...values, base) - 10, max = Math.max(...values, base) + 10;
  const x = i => padL + (i * (W - padL - padR)) / (values.length - 1);
  const y = v => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const dots = values.map((v, i) => {
    if (!i) return '';
    const e = log[i - 1];
    const tip = `Match ${i}: ${e.won ? 'beat' : 'lost to'} ${e.vs} ${e.score} (${e.delta > 0 ? '+' : ''}${e.delta}) → ${v}`;
    return `<circle cx="${x(i)}" cy="${y(v)}" r="5" class="${e.won ? 'dw' : 'dl'}"><title>${esc(tip)}</title></circle>`;
  }).join('');
  const t = (yy, v) => `<text x="${padL - 6}" y="${yy + 4}" text-anchor="end" font-size="11" fill="#5b6675">${v}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Elo rating after each match">
    <line x1="${padL}" x2="${W - padR}" y1="${y(base)}" y2="${y(base)}" stroke="#c4cad3" stroke-dasharray="4 4"/>
    ${t(y(base), base)}${[max - 10, min + 10].filter(v => Math.abs(y(v) - y(base)) > 14).map(v => t(y(v), v)).join('')}
    <polyline fill="none" stroke="#e8590c" stroke-width="2.5" points="${pts}"/>${dots}
    <text x="${padL}" y="${H - 8}" font-size="11" fill="#5b6675">start</text>
    <text x="${W - padR}" y="${H - 8}" font-size="11" fill="#5b6675" text-anchor="end">match ${values.length - 1}</text></svg>
    <p class="muted small">Hover a dot for the match. Green = win, red = loss. Dashed line = starting rating.</p>`;
}
async function loadProfile(id) {
  const p = await api('/api/players/' + id);
  const recent = [...p.log].reverse().slice(0, 10);
  $('profile').innerHTML = `<a class="back" href="#/rankings">← Back</a><h2>${esc(p.name)}</h2>
    <div class="stats"><div><b>${p.rank ? '#' + p.rank : '–'}</b>Rank</div><div><b>${p.elo}</b>Elo</div>
    <div><b>${p.wins}–${p.losses}</b>Record</div></div>
    <h3>Elo over time</h3>${chart(p.history, p.log)}
    <h3>Recent matches</h3>
    ${recent.length ? '<table><tr><th>Result</th><th>Opponent</th><th class="num">Score</th><th class="num">Elo ±</th><th class="num hide-sm">When</th></tr>' +
      recent.map(e => `<tr><td class="${e.won ? 'up' : 'down'}">${e.won ? 'Win' : 'Loss'}</td><td>${playerLink(e.vsId, e.vs)}</td>
        <td class="num">${e.score}</td><td class="num ${e.won ? 'up' : 'down'}">${e.delta > 0 ? '+' : '−'}${Math.abs(e.delta)}</td>
        <td class="num hide-sm muted">${ago(e.at)}</td></tr>`).join('') + '</table>'
      : '<p class="muted">No matches yet. <a class="cta" href="#/record">Record one →</a></p>'}
    <h3>Record vs each opponent</h3>
    ${p.opponents.length ? '<table><tr><th>Opponent</th><th class="num">Wins</th><th class="num">Losses</th></tr>' +
      p.opponents.map(o => `<tr><td>${esc(o.name)}</td><td class="num up">${o.wins}</td><td class="num down">${o.losses}</td></tr>`).join('') + '</table>'
      : '<p class="muted">No matches yet.</p>'}`;
}

route();
