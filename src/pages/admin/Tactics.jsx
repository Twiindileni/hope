import { useEffect, useMemo, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsPDF } from 'jspdf';
import { api } from '../../lib/api.js';
import { useSite } from '../../lib/SiteContext.jsx';
import { fmtDate } from '../../lib/format.js';
import { FORMATION_NAMES, autoFill, emptyLineup, formationSlots, shirtName } from '../../lib/lineup.js';
import { PageHead, Confirm, Modal, useAction, useToast } from './ui.jsx';
import '../../styles/tactics.css';

/* =====================================================================
   Tactics board — pitch is 105 × 68 (metres), our team attacks to the right.
   Every board has "steps": each step keeps its own player positions and
   drawings, so the manager can show how a move develops and press Play.
   ===================================================================== */
const W = 105;
const H = 68;
const VIEWS = { full: [-4, -4, 113, 76], half: [46, -4, 63, 76] };
const COLORS = ['#ffffff', '#ffd400', '#ff3b52', '#4fc3f7', '#111111'];
const COLOR_NAMES = ['White', 'Gold', 'Red', 'Blue', 'Black'];
const HOME = '#d0102b';
const HOME_GK = '#ffd400';
const AWAY = '#1d4ed8';
const AWAY_GK = '#16a34a';
const FONT = 'Arial, Helvetica, sans-serif';
const HOLD = 450;   // ms each step stays still while playing
const MOVE = 1200;  // ms to move from one step to the next

const uid = () => Math.random().toString(36).slice(2, 10);
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const LINEAR = ['pass', 'run', 'dribble', 'line'];

const TOOLS = [
  ['move', 'Move', 'Drag players, select and edit (V)'],
  ['pass', 'Pass', 'Solid arrow — pass or shot (P)'],
  ['run', 'Run', 'Dashed arrow — run without the ball (R)'],
  ['dribble', 'Dribble', 'Wavy arrow — carry the ball (D)'],
  ['line', 'Line', 'Plain line — marking, offside line (L)'],
  ['zone', 'Zone', 'Shaded area — space to attack or protect (Z)'],
  ['circle', 'Circle', 'Highlight a player or area (C)'],
  ['pen', 'Pen', 'Freehand drawing (F)'],
  ['text', 'Text', 'Write a note on the pitch (T)'],
];
const KEYS = { v: 'move', p: 'pass', r: 'run', d: 'dribble', l: 'line', z: 'zone', c: 'circle', f: 'pen', t: 'text' };

function ToolIcon({ kind }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const head = <path d="M15 5h4v4" {...s} />;
  const icons = {
    move: <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" {...s} />,
    pass: <><path d="M5 19L19 5" {...s} />{head}</>,
    run: <><path d="M5 19L19 5" {...s} strokeDasharray="3 3" />{head}</>,
    dribble: <><path d="M4 18c2-1 1-4 3-5s3 1 5-1 0-4 3-5 3 0 4-2" {...s} />{head}</>,
    line: <path d="M5 19L19 5" {...s} />,
    zone: <rect x="4" y="6" width="16" height="12" rx="1" {...s} fill="currentColor" fillOpacity=".25" strokeDasharray="3 2" />,
    circle: <ellipse cx="12" cy="12" rx="8" ry="6" {...s} />,
    pen: <path d="M4 17c3-6 5 2 8-3s4-6 8-7" {...s} />,
    text: <path d="M6 6h12M12 6v13" {...s} />,
  };
  return <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>{icons[kind]}</svg>;
}

/* ---------------- board helpers ---------------- */
const DEFAULT_NAME = 'New tactic';
const DRAFT_KEY = 'hopefc:tactics-draft';
function readDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    return d?.board?.frames?.length && d?.board?.tokens ? d : null;
  } catch { return null; }
}

function newBoard(name = DEFAULT_NAME) {
  return {
    name, matchId: '', notes: '', view: 'full', zones: false,
    tokens: [{ id: 'ball', type: 'ball', num: '', label: '', note: '', playerId: '', gk: false }],
    frames: [{ note: '', pos: { ball: { x: 52.5, y: 34 } }, drawings: [] }],
  };
}

/** Put a whole team on the pitch in a formation (replaces that side's players). */
function placeTeam(board, side, formation, starters, byId) {
  const slots = formationSlots(formation);
  const keep = board.tokens.filter((t) => t.type !== side);
  const fresh = slots.map((s, i) => {
    const p = side === 'home' ? byId[starters?.[i]] : null;
    return {
      id: uid(), type: side, playerId: p?.id || '', gk: s.role === 'GK', note: '',
      num: side === 'home' ? String(p?.number ?? i + 1) : String(i + 1),
      label: side === 'home' ? (p ? shirtName(p) : s.role) : '',
    };
  });
  const posFor = (s) => {
    const depth = 5 + ((s.y - 11.5) / (84 - 11.5)) * 42; // GK on our goal line … strikers near halfway
    const x = side === 'home' ? depth : W - depth;
    const y = side === 'home' ? (s.x / 100) * H : H - (s.x / 100) * H;
    return { x: r1(x), y: r1(y) };
  };
  return {
    ...board,
    tokens: [...keep, ...fresh],
    frames: board.frames.map((f) => {
      const pos = Object.fromEntries(Object.entries(f.pos).filter(([k]) => keep.some((t) => t.id === k)));
      fresh.forEach((t, i) => { pos[t.id] = posFor(slots[i]); });
      return { ...f, pos };
    }),
  };
}

/** Points along a (optionally bent) line, used for the wavy dribble arrow. */
function quadPoints(a, c, b, n = 48) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y });
  }
  return out;
}
function wavyPath(a, c, b) {
  const pts = quadPoints(a, c, b, 64);
  let len = 0;
  const out = pts.map((p, i) => {
    if (i) len += dist(p, pts[i - 1]);
    const q = pts[Math.min(i + 1, pts.length - 1)];
    const o = pts[Math.max(i - 1, 0)];
    const dx = q.x - o.x; const dy = q.y - o.y; const L = Math.hypot(dx, dy) || 1;
    return { p, len, nx: -dy / L, ny: dx / L };
  });
  const total = len;
  return out.map(({ p, len: l, nx, ny }, i) => {
    const amp = total - l < 2.2 ? 0 : 0.75 * Math.sin(l * 2.2); // straight at the end so the arrowhead points right
    return `${i ? 'L' : 'M'}${r1(p.x + nx * amp)} ${r1(p.y + ny * amp)}`;
  }).join(' ');
}

/* ---------------- the pitch (pure SVG — also used for PNG/PDF export) ---------------- */
function PitchMarkings({ zones }) {
  const line = { fill: 'none', stroke: 'rgba(255,255,255,.85)', strokeWidth: 0.3 };
  const d = Math.sqrt(9.15 ** 2 - 5.5 ** 2);
  return (
    <g>
      <rect x={-4} y={-4} width={113} height={76} fill="#1d6b34" />
      {Array.from({ length: 14 }, (_, i) => (
        <rect key={i} x={i * 7.5} y={0} width={7.5} height={H} fill={i % 2 ? '#22783b' : '#1f7238'} />
      ))}
      <rect x={0} y={0} width={W} height={H} {...line} />
      <line x1={52.5} y1={0} x2={52.5} y2={H} {...line} />
      <circle cx={52.5} cy={34} r={9.15} {...line} />
      <circle cx={52.5} cy={34} r={0.35} fill="#fff" />
      {[0, 1].map((side) => {
        const f = (x) => (side ? W - x : x);
        const sw = side ? 0 : 1;
        return (
          <g key={side}>
            <rect x={side ? W - 16.5 : 0} y={13.84} width={16.5} height={40.32} {...line} />
            <rect x={side ? W - 5.5 : 0} y={24.84} width={5.5} height={18.32} {...line} />
            <circle cx={f(11)} cy={34} r={0.3} fill="#fff" />
            <path d={`M${f(16.5)} ${34 - d} A 9.15 9.15 0 0 ${sw} ${f(16.5)} ${34 + d}`} {...line} />
            <rect x={side ? W : -2} y={30.34} width={2} height={7.32} {...line} fill="rgba(255,255,255,.18)" />
          </g>
        );
      })}
      {[[0, 0, 1], [W, 0, 0], [0, H, 0], [W, H, 1]].map(([x, y, s], i) => (
        <path key={i} d={`M${x + (x ? -1 : 1)} ${y} A 1 1 0 0 ${s} ${x} ${y + (y ? -1 : 1)}`} {...line} />
      ))}
      {zones && (
        <g stroke="rgba(255,255,255,.35)" strokeWidth={0.25} strokeDasharray="1 1">
          <line x1={35} y1={0} x2={35} y2={H} />
          <line x1={70} y1={0} x2={70} y2={H} />
          {[13.84, 24.84, 43.16, 54.16].map((y) => <line key={y} x1={0} y1={y} x2={W} y2={y} />)}
          {[['DEFENSIVE THIRD', 17.5], ['MIDDLE THIRD', 52.5], ['ATTACKING THIRD', 87.5]].map(([t, x]) => (
            <text key={t} x={x} y={-1.3} textAnchor="middle" fontSize={1.6} fill="rgba(255,255,255,.75)" stroke="none" fontFamily={FONT} fontWeight="700" letterSpacing=".2">{t}</text>
          ))}
        </g>
      )}
    </g>
  );
}

function Drawing({ d, selected, ui }) {
  const [a] = d.points;
  const b = d.points[d.points.length - 1];
  const c = d.c || mid(a, b);
  const ci = Math.max(0, COLORS.indexOf(d.color));
  const stroke = { stroke: d.color, strokeWidth: 0.45, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' };
  const curve = `M${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`;
  let shape; let hit = curve;
  if (d.kind === 'pass') shape = <path d={curve} {...stroke} markerEnd={`url(#ah${ci})`} />;
  else if (d.kind === 'run') shape = <path d={curve} {...stroke} strokeDasharray="1.3 1" markerEnd={`url(#ah${ci})`} />;
  else if (d.kind === 'dribble') shape = <path d={wavyPath(a, c, b)} {...stroke} markerEnd={`url(#ah${ci})`} />;
  else if (d.kind === 'line') shape = <path d={curve} {...stroke} />;
  else if (d.kind === 'zone') {
    const x = Math.min(a.x, b.x); const y = Math.min(a.y, b.y);
    shape = <rect x={x} y={y} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} rx={0.6} fill={d.color} fillOpacity={0.2} stroke={d.color} strokeWidth={0.3} strokeDasharray="1 0.7" />;
    hit = null;
  } else if (d.kind === 'circle') {
    const m = mid(a, b);
    shape = <ellipse cx={m.x} cy={m.y} rx={Math.abs(b.x - a.x) / 2} ry={Math.abs(b.y - a.y) / 2} fill={d.color} fillOpacity={0.12} stroke={d.color} strokeWidth={0.4} />;
    hit = null;
  } else if (d.kind === 'pen') {
    hit = `M${d.points.map((p) => `${p.x} ${p.y}`).join(' L')}`;
    shape = <path d={hit} {...stroke} />;
  } else if (d.kind === 'text') {
    shape = (
      <text x={a.x} y={a.y} fontSize={2.4} fontWeight="700" fontFamily={FONT} fill={d.color} stroke="rgba(0,0,0,.6)" strokeWidth={0.45} paintOrder="stroke" textAnchor="middle" dominantBaseline="middle">
        {d.text || 'Note'}
      </text>
    );
    hit = null;
  }
  const labelAt = LINEAR.includes(d.kind) ? { x: (a.x + 2 * c.x + b.x) / 4, y: (a.y + 2 * c.y + b.y) / 4 } : null;
  return (
    <g data-draw={ui ? d.id : undefined} style={ui ? { cursor: 'pointer' } : undefined}>
      {ui && hit && <path d={hit} stroke="transparent" strokeWidth={2.4} fill="none" />}
      {shape}
      {labelAt && d.text && (
        <g transform={`translate(${labelAt.x} ${labelAt.y})`}>
          <rect x={-(d.text.length * 0.62 + 1)} y={-1.45} width={d.text.length * 1.24 + 2} height={2.9} rx={1.45} fill="rgba(14,13,15,.82)" stroke={d.color} strokeWidth={0.2} />
          <text y={0.1} fontSize={1.7} fontWeight="700" fontFamily={FONT} fill="#fff" textAnchor="middle" dominantBaseline="middle">{d.text}</text>
        </g>
      )}
      {ui && selected && (
        <g data-ui="1">
          {d.kind !== 'text' && d.kind !== 'pen' && [['a', a], ['b', b]].map(([k, p]) => (
            <circle key={k} data-handle={`${d.id}:${k}`} cx={p.x} cy={p.y} r={0.95} fill="#fff" stroke="#0e0d0f" strokeWidth={0.25} style={{ cursor: 'grab' }} />
          ))}
          {LINEAR.includes(d.kind) && (
            <circle data-handle={`${d.id}:c`} cx={(a.x + 2 * c.x + b.x) / 4} cy={(a.y + 2 * c.y + b.y) / 4} r={0.85} fill="#ffd400" stroke="#0e0d0f" strokeWidth={0.25} style={{ cursor: 'grab' }}>
              <title>Drag to bend</title>
            </circle>
          )}
          {(d.kind === 'text' || d.kind === 'pen') && (
            <circle cx={a.x} cy={a.y - (d.kind === 'text' ? 2.4 : 0)} r={0.6} fill="#ffd400" />
          )}
        </g>
      )}
    </g>
  );
}

function Token({ t, p, selected, ui, ghost }) {
  if (!p) return null;
  const home = t.type === 'home';
  let body;
  if (t.type === 'ball') {
    body = (
      <g>
        <circle r={1.05} fill="#fff" stroke="#111" strokeWidth={0.18} />
        <path d="M0 -0.45 L0.43 -0.14 L0.27 0.37 L-0.27 0.37 L-0.43 -0.14 Z" fill="#111" />
      </g>
    );
  } else if (t.type === 'cone') {
    body = <path d="M0 -1.4 L1.15 1 L-1.15 1 Z" fill="#ff8a00" stroke="#7a3d00" strokeWidth={0.15} />;
  } else {
    const fill = home ? (t.gk ? HOME_GK : HOME) : (t.gk ? AWAY_GK : AWAY);
    const ink = home && t.gk ? '#0e0d0f' : '#fff';
    body = (
      <g>
        <circle r={2.25} fill={fill} stroke="#fff" strokeWidth={0.35} />
        <text y={0.05} fontSize={t.num.length > 1 ? 1.9 : 2.2} fontWeight="700" fontFamily={FONT} fill={ink} textAnchor="middle" dominantBaseline="central">{t.num}</text>
        {t.label && !ghost && (
          <text y={4.1} fontSize={1.55} fontWeight="700" fontFamily={FONT} fill="#fff" stroke="rgba(0,0,0,.65)" strokeWidth={0.45} paintOrder="stroke" textAnchor="middle">{t.label}</text>
        )}
        {t.note && !ghost && (
          <g transform="translate(1.85 -1.85)">
            <circle r={0.85} fill="#ffd400" stroke="#0e0d0f" strokeWidth={0.15} />
            <text fontSize={1.2} fontWeight="700" fontFamily={FONT} fill="#0e0d0f" textAnchor="middle" dominantBaseline="central">!</text>
          </g>
        )}
      </g>
    );
  }
  return (
    <g transform={`translate(${p.x} ${p.y})`} opacity={ghost ? 0.28 : 1}
      data-token={ui && !ghost ? t.id : undefined} style={ui && !ghost ? { cursor: 'grab' } : undefined}>
      {selected && <circle data-ui="1" r={t.type === 'ball' ? 1.9 : 3.2} fill="none" stroke="#ffd400" strokeWidth={0.35} strokeDasharray="1 0.6" />}
      {body}
      {ui && !ghost && <circle r={2.6} fill="transparent" />}
    </g>
  );
}

function PitchSvg({ board, fi, playT, sel, ui, svgRef, title }) {
  const vb = VIEWS[board.view] || VIEWS.full;
  const frames = board.frames;
  const last = frames.length - 1;
  const playing = playT != null;
  const posOf = (id) => {
    if (!playing) return frames[fi].pos[id];
    const i = Math.floor(playT); const j = Math.min(i + 1, last); const k = ease(playT - i);
    const a = frames[i].pos[id]; const b = frames[j].pos[id] || a;
    if (!a) return b;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  };
  const shownFrame = playing ? frames[Math.min(Math.floor(playT), last)] : frames[fi];
  const prev = !playing && fi > 0 ? frames[fi - 1] : null;
  // draw the ball last so it sits on top of a player's feet
  const tokens = [...board.tokens].sort((a, b) => (a.type === 'ball') - (b.type === 'ball'));
  return (
    <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" viewBox={vb.join(' ')} className="tb-svg" role="img" aria-label={title || board.name}>
      <defs>
        {COLORS.map((c, i) => (
          <marker key={c} id={`ah${i}`} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4.2" markerHeight="4.2" orient="auto-start-reverse" markerUnits="strokeWidth">
            <path d="M0 0 L10 5 L0 10 Z" fill={c} />
          </marker>
        ))}
      </defs>
      <PitchMarkings zones={board.zones} />
      {prev && board.tokens.map((t) => {
        const a = prev.pos[t.id]; const b = frames[fi].pos[t.id];
        if (!a || !b || dist(a, b) < 0.8) return null;
        return (
          <g key={`g-${t.id}`}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(255,255,255,.45)" strokeWidth={0.25} strokeDasharray="0.5 0.6" />
            <Token t={t} p={a} ghost />
          </g>
        );
      })}
      {shownFrame.drawings.map((d) => <Drawing key={d.id} d={d} ui={ui && !playing} selected={sel?.type === 'draw' && sel.id === d.id} />)}
      {tokens.map((t) => <Token key={t.id} t={t} p={posOf(t.id)} ui={ui && !playing} selected={!playing && sel?.type === 'token' && sel.id === t.id} />)}
      {title && (
        <g>
          <rect x={vb[0]} y={vb[1]} width={vb[2]} height={3.4} fill="rgba(14,13,15,.75)" />
          <text x={vb[0] + 1.4} y={vb[1] + 2.25} fontSize={1.7} fontWeight="700" fontFamily={FONT} fill="#fff">{title}</text>
        </g>
      )}
    </svg>
  );
}

/* ---------------- export ---------------- */
async function boardPng(board, fi, title, width = 1800) {
  const vb = VIEWS[board.view] || VIEWS.full;
  const xml = renderToStaticMarkup(<PitchSvg board={board} fi={fi} playT={null} title={title} />);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round((width * vb[3]) / vb[2]);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return { url: canvas.toDataURL('image/png'), w: canvas.width, h: canvas.height };
}

function download(url, name) {
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
const fileName = (s) => (s || 'tactic').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'tactic';

async function boardPdf(board, match, clubName) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const PW = 297; const M = 12;
  const header = (sub) => {
    doc.setFillColor(208, 16, 43); doc.rect(0, 0, PW, 16, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
    doc.text(`${clubName} · ${board.name}`, M, 10.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(sub, PW - M, 10.5, { align: 'right' });
    doc.setTextColor(14, 13, 15);
  };
  const sub = match ? `${match.home ? 'vs' : '@'} ${match.opponent} · ${fmtDate(match.date)}` : 'Tactics board';
  const wrap = (text, w) => doc.splitTextToSize(text, w);
  for (let i = 0; i < board.frames.length; i++) {
    if (i) doc.addPage();
    header(sub);
    const f = board.frames[i];
    const multi = board.frames.length > 1;
    const { url, w, h } = await boardPng(board, i, multi ? `STEP ${i + 1} OF ${board.frames.length}` : '');
    const maxW = 190; const maxH = 165;
    const s = Math.min(maxW / w, maxH / h);
    doc.addImage(url, 'PNG', M, 22, w * s, h * s);
    // right column: what this step is about + instructions
    const x = M + maxW + 8; const cw = PW - x - M;
    let y = 26;
    const block = (title, lines) => {
      if (!lines.length || y > 190) return;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(208, 16, 43);
      doc.text(title.toUpperCase(), x, y); y += 5;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(14, 13, 15);
      for (const l of lines) {
        const rows = wrap(l, cw);
        if (y + rows.length * 4.4 > 198) { doc.text('…', x, y); y = 999; return; }
        doc.text(rows, x, y); y += rows.length * 4.4 + 1.2;
      }
      y += 4;
    };
    if (multi) block(`Step ${i + 1}`, f.note ? [f.note] : []);
    if (i === 0) {
      block('Manager’s instructions', board.notes ? board.notes.split(/\n+/).filter(Boolean) : []);
      const pi = board.tokens.filter((t) => t.note && (t.type === 'home' || t.type === 'away'))
        .map((t) => `${t.type === 'away' ? 'Opp ' : ''}#${t.num}${t.label ? ` ${t.label}` : ''} — ${t.note}`);
      block('Player instructions', pi);
    }
  }
  doc.save(`${fileName(board.name)}.pdf`);
}

/* ---------------- page ---------------- */
export default function Tactics() {
  const { data } = useSite();
  const act = useAction();
  const toast = useToast();
  const players = data.players;
  const byId = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p])), [players]);

  const [list, setList] = useState(null);
  const [fullMatches, setFullMatches] = useState([]);
  // a new board starts with our best XI in a 4-3-3 so the manager can get going straight away
  const freshBoard = () => placeTeam(newBoard(), 'home', '4-3-3', autoFill({ ...emptyLineup(), formation: '4-3-3' }, players).starters, byId);
  // Unsaved work is kept in this browser, so a board survives closing the tab until the next session.
  const [draft] = useState(readDraft);
  const [board, setBoard] = useState(() => draft?.board || freshBoard());
  const [dirty, setDirty] = useState(!!draft);
  const [askSave, setAskSave] = useState(null); // { name, asNew } while the "Save tactic" dialog is open
  const [frameIdx, setFrameIdx] = useState(0);
  const [tool, setTool] = useState('move');
  const [color, setColor] = useState(COLORS[0]);
  const [sel, setSel] = useState(null);
  const [playT, setPlayT] = useState(null);
  const [busy, setBusy] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [setup, setSetup] = useState({ formation: '4-3-3', source: 'auto', oppFormation: '4-4-2', addPlayer: '' });

  const svgRef = useRef(null);
  const drag = useRef(null);
  const hist = useRef({ past: [], future: [] });
  const raf = useRef(0);
  const typed = useRef({ el: null, t: 0 });

  const fi = Math.min(frameIdx, board.frames.length - 1);
  const frame = board.frames[fi];

  useEffect(() => {
    api('/tactics').then(setList).catch(() => setList([]));
    api('/matches').then(setFullMatches).catch(() => setFullMatches(data.matches));
    return () => cancelAnimationFrame(raf.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ----- history ----- */
  const begin = () => {
    const h = hist.current;
    h.past.push(board);
    if (h.past.length > 80) h.past.shift();
    h.future = [];
    setDirty(true);
  };
  const change = (fn) => { begin(); setBoard(fn); };
  const undo = () => {
    const h = hist.current;
    if (!h.past.length) return;
    h.future.push(board);
    setBoard(h.past.pop()); setSel(null); setDirty(true);
  };
  const redo = () => {
    const h = hist.current;
    if (!h.future.length) return;
    h.past.push(board);
    setBoard(h.future.pop()); setSel(null); setDirty(true);
  };
  const upFrame = (fn) => setBoard((b) => ({ ...b, frames: b.frames.map((f, i) => (i === fi ? fn(f) : f)) }));
  const upDrawing = (id, fn) => upFrame((f) => ({ ...f, drawings: f.drawings.map((d) => (d.id === id ? fn(d) : d)) }));
  const upToken = (id, patch) => setBoard((b) => ({ ...b, tokens: b.tokens.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  /* ----- open / save ----- */
  const load = (b) => {
    stop();
    setBoard(structuredClone(b)); setFrameIdx(0); setSel(null); setDirty(false);
    hist.current = { past: [], future: [] };
  };
  const leaveOk = () => !dirty || window.confirm('You have unsaved changes on this board. Discard them?');
  const open = (id) => {
    if (!leaveOk()) return;
    if (!id) return load(freshBoard());
    const b = list.find((x) => x.id === id);
    if (b) load(b);
  };
  // A board that has never been saved (or still has the default name) asks for a name first.
  const save = () => {
    if (!board.id || !board.name.trim() || board.name === DEFAULT_NAME) setAskSave({ name: board.name === DEFAULT_NAME ? '' : board.name, asNew: false });
    else doSave(board.name, false);
  };
  const saveAs = () => setAskSave({ name: board.id ? `${board.name} (v2)` : (board.name === DEFAULT_NAME ? '' : board.name), asNew: true });
  const doSave = async (name, asNew) => {
    name = name.trim() || DEFAULT_NAME;
    setAskSave(null);
    setBusy(true);
    try {
      const body = { ...board, name };
      const saved = await act(() => (board.id && !asNew
        ? api(`/tactics/${board.id}`, { method: 'PUT', body })
        : api('/tactics', { method: 'POST', body })), `“${name}” saved`);
      setBoard((b) => ({ ...b, name, id: saved.id, updatedAt: saved.updatedAt }));
      setList((l) => [saved, ...(l || []).filter((x) => x.id !== saved.id)]);
      setDirty(false);
    } catch { /* toasted */ }
    setBusy(false);
  };
  const duplicate = () => {
    const { id, updatedAt, ...rest } = structuredClone(board); // eslint-disable-line no-unused-vars
    load({ ...rest, name: `${board.name} (copy)` });
    setDirty(true);
  };
  const remove = async () => {
    setAskDelete(false);
    if (!board.id) return load(freshBoard());
    try {
      await act(() => api(`/tactics/${board.id}`, { method: 'DELETE' }), 'Tactic deleted');
      setList((l) => l.filter((x) => x.id !== board.id));
      load(freshBoard());
    } catch { /* toasted */ }
  };

  /* ----- set-up ----- */
  const matchesWithLineup = fullMatches.filter((m) => m.lineup?.starters?.some(Boolean));
  const placeHome = () => {
    let formation = setup.formation; let starters;
    if (setup.source === 'auto') starters = autoFill({ ...emptyLineup(), formation }, players).starters;
    else if (setup.source !== 'blank') {
      const m = fullMatches.find((x) => x.id === setup.source);
      formation = m?.lineup?.formation || formation; starters = m?.lineup?.starters || [];
      setSetup((s) => ({ ...s, formation }));
    }
    change((b) => placeTeam(b, 'home', formation, starters, byId));
    setSel(null);
  };
  const placeAway = () => { change((b) => placeTeam(b, 'away', setup.oppFormation, null, byId)); setSel(null); };
  const addToken = (type, playerId) => {
    const p = byId[playerId];
    const used = board.tokens.filter((t) => t.type === type).map((t) => Number(t.num) || 0);
    const t = {
      id: type === 'ball' && !board.tokens.some((x) => x.id === 'ball') ? 'ball' : uid(), type, playerId: p?.id || '', note: '',
      gk: p?.position === 'Goalkeeper', num: type === 'home' || type === 'away' ? String(p?.number ?? Math.max(0, ...used) + 1) : '',
      label: p ? shirtName(p) : '',
    };
    const at = { x: type === 'away' ? 62 : type === 'home' ? 43 : 52.5, y: 34 + (Math.random() * 10 - 5) };
    if (board.view === 'half' && at.x < 50) at.x = 60;
    change((b) => ({ ...b, tokens: [...b.tokens, t], frames: b.frames.map((f) => ({ ...f, pos: { ...f.pos, [t.id]: { x: r1(at.x), y: r1(at.y) } } })) }));
    setSel({ type: 'token', id: t.id }); setTool('move');
  };
  const clearDrawings = () => { change((b) => ({ ...b, frames: b.frames.map((f, i) => (i === fi ? { ...f, drawings: [] } : f)) })); setSel(null); };
  const clearAll = () => { change((b) => ({ ...newBoard(b.name), id: b.id, matchId: b.matchId, notes: b.notes, view: b.view, zones: b.zones })); setFrameIdx(0); setSel(null); };

  /* ----- steps ----- */
  const addStep = () => {
    change((b) => {
      const frames = [...b.frames];
      frames.splice(fi + 1, 0, { note: '', pos: structuredClone(b.frames[fi].pos), drawings: [] });
      return { ...b, frames };
    });
    setFrameIdx(fi + 1); setSel(null);
  };
  const removeStep = () => {
    if (board.frames.length < 2) return;
    change((b) => ({ ...b, frames: b.frames.filter((_, i) => i !== fi) }));
    setFrameIdx(Math.max(0, fi - 1)); setSel(null);
  };
  function stop() { cancelAnimationFrame(raf.current); setPlayT(null); }
  const play = () => {
    if (playT != null) return stop();
    const n = board.frames.length;
    if (n < 2) { toast('Add a second step first — move the players, then press Play.', 'err'); return; }
    setSel(null);
    const seg = HOLD + MOVE;
    const total = (n - 1) * seg + 700;
    let t0 = null;
    const tick = (ts) => {
      if (t0 == null) t0 = ts;
      const el = ts - t0;
      if (el >= total) { setPlayT(null); setFrameIdx(n - 1); return; }
      const i = Math.floor(el / seg);
      if (i >= n - 1) setPlayT(n - 1);
      else { const local = el - i * seg; setPlayT(i + (local < HOLD ? 0 : (local - HOLD) / MOVE)); }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  /* ----- pointer handling on the pitch ----- */
  const toPt = (e) => {
    const svg = svgRef.current;
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const m = p.matrixTransform(svg.getScreenCTM().inverse());
    return { x: r1(clamp(m.x, -3, W + 3)), y: r1(clamp(m.y, -3, H + 3)) };
  };
  const onDown = (e) => {
    if (playT != null || (e.button !== undefined && e.button !== 0)) return;
    const p = toPt(e);
    const el = e.target;
    const handle = el.closest('[data-handle]')?.getAttribute('data-handle');
    const tokenId = el.closest('[data-token]')?.getAttribute('data-token');
    const drawId = el.closest('[data-draw]')?.getAttribute('data-draw');
    svgRef.current.setPointerCapture?.(e.pointerId);
    if (handle) {
      const [id, which] = handle.split(':');
      begin(); drag.current = { kind: 'handle', id, which };
      return;
    }
    if (tool === 'move') {
      if (tokenId) {
        const tp = frame.pos[tokenId];
        begin(); setSel({ type: 'token', id: tokenId });
        drag.current = { kind: 'token', id: tokenId, off: { x: p.x - tp.x, y: p.y - tp.y } };
      } else if (drawId) {
        const d = frame.drawings.find((x) => x.id === drawId);
        begin(); setSel({ type: 'draw', id: drawId });
        drag.current = { kind: 'shift', id: drawId, start: p, orig: structuredClone(d) };
      } else setSel(null);
      return;
    }
    begin();
    const d = { id: uid(), kind: tool, color, points: tool === 'pen' || tool === 'text' ? [p] : [p, p], c: null, text: tool === 'text' ? 'Note' : '' };
    upFrame((f) => ({ ...f, drawings: [...f.drawings, d] }));
    if (tool === 'text') { setSel({ type: 'draw', id: d.id }); drag.current = null; setTool('move'); return; }
    drag.current = { kind: 'new', id: d.id };
  };
  const onMove = (e) => {
    const g = drag.current;
    if (!g) return;
    const p = toPt(e);
    if (g.kind === 'token') {
      setBoard((b) => ({ ...b, frames: b.frames.map((f, i) => (i === fi ? { ...f, pos: { ...f.pos, [g.id]: { x: r1(p.x - g.off.x), y: r1(p.y - g.off.y) } } } : f)) }));
    } else if (g.kind === 'new') {
      upDrawing(g.id, (d) => {
        if (d.kind === 'pen') {
          const lastP = d.points[d.points.length - 1];
          return dist(lastP, p) < 0.5 ? d : { ...d, points: [...d.points, p] };
        }
        return { ...d, points: [d.points[0], p] };
      });
    } else if (g.kind === 'handle') {
      upDrawing(g.id, (d) => {
        if (g.which === 'a') return { ...d, points: [p, ...d.points.slice(1)] };
        if (g.which === 'b') return { ...d, points: [...d.points.slice(0, -1), p] };
        // the yellow handle sits halfway along the curve, so the control point is 2·handle − midpoint
        const a = d.points[0]; const b = d.points[d.points.length - 1]; const m = mid(a, b);
        return { ...d, c: { x: r1(2 * p.x - m.x), y: r1(2 * p.y - m.y) } };
      });
    } else if (g.kind === 'shift') {
      const dx = p.x - g.start.x; const dy = p.y - g.start.y;
      const sh = (q) => ({ x: r1(q.x + dx), y: r1(q.y + dy) });
      upDrawing(g.id, () => ({ ...g.orig, points: g.orig.points.map(sh), c: g.orig.c ? sh(g.orig.c) : null }));
    }
  };
  const onUp = () => {
    const g = drag.current;
    drag.current = null;
    if (g?.kind === 'new') {
      const d = frame.drawings.find((x) => x.id === g.id);
      const tiny = d && (d.kind === 'pen' ? d.points.length < 3 : dist(d.points[0], d.points[d.points.length - 1]) < 1.2);
      if (tiny) setBoard(hist.current.past.pop());
    }
  };

  const deleteSelected = () => {
    if (!sel) return;
    if (sel.type === 'draw') change((b) => ({ ...b, frames: b.frames.map((f, i) => (i === fi ? { ...f, drawings: f.drawings.filter((d) => d.id !== sel.id) } : f)) }));
    else change((b) => ({ ...b, tokens: b.tokens.filter((t) => t.id !== sel.id), frames: b.frames.map((f) => { const pos = { ...f.pos }; delete pos[sel.id]; return { ...f, pos }; }) }));
    setSel(null);
  };

  // keyboard shortcuts
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
      if (mod || e.altKey) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); deleteSelected(); return; }
      if (e.key === 'Escape') { setSel(null); setTool('move'); return; }
      if (e.key === ' ') { e.preventDefault(); play(); return; }
      const t = KEYS[e.key.toLowerCase()];
      if (t) setTool(t);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  // keep a copy of unsaved work in this browser; clear it once the board is saved
  useEffect(() => {
    try {
      if (dirty) localStorage.setItem(DRAFT_KEY, JSON.stringify({ board, at: Date.now() }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch { /* storage unavailable */ }
  }, [board, dirty]);
  useEffect(() => {
    if (draft) toast(`Welcome back — your unsaved board “${draft.board.name}” was restored. Press Save to keep it.`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // warn before closing the tab with unsaved work
  useEffect(() => {
    if (!dirty) return undefined;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  /* ----- export ----- */
  const match = fullMatches.find((m) => m.id === board.matchId);
  const exportPng = async () => {
    try {
      const title = `${data.content.shortName} · ${board.name}${board.frames.length > 1 ? ` · Step ${fi + 1}` : ''}`;
      const { url } = await boardPng(board, fi, title);
      download(url, `${fileName(board.name)}${board.frames.length > 1 ? `-step-${fi + 1}` : ''}.png`);
    } catch (e) { toast(`Could not create the image (${e.message})`, 'err'); }
  };
  const exportPdf = async () => {
    setBusy(true);
    try { await boardPdf(board, match, data.content.shortName); } catch (e) { toast(`Could not create the PDF (${e.message})`, 'err'); }
    setBusy(false);
  };

  /* ----- inspector ----- */
  const selToken = sel?.type === 'token' ? board.tokens.find((t) => t.id === sel.id) : null;
  const selDraw = sel?.type === 'draw' ? frame.drawings.find((d) => d.id === sel.id) : null;
  // group a burst of typing in one field into a single undo step
  const typing = (el, fn) => {
    const now = Date.now();
    if (typed.current.el !== el || now - typed.current.t > 1500) begin();
    typed.current = { el, t: now };
    fn();
  };
  const usedPlayers = new Set(board.tokens.filter((t) => t.type === 'home').map((t) => t.playerId).filter(Boolean));
  const upcoming = [...fullMatches].filter((m) => m.status !== 'finished').sort((a, b) => new Date(a.date) - new Date(b.date));
  const others = [...fullMatches].filter((m) => m.status === 'finished').sort((a, b) => new Date(b.date) - new Date(a.date));

  const playing = playT != null;
  const sortedList = [...(list || [])].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

  return (
    <div className="tb">
      <PageHead title="Tactics Board" sub="Set up the team, draw passes and runs, add steps and press Play to show players exactly what you want.">
        <select className="input input--sm tb-open" value={board.id || ''} onChange={(e) => open(e.target.value)} aria-label="Open a saved tactic">
          <option value="">{board.id ? '+ New tactic' : list?.length ? 'Saved tactics…' : 'No saved tactics yet'}</option>
          {sortedList.map((b) => <option key={b.id} value={b.id}>{b.name}{b.updatedAt ? ` · ${fmtDate(b.updatedAt)}` : ''}</option>)}
        </select>
        <button className="btn btn--sm btn--ghost" onClick={() => open('')}>New</button>
        <button className="btn btn--sm btn--ghost" onClick={duplicate}>Duplicate</button>
        <button className="btn btn--sm btn--ghost" onClick={() => setAskDelete(true)}>Delete</button>
        <button className="btn btn--sm btn--ghost" onClick={saveAs} disabled={busy} title="Save a copy under a new name">Save as…</button>
        <button className="btn btn--primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : dirty || !board.id ? 'Save tactic' : 'Saved ✓'}</button>
      </PageHead>

      <div className="tb-grid">
        <section className="tb-main">
          <div className="tb-bar">
            <div className="tb-tools" role="toolbar" aria-label="Drawing tools">
              {TOOLS.map(([k, label, tip]) => (
                <button key={k} className={`tb-tool ${tool === k ? 'is-on' : ''}`} onClick={() => setTool(k)} title={tip} aria-pressed={tool === k}>
                  <ToolIcon kind={k} /><span>{label}</span>
                </button>
              ))}
            </div>
            <div className="tb-bar__right">
              <div className="tb-colors" aria-label="Colour">
                {COLORS.map((c, i) => (
                  <button key={c} className={`tb-color ${color === c ? 'is-on' : ''}`} style={{ '--c': c }} title={COLOR_NAMES[i]}
                    onClick={() => { setColor(c); if (selDraw) { begin(); upDrawing(selDraw.id, (d) => ({ ...d, color: c })); } }} />
                ))}
              </div>
              <button className="icon-btn" onClick={undo} disabled={!hist.current.past.length} title="Undo (Ctrl+Z)">↶</button>
              <button className="icon-btn" onClick={redo} disabled={!hist.current.future.length} title="Redo (Ctrl+Y)">↷</button>
            </div>
          </div>

          <div className={`tb-pitch ${tool !== 'move' ? 'is-drawing' : ''} ${playing ? 'is-playing' : ''}`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <PitchSvg board={board} fi={fi} playT={playT} sel={sel} ui svgRef={svgRef} />
            {playing && <div className="tb-playing">▶ Step {Math.min(board.frames.length, Math.floor(playT) + 1)} / {board.frames.length}</div>}
          </div>

          <div className="tb-steps">
            <button className={`btn btn--sm ${playing ? 'btn--live' : 'btn--primary'}`} onClick={play} title="Play the steps (Space)">
              {playing ? '■ Stop' : '▶ Play'}
            </button>
            <div className="tb-steps__list">
              {board.frames.map((f, i) => (
                <button key={i} className={`tb-step ${i === fi && !playing ? 'is-on' : ''}`} onClick={() => { stop(); setFrameIdx(i); setSel(null); }}>
                  Step {i + 1}{f.drawings.length ? <small>{f.drawings.length}</small> : null}
                </button>
              ))}
              <button className="tb-step tb-step--add" onClick={addStep} disabled={board.frames.length >= 20} title="Copy this step so you can move players to their next positions">+ Add step</button>
            </div>
            {board.frames.length > 1 && <button className="btn btn--sm btn--ghost" onClick={removeStep}>Remove step</button>}
          </div>
          <input className="input tb-stepnote" placeholder={`What happens in step ${fi + 1}? e.g. “Full-back overlaps, winger cuts inside and shoots”`}
            value={frame.note} maxLength={400}
            onChange={(e) => { const v = e.target.value; typing(e.target, () => upFrame((f) => ({ ...f, note: v }))); }} />
          <p className="muted small tb-help">
            <b>Move</b> drags players and selects arrows. With a drawing tool, press on the pitch and drag. Select an arrow to bend it with the yellow dot or add a label.
            {fi > 0 && ' Faded shirts show where players were in the step before.'} Shortcuts: V P R D L Z C F T · Delete · Ctrl+Z · Space to play.
          </p>
        </section>

        <aside className="tb-side">
          {(selToken || selDraw) && (
            <div className="panel tb-insp">
              <div className="panel__head">
                <h3>{selToken ? (selToken.type === 'home' ? 'Our player' : selToken.type === 'away' ? 'Opponent' : selToken.type === 'ball' ? 'Ball' : 'Cone')
                  : TOOLS.find(([k]) => k === selDraw.kind)?.[1]}</h3>
                <button className="icon-btn" onClick={() => setSel(null)} aria-label="Close">×</button>
              </div>
              {selToken?.type === 'home' && (
                <label className="field">
                  <span className="field__label">Player</span>
                  <select className="input input--sm" value={selToken.playerId}
                    onChange={(e) => { const p = byId[e.target.value]; begin(); upToken(selToken.id, p ? { playerId: p.id, num: String(p.number), label: shirtName(p), gk: p.position === 'Goalkeeper' } : { playerId: '' }); }}>
                    <option value="">— Not linked —</option>
                    {[...players].sort((a, b) => a.number - b.number).map((p) => (
                      <option key={p.id} value={p.id} disabled={usedPlayers.has(p.id) && p.id !== selToken.playerId}>{p.number}. {p.firstName} {p.lastName}</option>
                    ))}
                  </select>
                </label>
              )}
              {selToken && (selToken.type === 'home' || selToken.type === 'away') && (
                <>
                  <div className="form-grid tb-row">
                    <label className="field"><span className="field__label">Number</span>
                      <input className="input input--sm" value={selToken.num} maxLength={3} onChange={(e) => { const v = e.target.value; typing(e.target, () => upToken(selToken.id, { num: v })); }} /></label>
                    <label className="field"><span className="field__label">Name on pitch</span>
                      <input className="input input--sm" value={selToken.label} maxLength={40} onChange={(e) => { const v = e.target.value; typing(e.target, () => upToken(selToken.id, { label: v })); }} /></label>
                  </div>
                  <label className="check tb-check"><input type="checkbox" checked={selToken.gk} onChange={(e) => { begin(); upToken(selToken.id, { gk: e.target.checked }); }} /> Goalkeeper colours</label>
                  <label className="field">
                    <span className="field__label">Instruction for this player</span>
                    <textarea className="input" rows={3} maxLength={600} placeholder={selToken.type === 'home' ? 'e.g. Stay wide, overlap when our 7 cuts inside. Track back on their 11.' : 'e.g. Their danger player — strong left foot. Show her onto her right.'}
                      value={selToken.note} onChange={(e) => { const v = e.target.value; typing(e.target, () => upToken(selToken.id, { note: v })); }} />
                    <small className="field__hint">Shown as a yellow “!” on the shirt and listed in the PDF.</small>
                  </label>
                </>
              )}
              {selDraw && selDraw.kind !== 'zone' && selDraw.kind !== 'circle' && selDraw.kind !== 'pen' && (
                <label className="field">
                  <span className="field__label">{selDraw.kind === 'text' ? 'Text' : 'Label on the arrow (optional)'}</span>
                  <input className="input input--sm" autoFocus={selDraw.kind === 'text'} maxLength={selDraw.kind === 'text' ? 120 : 24}
                    placeholder={selDraw.kind === 'text' ? 'Note' : 'e.g. 1, 2, overlap, switch play'}
                    value={selDraw.text} onChange={(e) => { const v = e.target.value; typing(e.target, () => upDrawing(selDraw.id, (d) => ({ ...d, text: v }))); }} />
                </label>
              )}
              {selDraw && LINEAR.includes(selDraw.kind) && (
                <div className="tb-kinds">
                  {LINEAR.map((k) => (
                    <button key={k} className={`tb-tool tb-tool--sm ${selDraw.kind === k ? 'is-on' : ''}`} title={`Change to ${k}`}
                      onClick={() => { begin(); upDrawing(selDraw.id, (d) => ({ ...d, kind: k })); }}><ToolIcon kind={k} /></button>
                  ))}
                  {selDraw.c && <button className="btn btn--sm btn--ghost" onClick={() => { begin(); upDrawing(selDraw.id, (d) => ({ ...d, c: null })); }}>Straighten</button>}
                </div>
              )}
              {selDraw && (
                <div className="tb-colors tb-colors--insp">
                  {COLORS.map((c, i) => (
                    <button key={c} className={`tb-color ${selDraw.color === c ? 'is-on' : ''}`} style={{ '--c': c }} title={COLOR_NAMES[i]}
                      onClick={() => { begin(); upDrawing(selDraw.id, (d) => ({ ...d, color: c })); }} />
                  ))}
                </div>
              )}
              <button className="btn btn--sm btn--ghost btn--block tb-del" onClick={deleteSelected}>Remove from pitch</button>
            </div>
          )}

          <div className="panel">
            <h3>Board</h3>
            <label className="field">
              <span className="field__label">Name</span>
              <input className="input input--sm" value={board.name} maxLength={80} onChange={(e) => { const v = e.target.value; typing(e.target, () => setBoard((b) => ({ ...b, name: v }))); }} />
            </label>
            <label className="field tb-mt">
              <span className="field__label">For match (optional)</span>
              <select className="input input--sm" value={board.matchId} onChange={(e) => { begin(); setBoard((b) => ({ ...b, matchId: e.target.value })); }}>
                <option value="">— General / training —</option>
                {upcoming.length > 0 && <optgroup label="Upcoming">{upcoming.map((m) => <option key={m.id} value={m.id}>{m.home ? 'vs' : '@'} {m.opponent} · {fmtDate(m.date)}</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="Played">{others.map((m) => <option key={m.id} value={m.id}>{m.home ? 'vs' : '@'} {m.opponent} · {fmtDate(m.date)}</option>)}</optgroup>}
              </select>
            </label>
            <div className="tb-seg tb-mt">
              <button className={board.view === 'full' ? 'is-on' : ''} onClick={() => { begin(); setBoard((b) => ({ ...b, view: 'full' })); }}>Full pitch</button>
              <button className={board.view === 'half' ? 'is-on' : ''} onClick={() => { begin(); setBoard((b) => ({ ...b, view: 'half' })); }}>Attacking half</button>
            </div>
            <label className="check tb-check"><input type="checkbox" checked={board.zones} onChange={(e) => { begin(); setBoard((b) => ({ ...b, zones: e.target.checked })); }} /> Show thirds &amp; channels</label>
            <label className="field tb-mt">
              <span className="field__label">Manager’s instructions to the team</span>
              <textarea className="input" rows={5} placeholder={'e.g.\nPress high when their keeper has the ball.\nWin it back within 5 seconds.\nSwitch play quickly to the weak side.'}
                value={board.notes} onChange={(e) => { const v = e.target.value; typing(e.target, () => setBoard((b) => ({ ...b, notes: v }))); }} />
            </label>
          </div>

          <div className="panel">
            <h3>Set up the pitch</h3>
            <div className="form-grid tb-row">
              <label className="field"><span className="field__label">Our formation</span>
                <select className="input input--sm" value={setup.formation} onChange={(e) => setSetup({ ...setup, formation: e.target.value })}>
                  {FORMATION_NAMES.map((f) => <option key={f}>{f}</option>)}
                </select></label>
              <label className="field"><span className="field__label">Players</span>
                <select className="input input--sm" value={setup.source} onChange={(e) => setSetup({ ...setup, source: e.target.value })}>
                  <option value="auto">Best XI (auto)</option>
                  <option value="blank">Numbers only</option>
                  {matchesWithLineup.map((m) => <option key={m.id} value={m.id}>Lineup {m.home ? 'vs' : '@'} {m.opponent}</option>)}
                </select></label>
            </div>
            <button className="btn btn--sm btn--primary btn--block tb-mt" onClick={placeHome}>Place Hope XI</button>
            <div className="form-grid tb-row tb-mt">
              <label className="field"><span className="field__label">Opponent shape</span>
                <select className="input input--sm" value={setup.oppFormation} onChange={(e) => setSetup({ ...setup, oppFormation: e.target.value })}>
                  {FORMATION_NAMES.map((f) => <option key={f}>{f}</option>)}
                </select></label>
              <button className="btn btn--sm btn--ghost tb-self-end" onClick={placeAway}>Place opponents</button>
            </div>
            <h4>Add to the pitch</h4>
            <div className="tb-add">
              <select className="input input--sm" value="" onChange={(e) => addToken('home', e.target.value)} aria-label="Add one of our players">
                <option value="">+ Our player…</option>
                {[...players].sort((a, b) => a.number - b.number).map((p) => (
                  <option key={p.id} value={p.id} disabled={usedPlayers.has(p.id)}>{p.number}. {p.firstName} {p.lastName}</option>
                ))}
              </select>
              <div className="tb-add__row">
                <button className="tb-chip" onClick={() => addToken('away')}><i style={{ background: AWAY }} /> Opponent</button>
                <button className="tb-chip" onClick={() => addToken('ball')}><i className="tb-chip__ball" /> Ball</button>
                <button className="tb-chip" onClick={() => addToken('cone')}><i className="tb-chip__cone" /> Cone</button>
              </div>
            </div>
            <div className="tb-add__row tb-mt">
              <button className="btn btn--sm btn--ghost" onClick={clearDrawings} disabled={!frame.drawings.length}>Clear drawings</button>
              <button className="btn btn--sm btn--ghost" onClick={clearAll}>Clear board</button>
            </div>
          </div>

          <div className="panel">
            <h3>Share with the players</h3>
            <p className="muted small tb-nomt">Download the board and send it to the team group.</p>
            <div className="tb-add__row tb-mt">
              <button className="btn btn--sm btn--ghost" onClick={exportPng}>Image (PNG)</button>
              <button className="btn btn--sm btn--ghost" onClick={exportPdf} disabled={busy}>Team sheet (PDF)</button>
            </div>
            <p className="muted small">The PDF has one page per step, with your instructions next to the pitch.</p>
          </div>
        </aside>
      </div>

      {askSave && (
        <Modal title={askSave.asNew ? 'Save as a new tactic' : 'Save tactic'} onClose={() => setAskSave(null)}>
          <form onSubmit={(e) => { e.preventDefault(); doSave(askSave.name, askSave.asNew); }}>
            <label className="field">
              <span className="field__label">Give this tactic a name</span>
              <input className="input" autoFocus value={askSave.name} maxLength={80} placeholder="e.g. Professor – 4-3-3 high press"
                onChange={(e) => setAskSave((a) => ({ ...a, name: e.target.value }))} />
            </label>
            <p className="muted small">Open it again any time from <b>Saved tactics</b> at the top of this page — on any computer or phone you log in on.</p>
            <div className="row-end" style={{ marginTop: 18 }}>
              <button type="button" className="btn btn--ghost" onClick={() => setAskSave(null)}>Cancel</button>
              <button type="submit" className="btn btn--primary" disabled={!askSave.name.trim()}>Save</button>
            </div>
          </form>
        </Modal>
      )}

      {askDelete && (
        <Confirm text={board.id ? `Delete “${board.name}”? This can’t be undone.` : 'Clear this unsaved board?'} onYes={remove} onNo={() => setAskDelete(false)} />
      )}
    </div>
  );
}
