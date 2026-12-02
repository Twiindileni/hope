import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useSite } from '../../lib/SiteContext.jsx';
import { autoFill, emptyLineup, formationSlots } from '../../lib/lineup.js';
import {
  BODY, C, CREST, DISPLAY, FNB_LOGO, FORMATS, WSL_LOGO, badge, displayName, drawAvatar, drawBackground, drawContain, drawCover, drawFeature, drawPitch, drawPlayer, fitFont, initials, loadImg, matchLine, nickOf, plainFirst, roundRect, spaced, subsText, teamLogo, wrapLines,
} from './graphicsKit.js';
import { renderPoster, scorerLines } from './posters.js';
import LineupEditor from './LineupEditor.jsx';
import { PageHead, useToast } from './ui.jsx';

/* ------------------------------------------------------------------
   Lineup Graphic — a "Starting XI" image for social media, drawn on a
   canvas so it can be downloaded as a PNG or shared straight from a phone.
------------------------------------------------------------------- */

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
/* Line icons for the poster tabs (24×24, drawn with the button's text colour). */
const ICONS = {
  lineup: (
    <>
      <rect x="3.5" y="2.5" width="17" height="19" rx="2" />
      <path d="M3.5 12h17" /><circle cx="12" cy="12" r="2.6" />
      <path d="M8.5 2.5v3.2h7V2.5M8.5 21.5v-3.2h7v3.2" />
    </>
  ),
  fixtures: (
    <>
      <rect x="3" y="4.5" width="18" height="16.5" rx="2.2" />
      <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
      <path d="M7.5 13.5h2M11 13.5h2M14.5 13.5h2M7.5 17h2M11 17h2" />
    </>
  ),
  result: (
    <>
      <path d="M7 3.5h10v5.5a5 5 0 0 1-10 0z" />
      <path d="M7 5.5H4.5v1.5a3 3 0 0 0 3 3M17 5.5h2.5v1.5a3 3 0 0 1-3 3" />
      <path d="M12 14v3.5M8.5 21h7M9.5 21l.6-3.5h3.8l.6 3.5" />
    </>
  ),
  birthday: (
    <>
      <path d="M4 21.5h16M5 21.5v-7.5a1.5 1.5 0 0 1 1.5-1.5h11a1.5 1.5 0 0 1 1.5 1.5v7.5" />
      <path d="M5 16.2c1.2 1 2.3 1 3.5 0s2.3-1 3.5 0 2.3 1 3.5 0 2.3-1 3.5 0" />
      <path d="M8 12.5V9.5M12 12.5V9.5M16 12.5V9.5" />
      <path d="M8 6.8c-.8-.7-.8-1.6 0-2.8.8 1.2.8 2.1 0 2.8zM12 6.8c-.8-.7-.8-1.6 0-2.8.8 1.2.8 2.1 0 2.8zM16 6.8c-.8-.7-.8-1.6 0-2.8.8 1.2.8 2.1 0 2.8z" />
    </>
  ),
};
const KindIcon = ({ kind }) => (
  <svg className="lg-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICONS[kind]}
  </svg>
);
const KINDS = [
  ['lineup', 'Lineup'],
  ['fixtures', 'Fixtures'],
  ['result', 'Result'],
  ['birthday', 'Birthday'],
];
const TITLE_CHIPS = {
  lineup: ['Starting XI', 'Matchday XI', 'Team News', 'Our XI'],
  fixtures: ['Match Schedule', 'Upcoming Fixtures', 'Matchday Ahead', 'Next Up'],
  result: ['Match Result', 'Full Time', 'Final Score', 'Victory!'],
};
const DEFAULT_TITLE = { lineup: 'Starting XI', fixtures: 'Match Schedule', result: 'Match Result' };
const dayMonth = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

/** Days until this player's next birthday (0 = today), or Infinity when no birthday is saved. */
function daysToBirthday(p, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(p?.birthday || '');
  if (!m) return Infinity;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(now.getFullYear(), Number(m[2]) - 1, Number(m[3]));
  if (next < today) next = new Date(now.getFullYear() + 1, Number(m[2]) - 1, Number(m[3]));
  return Math.round((next - today) / 86400000);
}

export default function LineupGraphic() {
  const { data } = useSite();
  const toast = useToast();
  const canvasRef = useRef(null);
  const [matches, setMatches] = useState(null);
  const [kind, setKind] = useState('lineup');
  const [matchId, setMatchId] = useState('');
  const [format, setFormat] = useState('feed');
  const [design, setDesign] = useState('pitch');
  const [features, setFeatures] = useState({}); // chosen featured image per poster type ('' = automatic)
  const [titles, setTitles] = useState(DEFAULT_TITLE);
  const [showBench, setShowBench] = useState(true);
  const [nameStyle, setNameStyle] = useState('shirt');
  const [footer, setFooter] = useState('#HopeFFC');
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  // fixtures
  const [fixIds, setFixIds] = useState(null);
  const [pill, setPill] = useState('');
  // result
  const [resultId, setResultId] = useState('');
  // birthday
  const [bdayId, setBdayId] = useState('');
  const [bdayDate, setBdayDate] = useState(null);
  const [bdayMsg, setBdayMsg] = useState('Wishing you a fantastic year on and off the pitch!');

  const players = data.players;
  const byId = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p])), [players]);
  const title = titles[kind] ?? '';
  const setTitle = (t) => setTitles((x) => ({ ...x, [kind]: t }));

  const loadMatches = () => api('/matches').then((all) => {
    setMatches(all);
    setMatchId((cur) => {
      if (cur && all.some((m) => m.id === cur)) return cur;
      const upcoming = all.filter((m) => m.status !== 'finished').sort((a, b) => new Date(a.date) - new Date(b.date));
      return (upcoming.find((m) => m.lineup?.starters?.some(Boolean)) || upcoming[0] || all[all.length - 1])?.id || '';
    });
  }).catch(() => setMatches(data.matches));
  useEffect(() => { loadMatches(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const upcoming = (matches || []).filter((m) => m.status !== 'finished').sort((a, b) => new Date(a.date) - new Date(b.date));
  const played = (matches || []).filter((m) => m.status === 'finished').sort((a, b) => new Date(b.date) - new Date(a.date));

  /* ----- lineup ----- */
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
  const captainId = lineup.captain || starters.find((s) => s.p?.captain)?.p.id || players.find((p) => p.captain)?.id || '';

  /* ----- fixtures ----- */
  // default: the next games within 10 days of the first upcoming one (max 4)
  const autoFix = upcoming.filter((m) => upcoming[0] && new Date(m.date) - new Date(upcoming[0].date) < 10 * 86400000).slice(0, 4).map((m) => m.id);
  const fixSel = (fixIds || autoFix).map((id) => (matches || []).find((m) => m.id === id)).filter(Boolean).sort((a, b) => new Date(a.date) - new Date(b.date));
  const maxFix = format === 'story' ? 5 : 4;
  const toggleFix = (id) => {
    const cur = fixIds || autoFix;
    if (cur.includes(id)) setFixIds(cur.filter((x) => x !== id));
    else if (cur.length < maxFix) setFixIds([...cur, id]);
    else toast(`Up to ${maxFix} games fit on one poster`, 'err');
  };
  const rounds = [...new Set(fixSel.map((m) => (m.competition || '').match(/Round\s*(\d+)/i)?.[1]).filter(Boolean))];
  const autoPill = rounds.length ? `Round${rounds.length > 1 ? 's' : ''} ${rounds.join(' & ')}` : 'This week';

  /* ----- result ----- */
  const resultMatch = played.find((m) => m.id === resultId) || played[0] || null;
  const scorers = resultMatch ? scorerLines(resultMatch, byId) : [];
  const firstScorer = resultMatch && byId[(resultMatch.events || []).find((e) => e.type === 'goal' && e.team === 'hope' && byId[e.playerId])?.playerId];

  /* ----- birthday ----- */
  const byBirthday = [...players].sort((a, b) => daysToBirthday(a) - daysToBirthday(b) || a.number - b.number);
  const bdayPlayer = byId[bdayId] || byBirthday[0] || null;
  const bdayAuto = bdayPlayer?.birthday ? dayMonth(`2000-${bdayPlayer.birthday.slice(5, 10)}T12:00:00`) : dayMonth(new Date().toISOString());
  const bdayLabel = bdayDate ?? bdayAuto;

  /* ----- featured image ----- */
  const inXI = new Set(starters.map((x) => x.p?.id).filter(Boolean));
  const ordered = [...players].sort((a, b) => (inXI.has(b.id) - inXI.has(a.id)) || (bench.includes(b) - bench.includes(a)) || a.number - b.number);
  const playerCutouts = ordered.filter((p) => p.cutout).map((p) => ({ src: p.cutout, title: `${displayName(p, 'shirt')} (cut-out)`, cut: true }));
  const shoot = [...new Set([...(data.content.slides || []).map((x) => x.image), '/images/hero-player.png'].filter((x) => /hero-player/.test(x || '')))]
    .map((src) => ({ src, title: 'Photo-shoot cut-out', cut: true }));
  const photos = ordered.filter((p) => p.photo).map((p) => ({ src: p.photo, title: `${displayName(p, 'shirt')} (photo)`, cut: false }));
  const choices = [...playerCutouts, ...shoot, ...photos];
  const captain = byId[captainId];
  const autoFeature = kind === 'birthday' ? (bdayPlayer?.cutout || bdayPlayer?.photo)
    : kind === 'result' ? (firstScorer?.cutout || captain?.cutout)
      : captain?.cutout;
  const featureSrc = features[kind] || autoFeature || playerCutouts[0]?.src || shoot[0]?.src || captain?.photo || '';
  const featureCutout = !!choices.find((c) => c.src === featureSrc)?.cut;
  const setFeature = (src) => setFeatures((f) => ({ ...f, [kind]: src }));
  const showFeature = kind === 'result' || kind === 'birthday' || (kind === 'lineup' && design !== 'pitch');

  const pickDesign = (d) => {
    setDesign(d);
    if (d !== 'pitch' && nameStyle === 'shirt') setNameStyle('last');
    if (d === 'pitch' && nameStyle === 'last') setNameStyle('shirt');
  };

  const common = {
    kind, format, footer, feature: featureSrc, featureCutout,
    clubShort: data.content.shortName, clubName: data.content.clubName, league: data.content.league, season: data.content.season,
  };
  const opts = kind === 'lineup' ? {
    ...common, design, title: title || 'Starting XI', showBench: showBench && bench.length > 0, nameStyle,
    match, starters, bench, captainId,
  } : kind === 'fixtures' ? {
    ...common, title: title || 'Match Schedule', pill: pill || autoPill, fixtures: fixSel.map((m) => ({ match: m })),
  } : kind === 'result' ? {
    ...common, title: title || 'Match Result', match: resultMatch, scorers,
  } : {
    ...common, player: bdayPlayer, dateLabel: bdayLabel, message: bdayMsg,
  };
  const ready = !!matches && (kind !== 'result' || !!resultMatch) && (kind !== 'fixtures' || fixSel.length > 0) && (kind !== 'birthday' || !!bdayPlayer);

  // redraw whenever anything changes (the newest draw wins)
  const drawId = useRef(0);
  const strip = (m) => m && { ...m, clock: undefined };
  const key = JSON.stringify({ ...opts, match: strip(opts.match), fixtures: opts.fixtures?.map((f) => f.match.id + f.match.date + f.match.opponentLogo) });
  useEffect(() => {
    if (!ready || !canvasRef.current) return;
    const id = ++drawId.current;
    const off = document.createElement('canvas');
    (kind === 'lineup' ? renderGraphic(off, opts) : renderPoster(off, opts)).then(() => {
      if (id !== drawId.current || !canvasRef.current) return;
      const c = canvasRef.current;
      c.width = off.width; c.height = off.height;
      c.getContext('2d').drawImage(off, 0, 0);
    }).catch((e) => toast(`Could not draw the graphic (${e.message})`, 'err'));
  }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const slug = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const subject = kind === 'lineup' ? (match ? `vs-${slug(match.opponent)}` : '')
    : kind === 'result' ? (resultMatch ? `vs-${slug(resultMatch.opponent)}` : '')
      : kind === 'birthday' ? slug(bdayPlayer?.lastName) : slug(opts.pill);
  const fileBase = `hope-${kind === 'birthday' ? 'birthday' : slug(opts.title)}-${subject}-${format}`.replace(/-+/g, '-');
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
      toast(e.name === 'SecurityError' ? 'A photo is stored on a site that blocks downloads. Re-upload that photo in Players.' : `Could not export (${e.message})`, 'err');
    }
    setBusy(false);
  };
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare;
  const share = async () => {
    try {
      const file = new File([await getBlob()], `${fileBase}.png`, { type: 'image/png' });
      if (!navigator.canShare({ files: [file] })) return download();
      await navigator.share({ files: [file], title: `${data.content.shortName} · ${opts.title || 'Happy Birthday'}`, text: footer });
    } catch (e) { if (e.name !== 'AbortError') download(); }
  };

  const label = (m) => `${m.home ? 'vs' : '@'} ${m.opponent} · ${dayMonth(m.date)}${m.lineup?.starters?.some(Boolean) ? ' ✓' : ''}`;
  const resLabel = (m) => `${m.home ? 'vs' : '@'} ${m.opponent} · ${m.hopeScore}–${m.oppScore} · ${dayMonth(m.date)}`;
  const bdayText = (p) => {
    const d = daysToBirthday(p);
    return d === 0 ? ' · today!' : d === 1 ? ' · tomorrow' : d < 8 ? ` · in ${d} days` : p.birthday ? ` · ${dayMonth(`2000-${p.birthday.slice(5, 10)}T12:00:00`)}` : '';
  };

  return (
    <div className="lg">
      <PageHead title="Social Graphics" sub="Lineups, fixtures, results and birthday posters for WhatsApp, Facebook and Instagram — with the club crest, league and FNB logos.">
        {canShare && <button className="btn btn--sm btn--ghost" onClick={share} disabled={busy || !ready}>Share…</button>}
        <button className="btn btn--primary" onClick={download} disabled={busy || !ready}>{busy ? 'Exporting…' : 'Download PNG'}</button>
      </PageHead>

      <div className="lg-kinds" role="tablist">
        {KINDS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => setKind(k)}>
            <KindIcon kind={k} /> {l}
          </button>
        ))}
      </div>

      <div className="lg-grid">
        <aside>
          {kind === 'lineup' && (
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
          )}

          {kind === 'fixtures' && (
            <div className="panel">
              <h3>Games on the poster</h3>
              {upcoming.length === 0 && <p className="muted small">No upcoming matches. Add them in Matches.</p>}
              <div className="lg-list">
                {upcoming.map((m) => (
                  <label key={m.id} className="lg-check">
                    <input type="checkbox" checked={fixSel.some((x) => x.id === m.id)} onChange={() => toggleFix(m.id)} />
                    <span>{m.home ? 'vs' : '@'} {m.opponent} <small className="muted">· {dayMonth(m.date)}</small></span>
                  </label>
                ))}
              </div>
              <label className="field lg-mt">
                <span className="field__label">Label under the title</span>
                <input className="input" value={pill} maxLength={30} placeholder={autoPill} onChange={(e) => setPill(e.target.value)} />
              </label>
            </div>
          )}

          {kind === 'result' && (
            <div className="panel">
              <h3>Match</h3>
              <label className="field">
                <span className="field__label">Result of</span>
                <select className="input" value={resultMatch?.id || ''} onChange={(e) => setResultId(e.target.value)}>
                  {played.map((m) => <option key={m.id} value={m.id}>{resLabel(m)}</option>)}
                </select>
              </label>
              {!played.length && <p className="muted small">No finished matches yet.</p>}
              <p className="muted small lg-mt">
                {scorers.length ? `Scorers: ${scorers.join(' · ')}` : 'No Hope scorers recorded. Add goals with the scorer in Live Match → Add event and they appear here.'}
              </p>
            </div>
          )}

          {kind === 'birthday' && (
            <div className="panel">
              <h3>Birthday</h3>
              <label className="field">
                <span className="field__label">Player</span>
                <select className="input" value={bdayPlayer?.id || ''} onChange={(e) => { setBdayId(e.target.value); setBdayDate(null); setFeatures((f) => ({ ...f, birthday: '' })); }}>
                  {byBirthday.map((p) => <option key={p.id} value={p.id}>{p.number}. {p.firstName} {p.lastName}{bdayText(p)}</option>)}
                </select>
                <span className="field__hint">Save birthdays in Players &amp; Staff and the next birthday comes first.</span>
              </label>
              <label className="field lg-mt">
                <span className="field__label">Date shown</span>
                <input className="input" value={bdayLabel} maxLength={14} onChange={(e) => setBdayDate(e.target.value)} />
              </label>
              <label className="field lg-mt">
                <span className="field__label">Message</span>
                <input className="input" value={bdayMsg} maxLength={90} onChange={(e) => setBdayMsg(e.target.value)} />
              </label>
            </div>
          )}

          <div className="panel">
            <h3>Design</h3>
            {kind === 'lineup' && (
              <div className="lg-designs">
                {[['pitch', 'Pitch', 'Formation on a pitch'], ['split', 'Split', 'Photo + white panel'], ['spotlight', 'Spotlight', 'All red, big names']].map(([k, l, d]) => (
                  <button key={k} className={`lg-design lg-design--${k} ${design === k ? 'is-on' : ''}`} onClick={() => pickDesign(k)}>
                    <i aria-hidden="true" /><b>{l}</b><small>{d}</small>
                  </button>
                ))}
              </div>
            )}
            {showFeature && (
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
            {kind !== 'birthday' && (
              <>
                <label className="field lg-mt">
                  <span className="field__label">Title</span>
                  <input className="input" value={title} maxLength={28} onChange={(e) => setTitle(e.target.value)} />
                </label>
                <div className="lg-chips">
                  {TITLE_CHIPS[kind].map((t) => (
                    <button key={t} className={title === t ? 'is-on' : ''} onClick={() => setTitle(t)}>{t}</button>
                  ))}
                </div>
              </>
            )}
            {kind === 'lineup' && (
              <>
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
              </>
            )}
            <label className="field lg-mt">
              <span className="field__label">Footer text</span>
              <input className="input" value={footer} maxLength={40} onChange={(e) => setFooter(e.target.value)} />
            </label>
          </div>
        </aside>

        <section className={`lg-preview lg-preview--${format}`}>
          {!matches && <p className="muted">Loading…</p>}
          {matches && !ready && <p className="muted">{kind === 'result' ? 'No finished match to show yet.' : kind === 'fixtures' ? 'Tick at least one game.' : 'Add players first.'}</p>}
          <canvas ref={canvasRef} aria-label="Graphic preview" style={ready ? undefined : { display: 'none' }} />
        </section>
      </div>

      {editing && <LineupEditor match={editing} onClose={() => { setEditing(null); loadMatches(); }} />}
    </div>
  );
}
