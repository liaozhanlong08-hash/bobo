/*
 * 啵啵 · 无限泡泡纸
 * 纯原生：Canvas 2D 画面 + Web Audio 合成音效 + Pointer / Gamepad / 键盘输入。
 * 没有依赖、没有构建步骤，直接丢到 GitHub Pages 就能玩。
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------- 小工具
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const now = () => performance.now();
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeOutBack = (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
  const $ = (s) => document.querySelector(s);

  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('bobo.' + k); return v === null ? d : JSON.parse(v); } catch { return d; }
    },
    set(k, v) { try { localStorage.setItem('bobo.' + k, JSON.stringify(v)); } catch { /* 隐私模式 */ } },
  };

  const FLAVORS = [
    { name: '橘子味', color: '#ff7a3d' },
    { name: '柠檬味', color: '#f7b928' },
    { name: '薄荷味', color: '#22b893' },
    { name: '汽水味', color: '#3d8cf0' },
    { name: '葡萄味', color: '#8462f0' },
    { name: '樱花味', color: '#f2709c' },
    { name: '西瓜味', color: '#ef4f55' },
    { name: '抹茶味', color: '#74ad2f' },
  ];
  const INK = '#231815';
  const PAD_COLORS = ['#fffaf0', '#ffe14d', '#7df0ff', '#ff9ad5'];
  const POP_BUTTONS = [0, 1, 2, 3, 4, 5, 6, 7]; // A B X Y LB RB LT RT 都能捏
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- 状态
  const state = {
    total: store.get('total', 0),
    sheetNo: store.get('sheetNo', 0) + 1,
    sound: store.get('sound', true),
    haptics: store.get('haptics', true),
    started: false,
  };
  store.set('sheetNo', state.sheetNo);

  const canvas = $('#stage');
  const ctx = canvas.getContext('2d');
  const el = {
    hud: $('.hud'), bar: $('.bar'), count: $('#count'), countBox: $('.count'), sheet: $('#sheet-label'),
    toast: $('#toast'), hint: $('#hint'), start: $('#start'),
    sound: $('#btn-sound'), haptics: $('#btn-haptics'), next: $('#btn-new'), go: $('#btn-start'),
    theme: document.querySelector('meta[name="theme-color"]'),
  };

  let W = 0, H = 0, DPR = 1;
  let geo = null;        // 泡泡网格几何
  let sprites = null;    // 预渲染贴图
  let sheet = null;      // 当前这张泡泡纸
  let transition = null; // 换纸时的圆形擦除动画
  let dirty = true;
  let animUntil = 0;
  let nextTimer = 0;
  let hover = null;      // 鼠标悬停位置
  let shake = null;
  const rings = [], specks = [], confetti = [], texts = [];
  const sweep = { t0: now() + 3000, dur: 1800 };

  // ---------------------------------------------------------------- 声音（全部现场合成，不需要音频文件）
  const Sound = (() => {
    let ac = null, out = null, noise = null, canPan = false;
    const AC = window.AudioContext || window.webkitAudioContext;

    function init() {
      if (ac || !AC) return ac;
      try { ac = new AC({ latencyHint: 'interactive' }); } catch { ac = new AC(); }
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 5;
      comp.attack.value = 0.002; comp.release.value = 0.15;
      out = ac.createGain();
      out.gain.value = 0.9;
      out.connect(comp);
      comp.connect(ac.destination);
      const len = Math.floor(ac.sampleRate * 1.0);
      noise = ac.createBuffer(1, len, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      canPan = typeof ac.createStereoPanner === 'function';
      ac.onstatechange = updateSoundHint;
      return ac;
    }

    function unlock() {
      const a = init();
      if (!a || a.state === 'running') return;
      a.resume().catch(() => {});
      try { // 老 iOS 需要在手势里真的播点东西
        const s = a.createBufferSource();
        s.buffer = a.createBuffer(1, 1, 22050);
        s.connect(a.destination);
        s.start(0);
      } catch { /* ignore */ }
    }

    const ready = () => state.sound && ac && ac.state === 'running';

    function dest(pan) {
      if (!canPan || !pan) return out;
      const p = ac.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      p.connect(out);
      return p;
    }

    function env(g, t, peak, attack, decay) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    }

    function burst(t, to, { freq, q = 1, type = 'bandpass', peak = 0.8, attack = 0.001, decay = 0.05 }) {
      const src = ac.createBufferSource();
      src.buffer = noise;
      const f = ac.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ac.createGain();
      env(g, t, peak, attack, decay);
      src.connect(f); f.connect(g); g.connect(to);
      src.start(t, Math.random() * (noise.duration - 0.3), attack + decay + 0.03);
    }

    function tone(t, to, { type = 'sine', f0, f1, glide, dur, peak = 0.3, attack = 0.003 }) {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + (glide || dur));
      const g = ac.createGain();
      env(g, t, peak, attack, dur);
      o.connect(g); g.connect(to);
      o.start(t);
      o.stop(t + attack + dur + 0.05);
    }

    return {
      unlock,
      get supported() { return !!AC; },
      get running() { return !!ac && ac.state === 'running'; },

      pop(pan = 0, power = 1) {
        if (!ready()) return;
        const t = ac.currentTime + 0.002, to = dest(pan);
        burst(t, to, { freq: rand(1100, 2600), q: rand(0.8, 1.6), peak: 0.85 * power, decay: rand(0.03, 0.065) });
        burst(t, to, { freq: rand(4500, 7500), type: 'highpass', q: 0.7, peak: 0.3 * power, decay: 0.012 });
        tone(t, to, { f0: rand(260, 430), f1: rand(70, 110), glide: 0.05, dur: 0.06, peak: 0.32 * power });
      },

      crinkle(pan = 0, power = 1) {
        if (!ready()) return;
        const to = dest(pan);
        let t = ac.currentTime + 0.002;
        const n = 3 + ((Math.random() * 3) | 0);
        for (let i = 0; i < n; i++) {
          burst(t, to, { freq: rand(2800, 6500), q: rand(1, 3), peak: rand(0.07, 0.16) * power, decay: rand(0.005, 0.014) });
          t += rand(0.012, 0.04);
        }
      },

      special(big) {
        if (!ready()) return;
        const t = ac.currentTime + 0.01, to = out;
        const kind = big ? 'fanfare' : ['boing', 'chime', 'slide', 'bloop'][(Math.random() * 4) | 0];
        if (kind === 'boing') {
          const o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain(), g = ac.createGain();
          lfo.frequency.value = 14; lg.gain.value = 45;
          lfo.connect(lg); lg.connect(o.frequency);
          o.frequency.setValueAtTime(170, t);
          o.frequency.exponentialRampToValueAtTime(520, t + 0.45);
          env(g, t, 0.45, 0.01, 0.55);
          o.connect(g); g.connect(to);
          o.start(t); lfo.start(t); o.stop(t + 0.65); lfo.stop(t + 0.65);
        } else if (kind === 'chime') {
          [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(t + i * 0.07, to, { type: 'triangle', f0: f, dur: 0.35, peak: 0.25 }));
        } else if (kind === 'slide') {
          tone(t, to, { f0: 480, f1: 1800, glide: 0.3, dur: 0.38, peak: 0.28 });
        } else if (kind === 'bloop') {
          [0, 0.09, 0.18].forEach((d, i) => tone(t + d, to, { f0: 300 + i * 160, f1: 900 + i * 300, glide: 0.06, dur: 0.1, peak: 0.32 }));
        } else {
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(t + i * 0.09, to, { type: 'square', f0: f, dur: 0.2, peak: 0.1 }));
          tone(t + 0.45, to, { type: 'triangle', f0: 1046.5, dur: 0.8, peak: 0.25 });
        }
      },

      complete() {
        if (!ready()) return;
        const t = ac.currentTime + 0.01;
        [659.25, 783.99, 987.77, 1318.5].forEach((f, i) => tone(t + i * 0.08, out, { type: 'triangle', f0: f, dur: 0.4, peak: 0.24 }));
      },

      whoosh() {
        if (!ready()) return;
        const t = ac.currentTime + 0.01;
        const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
        src.buffer = noise;
        f.type = 'bandpass'; f.Q.value = 0.9;
        f.frequency.setValueAtTime(300, t);
        f.frequency.exponentialRampToValueAtTime(2400, t + 0.35);
        f.frequency.exponentialRampToValueAtTime(500, t + 0.7);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22, t + 0.2);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
        src.connect(f); f.connect(g); g.connect(out);
        src.start(t, 0, 0.75);
      },

      click() {
        if (!ready()) return;
        tone(ac.currentTime + 0.002, out, { type: 'triangle', f0: 1700, f1: 1100, dur: 0.035, peak: 0.12 });
      },
    };
  })();

  // ---------------------------------------------------------------- 震动
  // 安卓：Vibration API。时长太短（10ms 以下）很多手机的马达根本转不起来，所以不要太短。
  // iPhone：iOS 从来没有 Vibration API。网页唯一能用的触感，是原生开关 <input type="checkbox" switch>
  //   被拨动时系统“哒”的一下（iOS 18 起）。iOS 26.5 起只有手指直接点到开关才会震，用脚本点不行。
  //   所以在泡泡区域上面盖一个看不见的原生开关：点泡泡其实点在开关上，松手时系统震一下，
  //   触摸事件照样冒泡给游戏处理。滑动不算“点”，开关不会被拨动，所以 iPhone 上滑动没有震动。
  // 手柄：Gamepad 的 vibrationActuator。
  const Haptics = (() => {
    const canVibrate = typeof navigator.vibrate === 'function';
    const isIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let overlay = null;
    if (isIOS && !canVibrate) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', ''); // iOS 17.4 以前不认识 switch，就是个看不见的普通复选框，不影响玩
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

    function fire(src, level) {
      if (!state.haptics || !src) return;
      const t = now();
      if (level < 2 && t - last < 40) return;
      last = t;
      if (src.gamepad) {
        if (level === 0) rumble(src.gamepad, 25, 0.0, 0.25);
        else if (level === 1) rumble(src.gamepad, 45, 0.25, 0.6);
        else rumble(src.gamepad, 320, 0.8, 1.0);
      } else if (src.touch && canVibrate) {
        try { navigator.vibrate(level === 0 ? 15 : level === 1 ? 28 : [40, 50, 70]); } catch { /* ignore */ }
      }
      // iPhone 的震动由手指直接点开关产生，这里不用做事
    }

    return {
      light: (src) => fire(src, 0),
      pop: (src) => fire(src, 1),
      special: (src) => fire(src, 2),
      overlay,
      // 只盖住泡泡纸那一块，点空白处不会震
      place(f) {
        if (!overlay) return;
        const s = overlay.style;
        s.left = f.x + 'px'; s.top = f.y + 'px'; s.width = f.w + 'px'; s.height = f.h + 'px';
      },
      sync() { if (overlay) overlay.hidden = !state.haptics; },
    };
  })();

  // ---------------------------------------------------------------- 画布与网格
  function setupCanvas() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
  }

  function computeGeometry() {
    const cs = getComputedStyle(el.hud);
    const padL = parseFloat(cs.paddingLeft) || 12;
    const padR = parseFloat(cs.paddingRight) || 12;
    const lay = readLayout();
    const top = lay.top + 8;
    const bottom = lay.bottom - 4;
    const area = { x: padL, y: top, w: Math.max(160, W - padL - padR), h: Math.max(160, bottom - top) };
    const coarse = matchMedia('(pointer: coarse)').matches;
    const target = clamp(Math.min(W, H) / (coarse ? 6.4 : 8), 52, 88);
    const inset = 12;
    const iw = area.w - inset * 2, ih = area.h - inset * 2;
    const cols = Math.max(3, Math.round(iw / target - 0.5));
    let sx = iw / (cols + 0.5);
    let r = sx * 0.45;
    let sy = sx * 0.866;
    // 高度太矮时按高度缩
    const minRows = 3;
    if ((minRows - 1) * sy + 2 * r > ih) {
      sx = ih / ((minRows - 1) * 0.866 + 0.9);
      r = sx * 0.45; sy = sx * 0.866;
    }
    const rows = Math.max(minRows, Math.floor((ih - 2 * r) / sy) + 1);
    const usedW = (cols - 0.5) * sx + 2 * r;
    const usedH = (rows - 1) * sy + 2 * r;
    const ox = area.x + (area.w - usedW) / 2 + r;
    const oy = area.y + (area.h - usedH) / 2 + r;
    const pad = r * 0.42;
    const film = { x: ox - r - pad, y: oy - r - pad, w: usedW + pad * 2, h: usedH + pad * 2, rad: r * 0.7 };
    return { r, sx, sy, cols, rows, ox, oy, film, key: lay.key };
  }

  // 泡泡区域夹在顶栏和底栏之间，所以要量这两条栏的位置。
  // Safari 可能在样式表生效前就运行脚本，这时量到的是没排版的页面；
  // 字体加载完、地址栏伸缩也可能改变布局却不触发 resize。所以记下这次量到的值，之后定时比对。
  function readLayout() {
    const top = Math.round(el.hud.getBoundingClientRect().bottom);
    const bottom = Math.round(el.bar.getBoundingClientRect().top);
    return { top, bottom, key: `${window.innerWidth}x${window.innerHeight}:${top}:${bottom}` };
  }

  function buildSheet(flavor, origin, start) {
    const { cols, rows, ox, oy, sx, sy } = geo;
    const speed = maxDist(origin.x, origin.y) / 650;
    const bubbles = [];
    for (let rr = 0; rr < rows; rr++) {
      for (let cc = 0; cc < cols; cc++) {
        const x = ox + cc * sx + (rr & 1 ? sx / 2 : 0);
        const y = oy + rr * sy;
        bubbles.push({
          row: rr, col: cc, x, y,
          popped: false, popAt: 0, wobbleAt: -1e9, variant: 0, cos: 1, sin: 0,
          appearAt: start + Math.hypot(x - origin.x, y - origin.y) / speed,
        });
      }
    }
    return { flavor, bubbles, remaining: bubbles.length, speed };
  }

  function repositionSheet(sh) {
    const { ox, oy, sx, sy } = geo;
    for (const b of sh.bubbles) {
      b.x = ox + b.col * sx + (b.row & 1 ? sx / 2 : 0);
      b.y = oy + b.row * sy;
    }
  }

  // 行列数变了（转屏、手机地址栏伸缩）：按行列把已捏的泡泡搬到新网格，多出来的新泡泡长出来
  function relayoutSheet(old) {
    const t = now();
    const sh = buildSheet(old.flavor, { x: W / 2, y: H / 2 }, t);
    const prev = new Map(old.bubbles.map((b) => [b.row * 4096 + b.col, b]));
    let remaining = 0;
    for (const b of sh.bubbles) {
      const o = prev.get(b.row * 4096 + b.col);
      if (o) {
        b.popped = o.popped; b.popAt = o.popAt; b.variant = o.variant; b.cos = o.cos; b.sin = o.sin;
        b.appearAt = Math.min(o.appearAt, t - 1000);
      }
      if (!b.popped) remaining++;
    }
    sh.remaining = remaining;
    return sh;
  }

  function maxDist(x, y) {
    return Math.max(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y)) + 20;
  }

  // 找离 (x, y) 最近的泡泡（只看附近 3×3 格子；点在网格外时贴着最近的边找）
  function bubbleAt(x, y, maxD) {
    if (!sheet) return null;
    const { ox, oy, sx, sy, cols, rows } = geo;
    const r0 = clamp(Math.round((y - oy) / sy), 0, rows - 1);
    let best = null, bd = maxD * maxD;
    for (let rr = r0 - 1; rr <= r0 + 1; rr++) {
      if (rr < 0 || rr >= rows) continue;
      const off = rr & 1 ? sx / 2 : 0;
      const c0 = clamp(Math.round((x - ox - off) / sx), 0, cols - 1);
      for (let cc = c0 - 1; cc <= c0 + 1; cc++) {
        if (cc < 0 || cc >= cols) continue;
        const b = sheet.bubbles[rr * cols + cc];
        const dx = b.x - x, dy = b.y - y, d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = b; }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- 预渲染贴图
  function makeCanvas(size) {
    const c = document.createElement('canvas');
    c.width = c.height = Math.ceil(size * DPR);
    const g = c.getContext('2d');
    g.scale(DPR, DPR);
    g.translate(size / 2, size / 2);
    return { c, g, size };
  }

  function buildSprites() {
    const r = geo.r;
    const size = r * 2.7;

    // 完好的泡泡：半透明穹顶 + 高光 + 投影
    const bub = makeCanvas(size);
    {
      const g = bub.g;
      g.save();
      g.translate(r * 0.1, r * 0.16);
      const sh = g.createRadialGradient(0, 0, r * 0.55, 0, 0, r * 1.15);
      sh.addColorStop(0, 'rgba(35,24,21,0.22)');
      sh.addColorStop(1, 'rgba(35,24,21,0)');
      g.fillStyle = sh;
      g.beginPath(); g.arc(0, 0, r * 1.15, 0, TAU); g.fill();
      g.restore();

      const body = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r);
      body.addColorStop(0, 'rgba(255,255,255,0.62)');
      body.addColorStop(0.38, 'rgba(255,255,255,0.2)');
      body.addColorStop(0.78, 'rgba(255,255,255,0.12)');
      body.addColorStop(1, 'rgba(255,255,255,0.5)');
      g.fillStyle = body;
      g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();

      const shade = g.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.4, 0, 0, r);
      shade.addColorStop(0, 'rgba(35,24,21,0)');
      shade.addColorStop(0.8, 'rgba(35,24,21,0.04)');
      shade.addColorStop(1, 'rgba(35,24,21,0.16)');
      g.fillStyle = shade;
      g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();

      g.lineWidth = Math.max(1, r * 0.05);
      g.strokeStyle = 'rgba(255,255,255,0.7)';
      g.beginPath(); g.arc(0, 0, r - g.lineWidth / 2, 0, TAU); g.stroke();

      g.save();
      g.translate(-r * 0.36, -r * 0.4);
      g.rotate(-0.75);
      g.scale(1, 0.6);
      const hl = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.38);
      hl.addColorStop(0, 'rgba(255,255,255,0.95)');
      hl.addColorStop(0.6, 'rgba(255,255,255,0.5)');
      hl.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = hl;
      g.beginPath(); g.arc(0, 0, r * 0.38, 0, TAU); g.fill();
      g.restore();

      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.beginPath(); g.arc(-r * 0.47, -r * 0.5, r * 0.075, 0, TAU); g.fill();

      g.strokeStyle = 'rgba(255,255,255,0.45)';
      g.lineWidth = r * 0.07;
      g.lineCap = 'round';
      g.beginPath(); g.arc(0, 0, r * 0.72, 0.12 * Math.PI, 0.42 * Math.PI); g.stroke();
    }

    // 捏扁的泡泡：塌下去的薄膜，几道横穿的折痕 + 一道裂口，做几种变体随机用
    const popped = [];
    for (let v = 0; v < 6; v++) {
      const p = makeCanvas(size);
      const g = p.g;
      const n = 18;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const rr = r * rand(0.84, 0.95);
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      const outline = () => {
        g.beginPath();
        pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.closePath();
      };
      outline();
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fill();

      g.save();
      outline();
      g.clip();
      const sheen = g.createRadialGradient(-r * 0.4, -r * 0.4, 0, -r * 0.4, -r * 0.4, r * 0.75);
      sheen.addColorStop(0, 'rgba(255,255,255,0.22)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sheen;
      g.fillRect(-r, -r, r * 2, r * 2);

      // 折痕：从一边穿到另一边的弯线，带一点暗边显得有起伏
      g.lineCap = 'round';
      const folds = 2 + ((Math.random() * 2) | 0);
      for (let k = 0; k < folds; k++) {
        const a = rand(0, Math.PI), d = rand(-0.45, 0.45) * r;
        const ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
        const half = Math.sqrt(Math.max(0, r * r * 0.8 - d * d));
        const bend = rand(-0.18, 0.18) * r;
        const x0 = nx * d - ux * half, y0 = ny * d - uy * half;
        const x1 = nx * d + ux * half, y1 = ny * d + uy * half;
        const cx = nx * (d + bend), cy = ny * (d + bend);
        for (const [col, o, lw] of [['rgba(35,24,21,0.09)', 1, 1.6], ['rgba(255,255,255,0.34)', 0, 1]]) {
          g.beginPath();
          g.moveTo(x0 + o, y0 + o);
          g.quadraticCurveTo(cx + o, cy + o, x1 + o, y1 + o);
          g.strokeStyle = col;
          g.lineWidth = Math.max(0.8, r * 0.028) * lw;
          g.stroke();
        }
      }

      // 裂口：中间附近一道短短的锯齿缝
      const sa = rand(0, TAU), sl = r * rand(0.25, 0.4);
      const sx0 = rand(-0.15, 0.15) * r, sy0 = rand(-0.15, 0.15) * r;
      const slit = [];
      for (let i = 0; i <= 4; i++) {
        const t2 = i / 4 - 0.5, j = i % 2 ? rand(0.04, 0.08) * r : 0;
        slit.push([sx0 + Math.cos(sa) * sl * t2 - Math.sin(sa) * j, sy0 + Math.sin(sa) * sl * t2 + Math.cos(sa) * j]);
      }
      for (const [col, o, lw] of [['rgba(35,24,21,0.18)', 0.8, 2], ['rgba(255,255,255,0.5)', 0, 1]]) {
        g.beginPath();
        slit.forEach(([x, y], i) => (i ? g.lineTo(x + o, y + o) : g.moveTo(x + o, y + o)));
        g.strokeStyle = col;
        g.lineWidth = Math.max(0.8, r * 0.03) * lw;
        g.lineJoin = 'round';
        g.stroke();
      }
      g.restore();

      outline();
      g.lineJoin = 'round';
      g.lineWidth = Math.max(1, r * 0.035);
      g.strokeStyle = 'rgba(255,255,255,0.4)';
      g.stroke();
      popped.push(p);
    }

    // 泡泡纸底膜
    const f = geo.film;
    const film = document.createElement('canvas');
    const fpad = 14;
    film.width = Math.ceil((f.w + fpad * 2) * DPR);
    film.height = Math.ceil((f.h + fpad * 2) * DPR);
    {
      const g = film.getContext('2d');
      g.scale(DPR, DPR);
      g.translate(fpad, fpad);
      roundRectPath(g, 3, 5, f.w, f.h, f.rad);
      g.fillStyle = 'rgba(35,24,21,0.12)';
      g.fill();
      roundRectPath(g, 0, 0, f.w, f.h, f.rad);
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = 'rgba(255,255,255,0.45)';
      g.stroke();
    }
    sprites = { bubble: bub, popped, film, fpad };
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

  // ---------------------------------------------------------------- 捏
  function pop(b, src) {
    const t = now();
    if (!b || t < b.appearAt) return false;
    if (b.popped) { crinkle(b, src, 1); return false; }
    b.popped = true;
    b.popAt = t;
    b.variant = (Math.random() * sprites.popped.length) | 0;
    const a = rand(0, TAU);
    b.cos = Math.cos(a); b.sin = Math.sin(a);
    sheet.remaining--;
    state.total++;
    animUntil = Math.max(animUntil, t + 420);

    rings.push({ x: b.x, y: b.y, t0: t, dur: 280 });
    const n = reduceMotion ? 3 : 7;
    for (let i = 0; i < n; i++) {
      const ang = rand(0, TAU), sp = rand(60, 240);
      specks.push({ x: b.x, y: b.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0, max: rand(0.3, 0.55), size: rand(1.4, 3.4) });
    }

    Sound.pop(((b.x / W) * 2 - 1) * 0.6, rand(0.85, 1.05));
    Haptics.pop(src);
    updateCount(true);
    saveSoon();

    if (state.total % 100 === 0) celebrate(b, src);
    checkComplete(b.x, b.y);
    return true;
  }

  function checkComplete(x, y) {
    if (sheet.remaining > 0) return;
    clearTimeout(nextTimer);
    nextTimer = setTimeout(() => {
      Sound.complete();
      toast('这张捏完啦！换一张～');
      nextTimer = setTimeout(() => nextSheet(x, y), 650);
    }, 380);
  }

  function crinkle(b, src, power) {
    const t = now();
    if (t - b.wobbleAt < 140) return;
    b.wobbleAt = t;
    animUntil = Math.max(animUntil, t + 260);
    Sound.crinkle(((b.x / W) * 2 - 1) * 0.6, power);
    if (power >= 1) Haptics.light(src);
  }

  function celebrate(b, src) {
    const big = state.total % 1000 === 0;
    texts.push({ text: big ? `${state.total} 啵！！` : `${state.total} 啵！`, x: b.x, y: b.y - geo.r, t0: now(), dur: big ? 1700 : 1150, size: big ? 54 : 40 });
    const n = reduceMotion ? 12 : big ? 90 : 36;
    const colors = [...FLAVORS.map((f) => f.color), '#fffaf0', INK];
    for (let i = 0; i < n; i++) {
      const ang = rand(0, TAU), sp = rand(180, big ? 720 : 460);
      confetti.push({
        x: b.x, y: b.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 220,
        rot: rand(0, TAU), vr: rand(-12, 12), w: rand(5, 10), h: rand(3, 6),
        color: colors[(Math.random() * colors.length) | 0], life: 0, max: rand(1, 1.7),
      });
    }
    Sound.special(big);
    Haptics.special(src);
    if (big && !reduceMotion) shake = { t0: now(), dur: 420, mag: 9 };
  }

  function nextSheet(x, y) {
    clearTimeout(nextTimer);
    const prev = sheet; // 正在换纸时再换，直接从当前这张开始
    const options = FLAVORS.filter((f) => f !== prev.flavor);
    const flavor = options[(Math.random() * options.length) | 0];
    const t = now();
    state.sheetNo++;
    store.set('sheetNo', state.sheetNo);
    sheet = buildSheet(flavor, { x, y }, t);
    transition = { from: prev, x, y, t0: t, speed: sheet.speed, maxR: maxDist(x, y) };
    animUntil = Math.max(animUntil, t + 1200);
    Sound.whoosh();
    applyFlavor();
    for (const cur of cursors()) cur.lastB = null;
  }

  // ---------------------------------------------------------------- 界面
  function applyFlavor() {
    const c = sheet.flavor.color;
    document.documentElement.style.setProperty('--sheet', c);
    if (el.theme) el.theme.setAttribute('content', c);
    el.sheet.textContent = `第 ${state.sheetNo} 张 · ${sheet.flavor.name}`;
  }

  function updateCount(bump) {
    el.count.textContent = state.total.toLocaleString('en-US');
    if (bump && el.countBox.animate && !reduceMotion) {
      el.countBox.animate([{ transform: 'scale(1.14) rotate(-2deg)' }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.3,1.6,.5,1)' });
    }
  }

  let saveTimer = 0;
  function saveSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = 0; store.set('total', state.total); }, 600);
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
    if (state.started && state.sound && Sound.supported && !Sound.running) {
      hint('🔇 点一下屏幕开启声音', 0, 'sound');
    } else if (el.hint.dataset.kind === 'sound') {
      el.hint.classList.remove('show');
      el.hint.dataset.kind = '';
    }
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
    if (state.haptics) Haptics.pop(src);
    toast(state.haptics ? '📳 震动开啦' : '震动关掉了', 1100);
  }

  function start(how) {
    if (state.started) return;
    state.started = true;
    Sound.unlock();
    el.start.classList.add('hide');
    const tips = {
      touch: '按住滑过去，可以连着捏',
      mouse: '按住鼠标划过去，可以连着捏',
      pad: '按住 A 再推摇杆，一路捏过去',
      key: '按住空格 + 方向键，一路捏过去',
    };
    hint(tips[how] || tips.touch, 5000);
    setTimeout(updateSoundHint, 500);
    dirty = true;
  }

  // ---------------------------------------------------------------- 触屏 / 鼠标
  const pointers = new Map();
  let lastPointerType = 'touch';
  // iPhone 上手指落在隐形开关上，事件从开关发出；其他设备直接落在画布上。两边用同一套处理。
  const touchSurfaces = Haptics.overlay ? [canvas, Haptics.overlay] : [canvas];

  function onPointerDown(e) {
    if (!state.started) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 画布上阻止默认行为（防止鼠标拖选）；开关上不能阻止，否则松手时开关不会被拨动，也就不会震
    if (e.currentTarget === canvas) e.preventDefault();
    lastPointerType = e.pointerType;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = { x: e.clientX, y: e.clientY, lastB: null, src: { touch: e.pointerType !== 'mouse' } };
    pointers.set(e.pointerId, p);
    kbCursor.visible = false;
    const b = bubbleAt(p.x, p.y, geo.sx * 0.62);
    if (b) { p.lastB = b; pop(b, p.src); }
    dirty = true;
  }

  function onPointerMove(e) {
    if (e.pointerType === 'mouse') { hover = { x: e.clientX, y: e.clientY }; dirty = true; }
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ce of list.length ? list : [e]) dragTo(p, ce.clientX, ce.clientY);
  }

  const endPointer = (e) => pointers.delete(e.pointerId);
  for (const s of touchSurfaces) {
    s.addEventListener('pointerdown', onPointerDown);
    s.addEventListener('pointermove', onPointerMove);
    s.addEventListener('pointerup', endPointer);
    s.addEventListener('pointercancel', endPointer);
    s.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { hover = null; dirty = true; } });
    s.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // 沿移动路径按小步长检测，手指划得再快、掉帧再厉害也不会漏泡泡（触屏和手柄共用）
  function swipePath(h, fx, fy, tx, ty, src) {
    const dx = tx - fx, dy = ty - fy;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (geo.sx * 0.25)));
    for (let i = 1; i <= n; i++) {
      const b = bubbleAt(fx + (dx * i) / n, fy + (dy * i) / n, geo.r * 0.95);
      if (!b) { h.lastB = null; continue; }
      if (b === h.lastB) continue;
      h.lastB = b;
      if (!b.popped) pop(b, src);
      else crinkle(b, src, 0.5);
    }
  }

  function dragTo(p, x, y) {
    swipePath(p, p.x, p.y, x, y, p.src);
    p.x = x; p.y = y;
  }

  // ---------------------------------------------------------------- 光标（手柄 / 键盘共用）
  function makeCursor(label, color) {
    return { label, color, x: W / 2, y: H / 2, tx: null, ty: null, goalX: null, visible: false, holding: false, lastB: null };
  }
  const kbCursor = makeCursor('', PAD_COLORS[0]);
  const pads = new Map();
  const cursors = () => [kbCursor, ...[...pads.values()].map((p) => p.cur)];

  function targetOf(cur) {
    return bubbleAt(cur.tx != null ? cur.tx : cur.x, cur.ty != null ? cur.ty : cur.y, geo.sx * 0.62);
  }

  // 十字键 / 方向键：一格一格跳。上下移动时记住目标列，避免在蜂窝格里越走越偏
  function stepCursor(cur, dx, dy, src) {
    let b = targetOf(cur) || bubbleAt(cur.x, cur.y, 1e9);
    if (!b) return;
    if (!cur.visible) { cur.visible = true; cur.tx = b.x; cur.ty = b.y; dirty = true; return; }
    let row = b.row, col = b.col;
    if (dx) { col = clamp(col + dx, 0, geo.cols - 1); cur.goalX = null; }
    if (dy) {
      const goal = cur.goalX != null ? cur.goalX : b.x;
      row = clamp(row + dy, 0, geo.rows - 1);
      const off = row & 1 ? geo.sx / 2 : 0;
      col = clamp(Math.round((goal - geo.ox - off) / geo.sx), 0, geo.cols - 1);
      cur.goalX = goal;
    }
    b = sheet.bubbles[row * geo.cols + col];
    cur.tx = b.x; cur.ty = b.y;
    if (cur.holding && b !== cur.lastB) { cur.lastB = b; if (!b.popped) pop(b, src); }
    dirty = true;
  }

  function cursorPress(cur, src) {
    cur.visible = true;
    const b = targetOf(cur);
    if (!b) return;
    cur.lastB = b;
    pop(b, src);
  }

  function moveCursorFree(cur, vx, vy, dt) {
    cur.x = clamp(cur.x + vx * dt, 0, W);
    cur.y = clamp(cur.y + vy * dt, 0, H);
    cur.tx = cur.ty = null;
    cur.goalX = null;
    cur.visible = true;
    dirty = true;
  }

  function easeCursors(dt) {
    for (const cur of cursors()) {
      if (cur.tx == null) continue;
      const k = 1 - Math.exp(-dt * 28);
      cur.x += (cur.tx - cur.x) * k;
      cur.y += (cur.ty - cur.y) * k;
      if (Math.abs(cur.tx - cur.x) > 0.3 || Math.abs(cur.ty - cur.y) > 0.3) dirty = true;
    }
  }

  // ---------------------------------------------------------------- 键盘
  const DIRS = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
  };
  const POP_KEYS = new Set([' ', 'Enter', 'j', 'J', 'k', 'K']);

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && e.target.closest && e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
    if (!state.started) {
      if (e.key !== 'Tab' && e.key !== 'Shift') { e.preventDefault(); start('key'); }
      return;
    }
    const kb = { keyboard: true };
    if (DIRS[e.key]) { e.preventDefault(); stepCursor(kbCursor, DIRS[e.key][0], DIRS[e.key][1], kb); return; }
    if (POP_KEYS.has(e.key)) {
      e.preventDefault();
      if (!e.repeat) { kbCursor.holding = true; cursorPress(kbCursor, kb); }
      return;
    }
    if (e.key === 'n' || e.key === 'N') { const b = targetOf(kbCursor); nextSheet(b ? b.x : W / 2, b ? b.y : H / 2); }
    else if (e.key === 'm' || e.key === 'M') toggleSound();
  });
  window.addEventListener('keyup', (e) => { if (POP_KEYS.has(e.key)) kbCursor.holding = false; });

  // ---------------------------------------------------------------- 手柄
  function readPads(dt, t) {
    let list = [];
    try { list = navigator.getGamepads ? navigator.getGamepads() : []; } catch { return; }
    const seen = new Set();
    for (const gp of list) {
      if (!gp || !gp.connected) continue;
      seen.add(gp.index);
      let p = pads.get(gp.index);
      if (!p) {
        const n = pads.size + 1;
        p = { n, cur: makeCursor(`${n}P`, PAD_COLORS[(n - 1) % PAD_COLORS.length]), prev: [], rep: { key: '', next: 0 } };
        p.cur.x = W / 2 + (n - 1) * geo.sx; p.cur.y = H / 2;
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

      // 摇杆：自由移动（标准布局下左右摇杆都能用）
      let ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (gp.mapping === 'standard') { ax += gp.axes[2] || 0; ay += gp.axes[3] || 0; }
      const mag = Math.hypot(ax, ay);
      const fx = cur.x, fy = cur.y;
      let moved = false;
      if (mag > 0.2) {
        const m = Math.min(1, (mag - 0.2) / 0.8);
        const speed = Math.min(W, H) * 1.5 * m * m + 60 * m;
        moveCursorFree(cur, (ax / mag) * speed, (ay / mag) * speed, dt);
        moved = true;
      }

      // 十字键：一格一格跳，按住自动连发
      const dir = btn[12] ? [0, -1] : btn[13] ? [0, 1] : btn[14] ? [-1, 0] : btn[15] ? [1, 0] : null;
      const key = dir ? dir.join() : '';
      const holding = POP_BUTTONS.some((i) => btn[i]);
      cur.holding = holding;
      if (key !== p.rep.key) {
        p.rep.key = key;
        if (dir) { stepCursor(cur, dir[0], dir[1], src); p.rep.next = t + 260; }
      } else if (dir && t >= p.rep.next) {
        stepCursor(cur, dir[0], dir[1], src);
        p.rep.next = t + 85;
      }

      if (POP_BUTTONS.some(edge)) cursorPress(cur, src);
      else if (holding && moved) swipePath(cur, fx, fy, cur.x, cur.y, src);

      if (edge(8)) { const b = targetOf(cur); nextSheet(b ? b.x : cur.x, b ? b.y : cur.y); }
      if (edge(9)) toggleSound();
      p.prev = btn;
    }
    for (const [i, p] of pads) {
      if (!seen.has(i)) { pads.delete(i); toast(`手柄 ${p.n} 断开了`); dirty = true; }
    }
  }

  // ---------------------------------------------------------------- 绘制
  function drawSprite(spr, x, y, sx, sy, ox, oy) {
    const w = spr.size * sx, h = spr.size * sy;
    ctx.drawImage(spr.c, x - w / 2 + ox, y - h / 2 + oy, w, h);
  }

  function drawWorld(sh, t, ox, oy) {
    ctx.fillStyle = sh.flavor.color;
    ctx.fillRect(-30, -30, W + 60, H + 60);
    const f = geo.film, fp = sprites.fpad;
    ctx.drawImage(sprites.film, f.x - fp, f.y - fp, f.w + fp * 2, f.h + fp * 2);

    const S = sprites;
    for (const b of sh.bubbles) {
      if (t < b.appearAt) continue;
      const ia = t - b.appearAt;
      const grow = ia < 420 ? Math.max(0, easeOutBack(ia / 420, 2.4)) : 1;
      if (!b.popped) {
        drawSprite(S.bubble, b.x, b.y, grow, grow, 0, 0);
        continue;
      }
      const age = t - b.popAt;
      let s = age < 260 ? 1 + 0.2 * (1 - easeOutCubic(age / 260)) : 1;
      const wa = t - b.wobbleAt;
      if (wa < 260) s *= 1 + 0.08 * Math.sin((wa / 260) * Math.PI * 3) * (1 - wa / 260);
      s *= grow;
      const spr = S.popped[b.variant], w = spr.size * s;
      ctx.setTransform(DPR * b.cos, DPR * b.sin, -DPR * b.sin, DPR * b.cos, DPR * (b.x + ox), DPR * (b.y + oy));
      ctx.drawImage(spr.c, -w / 2, -w / 2, w, w);
      ctx.setTransform(DPR, 0, 0, DPR, DPR * ox, DPR * oy);
      if (age < 110) {
        const k = age / 110;
        ctx.globalAlpha = 1 - k;
        drawSprite(S.bubble, b.x, b.y, (1 + 0.14 * k) * grow, (1 - 0.4 * k) * grow, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
  }

  function drawSweep(t) {
    if (reduceMotion || t < sweep.t0) return;
    const k = (t - sweep.t0) / sweep.dur;
    if (k > 1) { sweep.t0 = t + rand(6000, 11000); return; }
    const f = geo.film, span = Math.hypot(W, H);
    ctx.save();
    roundRectPath(ctx, f.x, f.y, f.w, f.h, f.rad);
    ctx.clip();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-0.55);
    const x = -span * 0.7 + easeOutCubic(k) * span * 1.4;
    const g = ctx.createLinearGradient(x - 110, 0, x + 110, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 110, -span, 220, span * 2);
    ctx.restore();
  }

  function drawCursor(cur) {
    if (!cur.visible) return;
    const b = targetOf(cur);
    const r = geo.r;
    if (b) {
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.beginPath(); ctx.arc(b.x, b.y, r + 5, 0, TAU); ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = cur.color;
      ctx.beginPath(); ctx.arc(b.x, b.y, r + 5, 0, TAU); ctx.stroke();
    }
    if (!b || Math.hypot(b.x - cur.x, b.y - cur.y) > r * 0.3) {
      ctx.fillStyle = cur.color;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(cur.x, cur.y, 6, 0, TAU); ctx.fill(); ctx.stroke();
    }
    if (cur.label && pads.size > 1 && b) {
      ctx.font = `16px "Bobo Kuaile", "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.strokeText(cur.label, b.x + r * 0.85, b.y - r * 0.95);
      ctx.fillStyle = cur.color;
      ctx.fillText(cur.label, b.x + r * 0.85, b.y - r * 0.95);
    }
  }

  function draw(t) {
    let ox = 0, oy = 0;
    if (shake) {
      const k = (t - shake.t0) / shake.dur;
      if (k >= 1) shake = null;
      else { ox = rand(-1, 1) * shake.mag * (1 - k); oy = rand(-1, 1) * shake.mag * (1 - k); }
    }
    ctx.setTransform(DPR, 0, 0, DPR, DPR * ox, DPR * oy);

    if (transition) {
      const R = (t - transition.t0) * transition.speed;
      if (R >= transition.maxR) {
        transition = null;
        drawWorld(sheet, t, ox, oy);
      } else {
        drawWorld(transition.from, t, ox, oy);
        ctx.save();
        ctx.beginPath(); ctx.arc(transition.x, transition.y, Math.max(0, R), 0, TAU); ctx.clip();
        drawWorld(sheet, t, ox, oy);
        ctx.restore();
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.arc(transition.x, transition.y, Math.max(0, R), 0, TAU); ctx.stroke();
      }
    } else {
      drawWorld(sheet, t, ox, oy);
    }

    drawSweep(t);

    if (hover && lastPointerType === 'mouse' && pointers.size === 0 && state.started) {
      const b = bubbleAt(hover.x, hover.y, geo.sx * 0.62);
      if (b && !b.popped && t >= b.appearAt + 420) {
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath(); ctx.arc(b.x, b.y, geo.r + 3, 0, TAU); ctx.stroke();
      }
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const rg = rings[i], k = (t - rg.t0) / rg.dur;
      if (k >= 1) { rings.splice(i, 1); continue; }
      ctx.lineWidth = 3.5 * (1 - k) + 0.5;
      ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - k)})`;
      ctx.beginPath(); ctx.arc(rg.x, rg.y, geo.r * (0.9 + 0.8 * easeOutCubic(k)), 0, TAU); ctx.stroke();
    }

    ctx.fillStyle = '#fff';
    for (const s of specks) {
      ctx.globalAlpha = Math.max(0, 1 - s.life / s.max);
      ctx.beginPath(); ctx.arc(s.x, s.y, s.size, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const cur of cursors()) drawCursor(cur);

    for (const c of confetti) {
      const k = c.life / c.max;
      ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    for (let i = texts.length - 1; i >= 0; i--) {
      const tx = texts[i], k = (t - tx.t0) / tx.dur;
      if (k >= 1) { texts.splice(i, 1); continue; }
      const s = k < 0.18 ? Math.max(0.01, easeOutBack(k / 0.18, 2.5)) : 1;
      ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      ctx.font = `${tx.size}px "Bobo Kuaile", "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(tx.text).width;
      const x = clamp(tx.x, w / 2 + 16, W - w / 2 - 16);
      const y = Math.max(tx.size, tx.y - 60 * easeOutCubic(k));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, s);
      ctx.rotate(-0.06);
      ctx.lineJoin = 'round';
      ctx.fillStyle = INK;
      ctx.fillText(tx.text, 4, 4);
      ctx.lineWidth = 7;
      ctx.strokeStyle = INK;
      ctx.strokeText(tx.text, 0, 0);
      ctx.fillStyle = '#fffaf0';
      ctx.fillText(tx.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function step(dt) {
    for (let i = specks.length - 1; i >= 0; i--) {
      const s = specks[i];
      s.life += dt;
      if (s.life >= s.max) { specks.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.vx *= 1 - 4 * dt; s.vy *= 1 - 4 * dt;
    }
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.life += dt;
      if (c.life >= c.max) { confetti.splice(i, 1); continue; }
      c.vy += 900 * dt;
      c.vx *= 1 - 1.5 * dt; c.vy *= 1 - 1.5 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
    }
  }

  let lastT = now();
  let layoutCheckAt = 0;
  function frame() {
    const t = now();
    const dt = Math.min(0.05, (t - lastT) / 1000);
    lastT = t;
    if (t >= layoutCheckAt) {
      layoutCheckAt = t + 250;
      if (readLayout().key !== geo.key) onResize();
    }
    readPads(dt, t);
    easeCursors(dt);
    step(dt);
    const sweeping = !reduceMotion && t >= sweep.t0 && t <= sweep.t0 + sweep.dur + 50;
    if (dirty || sweeping || t < animUntil || transition || shake || rings.length || specks.length || confetti.length || texts.length) {
      draw(t);
      dirty = false;
    }
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- 尺寸变化
  let resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    const prev = geo;
    setupCanvas();
    geo = computeGeometry();
    buildSprites();
    Haptics.place(geo.film);
    const untouched = !state.started && !transition && sheet.remaining === sheet.bubbles.length;
    if (untouched) {
      // 还没开始玩：按新尺寸重新铺一张，带出场动画
      sheet = buildSheet(sheet.flavor, { x: W / 2, y: H / 2 }, now() + 100);
      animUntil = now() + 1600;
    } else if (prev && prev.cols === geo.cols && prev.rows === geo.rows) {
      repositionSheet(sheet);
      if (transition) repositionSheet(transition.from);
    } else {
      sheet = relayoutSheet(sheet);
      transition = null;
      animUntil = now() + 1000;
      checkComplete(W / 2, H / 2);
    }
    for (const cur of cursors()) { cur.x = clamp(cur.x, 0, W); cur.y = clamp(cur.y, 0, H); cur.tx = cur.ty = null; }
    dirty = true;
  }
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(onResize, 120); });
  // 样式表 / 字体到位后马上再量一次，不用等下一次定时检查
  const relayoutIfMoved = () => { if (geo && readLayout().key !== geo.key) onResize(); };
  window.addEventListener('load', relayoutIfMoved);

  // ---------------------------------------------------------------- 启动
  // 任何手势都尝试解锁音频（iOS / Chrome 的自动播放限制）
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, () => { Sound.unlock(); }, { capture: true, passive: true });
  }
  document.addEventListener('gesturestart', (e) => e.preventDefault()); // iOS 双指缩放
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.set('total', state.total); });
  window.addEventListener('pagehide', () => store.set('total', state.total));

  el.start.addEventListener('click', () => start(lastPointerType === 'mouse' ? 'mouse' : 'touch'));
  el.start.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType; });
  el.sound.addEventListener('click', () => { toggleSound(); el.sound.blur(); });
  el.haptics.addEventListener('click', () => { toggleHaptics({ touch: lastPointerType !== 'mouse' }); el.haptics.blur(); });
  el.next.addEventListener('click', () => {
    const r = el.next.getBoundingClientRect();
    nextSheet(r.left + r.width / 2, r.top + r.height / 2);
    el.next.blur();
  });
  for (const b of [el.sound, el.haptics, el.next]) b.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType; Sound.click(); });

  setupCanvas();
  geo = computeGeometry();
  buildSprites();
  if (Haptics.overlay) {
    el.hud.parentNode.insertBefore(Haptics.overlay, el.hud); // 盖在画布上面、顶栏和按钮下面
    Haptics.place(geo.film);
  }
  Haptics.sync();
  kbCursor.x = W / 2;
  kbCursor.y = H / 2;
  sheet = buildSheet(FLAVORS[(Math.random() * FLAVORS.length) | 0], { x: W / 2, y: H / 2 }, now() + 250);
  animUntil = now() + 1400;
  applyFlavor();
  updateCount(false);
  syncButtons();
  if (document.fonts && document.fonts.load) document.fonts.load('40px "Bobo Kuaile"').then(() => { dirty = true; relayoutIfMoved(); }).catch(() => {});
  requestAnimationFrame(frame);

  // 方便调试：在控制台看状态
  window.__bobo = { state, get sheet() { return sheet; }, get geo() { return geo; }, pads, kbCursor, nextSheet, Sound };
})();
