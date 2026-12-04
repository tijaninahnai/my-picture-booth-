// Canvas renderer for the strip. Pure drawing: no React, no network.
export const SIDES = ['left', 'right'];
export const other = (s) => (s === 'left' ? 'right' : 'left');
const CW = 480, CH = 360, E = 64, G = 28, GAP = 18, HEAD = 140, FOOT = 80, T = Math.PI * 2;

export function geometry(layout, mine, rows) {
  const sides = layout === 'both' ? SIDES : [mine];
  const n = sides.length;
  const W = n * CW + (n - 1) * G + 2 * E;
  const H = HEAD + rows * CH + (rows - 1) * GAP + FOOT;
  const cells = [];
  sides.forEach((side, ci) => {
    for (let r = 0; r < rows; r++) {
      cells.push({ side, idx: r, x: E + ci * (CW + G), y: HEAD + r * (CH + GAP), w: CW, h: CH });
    }
  });
  return { W, H, cells };
}

export function loadImg(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = src;
  });
}

// Crop the live video to 4:3, mirror it, and draw it at w×h.
export function grab(video, w, h) {
  const iw = video.videoWidth, ih = video.videoHeight;
  if (!iw) return null;
  let sw = iw, sh = iw * 0.75;
  if (sh > ih) { sh = ih; sw = ih / 0.75; }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.translate(w, 0);
  g.scale(-1, 1);
  g.drawImage(video, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, w, h);
  return c;
}

const sat = (s) => [
  0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
  0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
  0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
];
const FILTERS = {
  bw: { m: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722], c: 1.12 },
  sepia: { m: [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131], c: 1.02 },
  pop: { m: sat(1.7), c: 1.18 },
};

function tint(src, f) {
  const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
  const o = document.createElement('canvas');
  o.width = w; o.height = h;
  const c = o.getContext('2d');
  c.drawImage(src, 0, 0, w, h);
  const d = c.getImageData(0, 0, w, h), p = d.data, m = f.m;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], g = p[i + 1], b = p[i + 2];
    for (let k = 0; k < 3; k++) p[i + k] = (m[k * 3] * r + m[k * 3 + 1] * g + m[k * 3 + 2] * b - 128) * f.c + 128;
  }
  c.putImageData(d, 0, 0);
  return o;
}

const tinted = new WeakMap();
function filtered(src, name) {
  if (name === 'none' || !FILTERS[name]) return src;
  let m = tinted.get(src);
  if (!m) { m = {}; tinted.set(src, m); }
  if (!m[name]) m[name] = tint(src, FILTERS[name]);
  return m[name];
}

const PROP = {
  hat(ctx, s) {
    ctx.fillStyle = '#0d0c0b';
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.62, s * 0.16, 0, 0, T); ctx.fill();
    ctx.fillRect(-s * 0.36, -s * 0.95, s * 0.72, s * 0.95);
    ctx.fillStyle = '#c9a25e';
    ctx.fillRect(-s * 0.36, -s * 0.3, s * 0.72, s * 0.1);
  },
  monocle(ctx, s) {
    ctx.strokeStyle = '#c9a25e'; ctx.lineWidth = s * 0.07;
    ctx.fillStyle = 'rgba(190,225,255,.16)';
    ctx.beginPath(); ctx.arc(0, 0, s * 0.36, 0, T); ctx.fill(); ctx.stroke();
    ctx.lineWidth = s * 0.03;
    ctx.beginPath(); ctx.moveTo(s * 0.36, s * 0.22); ctx.quadraticCurveTo(s * 0.7, s * 0.6, s * 0.35, s * 1.2); ctx.stroke();
  },
  googly(ctx, s, seed = 0) {
    for (const k of [0, 1]) {
      const x = (k ? 1 : -1) * s * 0.34;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = s * 0.04;
      ctx.beginPath(); ctx.arc(x, 0, s * 0.32, 0, T); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(x + Math.cos(seed + k * 2) * s * 0.14, Math.sin(seed + k * 2) * s * 0.14, s * 0.13, 0, T); ctx.fill();
    }
  },
  mustache(ctx, s) {
    ctx.fillStyle = '#16110e';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-s * 0.28, -s * 0.26, -s * 0.62, -s * 0.06);
    ctx.quadraticCurveTo(-s * 0.32, s * 0.16, 0, s * 0.06);
    ctx.quadraticCurveTo(s * 0.32, s * 0.16, s * 0.62, -s * 0.06);
    ctx.quadraticCurveTo(s * 0.28, -s * 0.26, 0, 0);
    ctx.fill();
  },
};

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

let grainCanvas = null;
function grainPattern(ctx) {
  if (!grainCanvas) {
    grainCanvas = document.createElement('canvas');
    grainCanvas.width = grainCanvas.height = 128;
    const g = grainCanvas.getContext('2d');
    const d = g.createImageData(128, 128);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = Math.random() * 255;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
      d.data[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
  }
  return ctx.createPattern(grainCanvas, 'repeat');
}

// m: { mine, layout, rows, filter, images{'side-idx':img}, live{side:img}, view{mine,remote}, props{mine,remote}, sel }
export function drawStrip(canvas, m) {
  const { W, H, cells } = geometry(m.layout, m.mine, m.rows);
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#120d0a'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#070504'; ctx.fillRect(0, 0, E, H); ctx.fillRect(W - E, 0, E, H);
  ctx.fillStyle = '#0b0908';
  for (let y = 22; y < H - 40; y += 62) for (const x of [(E - 28) / 2, W - E + (E - 28) / 2]) { rr(ctx, x, y, 28, 38, 6); ctx.fill(); }

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#c9a25e'; ctx.font = '700 76px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('PICTURETIME', W / 2, 52);
  ctx.fillStyle = '#8e7f6f'; ctx.font = '500 20px "DM Sans", sans-serif';
  ctx.fillText(m.layout === 'both' ? 'LEFT  &  RIGHT' : m.mine.toUpperCase(), W / 2, 100);
  ctx.fillStyle = 'rgba(201,162,94,.4)'; ctx.fillRect(E + 10, 124, W - 2 * E - 20, 2);

  for (const c of cells) {
    const mine = c.side === m.mine;
    const v = mine ? m.view.mine : m.view.remote;
    const img = m.images[`${c.side}-${c.idx}`];
    const t = v.tg === c.idx;
    const lv = v.camOn && t ? m.live[c.side] : null;
    ctx.fillStyle = '#0a0706'; ctx.fillRect(c.x, c.y, c.w, c.h);
    if (img) ctx.drawImage(filtered(img, m.filter), c.x, c.y, c.w, c.h);
    else if (lv) ctx.drawImage(filtered(lv, m.filter), c.x, c.y, c.w, c.h);
    else {
      ctx.fillStyle = '#4a3d33'; ctx.font = '500 22px "DM Sans", sans-serif';
      ctx.fillText(`${c.side.toUpperCase()} · ${c.idx + 1}`, c.x + c.w / 2, c.y + c.h / 2);
    }
    ctx.lineWidth = t ? 8 : 2;
    ctx.strokeStyle = t ? (mine ? '#e8006f' : '#c9a25e') : 'rgba(201,162,94,.55)';
    ctx.setLineDash(t && !mine ? [14, 10] : []);
    ctx.strokeRect(c.x + (t ? 4 : 1), c.y + (t ? 4 : 1), c.w - (t ? 8 : 2), c.h - (t ? 8 : 2));
  }
  ctx.setLineDash([]);

  for (const side of new Set(cells.map((c) => c.side))) {
    const list = side === m.mine ? m.props.mine : m.props.remote;
    list.forEach((pr, i) => {
      if (pr.idx >= m.rows) return;
      const c = cells.find((x) => x.side === side && x.idx === pr.idx);
      if (!c) return;
      const s = c.h * 0.34 * (pr.s || 1), x = c.x + pr.x * c.w, y = c.y + pr.y * c.h;
      ctx.save();
      ctx.beginPath(); ctx.rect(c.x, c.y, c.w, c.h); ctx.clip();
      ctx.translate(x, y);
      if (PROP[pr.type]) PROP[pr.type](ctx, s, pr.seed);
      ctx.restore();
      if (side === m.mine && i === m.sel) {
        ctx.save();
        ctx.setLineDash([10, 8]); ctx.strokeStyle = '#e8006f'; ctx.lineWidth = 3;
        ctx.strokeRect(x - s * 0.9, y - s * 1.05, s * 1.8, s * 2.1);
        ctx.restore();
      }
    });
  }

  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.6)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.07; ctx.fillStyle = grainPattern(ctx); ctx.fillRect(0, 0, W, H); ctx.restore();
  ctx.fillStyle = '#c9a25e'; ctx.font = 'italic 500 44px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('The End', W / 2, H - FOOT / 2);
}
