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
  // 每张泡泡纸轮流换一款：形状 + 声音 + 捏破的碎片一起换。普通款和小动物款交替出现
  const RAINBOW = ['#ff5d5d', '#ff9f43', '#ffd43b', '#3ccf91', '#4d96ff', '#a66cff'];

  // 用泡泡拼成的小动物：每个字母是一颗泡泡（颜色见 palette），'.' 是空位
  const PICTURES = {
    cat: {
      name: '猫猫', bg: '#74c0fc', deco: 'whiskers',
      palette: { O: '#ff9f43', W: '#fff4e0', K: '#3b2a2a', P: '#ff8fab' },
      rows: [
        '.O.......O.',
        '.OO.....OO.',
        '.OPO...OPO.',
        '.OOOOOOOOO.',
        'OOOOOOOOOOO',
        'OOOKOOOKOOO',
        'OOOOOOOOOOO',
        'OOOWWPWWOOO',
        '.OOOWWWOOO.',
        '..OOOOOOO..',
        '...OOOOO...',
      ],
    },
    dog: {
      name: '狗狗', bg: '#8ce99a',
      palette: { T: '#e9a86b', D: '#8a5a3b', W: '#fff3e0', K: '#2b2020', P: '#ff8fab' },
      rows: [
        '...TTTTT...',
        '.DTTTTTTTD.',
        'DDTTTTTTTDD',
        'DDTKTTTKTDD',
        'DDTTTTTTTDD',
        'DDTTWWWTTDD',
        '.DTWWKWWTD.',
        '..TWWWWWT..',
        '...TWPWT...',
        '....TTT....',
      ],
    },
    panda: {
      name: '熊猫', bg: '#a9e34b',
      palette: { W: '#fbfbf7', K: '#2f2a2a' },
      rows: [
        'KK.......KK',
        'KKKWWWWWKKK',
        '.WWWWWWWWW.',
        'WWKKWWWKKWW',
        'WKKWWWWWKKW',
        'WWWWWKWWWWW',
        '.WWWWWWWWW.',
        '..WWWWWWW..',
        '...WWWWW...',
      ],
    },
    bunny: {
      name: '兔兔', bg: '#b197fc',
      palette: { W: '#fffaf5', P: '#ffa8c5', K: '#3b2a2a' },
      rows: [
        '..WW...WW..',
        '..WP...PW..',
        '..WP...PW..',
        '..WP...PW..',
        '..WW...WW..',
        '.WWWWWWWWW.',
        'WWWWWWWWWWW',
        'WWWKWWWKWWW',
        'WPWWWPWWWPW',
        '.WWWWWWWWW.',
        '..WWWWWWW..',
      ],
    },
    pig: {
      name: '小猪', bg: '#66d9e8',
      palette: { P: '#ffb3c6', S: '#ff8fab', K: '#3b2a2a' },
      rows: [
        '.PP.....PP.',
        '.PPPPPPPPP.',
        'PPPPPPPPPPP',
        'PPPKPPPKPPP',
        'PPPPPPPPPPP',
        'PPPSSSSSPPP',
        'PPPSKSKSPPP',
        '.PPSSSSSPP.',
        '..PPPPPPP..',
      ],
    },
    chick: {
      name: '小鸡', bg: '#748ffc',
      palette: { Y: '#ffd43b', O: '#ff922b', K: '#3b2a2a', P: '#ffa8a8' },
      rows: [
        '.....Y.....',
        '....YY.....',
        '...YYYYY...',
        '..YYYYYYY..',
        '.YYKYYYKYY.',
        '.YYYOOOYYY.',
        'YYYYYOYYYYY',
        'YYPYYYYYPYY',
        '.YYYYYYYYY.',
        '..YYYYYYY..',
        '...O...O...',
      ],
    },
  };

  const STYLES = [
    { id: 'wrap', name: '泡泡纸', shape: 'circle', sound: 'wrap', crinkle: 'film', fx: 'shard' },
    { id: 'cat', pic: 'cat', sound: 'bloop' },
    { id: 'heart', name: '爱心', shape: 'heart', sound: 'bloop', crinkle: 'film', fx: 'heart', accent: '#ff8fab' },
    { id: 'dog', pic: 'dog', sound: 'popit' },
    { id: 'star', name: '星星', shape: 'star', sound: 'twinkle', crinkle: 'film', fx: 'star', accent: '#ffe066' },
    { id: 'panda', pic: 'panda', sound: 'wood' },
    { id: 'hive', name: '蜂巢', shape: 'hexagon', sound: 'wood', crinkle: 'film', fx: 'chip', accent: '#ffc078' },
    { id: 'bunny', pic: 'bunny', sound: 'twinkle' },
    { id: 'flower', name: '小花', shape: 'flower', sound: 'gum', crinkle: 'film', fx: 'petal', accent: '#ffc9de' },
    { id: 'pig', pic: 'pig', sound: 'gum' },
    { id: 'popit', name: '彩虹硅胶', shape: 'square', sound: 'popit', crinkle: 'silicone', rainbow: true, fx: 'drop' },
    { id: 'chick', pic: 'chick', sound: 'popit' },
  ];
  // 小动物款：圆泡泡、硅胶质感（捏下去是凹坑）、碎片是彩色水滴
  for (const s of STYLES) {
    if (!s.pic) continue;
    const p = PICTURES[s.pic];
    p.keys = Object.keys(p.palette);
    p.tints = p.keys.map((k) => p.palette[k]);
    Object.assign(s, { picture: p, name: p.name, shape: 'circle', crinkle: 'silicone', fx: 'drop' });
  }
  const styleFor = (n) => STYLES[(n - 1) % STYLES.length];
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
  let area = null;       // 放泡泡的区域（随屏幕尺寸变）
  let sheet = null;      // 当前这张泡泡纸
  let transition = null; // 换纸时的圆形擦除动画
  let dirty = true;
  let animUntil = 0;
  let nextTimer = 0;
  let hover = null;      // 鼠标悬停位置
  let shake = null;
  const confetti = [], texts = [];
  const sweep = { t0: now() + 3000, dur: 1800 };

  // ---------------------------------------------------------------- 声音（全部现场合成，不需要音频文件）
  // 每款泡泡纸一种“材质”的声音。几条经验：
  //  - 好听的“啵”至少两层：滤波噪声做“啪”的脆响，短促的音调做“咚”的肉感。少了音调像咔哒，少了噪声像敲鼓。
  //  - 手机喇叭基本放不出 150Hz 以下的低音，所以音调主体放在 200Hz 以上，低音只给耳机加一点。
  //  - 每次都随机一点音高、长短和滤波，连着捏也不腻。
  //  - 捏得快时音高一点点往上走（星星款沿五声音阶走），滑过去像在弹琴。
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
      src.start(t, Math.random() * (noise.duration - 0.3), attack + decay + 0.03);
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

    // C 大调五声音阶，两个八度
    const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];

    // k = { p: 力度, f: 音高倍数, n: 连击数 }
    const pops = {
      // 经典泡泡纸：脆响 + 中频的“咚” + 给耳机的一点低音；有时带一声二次裂响
      wrap(a, t, to, { p, f }) {
        burst(a, t, to, { type: 'highpass', freq: 3000 * f, q: 0.7, peak: 0.42 * p, attack: 0.0005, decay: rand(0.006, 0.012) });
        burst(a, t, to, { freq: rand(1300, 2300) * f, q: rand(0.9, 1.5), peak: 0.72 * p, decay: rand(0.035, 0.06) });
        tone(a, t, to, { type: 'triangle', f0: rand(480, 600) * f, f1: 170 * f, glide: 0.045, dur: 0.075, peak: 0.4 * p });
        tone(a, t, to, { f0: 200 * f, f1: 70, glide: 0.06, dur: 0.09, peak: 0.25 * p });
        if (Math.random() < 0.45) burst(a, t + rand(0.012, 0.028), to, { freq: rand(2500, 4000), q: 2, peak: 0.16 * p, decay: 0.008 });
      },
      // 爱心：水滴一样往上挑的“啵”，软软的
      bloop(a, t, to, { p, f }) {
        const f0 = rand(330, 420) * f;
        tone(a, t, to, { f0, f1: f0 * 2.6, glide: 0.04, dur: 0.09, peak: 0.5 * p, attack: 0.002 });
        tone(a, t, to, { type: 'triangle', f0: f0 * 2, f1: f0 * 4, glide: 0.04, dur: 0.05, peak: 0.1 * p });
        burst(a, t, to, { freq: 2200, q: 1.5, peak: 0.2 * p, decay: 0.01 });
      },
      // 星星：轻一点的“啵” + 一声小铃铛；连着捏沿五声音阶往上走
      twinkle(a, t, to, { p, f, n }) {
        burst(a, t, to, { freq: rand(1800, 2800), q: 1.2, peak: 0.45 * p, decay: rand(0.025, 0.04) });
        tone(a, t, to, { type: 'triangle', f0: 760 * f, f1: 320 * f, glide: 0.04, dur: 0.06, peak: 0.28 * p });
        const note = n > 0 ? PENTA[n % PENTA.length] : PENTA[(Math.random() * 5) | 0];
        tone(a, t + 0.004, to, { f0: note, dur: 0.3, peak: 0.15 * p, attack: 0.002 });
        tone(a, t + 0.004, to, { f0: note * 2.76, dur: 0.1, peak: 0.045 * p, attack: 0.002 });
      },
      // 蜂巢：木头一样“笃”的一声，有点像敲木鱼
      wood(a, t, to, { p, f }) {
        const f0 = rand(620, 740) * f;
        tone(a, t, to, { f0, f1: f0 * 0.96, glide: 0.08, dur: 0.11, peak: 0.5 * p, attack: 0.001 });
        tone(a, t, to, { f0: f0 * 2.32, dur: 0.05, peak: 0.18 * p, attack: 0.001 });
        tone(a, t, to, { f0: f0 * 4.08, dur: 0.025, peak: 0.07 * p, attack: 0.001 });
        burst(a, t, to, { freq: 2600, q: 1.2, peak: 0.28 * p, attack: 0.0005, decay: 0.006 });
      },
      // 小花：泡泡糖吹破的“啪”，气声大一点、尾巴长一点
      gum(a, t, to, { p, f }) {
        burst(a, t, to, { freq: rand(800, 1300) * f, q: 0.8, peak: 0.75 * p, decay: rand(0.06, 0.09) });
        burst(a, t, to, { type: 'highpass', freq: 2500, q: 0.7, peak: 0.28 * p, attack: 0.0005, decay: 0.01 });
        tone(a, t, to, { type: 'triangle', f0: 360 * f, f1: 140 * f, glide: 0.06, dur: 0.09, peak: 0.36 * p });
      },
      // 彩虹硅胶：按下去“噗”的空心声，带一点共鸣
      popit(a, t, to, { p, f }) {
        const f0 = rand(380, 500) * f;
        tone(a, t, to, { f0: f0 * 1.15, f1: f0 * 0.8, glide: 0.03, dur: 0.07, peak: 0.52 * p, attack: 0.002 });
        tone(a, t, to, { type: 'triangle', f0: f0 * 2.1, f1: f0 * 1.6, glide: 0.03, dur: 0.04, peak: 0.12 * p });
        burst(a, t, to, { freq: f0 * 2.4, q: 6, peak: 0.6 * p, decay: 0.035 });
        burst(a, t, to, { type: 'lowpass', freq: 1400, q: 0.7, peak: 0.28 * p, decay: 0.02 });
      },
    };

    // 碰到已经捏破的泡泡
    const crinkles = {
      film(a, t, to, p) {
        const n = 3 + ((Math.random() * 3) | 0);
        for (let i = 0; i < n; i++) {
          burst(a, t, to, { freq: rand(2800, 6500), q: rand(1, 3), peak: rand(0.07, 0.16) * p, decay: rand(0.005, 0.014) });
          t += rand(0.012, 0.04);
        }
      },
      silicone(a, t, to, p) {
        burst(a, t, to, { type: 'lowpass', freq: 700, q: 0.7, peak: 0.2 * p, decay: 0.02 });
        tone(a, t, to, { f0: 260, f1: 200, dur: 0.03, peak: 0.12 * p });
      },
    };

    return { noiseOf, env, burst, tone, pops, crinkles };
  })();

  const Sound = (() => {
    let ac = null, out = null, send = null, canPan = false;
    const AC = window.AudioContext || window.webkitAudioContext;

    // 一点点房间混响，声音不那么“干”
    function makeRoom(a) {
      const len = Math.floor(a.sampleRate * 0.35);
      const ir = a.createBuffer(2, len, a.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4; // 简单低通，尾巴柔一点
          d[i] = lp * Math.pow(1 - i / len, 3);
        }
      }
      const conv = a.createConvolver();
      conv.buffer = ir;
      return conv;
    }

    // 音频出任何问题都不能影响游戏本身，所以整个初始化包在 try 里
    function init() {
      if (ac || !AC) return ac;
      try {
        try { ac = new AC({ latencyHint: 'interactive' }); } catch { ac = new AC(); }
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 5;
        comp.attack.value = 0.002; comp.release.value = 0.15;
        out = ac.createGain();
        out.gain.value = 0.9;
        out.connect(comp);
        comp.connect(ac.destination);
        try {
          const room = makeRoom(ac);
          send = ac.createGain();
          send.gain.value = 0.16;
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
      try { // 老 iOS 需要在手势里真的播点东西
        const s = a.createBufferSource();
        s.buffer = a.createBuffer(1, 1, 22050);
        s.connect(a.destination);
        s.start(0);
      } catch { /* ignore */ }
    }

    const ready = () => state.sound && ac && out && ac.state === 'running';

    // 每个声音：干声按位置左右声道摆放，再分一点给混响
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
    const { tone } = Synth;

    return {
      unlock,
      get supported() { return !!AC; },
      get running() { return !!ac && ac.state === 'running'; },

      pop(kind, pan, k) {
        play((t) => (Synth.pops[kind] || Synth.pops.wrap)(ac, t, voice(pan), k));
      },

      crinkle(kind, pan, power) {
        play((t) => (Synth.crinkles[kind] || Synth.crinkles.film)(ac, t, voice(pan), power));
      },

      special(big) {
        play((t0) => {
          const t = t0 + 0.008, to = voice(0);
          const kind = big ? 'fanfare' : ['boing', 'chime', 'slide', 'bloop'][(Math.random() * 4) | 0];
          if (kind === 'boing') {
            const o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain(), g = ac.createGain();
            lfo.frequency.value = 14; lg.gain.value = 45;
            lfo.connect(lg); lg.connect(o.frequency);
            o.frequency.setValueAtTime(170, t);
            o.frequency.exponentialRampToValueAtTime(520, t + 0.45);
            Synth.env(g, t, 0.45, 0.01, 0.55);
            o.connect(g); g.connect(to);
            o.start(t); lfo.start(t); o.stop(t + 0.65); lfo.stop(t + 0.65);
          } else if (kind === 'chime') {
            [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(ac, t + i * 0.07, to, { type: 'triangle', f0: f, dur: 0.35, peak: 0.25 }));
          } else if (kind === 'slide') {
            tone(ac, t, to, { f0: 480, f1: 1800, glide: 0.3, dur: 0.38, peak: 0.28 });
          } else if (kind === 'bloop') {
            [0, 0.09, 0.18].forEach((d, i) => tone(ac, t + d, to, { f0: 300 + i * 160, f1: 900 + i * 300, glide: 0.06, dur: 0.1, peak: 0.32 }));
          } else {
            [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(ac, t + i * 0.09, to, { type: 'square', f0: f, dur: 0.2, peak: 0.1 }));
            tone(ac, t + 0.45, to, { type: 'triangle', f0: 1046.5, dur: 0.8, peak: 0.25 });
          }
        });
      },

      complete() {
        play((t0) => {
          const to = voice(0);
          [659.25, 783.99, 987.77, 1318.5].forEach((f, i) => tone(ac, t0 + 0.008 + i * 0.08, to, { type: 'triangle', f0: f, dur: 0.4, peak: 0.24 }));
        });
      },

      whoosh() {
        play((t0) => {
          const t = t0 + 0.008;
          const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
          src.buffer = Synth.noiseOf(ac);
          f.type = 'bandpass'; f.Q.value = 0.9;
          f.frequency.setValueAtTime(300, t);
          f.frequency.exponentialRampToValueAtTime(2400, t + 0.35);
          f.frequency.exponentialRampToValueAtTime(500, t + 0.7);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.22, t + 0.2);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
          src.connect(f); f.connect(g); g.connect(out);
          src.start(t, 0, 0.75);
        });
      },

      click() {
        play((t) => tone(ac, t, out, { type: 'triangle', f0: 1700, f1: 1100, dur: 0.035, peak: 0.12 }));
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

  // ---------------------------------------------------------------- 画布与布局
  function setupCanvas() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
  }

  // 放泡泡的区域：夹在顶栏和底栏之间
  function computeArea() {
    const cs = getComputedStyle(el.hud);
    const padL = parseFloat(cs.paddingLeft) || 12;
    const padR = parseFloat(cs.paddingRight) || 12;
    const lay = readLayout();
    const top = lay.top + 8;
    const bottom = lay.bottom - 4;
    return {
      x: padL, y: top, w: Math.max(160, W - padL - padR), h: Math.max(160, bottom - top),
      key: lay.key, coarse: matchMedia('(pointer: coarse)').matches,
    };
  }

  // 泡泡区域夹在顶栏和底栏之间，所以要量这两条栏的位置。
  // Safari 可能在样式表生效前就运行脚本，这时量到的是没排版的页面；
  // 字体加载完、地址栏伸缩也可能改变布局却不触发 resize。所以记下这次量到的值，之后定时比对。
  function readLayout() {
    const top = Math.round(el.hud.getBoundingClientRect().bottom);
    const bottom = Math.round(el.bar.getBoundingClientRect().top);
    return { top, bottom, key: `${window.innerWidth}x${window.innerHeight}:${top}:${bottom}` };
  }

  // 普通款：蜂窝排列，铺满整个区域
  function hexLayout(A) {
    const target = clamp(Math.min(W, H) / (A.coarse ? 6.4 : 8), 52, 88);
    const inset = 12;
    const iw = A.w - inset * 2, ih = A.h - inset * 2;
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
    const ox = A.x + (A.w - usedW) / 2 + r;
    const oy = A.y + (A.h - usedH) / 2 + r;
    const pad = r * 0.42;
    const film = { x: ox - r - pad, y: oy - r - pad, w: usedW + pad * 2, h: usedH + pad * 2, rad: r * 0.7 };
    return { kind: 'hex', r, sx, sy, cols, rows, ox, oy, film };
  }

  // 小动物款：方格排列，整张图缩放到区域正中
  function picLayout(A, pic) {
    const cols = pic.rows[0].length, rows = pic.rows.length;
    const inset = 10;
    const s = Math.min((A.w - inset * 2) / (cols + 0.5), (A.h - inset * 2) / (rows + 0.5), A.coarse ? 66 : 78);
    const r = s * 0.44;
    const ox = A.x + A.w / 2 - ((cols - 1) * s) / 2;
    const oy = A.y + A.h / 2 - ((rows - 1) * s) / 2;
    const m = s * 0.75;
    const film = { x: ox - m, y: oy - m, w: (cols - 1) * s + m * 2, h: (rows - 1) * s + m * 2, rad: s * 0.6 };
    return { kind: 'square', r, sx: s, sy: s, cols, rows, ox, oy, film, pic };
  }

  const layoutFor = (style) => (style.picture ? picLayout(area, style.picture) : hexLayout(area));

  function cellPos(L, row, col) {
    return { x: L.ox + col * L.sx + (L.kind === 'hex' && (row & 1) ? L.sx / 2 : 0), y: L.oy + row * L.sy };
  }

  // 一张泡泡纸：cells 按行列放（空位是 null），bubbles 是所有泡泡
  function buildSheet(flavor, style, origin, start, L = layoutFor(style)) {
    const speed = maxDist(origin.x, origin.y) / 650;
    const cells = new Array(L.rows * L.cols).fill(null);
    const bubbles = [];
    const pic = style.picture;
    for (let rr = 0; rr < L.rows; rr++) {
      for (let cc = 0; cc < L.cols; cc++) {
        let ti = 0; // 用第几种颜色
        if (pic) {
          const ch = pic.rows[rr][cc];
          if (!ch || ch === '.') continue;
          ti = Math.max(0, pic.keys.indexOf(ch));
        } else if (style.rainbow) {
          ti = rr % RAINBOW.length;
        }
        const { x, y } = cellPos(L, rr, cc);
        const b = {
          row: rr, col: cc, x, y, ti,
          popped: false, popAt: 0, wobbleAt: -1e9, nudgeAt: -1e9, nx: 0, ny: 0, variant: 0, cos: 1, sin: 0,
          appearAt: start + Math.hypot(x - origin.x, y - origin.y) / speed,
        };
        cells[rr * L.cols + cc] = b;
        bubbles.push(b);
      }
    }
    return { flavor, style, lay: L, cells, bubbles, remaining: bubbles.length, speed };
  }

  // 尺寸变了（转屏、地址栏伸缩）：小动物和行列数没变的蜂窝只挪位置；
  // 蜂窝的行列数变了，就按行列把已捏的泡泡搬到新网格，多出来的新泡泡长出来
  function refitSheet(sh) {
    const L = layoutFor(sh.style);
    if (L.kind === 'square' || (L.cols === sh.lay.cols && L.rows === sh.lay.rows)) {
      sh.lay = L;
      for (const b of sh.bubbles) { const p = cellPos(L, b.row, b.col); b.x = p.x; b.y = p.y; }
      return sh;
    }
    const t = now();
    const nsh = buildSheet(sh.flavor, sh.style, { x: W / 2, y: H / 2 }, t, L);
    const prev = new Map(sh.bubbles.map((b) => [b.row * 4096 + b.col, b]));
    let remaining = 0;
    for (const b of nsh.bubbles) {
      const o = prev.get(b.row * 4096 + b.col);
      if (o) {
        b.popped = o.popped; b.popAt = o.popAt; b.variant = o.variant; b.cos = o.cos; b.sin = o.sin;
        b.appearAt = Math.min(o.appearAt, t - 1000);
      }
      if (!b.popped) remaining++;
    }
    nsh.remaining = remaining;
    return nsh;
  }

  function maxDist(x, y) {
    return Math.max(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y)) + 20;
  }

  // 找离 (x, y) 最近的泡泡（只看附近 3×3 格子；点在网格外时贴着最近的边找）
  function bubbleAt(x, y, maxD, sh = sheet) {
    if (!sh) return null;
    const L = sh.lay;
    const r0 = clamp(Math.round((y - L.oy) / L.sy), 0, L.rows - 1);
    let best = null, bd = maxD * maxD;
    for (let rr = r0 - 1; rr <= r0 + 1; rr++) {
      if (rr < 0 || rr >= L.rows) continue;
      const off = L.kind === 'hex' && (rr & 1) ? L.sx / 2 : 0;
      const c0 = clamp(Math.round((x - L.ox - off) / L.sx), 0, L.cols - 1);
      for (let cc = c0 - 1; cc <= c0 + 1; cc++) {
        if (cc < 0 || cc >= L.cols) continue;
        const b = sh.cells[rr * L.cols + cc];
        if (!b) continue;
        const dx = b.x - x, dy = b.y - y, d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = b; }
      }
    }
    return best;
  }

  // 不限距离找最近的一颗（小动物图案有空位，光标可能停在空白处）
  function nearestBubble(x, y) {
    let best = null, bd = Infinity;
    for (const b of sheet.bubbles) {
      const d = (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  // ---------------------------------------------------------------- 形状
  // 每种形状都生成一圈轮廓点（大约落在半径 r 的圆里）。画泡泡、裁剪高光、做捏破后皱巴巴的样子都用它。

  // 圆角多边形：在每个角上用一段圆弧代替尖角（凹角也适用，星星的内角就是凹的）
  function roundedPolygon(verts, rad, segs) {
    const pts = [];
    const n = verts.length;
    for (let i = 0; i < n; i++) {
      const [px, py] = verts[(i + n - 1) % n], [vx, vy] = verts[i], [nx, ny] = verts[(i + 1) % n];
      let ax = px - vx, ay = py - vy, bx = nx - vx, by = ny - vy;
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      ax /= la; ay /= la; bx /= lb; by /= lb;
      const ang = Math.acos(clamp(ax * bx + ay * by, -1, 1)); // 这个角两条边的夹角
      const d = Math.min(rad / Math.tan(ang / 2), la / 2, lb / 2); // 切点离顶点多远
      const rr = d * Math.tan(ang / 2);
      let mx = ax + bx, my = ay + by;
      const ml = Math.hypot(mx, my) || 1;
      mx /= ml; my /= ml;
      const cd = rr / Math.sin(ang / 2);
      const cx = vx + mx * cd, cy = vy + my * cd;
      const a1 = Math.atan2(vy + ay * d - cy, vx + ax * d - cx);
      let sweep = Math.atan2(vy + by * d - cy, vx + bx * d - cx) - a1;
      while (sweep > Math.PI) sweep -= TAU;
      while (sweep < -Math.PI) sweep += TAU;
      for (let k = 0; k <= segs; k++) {
        const a = a1 + (sweep * k) / segs;
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
    }
    return pts;
  }

  function shapePoints(shape, r) {
    let pts = [];
    let k = 1; // 外接圆半径 = r * k，各形状看起来差不多大
    if (shape === 'heart') {
      for (let i = 0; i < 80; i++) {
        const t = (i / 80) * TAU;
        pts.push([16 * Math.pow(Math.sin(t), 3), -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]);
      }
      k = 1.1;
    } else if (shape === 'star') {
      const v = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? 0.5 : 1;
        v.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      pts = roundedPolygon(v, 0.13, 6);
      k = 1.16;
    } else if (shape === 'hexagon') {
      const v = [];
      for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 3; v.push([Math.cos(a), Math.sin(a)]); }
      pts = roundedPolygon(v, 0.2, 6);
      k = 1.07;
    } else if (shape === 'square') {
      pts = roundedPolygon([[-1, -1], [1, -1], [1, 1], [-1, 1]], 0.5, 8);
      k = 1.04;
    } else if (shape === 'flower') {
      for (let i = 0; i < 100; i++) {
        const t = (i / 100) * TAU;
        const rr = 0.7 + 0.3 * Math.pow(Math.abs(Math.cos(2.5 * (t + Math.PI / 2))), 0.7);
        pts.push([Math.cos(t) * rr, Math.sin(t) * rr]);
      }
      k = 1.06;
    } else {
      for (let i = 0; i < 64; i++) { const t = (i / 64) * TAU; pts.push([Math.cos(t), Math.sin(t)]); }
    }
    // 包围盒居中，再缩放到外接圆半径 r * k
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    let m = 0;
    for (const p of pts) { p[0] -= cx; p[1] -= cy; m = Math.max(m, Math.hypot(p[0], p[1])); }
    const s = (r * k) / m;
    for (const p of pts) { p[0] *= s; p[1] *= s; }
    return pts;
  }

  function tracePath(g, pts, s = 1, dx = 0, dy = 0, keep = false) {
    if (!keep) g.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0] * s + dx, y = pts[i][1] * s + dy;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
  }

  function mixColor(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const to = amt < 0 ? 0 : 255, a = Math.abs(amt);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * a));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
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

  // 鼓起来的泡泡：投影 + 半透明穹顶 + 高光。tint 有颜色时是不透明的彩色硅胶泡泡
  function renderBubble(shape, pts, r, tint) {
    const spr = makeCanvas(r * 2.7);
    const g = spr.g;
    const sh = g.createRadialGradient(r * 0.1, r * 0.16, r * 0.55, r * 0.1, r * 0.16, r * 1.15);
    sh.addColorStop(0, `rgba(35,24,21,${tint ? 0.3 : 0.22})`);
    sh.addColorStop(1, 'rgba(35,24,21,0)');
    g.fillStyle = sh;
    tracePath(g, pts, shape === 'circle' ? 1.15 : 1.1, r * 0.1, r * 0.16);
    g.fill();

    if (tint) { g.fillStyle = tint; tracePath(g, pts); g.fill(); }
    const body = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r);
    body.addColorStop(0, `rgba(255,255,255,${tint ? 0.5 : 0.62})`);
    body.addColorStop(0.38, `rgba(255,255,255,${tint ? 0.1 : 0.2})`);
    body.addColorStop(0.78, `rgba(255,255,255,${tint ? 0 : 0.12})`);
    body.addColorStop(1, `rgba(255,255,255,${tint ? 0.18 : 0.5})`);
    g.fillStyle = body;
    tracePath(g, pts);
    g.fill();

    const shade = g.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.4, 0, 0, r * 1.05);
    shade.addColorStop(0, 'rgba(35,24,21,0)');
    shade.addColorStop(0.8, `rgba(35,24,21,${tint ? 0.08 : 0.04})`);
    shade.addColorStop(1, `rgba(35,24,21,${tint ? 0.3 : 0.16})`);
    g.fillStyle = shade;
    tracePath(g, pts);
    g.fill();

    const lw = Math.max(1, r * 0.05);
    g.lineWidth = lw;
    g.lineJoin = 'round';
    g.strokeStyle = tint ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.7)';
    tracePath(g, pts, 1 - lw / (2 * r));
    g.stroke();

    // 高光裁在形状里面，星星的尖角、爱心的凹口都不会漏出来
    g.save();
    tracePath(g, pts);
    g.clip();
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
    if (shape === 'circle') {
      g.strokeStyle = 'rgba(255,255,255,0.45)';
      g.lineWidth = r * 0.07;
      g.lineCap = 'round';
      g.beginPath(); g.arc(0, 0, r * 0.72, 0.12 * Math.PI, 0.42 * Math.PI); g.stroke();
    }
    g.restore();
    return spr;
  }

  // 捏破的薄膜：形状往里塌一点、边缘抖一抖，几道折痕 + 一道裂口
  function renderPoppedFilm(pts, r) {
    const spr = makeCanvas(r * 2.7);
    const g = spr.g;
    const step = Math.max(1, Math.round(pts.length / 22));
    const outlinePts = [];
    for (let i = 0; i < pts.length; i += step) {
      const k = rand(0.85, 0.95);
      outlinePts.push([pts[i][0] * k, pts[i][1] * k]);
    }
    tracePath(g, outlinePts);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fill();

    g.save();
    tracePath(g, outlinePts);
    g.clip();
    const sheen = g.createRadialGradient(-r * 0.4, -r * 0.4, 0, -r * 0.4, -r * 0.4, r * 0.75);
    sheen.addColorStop(0, 'rgba(255,255,255,0.22)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sheen;
    g.fillRect(-r * 1.3, -r * 1.3, r * 2.6, r * 2.6);

    g.lineCap = 'round';
    const folds = 2 + ((Math.random() * 2) | 0);
    for (let k = 0; k < folds; k++) {
      const a = rand(0, Math.PI), d = rand(-0.45, 0.45) * r;
      const ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
      const half = Math.sqrt(Math.max(0, r * r * 1.1 - d * d));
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

    tracePath(g, outlinePts);
    g.lineJoin = 'round';
    g.lineWidth = Math.max(1, r * 0.035);
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.stroke();
    return spr;
  }

  // 硅胶按下去：凹进去的坑，左上内侧暗、右下内侧亮（光从左上来，所以这张图不能旋转）
  function renderConcave(pts, r, tint) {
    const spr = makeCanvas(r * 2.7);
    const g = spr.g;
    const s = 0.96;
    tracePath(g, pts, s);
    g.fillStyle = mixColor(tint, -0.14);
    g.fill();
    g.save();
    tracePath(g, pts, s);
    g.clip();
    const edge = r * 1.6;
    for (const [o, a] of [[0.07, 0.2], [0.13, 0.14], [0.2, 0.08]]) {
      g.beginPath();
      g.rect(-edge, -edge, edge * 2, edge * 2);
      tracePath(g, pts, s, r * o, r * o * 1.15, true);
      g.fillStyle = `rgba(35,24,21,${a})`;
      g.fill('evenodd');
    }
    for (const [o, a] of [[0.06, 0.22], [0.11, 0.1]]) {
      g.beginPath();
      g.rect(-edge, -edge, edge * 2, edge * 2);
      tracePath(g, pts, s, -r * o, -r * o * 1.15, true);
      g.fillStyle = `rgba(255,255,255,${a})`;
      g.fill('evenodd');
    }
    const mid = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.8);
    mid.addColorStop(0, 'rgba(35,24,21,0.1)');
    mid.addColorStop(1, 'rgba(35,24,21,0)');
    g.fillStyle = mid;
    g.fillRect(-edge, -edge, edge * 2, edge * 2);
    g.restore();
    g.lineWidth = Math.max(1, r * 0.045);
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(35,24,21,0.22)';
    tracePath(g, pts, s);
    g.stroke();
    return spr;
  }

  // 泡泡的贴图第一次用到时再画，按款式和泡泡大小缓存；换屏幕尺寸时全部作废
  let spriteCache = new Map();
  const resetSprites = () => { spriteCache = new Map(); };

  function spritesFor(sh) {
    const style = sh.style, r = sh.lay.r;
    const key = style.id + ':' + r.toFixed(2);
    let s = spriteCache.get(key);
    if (s) return s;
    const pts = shapePoints(style.shape, r);
    const tints = style.picture ? style.picture.tints : style.rainbow ? RAINBOW : [null];
    // 圆形破了怎么转都行；爱心、星星只歪一点；硅胶坑有光影方向，不转
    const silicone = tints[0] !== null;
    s = { bubble: [], popped: [], rot: silicone ? 0 : style.shape === 'circle' ? Math.PI : 0.3 };
    for (const tint of tints) {
      s.bubble.push(renderBubble(style.shape, pts, r, tint));
      const variants = [];
      if (tint) variants.push(renderConcave(pts, r, tint));
      else for (let v = 0; v < 6; v++) variants.push(renderPoppedFilm(pts, r));
      s.popped.push(variants);
    }
    spriteCache.set(key, s);
    return s;
  }

  // 每张纸的底板，跟着这张纸的布局走
  function boardFor(sh) {
    const L = sh.lay;
    if (!L.board) L.board = L.kind === 'square' ? renderPicBoard(L, sh.style.picture) : renderFilm(L);
    return L.board;
  }

  function newCanvas(x, y, w, h) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * DPR);
    c.height = Math.ceil(h * DPR);
    const g = c.getContext('2d');
    g.scale(DPR, DPR);
    g.translate(-x, -y); // 之后直接用屏幕坐标画
    return { c, g };
  }

  // 普通款：一整张半透明的泡泡膜
  function renderFilm(L) {
    const f = L.film, pad = 14;
    const x = f.x - pad, y = f.y - pad, w = f.w + pad * 2, h = f.h + pad * 2;
    const { c, g } = newCanvas(x, y, w, h);
    roundRectPath(g, f.x + 3, f.y + 5, f.w, f.h, f.rad);
    g.fillStyle = 'rgba(35,24,21,0.12)';
    g.fill();
    roundRectPath(g, f.x, f.y, f.w, f.h, f.rad);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.stroke();
    let clip = null;
    if (typeof Path2D === 'function') {
      clip = new Path2D();
      clip.rect(f.x, f.y, f.w, f.h);
    }
    return { c, x, y, w, h, clip, deco: null };
  }

  // 小动物款：沿图案轮廓剪出来的贴纸底板（墨线描边 + 硬投影，和界面的贴纸风格一致）
  function renderPicBoard(L, pic) {
    const s = L.sx, pad = s * 1.3;
    const x = L.ox - pad, y = L.oy - pad, w = (L.cols - 1) * s + pad * 2, h = (L.rows - 1) * s + pad * 2;
    const { c, g } = newCanvas(x, y, w, h);
    const cellsOf = [];
    pic.rows.forEach((row, rr) => { for (let cc = 0; cc < row.length; cc++) if (row[cc] !== '.') cellsOf.push([L.ox + cc * s, L.oy + rr * s]); });
    // 每个格子一个圆，圆和圆连成一片就是轮廓（斜着相邻的也要连上，所以半径略大于 0.707 格）
    const blob = (path, rad, dx, dy) => {
      for (const [cx, cy] of cellsOf) { path.moveTo(cx + dx + rad, cy + dy); path.arc(cx + dx, cy + dy, rad, 0, TAU); }
    };
    const R = s * 0.72, line = Math.max(2, s * 0.08);
    g.beginPath(); blob(g, R + line, 3, 4); g.fillStyle = INK; g.fill();
    g.beginPath(); blob(g, R + line, 0, 0); g.fillStyle = INK; g.fill();
    g.beginPath(); blob(g, R, 0, 0); g.fillStyle = mixColor(pic.bg, -0.2); g.fill();
    let clip = null;
    if (typeof Path2D === 'function') { clip = new Path2D(); blob(clip, R, 0, 0); }

    // 盖在泡泡上面的装饰：猫胡须
    let deco = null;
    if (pic.deco === 'whiskers') {
      const d = newCanvas(x, y, w, h);
      const P = (col, row) => [L.ox + col * s, L.oy + row * s];
      d.g.strokeStyle = INK;
      d.g.lineWidth = Math.max(1.5, s * 0.07);
      d.g.lineCap = 'round';
      const last = L.cols - 1;
      for (const [[c0, r0], [c1, r1]] of [[[2.2, 6.7], [-0.9, 6.2]], [[2.2, 7.1], [-1.0, 7.2]], [[2.3, 7.5], [-0.8, 8.2]]]) {
        for (const mirror of [false, true]) {
          const a = P(mirror ? last - c0 : c0, r0), b = P(mirror ? last - c1 : c1, r1);
          d.g.beginPath(); d.g.moveTo(a[0], a[1]); d.g.lineTo(b[0], b[1]); d.g.stroke();
        }
      }
      deco = d.c;
    }
    return { c, x, y, w, h, clip, deco };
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

  // ---------------------------------------------------------------- 捏破的特效
  // 一下“啵”由几层组成：中心闪一下白光、一圈冲击波、几道漫画式的放射短线、
  // 一把碎片（形状跟款式走：膜片、小爱心、小星星、木屑、花瓣、彩色水滴），再把旁边的泡泡震得晃一晃
  const fx = { flashes: [], rings: [], lines: [], parts: [] };
  const fxBusy = () => fx.flashes.length || fx.rings.length || fx.lines.length || fx.parts.length;

  const partPaths = {};
  function partPath(kind) {
    if (!(kind in partPaths)) {
      let p = null;
      if (typeof Path2D === 'function' && (kind === 'heart' || kind === 'star')) {
        p = new Path2D();
        shapePoints(kind, 1).forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
        p.closePath();
      }
      partPaths[kind] = p;
    }
    return partPaths[kind];
  }

  function burstFX(b, sh, big) {
    const t = now(), r = sh.lay.r, st = sh.style;
    const tint = st.picture ? st.picture.tints[b.ti] : st.rainbow ? RAINBOW[b.ti] : null;
    const k = Math.max(0.85, r / 28); // 速度、重力跟着泡泡大小走；小泡泡也不能太弱
    fx.flashes.push({ x: b.x, y: b.y, t0: t, dur: big ? 260 : 140, r: big ? r * 2.2 : r });
    fx.rings.push({ x: b.x, y: b.y, t0: t, dur: big ? 620 : 360, r: big ? r * 2 : r, color: tint ? mixColor(tint, 0.5) : '#ffffff', w: Math.max(4, r * 0.22) });
    if (big) fx.rings.push({ x: b.x, y: b.y, t0: t + 90, dur: 700, r: r * 3.2, color: st.accent || '#ffffff', w: Math.max(3, r * 0.16) });
    if (!reduceMotion) {
      const nl = big ? 12 : 7, a0 = rand(0, TAU);
      for (let i = 0; i < nl; i++) {
        fx.lines.push({ x: b.x, y: b.y, a: a0 + (i * TAU) / nl + rand(-0.2, 0.2), t0: t, dur: rand(170, 250) * (big ? 1.6 : 1), r: big ? r * 1.6 : r, len: rand(0.55, 0.95), w: Math.max(2.5, r * 0.13) });
      }
    }
    const kind = st.fx || 'dot';
    const n = reduceMotion ? 4 : big ? 42 : 14;
    for (let i = 0; i < n; i++) {
      const ang = rand(0, TAU), sp = rand(150, 430) * k * (big ? 1.7 : 1);
      let color = '#ffffff';
      if (tint) color = i % 3 === 0 ? mixColor(tint, 0.45) : tint;
      else if (st.accent && i % 3 === 0) color = st.accent;
      fx.parts.push({
        x: b.x + Math.cos(ang) * r * 0.35, y: b.y + Math.sin(ang) * r * 0.35,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 80 * k,
        life: 0, max: rand(0.45, 0.8) * (big ? 1.5 : 1), size: Math.max(3.5, rand(0.2, 0.36) * r) * (big ? 1.3 : 1),
        rot: rand(0, TAU), vr: rand(-10, 10), kind: i % 4 === 3 ? 'dot' : kind, color,
        grav: (kind === 'drop' ? 950 : 480) * k,
      });
    }
    // 旁边的泡泡被震得往外弹一下
    const reach = sh.lay.sx * 1.35;
    for (const nb of sh.bubbles) {
      if (nb === b) continue;
      const dx = nb.x - b.x, dy = nb.y - b.y, d = Math.hypot(dx, dy);
      if (d > 0 && d < reach) { nb.nudgeAt = t; nb.nx = dx / d; nb.ny = dy / d; }
    }
  }

  function stepFX(dt) {
    for (let i = fx.parts.length - 1; i >= 0; i--) {
      const p = fx.parts[i];
      p.life += dt;
      if (p.life >= p.max) { fx.parts.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.vx *= 1 - 2.2 * dt; p.vy *= 1 - 1.1 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    }
  }

  function drawPart(p) {
    const s = p.size;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (p.kind === 'drop') {
      // 水滴：沿飞行方向拉长
      const v = Math.hypot(p.vx, p.vy);
      ctx.rotate(Math.atan2(p.vy, p.vx));
      ctx.scale(clamp(1 + v / 500, 1, 2.6), 1);
      ctx.beginPath(); ctx.arc(0, 0, s * 0.5, 0, TAU); ctx.fill();
    } else {
      ctx.rotate(p.rot);
      const path = partPath(p.kind);
      if (path) {
        ctx.scale(s * 0.75, s * 0.75);
        ctx.fill(path);
      } else if (p.kind === 'shard') {
        ctx.beginPath(); ctx.moveTo(s * 0.7, 0); ctx.lineTo(-s * 0.5, s * 0.45); ctx.lineTo(-s * 0.35, -s * 0.55); ctx.closePath(); ctx.fill();
      } else if (p.kind === 'chip') {
        ctx.fillRect(-s * 0.6, -s * 0.3, s * 1.2, s * 0.6);
      } else if (p.kind === 'petal') {
        ctx.scale(1, 0.5);
        ctx.beginPath(); ctx.arc(0, 0, s * 0.65, 0, TAU); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(0, 0, s * 0.45, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawFX(t) {
    // 闪光：叠加模式，亮一下就没
    ctx.globalCompositeOperation = 'lighter';
    for (let i = fx.flashes.length - 1; i >= 0; i--) {
      const f = fx.flashes[i], k = (t - f.t0) / f.dur;
      if (k >= 1) { fx.flashes.splice(i, 1); continue; }
      if (k < 0) continue;
      const rad = f.r * (0.5 + 0.8 * easeOutCubic(k));
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, rad);
      g.addColorStop(0, `rgba(255,255,255,${0.8 * (1 - k)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(f.x, f.y, rad, 0, TAU); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // 冲击波
    for (let i = fx.rings.length - 1; i >= 0; i--) {
      const rg = fx.rings[i], k = (t - rg.t0) / rg.dur;
      if (k >= 1) { fx.rings.splice(i, 1); continue; }
      if (k < 0) continue;
      ctx.globalAlpha = 0.8 * (1 - k);
      ctx.lineWidth = rg.w * (1 - k) + 0.5;
      ctx.strokeStyle = rg.color;
      ctx.beginPath(); ctx.arc(rg.x, rg.y, rg.r * (0.85 + 1.05 * easeOutCubic(k)), 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 放射短线：从泡泡边上往外冲，越冲越短。底下垫一道淡淡的墨色，浅色背景上也看得清
    ctx.lineCap = 'round';
    for (let i = fx.lines.length - 1; i >= 0; i--) {
      const l = fx.lines[i], k = (t - l.t0) / l.dur;
      if (k >= 1) { fx.lines.splice(i, 1); continue; }
      if (k < 0) continue;
      const e = easeOutCubic(k);
      const d0 = l.r * (1 + 0.75 * e), d1 = d0 + l.r * l.len * (1 - k);
      const ca = Math.cos(l.a), sa = Math.sin(l.a);
      const x0 = l.x + ca * d0, y0 = l.y + sa * d0, x1 = l.x + ca * d1, y1 = l.y + sa * d1;
      const w = l.w * (1 - 0.5 * k);
      ctx.globalAlpha = (1 - k * k) * 0.35;
      ctx.strokeStyle = INK;
      ctx.lineWidth = w + 2;
      ctx.beginPath(); ctx.moveTo(x0 + 1, y0 + 1.5); ctx.lineTo(x1 + 1, y1 + 1.5); ctx.stroke();
      ctx.globalAlpha = 1 - k * k;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 碎片
    for (const p of fx.parts) {
      const k = p.life / p.max;
      ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      ctx.fillStyle = p.color;
      drawPart(p);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- 捏
  const combo = { n: 0, last: -1e9 }; // 连着捏的个数：音高慢慢往上走
  function pop(b, src) {
    const t = now();
    if (!b || t < b.appearAt) return false;
    if (b.popped) { crinkle(b, src, 1); return false; }
    const S = spritesFor(sheet);
    b.popped = true;
    b.popAt = t;
    b.variant = (Math.random() * S.popped[0].length) | 0;
    const a = rand(-S.rot, S.rot);
    b.cos = Math.cos(a); b.sin = Math.sin(a);
    sheet.remaining--;
    state.total++;
    animUntil = Math.max(animUntil, t + 420);

    // 大约每 30 颗有一颗“暴击”：特效大一圈，声音更低更响
    const lucky = !reduceMotion && Math.random() < 1 / 30;
    burstFX(b, sheet, lucky);

    combo.n = t - combo.last < 380 ? combo.n + 1 : 0;
    combo.last = t;
    const lift = 1 + Math.min(combo.n, 14) * 0.016;
    Sound.pop(sheet.style.sound, ((b.x / W) * 2 - 1) * 0.6, lucky ? { p: 1.25, f: 0.84, n: combo.n } : { p: rand(0.85, 1.05), f: lift * rand(0.97, 1.03), n: combo.n });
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
    Sound.crinkle(sheet.style.crinkle, ((b.x / W) * 2 - 1) * 0.6, power);
    if (power >= 1) Haptics.light(src);
  }

  function celebrate(b, src) {
    const big = state.total % 1000 === 0;
    texts.push({ text: big ? `${state.total} 啵！！` : `${state.total} 啵！`, x: b.x, y: b.y - sheet.lay.r, t0: now(), dur: big ? 1700 : 1150, size: big ? 54 : 40 });
    burstFX(b, sheet, true);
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
    if (!reduceMotion) shake = big ? { t0: now(), dur: 420, mag: 9 } : { t0: now(), dur: 240, mag: 4 };
  }

  // 小动物款用自己的背景色；普通款随机挑一种“口味”，不和上一张重复
  function flavorFor(style, prev) {
    if (style.picture) return { name: '', color: style.picture.bg };
    const options = FLAVORS.filter((f) => f !== prev);
    return options[(Math.random() * options.length) | 0];
  }

  function nextSheet(x, y) {
    clearTimeout(nextTimer);
    const prev = sheet; // 正在换纸时再换，直接从当前这张开始
    const t = now();
    state.sheetNo++;
    store.set('sheetNo', state.sheetNo);
    const style = styleFor(state.sheetNo);
    sheet = buildSheet(flavorFor(style, prev.flavor), style, { x, y }, t);
    transition = { from: prev, x, y, t0: t, speed: sheet.speed, maxR: maxDist(x, y) };
    animUntil = Math.max(animUntil, t + 1200);
    Sound.whoosh();
    applyFlavor();
    Haptics.place(sheet.lay.film);
    for (const cur of cursors()) cur.lastB = null;
  }

  // ---------------------------------------------------------------- 界面
  function applyFlavor() {
    const c = sheet.flavor.color;
    document.documentElement.style.setProperty('--sheet', c);
    if (el.theme) el.theme.setAttribute('content', c);
    el.sheet.textContent = `第 ${state.sheetNo} 张 · ${sheet.flavor.name}${sheet.style.name}`;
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
    const b = bubbleAt(p.x, p.y, sheet.lay.sx * 0.62);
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
    const L = sheet.lay;
    const dx = tx - fx, dy = ty - fy;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (L.sx * 0.25)));
    for (let i = 1; i <= n; i++) {
      const b = bubbleAt(fx + (dx * i) / n, fy + (dy * i) / n, L.r * 0.95);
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
    return bubbleAt(cur.tx != null ? cur.tx : cur.x, cur.ty != null ? cur.ty : cur.y, sheet.lay.sx * 0.62);
  }

  // 十字键 / 方向键：一颗一颗跳，跳过图案里的空位。上下移动时记住目标横坐标，避免越走越偏
  function stepCursor(cur, dx, dy, src) {
    const L = sheet.lay, cells = sheet.cells;
    let b = targetOf(cur) || nearestBubble(cur.x, cur.y);
    if (!b) return;
    if (!cur.visible) { cur.visible = true; cur.tx = b.x; cur.ty = b.y; dirty = true; return; }
    let next = null;
    if (dx) {
      cur.goalX = null;
      for (let c = b.col + dx; c >= 0 && c < L.cols && !next; c += dx) next = cells[b.row * L.cols + c];
    } else if (dy) {
      const goal = cur.goalX != null ? cur.goalX : b.x;
      cur.goalX = goal;
      for (let r = b.row + dy; r >= 0 && r < L.rows && !next; r += dy) {
        let bd = Infinity;
        for (let c = 0; c < L.cols; c++) {
          const k = cells[r * L.cols + c];
          if (k && Math.abs(k.x - goal) < bd) { bd = Math.abs(k.x - goal); next = k; }
        }
      }
    }
    if (next) b = next; // 到边了就停在原地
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
        p.cur.x = W / 2 + (n - 1) * sheet.lay.sx; p.cur.y = H / 2;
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
    const F = boardFor(sh);
    ctx.drawImage(F.c, F.x, F.y, F.w, F.h);

    const S = spritesFor(sh);
    const r = sh.lay.r;
    for (const b of sh.bubbles) {
      if (t < b.appearAt) continue;
      const ia = t - b.appearAt;
      const grow = ia < 420 ? Math.max(0, easeOutBack(ia / 420, 2.4)) : 1;
      let x = b.x, y = b.y, sq = 1;
      const na = t - b.nudgeAt;
      if (na < 380) { // 旁边的泡泡破了：被震得往外弹一下再回来
        const k = na / 380, wave = Math.sin(k * Math.PI * 3) * (1 - k);
        x += b.nx * wave * r * 0.14; y += b.ny * wave * r * 0.14;
        sq = 1 + 0.06 * wave;
      }
      if (!b.popped) {
        drawSprite(S.bubble[b.ti], x, y, grow * sq, grow * sq, 0, 0);
        continue;
      }
      const age = t - b.popAt;
      // 破掉的薄膜 / 凹坑：从小一圈弹到正常大小
      let s = age < 280 ? 0.8 + 0.2 * easeOutBack(age / 280, 3) : 1;
      const wa = t - b.wobbleAt;
      if (wa < 260) s *= 1 + 0.08 * Math.sin((wa / 260) * Math.PI * 3) * (1 - wa / 260);
      s *= grow * sq;
      const spr = S.popped[b.ti][b.variant] || S.popped[b.ti][0], w = spr.size * s;
      ctx.setTransform(DPR * b.cos, DPR * b.sin, -DPR * b.sin, DPR * b.cos, DPR * (x + ox), DPR * (y + oy));
      ctx.drawImage(spr.c, -w / 2, -w / 2, w, w);
      ctx.setTransform(DPR, 0, 0, DPR, DPR * ox, DPR * oy);
      if (age < 100) { // 原来的泡泡：先鼓一下，再一下子炸开
        const k = age / 100;
        const sw = k < 0.35 ? 1 + 0.16 * (k / 0.35) : 1.16 + 0.3 * ((k - 0.35) / 0.65);
        ctx.globalAlpha = k < 0.35 ? 1 : Math.max(0, 1 - (k - 0.35) / 0.65);
        drawSprite(S.bubble[b.ti], x, y, sw * grow, sw * grow, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
    if (F.deco) ctx.drawImage(F.deco, F.x, F.y, F.w, F.h);
  }

  function drawSweep(t) {
    if (reduceMotion || t < sweep.t0) return;
    const k = (t - sweep.t0) / sweep.dur;
    if (k > 1) { sweep.t0 = t + rand(6000, 11000); return; }
    const F = boardFor(sheet), span = Math.hypot(W, H);
    if (!F.clip) return;
    ctx.save();
    ctx.clip(F.clip);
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
    const r = sheet.lay.r;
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
      const b = bubbleAt(hover.x, hover.y, sheet.lay.sx * 0.62);
      if (b && !b.popped && t >= b.appearAt + 420) {
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath(); ctx.arc(b.x, b.y, sheet.lay.r + 3, 0, TAU); ctx.stroke();
      }
    }

    drawFX(t);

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
    stepFX(dt);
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
      if (readLayout().key !== area.key) onResize();
    }
    readPads(dt, t);
    easeCursors(dt);
    step(dt);
    const sweeping = !reduceMotion && t >= sweep.t0 && t <= sweep.t0 + sweep.dur + 50;
    if (dirty || sweeping || t < animUntil || transition || shake || fxBusy() || confetti.length || texts.length) {
      draw(t);
      dirty = false;
    }
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- 尺寸变化
  let resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    setupCanvas();
    area = computeArea();
    resetSprites();
    const untouched = !state.started && !transition && sheet.remaining === sheet.bubbles.length;
    if (untouched) {
      // 还没开始玩：按新尺寸重新铺一张，带出场动画
      sheet = buildSheet(sheet.flavor, sheet.style, { x: W / 2, y: H / 2 }, now() + 100);
      animUntil = now() + 1600;
    } else {
      const before = sheet;
      sheet = refitSheet(sheet);
      if (transition) transition.from = refitSheet(transition.from);
      if (sheet !== before) { animUntil = now() + 1000; checkComplete(W / 2, H / 2); }
    }
    Haptics.place(sheet.lay.film);
    for (const cur of cursors()) { cur.x = clamp(cur.x, 0, W); cur.y = clamp(cur.y, 0, H); cur.tx = cur.ty = null; }
    dirty = true;
  }
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(onResize, 120); });
  // 样式表 / 字体到位后马上再量一次，不用等下一次定时检查
  const relayoutIfMoved = () => { if (area && sheet && readLayout().key !== area.key) onResize(); };
  window.addEventListener('load', relayoutIfMoved);

  // ---------------------------------------------------------------- 启动
  // 任何手势都尝试解锁音频（iOS / Chrome 的自动播放限制）
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, () => { Sound.unlock(); }, { capture: true, passive: true });
  }
  document.addEventListener('gesturestart', (e) => e.preventDefault()); // iOS 双指缩放
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.set('total', state.total); });
  window.addEventListener('pagehide', () => store.set('total', state.total));

  el.start.addEventListener('click', (e) => {
    if (e.target.closest('a')) return; // 点“去玩咔嚓”就直接跳转
    start(lastPointerType === 'mouse' ? 'mouse' : 'touch');
  });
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
  area = computeArea();
  if (Haptics.overlay) el.hud.parentNode.insertBefore(Haptics.overlay, el.hud); // 盖在画布上面、顶栏和按钮下面
  kbCursor.x = W / 2;
  kbCursor.y = H / 2;
  {
    const first = styleFor(state.sheetNo);
    sheet = buildSheet(flavorFor(first, null), first, { x: W / 2, y: H / 2 }, now() + 250);
  }
  Haptics.place(sheet.lay.film);
  Haptics.sync();
  animUntil = now() + 1400;
  applyFlavor();
  updateCount(false);
  syncButtons();
  if (document.fonts && document.fonts.load) document.fonts.load('40px "Bobo Kuaile"').then(() => { dirty = true; relayoutIfMoved(); }).catch(() => {});
  requestAnimationFrame(frame);

  // 方便调试：在控制台看状态
  window.__bobo = { state, get sheet() { return sheet; }, get geo() { return sheet.lay; }, pads, kbCursor, nextSheet, Sound, Synth, STYLES };
})();
