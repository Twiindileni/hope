// Fixtures, result and birthday posters for social media (drawn on a canvas, like the lineup graphics).
import { fmtTime } from '../../lib/format.js';
import {
  BODY, C, CREST, DISPLAY, FNB_LOGO, FORMATS, WSL_LOGO,
  displayName, drawContain, drawFeature, fitFont, initials, loadImg, roundRect, spaced, teamLogo, wrapLines,
} from './graphicsKit.js';

export const SCRIPT = '"Kaushan Script", "Brush Script MT", cursive';

/* ---------- small helpers ---------- */
const up = (s) => String(s || '').toUpperCase();
const dayLong = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long' });
const dayShort = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }).replace(/,/g, '');
const timeOf = (m) => (m.timeTbc ? 'TBC' : fmtTime(m.date).replace(':', 'H'));
const roundOf = (m) => (m.competition || '').match(/Round\s*\d+/i)?.[0] || '';

// a tiny seeded random, so confetti and brush strokes look the same every time
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function seedOf(str) { let h = 7; for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }

function halftone(ctx, x, y, w, h, color, alpha, step = 22) {
  ctx.save();
  ctx.fillStyle = color;
  for (let yy = 0; yy < h; yy += step) {
    for (let xx = 0; xx < w; xx += step) {
      const t = 1 - Math.hypot(xx / w, yy / h) / 1.2;
      if (t <= 0) continue;
      ctx.globalAlpha = alpha * t;
      ctx.beginPath(); ctx.arc(x + xx, y + yy, step * 0.22 * t + 0.6, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

/** Crest, league and sponsor logos on the left, hashtag and club name on the right. */
function footerBar(ctx, W, H, o, im, { h, dark = true } = {}) {
  const y = H - h;
  ctx.fillStyle = dark ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.08)'; ctx.fillRect(0, y, W, h);
  ctx.fillStyle = C.gold; ctx.fillRect(0, y, W, 4);
  const fl = h * 0.62; const fy = y + (h - fl) / 2 + 2;
  let fx = 40;
  for (const img of [im.crest, im.wsl, im.fnb]) if (img) { drawContain(ctx, img, fx, fy, fl, fl); fx += fl + 20; }
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff';
  fitFont(ctx, o.footer || '', W - fx - 60, Math.round(h * 0.27), 700, BODY);
  ctx.fillText(o.footer || '', W - 40, y + h / 2 - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  fitFont(ctx, up(o.clubName), W - fx - 60, Math.round(h * 0.145), 500, BODY);
  spaced(ctx, up(o.clubName), W - 40, y + h / 2 + h * 0.24, 1.5, 'right');
}

/* ================================================================
   FIXTURES — "Match schedule" with a card per game
================================================================ */
function drawFixtures(ctx, W, H, o, im) {
  const story = o.format === 'story';
  const bg = ctx.createRadialGradient(W / 2, H * 0.25, 40, W / 2, H * 0.4, H * 0.9);
  bg.addColorStop(0, '#8e0a1c'); bg.addColorStop(0.55, '#5c0511'); bg.addColorStop(1, '#2f0208');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  halftone(ctx, 0, 0, W * 0.5, H * 0.35, C.gold, 0.16);
  ctx.save(); ctx.translate(W, H); ctx.scale(-1, -1); halftone(ctx, 0, 0, W * 0.5, H * 0.35, C.gold, 0.16); ctx.restore();

  const fx = o.fixtures;
  const footH = story ? 150 : 104;
  let y = story ? 90 : 44;
  // crest
  const cs = story ? 150 : 112;
  if (im.crest) drawContain(ctx, im.crest, (W - cs) / 2, y, cs, cs);
  y += cs + (story ? 46 : 34);
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.9)';
  const comp = up(`${o.league || ''}${o.season ? ` ${o.season}` : ''}`);
  fitFont(ctx, comp, W - 160, story ? 24 : 20, 600, BODY);
  spaced(ctx, comp, W / 2, y, 2.5);

  // two-tone title: first word gold, the rest white
  const words = up(o.title || 'Match Schedule').split(/\s+/);
  const t1 = words[0]; const t2 = words.slice(1).join(' ');
  const s1 = story ? 180 : 128; const s2 = story ? 140 : 100;
  y += s1 * 1.02 + (story ? 30 : 22);
  ctx.fillStyle = C.gold;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  fitFont(ctx, t1, W - 120, s1, 400, DISPLAY);
  ctx.fillText(t1, W / 2, y);
  if (t2) {
    ctx.fillStyle = '#fff';
    y += s2 * 1.08;
    fitFont(ctx, t2, W - 120, s2, 400, DISPLAY);
    ctx.fillText(t2, W / 2, y);
  }
  ctx.restore();

  // pill
  const pill = up(o.pill);
  if (pill) {
    y += story ? 40 : 30;
    ctx.font = `700 ${story ? 30 : 25}px ${BODY}`;
    const pw = ctx.measureText(pill).width + 70; const ph = story ? 62 : 52;
    ctx.fillStyle = C.gold; roundRect(ctx, (W - pw) / 2, y, pw, ph, ph / 2); ctx.fill();
    ctx.fillStyle = '#5c0511'; ctx.textBaseline = 'middle'; ctx.fillText(pill, W / 2, y + ph / 2 + 1); ctx.textBaseline = 'alphabetic';
    y += ph;
  }
  // date line (when every game is on the same day)
  const sameDay = fx.length && fx.every((f) => f.match.date.slice(0, 10) === fx[0].match.date.slice(0, 10));
  if (sameDay) {
    y += story ? 76 : 60;
    const d = up(dayLong(fx[0].match.date));
    ctx.fillStyle = '#fff'; fitFont(ctx, d, W - 300, story ? 38 : 32, 500, BODY);
    const tw = spaced(ctx, d, W / 2, y, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(W / 2 - tw / 2 - 150, y - 12, 120, 3); ctx.fillRect(W / 2 + tw / 2 + 30, y - 12, 120, 3);
  }

  // cards
  const top = y + (story ? 60 : 44);
  const avail = H - footH - top - (story ? 40 : 24);
  const n = Math.max(1, fx.length);
  const slot = avail / n;
  const tabUp = story ? 30 : 25; const infoH = story ? 50 : 42;
  const ch = Math.min(story ? 210 : 176, slot - tabUp - infoH - (story ? 24 : 14));
  const cx0 = story ? 50 : 44; const cw = W - cx0 * 2;
  fx.forEach((f, i) => {
    const m = f.match;
    const cy = top + i * slot + tabUp + (slot - ch - tabUp - infoH) / 2;
    // card
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
    const g = ctx.createLinearGradient(0, cy, 0, cy + ch);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d9d4d6');
    roundRect(ctx, cx0, cy, cw, ch, ch * 0.22); ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    // centre VS block
    const vw = ch * 0.95; const vx = W / 2 - vw / 2;
    ctx.beginPath();
    ctx.moveTo(vx - ch * 0.12, cy); ctx.lineTo(vx + vw + ch * 0.12, cy);
    ctx.lineTo(vx + vw - ch * 0.05, cy + ch * 0.8); ctx.lineTo(W / 2, cy + ch * 1.04); ctx.lineTo(vx + ch * 0.05, cy + ch * 0.8);
    ctx.closePath();
    const vg = ctx.createLinearGradient(0, cy, 0, cy + ch);
    vg.addColorStop(0, '#b50c24'); vg.addColorStop(1, '#6a0613');
    ctx.fillStyle = vg; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `italic 800 ${Math.round(ch * 0.4)}px ${BODY}`;
    ctx.fillText('VS', W / 2, cy + ch * 0.62);
    // time / round tab above the card
    const tabH = story ? 48 : 40; const tabW = story ? 250 : 210;
    ctx.fillStyle = C.gold; roundRect(ctx, W / 2 - tabW, cy - tabH * 0.62, tabW, tabH, 8); ctx.fill();
    ctx.fillStyle = '#4a030d'; roundRect(ctx, W / 2, cy - tabH * 0.62, tabW, tabH, 8); ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#4a030d'; fitFont(ctx, sameDay ? timeOf(m) : `${up(dayShort(m.date))} · ${timeOf(m)}`, tabW - 24, story ? 24 : 20, 700, BODY);
    ctx.fillText(sameDay ? timeOf(m) : `${up(dayShort(m.date))} · ${timeOf(m)}`, W / 2 - tabW / 2, cy - tabH * 0.62 + tabH / 2 + 1);
    ctx.fillStyle = '#fff'; fitFont(ctx, up(roundOf(m) || (m.home ? 'Home' : 'Away')), tabW - 24, story ? 22 : 19, 700, BODY);
    ctx.fillText(up(roundOf(m) || (m.home ? 'Home' : 'Away')), W / 2 + tabW / 2, cy - tabH * 0.62 + tabH / 2 + 1);
    // teams
    const hopeHome = m.home;
    const L = hopeHome ? [im.crest, o.clubShort] : [f.oppImg, m.opponent];
    const R = hopeHome ? [f.oppImg, m.opponent] : [im.crest, o.clubShort];
    const ls = ch * 0.62; const pad = ch * 0.22;
    teamLogoDark(ctx, L[0], L[1], cx0 + pad, cy + (ch - ls) / 2, ls);
    teamLogoDark(ctx, R[0], R[1], cx0 + cw - pad - ls, cy + (ch - ls) / 2, ls);
    const nameW = (cw - vw) / 2 - ls - pad * 2 - 20;
    ctx.fillStyle = '#5c0511';
    ctx.textAlign = 'left'; fitFont(ctx, up(L[1]), nameW, Math.round(ch * 0.2), 800, BODY);
    nameLines(ctx, up(L[1]), cx0 + pad + ls + 18, cy + ch / 2, nameW, ch);
    ctx.textAlign = 'right'; fitFont(ctx, up(R[1]), nameW, Math.round(ch * 0.2), 800, BODY);
    nameLines(ctx, up(R[1]), cx0 + cw - pad - ls - 18, cy + ch / 2, nameW, ch);
    ctx.textBaseline = 'alphabetic';
    // venue under the card
    const info = [sameDay ? '' : dayLong(m.date), m.venue || 'Venue to be confirmed'].filter(Boolean).join('  ·  ');
    ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.85)';
    fitFont(ctx, info, cw - 40, story ? 21 : 18, 500, BODY);
    ctx.fillText(info, W / 2, cy + ch + (story ? 42 : 36));
  });
  footerBar(ctx, W, H, o, im, { h: footH });
}

// team names on a card: one line if it fits at a good size, otherwise two
function nameLines(ctx, text, x, cy, maxW, ch) {
  const size = parseInt(ctx.font.match(/(\d+)px/)[1], 10);
  if (size >= ch * 0.15 || !text.includes(' ')) { ctx.fillText(text, x, cy + 2); return; }
  const fam = BODY; const s2 = Math.round(ch * 0.17);
  ctx.font = `800 ${s2}px ${fam}`;
  const lines = wrapLines(ctx, text, maxW).slice(0, 2);
  if (lines.length === 1) { ctx.fillText(lines[0], x, cy + 2); return; }
  fitFont(ctx, lines.reduce((a, b) => (ctx.measureText(a).width > ctx.measureText(b).width ? a : b)), maxW, s2, 800, fam);
  const lh = s2 * 1.1;
  lines.forEach((l, i) => ctx.fillText(l, x, cy + (i - 0.5) * lh + 2));
}
function teamLogoDark(ctx, img, name, x, y, size) {
  if (img) { drawContain(ctx, img, x, y, size, size); return; }
  ctx.save();
  ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size * 0.46, 0, Math.PI * 2);
  ctx.fillStyle = '#5c0511'; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `${size * 0.36}px ${DISPLAY}`;
  ctx.fillText(initials(name), x + size / 2, y + size / 2 + 2);
  ctx.restore();
}

/* ================================================================
   RESULT — featured player + score boxes + Hope scorers
================================================================ */
function drawResult(ctx, W, H, o, im) {
  const story = o.format === 'story';
  const m = o.match;
  const split = W * 0.4;
  // dark left panel with white stripes in the corner
  ctx.fillStyle = '#1b1a1d'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, split, H); ctx.clip();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 26;
  for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(-40 + i * 60, -20); ctx.lineTo(-340 + i * 60, 300); ctx.stroke(); }
  ctx.restore();
  // red right panel
  const g = ctx.createLinearGradient(split, 0, W, H);
  g.addColorStop(0, C.red); g.addColorStop(1, C.deep);
  ctx.fillStyle = g; ctx.fillRect(split, 0, W - split, H);
  ctx.save(); ctx.beginPath(); ctx.rect(split, 0, W - split, H); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 3;
  const hx = 70;
  for (let yy = -hx; yy < H + hx; yy += hx * 1.5) {
    for (let xx = split - hx; xx < W + hx; xx += hx * 1.732) {
      const ox = (Math.round(yy / (hx * 1.5)) % 2) * hx * 0.866;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; const px = xx + ox + Math.cos(a) * hx * 0.98; const py = yy + Math.sin(a) * hx * 0.98; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.closePath(); ctx.stroke();
    }
  }
  // slanted lines at the bottom
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
  for (let i = 0; i < 14; i++) { ctx.beginPath(); ctx.moveTo(split + 60 + i * 40, H - (story ? 230 : 160)); ctx.lineTo(split + 30 + i * 40, H - (story ? 180 : 120)); ctx.stroke(); }
  ctx.restore();

  // the player
  drawFeature(ctx, im.feature, -W * 0.06, H * (story ? 0.3 : 0.12), W * 0.66, H * (story ? 0.7 : 0.88), o.featureCutout);

  // title
  const rx = W - (story ? 56 : 48);
  const words = up(o.title || 'Match Result').split(/\s+/);
  const t1 = words[0]; const t2 = words.slice(1).join(' ');
  let y = story ? 250 : 190;
  ctx.textAlign = 'right';
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#fff'; fitFont(ctx, t1, W * 0.56, story ? 180 : 150, 400, DISPLAY); ctx.fillText(t1, rx, y);
  ctx.restore();
  if (t2) { y += story ? 130 : 108; ctx.fillStyle = '#1b1a1d'; fitFont(ctx, t2, W * 0.56, story ? 140 : 116, 400, DISPLAY); ctx.fillText(t2, rx, y); }

  // score rows
  const home = m.home ? [o.clubShort, m.hopeScore] : [m.opponent, m.oppScore];
  const away = m.home ? [m.opponent, m.oppScore] : [o.clubShort, m.hopeScore];
  const box = story ? 120 : 104; const bx = rx - box;
  y += story ? 110 : 80;
  const rows = [home, away];
  rows.forEach(([name, score], i) => {
    const by = y + i * (box + (story ? 70 : 58));
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#1b1a1d'; roundRect(ctx, bx, by, box, box, 10); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `${box * 0.66}px ${DISPLAY}`; ctx.fillText(String(score ?? 0), bx + box / 2, by + box / 2 + 4);
    ctx.textAlign = 'right';
    const nameMax = W * 0.5 - box - 30;
    fitFont(ctx, up(name), nameMax, story ? 48 : 42, 800, BODY);
    ctx.fillText(up(name), bx - 26, by + box / 2 + 2);
    ctx.textBaseline = 'alphabetic';
  });
  // VS between the rows
  ctx.fillStyle = C.gold; ctx.textAlign = 'right'; ctx.font = `italic 800 ${story ? 44 : 38}px ${BODY}`;
  ctx.fillText('VS', bx - 26, y + box + (story ? 50 : 42));
  y += box * 2 + (story ? 70 : 58);

  // Hope scorers
  if (o.scorers.length) {
    y += story ? 70 : 54;
    ctx.textAlign = 'right'; ctx.fillStyle = C.gold;
    ctx.font = `700 ${story ? 22 : 18}px ${BODY}`;
    spaced(ctx, `${up(o.clubShort)} SCORERS`, rx, y, 3, 'right');
    const sz = story ? 30 : 25;
    for (const s of o.scorers.slice(0, story ? 7 : 5)) {
      y += sz * 1.5;
      ctx.fillStyle = '#fff'; fitFont(ctx, s, W * 0.5, sz, 600, BODY);
      const tw = ctx.measureText(s).width;
      ctx.fillText(s, rx, y);
      ball(ctx, rx - tw - sz * 0.75, y - sz * 0.36, sz * 0.38);
    }
  }
  // match info
  const info = [m.competition, `${dayLong(m.date)}${m.venue ? ` · ${m.venue}` : ''}`].filter(Boolean);
  ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.85)';
  let iy = H - (story ? 280 : 200);
  for (const line of info) { fitFont(ctx, line, W * 0.4, story ? 22 : 18, 500, BODY); ctx.fillText(line, rx, iy); iy += story ? 32 : 26; }
  // logos + hashtag strip
  const fl = story ? 80 : 62; const fy = H - fl - (story ? 50 : 34);
  let fx = rx - fl;
  for (const img of [im.fnb, im.wsl, im.crest]) if (img) { drawContain(ctx, img, fx, fy, fl, fl); fx -= fl + 16; }
  ctx.fillStyle = '#fff'; ctx.textAlign = 'right';
  fitFont(ctx, o.footer || '', fx - split - 10, story ? 28 : 22, 700, BODY);
  ctx.fillText(o.footer || '', fx - 6, fy + fl / 2 + 8);
}
function ball(ctx, cx, cy, r) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.fillStyle = '#1b1a1d';
  ctx.beginPath();
  for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * (Math.PI * 2) / 5; const px = cx + Math.cos(a) * r * 0.42; const py = cy + Math.sin(a) * r * 0.42; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/* ================================================================
   BIRTHDAY — the player with "Happy Birthday" lettering
================================================================ */
function drawBirthday(ctx, W, H, o, im) {
  const story = o.format === 'story';
  const p = o.player;
  const rand = rng(seedOf(p?.id || 'x'));
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#2a0108'); bg.addColorStop(0.5, '#6a0613'); bg.addColorStop(1, '#1b0105');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  // paint-brush strokes in club colours
  const strokes = [[C.red, 0.95], ['#ff3048', 0.55], ['#0e0d0f', 0.6], [C.red, 0.85]];
  strokes.forEach(([col, a], i) => {
    ctx.save();
    ctx.globalAlpha = a;
    const left = i % 2 === 0;
    ctx.translate(left ? W * 0.05 : W * 0.95, H * (0.15 + i * 0.2));
    ctx.rotate((left ? -1 : 1) * (0.5 + rand() * 0.25));
    ctx.fillStyle = col;
    const len = W * (0.9 + rand() * 0.4); const th = 70 + rand() * 80;
    for (let k = 0; k < 26; k++) {
      const off = (rand() - 0.5) * th; const w = len * (0.6 + rand() * 0.4);
      roundRect(ctx, -w / 2, off - 4, w, 6 + rand() * 12, 6); ctx.fill();
    }
    ctx.restore();
  });
  // big outlined number behind the player
  if (p?.number != null && p.number !== '') {
    ctx.save();
    ctx.font = `${story ? 760 : 640}px ${DISPLAY}`; ctx.textAlign = 'right';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.strokeText(String(p.number), W - 30, H * (story ? 0.5 : 0.6));
    ctx.restore();
  }
  // the player
  drawFeature(ctx, im.feature, W * 0.08, H * (story ? 0.12 : 0.08), W * 0.84, H * (story ? 0.64 : 0.7), o.featureCutout);
  // fade into the text area
  const fade = ctx.createLinearGradient(0, H * 0.5, 0, H);
  fade.addColorStop(0, 'rgba(27,1,5,0)'); fade.addColorStop(0.55, 'rgba(27,1,5,0.75)'); fade.addColorStop(1, 'rgba(27,1,5,0.95)');
  ctx.fillStyle = fade; ctx.fillRect(0, H * 0.5, W, H * 0.5);
  // confetti
  for (let k = 0; k < 60; k++) {
    const qx = rand() * W; const qy = rand() * H * 0.62;
    if (qx > W * 0.28 && qx < W * 0.72 && qy > H * 0.1) continue; // keep the face clear
    ctx.save();
    ctx.translate(qx, qy);
    ctx.rotate(rand() * Math.PI);
    ctx.globalAlpha = 0.55 + rand() * 0.45;
    ctx.fillStyle = [C.gold, '#fff', '#ff3048'][k % 3];
    ctx.fillRect(-6, -2.5, 12 + rand() * 8, 5);
    ctx.restore();
  }

  // header: crest + club, date pill
  const top = story ? 80 : 44; const cs = story ? 110 : 92;
  if (im.crest) drawContain(ctx, im.crest, 40, top, cs, cs);
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
  ctx.font = `700 ${story ? 24 : 21}px ${BODY}`; ctx.fillText(up(o.clubShort), 40 + cs + 18, top + cs * 0.46);
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `500 ${story ? 18 : 15}px ${BODY}`;
  ctx.fillText(up(o.league || ''), 40 + cs + 18, top + cs * 0.74);
  if (o.dateLabel) {
    ctx.font = `700 ${story ? 30 : 26}px ${BODY}`;
    const t = up(o.dateLabel); const pw = ctx.measureText(t).width + 54; const ph = story ? 62 : 54;
    ctx.fillStyle = C.gold; roundRect(ctx, W - 40 - pw, top + (cs - ph) / 2, pw, ph, ph / 2); ctx.fill();
    ctx.fillStyle = '#4a030d'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(t, W - 40 - pw / 2, top + cs / 2 + 1); ctx.textBaseline = 'alphabetic';
  }

  // "Happy Birthday"
  const base = H * (story ? 0.765 : 0.755);
  ctx.textAlign = 'center';
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#fff'; ctx.font = `italic 800 ${story ? 120 : 104}px ${BODY}`;
  ctx.fillText(o.line1 || 'Happy', W * 0.4, base - (story ? 190 : 168));
  const gold = ctx.createLinearGradient(0, base - 180, 0, base + 20);
  gold.addColorStop(0, '#fff1a8'); gold.addColorStop(0.45, '#ffd400'); gold.addColorStop(1, '#d99a00');
  ctx.fillStyle = gold;
  fitFont(ctx, o.line2 || 'Birthday', W - 90, story ? 230 : 200, 400, SCRIPT);
  ctx.fillText(o.line2 || 'Birthday', W / 2, base);
  ctx.restore();
  // name + details
  const name = up(o.nameText || displayName(p, 'full'));
  ctx.fillStyle = '#fff'; fitFont(ctx, name, W - 140, story ? 46 : 40, 600, BODY);
  spaced(ctx, name, W / 2, base + (story ? 112 : 98), 6);
  const det = [p?.number != null && p.number !== '' ? `#${p.number}` : '', up(p?.position), up(o.clubShort)].filter(Boolean).join('  ·  ');
  ctx.fillStyle = C.gold; ctx.font = `600 ${story ? 22 : 19}px ${BODY}`;
  spaced(ctx, det, W / 2, base + (story ? 158 : 136), 3);
  if (o.message) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `italic 400 ${story ? 26 : 21}px ${BODY}`;
    const lines = wrapLines(ctx, o.message, W - 200).slice(0, 2);
    lines.forEach((l, i) => ctx.fillText(l, W / 2, base + (story ? 220 : 182) + i * (story ? 36 : 29)));
  }
  // corner logos + hashtag
  const fl = story ? 70 : 54; const fy = H - fl - (story ? 40 : 26);
  if (im.fnb) drawContain(ctx, im.fnb, W - 40 - fl, fy, fl, fl);
  if (im.wsl) drawContain(ctx, im.wsl, W - 40 - fl * 2 - 14, fy, fl, fl);
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `700 ${story ? 26 : 21}px ${BODY}`;
  ctx.fillText(o.footer || '', 40, fy + fl / 2 + 8);
}

/* ---------- entry point ---------- */
export async function renderPoster(canvas, o) {
  const { w: W, h: H } = FORMATS[o.format];
  const fixtures = o.fixtures || [];
  const [crest, fnb, wsl, feature, opp, ...fixLogos] = await Promise.all([
    loadImg(CREST), loadImg(FNB_LOGO), loadImg(WSL_LOGO), loadImg(o.kind !== 'fixtures' ? o.feature : ''),
    loadImg(o.kind === 'result' ? o.match?.opponentLogo : ''),
    ...fixtures.map((f) => loadImg(f.match.opponentLogo)),
  ]);
  try {
    await Promise.all([document.fonts.load(`64px ${DISPLAY}`), document.fonts.load(`600 24px ${BODY}`), document.fonts.load(`italic 800 24px ${BODY}`), document.fonts.load(`64px ${SCRIPT}`)]);
  } catch { /* fallback fonts */ }
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  const im = { crest, fnb, wsl, feature, opp };
  if (o.kind === 'fixtures') drawFixtures(ctx, W, H, { ...o, fixtures: fixtures.map((f, i) => ({ ...f, oppImg: fixLogos[i] })) }, im);
  else if (o.kind === 'result') drawResult(ctx, W, H, o, im);
  else if (o.kind === 'birthday') drawBirthday(ctx, W, H, o, im);
}

/** "R. Nangombe 23', 67'" for every Hope goal in the match events. */
export function scorerLines(match, byId, style = 'shirt') {
  const goals = (match?.events || []).filter((e) => e.type === 'goal' && e.team === 'hope');
  const by = new Map();
  for (const e of goals) {
    const p = byId[e.playerId];
    const name = p ? displayName(p, style) : (e.player || 'Goal');
    const key = p?.id || name;
    if (!by.has(key)) by.set(key, { name, mins: [], og: false });
    by.get(key).mins.push(e.minute != null && e.minute !== '' ? `${e.minute}'` : '');
  }
  return [...by.values()].map((s) => `${s.name}${s.mins.filter(Boolean).length ? ` ${s.mins.filter(Boolean).join(', ')}` : ''}`);
}
