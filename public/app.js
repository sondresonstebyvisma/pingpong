const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(url, opts) {
  const res = await fetch(url, opts && { ...opts, headers: { 'Content-Type': 'application/json' }, body: opts.body && JSON.stringify(opts.body) });
  const data = await res.json();
  if (res.status === 401 && url !== '/api/login') { showLogin(); throw new Error('Login required'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

// ---- Login ----
function showLogin() {
  for (const s of ['rankings', 'record', 'history', 'h2h', 'profile']) $(s).hidden = true;
  $('login').hidden = false;
}
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  try {
    await api('/api/login', { method: 'POST', body: { password: $('pw').value } });
    $('login').hidden = true; $('pw').value = ''; $('loginMsg').textContent = '';
    show('rankings');
  } catch (err) { $('loginMsg').textContent = err.message; }
};

// ---- Tabs ----
function show(tab) {
  $('login').hidden = true;
  for (const s of ['rankings', 'record', 'history', 'h2h', 'profile']) $(s).hidden = s !== tab;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  ({ rankings: loadRankings, record: loadPlayers, history: loadHistory, h2h: loadH2H })[tab]?.();
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.tab));

// ---- Rankings ----
function arrow(r) {
  if (r.isNew) return '<span class="up">new</span>';
  if (r.change > 0) return `<span class="up">▲${r.change}</span>`;
  if (r.change < 0) return `<span class="down">▼${-r.change}</span>`;
  return '<span class="flat">–</span>';
}
async function loadRankings() {
  const { rankings, unranked } = await api('/api/rankings');
  let html = '<h2>Rankings</h2>';
  if (!rankings.length) html += '<p class="muted">No matches yet. Add players and record your first match!</p>';
  else {
    html += '<table><tr><th>#</th><th></th><th>Player</th><th class="num">Elo</th><th class="num">W–L</th><th class="num hide-sm">Win %</th><th class="num hide-sm">Streak</th></tr>';
    for (const r of rankings) {
      const st = r.streak > 0 ? `${r.streak}W` : `${-r.streak}L`;
      html += `<tr class="${r.rank === 1 ? 'first' : ''}"><td class="rank">${r.rank === 1 ? '👑' : r.rank}</td><td>${arrow(r)}</td>
        <td><a class="player" onclick="openPlayer(${r.id})">${esc(r.name)}</a></td><td class="num">${r.elo}</td>
        <td class="num">${r.wins}–${r.losses}</td><td class="num hide-sm">${r.winPct}%</td><td class="num hide-sm">${st}</td></tr>`;
    }
    html += '</table>';
  }
  if (unranked.length) html += `<p class="muted">Not yet played: ${unranked.map(u => esc(u.name)).join(', ')}</p>`;
  $('rankings').innerHTML = html;
}

// ---- Record match / players ----
async function loadPlayers() {
  const players = await api('/api/players');
  const opts = '<option value="">Choose…</option>' + players.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  $('winner').innerHTML = opts; $('loser').innerHTML = opts;
}
function msg(id, text, err) { $(id).textContent = text; $(id).className = 'msg' + (err ? ' err' : ''); }
$('matchForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const r = await api('/api/matches', { method: 'POST', body: {
      winner_id: $('winner').value, loser_id: $('loser').value, winner_score: $('ws').value, loser_score: $('ls').value } });
    msg('matchMsg', `Saved! Winner gained ${r.delta} Elo.`);
    $('winner').value = ''; $('loser').value = ''; $('ws').value = 11; $('ls').value = 0;
  } catch (err) { msg('matchMsg', err.message, true); }
};
$('playerForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const p = await api('/api/players', { method: 'POST', body: { name: $('newName').value } });
    msg('playerMsg', `Added ${p.name}.`); $('newName').value = ''; loadPlayers();
  } catch (err) { msg('playerMsg', err.message, true); }
};
$('undo').onclick = async () => {
  if (!confirm('Delete the most recent match?')) return;
  try { await api('/api/matches/last', { method: 'DELETE' }); msg('matchMsg', 'Last match removed.'); }
  catch (err) { msg('matchMsg', err.message, true); }
};

// ---- History ----
async function loadHistory() {
  const rows = await api('/api/matches');
  let html = '<h2>Match history</h2>';
  if (!rows.length) html += '<p class="muted">No matches yet.</p>';
  else {
    html += '<table><tr><th>When</th><th>Winner</th><th class="num">Score</th><th>Loser</th><th class="num">Elo ±</th></tr>';
    for (const m of rows) {
      const when = new Date(m.played_at.replace(' ', 'T') + 'Z').toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
      html += `<tr><td class="muted">${when}</td><td><a class="player" onclick="openPlayer(${m.winner_id})">${esc(m.winner)}</a></td>
        <td class="num">${m.winner_score}–${m.loser_score}</td><td><a class="player" onclick="openPlayer(${m.loser_id})">${esc(m.loser)}</a></td>
        <td class="num"><span class="up">+${m.delta}</span> / <span class="down">−${m.delta}</span></td></tr>`;
    }
    html += '</table>';
  }
  $('history').innerHTML = html;
}

// ---- Head-to-head grid (row player's wins – losses against column player) ----
async function loadH2H() {
  const [players, rows] = await Promise.all([api('/api/players'), api('/api/headtohead')]);
  const wins = {}; rows.forEach(r => (wins[`${r.winner_id}-${r.loser_id}`] = r.n));
  let html = '<h2>Head-to-head</h2><p class="muted">Read across: the row player\'s wins–losses against the column player.</p>';
  if (players.length < 2) html += '<p class="muted">Add at least two players.</p>';
  else {
    html += '<div class="grid"><table><tr><th></th>' + players.map(p => `<th>${esc(p.name)}</th>`).join('') + '</tr>';
    for (const a of players) {
      html += `<tr><th>${esc(a.name)}</th>`;
      for (const b of players) {
        if (a.id === b.id) { html += '<td class="diag"></td>'; continue; }
        const w = wins[`${a.id}-${b.id}`] || 0, l = wins[`${b.id}-${a.id}`] || 0;
        const cls = w > l ? 'up' : w < l ? 'down' : 'flat';
        html += `<td class="${cls}">${w + l ? `${w}–${l}` : '·'}</td>`;
      }
      html += '</tr>';
    }
    html += '</table></div>';
  }
  $('h2h').innerHTML = html;
}

// ---- Player profile with Elo chart ----
function chart(values) {
  if (values.length < 2) return '<p class="muted">No matches yet.</p>';
  const W = 600, H = 160, pad = 24;
  const min = Math.min(...values) - 10, max = Math.max(...values) + 10;
  const x = i => pad + (i * (W - 2 * pad)) / (values.length - 1);
  const y = v => H - pad - ((v - min) / (max - min)) * (H - 2 * pad);
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%"><polyline fill="none" stroke="#e8590c" stroke-width="2.5" points="${pts}"/>
    <text x="4" y="${y(max - 10) + 4}" font-size="11" fill="#6b7686">${max - 10}</text>
    <text x="4" y="${y(min + 10) + 4}" font-size="11" fill="#6b7686">${min + 10}</text></svg>`;
}
async function openPlayer(id) {
  const p = await api('/api/players/' + id);
  for (const s of ['rankings', 'record', 'history', 'h2h']) $(s).hidden = true;
  $('profile').hidden = false;
  $('profile').innerHTML = `<button class="back" onclick="show('rankings')">← Back</button><h2>${esc(p.name)}</h2>
    <div class="stats"><div><b>${p.rank ? '#' + p.rank : '–'}</b>Rank</div><div><b>${p.elo}</b>Elo</div>
    <div><b>${p.wins}–${p.losses}</b>Record</div></div>
    <h3>Elo over time</h3>${chart(p.history)}
    <h3>Record vs each opponent</h3>
    ${p.opponents.length ? '<table><tr><th>Opponent</th><th class="num">Wins</th><th class="num">Losses</th></tr>' +
      p.opponents.map(o => `<tr><td>${esc(o.name)}</td><td class="num up">${o.wins}</td><td class="num down">${o.losses}</td></tr>`).join('') + '</table>'
      : '<p class="muted">No matches yet.</p>'}`;
}

loadRankings().catch(() => {});
