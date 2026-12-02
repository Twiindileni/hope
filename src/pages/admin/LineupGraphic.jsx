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
  ctx.save();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  fitFont(ctx, text, r * 1.5, Math.round(r * 1.15), 400, DISPLAY);
  ctx.fillText(text, cx, cy + r * 0.06);
  ctx.restore();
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

/** Wrap words into lines no wider than maxW (font must already be set). */
function wrapLines(ctx, text, maxW, sep = ' ') {
  const words = text.split(sep); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? `${line}${sep}${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** The featured player: a transparent cut-out stands on the floor; a normal photo fills the box. */
function drawFeature(ctx, img, x, y, w, h, cutout) {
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

function subsText(bench, style) {
  return bench.map((p) => displayName(p, style === 'shirt' ? 'last' : style).toUpperCase().replace(/ /g, '\u00a0')).join(', ');
}

/* "Split": photo on the left, white panel with the XI on the right */
function drawSplit(ctx, W, H, o, im) {
  const story = o.format === 'story';
  const split = Math.round(W * (story ? 0.44 : 0.46));
  // left: photo
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, C.red); g.addColorStop(1, C.deep);
  ctx.fillStyle = g; ctx.fillRect(0, 0, split, H);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, split, H); ctx.clip();
  ctx.globalAlpha = 0.08; ctx.strokeStyle = '#fff'; ctx.lineWidth = 12;
  for (let i = -H; i < split + H; i += 44) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i - H * 0.6, H); ctx.stroke(); }
  ctx.globalAlpha = 1;
  drawFeature(ctx, im.feature, o.featureCutout ? -split * 0.1 : 0, o.featureCutout ? H * 0.06 : 0, o.featureCutout ? split * 1.2 : split, o.featureCutout ? H * 0.94 : H, o.featureCutout);
  const fade = ctx.createLinearGradient(0, H * 0.7, 0, H);
  fade.addColorStop(0, 'rgba(90,4,16,0)'); fade.addColorStop(1, 'rgba(90,4,16,0.55)');
  ctx.fillStyle = fade; ctx.fillRect(0, H * 0.7, split, H * 0.3);
  ctx.restore();
  // big outlined club word along the photo edge
  ctx.save();
  ctx.translate(split - 18, H - 40); ctx.rotate(-Math.PI / 2);
  ctx.font = `${story ? 64 : 54}px ${DISPLAY}`; ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.9)';
  spaced(ctx, o.clubShort.toUpperCase(), 0, 0, 6, 'left');
  ctx.restore();

  // right: white panel
  ctx.fillStyle = '#fff'; ctx.fillRect(split, 0, W - split, H);
  ctx.fillStyle = '#f3efef'; ctx.fillRect(split, 0, 10, H);
  const px = split + (story ? 64 : 56); const pr = W - (story ? 56 : 44);
  // logo box (top right)
  const lb = story ? 104 : 86; const bw = lb * 2 + 56; const bx = pr - bw; const by = story ? 80 : 44;
  ctx.fillStyle = C.red; roundRect(ctx, bx, by, bw, lb + 20, 8); ctx.fill();
  const hopeHome = !o.match || o.match.home;
  const L = hopeHome ? [im.crest, o.clubShort] : [im.opp, o.match?.opponent || ''];
  const R = hopeHome ? [im.opp, o.match?.opponent || ''] : [im.crest, o.clubShort];
  teamLogo(ctx, L[0], L[1], bx + 10, by + 10, lb);
  if (o.match) {
    teamLogo(ctx, R[0], R[1], bx + bw - lb - 10, by + 10, lb);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `${lb * 0.3}px ${DISPLAY}`;
    ctx.fillText('V', bx + bw / 2, by + 10 + lb / 2); ctx.textBaseline = 'alphabetic';
  }
  // title + match line
  ctx.textAlign = 'left'; ctx.fillStyle = C.red;
  fitFont(ctx, o.title.toUpperCase(), bx - px - 24 - 3 * o.title.length, story ? 30 : 25, 700, BODY);
  spaced(ctx, o.title.toUpperCase(), px, by + 34, 3, 'left');
  ctx.fillStyle = '#6e6a70';
  const ml = o.match ? `${o.match.home ? 'VS' : '@'} ${o.match.opponent}`.toUpperCase() : (o.league || '').toUpperCase();
  fitFont(ctx, ml, bx - px - 16, story ? 21 : 18, 600, BODY);
  ctx.fillText(ml, px, by + (story ? 70 : 62));
  // date · time · venue on its own line under the logos, full panel width
  const dl = matchLine(o.match);
  const dy = by + lb + 20 + (story ? 46 : 38);
  if (dl) {
    ctx.fillStyle = '#6e6a70';
    fitFont(ctx, dl, pr - px, story ? 20 : 17, 600, BODY);
    ctx.fillText(dl, px, dy);
    ctx.fillStyle = C.red; ctx.fillRect(px, dy + 14, 54, 4);
  }

  // starting XI list
  const subs = o.showBench && o.bench.length ? subsText(o.bench, o.nameStyle) : '';
  const footH = story ? 130 : 100;
  const subsSize = story ? 24 : 19;
  ctx.font = `500 ${subsSize}px ${BODY}`;
  const subLines = subs ? wrapLines(ctx, subs, pr - px, ', ') : [];
  const subsH = subs ? subsSize * 1.45 * subLines.length + (story ? 64 : 50) : 0;
  const listTop = by + lb + 20 + (story ? 84 : 64);
  const listH = H - footH - subsH - listTop - (story ? 30 : 16);
  const rowH = listH / Math.max(1, o.starters.length);
  const numW = story ? 54 : 44;
  o.starters.forEach((st, i) => {
    const y = listTop + rowH * (i + 1) - rowH * 0.14;
    const name = st.p ? displayName(st.p, o.nameStyle).toUpperCase() : 'TBC';
    ctx.fillStyle = '#8a858b'; ctx.textAlign = 'right';
    ctx.font = `500 ${Math.round(rowH * 0.26)}px ${BODY}`;
    ctx.fillText(st.p?.number ?? '', px + numW - 14, y - rowH * 0.5);
    ctx.textAlign = 'left'; ctx.fillStyle = C.red;
    fitFont(ctx, name, pr - px - numW - (st.p?.id === o.captainId ? rowH * 0.7 : 0), Math.round(rowH * 0.9), 400, DISPLAY);
    ctx.fillText(name, px + numW, y);
    if (st.p && st.p.id === o.captainId) {
      const tw = ctx.measureText(name).width;
      badge(ctx, px + numW + tw + rowH * 0.36, y - rowH * 0.5, rowH * 0.22, 'C', C.gold, C.ink);
    }
  });
  // subs
  if (subs) {
    let y = listTop + listH + (story ? 70 : 54);
    ctx.fillStyle = C.ink; ctx.textAlign = 'left'; ctx.font = `700 ${story ? 22 : 17}px ${BODY}`;
    spaced(ctx, 'RESERVES', px, y - subsSize * 1.6, 3, 'left');
    ctx.fillStyle = C.red; ctx.font = `500 ${subsSize}px ${BODY}`;
    subLines.forEach((line, i) => { ctx.fillText(line + (i < subLines.length - 1 ? ',' : ''), px, y); y += subsSize * 1.45; });
  }
  // footer logos (bottom right) + hashtag
  const fl = story ? 78 : 60; const fy = H - footH / 2 - fl / 2;
  let fx = pr - fl;
  for (const img of [im.fnb, im.wsl]) { if (img) { drawContain(ctx, img, fx, fy, fl, fl); fx -= fl + 16; } }
  ctx.fillStyle = C.ink; ctx.textAlign = 'left';
  fitFont(ctx, o.footer || '', fx - px, story ? 28 : 22, 700, BODY);
  ctx.fillText(o.footer || '', px, fy + fl / 2 + 8);
}

/* "Spotlight": all red, big names on the left, the player on the right */
function drawSpotlight(ctx, W, H, o, im) {
  const story = o.format === 'story';
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, C.red2 || '#e3172f'); g.addColorStop(0.6, C.red); g.addColorStop(1, C.deep);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.72, H * 0.45, 20, W * 0.72, H * 0.45, W * 0.7);
  glow.addColorStop(0, 'rgba(255,255,255,0.20)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  // the player (right side)
  const fx = W * 0.4; const fw = W - fx;
  if (o.featureCutout) drawFeature(ctx, im.feature, fx - fw * 0.05, H * 0.08, fw * 1.1, H * (story ? 0.8 : 0.86), true);
  else {
    drawFeature(ctx, im.feature, fx, 0, fw, H, false);
    const f = ctx.createLinearGradient(fx, 0, fx + fw * 0.55, 0);
    f.addColorStop(0, C.red); f.addColorStop(1, 'rgba(208,16,43,0)');
    ctx.fillStyle = f; ctx.fillRect(fx - 1, 0, fw * 0.55 + 1, H);
  }
  const bottomFade = ctx.createLinearGradient(0, H * 0.72, 0, H);
  bottomFade.addColorStop(0, 'rgba(154,10,29,0)'); bottomFade.addColorStop(1, 'rgba(90,4,16,0.75)');
  ctx.fillStyle = bottomFade; ctx.fillRect(0, H * 0.72, W, H * 0.28);

  // top: competition + title (left), league logo (right)
  const top = story ? 96 : 52; const x0 = story ? 60 : 50;
  if (im.wsl) drawContain(ctx, im.wsl, W - (story ? 150 : 120), top - 14, story ? 92 : 76, story ? 92 : 76);
  ctx.textAlign = 'left'; ctx.fillStyle = C.gold;
  const comp = (o.match?.competition || o.league || '').toUpperCase();
  fitFont(ctx, comp, W * 0.62, story ? 21 : 17, 600, BODY);
  spaced(ctx, comp, x0, top + 6, 2.5, 'left');
  ctx.fillStyle = '#fff';
  fitFont(ctx, o.title.toUpperCase(), W * 0.62, story ? 40 : 32, 700, BODY);
  spaced(ctx, o.title.toUpperCase(), x0, top + (story ? 56 : 46), 4, 'left');

  // list: NAME then number, right-aligned to a column
  const subs = o.showBench && o.bench.length ? subsText(o.bench, o.nameStyle) : '';
  const colR = W * (story ? 0.56 : 0.54);
  const subsSize = story ? 23 : 18;
  ctx.font = `600 ${subsSize}px ${BODY}`;
  const subLines = subs ? wrapLines(ctx, subs, colR - x0 - 10, ', ') : [];
  const footH = story ? 210 : 150;
  const subsH = subs ? subsSize * 1.4 * subLines.length + (story ? 70 : 52) : 0;
  const areaTop = top + (story ? 110 : 80);
  const listH = H - footH - subsH - areaTop;
  const rowH = Math.min(listH / Math.max(1, o.starters.length), story ? 112 : 84);
  const listTop = areaTop + Math.max(0, (listH - rowH * o.starters.length) / 2);
  const numW = story ? 54 : 46;
  o.starters.forEach((st, i) => {
    const y = listTop + rowH * (i + 1) - rowH * 0.12;
    const name = st.p ? displayName(st.p, o.nameStyle).toUpperCase() : 'TBC';
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
    ctx.font = `500 ${Math.round(rowH * 0.3)}px ${BODY}`;
    ctx.fillText(st.p?.number ?? '', colR - numW + 8, y - rowH * 0.08);
    ctx.textAlign = 'right';
    fitFont(ctx, name, colR - numW - x0, Math.round(rowH * 0.92), 400, DISPLAY);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3;
    ctx.fillText(name, colR - numW, y);
    ctx.restore();
    if (st.p && st.p.id === o.captainId) {
      const tw = ctx.measureText(name).width;
      badge(ctx, colR - numW - tw - rowH * 0.3, y - rowH * 0.42, rowH * 0.2, 'C', C.gold, C.ink);
    }
  });
  if (subs) {
    let y = listTop + rowH * o.starters.length + (story ? 70 : 52);
    ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `${story ? 36 : 30}px ${DISPLAY}`;
    ctx.fillText('RESERVES', x0, y - subsSize * 1.1);
    ctx.font = `600 ${subsSize}px ${BODY}`; ctx.fillStyle = 'rgba(255,255,255,0.92)';
    subLines.forEach((line, i) => { ctx.fillText(line + (i < subLines.length - 1 ? ',' : ''), x0, y + 8); y += subsSize * 1.4; });
  }

  // bottom: home v away + date, sponsor + hashtag
  const lb = story ? 100 : 80; const ly = H - footH / 2 - lb / 2 - (story ? 10 : 0);
  const hopeHome = !o.match || o.match.home;
  const A = hopeHome ? [im.crest, o.clubShort] : [im.opp, o.match?.opponent || ''];
  const B = hopeHome ? [im.opp, o.match?.opponent || ''] : [im.crest, o.clubShort];
  teamLogo(ctx, A[0], A[1], x0, ly, lb);
  let tx = x0 + lb + 14;
  if (o.match) {
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `${lb * 0.32}px ${DISPLAY}`;
    ctx.fillText('V', tx + 14, ly + lb * 0.62);
    teamLogo(ctx, B[0], B[1], tx + 42, ly, lb);
    tx += 42 + lb + 22;
  }
  const dl = matchLine(o.match);
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.9)';
  if (dl) {
    const lines = dl.split('  ·  ');
    ctx.font = `600 ${story ? 20 : 16}px ${BODY}`;
    lines.slice(0, 3).forEach((l, i) => { fitFont(ctx, l, W * 0.62 - tx, story ? 20 : 16, i ? 500 : 700, BODY); ctx.fillText(l, tx, ly + lb * 0.3 + i * (story ? 28 : 23)); });
  }
  const fl = story ? 90 : 70;
  if (im.fnb) drawContain(ctx, im.fnb, W - fl - 40, H - footH / 2 - fl / 2 - (story ? 10 : 0), fl, fl);
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff';
  fitFont(ctx, o.footer || '', W * 0.3, story ? 28 : 22, 700, BODY);
  ctx.fillText(o.footer || '', W - fl - 56, H - footH / 2 + 8 - (story ? 10 : 0));
}

/* ---------- the whole graphic ---------- */
async function renderGraphic(canvas, o) {
  const { w: W, h: H } = FORMATS[o.format];
  const story = o.format === 'story';
  const starters = o.starters; // [{ p, slot }]
  const bench = o.showBench ? o.bench : [];

  const [crest, oppLogo, fnb, wsl, feature, ...photos] = await Promise.all([
    loadImg(CREST), loadImg(o.match?.opponentLogo), loadImg(FNB_LOGO), loadImg(WSL_LOGO), loadImg(o.design !== 'pitch' ? o.feature : ''),
    ...[...starters.map((s) => s.p), ...bench].map((p) => loadImg(p?.photo)),
  ]);
  try { await Promise.all([document.fonts.load(`64px ${DISPLAY}`), document.fonts.load(`600 24px ${BODY}`), document.fonts.load(`400 24px ${BODY}`)]); } catch { /* use fallback fonts */ }

  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  if (o.design === 'split' || o.design === 'spotlight') {
    const im = { crest, opp: oppLogo, fnb, wsl, feature };
    (o.design === 'split' ? drawSplit : drawSpotlight)(ctx, W, H, o, im);
    return;
  }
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
  const [design, setDesign] = useState('pitch');
  const [feature, setFeature] = useState(''); // image src of the featured player ('' = captain's photo)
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

  // featured image choices: the transparent cut-outs from the photo shoot, then every player's photo
  // (starting XI first, then the reserves, then everyone else, then the photo-shoot cut-outs)
  const inXI = new Set(starters.map((x) => x.p?.id).filter(Boolean));
  const ordered = [...players].sort((a, b) => (inXI.has(b.id) - inXI.has(a.id)) || (bench.includes(b) - bench.includes(a)) || a.number - b.number);
  const playerCutouts = ordered.filter((p) => p.cutout).map((p) => ({ src: p.cutout, title: `${displayName(p, 'shirt')} (cut-out)`, cut: true }));
  const shoot = [...new Set([...(data.content.slides || []).map((x) => x.image), '/images/hero-player.png'].filter((x) => /hero-player/.test(x || '')))]
    .map((src) => ({ src, title: 'Photo-shoot cut-out', cut: true }));
  const photos = ordered.filter((p) => p.photo).map((p) => ({ src: p.photo, title: `${displayName(p, 'shirt')} (photo)`, cut: false }));
  const choices = [...playerCutouts, ...shoot, ...photos];
  const captain = byId[captainId];
  const featureSrc = feature || captain?.cutout || playerCutouts[0]?.src || shoot[0]?.src || captain?.photo || '';
  const featureCutout = !!choices.find((c) => c.src === featureSrc)?.cut;
  const pickDesign = (d) => {
    setDesign(d);
    if (d !== 'pitch' && nameStyle === 'shirt') setNameStyle('last');
    if (d === 'pitch' && nameStyle === 'last') setNameStyle('shirt');
  };

  const opts = {
    design, feature: featureSrc, featureCutout,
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
            <div className="lg-designs">
              {[['pitch', 'Pitch', 'Formation on a pitch'], ['split', 'Split', 'Photo + white panel'], ['spotlight', 'Spotlight', 'All red, big names']].map(([k, l, d]) => (
                <button key={k} className={`lg-design lg-design--${k} ${design === k ? 'is-on' : ''}`} onClick={() => pickDesign(k)}>
                  <i aria-hidden="true" /><b>{l}</b><small>{d}</small>
                </button>
              ))}
            </div>
            {design !== 'pitch' && (
              <>
                <span className="field__label lg-mt lg-block">Featured player</span>
                <div className="lg-thumbs">
                  {choices.map((c) => (
                    <button key={c.src} className={`${featureSrc === c.src ? 'is-on' : ''} ${c.cut ? 'is-cut' : ''}`} onClick={() => setFeature(c.src)} title={c.title}>
                      <img src={c.src} alt="" loading="lazy" />{c.cut && <em>cut-out</em>}
                    </button>
                  ))}
                </div>
              </>
            )}
            <span className="field__label lg-mt lg-block">Size</span>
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
