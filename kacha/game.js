/*
 * 咔嚓 · 砸烦恼
 * 纯原生：Canvas 2D 画面 + Web Audio 合成音效 + Pointer / Gamepad / 键盘输入。
 * 物件按 Voronoi 切成碎片；碎片有简单的刚体运动（重力、落到桌上反弹、翻滚、停稳后休眠），
 * 碎片还能接着砸成更小的碎片。没有依赖、没有构建步骤。
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------- 小工具
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const now = () => performance.now();
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeOutBack = (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
  const easeOutBounce = (t) => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  };
  const $ = (s) => document.querySelector(s);
  const FONT = '"Bobo Kuaile", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('kacha.' + k); return v === null ? d : JSON.parse(v); } catch { return d; }
    },
    set(k, v) { try { localStorage.setItem('kacha.' + k, JSON.stringify(v)); } catch { /* 隐私模式 */ } },
  };

  const INK = '#231815';
  const PAD_COLORS = ['#fffaf0', '#ffe14d', '#7df0ff', '#ff9ad5'];
  const HIT_BUTTONS = [0, 2, 3, 5, 7]; // A X Y RB RT 都能砸
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const WORRIES = ['加班', '周一', 'KPI', '失眠', '内卷', 'deadline', '焦虑', '早高峰', 'bug', '拖延', '坏心情', '烦恼'];

  // 材质：反弹系数、碎屑颜色、碎口描边、砸碎时的拟声字
  const MATS = {
    porcelain: { e: 0.32, dust: ['#ffffff', '#e7edf6', '#2f5fae'], edge: 'rgba(255,255,255,0.8)', words: ['哐啷！', '咣！'] },
    glass: { e: 0.22, dust: ['#ebfbee', '#ffffff', '#69db7c'], edge: 'rgba(235,255,240,0.9)', words: ['啪嚓！', '哗啦！'] },
    ice: { e: 0.18, dust: ['#ffffff', '#d0ebff', '#a5d8ff'], edge: 'rgba(255,255,255,0.9)', words: ['咔嚓！', '喀嚓！'] },
    stone: { e: 0.12, dust: ['#ced4da', '#868e96', '#adb5bd'], edge: 'rgba(255,255,255,0.35)', words: ['轰！', '咚！'] },
    tv: { e: 0.22, dust: ['#ffe066', '#ffffff', '#adb5bd'], edge: 'rgba(255,255,255,0.6)', words: ['砰！', '滋啦！'], sparks: true },
  };

  // ---------------------------------------------------------------- 形状工具
  function polyArea(p) {
    let a = 0;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
    return a / 2;
  }

  function polyCentroid(p) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const f = p[j][0] * p[i][1] - p[i][0] * p[j][1];
      a += f; cx += (p[j][0] + p[i][0]) * f; cy += (p[j][1] + p[i][1]) * f;
    }
    if (Math.abs(a) < 1e-6) {
      let sx = 0, sy = 0;
      for (const [x, y] of p) { sx += x; sy += y; }
      return [sx / p.length, sy / p.length];
    }
    return [cx / (3 * a), cy / (3 * a)];
  }

  function inPoly(p, x, y) {
    let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i], [xj, yj] = p[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // 用一条直线切多边形，保留 (p - P)·n <= 0 的那一半
  function clipHalf(poly, px, py, nx, ny) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = (a[0] - px) * nx + (a[1] - py) * ny;
      const db = (b[0] - px) * nx + (b[1] - py) * ny;
      if (da <= 0) out.push(a);
      if ((da <= 0) !== (db <= 0)) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  }

  // Voronoi 碎裂：每个种子点分到离它最近的那块
  function voronoi(poly, seeds, minArea) {
    const cells = [];
    for (let i = 0; i < seeds.length; i++) {
      let cell = poly;
      const [sx, sy] = seeds[i];
      for (let j = 0; j < seeds.length && cell.length >= 3; j++) {
        if (i === j) continue;
        const [tx, ty] = seeds[j];
        cell = clipHalf(cell, (sx + tx) / 2, (sy + ty) / 2, tx - sx, ty - sy);
      }
      if (cell.length >= 3 && Math.abs(polyArea(cell)) > minArea) cells.push(cell);
    }
    return cells;
  }

  // 在多边形里撒种子：一部分挤在砸中的地方（碎得细），其余散开（大块）
  function seedsIn(poly, n, hx, hy, spread) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const seeds = [];
    let guard = 0;
    while (seeds.length < n && guard++ < n * 40) {
      let x, y;
      if (seeds.length < n * 0.55) {
        const a = rand(0, TAU), d = Math.abs(rand(-1, 1) + rand(-1, 1)) * spread;
        x = hx + Math.cos(a) * d; y = hy + Math.sin(a) * d;
      } else {
        x = rand(x0, x1); y = rand(y0, y1);
      }
      if (inPoly(poly, x, y)) seeds.push([x, y]);
    }
    return seeds;
  }

  function trace(g, pts, s = 1, dx = 0, dy = 0) {
    g.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0] * s + dx, y = pts[i][1] * s + dy;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
  }

  function roundRectPath(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function arcPts(cx, cy, rx, ry, a0, a1, n) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    return out;
  }

  function roundRectPts(x0, y0, x1, y1, r) {
    return [
      ...arcPts(x0 + r, y0 + r, r, r, Math.PI, Math.PI * 1.5, 6),
      ...arcPts(x1 - r, y0 + r, r, r, Math.PI * 1.5, TAU, 6),
      ...arcPts(x1 - r, y1 - r, r, r, 0, Math.PI * 0.5, 6),
      ...arcPts(x0 + r, y1 - r, r, r, Math.PI * 0.5, Math.PI, 6),
    ];
  }

  // 穿过控制点的平滑曲线（做花瓶、瓶子的轮廓）
  function smoothPts(points, per) {
    const out = [];
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
      for (let s = 0; s < per; s++) {
        const t = s / per, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
      }
    }
    out.push(points[points.length - 1].slice());
    return out;
  }

  // 左右对称的器物：给右半边的轮廓（单位是物件高度），镜像出左半边
  function latheOutline(profile, h) {
    const right = smoothPts(profile, 5).map(([x, y]) => [x * h, y * h]);
    const left = right.slice().reverse().map(([x, y]) => [-x, y]);
    return right.concat(left);
  }

  function textFont(size) { return `${Math.round(size)}px ${FONT}`; }

  // 写字：太长就缩小，最多两行
  function drawWords(g, text, x, y, maxW, size, fill, opts = {}) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let lines = [text];
    g.font = textFont(size);
    if (g.measureText(text).width > maxW * 1.6 && text.length > 3) {
      const mid = Math.ceil(text.length / 2);
      lines = [text.slice(0, mid), text.slice(mid)];
    }
    let s = size;
    for (const l of lines) { g.font = textFont(s); const w = g.measureText(l).width; if (w > maxW) s = s * (maxW / w); }
    s = Math.max(9, s);
    g.font = textFont(s);
    const lh = s * 1.08;
    lines.forEach((l, i) => {
      const ly = y + (i - (lines.length - 1) / 2) * lh;
      if (opts.engrave) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillText(l, x + 1.2, ly + 1.6); }
      if (opts.glow) { g.shadowColor = opts.glow; g.shadowBlur = s * 0.35; }
      g.fillStyle = fill;
      g.fillText(l, x, ly);
      g.shadowBlur = 0;
    });
  }

  // ---------------------------------------------------------------- 物件（全部现场画出来）
  const BLUE = '#2f5fae', DEEP = '#1d3f7a';
  const OBJECTS = [
    {
      id: 'plate', name: '青花瓷盘', mat: 'porcelain', hp: 2, aspect: 1, wall: '#f3c98b',
      outline: (w) => arcPts(0, 0, w / 2, w / 2, 0, TAU * (63 / 64), 63),
      paint(g, w, h, text) {
        const R = w / 2, pts = this.outline(w, h);
        const base = g.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R);
        base.addColorStop(0, '#ffffff'); base.addColorStop(0.7, '#f3f6fb'); base.addColorStop(1, '#d9e2ef');
        g.fillStyle = base; trace(g, pts); g.fill();
        g.strokeStyle = BLUE;
        g.lineWidth = R * 0.075; g.beginPath(); g.arc(0, 0, R * 0.885, 0, TAU); g.stroke();
        g.lineWidth = Math.max(1, R * 0.016); g.beginPath(); g.arc(0, 0, R * 0.8, 0, TAU); g.stroke();
        for (let i = 0; i < 28; i++) { // 边上一圈小花边
          const a = (i / 28) * TAU;
          g.beginPath(); g.arc(Math.cos(a) * R * 0.885, Math.sin(a) * R * 0.885, R * 0.022, 0, TAU);
          g.fillStyle = '#ffffff'; g.fill();
        }
        g.lineWidth = Math.max(1, R * 0.018);
        g.beginPath(); g.arc(0, 0, R * 0.56, 0, TAU); g.stroke();
        g.beginPath(); g.arc(0, 0, R * 0.52, 0, TAU); g.stroke();
        for (let i = 0; i < 12; i++) { // 一圈莲瓣
          g.save();
          g.rotate((i / 12) * TAU);
          g.translate(R * 0.66, 0);
          g.scale(1, 0.52);
          g.beginPath(); g.arc(0, 0, R * 0.085, 0, TAU);
          g.fillStyle = '#a9c1e8'; g.fill();
          g.lineWidth = Math.max(1, R * 0.03); g.strokeStyle = DEEP; g.stroke();
          g.restore();
        }
        drawWords(g, text, 0, R * 0.02, R * 0.88, R * 0.42, BLUE);
        const gl = g.createRadialGradient(-R * 0.42, -R * 0.5, 0, -R * 0.42, -R * 0.5, R * 0.45);
        gl.addColorStop(0, 'rgba(255,255,255,0.75)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gl; trace(g, pts); g.fill();
        g.lineWidth = 3; g.strokeStyle = INK; trace(g, pts, 1 - 1.5 / R); g.stroke();
      },
    },
    {
      id: 'vase', name: '青花瓷瓶', mat: 'porcelain', hp: 2, aspect: 0.72, wall: '#ffd6a5',
      profile: [[0.17, -0.5], [0.185, -0.47], [0.11, -0.43], [0.095, -0.33], [0.13, -0.24], [0.27, -0.12], [0.36, 0.06], [0.32, 0.26], [0.21, 0.4], [0.18, 0.45], [0.205, 0.5]],
      outline(w, h) { return latheOutline(this.profile, h); },
      paint(g, w, h, text) {
        const pts = this.outline(w, h);
        g.save();
        trace(g, pts); g.clip();
        const base = g.createLinearGradient(-w / 2, 0, w / 2, 0);
        base.addColorStop(0, '#d4deec'); base.addColorStop(0.32, '#ffffff'); base.addColorStop(0.7, '#eef2f8'); base.addColorStop(1, '#c6d2e4');
        g.fillStyle = base; g.fillRect(-w, -h, w * 2, h * 2);
        g.strokeStyle = BLUE; g.fillStyle = BLUE;
        const band = (y, lw) => { g.lineWidth = lw; g.beginPath(); g.moveTo(-w, y); g.lineTo(w, y); g.stroke(); };
        band(-0.455 * h, h * 0.012); band(-0.395 * h, h * 0.01);
        g.lineWidth = h * 0.008; g.beginPath(); // 瓶颈上的回纹
        for (let x = -w / 2; x <= w / 2; x += h * 0.03) { g.lineTo(x, -0.44 * h); g.lineTo(x + h * 0.015, -0.41 * h); }
        g.stroke();
        band(-0.215 * h, h * 0.01); band(-0.115 * h, h * 0.01);
        for (let x = -w / 2; x <= w / 2; x += h * 0.06) { // 肩上一排如意头
          g.beginPath(); g.arc(x, -0.165 * h, h * 0.03, Math.PI, 0); g.lineWidth = h * 0.009; g.stroke();
        }
        drawWords(g, text, 0, 0.07 * h, w * 0.6, h * 0.16, BLUE);
        for (const sx of [-1, 1]) { // 两朵祥云
          const cx = sx * 0.3 * w, cy = 0.07 * h;
          g.lineWidth = h * 0.012;
          g.beginPath(); g.arc(cx, cy, h * 0.035, 0, Math.PI * 1.6); g.stroke();
          g.beginPath(); g.arc(cx + sx * h * 0.04, cy + h * 0.02, h * 0.022, Math.PI, Math.PI * 2.4); g.stroke();
        }
        band(0.255 * h, h * 0.01); band(0.345 * h, h * 0.01);
        g.lineWidth = h * 0.012; g.beginPath(); // 海水纹
        for (let x = -w / 2; x <= w / 2; x += 2) g.lineTo(x, 0.3 * h + Math.sin(x / (h * 0.03)) * h * 0.02);
        g.stroke();
        g.fillRect(-w, 0.445 * h, w * 2, h * 0.06);
        const gl = g.createLinearGradient(-w * 0.32, 0, -w * 0.12, 0);
        gl.addColorStop(0, 'rgba(255,255,255,0)'); gl.addColorStop(0.5, 'rgba(255,255,255,0.7)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gl; g.fillRect(-w * 0.32, -h * 0.3, w * 0.2, h * 0.7);
        g.restore();
        g.lineWidth = 3; g.strokeStyle = INK; g.lineJoin = 'round'; trace(g, pts); g.stroke();
      },
    },
    {
      id: 'bottle', name: '玻璃瓶', mat: 'glass', hp: 1, aspect: 0.46, wall: '#cdeac0',
      profile: [[0.08, -0.5], [0.09, -0.475], [0.075, -0.445], [0.075, -0.24], [0.12, -0.12], [0.21, -0.03], [0.23, 0.08], [0.23, 0.46], [0.205, 0.5]],
      outline(w, h) { return latheOutline(this.profile, h); },
      paint(g, w, h, text) {
        const pts = this.outline(w, h);
        g.save();
        trace(g, pts); g.clip();
        const body = g.createLinearGradient(-w / 2, 0, w / 2, 0);
        body.addColorStop(0, 'rgba(20,92,44,0.92)'); body.addColorStop(0.35, 'rgba(64,192,87,0.82)');
        body.addColorStop(0.6, 'rgba(47,158,68,0.8)'); body.addColorStop(1, 'rgba(18,80,38,0.92)');
        g.fillStyle = body; g.fillRect(-w, -h, w * 2, h * 2);
        g.fillStyle = 'rgba(10,60,28,0.85)'; g.fillRect(-w, -0.5 * h, w * 2, h * 0.07); // 瓶口
        const lx = -0.2 * h, ly = 0.1 * h, lw = 0.4 * h, lh = 0.26 * h;
        roundRectPath(g, lx, ly, lw, lh, h * 0.02);
        g.fillStyle = '#fff4d6'; g.fill();
        g.lineWidth = 2; g.strokeStyle = INK; g.stroke();
        g.lineWidth = 1.2; g.beginPath(); g.moveTo(lx + lw * 0.15, ly + lh * 0.82); g.lineTo(lx + lw * 0.85, ly + lh * 0.82); g.stroke();
        drawWords(g, text, 0, ly + lh * 0.42, lw * 0.82, lh * 0.5, INK);
        const hl = (x, ww, a) => {
          const gr = g.createLinearGradient(x - ww, 0, x + ww, 0);
          gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.fillRect(x - ww, -0.42 * h, ww * 2, h * 0.9);
        };
        hl(-0.12 * h, 0.03 * h, 0.55); hl(0.15 * h, 0.012 * h, 0.4);
        g.restore();
        g.lineWidth = 3; g.strokeStyle = INK; g.lineJoin = 'round'; trace(g, pts); g.stroke();
      },
    },
    {
      id: 'ice', name: '冰块', mat: 'ice', hp: 3, aspect: 1.1, wall: '#bde0fe',
      outline: (w, h) => roundRectPts(-w / 2, -h / 2, w / 2, h / 2, Math.min(w, h) * 0.12),
      paint(g, w, h, text) {
        const pts = this.outline(w, h);
        g.save();
        trace(g, pts); g.clip();
        const body = g.createLinearGradient(0, -h / 2, 0, h / 2);
        body.addColorStop(0, 'rgba(231,245,255,0.95)'); body.addColorStop(1, 'rgba(116,192,252,0.9)');
        g.fillStyle = body; g.fillRect(-w, -h, w * 2, h * 2);
        drawWords(g, text, 0, h * 0.04, w * 0.7, h * 0.28, 'rgba(24,100,171,0.55)', { glow: 'rgba(24,100,171,0.6)' });
        g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 1.4;
        for (let i = 0; i < 7; i++) { // 冰里的裂纹
          let x = rand(-w * 0.4, w * 0.4), y = rand(-h * 0.4, h * 0.4), a = rand(0, TAU);
          g.beginPath(); g.moveTo(x, y);
          for (let s = 0; s < 4; s++) { a += rand(-0.7, 0.7); x += Math.cos(a) * w * 0.07; y += Math.sin(a) * w * 0.07; g.lineTo(x, y); }
          g.stroke();
        }
        g.fillStyle = 'rgba(255,255,255,0.55)';
        for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(rand(-w * 0.42, w * 0.42), rand(-h * 0.42, h * 0.42), rand(1.5, 4), 0, TAU); g.fill(); }
        g.fillStyle = 'rgba(255,255,255,0.45)'; // 顶面
        g.fillRect(-w, -h / 2, w * 2, h * 0.12);
        const gl = g.createLinearGradient(-w * 0.4, -h * 0.4, 0, 0);
        gl.addColorStop(0, 'rgba(255,255,255,0.7)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gl; g.beginPath(); g.moveTo(-w * 0.42, -h * 0.3); g.lineTo(-w * 0.2, -h * 0.42); g.lineTo(-w * 0.32, h * 0.1); g.closePath(); g.fill();
        g.restore();
        g.lineWidth = 3; g.strokeStyle = INK; trace(g, pts); g.stroke();
      },
    },
    {
      id: 'tablet', name: '石碑', mat: 'stone', hp: 3, aspect: 0.74, wall: '#e9d8a6',
      outline(w, h) {
        const top = -h / 2 + w * 0.32;
        return [[w / 2, h / 2], [-w / 2, h / 2], ...arcPts(0, top, w / 2, w * 0.32, Math.PI, TAU, 18)];
      },
      paint(g, w, h, text) {
        const pts = this.outline(w, h);
        g.save();
        trace(g, pts); g.clip();
        const body = g.createLinearGradient(0, -h / 2, 0, h / 2);
        body.addColorStop(0, '#d5d9dd'); body.addColorStop(1, '#a3aab1');
        g.fillStyle = body; g.fillRect(-w, -h, w * 2, h * 2);
        for (let i = 0; i < 260; i++) { // 石头上的麻点
          g.fillStyle = Math.random() < 0.5 ? 'rgba(35,24,21,0.13)' : 'rgba(255,255,255,0.28)';
          g.fillRect(rand(-w / 2, w / 2), rand(-h / 2, h / 2), rand(1, 3.2), rand(1, 3.2));
        }
        g.lineWidth = 2; g.strokeStyle = 'rgba(35,24,21,0.28)'; trace(g, pts, 0.84, 0, h * 0.02); g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.35)'; trace(g, pts, 0.84, 1.2, h * 0.02 + 1.5); g.stroke();
        drawWords(g, text, 0, h * 0.08, w * 0.62, h * 0.2, '#495057', { engrave: true });
        g.fillStyle = 'rgba(64,145,108,0.55)'; // 底下的青苔
        for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(rand(-w / 2, w / 2), h / 2 - rand(0, h * 0.05), rand(w * 0.03, w * 0.07), 0, TAU); g.fill(); }
        g.restore();
        g.lineWidth = 3; g.strokeStyle = INK; g.lineJoin = 'round'; trace(g, pts); g.stroke();
      },
    },
    {
      id: 'monitor', name: '旧显示器', mat: 'tv', hp: 2, aspect: 1.15, wall: '#d0bfff',
      outline(w, h) {
        const y1 = h / 2 - h * 0.16, r = w * 0.07;
        return [
          ...arcPts(-w / 2 + r, -h / 2 + r, r, r, Math.PI, Math.PI * 1.5, 5),
          ...arcPts(w / 2 - r, -h / 2 + r, r, r, Math.PI * 1.5, TAU, 5),
          ...arcPts(w / 2 - r, y1 - r, r, r, 0, Math.PI * 0.5, 5),
          [w * 0.1, y1], [w * 0.1, y1 + h * 0.1], [w * 0.3, y1 + h * 0.1], [w * 0.3, h / 2],
          [-w * 0.3, h / 2], [-w * 0.3, y1 + h * 0.1], [-w * 0.1, y1 + h * 0.1], [-w * 0.1, y1],
          ...arcPts(-w / 2 + r, y1 - r, r, r, Math.PI * 0.5, Math.PI, 5),
        ];
      },
      paint(g, w, h, text) {
        const pts = this.outline(w, h);
        const y1 = h / 2 - h * 0.16;
        g.save();
        trace(g, pts); g.clip();
        const body = g.createLinearGradient(0, -h / 2, 0, h / 2);
        body.addColorStop(0, '#f1e9d6'); body.addColorStop(1, '#cfc2a3');
        g.fillStyle = body; g.fillRect(-w, -h, w * 2, h * 2);
        g.fillStyle = 'rgba(35,24,21,0.12)'; g.fillRect(-w, y1, w * 2, h); // 底座暗一点
        const sx = -w / 2 + w * 0.09, sy = -h / 2 + w * 0.08, sw = w - w * 0.18, sh = y1 - sy - h * 0.12;
        roundRectPath(g, sx - w * 0.025, sy - w * 0.025, sw + w * 0.05, sh + w * 0.05, w * 0.05);
        g.fillStyle = '#bfb193'; g.fill();
        roundRectPath(g, sx, sy, sw, sh, w * 0.04);
        const scr = g.createRadialGradient(0, sy + sh / 2, 0, 0, sy + sh / 2, sw * 0.7);
        scr.addColorStop(0, '#174a5e'); scr.addColorStop(1, '#0a2230');
        g.fillStyle = scr; g.fill();
        g.save();
        roundRectPath(g, sx, sy, sw, sh, w * 0.04); g.clip();
        g.fillStyle = 'rgba(255,255,255,0.05)'; // 扫描线
        for (let y = sy; y < sy + sh; y += 4) g.fillRect(sx, y, sw, 1.5);
        g.font = textFont(sh * 0.12); g.textAlign = 'left'; g.textBaseline = 'top';
        g.fillStyle = 'rgba(105,240,174,0.65)'; g.fillText('C:\\> 今日待办', sx + sw * 0.06, sy + sh * 0.08);
        drawWords(g, text + '_', 0, sy + sh * 0.56, sw * 0.84, sh * 0.34, '#69f0ae', { glow: 'rgba(105,240,174,0.9)' });
        const gl = g.createLinearGradient(sx, sy, sx + sw * 0.5, sy + sh * 0.5);
        gl.addColorStop(0, 'rgba(255,255,255,0.22)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gl; g.fillRect(sx, sy, sw, sh);
        g.restore();
        g.fillStyle = '#51cf66'; g.beginPath(); g.arc(w / 2 - w * 0.12, y1 - h * 0.06, w * 0.018, 0, TAU); g.fill();
        g.font = textFont(h * 0.05); g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillStyle = 'rgba(35,24,21,0.55)'; g.fillText('老板牌', -w / 2 + w * 0.09, y1 - h * 0.06);
        g.restore();
        g.lineWidth = 3; g.strokeStyle = INK; g.lineJoin = 'round'; trace(g, pts); g.stroke();
      },
    },
  ];
  const objectFor = (n) => OBJECTS[(n - 1) % OBJECTS.length];

  // ---------------------------------------------------------------- 状态
  const state = {
    total: store.get('total', 0),        // 一共砸碎了几件
    itemNo: store.get('itemNo', 0) + 1,  // 现在是第几件
    worry: store.get('worry', ''),       // 自己写的烦恼；空就轮流用默认的
    sound: store.get('sound', true),
    haptics: store.get('haptics', true),
    started: false,
  };
  store.set('itemNo', state.itemNo);
  const worryFor = (n) => state.worry || WORRIES[(n - 1) % WORRIES.length];

  const canvas = $('#stage');
  const ctx = canvas.getContext('2d');
  const el = {
    hud: $('.hud'), bar: $('.bar'), count: $('#count'), countBox: $('.count'), label: $('#item-label'),
    toast: $('#toast'), hint: $('#hint'), start: $('#start'),
    sound: $('#btn-sound'), haptics: $('#btn-haptics'), write: $('#btn-write'), next: $('#btn-new'),
    worry: $('#worry'), worryForm: $('#worry-form'), worryInput: $('#worry-input'), worryRandom: $('#worry-random'),
    theme: document.querySelector('meta[name="theme-color"]'),
  };

  let W = 0, H = 0, DPR = 1, K = 1;
  let area = null, floorY = 0;
  let bg = null;           // 墙和桌子，换尺寸或换墙色时重画
  let obj = null;          // 桌上那件还没碎的
  let nextTimer = 0;
  let dirty = true;
  let animUntil = 0;
  let shake = null;
  const shards = [];
  const parts = [];        // 碎屑、火花
  const marks = [];        // 砸中时的爆炸星、冲击波、拟声字
  const confetti = [], texts = [];

  // ---------------------------------------------------------------- 声音（全部现场合成）
  const Synth = (() => {
    const noiseCache = new WeakMap();
    function noiseOf(a) {
      let b = noiseCache.get(a);
      if (!b) {
        const len = Math.floor(a.sampleRate * 1.0);
        b = a.createBuffer(1, len, a.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        noiseCache.set(a, b);
      }
      return b;
    }
    function env(g, t, peak, attack, decay) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    }
    function burst(a, t, to, { freq, q = 1, type = 'bandpass', peak = 0.8, attack = 0.001, decay = 0.05 }) {
      const noise = noiseOf(a);
      const src = a.createBufferSource();
      src.buffer = noise;
      const f = a.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = a.createGain();
      env(g, t, peak, attack, decay);
      src.connect(f); f.connect(g); g.connect(to);
      src.start(t, Math.random() * (noise.duration - 0.45), attack + decay + 0.03);
    }
    function tone(a, t, to, { type = 'sine', f0, f1, glide, dur, peak = 0.3, attack = 0.003 }) {
      const o = a.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + (glide || dur));
      const g = a.createGain();
      env(g, t, peak, attack, dur);
      o.connect(g); g.connect(to);
      o.start(t);
      o.stop(t + attack + dur + 0.05);
    }
    // 一串细碎的“叮叮”：越往后越稀
    function pings(a, t, to, n, f0, f1, spread, peak, dur) {
      for (let i = 0; i < n; i++) {
        const tt = t + Math.pow(Math.random(), 1.7) * spread, f = rand(f0, f1);
        tone(a, tt, to, { f0: f, dur: rand(dur * 0.5, dur), peak: rand(peak * 0.4, peak), attack: 0.001 });
        if (Math.random() < 0.5) tone(a, tt, to, { f0: f * 2.71, dur: dur * 0.4, peak: peak * 0.25, attack: 0.001 });
      }
    }
    function crackle(a, t, to, n, spread, freq, peak) {
      for (let i = 0; i < n; i++) burst(a, t + Math.random() * spread, to, { type: 'highpass', freq: freq * rand(0.8, 1.3), q: 0.8, peak: rand(peak * 0.3, peak), attack: 0.0005, decay: rand(0.004, 0.012) });
    }
    // 锤子砸下去的闷响：低频给耳机，200–1000Hz 的“咚”和一点“咔”给手机喇叭
    function thump(a, t, to, p, f0 = 170) {
      tone(a, t, to, { f0, f1: 55, glide: 0.09, dur: 0.12, peak: 0.38 * p });
      tone(a, t, to, { type: 'triangle', f0: f0 * 2.6, f1: f0 * 1.3, glide: 0.05, dur: 0.07, peak: 0.36 * p });
      burst(a, t, to, { freq: 950, q: 1.1, peak: 0.32 * p, decay: 0.035 });
    }

    const crack = {
      porcelain(a, t, to, p) {
        burst(a, t, to, { type: 'highpass', freq: 3500, peak: 0.5 * p, attack: 0.0005, decay: 0.008 });
        burst(a, t, to, { freq: 1900, q: 2, peak: 0.35 * p, decay: 0.03 });
        tone(a, t, to, { f0: rand(2600, 3400), dur: 0.16, peak: 0.15 * p, attack: 0.001 });
        tone(a, t, to, { f0: rand(4300, 5200), dur: 0.09, peak: 0.07 * p, attack: 0.001 });
      },
      glass(a, t, to, p) { crack.porcelain(a, t, to, p); pings(a, t, to, 3, 4000, 7000, 0.05, 0.08 * p, 0.08); },
      ice(a, t, to, p) {
        burst(a, t, to, { type: 'highpass', freq: 2600, peak: 0.55 * p, attack: 0.0005, decay: 0.012 });
        crackle(a, t + 0.01, to, 5, 0.09, 3000, 0.25 * p);
        tone(a, t, to, { f0: rand(1600, 2000), dur: 0.06, peak: 0.1 * p, attack: 0.001 });
      },
      stone(a, t, to, p) {
        burst(a, t, to, { freq: 900, q: 1, peak: 0.6 * p, decay: 0.06 });
        burst(a, t, to, { type: 'lowpass', freq: 450, peak: 0.45 * p, decay: 0.09 });
        crackle(a, t + 0.005, to, 4, 0.06, 1800, 0.2 * p);
      },
      tv(a, t, to, p) {
        burst(a, t, to, { freq: 2500, q: 1.4, peak: 0.42 * p, decay: 0.025 });
        tone(a, t, to, { type: 'square', f0: 1200, f1: 700, dur: 0.04, peak: 0.05 * p });
        crackle(a, t, to, 3, 0.05, 4500, 0.2 * p);
      },
    };

    const shatter = {
      porcelain(a, t, to) {
        burst(a, t, to, { freq: 2600, q: 0.8, peak: 0.75, decay: 0.2 });
        burst(a, t, to, { type: 'highpass', freq: 5000, peak: 0.3, decay: 0.28 });
        pings(a, t + 0.01, to, 16, 2200, 6200, 0.55, 0.15, 0.13);
        thump(a, t, to, 1, 180);
      },
      glass(a, t, to) {
        burst(a, t, to, { type: 'highpass', freq: 4000, peak: 0.6, decay: 0.25 });
        burst(a, t, to, { freq: 6500, q: 1.5, peak: 0.32, decay: 0.32 });
        pings(a, t + 0.005, to, 26, 3500, 9500, 0.8, 0.13, 0.1);
        thump(a, t, to, 0.6, 220);
      },
      ice(a, t, to) {
        burst(a, t, to, { freq: 1800, q: 0.9, peak: 0.65, decay: 0.16 });
        crackle(a, t, to, 10, 0.28, 3000, 0.35);
        pings(a, t + 0.02, to, 12, 2000, 5200, 0.5, 0.1, 0.1);
        thump(a, t, to, 0.8, 160);
      },
      stone(a, t, to) {
        burst(a, t, to, { type: 'lowpass', freq: 900, peak: 0.85, decay: 0.32 });
        burst(a, t, to, { freq: 420, q: 0.9, peak: 0.55, decay: 0.26 });
        for (let i = 0; i < 10; i++) burst(a, t + Math.random() * 0.4, to, { freq: rand(1200, 2600), q: 1.5, peak: rand(0.08, 0.2), decay: rand(0.015, 0.04) });
        thump(a, t, to, 1.2, 140);
      },
      tv(a, t, to) {
        shatter.glass(a, t, to);
        const o = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain(); // 电流“滋”
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.4);
        f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 3;
        env(g, t, 0.22, 0.005, 0.42);
        o.connect(f); f.connect(g); g.connect(to);
        o.start(t); o.stop(t + 0.5);
        crackle(a, t + 0.05, to, 12, 0.65, 4200, 0.22);
        thump(a, t + 0.03, to, 1.2, 110);
      },
    };

    // 碎片落到桌上“叮”一下
    const land = {
      porcelain: (a, t, to, v) => tone(a, t, to, { f0: rand(2800, 5200), dur: 0.06, peak: 0.16 * v, attack: 0.001 }),
      glass: (a, t, to, v) => tone(a, t, to, { f0: rand(4500, 8500), dur: 0.05, peak: 0.14 * v, attack: 0.001 }),
      ice: (a, t, to, v) => tone(a, t, to, { f0: rand(2400, 4200), dur: 0.05, peak: 0.14 * v, attack: 0.001 }),
      stone: (a, t, to, v) => burst(a, t, to, { freq: rand(1200, 2000), q: 1.5, peak: 0.28 * v, decay: 0.025 }),
      tv: (a, t, to, v) => burst(a, t, to, { freq: rand(1800, 3000), q: 2, peak: 0.24 * v, decay: 0.02 }),
    };

    return { noiseOf, env, burst, tone, pings, crackle, thump, crack, shatter, land };
  })();

  const Sound = (() => {
    let ac = null, out = null, send = null, canPan = false;
    const AC = window.AudioContext || window.webkitAudioContext;

    function makeRoom(a) {
      const len = Math.floor(a.sampleRate * 0.45);
      const ir = a.createBuffer(2, len, a.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) { lp = lp * 0.55 + (Math.random() * 2 - 1) * 0.45; d[i] = lp * Math.pow(1 - i / len, 3); }
      }
      const conv = a.createConvolver();
      conv.buffer = ir;
      return conv;
    }

    // 音频出任何问题都不能影响游戏本身
    function init() {
      if (ac || !AC) return ac;
      try {
        try { ac = new AC({ latencyHint: 'interactive' }); } catch { ac = new AC(); }
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 6;
        comp.attack.value = 0.002; comp.release.value = 0.2;
        out = ac.createGain();
        out.gain.value = 1.0;
        out.connect(comp);
        comp.connect(ac.destination);
        try {
          const room = makeRoom(ac);
          send = ac.createGain();
          send.gain.value = 0.2;
          send.connect(room);
          room.connect(out);
        } catch { send = null; }
        Synth.noiseOf(ac);
        canPan = typeof ac.createStereoPanner === 'function';
        ac.onstatechange = updateSoundHint;
      } catch {
        ac = null; out = null; send = null;
      }
      return ac;
    }

    function unlock() {
      const a = init();
      if (!a || a.state === 'running') return;
      try { a.resume().catch(() => {}); } catch { /* ignore */ }
      try {
        const s = a.createBufferSource();
        s.buffer = a.createBuffer(1, 1, 22050);
        s.connect(a.destination);
        s.start(0);
      } catch { /* ignore */ }
    }

    const ready = () => state.sound && ac && out && ac.state === 'running';
    function voice(pan) {
      let dry = out;
      if (canPan && pan) {
        const p = ac.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        p.connect(out);
        dry = p;
      }
      if (!send) return dry;
      const v = ac.createGain();
      v.connect(dry);
      v.connect(send);
      return v;
    }
    const play = (fn) => { if (!ready()) return; try { fn(ac.currentTime + 0.002); } catch { /* ignore */ } };
    const panOf = (x) => ((x / W) * 2 - 1) * 0.6;
    const { tone, burst } = Synth;
    let lastLand = 0;

    return {
      unlock,
      get supported() { return !!AC; },
      get running() { return !!ac && ac.state === 'running'; },
      thud(x, p = 1) { play((t) => { const to = voice(panOf(x)); Synth.thump(ac, t, to, p); burst(ac, t, to, { type: 'lowpass', freq: 700, peak: 0.4 * p, decay: 0.05 }); }); },
      table(x) {
        play((t) => {
          const to = voice(panOf(x));
          Synth.thump(ac, t, to, 0.9, 150);
          tone(ac, t, to, { type: 'triangle', f0: 320, f1: 260, dur: 0.07, peak: 0.25 });
          burst(ac, t, to, { freq: 1100, q: 1.2, peak: 0.3, decay: 0.04 });
        });
      },
      swing(x) {
        play((t) => {
          const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
          src.buffer = Synth.noiseOf(ac);
          f.type = 'bandpass'; f.Q.value = 1.4;
          f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(1800, t + 0.12);
          Synth.env(g, t, 0.12, 0.03, 0.12);
          src.connect(f); f.connect(g); g.connect(voice(panOf(x)));
          src.start(t, 0.2, 0.2);
        });
      },
      crack(mat, x) { play((t) => (Synth.crack[mat] || Synth.crack.porcelain)(ac, t, voice(panOf(x)), 1.3)); },
      shatter(mat, x) { play((t) => (Synth.shatter[mat] || Synth.shatter.porcelain)(ac, t, voice(panOf(x)))); },
      rebreak(mat, x, big) {
        play((t) => {
          const to = voice(panOf(x));
          (Synth.crack[mat] || Synth.crack.porcelain)(ac, t, to, big ? 0.9 : 0.6);
          if (mat !== 'stone') Synth.pings(ac, t, to, big ? 5 : 3, 2500, 7000, 0.2, 0.09, 0.08);
        });
      },
      dust(mat, x) {
        play((t) => {
          const to = voice(panOf(x));
          burst(ac, t, to, { type: 'highpass', freq: mat === 'stone' ? 1200 : 3000, peak: 0.22, decay: 0.06 });
          Synth.crackle(ac, t, to, 4, 0.08, 3500, 0.12);
        });
      },
      land(mat, x, v) {
        const tt = now();
        if (tt - lastLand < 35) return; // 一堆碎片同时落地时别吵
        lastLand = tt;
        play((t) => (Synth.land[mat] || Synth.land.porcelain)(ac, t, voice(panOf(x)), clamp(v, 0.2, 1)));
      },
      arrive() {
        play((t) => {
          const to = voice(0);
          Synth.thump(ac, t, to, 0.8, 130);
          burst(ac, t, to, { freq: 800, q: 0.9, peak: 0.25, decay: 0.08 });
        });
      },
      special(big) {
        play((t0) => {
          const t = t0 + 0.01, to = voice(0);
          const notes = big ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [659.25, 783.99, 1046.5];
          notes.forEach((f, i) => tone(ac, t + i * 0.08, to, { type: 'triangle', f0: f, dur: 0.3, peak: 0.22 }));
          tone(ac, t + notes.length * 0.08, to, { type: 'triangle', f0: notes[notes.length - 1] * 2, dur: 0.6, peak: 0.16 });
        });
      },
      click() { play((t) => tone(ac, t, out, { type: 'triangle', f0: 1700, f1: 1100, dur: 0.035, peak: 0.12 })); },
    };
  })();

  // ---------------------------------------------------------------- 震动：安卓 vibrate / iPhone 隐形开关 / 手柄 rumble
  const Haptics = (() => {
    const canVibrate = typeof navigator.vibrate === 'function';
    const isIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let overlay = null;
    if (isIOS && !canVibrate) {
      // iOS 26.5 起只有手指直接点到原生开关才会震，所以把桌面整个盖一层看不见的开关
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.className = 'tick';
      input.tabIndex = -1;
      input.setAttribute('aria-hidden', 'true');
      overlay = input;
    }
    let last = 0;
    function rumble(gp, duration, strong, weak) {
      const act = gp && gp.vibrationActuator;
      if (!act || typeof act.playEffect !== 'function') return;
      try {
        const p = act.playEffect('dual-rumble', { startDelay: 0, duration, strongMagnitude: strong, weakMagnitude: weak });
        if (p && p.catch) p.catch(() => {});
      } catch { /* ignore */ }
    }
    const PATTERNS = { light: 18, hit: 35, smash: [55, 35, 95], special: [30, 40, 30, 40, 70] };
    const RUMBLE = { light: [25, 0, 0.3], hit: [60, 0.35, 0.7], smash: [260, 0.9, 1], special: [360, 0.6, 1] };
    function fire(src, kind) {
      if (!state.haptics || !src) return;
      const t = now();
      if (kind !== 'smash' && kind !== 'special' && t - last < 45) return;
      last = t;
      if (src.gamepad) { const r = RUMBLE[kind]; rumble(src.gamepad, r[0], r[1], r[2]); }
      else if (src.touch && canVibrate) { try { navigator.vibrate(PATTERNS[kind]); } catch { /* ignore */ } }
    }
    return {
      light: (src) => fire(src, 'light'),
      hit: (src) => fire(src, 'hit'),
      smash: (src) => fire(src, 'smash'),
      special: (src) => fire(src, 'special'),
      overlay,
      place(r) {
        if (!overlay) return;
        const s = overlay.style;
        s.left = r.x + 'px'; s.top = r.y + 'px'; s.width = r.w + 'px'; s.height = r.h + 'px';
      },
      sync() { if (overlay) overlay.hidden = !state.haptics; },
    };
  })();

  // ---------------------------------------------------------------- 画布与布局
  function setupCanvas() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    K = clamp(Math.min(W, H) / 720, 0.6, 1.3);
  }

  // Safari 可能在样式表生效前就运行脚本，字体加载、地址栏伸缩也会改布局却不触发 resize，所以定时比对
  function readLayout() {
    const top = Math.round(el.hud.getBoundingClientRect().bottom);
    const bottom = Math.round(el.bar.getBoundingClientRect().top);
    return { top, bottom, key: `${window.innerWidth}x${window.innerHeight}:${top}:${bottom}` };
  }

  function computeArea() {
    const lay = readLayout();
    const y = lay.top + 6, h = Math.max(200, lay.bottom - y);
    return { x: 0, y, w: W, h, key: lay.key };
  }

  function layout() {
    area = computeArea();
    floorY = Math.round(area.y + area.h - Math.max(52, area.h * 0.13));
    bg = null;
    Haptics.place(area);
  }

  // ---------------------------------------------------------------- 墙和桌子
  function wallColor() { return obj ? obj.def.wall : (lastDef || OBJECTS[0]).wall; }
  let lastDef = null;

  function buildBackground() {
    const c = document.createElement('canvas');
    c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
    const g = c.getContext('2d');
    g.scale(DPR, DPR);
    const wall = wallColor();
    g.fillStyle = wall; g.fillRect(0, 0, W, H);
    // 墙纸：错开的小圆点
    g.fillStyle = 'rgba(35,24,21,0.07)';
    const step = 30 * K;
    for (let y = step / 2, row = 0; y < floorY; y += step, row++) {
      for (let x = (row & 1 ? step / 2 : 0) + step / 4; x < W; x += step) { g.beginPath(); g.arc(x, y, 2.4 * K, 0, TAU); g.fill(); }
    }
    const vg = g.createRadialGradient(W / 2, floorY * 0.55, Math.min(W, H) * 0.2, W / 2, floorY * 0.55, Math.max(W, H) * 0.8);
    vg.addColorStop(0, 'rgba(255,255,255,0.18)'); vg.addColorStop(1, 'rgba(35,24,21,0.12)');
    g.fillStyle = vg; g.fillRect(0, 0, W, floorY);
    // 桌子：台面 + 正面木纹
    const top = 14 * K;
    g.fillStyle = '#e8ad6e'; g.fillRect(0, floorY, W, top);
    const front = g.createLinearGradient(0, floorY + top, 0, H);
    front.addColorStop(0, '#c98543'); front.addColorStop(1, '#a8672f');
    g.fillStyle = front; g.fillRect(0, floorY + top, W, H - floorY - top);
    g.strokeStyle = 'rgba(90,45,15,0.25)'; g.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
      const y0 = floorY + top + 10 + i * 18 * K;
      if (y0 > H) break;
      g.beginPath();
      for (let x = 0; x <= W; x += 8) g.lineTo(x, y0 + Math.sin(x / (60 + i * 13) + i) * 3);
      g.stroke();
    }
    g.fillStyle = 'rgba(35,24,21,0.18)'; g.fillRect(0, floorY + top, W, 4);
    g.fillStyle = INK; g.fillRect(0, floorY - 1.5, W, 3);
    bg = c;
  }

  // ---------------------------------------------------------------- 物件
  function objectSize(def) {
    const maxW = Math.min(area.w * 0.66, 470 * K + 40);
    const maxH = (floorY - area.y) * 0.74;
    const h = Math.min(maxH, maxW / def.aspect);
    return { w: h * def.aspect, h };
  }

  // 物件贴图：画一次，砸出裂纹时重画（裂纹存成相对尺寸，换屏幕尺寸也能重画）
  function paintObject(o) {
    const pad = 8;
    const c = o.tex && o.tex.c.width === Math.ceil((o.w + pad * 2) * DPR) ? o.tex.c : document.createElement('canvas');
    c.width = Math.ceil((o.w + pad * 2) * DPR);
    c.height = Math.ceil((o.h + pad * 2) * DPR);
    const g = c.getContext('2d');
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.clearRect(0, 0, o.w + pad * 2, o.h + pad * 2);
    g.translate(pad + o.w / 2, pad + o.h / 2);
    o.def.paint(g, o.w, o.h, o.text);
    if (o.cracks.length) {
      g.save();
      trace(g, o.pts); g.clip();
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (const line of o.cracks) {
        for (const [col, off, lw] of [['rgba(255,255,255,0.65)', 1, 1.2], ['rgba(35,24,21,0.78)', 0, 1.8]]) {
          g.beginPath();
          line.forEach(([x, y], i) => { const px = x * o.w + off, py = y * o.h + off; i ? g.lineTo(px, py) : g.moveTo(px, py); });
          g.strokeStyle = col; g.lineWidth = lw * Math.max(1, K); g.stroke();
        }
      }
      g.restore();
    }
    o.tex = { c, ox: -o.w / 2 - pad, oy: -o.h / 2 - pad, w: o.w + pad * 2, h: o.h + pad * 2 };
  }

  function makeObject(n, enter) {
    const def = objectFor(n);
    const { w, h } = objectSize(def);
    const o = {
      def, n, w, h, x: W / 2, y: floorY - h / 2, angle: 0,
      hp: def.hp, cracks: [], text: worryFor(n), pts: def.outline(w, h),
      enterAt: enter ? now() : -1e9, landed: !enter, wobbleAt: -1e9, leaving: 0, tex: null,
    };
    paintObject(o);
    return o;
  }

  function resizeObject(o) {
    const { w, h } = objectSize(o.def);
    o.w = w; o.h = h; o.x = W / 2; o.y = floorY - h / 2;
    o.pts = o.def.outline(w, h);
    paintObject(o);
  }

  function objectLocal(x, y) {
    const ca = Math.cos(-obj.angle), sa = Math.sin(-obj.angle);
    const dx = x - obj.x, dy = y - obj.y;
    return [dx * ca - dy * sa, dx * sa + dy * ca];
  }

  function hitsObject(x, y) {
    if (!obj || !obj.landed || obj.leaving) return false;
    const [lx, ly] = objectLocal(x, y);
    return inPoly(obj.pts, lx, ly);
  }

  // 从砸中的地方往外裂几道
  function addCrack(o, lx, ly) {
    const size = Math.min(o.w, o.h);
    const n = 5 + ((Math.random() * 3) | 0), a0 = rand(0, TAU);
    for (let i = 0; i < n; i++) {
      let a = a0 + (i * TAU) / n + rand(-0.35, 0.35), x = lx, y = ly;
      const pts = [[x / o.w, y / o.h]];
      const len = size * rand(0.16, 0.4), steps = 4 + ((Math.random() * 3) | 0);
      for (let s = 0; s < steps; s++) {
        a += rand(-0.5, 0.5);
        const d = (len / steps) * rand(0.7, 1.3);
        x += Math.cos(a) * d; y += Math.sin(a) * d;
        pts.push([x / o.w, y / o.h]);
        if (Math.random() < 0.22) {
          let bx = x, by = y, ba = a + (Math.random() < 0.5 ? -0.9 : 0.9);
          const br = [[bx / o.w, by / o.h]];
          for (let k = 0; k < 2; k++) { ba += rand(-0.4, 0.4); bx += Math.cos(ba) * d * 0.7; by += Math.sin(ba) * d * 0.7; br.push([bx / o.w, by / o.h]); }
          o.cracks.push(br);
        }
      }
      o.cracks.push(pts);
    }
    paintObject(o);
  }

  // ---------------------------------------------------------------- 碎片
  // poly 和 tex 都在“框架”的局部坐标里；框架在世界里的位置是 (fx, fy)，转角 fa
  function makeShard(poly, tex, fx, fy, fa, mat) {
    const [cx, cy] = polyCentroid(poly);
    const local = poly.map(([x, y]) => [x - cx, y - cy]);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, r = 0;
    for (const [x, y] of local) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); r = Math.max(r, Math.hypot(x, y)); }
    const pad = 2, sw = x1 - x0 + pad * 2, sh = y1 - y0 + pad * 2;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(sw * DPR)); c.height = Math.max(1, Math.ceil(sh * DPR));
    const g = c.getContext('2d');
    g.scale(DPR, DPR);
    g.translate(pad - x0, pad - y0);
    g.save();
    trace(g, local); g.clip();
    g.drawImage(tex.c, tex.ox - cx, tex.oy - cy, tex.w, tex.h);
    g.restore();
    g.lineWidth = 1.2; g.lineJoin = 'round'; g.strokeStyle = MATS[mat].edge;
    trace(g, local); g.stroke();
    const ca = Math.cos(fa), sa = Math.sin(fa);
    return {
      x: fx + cx * ca - cy * sa, y: fy + cx * sa + cy * ca, a: fa, vx: 0, vy: 0, va: 0,
      poly: local, r, area: Math.abs(polyArea(local)), mat,
      sprite: { c, ox: x0 - pad, oy: y0 - pad, w: sw, h: sh },
      born: now(), sleep: false, still: 0, fadeAt: 0,
    };
  }

  function shardLocal(s, x, y) {
    const ca = Math.cos(-s.a), sa = Math.sin(-s.a), dx = x - s.x, dy = y - s.y;
    return [dx * ca - dy * sa, dx * sa + dy * ca];
  }

  // 从上往下找点到的碎片：先找还在飞的，再找躺在桌上的
  function shardAt(x, y, resting) {
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      if (s.fadeAt || s.sleep !== resting) continue;
      if (Math.abs(s.x - x) > s.r + 6 || Math.abs(s.y - y) > s.r + 6) continue;
      const [lx, ly] = shardLocal(s, x, y);
      if (inPoly(s.poly, lx, ly)) return s;
    }
    // 小碎片不好点中，放宽一点
    let best = null, bd = 18 * K;
    for (const s of shards) {
      if (s.fadeAt || s.sleep !== resting) continue;
      const d = Math.hypot(s.x - x, s.y - y) - s.r * 0.6;
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  function launch(s, hx, hy, power, scale) {
    const dx = s.x - hx, dy = s.y - hy, d = Math.hypot(dx, dy) || 1;
    const near = Math.exp(-d / scale);
    const sp = (380 + 700 * near) * K * power * rand(0.7, 1.2);
    s.vx += (dx / d) * sp;
    s.vy += (dy / d) * sp - rand(260, 560) * K * power;
    s.va += rand(-1, 1) * (4 + 10 * near) * power;
    s.sleep = false; s.still = 0;
  }

  function kick(x, y, radius, power) {
    for (const s of shards) {
      if (s.fadeAt) continue;
      const dx = s.x - x, dy = s.y - y, d = Math.hypot(dx, dy);
      if (d > radius) continue;
      const f = (1 - d / radius) * power;
      s.vy -= rand(260, 560) * K * f;
      s.vx += (dx / (d || 1)) * rand(120, 320) * K * f;
      s.va += rand(-7, 7) * f;
      s.sleep = false; s.still = 0;
    }
  }

  // 新的一件落到桌上：把它脚下的碎片往两边扫开，别挡在前面
  function clearLanding(o) {
    const half = o.w / 2 + 24 * K;
    for (const s of shards) {
      if (s.fadeAt) continue;
      const dx = s.x - o.x;
      if (Math.abs(dx) > half + s.r * 0.5) continue;
      const dir = dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
      s.vx = dir * rand(560, 950) * K;
      s.vy = -rand(260, 520) * K;
      s.va += rand(-8, 8);
      s.sleep = false; s.still = 0;
    }
  }

  function trimShards() {
    const live = shards.filter((s) => !s.fadeAt);
    const extra = live.length - 260;
    if (extra <= 0) return;
    const t = now();
    live.sort((a, b) => a.born - b.born);
    for (let i = 0; i < extra; i++) live[i].fadeAt = t;
  }

  function stepShards(dt) {
    const G = 2400 * K, t = now();
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      if (s.fadeAt && t - s.fadeAt > 700) { shards.splice(i, 1); continue; }
      if (!s.fadeAt && t - s.born > 16000) s.fadeAt = t; // 太久的慢慢消失
      if (s.sleep) continue;
      s.vy += G * dt;
      s.vx *= 1 - 0.2 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.a += s.va * dt;
      // 和桌面碰撞：找最低的两个顶点
      const ca = Math.cos(s.a), sa = Math.sin(s.a);
      let y1 = -Infinity, x1 = 0, y2 = -Infinity, x2 = 0;
      for (const [px, py] of s.poly) {
        const wy = s.y + px * sa + py * ca, wx = s.x + px * ca - py * sa;
        if (wy > y1) { y2 = y1; x2 = x1; y1 = wy; x1 = wx; } else if (wy > y2) { y2 = wy; x2 = wx; }
      }
      let contact = false;
      if (y1 > floorY) {
        contact = true;
        s.y -= y1 - floorY;
        if (s.vy > 0) {
          const impact = s.vy;
          s.vy = impact > 150 * K ? -impact * MATS[s.mat].e : 0;
          if (impact > 320 * K && !s.fadeAt) Sound.land(s.mat, s.x, impact / (1400 * K));
        }
        s.vx *= 1 - Math.min(1, 8 * dt);
        // 两个最低点都贴着桌面、重心在它们中间：放稳了；否则绕接触点倒下去
        const flat = y1 - y2 < 1.5 && (s.x - x1) * (s.x - x2) <= 0;
        if (flat) s.va *= 1 - Math.min(1, 14 * dt);
        else {
          s.va += ((s.x - x1) / (s.r * s.r * 1.1 + 1)) * G * dt;
          s.va *= 1 - Math.min(1, 4 * dt);
        }
      }
      if (s.x - s.r * 0.5 < 0 && s.vx < 0) { s.x = s.r * 0.5; s.vx = -s.vx * 0.45; }
      if (s.x + s.r * 0.5 > W && s.vx > 0) { s.x = W - s.r * 0.5; s.vx = -s.vx * 0.45; }
      if (s.y > H + 200) { shards.splice(i, 1); continue; }
      if (contact && Math.abs(s.vx) < 14 * K && Math.abs(s.vy) < 40 * K && Math.abs(s.va) < 0.5) {
        s.still += dt;
        if (s.still > 0.3) { s.sleep = true; s.vx = s.vy = s.va = 0; }
      } else s.still = 0;
    }
  }

  // ---------------------------------------------------------------- 砸
  function burstParts(x, y, mat, n, speed) {
    const m = MATS[mat];
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0) + rand(-0.4, 0.4), sp = rand(120, 520) * K * speed;
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: rand(0.6, 1.3), size: rand(2, 5) * K, color: pick(m.dust), rot: rand(0, TAU), vr: rand(-12, 12), kind: 'chip' });
    }
    if (m.sparks) {
      for (let i = 0; i < n; i++) {
        const a = rand(0, TAU), sp = rand(300, 900) * K * speed;
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 200 * K, life: 0, max: rand(0.25, 0.6), size: rand(1.5, 3) * K, color: pick(['#fff3bf', '#ffd43b', '#ffffff']), kind: 'spark' });
      }
    }
  }

  function dustPuff(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0), sp = rand(40, 180) * K;
      parts.push({ x: x + rand(-10, 10), y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6, life: 0, max: rand(0.5, 0.9), size: rand(6, 13) * K, color: 'rgba(255,255,255,0.55)', kind: 'puff' });
    }
  }

  function impactMark(x, y, big) {
    const t = now();
    marks.push({ kind: 'star', x, y, t0: t, dur: big ? 150 : 95, r: (big ? 46 : 30) * K, rot: rand(0, TAU) });
    marks.push({ kind: 'ring', x, y, t0: t, dur: big ? 420 : 280, r: (big ? 60 : 34) * K });
  }

  function comicWord(x, y, text, big) {
    marks.push({ kind: 'word', text, x: clamp(x, 80, W - 80), y: Math.max(area.y + 40, y - 40 * K), t0: now(), dur: big ? 900 : 600, size: (big ? 58 : 34) * K, rot: rand(-0.18, 0.12) });
  }

  function addShake(mag, dur) {
    if (reduceMotion) return;
    if (!shake || mag >= shake.mag * (1 - (now() - shake.t0) / shake.dur)) shake = { t0: now(), dur, mag };
  }

  function hitAt(x, y, user, src) {
    const t = now();
    user.x = x; user.y = y; user.swingAt = t; user.visible = true; user.lastUse = t;
    animUntil = Math.max(animUntil, t + 400);
    let s = shardAt(x, y, false);
    if (!s && hitsObject(x, y)) { hitObject(x, y, src); return; }
    if (!s) s = shardAt(x, y, true);
    if (s) { breakShard(s, x, y, src); return; }
    if (y > floorY - 36 * K) { // 砸到桌子
      impactMark(x, floorY - 2, false);
      Sound.table(x);
      dustPuff(x, floorY, 6);
      kick(x, floorY, 110 * K, 1);
      addShake(3, 120);
      Haptics.light(src);
    } else {
      Sound.swing(x); // 挥空
    }
  }

  function hitObject(x, y, src) {
    const o = obj, t = now();
    o.hp--;
    const [lx, ly] = objectLocal(x, y);
    if (o.hp > 0) {
      addCrack(o, lx, ly);
      o.wobbleAt = t;
      impactMark(x, y, false);
      Sound.thud(x, 0.8);
      Sound.crack(o.def.mat, x);
      burstParts(x, y, o.def.mat, 10, 0.8);
      if (Math.random() < 0.6) comicWord(x, y, '咔！', false);
      addShake(4, 140);
      Haptics.hit(src);
      return;
    }
    shatterObject(x, y, lx, ly, src);
  }

  function shatterObject(x, y, lx, ly, src) {
    const o = obj, m = MATS[o.def.mat];
    const n = o.def.mat === 'glass' ? 24 : o.def.mat === 'stone' ? 14 : 19;
    const size = Math.min(o.w, o.h);
    const cells = voronoi(o.pts, seedsIn(o.pts, n, lx, ly, size * 0.22), 6);
    for (const cell of cells) {
      const s = makeShard(cell, o.tex, o.x, o.y, o.angle, o.def.mat);
      launch(s, x, y, 1, size * 0.4);
      shards.push(s);
    }
    trimShards();
    obj = null;
    lastDef = o.def;
    impactMark(x, y, true);
    Sound.thud(x, 1.1);
    Sound.shatter(o.def.mat, x);
    burstParts(x, y, o.def.mat, 26, 1.2);
    comicWord(x, y, pick(m.words), true);
    addShake(10, 320);
    Haptics.smash(src);
    state.total++;
    store.set('total', state.total);
    updateCount(true);
    if (state.total % 10 === 0) celebrate(x, y, src);
    clearTimeout(nextTimer);
    nextTimer = setTimeout(() => nextItem(false), 1600);
  }

  function breakShard(s, x, y, src) {
    const [lx, ly] = shardLocal(s, x, y);
    const minArea = 260 * K * K;
    impactMark(x, y, false);
    Sound.thud(x, 0.6);
    kick(x, y, 70 * K, 0.5);
    if (s.area > minArea) {
      const n = s.area > minArea * 6 ? 5 : s.area > minArea * 2.5 ? 4 : 3;
      const cells = voronoi(s.poly, seedsIn(s.poly, n, lx, ly, s.r * 0.5), 3);
      const i = shards.indexOf(s);
      if (i >= 0) shards.splice(i, 1);
      for (const cell of cells) {
        const ns = makeShard(cell, s.sprite, s.x, s.y, s.a, s.mat);
        ns.vx = s.vx; ns.vy = s.vy; ns.va = s.va;
        launch(ns, x, y, 0.55, s.r);
        shards.push(ns);
      }
      Sound.rebreak(s.mat, x, s.area > minArea * 4);
      burstParts(x, y, s.mat, 6, 0.6);
      addShake(2, 90);
    } else {
      const i = shards.indexOf(s);
      if (i >= 0) shards.splice(i, 1);
      burstParts(s.x, s.y, s.mat, 12, 0.7);
      dustPuff(s.x, s.y, 3);
      Sound.dust(s.mat, x);
    }
    trimShards();
    Haptics.light(src);
  }

  function celebrate(x, y, src) {
    const big = state.total % 100 === 0;
    texts.push({ text: big ? `${state.total} 件！！` : `砸碎 ${state.total} 件！`, x: W / 2, y: area.y + area.h * 0.22, t0: now() + 250, dur: big ? 1900 : 1400, size: (big ? 58 : 44) * K });
    const n = reduceMotion ? 12 : big ? 90 : 40;
    const colors = ['#ff6b4a', '#ffd43b', '#69db7c', '#4dabf7', '#b197fc', '#fffaf0', INK];
    for (let i = 0; i < n; i++) {
      const ang = rand(0, TAU), sp = rand(200, big ? 760 : 520) * K;
      confetti.push({ x: W / 2, y: area.y + area.h * 0.3, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 260 * K, rot: rand(0, TAU), vr: rand(-12, 12), w: rand(6, 11) * K, h: rand(3, 6) * K, color: pick(colors), life: 0, max: rand(1.1, 1.8) });
    }
    Sound.special(big);
    Haptics.special(src);
  }

  // 换下一件：旧的还没碎就从右边滑走；新的从上面掉下来
  function nextItem(manual) {
    clearTimeout(nextTimer);
    const t = now();
    if (obj && manual) {
      const old = obj;
      old.leaving = t;
      setTimeout(() => { if (obj === old) obj = null; }, 360);
    }
    const delay = obj && manual ? 300 : 0;
    nextTimer = setTimeout(() => {
      state.itemNo++;
      store.set('itemNo', state.itemNo);
      obj = makeObject(state.itemNo, true);
      lastDef = obj.def;
      bg = null;
      applyItem();
      animUntil = now() + 900;
    }, delay);
  }

  // ---------------------------------------------------------------- 界面
  function applyItem() {
    const def = obj ? obj.def : lastDef || OBJECTS[0];
    document.documentElement.style.setProperty('--wall', def.wall);
    if (el.theme) el.theme.setAttribute('content', def.wall);
    el.label.textContent = `第 ${state.itemNo} 件 · ${def.name}`;
  }

  function updateCount(bump) {
    el.count.textContent = state.total.toLocaleString('en-US');
    if (bump && el.countBox.animate && !reduceMotion) {
      el.countBox.animate([{ transform: 'scale(1.18) rotate(-3deg)' }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.3,1.6,.5,1)' });
    }
  }

  let toastTimer = 0;
  function toast(text, ms = 1700) {
    el.toast.textContent = text;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
  }

  let hintTimer = 0;
  function hint(text, ms, kind = 'tip') {
    el.hint.textContent = text;
    el.hint.dataset.kind = kind;
    el.hint.classList.add('show');
    clearTimeout(hintTimer);
    if (ms) hintTimer = setTimeout(() => el.hint.classList.remove('show'), ms);
  }

  function updateSoundHint() {
    if (state.started && state.sound && Sound.supported && !Sound.running) hint('🔇 点一下屏幕开启声音', 0, 'sound');
    else if (el.hint.dataset.kind === 'sound') { el.hint.classList.remove('show'); el.hint.dataset.kind = ''; }
  }

  function syncButtons() {
    el.sound.setAttribute('aria-pressed', String(state.sound));
    el.haptics.setAttribute('aria-pressed', String(state.haptics));
  }

  function toggleSound() {
    state.sound = !state.sound;
    store.set('sound', state.sound);
    syncButtons();
    if (state.sound) { Sound.unlock(); Sound.click(); }
    toast(state.sound ? '🔊 声音开啦' : '🔇 已静音', 1100);
    updateSoundHint();
  }

  function toggleHaptics(src) {
    state.haptics = !state.haptics;
    store.set('haptics', state.haptics);
    syncButtons();
    Haptics.sync();
    if (state.haptics) Haptics.hit(src);
    toast(state.haptics ? '📳 震动开啦' : '震动关掉了', 1100);
  }

  function start(how) {
    if (state.started) return;
    state.started = true;
    Sound.unlock();
    el.start.classList.add('hide');
    const tips = {
      touch: '点哪砸哪，按住连砸，碎片还能接着砸',
      mouse: '点哪砸哪，按住连砸，碎片还能接着砸',
      pad: '摇杆移动锤子，按 A 砸，按住连砸',
      key: '方向键移动锤子，空格砸，按住连砸',
    };
    hint(tips[how] || tips.touch, 5000);
    setTimeout(updateSoundHint, 500);
    dirty = true;
  }

  // 写烦恼
  const worryOpen = () => !el.worry.hidden;
  function openWorry() {
    el.worry.hidden = false;
    el.worryInput.value = state.worry;
    setTimeout(() => { try { el.worryInput.focus(); } catch { /* ignore */ } }, 60);
  }
  function closeWorry() {
    el.worry.hidden = true;
    try { el.worryInput.blur(); } catch { /* ignore */ }
  }
  function setWorry(text) {
    state.worry = text.trim().slice(0, 10);
    store.set('worry', state.worry);
    if (obj && !obj.leaving) { obj.text = worryFor(obj.n); paintObject(obj); dirty = true; }
    toast(state.worry ? `写好了：「${state.worry}」，砸吧！` : '用默认的烦恼啦', 1600);
  }
  el.worryForm.addEventListener('submit', (e) => { e.preventDefault(); setWorry(el.worryInput.value); closeWorry(); });
  el.worryRandom.addEventListener('click', () => { el.worryInput.value = pick(WORRIES); el.worryInput.focus(); });
  el.worry.addEventListener('pointerdown', (e) => { if (e.target === el.worry) closeWorry(); });

  // ---------------------------------------------------------------- 锤子（每个手指、鼠标、键盘、每个手柄各一把）
  function makeHammer(color) { return { x: W / 2, y: H / 2, visible: false, swingAt: -1e9, lastUse: -1e9, color, hold: false, next: 0 }; }
  const mouseHammer = makeHammer(PAD_COLORS[0]);
  const kbCursor = makeHammer(PAD_COLORS[0]);
  const pads = new Map();
  const touchHammers = [];

  function hammerSize() { return clamp(Math.min(W, H) / 5.6, 70, 128); }

  function drawHammer(hm, t, alpha) {
    const L = hammerSize();
    const st = t - hm.swingAt;
    // 角度：举起来 0.9 弧度，砸下去 0，回弹再举起
    let ang = 0.7;
    if (st < 70) ang = 0.9 - 0.95 * easeOutCubic(st / 70);
    else if (st < 300) ang = -0.05 + 0.75 * easeOutCubic((st - 70) / 230);
    const gx = hm.x + L, gy = hm.y - L * 0.26; // 握把位置在落点右边
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(gx, gy);
    ctx.rotate(ang);
    const hw = L * 0.07;
    ctx.lineWidth = Math.max(2, L * 0.03);
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    // 木柄
    roundRectPath(ctx, -L, -hw, L + hw, hw * 2, hw);
    ctx.fillStyle = '#d9954c'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#8c4f22'; roundRectPath(ctx, -L * 0.28, -hw * 1.15, L * 0.3, hw * 2.3, hw); ctx.fill(); ctx.stroke();
    // 锤头
    const hx = -L, hh = L * 0.26, hl = L * 0.15;
    roundRectPath(ctx, hx - hl, -hh, hl * 2, hh * 2, L * 0.04);
    const steel = ctx.createLinearGradient(hx - hl, 0, hx + hl, 0);
    steel.addColorStop(0, '#868e96'); steel.addColorStop(0.45, '#dee2e6'); steel.addColorStop(1, '#868e96');
    ctx.fillStyle = steel; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#495057';
    roundRectPath(ctx, hx - hl * 1.1, hh - L * 0.05, hl * 2.2, L * 0.07, L * 0.02); ctx.fill(); ctx.stroke();
    ctx.fillStyle = hm.color || '#ff6b4a'; // 一圈颜色区分是谁的锤子
    ctx.fillRect(hx - hl, -hh * 0.2, hl * 2, hh * 0.25);
    ctx.restore();
  }

  // ---------------------------------------------------------------- 绘制
  function drawShard(s, t, ox, oy) {
    let alpha = 1;
    if (s.fadeAt) alpha = Math.max(0, 1 - (t - s.fadeAt) / 700);
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    const ca = Math.cos(s.a), sa = Math.sin(s.a);
    ctx.setTransform(DPR * ca, DPR * sa, -DPR * sa, DPR * ca, DPR * (s.x + ox), DPR * (s.y + oy + (s.fadeAt ? (t - s.fadeAt) * 0.02 : 0)));
    ctx.drawImage(s.sprite.c, s.sprite.ox, s.sprite.oy, s.sprite.w, s.sprite.h);
    ctx.globalAlpha = 1;
  }

  function drawObject(o, t, ox, oy) {
    let x = o.x, y = o.y, sx = 1, sy = 1, a = 0;
    if (o.enterAt > 0 && !o.landed) {
      const k = clamp((t - o.enterAt) / 620, 0, 1);
      y = -o.h + (o.y + o.h) * easeOutBounce(k);
      if (k >= 1) {
        o.landed = true;
        Sound.arrive();
        dustPuff(o.x - o.w * 0.3, floorY, 4); dustPuff(o.x + o.w * 0.3, floorY, 4);
        clearLanding(o);
      }
    }
    if (o.leaving) {
      const k = clamp((t - o.leaving) / 350, 0, 1);
      x += (W / 2 + o.w) * k * k;
      a = 0.4 * k;
    }
    const wt = t - o.wobbleAt;
    if (wt < 380) { // 被砸了一下：歪一下、扁一下
      const k = wt / 380, wave = Math.sin(k * Math.PI * 4) * (1 - k);
      a += wave * 0.05; sx = 1 + wave * 0.04; sy = 1 - wave * 0.04;
    }
    o.angle = a;
    // 桌上的影子
    ctx.setTransform(DPR, 0, 0, DPR, DPR * ox, DPR * oy);
    const lift = clamp((floorY - (y + o.h / 2)) / (o.h * 2), 0, 1);
    ctx.fillStyle = `rgba(35,24,21,${0.18 * (1 - lift)})`;
    ctx.beginPath(); ctx.ellipse(x, floorY + 2, o.w * 0.42 * (1 - lift * 0.5), 7 * K, 0, 0, TAU); ctx.fill();
    // 以底边为基准缩放，压扁时看起来是被砸进桌子
    const ca = Math.cos(a), sa = Math.sin(a);
    const by = y + o.h / 2;
    ctx.setTransform(DPR * ca * sx, DPR * sa * sx, -DPR * sa * sy, DPR * ca * sy, DPR * (x + ox), DPR * (by + oy));
    ctx.drawImage(o.tex.c, o.tex.ox, o.tex.oy - o.h / 2, o.tex.w, o.tex.h);
    ctx.setTransform(DPR, 0, 0, DPR, DPR * ox, DPR * oy);
  }

  function drawParts(t) {
    for (const p of parts) {
      const k = p.life / p.max;
      ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      ctx.fillStyle = p.color;
      if (p.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = p.color; ctx.lineWidth = p.size; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      } else if (p.kind === 'puff') {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.6 + k), 0, TAU); ctx.fill();
      } else {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  function starPath(x, y, r, rot, n) {
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = rot + (i * Math.PI) / n, rr = i % 2 ? r * 0.45 : r;
      i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
  }

  function drawMarks(t) {
    for (let i = marks.length - 1; i >= 0; i--) {
      const m = marks[i], k = (t - m.t0) / m.dur;
      if (k >= 1) { marks.splice(i, 1); continue; }
      if (k < 0) continue;
      if (m.kind === 'star') { // 漫画里“砰”的爆炸星
        const r = m.r * (0.6 + 0.6 * easeOutCubic(k));
        ctx.globalAlpha = 1 - k * k;
        starPath(m.x, m.y, r, m.rot, 8);
        ctx.fillStyle = '#fffaf0'; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.stroke();
        starPath(m.x, m.y, r * 0.5, m.rot + 0.3, 8);
        ctx.fillStyle = '#ffd43b'; ctx.fill();
      } else if (m.kind === 'ring') {
        ctx.globalAlpha = 0.8 * (1 - k);
        ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r * (0.4 + 1.2 * easeOutCubic(k)), 0, TAU); ctx.stroke();
      } else if (m.kind === 'word') {
        const s = k < 0.2 ? Math.max(0.01, easeOutBack(k / 0.2, 2.6)) : 1;
        ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
        ctx.save();
        ctx.translate(m.x, m.y - 30 * K * easeOutCubic(k));
        ctx.rotate(m.rot);
        ctx.scale(s, s);
        ctx.font = textFont(m.size);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.fillStyle = INK; ctx.fillText(m.text, 4, 4);
        ctx.lineWidth = Math.max(5, m.size * 0.16); ctx.strokeStyle = INK; ctx.strokeText(m.text, 0, 0);
        ctx.fillStyle = '#ffd43b'; ctx.fillText(m.text, 0, 0);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawConfetti(t) {
    for (const c of confetti) {
      const k = c.life / c.max;
      ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.fillStyle = c.color; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    for (let i = texts.length - 1; i >= 0; i--) {
      const tx = texts[i], k = (t - tx.t0) / tx.dur;
      if (k >= 1) { texts.splice(i, 1); continue; }
      if (k < 0) continue;
      const s = k < 0.18 ? Math.max(0.01, easeOutBack(k / 0.18, 2.5)) : 1;
      ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      ctx.save();
      ctx.translate(tx.x, tx.y - 40 * K * easeOutCubic(k));
      ctx.scale(s, s); ctx.rotate(-0.05);
      ctx.font = textFont(tx.size);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.fillStyle = INK; ctx.fillText(tx.text, 4, 4);
      ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.strokeText(tx.text, 0, 0);
      ctx.fillStyle = '#fffaf0'; ctx.fillText(tx.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function hammers() {
    const list = [];
    if (mouseHammer.visible) list.push([mouseHammer, 1]);
    for (const h of touchHammers) list.push([h, h.alpha]);
    if (kbCursor.visible) list.push([kbCursor, 1]);
    for (const p of pads.values()) if (p.cur.visible) list.push([p.cur, 1]);
    return list;
  }

  function draw(t) {
    if (!bg) buildBackground();
    let ox = 0, oy = 0;
    if (shake) {
      const k = (t - shake.t0) / shake.dur;
      if (k >= 1) shake = null;
      else { ox = rand(-1, 1) * shake.mag * (1 - k); oy = rand(-1, 1) * shake.mag * (1 - k); }
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.drawImage(bg, 0, 0, W, H);
    for (const s of shards) if (s.sleep) drawShard(s, t, ox, oy);
    if (obj) drawObject(obj, t, ox, oy);
    for (const s of shards) if (!s.sleep) drawShard(s, t, ox, oy);
    ctx.setTransform(DPR, 0, 0, DPR, DPR * ox, DPR * oy);
    drawParts(t);
    drawMarks(t);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (state.started) for (const [h, a] of hammers()) drawHammer(h, t, a);
    drawConfetti(t);
  }

  function stepParts(dt) {
    const G = 1800 * K;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      if (p.kind === 'puff') { p.vx *= 1 - 3 * dt; p.vy *= 1 - 3 * dt; p.vy -= 20 * dt; }
      else { p.vy += G * dt; p.vx *= 1 - 0.8 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.rot !== undefined) p.rot += p.vr * dt;
      if (p.kind !== 'puff' && p.y > floorY) { p.y = floorY; p.vy *= -0.3; p.vx *= 0.6; }
    }
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.life += dt;
      if (c.life >= c.max) { confetti.splice(i, 1); continue; }
      c.vy += 900 * K * dt; c.vx *= 1 - 1.5 * dt; c.vy *= 1 - 1.5 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
    }
    for (let i = touchHammers.length - 1; i >= 0; i--) {
      const h = touchHammers[i];
      if (h.down) { h.alpha = 1; continue; }
      h.alpha = clamp(1 - (now() - h.lastUse - 350) / 300, 0, 1);
      if (h.alpha <= 0) touchHammers.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------- 触屏 / 鼠标
  const pointers = new Map();
  let lastPointerType = 'touch';
  const surfaces = Haptics.overlay ? [canvas, Haptics.overlay] : [canvas];

  function onPointerDown(e) {
    if (!state.started || worryOpen()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.currentTarget === canvas) e.preventDefault(); // 开关上不能阻止，否则 iPhone 不震
    lastPointerType = e.pointerType;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const t = now();
    let hm;
    if (e.pointerType === 'mouse') hm = mouseHammer;
    else {
      // 连着点就用同一把锤子；几根手指同时按才会出现几把
      hm = touchHammers.find((h) => !h.down);
      if (!hm) { hm = makeHammer('#ff6b4a'); touchHammers.push(hm); }
      hm.down = true; hm.alpha = 1;
    }
    const p = { x: e.clientX, y: e.clientY, hm, next: t + 260, src: { touch: e.pointerType !== 'mouse' }, lt: e.timeStamp };
    pointers.set(e.pointerId, p);
    kbCursor.visible = false;
    hitAt(p.x, p.y, hm, p.src);
    dirty = true;
  }

  function onPointerMove(e) {
    if (e.pointerType === 'mouse') {
      mouseHammer.x = e.clientX; mouseHammer.y = e.clientY;
      mouseHammer.visible = state.started; dirty = true;
    }
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dt = Math.max(0.008, (e.timeStamp - p.lt) / 1000);
    const vx = (e.clientX - p.x) / dt, vy = (e.clientY - p.y) / dt;
    p.lt = e.timeStamp;
    p.x = e.clientX; p.y = e.clientY;
    p.hm.x = p.x; p.hm.y = p.y;
    // 划过去：把碰到的碎片扫飞
    const reach = 36 * K;
    for (const s of shards) {
      if (s.fadeAt || Math.abs(s.x - p.x) > reach + s.r || Math.abs(s.y - p.y) > reach + s.r) continue;
      if (Math.hypot(s.x - p.x, s.y - p.y) > reach + s.r * 0.5) continue;
      s.vx = clamp(s.vx * 0.3 + vx * 0.7, -1800 * K, 1800 * K);
      s.vy = clamp(s.vy * 0.3 + Math.min(vy * 0.7, 0) - 180 * K, -1800 * K, 1800 * K);
      s.va += rand(-3, 3);
      s.sleep = false; s.still = 0;
    }
    dirty = true;
  }

  function endPointer(e) {
    const p = pointers.get(e.pointerId);
    if (p && p.hm !== mouseHammer) { p.hm.down = false; p.hm.lastUse = now(); }
    pointers.delete(e.pointerId);
  }
  for (const s of surfaces) {
    s.addEventListener('pointerdown', onPointerDown);
    s.addEventListener('pointermove', onPointerMove);
    s.addEventListener('pointerup', endPointer);
    s.addEventListener('pointercancel', endPointer);
    s.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { mouseHammer.visible = false; dirty = true; } });
    s.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---------------------------------------------------------------- 键盘
  const keys = new Set();
  const MOVE_KEYS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0] };
  const HIT_KEYS = new Set([' ', 'Enter', 'j', 'J', 'k', 'K']);

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (worryOpen()) { if (e.key === 'Escape') closeWorry(); return; }
    if (e.target && e.target.closest && e.target.closest('button, a, input') && (e.key === ' ' || e.key === 'Enter')) return;
    if (!state.started) {
      if (e.key !== 'Tab' && e.key !== 'Shift') { e.preventDefault(); start('key'); }
      return;
    }
    if (MOVE_KEYS[e.key]) {
      e.preventDefault();
      if (!kbCursor.visible) { kbCursor.visible = true; if (obj) { kbCursor.x = obj.x; kbCursor.y = obj.y; } }
      keys.add(e.key);
      return;
    }
    if (HIT_KEYS.has(e.key)) {
      e.preventDefault();
      if (!e.repeat) {
        if (!kbCursor.visible) { kbCursor.visible = true; if (obj) { kbCursor.x = obj.x; kbCursor.y = obj.y; } }
        kbCursor.hold = true; kbCursor.next = now() + 260;
        hitAt(kbCursor.x, kbCursor.y, kbCursor, { keyboard: true });
      }
      return;
    }
    if (e.key === 'n' || e.key === 'N') nextItem(true);
    else if (e.key === 'm' || e.key === 'M') toggleSound();
    else if (e.key === 'e' || e.key === 'E') { e.preventDefault(); openWorry(); }
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.key);
    if (HIT_KEYS.has(e.key)) kbCursor.hold = false;
  });
  window.addEventListener('blur', () => { keys.clear(); kbCursor.hold = false; });

  function moveCursor(cur, vx, vy, dt) {
    cur.x = clamp(cur.x + vx * dt, 0, W);
    cur.y = clamp(cur.y + vy * dt, area.y, floorY + 10);
    dirty = true;
  }

  // ---------------------------------------------------------------- 手柄
  function readPads(dt, t) {
    let list = [];
    try { list = navigator.getGamepads ? navigator.getGamepads() || [] : []; } catch { return; }
    const seen = new Set();
    for (const gp of list) {
      if (!gp || !gp.connected) continue;
      seen.add(gp.index);
      let p = pads.get(gp.index);
      if (!p) {
        const n = pads.size + 1;
        p = { n, cur: makeHammer(PAD_COLORS[(n - 1) % PAD_COLORS.length]), prev: [] };
        p.cur.x = W / 2 + (n - 1) * 60; p.cur.y = obj ? obj.y : H / 2;
        pads.set(gp.index, p);
        toast(`🎮 手柄 ${n} 已连接`);
      }
      const btn = gp.buttons.map((b) => !!b && (b.pressed || b.value > 0.5));
      const edge = (i) => btn[i] && !p.prev[i];
      const src = { gamepad: gp };
      const cur = p.cur;
      if (!state.started) {
        if (btn.some((v, i) => v && !p.prev[i])) { start('pad'); cur.visible = true; }
        p.prev = btn;
        continue;
      }
      if (worryOpen()) { if (edge(1)) closeWorry(); p.prev = btn; continue; }
      let ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (gp.mapping === 'standard') { ax += gp.axes[2] || 0; ay += gp.axes[3] || 0; }
      if (btn[12]) ay -= 1;
      if (btn[13]) ay += 1;
      if (btn[14]) ax -= 1;
      if (btn[15]) ax += 1;
      const mag = Math.hypot(ax, ay);
      if (mag > 0.2) {
        const m = Math.min(1, (mag - 0.2) / 0.8);
        const speed = Math.min(W, H) * 1.6 * m * m + 80 * m;
        moveCursor(cur, (ax / mag) * speed, (ay / mag) * speed, dt);
        cur.visible = true;
      }
      const holding = HIT_BUTTONS.some((i) => btn[i]);
      if (HIT_BUTTONS.some(edge)) { cur.visible = true; cur.next = t + 260; hitAt(cur.x, cur.y, cur, src); }
      else if (holding && t >= cur.next) { cur.next = t + 170; hitAt(cur.x, cur.y, cur, src); }
      if (edge(1) || edge(8)) nextItem(true);
      if (edge(9)) toggleSound();
      p.prev = btn;
    }
    for (const [i, p] of pads) if (!seen.has(i)) { pads.delete(i); toast(`手柄 ${p.n} 断开了`); dirty = true; }
  }

  // ---------------------------------------------------------------- 帧循环
  let lastT = now();
  let layoutCheckAt = 0;
  function frame() {
    requestAnimationFrame(frame);
    const t = now();
    const dt = Math.min(0.033, (t - lastT) / 1000);
    lastT = t;
    if (t >= layoutCheckAt) {
      layoutCheckAt = t + 250;
      if (readLayout().key !== area.key) onResize();
    }
    readPads(dt, t);
    // 键盘移动
    let kx = 0, ky = 0;
    for (const k of keys) { const d = MOVE_KEYS[k]; if (d) { kx += d[0]; ky += d[1]; } }
    if (kx || ky) { const m = Math.hypot(kx, ky), sp = Math.min(W, H) * 0.9; moveCursor(kbCursor, (kx / m) * sp, (ky / m) * sp, dt); }
    // 按住连砸
    for (const p of pointers.values()) if (t >= p.next) { p.next = t + 170; hitAt(p.x, p.y, p.hm, p.src); }
    if (kbCursor.hold && t >= kbCursor.next) { kbCursor.next = t + 170; hitAt(kbCursor.x, kbCursor.y, kbCursor, { keyboard: true }); }
    stepShards(dt);
    stepParts(dt);
    const moving = shards.some((s) => !s.sleep || s.fadeAt) || parts.length || marks.length || confetti.length || texts.length;
    const objAnim = obj && (!obj.landed || obj.leaving || t - obj.wobbleAt < 400);
    if (dirty || moving || objAnim || shake || t < animUntil || touchHammers.length || pointers.size) {
      draw(t);
      dirty = false;
    }
  }

  // ---------------------------------------------------------------- 尺寸变化
  let resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    const oldW = W, oldFloor = floorY;
    setupCanvas();
    layout();
    if (obj) resizeObject(obj);
    if (oldW) {
      for (const s of shards) { s.x *= W / oldW; s.y += floorY - oldFloor; s.sleep = false; s.still = 0; }
    }
    for (const h of [mouseHammer, kbCursor, ...[...pads.values()].map((p) => p.cur)]) { h.x = clamp(h.x, 0, W); h.y = clamp(h.y, 0, H); }
    dirty = true;
  }
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(onResize, 120); });
  const relayoutIfMoved = () => { if (area && readLayout().key !== area.key) onResize(); };
  window.addEventListener('load', relayoutIfMoved);

  // ---------------------------------------------------------------- 启动
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, () => { Sound.unlock(); }, { capture: true, passive: true });
  }
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  el.start.addEventListener('click', (e) => {
    if (e.target.closest('a')) return; // 点“去玩啵啵”就直接跳转
    start(lastPointerType === 'mouse' ? 'mouse' : 'touch');
  });
  el.start.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType; });
  el.sound.addEventListener('click', () => { toggleSound(); el.sound.blur(); });
  el.haptics.addEventListener('click', () => { toggleHaptics({ touch: lastPointerType !== 'mouse' }); el.haptics.blur(); });
  el.write.addEventListener('click', () => { openWorry(); });
  el.next.addEventListener('click', () => { nextItem(true); el.next.blur(); });
  for (const b of [el.sound, el.haptics, el.write, el.next]) b.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType; Sound.click(); });

  setupCanvas();
  layout();
  if (Haptics.overlay) { el.hud.parentNode.insertBefore(Haptics.overlay, el.hud); Haptics.place(area); }
  Haptics.sync();
  kbCursor.x = W / 2; kbCursor.y = H / 2;
  obj = makeObject(state.itemNo, true);
  obj.enterAt = now() + 300;
  lastDef = obj.def;
  applyItem();
  updateCount(false);
  syncButtons();
  if (document.fonts && document.fonts.load) {
    document.fonts.load(textFont(40)).then(() => { if (obj) paintObject(obj); dirty = true; relayoutIfMoved(); }).catch(() => {});
  }
  requestAnimationFrame(frame);

  // 方便调试：在控制台看状态
  window.__kacha = {
    state, shards, parts, OBJECTS, Sound, Synth, hitAt, nextItem, kbCursor, pads, mouseHammer,
    get obj() { return obj; }, get floorY() { return floorY; }, get area() { return area; },
  };
})();
