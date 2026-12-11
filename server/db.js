// Storage for the whole club database (one JSON document).
//
//  • Upstash Redis — used automatically when its environment variables exist
//    (connect "Upstash for Redis" to the project in Vercel → Storage).
//  • JSON file    — server/data/db.json, used when running on your own computer
//    or any normal Node host.
//  • Memory       — last resort on Vercel when no database is connected yet:
//    the site works, but admin changes are not kept.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Redis } from '@upstash/redis';
import { seed, seedMatches, seedTeams, seedTable, seedPlayers, seedManagement, newPlayersDec2026, newGallery2026, newHeroSlides, SEED_VERSION } from './seed.js';

// Vercel names these variables differently depending on how the database was
// connected (and may add a custom prefix such as "STORAGE_"), so look for any of them.
const env = process.env;
const findEnv = (...suffixes) => {
  for (const sfx of suffixes) if (env[sfx]) return env[sfx];
  for (const sfx of suffixes) {
    const k = Object.keys(env).find((n) => n.endsWith('_' + sfx) && env[n]);
    if (k) return env[k];
  }
  return null;
};
const REST_URL = findEnv('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL');
const REST_TOKEN = findEnv('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN');
// "Redis" from the Vercel Marketplace (Redis Cloud) only gives a redis:// connection string.
const TCP_URL = REST_URL && REST_TOKEN ? null : findEnv('REDIS_URL', 'KV_URL');

let redis = null;
if (REST_URL && REST_TOKEN) {
  redis = new Redis({ url: REST_URL, token: REST_TOKEN });
} else if (TCP_URL) {
  const { createClient } = await import('redis');
  const client = createClient({ url: TCP_URL, socket: { connectTimeout: 8000 } });
  client.on('error', (e) => console.error('Redis error', e.message));
  let ready = null;
  const conn = () => (ready ||= client.connect().catch((e) => { ready = null; throw e; }));
  redis = {
    async get(k) { await conn(); const v = await client.get(k); return v == null ? null : JSON.parse(v); },
    async set(k, v) { await conn(); return client.set(k, JSON.stringify(v)); },
  };
}
const KEY = 'hopefc:db';
const LIVE_KEY = 'hopefc:live';

const MODE = redis ? 'redis' : process.env.VERCEL ? 'memory' : 'file';
if (MODE === 'memory') console.warn('No Redis database found — admin changes will NOT be saved on Vercel.');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'server', 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
if (MODE === 'file') fs.mkdirSync(UPLOADS_DIR, { recursive: true });

/** A match as the public may see it: lineups stay hidden until the admin releases them. */
export function publicMatch(m) {
  if (!m || !m.lineup || m.lineup.published) return m;
  const { lineup, ...rest } = m;
  return rest;
}

let state = null;
let pending = Promise.resolve();

/* ---------------- raw read / write ---------------- */
async function readRaw() {
  if (MODE === 'redis') return (await redis.get(KEY)) || null;
  if (MODE === 'file' && fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  return null;
}

async function writeRaw(json) {
  if (MODE === 'redis') {
    const s = JSON.parse(json);
    const live = s.live.matchId ? s.matches.find((m) => m.id === s.live.matchId) || null : null;
    await Promise.all([redis.set(KEY, s), redis.set(LIVE_KEY, { rev: s.rev, match: publicMatch(live) })]);
  } else if (MODE === 'file') {
    const tmp = DB_FILE + '.tmp';
    await fs.promises.writeFile(tmp, json);
    await fs.promises.rename(tmp, DB_FILE);
  }
}

/* ---------------- shaping & migrations ---------------- */
function prepare(raw) {
  let s;
  let changed = false;
  if (raw) {
    s = raw;
    s.version = s.version || 1;
    for (const [k, v] of Object.entries(seed)) if (s[k] === undefined) { s[k] = structuredClone(v); changed = true; }
  } else {
    s = structuredClone(seed);
    changed = true;
  }
  if ((s.version || 1) < SEED_VERSION) { migrate(s); changed = true; }
  if (!s.users.length) {
    const username = process.env.ADMIN_USER || 'admin';
    const password = process.env.ADMIN_PASSWORD || 'HopeFC2022!';
    s.users.push({ id: 'u01', username, name: 'Club Administrator', hash: bcrypt.hashSync(password, 10) });
    console.log(`\n  ⚽  Admin account created → username: ${username}  password: ${password}`);
    console.log('     Change this password in Admin → Settings after your first login.\n');
    changed = true;
  }
  if (!s.jwtSecret) { s.jwtSecret = crypto.randomBytes(48).toString('hex'); changed = true; }
  if (typeof s.rev !== 'number') { s.rev = 1; changed = true; }
  return { s, changed };
}

// Bring older installs up to date without overwriting anything the admin changed.
function migrate(s) {
  const v = s.version || 1;
  if (v < 2) {
    if (!s.teams?.length) s.teams = structuredClone(seedTeams);
    if (!s.table?.rows?.length) s.table = structuredClone(seedTable);
    for (const sm of seedMatches) {
      const m = s.matches.find((x) => x.id === sm.id);
      if (!m) s.matches.push(structuredClone(sm));
      else if (m.id === 'm01' && m.status === 'scheduled' && !m.hopeScore && !m.oppScore) Object.assign(m, structuredClone(sm));
    }
    if (s.content.league === "Women's Super League") s.content.league = seed.content.league;
  }
  if (v < 3) {
    // New crests for Mighty Gunners and Desert Queens — only fill logos that are still empty.
    const logos = [['t-gunners', /gunners/i, '/images/teams/mighty-gunners.png'], ['t-desert', /desert queens/i, '/images/teams/desert-queens.png']];
    for (const [id, re, logo] of logos) {
      const t = (s.teams || []).find((x) => x.id === id || re.test(x.name));
      if (t && !t.logo) t.logo = logo;
      for (const m of s.matches || []) if (re.test(m.opponent || '') && !m.opponentLogo) m.opponentLogo = logo;
    }
  }
  if (v < 4) {
    // FNB WSL rounds 4 & 5 (official results and log of 22 Nov 2026).
    // Only fills in what is missing or still pending — players and other edits are untouched.
    const round = (n) => `Round ${n}`;
    for (const sm of seedMatches.filter((x) => x.id === 'm04' || x.id === 'm05')) {
      const n = sm.competition.match(/Round (\d+)/)[1];
      const m = s.matches.find((x) => x.id === sm.id)
        || s.matches.find((x) => x.opponent === sm.opponent && (x.competition || '').includes(round(n)))
        || s.matches.find((x) => x.opponent === sm.opponent && x.status !== 'finished' && x.date.slice(0, 10) === sm.date.slice(0, 10));
      if (!m) s.matches.push(structuredClone(sm));
      else if (m.status !== 'finished') {
        Object.assign(m, { status: 'finished', hopeScore: sm.hopeScore, oppScore: sm.oppScore, period: 'FT',
          clock: { running: false, base: 0, startedAt: null } });
        if (s.live?.matchId === m.id) s.live.matchId = null;
      }
    }
    // Replace the log only if it is still from before round 5.
    if (!s.table?.rows?.length || s.table.rows.every((r) => r.p < 5)) {
      const ids = new Set((s.teams || []).map((t) => t.id));
      s.table = { ...structuredClone(seedTable), title: s.table?.title || seedTable.title };
      s.table.rows = s.table.rows.filter((r) => ids.has(r.teamId));
    }
  }
  if (v < 5) {
    // FNB WSL rounds 6 & 7 fixtures (NFA, 23 Nov 2026). Adds each Hope match only if it isn't there yet
    // (same opponent in that round, or on that day) — never changes a match the admin already created.
    for (const sm of seedMatches.filter((x) => x.id === 'm06' || x.id === 'm07')) {
      const n = sm.competition.match(/Round (\d+)/)[1];
      const exists = s.matches.some((x) => x.id === sm.id
        || (x.opponent === sm.opponent && ((x.competition || '').includes(`Round ${n}`) || (x.date || '').slice(0, 10) === sm.date.slice(0, 10))));
      if (!exists) s.matches.push(structuredClone(sm));
    }
  }
  if (v < 6) {
    // FNB WSL rounds 8 & 9 fixtures (NFA, 30 Nov 2026) — same rule as above: only adds what is missing.
    for (const sm of seedMatches.filter((x) => x.id === 'm08' || x.id === 'm09')) {
      const n = sm.competition.match(/Round (\d+)/)[1];
      const exists = s.matches.some((x) => x.id === sm.id
        || (x.opponent === sm.opponent && ((x.competition || '').includes(`Round ${n}`) || (x.date || '').slice(0, 10) === sm.date.slice(0, 10))));
      if (!exists) s.matches.push(structuredClone(sm));
    }
    // Weekend photo shoot: put the new photos at the front of the gallery.
    const g = s.content.gallery || [];
    s.content.gallery = [...newGallery2026.filter((x) => !g.includes(x)), ...g];
  }
  if (v < 7) {
    // New player cards p12–p15 for the weekend squad photos (names and numbers are edited in Admin → Players).
    for (const sp of seedPlayers.filter((p) => ['p12', 'p13', 'p14', 'p15'].includes(p.id))) {
      if (!s.players.some((p) => p.id === sp.id || p.photo === sp.photo)) s.players.push(structuredClone(sp));
    }
  }
  if (v < 8) {
    // Management portraits — added only if that card/photo isn't there yet.
    s.staff = s.staff || [];
    for (const st of seedManagement) {
      if (!s.staff.some((x) => x.id === st.id || x.photo === st.photo)) s.staff.push(structuredClone(st));
    }
  }
  if (v < 9) {
    // More players in the hero: give the 3rd slide its own cut-out (it repeated the captain)
    // and add the new slides — only images that aren't on a slide yet, admin edits untouched.
    const slides = (s.content.slides ||= []);
    const third = slides[2];
    if (third && third.image === '/images/hero-player.png' && !slides.some((x) => x.image === '/images/hero-player-3.webp')) {
      third.image = '/images/hero-player-3.webp';
    }
    for (const hs of newHeroSlides) {
      if (!slides.some((x) => x.image === hs.image)) slides.push(structuredClone(hs));
    }
  }
  if (v < 10) {
    // Captain Rosalia "Roxen" Nangombe (#9) and Laina "Maggie" Rudolf (#17) — added only if not there yet.
    for (const np of newPlayersDec2026) {
      if (s.players.some((p) => p.id === np.id || p.photo === np.photo)) continue;
      if (np.captain) for (const p of s.players) p.captain = false;
      s.players.push(structuredClone(np));
    }
  }
  if (v < 11) {
    // Cut-out photos (no background) for the lineup graphics — only for players still using their original photo.
    for (const p of s.players) {
      const m = /^\/images\/players\/(p\d\d)\.jpg$/.exec(p.photo || '');
      if (m && !p.cutout && Number(m[1].slice(1)) <= 17) p.cutout = `/images/players/cut/${m[1]}.webp`;
    }
  }
  if (v < 12) {
    // Pamwe SC crest — fills the logo only where it is still empty.
    const logo = '/images/teams/pamwe.png';
    const t = (s.teams || []).find((x) => x.id === 't-pamwe' || /pamwe/i.test(x.name));
    if (t && !t.logo) t.logo = logo;
    for (const m of s.matches || []) if (/pamwe/i.test(m.opponent || '') && !m.opponentLogo) m.opponentLogo = logo;
  }
  if (v < 13) {
    // Restore the Round 8 home game against Pamwe SC (deleted by mistake on 2 Dec 2026) — only if it isn't there.
    const sm = seedMatches.find((x) => x.id === 'm08');
    const exists = s.matches.some((x) => x.id === 'm08'
      || (/pamwe/i.test(x.opponent || '') && ((x.competition || '').includes('Round 8') || (x.date || '').slice(0, 10) === sm.date.slice(0, 10))));
    if (sm && !exists) s.matches.push(structuredClone(sm));
  }
  if (v < 14) {
    // Amended FNB Women's Super League 2026/27 master fixture: update rounds 1–9,
    // then add all remaining Hope FFC fixtures for rounds 10–22.
    for (const sm of seedMatches) {
      const n = sm.competition.match(/Round (\d+)/)?.[1];
      const m = s.matches.find((x) => x.id === sm.id)
        || s.matches.find((x) => x.opponent === sm.opponent && (x.competition || '').includes(`Round ${n}`));
      if (!m) {
        s.matches.push(structuredClone(sm));
      } else if (m.status !== 'finished') {
        Object.assign(m, {
          opponent: sm.opponent,
          opponentLogo: sm.opponentLogo,
          competition: sm.competition,
          venue: sm.venue,
          date: sm.date,
          home: sm.home,
        });
        delete m.timeTbc;
      } else {
        // Preserve scores and status for completed games, but keep amended fixture details.
        Object.assign(m, {
          opponent: sm.opponent,
          opponentLogo: sm.opponentLogo,
          competition: sm.competition,
          venue: sm.venue,
          date: sm.date,
          home: sm.home,
        });
        delete m.timeTbc;
      }
    }
  }
  s.version = SEED_VERSION;
}

/* ---------------- public API ---------------- */
export const db = {
  mode: MODE,
  get: () => state,
  id: (p) => `${p}${crypto.randomBytes(5).toString('hex')}`,

  /** Load the latest data. On Redis every request reads fresh data (many server instances). */
  async refresh() {
    if (state && MODE !== 'redis') return state;
    const { s, changed } = prepare(await readRaw());
    state = s;
    if (changed) { state.rev += 1; pending = writeRaw(JSON.stringify(state)); await pending; }
    return state;
  },

  /** Queue a write of the current data. `flush()` waits for it and fails if the write failed. */
  saves: 0,
  save() {
    db.saves += 1;
    state.rev = (state.rev || 0) + 1;
    const json = JSON.stringify(state);
    const write = pending.catch(() => {}).then(() => writeRaw(json));
    pending = write;
    write.catch((e) => console.error('DB write failed', e));
    return write;
  },
  flush: () => pending,
  /** Wait for queued writes, ignoring failures from earlier requests. */
  settle: () => pending.catch(() => {}),

  /** Small, fast read used by visitors' browsers to check for live updates. */
  async liveSnapshot() {
    if (MODE === 'redis') {
      const snap = await redis.get(LIVE_KEY);
      if (snap) return snap;
    }
    const s = await db.refresh();
    const live = s.live.matchId ? s.matches.find((m) => m.id === s.live.matchId) || null : null;
    return { rev: s.rev, match: publicMatch(live) };
  },
};

export const jwtSecret = () => process.env.JWT_SECRET || state.jwtSecret;
