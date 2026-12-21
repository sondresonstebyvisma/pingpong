// Table tennis ranking server. No dependencies: needs only Node 22+.
// Run with:  node server.js   then open http://localhost:3000
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { START_ELO, eloDelta } = require('./elo');

const PORT = process.env.PORT || 3000;
const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'pingpong.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE
  );
  CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    winner_id INTEGER NOT NULL REFERENCES players(id),
    loser_id INTEGER NOT NULL REFERENCES players(id),
    winner_score INTEGER NOT NULL,
    loser_score INTEGER NOT NULL,
    winner_elo_before INTEGER NOT NULL,
    loser_elo_before INTEGER NOT NULL,
    delta INTEGER NOT NULL,
    played_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Table tennis rule: first to 11, and you must win by at least 2 points.
// Valid: 11-0 ... 11-9, then 12-10, 13-11, 14-12 and so on.
function validateScore(ws, ls) {
  if (!Number.isInteger(ws) || !Number.isInteger(ls) || ws < 0 || ls < 0)
    return 'Scores must be whole numbers';
  if (ws <= ls) return 'Winner must have the higher score (no draws)';
  if (ws < 11) return 'The winner needs at least 11 points';
  if (ws === 11 && ls > 9) return '11-10 is not a finished game: you must win by 2 (e.g. 12-10)';
  if (ws > 11 && ws - ls !== 2) return 'Past 11 points the winner must lead by exactly 2 (e.g. 13-11)';
  return null;
}

// Replay all matches in order to compute ratings, records and rank movement.
function computeStats() {
  const players = db.prepare('SELECT id, name FROM players').all();
  const matches = db.prepare('SELECT * FROM matches ORDER BY id').all();
  const stats = {};
  for (const p of players) {
    stats[p.id] = { id: p.id, name: p.name, elo: START_ELO, wins: 0, losses: 0, streak: 0, history: [START_ELO] };
  }
  const rankOf = () =>
    Object.values(stats).filter(s => s.wins + s.losses > 0)
      .sort((a, b) => b.elo - a.elo || b.wins - a.wins || a.name.localeCompare(b.name))
      .map(s => s.id);

  let prevRanks = {};
  matches.forEach((m, i) => {
    if (i === matches.length - 1) {
      rankOf().forEach((id, idx) => (prevRanks[id] = idx + 1));
    }
    const w = stats[m.winner_id], l = stats[m.loser_id];
    w.elo += m.delta; l.elo -= m.delta;
    w.wins++; l.losses++;
    w.streak = w.streak > 0 ? w.streak + 1 : 1;
    l.streak = l.streak < 0 ? l.streak - 1 : -1;
    w.history.push(w.elo); l.history.push(l.elo);
  });

  const ranked = rankOf();
  const rankings = ranked.map((id, idx) => {
    const s = stats[id];
    const prev = prevRanks[id];
    return { rank: idx + 1, ...s, history: undefined,
      games: s.wins + s.losses,
      winPct: Math.round((100 * s.wins) / (s.wins + s.losses)),
      change: prev ? prev - (idx + 1) : 0, isNew: !prev && matches.length > 1 };
  });
  const unranked = Object.values(stats).filter(s => s.wins + s.losses === 0)
    .map(s => ({ ...s, history: undefined }));
  return { stats, matches, rankings, unranked };
}

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}

async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  try {
    if (route === 'GET /api/players') {
      return json(res, 200, db.prepare('SELECT id, name FROM players ORDER BY name').all());
    }
    if (route === 'POST /api/players') {
      const { name } = await readBody(req);
      const clean = String(name || '').trim().slice(0, 40);
      if (!clean) return json(res, 400, { error: 'Name is required' });
      try {
        const r = db.prepare('INSERT INTO players (name) VALUES (?)').run(clean);
        return json(res, 201, { id: Number(r.lastInsertRowid), name: clean });
      } catch { return json(res, 409, { error: 'That player already exists' }); }
    }
    if (route === 'GET /api/rankings') {
      const { rankings, unranked } = computeStats();
      return json(res, 200, { rankings, unranked });
    }
    if (route === 'POST /api/matches') {
      const b = await readBody(req);
      const winner = Number(b.winner_id), loser = Number(b.loser_id);
      const ws = Number(b.winner_score), ls = Number(b.loser_score);
      if (!winner || !loser || winner === loser) return json(res, 400, { error: 'Pick two different players' });
      const scoreError = validateScore(ws, ls);
      if (scoreError) return json(res, 400, { error: scoreError });
      const { stats } = computeStats();
      if (!stats[winner] || !stats[loser]) return json(res, 400, { error: 'Unknown player' });
      const delta = eloDelta(stats[winner].elo, stats[loser].elo);
      db.prepare(`INSERT INTO matches (winner_id, loser_id, winner_score, loser_score,
        winner_elo_before, loser_elo_before, delta) VALUES (?,?,?,?,?,?,?)`)
        .run(winner, loser, ws, ls, stats[winner].elo, stats[loser].elo, delta);
      return json(res, 201, { delta });
    }
    if (route === 'GET /api/matches') {
      const rows = db.prepare(`
        SELECT m.id, m.played_at, m.winner_score, m.loser_score, m.delta,
               m.winner_id, w.name AS winner, m.loser_id, l.name AS loser
        FROM matches m JOIN players w ON w.id = m.winner_id JOIN players l ON l.id = m.loser_id
        ORDER BY m.id DESC LIMIT 200`).all();
      return json(res, 200, rows);
    }
    if (route === 'DELETE /api/matches/last') {
      const last = db.prepare('SELECT id FROM matches ORDER BY id DESC LIMIT 1').get();
      if (!last) return json(res, 404, { error: 'No matches to undo' });
      db.prepare('DELETE FROM matches WHERE id = ?').run(last.id);
      return json(res, 200, { deleted: last.id });
    }
    if (route === 'GET /api/headtohead') {
      const rows = db.prepare('SELECT winner_id, loser_id, COUNT(*) n FROM matches GROUP BY winner_id, loser_id').all();
      return json(res, 200, rows);
    }
    const m = url.pathname.match(/^\/api\/players\/(\d+)$/);
    if (req.method === 'GET' && m) {
      const { stats, rankings } = computeStats();
      const s = stats[Number(m[1])];
      if (!s) return json(res, 404, { error: 'Not found' });
      const r = rankings.find(x => x.id === s.id);
      const opp = db.prepare(`
        SELECT p.name,
          SUM(CASE WHEN m.winner_id = @id THEN 1 ELSE 0 END) wins,
          SUM(CASE WHEN m.loser_id = @id THEN 1 ELSE 0 END) losses
        FROM matches m JOIN players p ON p.id = CASE WHEN m.winner_id = @id THEN m.loser_id ELSE m.winner_id END
        WHERE m.winner_id = @id OR m.loser_id = @id GROUP BY p.id ORDER BY (wins + losses) DESC`).all({ id: s.id });
      return json(res, 200, { id: s.id, name: s.name, elo: s.elo, wins: s.wins, losses: s.losses,
        rank: r ? r.rank : null, history: s.history, opponents: opp });
    }
    return json(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Server error' });
  }
}

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return api(req, res, url);
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  const full = path.join(__dirname, 'public', path.normalize(file));
  if (!full.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream' });
    res.end(data);
  });
});
server.listen(PORT, '0.0.0.0', () => console.log(`Table tennis ranking running at http://localhost:${PORT}`));
