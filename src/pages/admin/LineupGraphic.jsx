import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useSite } from '../../lib/SiteContext.jsx';
import { fmtTime } from '../../lib/format.js';
import { autoFill, emptyLineup, formationSlots, shirtName } from '../../lib/lineup.js';
import LineupEditor from './LineupEditor.jsx';
import { PageHead, useToast } from './ui.jsx';

/* ------------------------------------------------------------------
   Lineup Graphic — a "Starting XI" image for social media, drawn on a
   canvas so it can be downloaded as a PNG or shared straight from a phone.
------------------------------------------------------------------- */

const FORMATS = {
  feed: { label: 'Post 4:5', w: 1080, h: 1350 },
  story: { label: 'Story 9:16', w: 1080, h: 1920 },
};
const C = {
  red: '#d0102b', deep: '#9a0a1d', dark: '#4a030d', gold: '#ffd400', ink: '#141316', white: '#ffffff',
};
const DISPLAY = 'Anton, Impact, "Arial Narrow", sans-serif';
const BODY = 'Poppins, "Segoe UI", Arial, sans-serif';
const FNB_LOGO = '/images/fnb-logo.png';
const WSL_LOGO = '/images/teams/wsl-logo.png';
const CREST = '/images/crest.png';

/* ---------- helpers ---------- */
const imgCache = new Map();
function loadImg(src) {
  if (!src) return Promise.resolve(null);
  if (!imgCache.has(src)) {
    imgCache.set(src, new Promise((resolve) => {
      const i = new Image();
      // photos uploaded to cloud storage live on another domain; ask for CORS so the canvas can still be exported
      if (/^https?:\/\//.test(src) && !src.startsWith(window.location.origin)) i.crossOrigin = 'anonymous';
      i.onload = () => resolve(i);
      i.onerror = () => resolve(null);
      i.src = src;
    }));
  }
  return imgCache.get(src);
}

const nickOf = (p) => (p?.firstName || '').match(/["“”']([^"“”']+)["“”']/)?.[1] || '';
const plainFirst = (p) => (p?.firstName || '').replace(/\s*["“”'][^"“”']*["“”']\s*/g, ' ').trim();
function displayName(p, style) {
  if (!p) return '';
  if (style === 'nick') return nickOf(p) || shirtName({ ...p, firstName: plainFirst(p) });
  if (style === 'last') return p.lastName || plainFirst(p);
  return shirtName({ ...p, firstName: plainFirst(p) });
}
const initials = (s) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Set a font, shrinking it until the text fits the width. Returns the size used. */
function fitFont(ctx, text, maxW, size, weight, family, min = 10) {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${family}`; s -= 1; } while (ctx.measureText(text).width > maxW && s > min);
  return s + 1;
}

/** Letter-spaced text (canvas letterSpacing isn't available everywhere). */
function spaced(ctx, text, x, y, spacing, align = 'center') {
  const chars = [...text];
  const total = chars.reduce((a, ch) => a + ctx.measureText(ch).width, 0) + spacing * (chars.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  for (const ch of chars) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; }
  ctx.textAlign = prev;
  return total;
}

/** Draw an image to fill a box (cropped, biased to the top so faces stay in). */
function drawCover(ctx, img, x, y, w, h, topBias = 0.06, zoom = 1) {
  const s = Math.max(w / img.width, h / img.height) * zoom;
  const sw = w / s; const sh = h / s;
  const sx = (img.width - sw) / 2;
  const sy = Math.min(img.height - sh, Math.max(0, img.height * topBias));
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
function drawContain(ctx, img, x, y, w, h) {
  const s = Math.min(w / img.width, h / img.height);
  const dw = img.width * s; const dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

/* ---------- pieces ---------- */
function drawBackground(ctx, W, H) {
  const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
  g.addColorStop(0, C.red); g.addColorStop(0.55, C.deep); g.addColorStop(1, C.dark);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // jersey-style diagonal stripes
  ctx.save();
  ctx.globalAlpha = 0.07; ctx.strokeStyle = '#fff'; ctx.lineWidth = 14;
  for (let i = -H; i < W + H; i += 46) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i - H * 0.6, H); ctx.stroke(); }
  ctx.restore();
  // soft light from the top
  const r = ctx.createRadialGradient(W / 2, -H * 0.1, 10, W / 2, -H * 0.1, H * 0.7);
  r.addColorStop(0, 'rgba(255,255,255,0.22)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = r; ctx.fillRect(0, 0, W, H);
}

function drawPitch(ctx, x, y, w, h) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
  roundRect(ctx, x, y, w, h, 26); ctx.fillStyle = '#0b9a2c'; ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, 26); ctx.clip();
  const bands = 12;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 ? '#0a9129' : '#0ea532';
    ctx.fillRect(x, y + (h / bands) * i, w, h / bands + 1);
  }
  const vg = ctx.createRadialGradient(x + w / 2, y + h / 2, w * 0.2, x + w / 2, y + h / 2, h * 0.75);
  vg.addColorStop(0, 'rgba(255,255,255,0.06)'); vg.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = vg; ctx.fillRect(x, y, w, h);

  const m = w * 0.045;
  const ix = x + m; const iy = y + m; const iw = w - m * 2; const ih = h - m * 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = Math.max(3, w * 0.006); ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.strokeRect(ix, iy, iw, ih);
  const cy = iy + ih / 2;
  ctx.beginPath(); ctx.moveTo(ix, cy); ctx.lineTo(ix + iw, cy); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + w / 2, cy, iw * 0.135, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + w / 2, cy, w * 0.008, 0, Math.PI * 2); ctx.fill();
  for (const top of [true, false]) {
    const dir = top ? 1 : -1; const edge = top ? iy : iy + ih;
    const bw = iw * 0.59; const bd = ih * 0.157; const sw = iw * 0.27; const sd = ih * 0.052;
    ctx.strokeRect(x + (w - bw) / 2, top ? edge : edge - bd, bw, bd);
    ctx.strokeRect(x + (w - sw) / 2, top ? edge : edge - sd, sw, sd);
    const spot = edge + dir * ih * 0.105;
    ctx.beginPath(); ctx.arc(x + w / 2, spot, w * 0.007, 0, Math.PI * 2); ctx.fill();
    // the "D"
    const R = iw * 0.135; const dy = bd - ih * 0.105; const a = Math.acos(Math.min(1, dy / R));
    ctx.beginPath();
    if (top) ctx.arc(x + w / 2, spot, R, Math.PI / 2 - a, Math.PI / 2 + a);
    else ctx.arc(x + w / 2, spot, R, -Math.PI / 2 - a, -Math.PI / 2 + a);
    ctx.stroke();
    // goal
    const gw = iw * 0.12; const gd = m * 0.55;
    ctx.strokeRect(x + (w - gw) / 2, top ? edge - gd : edge, gw, gd);
  }
  const cr = iw * 0.03;
  for (const [cx2, cy2, a0] of [[ix, iy, 0], [ix + iw, iy, Math.PI / 2], [ix + iw, iy + ih, Math.PI], [ix, iy + ih, -Math.PI / 2]]) {
    ctx.beginPath(); ctx.arc(cx2, cy2, cr, a0, a0 + Math.PI / 2); ctx.stroke();
  }
  ctx.restore();
  return { ix, iy, iw, ih };
}

function drawAvatar(ctx, img, cx, cy, r, label) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = r * 0.5; ctx.shadowOffsetY = r * 0.15;
  ctx.beginPath(); ctx.arc(cx, cy, r + r * 0.09, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  const bg = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
  bg.addColorStop(0, '#f4f2f2'); bg.addColorStop(1, '#d9d4d5');
  ctx.fillStyle = bg; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  if (img) { const tall = img.height > img.width * 1.1; drawCover(ctx, img, cx - r, cy - r, r * 2, r * 2, tall ? 0.09 : 0.02, tall ? 1.45 : 1.1); }
  else {
    ctx.fillStyle = C.deep; ctx.font = `${r * 0.8}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(initials(label || '?'), cx, cy + r * 0.04);
  }
  ctx.restore();
}

function badge(ctx, cx, cy, r, text, fill, color) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = r * 0.6; ctx.shadowOffsetY = r * 0.15;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  ctx.restore();
  ctx.lineWidth = Math.max(2, r * 0.14); ctx.strokeStyle = '#fff';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitFont(ctx, text, r * 1.5, Math.round(r * 1.15), 400, DISPLAY);
  ctx.fillText(text, cx, cy + r * 0.06);
}

function drawPlayer(ctx, { p, img, cx, cy, r, name, captain, maxPill }) {
  drawAvatar(ctx, img, cx, cy, r, name);
  if (p?.number != null && p.number !== '') badge(ctx, cx - r * 0.78, cy - r * 0.72, r * 0.34, String(p.number), C.red, '#fff');
  if (captain) badge(ctx, cx + r * 0.78, cy - r * 0.72, r * 0.3, 'C', C.gold, C.ink);
  // name pill
  const fs = fitFont(ctx, name, maxPill - r * 0.5, Math.round(r * 0.42), 600, BODY, 12);
  const tw = ctx.measureText(name).width;
  const ph = fs * 1.75; const pw = Math.min(maxPill, tw + fs * 1.3);
  const py = cy + r * 0.92;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
  roundRect(ctx, cx - pw / 2, py, pw, ph, ph / 2); ctx.fillStyle = 'rgba(20,19,22,0.94)'; ctx.fill();
  ctx.restore();
  roundRect(ctx, cx - pw / 2, py, pw, ph, ph / 2); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(name, cx, py + ph / 2 + 1);
}

function teamLogo(ctx, img, name, x, y, size) {
  if (img) { drawContain(ctx, img, x, y, size, size); return; }
  ctx.save();
  ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size * 0.46, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `${size * 0.36}px ${DISPLAY}`;
  ctx.fillText(initials(name), x + size / 2, y + size / 2 + 2);
  ctx.restore();
}

function matchLine(match) {
  if (!match?.date) return '';
  const d = new Date(match.date);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).replace(/,/g, '');
  const time = match.timeTbc ? 'TIME TBC' : fmtTime(match.date).replace(':', 'H');
  return [day, time, match.venue].filter(Boolean).join('  ·  ').toUpperCase();
}

/* ---------- the whole graphic ---------- */
async function renderGraphic(canvas, o) {
  const { w: W, h: H } = FORMATS[o.format];
  const story = o.format === 'story';
  const starters = o.starters; // [{ p, slot }]
  const bench = o.showBench ? o.bench : [];

  const [crest, oppLogo, fnb, wsl, ...photos] = await Promise.all([
    loadImg(CREST), loadImg(o.match?.opponentLogo), loadImg(FNB_LOGO), loadImg(WSL_LOGO),
    ...[...starters.map((s) => s.p), ...bench].map((p) => loadImg(p?.photo)),
  ]);
  try { await Promise.all([document.fonts.load(`64px ${DISPLAY}`), document.fonts.load(`600 24px ${BODY}`), document.fonts.load(`400 24px ${BODY}`)]); } catch { /* use fallback fonts */ }

  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  drawBackground(ctx, W, H);

  /* header */
  const top = story ? 90 : 34;
  const logo = story ? 150 : 128;
  const hopeHome = !o.match || o.match.home;
  const [leftImg, leftName, rightImg, rightName] = hopeHome
    ? [crest, o.clubShort, oppLogo, o.match?.opponent || '']
    : [oppLogo, o.match?.opponent || '', crest, o.clubShort];
  if (o.match) {
    teamLogo(ctx, leftImg, leftName, 40, top + 8, logo);
    teamLogo(ctx, rightImg, rightName, W - 40 - logo, top + 8, logo);
  } else {
    teamLogo(ctx, crest, o.clubShort, (W - logo) / 2, top - 6, logo * 0.8);
  }
  const cx = W / 2;
  const textW = W - (logo + 70) * 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = C.gold;
  const comp = (o.match?.competition || o.league || '').toUpperCase();
  fitFont(ctx, comp, textW, story ? 24 : 21, 600, BODY);
  spaced(ctx, comp, cx, top + (o.match ? 34 : logo * 0.8 + 30), 2.5);

  ctx.fillStyle = '#fff';
  const titleY = top + (o.match ? 34 : logo * 0.8 + 30) + (story ? 118 : 100);
  fitFont(ctx, o.title.toUpperCase(), textW + (o.match ? 0 : 200), story ? 118 : 100, 400, DISPLAY);
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6;
  ctx.fillText(o.title.toUpperCase(), cx, titleY);
  ctx.restore();

  let y = titleY;
  if (o.match) {
    const vs = `${leftName}  VS  ${rightName}`.toUpperCase();
    fitFont(ctx, vs, textW + 40, story ? 30 : 26, 700, BODY);
    ctx.fillStyle = '#fff'; ctx.fillText(vs, cx, y += story ? 50 : 42);
    const line = matchLine(o.match);
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    fitFont(ctx, line, W - 80, story ? 23 : 20, 500, BODY);
    ctx.fillText(line, cx, y += story ? 52 : 40);
    // gold accent under the header
    ctx.fillStyle = C.gold; roundRect(ctx, cx - 40, y + 16, 80, 6, 3); ctx.fill();
  }
  const bodyTop = y + (story ? 50 : 36);

  /* layout */
  const footH = story ? 150 : 104;
  const footY = H - footH;
  let pitch; let benchBox = null;
  if (story) {
    const benchH = bench.length ? 84 + Math.ceil(bench.length / 3) * 86 : 0;
    const ph = footY - bodyTop - benchH - (bench.length ? 26 : 10);
    const pw = Math.min(W - 100, ph * 0.74);
    pitch = { x: (W - pw) / 2, y: bodyTop, w: pw, h: ph };
    if (bench.length) benchBox = { x: 50, y: bodyTop + ph + 26, w: W - 100, h: benchH };
  } else if (bench.length) {
    const ph = footY - bodyTop - 14;
    pitch = { x: 36, y: bodyTop, w: Math.min(712, ph * 0.74), h: ph };
    benchBox = { x: pitch.x + pitch.w + 22, y: bodyTop, w: W - (pitch.x + pitch.w + 22) - 36, h: ph };
  } else {
    const ph = footY - bodyTop - 14;
    const pw = Math.min(W - 72, ph * 0.78);
    pitch = { x: (W - pw) / 2, y: bodyTop, w: pw, h: ph };
  }

  /* pitch + starting XI (goalkeeper at the bottom) */
  const inner = drawPitch(ctx, pitch.x, pitch.y, pitch.w, pitch.h);
  const r = Math.max(30, Math.min(pitch.w * 0.074, pitch.h * 0.056));
  const rows = {};
  starters.forEach((s) => { (rows[s.slot.row] ||= []).push(s); });
  starters.forEach((s, i) => {
    const pyPct = 100 - s.slot.y; // flip so the keeper is at the bottom
    const px = inner.ix + (s.slot.x / 100) * inner.iw;
    const py = inner.iy + inner.ih * (-0.05 + 0.96 * (pyPct / 100)) - r * 0.3;
    const inRow = rows[s.slot.row].length;
    const maxPill = Math.min(r * 3.9, (inner.iw / Math.max(1, inRow)) * 0.98 + (inRow === 1 ? r * 2 : 0));
    drawPlayer(ctx, { p: s.p, img: photos[i], cx: px, cy: py, r, name: s.p ? displayName(s.p, o.nameStyle) : 'TBC', captain: s.p && s.p.id === o.captainId, maxPill });
  });

  /* reserves */
  if (benchBox) {
    const b = benchBox;
    ctx.save();
    roundRect(ctx, b.x, b.y, b.w, b.h, 24); ctx.fillStyle = 'rgba(10,0,3,0.34)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = `${story ? 40 : 38}px ${DISPLAY}`;
    ctx.fillText('RESERVES', b.x + 26, b.y + (story ? 56 : 58));
    ctx.fillStyle = C.gold; roundRect(ctx, b.x + 26, b.y + (story ? 74 : 78), 56, 5, 2.5); ctx.fill();
    const photoOff = starters.length;
    if (story) {
      const cols = 3; const cw = (b.w - 40) / cols; const rh = 86;
      bench.forEach((p, i) => {
        const col = i % cols; const row = Math.floor(i / cols);
        const x0 = b.x + 20 + col * cw; const y0 = b.y + 92 + row * rh;
        benchRow(ctx, p, photos[photoOff + i], x0, y0, cw - 10, rh - 12, o.nameStyle);
      });
    } else {
      const listTop = b.y + 98; const avail = b.h - 98 - 14;
      const rh = Math.min(84, avail / Math.max(1, bench.length));
      bench.forEach((p, i) => benchRow(ctx, p, photos[photoOff + i], b.x + 14, listTop + i * rh, b.w - 28, rh - 8, o.nameStyle));
    }
  }

  /* footer: club crest + league + sponsor */
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(0, footY, W, footH);
  ctx.fillStyle = C.gold; ctx.fillRect(0, footY, W, 4);
  const fl = story ? 86 : 66; const fy = footY + (footH - fl) / 2 + 2;
  let fx = 40;
  for (const [img, name] of [[crest, o.clubShort], [wsl, 'WSL'], [fnb, 'FNB']]) {
    if (img) { drawContain(ctx, img, fx, fy, fl, fl); fx += fl + 22; }
    else if (name) { teamLogo(ctx, null, name, fx, fy, fl); fx += fl + 22; }
  }
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff';
  const tag = o.footer || '';
  fitFont(ctx, tag, W - fx - 60, story ? 34 : 28, 700, BODY);
  ctx.fillText(tag, W - 40, footY + footH / 2 - (story ? 4 : 2));
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  const sub = (o.clubName || '').toUpperCase();
  fitFont(ctx, sub, W - fx - 60, story ? 18 : 15, 500, BODY);
  spaced(ctx, sub, W - 40, footY + footH / 2 + (story ? 30 : 24), 1.5, 'right');
}

function benchRow(ctx, p, img, x, y, w, h, nameStyle) {
  const r = Math.min(h / 2, 32);
  drawAvatar(ctx, img, x + r + 6, y + h / 2, r, displayName(p, nameStyle));
  const tx = x + r * 2 + 22;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = C.gold;
  ctx.font = `${Math.round(r * 0.95)}px ${DISPLAY}`;
  const num = p?.number != null ? String(p.number) : '';
  ctx.fillText(num, tx, y + h / 2 + 1);
  const nx = tx + Math.max(ctx.measureText('00').width, ctx.measureText(num).width) + 12;
  ctx.fillStyle = '#fff';
  const name = displayName(p, nameStyle);
  fitFont(ctx, name, x + w - nx, Math.round(r * 0.62), 600, BODY, 11);
  ctx.fillText(name, nx, y + h / 2 - r * 0.28);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = `400 ${Math.round(r * 0.46)}px ${BODY}`;
  ctx.fillText((p?.position || '').toUpperCase(), nx, y + h / 2 + r * 0.42);
  ctx.textBaseline = 'alphabetic';
}

/* ------------------------------------------------------------------ */
export default function LineupGraphic() {
  const { data } = useSite();
  const toast = useToast();
  const canvasRef = useRef(null);
  const [matches, setMatches] = useState(null);
  const [matchId, setMatchId] = useState('');
  const [format, setFormat] = useState('feed');
  const [title, setTitle] = useState('Starting XI');
  const [showBench, setShowBench] = useState(true);
  const [nameStyle, setNameStyle] = useState('shirt');
  const [footer, setFooter] = useState('#HopeFFC');
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const players = data.players;
  const byId = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p])), [players]);

  const loadMatches = () => api('/matches').then((all) => {
    setMatches(all);
    setMatchId((cur) => {
      if (cur && all.some((m) => m.id === cur)) return cur;
      const upcoming = all.filter((m) => m.status !== 'finished').sort((a, b) => new Date(a.date) - new Date(b.date));
      return (upcoming.find((m) => m.lineup?.starters?.some(Boolean)) || upcoming[0] || all[all.length - 1])?.id || '';
    });
  }).catch(() => setMatches(data.matches));
  useEffect(() => { loadMatches(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const match = matches?.find((m) => m.id === matchId) || null;
  const hasLineup = !!match?.lineup?.starters?.some(Boolean);
  const lineup = useMemo(() => {
    const base = { ...emptyLineup(), formation: '4-3-3', ...(match?.lineup || {}) };
    base.starters = Array.from({ length: 11 }, (_, i) => base.starters?.[i] || '');
    base.bench = base.bench || [];
    return hasLineup ? base : autoFill(base, players);
  }, [match, hasLineup, players]);

  const slots = formationSlots(lineup.formation);
  const starters = slots.map((slot, i) => ({ slot, p: byId[lineup.starters[i]] || null }));
  const bench = lineup.bench.map((id) => byId[id]).filter(Boolean);
  const captainId = lineup.captain || starters.find((s) => s.p?.captain)?.p.id || '';

  const opts = {
    format, title: title || 'Starting XI', showBench: showBench && bench.length > 0, nameStyle, footer,
    match, starters, bench, captainId,
    clubShort: data.content.shortName, clubName: data.content.clubName, league: data.content.league,
  };

  // redraw whenever anything changes (the newest draw wins)
  const drawId = useRef(0);
  const key = JSON.stringify({ ...opts, match: match && { ...match, events: undefined, clock: undefined } });
  useEffect(() => {
    if (!matches || !canvasRef.current) return;
    const id = ++drawId.current;
    const off = document.createElement('canvas');
    renderGraphic(off, opts).then(() => {
      if (id !== drawId.current || !canvasRef.current) return;
      const c = canvasRef.current;
      c.width = off.width; c.height = off.height;
      c.getContext('2d').drawImage(off, 0, 0);
    }).catch((e) => toast(`Could not draw the graphic (${e.message})`, 'err'));
  }, [key, matches]); // eslint-disable-line react-hooks/exhaustive-deps

  const fileBase = `hope-${(title || 'lineup').toLowerCase().replace(/[^a-z0-9]+/g, '-')}${match ? `-vs-${match.opponent.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}-${format}`.replace(/-+/g, '-');
  const getBlob = () => new Promise((resolve, reject) => {
    try { canvasRef.current.toBlob((b) => (b ? resolve(b) : reject(new Error('empty image'))), 'image/png'); } catch (e) { reject(e); }
  });
  const download = async () => {
    setBusy(true);
    try {
      const blob = await getBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `${fileBase}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      toast(e.name === 'SecurityError' ? 'A player photo is stored on a site that blocks downloads. Re-upload that photo in Players.' : `Could not export (${e.message})`, 'err');
    }
    setBusy(false);
  };
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare;
  const share = async () => {
    try {
      const file = new File([await getBlob()], `${fileBase}.png`, { type: 'image/png' });
      if (!navigator.canShare({ files: [file] })) return download();
      await navigator.share({ files: [file], title: `${data.content.shortName} · ${title}`, text: footer });
    } catch (e) { if (e.name !== 'AbortError') download(); }
  };

  const upcoming = (matches || []).filter((m) => m.status !== 'finished').sort((a, b) => new Date(a.date) - new Date(b.date));
  const played = (matches || []).filter((m) => m.status === 'finished').sort((a, b) => new Date(b.date) - new Date(a.date));
  const label = (m) => `${m.home ? 'vs' : '@'} ${m.opponent} · ${new Date(m.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}${m.lineup?.starters?.some(Boolean) ? ' ✓' : ''}`;

  return (
    <div className="lg">
      <PageHead title="Lineup Graphic" sub="Make a Starting XI image for WhatsApp, Facebook and Instagram, with the club crest, league and FNB logos.">
        {canShare && <button className="btn btn--sm btn--ghost" onClick={share} disabled={busy || !matches}>Share…</button>}
        <button className="btn btn--primary" onClick={download} disabled={busy || !matches}>{busy ? 'Exporting…' : 'Download PNG'}</button>
      </PageHead>

      <div className="lg-grid">
        <aside>
          <div className="panel">
            <h3>Match</h3>
            <label className="field">
              <span className="field__label">Lineup from</span>
              <select className="input" value={matchId} onChange={(e) => setMatchId(e.target.value)}>
                {upcoming.length > 0 && <optgroup label="Upcoming">{upcoming.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}</optgroup>}
                {played.length > 0 && <optgroup label="Played">{played.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}</optgroup>}
              </select>
              <span className="field__hint">✓ = lineup already picked</span>
            </label>
            {match && !hasLineup && (
              <p className="lg-note">No lineup picked for this match yet, so this is a suggested XI. Pick the real one to post it.</p>
            )}
            {match && (
              <button className="btn btn--sm btn--ghost btn--block lg-mt" onClick={() => setEditing(match)}>
                {hasLineup ? 'Edit lineup, captain & reserves' : 'Pick lineup, captain & reserves'}
              </button>
            )}
          </div>

          <div className="panel">
            <h3>Design</h3>
            <span className="field__label">Size</span>
            <div className="lg-seg">
              {Object.entries(FORMATS).map(([k, f]) => (
                <button key={k} className={format === k ? 'is-on' : ''} onClick={() => setFormat(k)}>{f.label}</button>
              ))}
            </div>
            <label className="field lg-mt">
              <span className="field__label">Title</span>
              <input className="input" value={title} maxLength={28} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <div className="lg-chips">
              {['Starting XI', 'Matchday XI', 'Team News', 'Our XI'].map((t) => (
                <button key={t} className={title === t ? 'is-on' : ''} onClick={() => setTitle(t)}>{t}</button>
              ))}
            </div>
            <span className="field__label lg-mt lg-block">Player names</span>
            <div className="lg-seg">
              {[['shirt', 'R. Nangombe'], ['nick', 'Nickname'], ['last', 'Surname']].map(([k, l]) => (
                <button key={k} className={nameStyle === k ? 'is-on' : ''} onClick={() => setNameStyle(k)}>{l}</button>
              ))}
            </div>
            <label className="lg-check lg-mt">
              <input type="checkbox" checked={showBench} onChange={(e) => setShowBench(e.target.checked)} />
              <span>Show reserves {bench.length ? `(${bench.length})` : '— none picked yet'}</span>
            </label>
            <label className="field lg-mt">
              <span className="field__label">Footer text</span>
              <input className="input" value={footer} maxLength={40} onChange={(e) => setFooter(e.target.value)} />
            </label>
          </div>
        </aside>

        <section className={`lg-preview lg-preview--${format}`}>
          {!matches && <p className="muted">Loading…</p>}
          <canvas ref={canvasRef} aria-label="Lineup graphic preview" />
        </section>
      </div>

      {editing && <LineupEditor match={editing} onClose={() => { setEditing(null); loadMatches(); }} />}
    </div>
  );
}
