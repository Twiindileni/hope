// Shared canvas drawing helpers for the social-media graphics (lineups, fixtures, results, birthdays).
import { fmtTime } from '../../lib/format.js';
import { shirtName } from '../../lib/lineup.js';

export const FORMATS = {
  feed: { label: 'Post 4:5', w: 1080, h: 1350 },
  story: { label: 'Story 9:16', w: 1080, h: 1920 },
};
export const C = {
  red: '#d0102b', deep: '#9a0a1d', dark: '#4a030d', gold: '#ffd400', ink: '#141316', white: '#ffffff',
};
export const DISPLAY = 'Anton, Impact, "Arial Narrow", sans-serif';
export const BODY = 'Poppins, "Segoe UI", Arial, sans-serif';
export const FNB_LOGO = '/images/fnb-logo.png';
export const WSL_LOGO = '/images/teams/wsl-logo.png';
export const CREST = '/images/crest.png';

/* ---------- helpers ---------- */
const imgCache = new Map();
export function loadImg(src) {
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

export const nickOf = (p) => (p?.firstName || '').match(/["“”']([^"“”']+)["“”']/)?.[1] || '';
export const plainFirst = (p) => (p?.firstName || '').replace(/\s*["“”'][^"“”']*["“”']\s*/g, ' ').trim();
export function displayName(p, style) {
  if (!p) return '';
  if (style === 'full') return `${p.firstName || ''} ${p.lastName || ''}`.trim();
  if (style === 'nick') return nickOf(p) || shirtName({ ...p, firstName: plainFirst(p) });
  if (style === 'last') return p.lastName || plainFirst(p);
  return shirtName({ ...p, firstName: plainFirst(p) });
}
export const initials = (s) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Set a font, shrinking it until the text fits the width. Returns the size used. */
export function fitFont(ctx, text, maxW, size, weight, family, min = 10) {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${family}`; s -= 1; } while (ctx.measureText(text).width > maxW && s > min);
  return s + 1;
}

/** Letter-spaced text (canvas letterSpacing isn't available everywhere). */
export function spaced(ctx, text, x, y, spacing, align = 'center') {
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
export function drawCover(ctx, img, x, y, w, h, topBias = 0.06, zoom = 1) {
  const s = Math.max(w / img.width, h / img.height) * zoom;
  const sw = w / s; const sh = h / s;
  const sx = (img.width - sw) / 2;
  const sy = Math.min(img.height - sh, Math.max(0, img.height * topBias));
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
export function drawContain(ctx, img, x, y, w, h) {
  const s = Math.min(w / img.width, h / img.height);
  const dw = img.width * s; const dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

/* ---------- pieces ---------- */
export function drawBackground(ctx, W, H) {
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

export function drawPitch(ctx, x, y, w, h) {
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

export function drawAvatar(ctx, img, cx, cy, r, label) {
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

export function badge(ctx, cx, cy, r, text, fill, color) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = r * 0.6; ctx.shadowOffsetY = r * 0.15;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  ctx.restore();
  ctx.lineWidth = Math.max(2, r * 0.14); ctx.strokeStyle = '#fff';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.save();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitFont(ctx, text, r * 1.5, Math.round(r * 1.15), 400, DISPLAY);
  ctx.fillText(text, cx, cy + r * 0.06);
  ctx.restore();
}

export function drawPlayer(ctx, { p, img, cx, cy, r, name, captain, maxPill }) {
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

export function teamLogo(ctx, img, name, x, y, size) {
  if (img) { drawContain(ctx, img, x, y, size, size); return; }
  ctx.save();
  ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size * 0.46, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `${size * 0.36}px ${DISPLAY}`;
  ctx.fillText(initials(name), x + size / 2, y + size / 2 + 2);
  ctx.restore();
}

export function matchLine(match) {
  if (!match?.date) return '';
  const d = new Date(match.date);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).replace(/,/g, '');
  const time = match.timeTbc ? 'TIME TBC' : fmtTime(match.date).replace(':', 'H');
  return [day, time, match.venue].filter(Boolean).join('  ·  ').toUpperCase();
}

/** Wrap words into lines no wider than maxW (font must already be set). */
export function wrapLines(ctx, text, maxW, sep = ' ') {
  const words = text.split(sep); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? `${line}${sep}${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** The featured player: a transparent cut-out stands on the floor; a normal photo fills the box. */
export function drawFeature(ctx, img, x, y, w, h, cutout) {
  if (!img) return;
  if (cutout) {
    const s = Math.min((h * 0.96) / img.height, (w * 1.15) / img.width);
    const dw = img.width * s; const dh = img.height * s;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 50; ctx.shadowOffsetX = -10;
    ctx.drawImage(img, x + (w - dw) / 2, y + h - dh, dw, dh);
    ctx.restore();
  } else {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    drawCover(ctx, img, x, y, w, h, 0.02);
    ctx.restore();
  }
}

export function subsText(bench, style) {
  return bench.map((p) => displayName(p, style === 'shirt' ? 'last' : style).toUpperCase().replace(/ /g, '\u00a0')).join(', ');
}

