/*! NOVA QUANTUM AI v1.0.0 - Demo Trading Terminal (SIMULATION ONLY)
 *  All candles, indicators and signals are generated locally from a random-walk simulation.
 *  No live market data, no external API, no order placement, no credentials. Educational use only.
 */
(function () {
  'use strict';

  var VER = '1.0.0', ID = 'nova-quantum-root';
  var TFS = [[5, '5s'], [15, '15s'], [30, '30s'], [60, '1m'], [300, '5m'], [900, '15m']];
  var PAIRS = [
    { n: 'EUR/USD', p: 1.0850, v: 0.00012, d: 5 }, { n: 'GBP/USD', p: 1.2700, v: 0.00015, d: 5 },
    { n: 'USD/JPY', p: 151.20, v: 0.015, d: 3 }, { n: 'AUD/USD', p: 0.6550, v: 0.0001, d: 5 },
    { n: 'USD/CAD', p: 1.3600, v: 0.00012, d: 5 }, { n: 'EUR/GBP', p: 0.8560, v: 0.0001, d: 5 },
    { n: 'BTC/USD', p: 65000, v: 12, d: 2 }
  ];

  /* ---------- Simulation + indicator engine (pure) ---------- */
  function gauss() { var u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  function ema(a, p) {
    var r = new Array(a.length).fill(null); if (a.length < p) return r;
    var s = 0, i; for (i = 0; i < p; i++) s += a[i];
    var e = s / p, k = 2 / (p + 1); r[p - 1] = e;
    for (i = p; i < a.length; i++) { e = a[i] * k + e * (1 - k); r[i] = e; }
    return r;
  }
  function rsi(c, p) {
    var r = new Array(c.length).fill(null); if (c.length <= p) return r;
    var g = 0, l = 0, i, d;
    for (i = 1; i <= p; i++) { d = c[i] - c[i - 1]; if (d >= 0) g += d; else l -= d; }
    g /= p; l /= p; r[p] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (i = p + 1; i < c.length; i++) {
      d = c[i] - c[i - 1]; g = (g * (p - 1) + (d > 0 ? d : 0)) / p; l = (l * (p - 1) + (d < 0 ? -d : 0)) / p;
      r[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return r;
  }
  function macd(c) {
    var n = c.length, a = ema(c, 12), b = ema(c, 26), line = [], sig = new Array(n).fill(null), i, f = -1;
    for (i = 0; i < n; i++) { line.push(a[i] != null && b[i] != null ? a[i] - b[i] : null); if (f < 0 && line[i] != null) f = i; }
    if (f >= 0) { var es = ema(line.slice(f), 9); for (i = 0; i < es.length; i++) sig[f + i] = es[i]; }
    return { line: line, sig: sig };
  }
  function calc(c) {
    if (c.length < 35) return null;
    var e9 = ema(c, 9), e21 = ema(c, 21), r = rsi(c, 14), m = macd(c), i = c.length - 1;
    var hist = m.line[i] - m.sig[i];
    return { e9: e9, e21: e21, rsi: r[i], macd: m.line[i], hist: hist, trend: e9[i] > e21[i] ? 'UP' : (e9[i] < e21[i] ? 'DOWN' : 'FLAT') };
  }

  function newSim(pair, tf) {
    var s = { pair: pair, tf: tf, cs: [], cur: null, tick: 0, regime: 0, price: pair.p };
    s.sigma = pair.v * Math.sqrt(tf / 5); s.steps = Math.max(10, Math.min(tf, 8) * 5);
    var i, k, o, h, l;
    for (i = 0; i < 90; i++) {
      flip(s); o = s.price; h = o; l = o;
      for (k = 0; k < s.steps; k++) { stepPrice(s); if (s.price > h) h = s.price; if (s.price < l) l = s.price; }
      s.cs.push({ o: o, h: h, l: l, c: s.price });
    }
    return s;
  }
  function flip(s) { if (Math.random() < 0.18) s.regime = [-1, 0, 1][Math.floor(Math.random() * 3)]; }
  function stepPrice(s) {
    s.price += gauss() * s.sigma / Math.sqrt(s.steps) + s.regime * s.sigma * 0.35 / s.steps;
    if (s.price < s.pair.p * 0.5) s.price = s.pair.p * 0.5;
  }
  function tickSim(s) {
    if (!s.cur) { flip(s); s.cur = { o: s.price, h: s.price, l: s.price, c: s.price }; s.tick = 0; }
    stepPrice(s); var c = s.cur; c.c = s.price; if (s.price > c.h) c.h = s.price; if (s.price < c.l) c.l = s.price;
    if (++s.tick >= s.steps) { s.cs.push(c); if (s.cs.length > 150) s.cs.shift(); s.cur = null; }
  }
  function series(s) { return s.cur ? s.cs.concat([s.cur]) : s.cs.slice(); }

  // Always UP or DOWN. Direction follows the simulated indicators (3 votes, never a tie).
  function makeSignal(ind) {
    var v = (ind.e9[ind.e9.length - 1] > ind.e21[ind.e21.length - 1] ? 1 : -1) + (ind.rsi > 50 ? 1 : -1) + (ind.hist > 0 ? 1 : -1);
    return { dir: v > 0 ? 'UP' : 'DOWN', votes: v, score: Math.min(95, Math.round(60 + Math.abs(v) * 8 + Math.random() * 9)) };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { ema: ema, rsi: rsi, macd: macd, calc: calc, newSim: newSim, tickSim: tickSim, series: series, makeSignal: makeSignal, PAIRS: PAIRS };
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  /* ---------- Duplicate protection ---------- */
  if (window.__NOVA_QUANTUM__) { try { window.__NOVA_QUANTUM__.show(); } catch (e) {} return; }

  /* ---------- State / helpers ---------- */
  var S = { pair: PAIRS[0], tf: 5, exp: 5, sound: true, deep: true, sim: null, scanning: false, hist: [], last: null };
  var L = [], TM = [], IV = [], RAF = 0, root, panel, orb, chart, ctx, ac = null, alive = true;
  function on(t, e, f, o) { t.addEventListener(e, f, o); L.push([t, e, f, o]); }
  function later(f, ms) { var id = setTimeout(f, ms); TM.push(id); return id; }
  function every(f, ms) { var id = setInterval(f, ms); IV.push(id); return id; }
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function R(n) { return root.querySelector('[data-r="' + n + '"]'); }
  function fp(x) { return x == null || !isFinite(x) ? '-' : x.toFixed(S.pair.d); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function lab(s) { return s >= 60 ? (s / 60) + 'm' : s + 's'; }

  /* ---------- CSS (all rules scoped to the NQ root id) ---------- */
  var CSS = [
    '&{position:fixed;inset:0;pointer-events:none;z-index:2147483600;font-family:"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;font-size:13px;line-height:1.35;color:#d7dde6;-webkit-text-size-adjust:100%}',
    '& *{box-sizing:border-box;margin:0;padding:0;font-family:inherit;letter-spacing:normal;text-transform:none}',
    '& button,& select,& input{pointer-events:auto;font:inherit;color:inherit;outline:none}',
    '& .q-win{position:fixed;pointer-events:auto;display:flex;flex-direction:column;background:#0e1116;border:1px solid #232a35;border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.7),0 0 0 1px rgba(0,190,255,.12);overflow:hidden;animation:qIn .3s ease}',
    '& .q-win.hide{display:none}',
    '& .q-win.max{left:6px!important;top:6px!important;width:calc(100vw - 12px)!important;height:calc(100vh - 12px)!important}',
    '& .q-win.min{height:auto!important}& .q-win.min .q-bd{display:none}',
    '& .q-hd{display:flex;align-items:center;gap:10px;padding:9px 12px;background:linear-gradient(180deg,#161b23,#11151b);border-bottom:1px solid #232a35;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}',
    '& .q-br{flex:1;min-width:0}',
    '& .q-br b{display:block;font-size:14px;font-weight:800;letter-spacing:.12em!important;color:#fff}',
    '& .q-br b i{font-style:normal;color:#18c8ff}',
    '& .q-br small{font-size:9px;letter-spacing:.16em!important;color:#6b7788}',
    '& .q-clk{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;color:#18c8ff}',
    '& .q-demo{padding:3px 7px;border-radius:5px;background:#3a2a05;color:#ffb62e;border:1px solid #6b4a0c;font-size:10px;font-weight:800;letter-spacing:.1em!important}',
    '& .q-wc{display:flex;gap:5px}',
    '& .q-wc button{width:32px;height:32px;border-radius:7px;border:1px solid #2a3340;background:#151a22;cursor:pointer;font-size:15px;line-height:1}',
    '& .q-wc button[data-a=close]:hover{background:#3a1218;border-color:#7a1f2c}',
    '& .q-bd{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:10px;-webkit-overflow-scrolling:touch}',
    '& .q-warn{padding:7px 9px;border-radius:7px;background:#1d1708;border:1px solid #4b3a10;color:#e6c068;font-size:11px;margin-bottom:10px}',
    '& .q-g3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}',
    '& .q-f label{display:block;font-size:9px;font-weight:700;letter-spacing:.14em!important;color:#6b7788;margin-bottom:3px}',
    '& .q-f select{width:100%;min-height:40px;padding:6px 8px;border-radius:8px;border:1px solid #2a3340;background:#151a22;font-size:15px}',
    '& .q-f select:focus{border-color:#18c8ff}',
    '& .q-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}',
    '& .q-pill{padding:4px 9px;border-radius:999px;font-size:10px;font-weight:800;letter-spacing:.1em!important;background:#151a22;border:1px solid #2a3340;color:#8b97a8}',
    '& .q-pill.on{color:#18c8ff;border-color:#18c8ff;box-shadow:0 0 10px rgba(24,200,255,.35)}',
    '& .q-pill.ok{color:#19d37a;border-color:#19d37a}',
    '& .q-px{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:16px;font-weight:700;color:#fff}',
    '& .q-snd{min-height:32px;padding:3px 9px;border-radius:8px;border:1px solid #2a3340;background:#151a22;cursor:pointer;font-size:11px;font-weight:700}',
    '& .q-ch{position:relative;border:1px solid #232a35;border-radius:9px;overflow:hidden;background:#0b0e13;height:210px}',
    '& .q-ch canvas{display:block;width:100%;height:100%}',
    '& .q-sc{position:absolute;left:0;right:0;top:0;height:2px;background:#19ff9a;box-shadow:0 0 12px 3px #19ff9a,0 0 30px 10px rgba(25,255,154,.35);display:none;pointer-events:none}',
    '& .q-sc.on{display:block;animation:qScan 1.5s ease-in-out infinite alternate}',
    '& .q-ch.scan{box-shadow:inset 0 0 30px rgba(25,255,154,.18);border-color:#19d37a}',
    '& .q-ind{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin:8px 0 10px}',
    '& .q-ind div{background:#12161d;border:1px solid #232a35;border-radius:8px;padding:6px 4px;text-align:center}',
    '& .q-ind span{display:block;font-size:8.5px;letter-spacing:.1em!important;color:#6b7788}',
    '& .q-ind b{display:block;font-size:12px;font-family:ui-monospace,Menlo,Consolas,monospace;margin-top:2px}',
    '& .up{color:#19d37a}& .dn{color:#ff4560}',
    '& .q-go{width:100%;min-height:56px;border-radius:11px;border:1px solid #18c8ff;background:linear-gradient(135deg,#0a7fb0,#1550d6);color:#fff;font-weight:800;font-size:16px;letter-spacing:.14em!important;cursor:pointer;transition:.2s;box-shadow:0 0 22px rgba(24,200,255,.3)}',
    '& .q-go:active{transform:scale(.98)}& .q-go.busy{background:#0f2b22;border-color:#19d37a;color:#19ff9a;animation:qPulse 1.1s infinite}',
    '& .q-prog{height:5px;border-radius:4px;background:#1a2029;margin-top:8px;overflow:hidden}',
    '& .q-prog i{display:block;height:100%;width:0;background:linear-gradient(90deg,#18c8ff,#19ff9a)}',
    '& .q-st{margin-top:5px;font-size:11px;color:#8b97a8;display:flex;justify-content:space-between}',
    '& .q-res{margin-top:10px;border:1px solid #232a35;border-radius:11px;padding:12px;background:#12161d;animation:qIn .3s ease}',
    '& .q-res.UP{border-color:#19d37a;box-shadow:0 0 22px rgba(25,211,122,.2)}& .q-res.DOWN{border-color:#ff4560;box-shadow:0 0 22px rgba(255,69,96,.2)}',
    '& .q-sig{text-align:center;font-size:40px;font-weight:900;letter-spacing:.14em!important}',
    '& .q-res.UP .q-sig{color:#19d37a}& .q-res.DOWN .q-sig{color:#ff4560}',
    '& .q-row{display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px dashed #232a35;font-size:12px}',
    '& .q-row:last-of-type{border-bottom:0}& .q-row span{color:#6b7788}& .q-row b{text-align:right}',
    '& .q-note{margin-top:8px;padding:7px;border-radius:7px;background:#1d1708;border:1px solid #4b3a10;color:#e6c068;font-size:11px;text-align:center}',
    '& .q-btn{min-height:40px;padding:6px 12px;border-radius:9px;border:1px solid #2a3340;background:#151a22;cursor:pointer;font-weight:700;font-size:12px}',
    '& .q-btn.red{color:#ff7d90;border-color:#6e2430}& .q-btn.sm{min-height:32px;padding:3px 9px}',
    '& .q-h{display:flex;justify-content:space-between;align-items:center;margin:14px 0 6px;font-size:10px;font-weight:800;letter-spacing:.14em!important;color:#18c8ff}',
    '& .q-it{display:flex;justify-content:space-between;gap:8px;padding:7px 9px;border:1px solid #232a35;border-radius:8px;background:#11151b;margin-bottom:5px;font-size:11px}',
    '& .q-it b{font-size:12px}& .q-it small{display:block;color:#6b7788;font-size:10px}',
    '& .q-rs{position:absolute;right:0;bottom:0;width:28px;height:28px;touch-action:none;pointer-events:auto;cursor:nwse-resize;background:linear-gradient(135deg,transparent 55%,#18c8ff 56%,transparent 62%,transparent 72%,#18c8ff 73%,transparent 79%)}',
    '& .q-win.min .q-rs{display:none}',
    '& .q-orb{position:fixed;right:14px;bottom:90px;width:54px;height:54px;border-radius:14px;pointer-events:auto;cursor:pointer;display:none;align-items:center;justify-content:center;font-weight:900;font-size:15px;color:#fff;background:linear-gradient(135deg,#0a7fb0,#1550d6);border:1px solid #18c8ff;box-shadow:0 0 24px rgba(24,200,255,.5);touch-action:none;user-select:none;-webkit-user-select:none}',
    '& .q-orb.on{display:flex;animation:qIn .3s ease}',
    '& .q-deep{display:none;margin-top:10px;border:1px solid #1d6e4a;border-radius:11px;padding:11px;background:radial-gradient(circle at 15% 0%,rgba(25,255,154,.07),#081009);box-shadow:inset 0 0 26px rgba(25,255,154,.06);animation:qIn .3s ease}',
    '& .q-deep.on{display:block}',
    '& .q-deep .dhd{display:flex;align-items:center;justify-content:space-between;margin-bottom:9px}',
    '& .q-deep .dhd b{color:#19ff9a;font-size:12px;letter-spacing:.12em!important;font-family:ui-monospace,Menlo,Consolas,monospace}',
    '& .q-deep .dhd small{display:block;color:#3f8f6b;font-size:9px;letter-spacing:.08em!important;margin-top:1px;font-family:ui-monospace,Menlo,Consolas,monospace}',
    '& .q-ring{position:relative;width:38px;height:38px;flex:none}',
    '& .q-ring svg{width:100%;height:100%;transform:rotate(-90deg)}',
    '& .q-ring circle{fill:none;stroke-width:3}',
    '& .q-ring .bg{stroke:#15241c}& .q-ring .fg{stroke:#19ff9a;stroke-linecap:round;transition:stroke-dashoffset .15s linear}',
    '& .q-ring span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:800;color:#19ff9a;font-family:ui-monospace,Menlo,Consolas,monospace}',
    '& .q-wave{display:flex;align-items:flex-end;gap:2px;height:30px;margin-bottom:9px;padding:4px 6px;border-radius:6px;background:#0a1510;border:1px solid #163a28}',
    '& .q-wave i{flex:1;background:linear-gradient(180deg,#19ff9a,#0a6b45);border-radius:1px;min-height:2px;transition:height .18s ease}',
    '& .q-dgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:9px}',
    '& .q-dgrid div{background:#0a1510;border:1px solid #163a28;border-radius:6px;padding:5px 4px;text-align:center}',
    '& .q-dgrid b{display:block;font-size:10px;color:#19ff9a;font-family:ui-monospace,Menlo,Consolas,monospace}',
    '& .q-dgrid span{display:block;font-size:7.5px;letter-spacing:.08em!important;color:#3f8f6b;margin-top:1px}',
    '& .q-log{height:92px;overflow:hidden;border-radius:6px;background:#060c08;border:1px solid #163a28;padding:7px 9px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:10px;color:#3bd98c}',
    '& .q-log div{opacity:0;transform:translateY(3px);animation:qLog .25s ease forwards;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '& .q-log div b{color:#19ff9a}',
    '& .q-dfoot{margin-top:8px;font-size:9.5px;letter-spacing:.06em!important;color:#3f8f6b;text-align:center;font-family:ui-monospace,Menlo,Consolas,monospace}',
    '@keyframes qIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}',
    '@keyframes qScan{from{top:0}to{top:calc(100% - 2px)}}',
    '@keyframes qPulse{0%,100%{box-shadow:0 0 10px rgba(25,255,154,.25)}50%{box-shadow:0 0 28px rgba(25,255,154,.6)}}',
    '@keyframes qLog{to{opacity:1;transform:none}}'
  ].join('\n').replace(/&/g, '#' + ID);

  /* ---------- Build UI ---------- */
  function build() {
    var old = document.getElementById(ID); if (old) old.remove();
    root = el('div'); root.id = ID;
    var st = el('style'); st.textContent = CSS; root.appendChild(st);
    panel = el('div', 'q-win');
    panel.innerHTML =
      '<div class="q-hd"><div class="q-br"><b>NOVA <i>QUANTUM</i> AI</b><small>DEMO SIMULATION TERMINAL</small></div>' +
      '<span class="q-clk" data-r="clk">--:--:--</span><span class="q-demo">DEMO</span>' +
      '<div class="q-wc"><button data-a="min" aria-label="Minimize">&minus;</button><button data-a="max" aria-label="Maximize">&#9633;</button><button data-a="close" aria-label="Close">&times;</button></div></div>' +
      '<div class="q-bd">' +
      '<div class="q-warn">SIMULATION ONLY: candles, indicators and signals are generated locally from random data. They are not live market data and have no predictive value. Not financial advice.</div>' +
      '<div class="q-g3"><div class="q-f"><label>PAIR (SIM)</label><select data-r="pair"></select></div><div class="q-f"><label>TIMEFRAME</label><select data-r="tf"></select></div><div class="q-f"><label>EXPIRY</label><select data-r="exp"></select></div></div>' +
      '<div class="q-bar"><span class="q-pill" data-r="pill">SCANNER IDLE</span><span class="q-px" data-r="px">-</span><button class="q-snd" data-r="deepTog">DEEP SCAN ON</button><button class="q-snd" data-r="snd">SOUND ON</button></div>' +
      '<div class="q-ch" data-r="chw"><canvas data-r="cv"></canvas><div class="q-sc" data-r="sc"></div></div>' +
      '<div class="q-ind"><div><span>EMA 9</span><b data-r="i9">-</b></div><div><span>EMA 21</span><b data-r="i21">-</b></div><div><span>RSI 14</span><b data-r="irsi">-</b></div><div><span>MACD</span><b data-r="imacd">-</b></div><div><span>TREND</span><b data-r="itr">-</b></div></div>' +
      '<div class="q-deep" data-r="deep"><div class="dhd"><div><b data-r="dsess">SIM-SESSION</b><small>LOCAL SIMULATION ENGINE &middot; NO EXTERNAL ACCESS</small></div><div class="q-ring"><svg viewBox="0 0 40 40"><circle class="bg" cx="20" cy="20" r="16"/><circle class="fg" data-r="dring" cx="20" cy="20" r="16" stroke-dasharray="100.5" stroke-dashoffset="100.5"/></svg><span data-r="dpct">0%</span></div></div>' +
      '<div class="q-wave" data-r="dwave"></div>' +
      '<div class="q-dgrid"><div><span>SIM OPEN</span><b data-r="dopen">-</b></div><div><span>SIM HIGH</span><b data-r="dhigh">-</b></div><div><span>SIM LOW</span><b data-r="dlow">-</b></div></div>' +
      '<div class="q-log" data-r="dlog"></div>' +
      '<div class="q-dfoot">SIMULATED READOUT &middot; NOT CONNECTED TO ANY BROKER OR EXCHANGE</div></div>' +
      '<button class="q-go" data-r="go">START SCANNING</button>' +
      '<div class="q-prog"><i data-r="bar"></i></div><div class="q-st"><span data-r="msg">Ready</span><span data-r="el">0.0s</span></div>' +
      '<div data-r="res"></div>' +
      '<div class="q-h"><span>SIGNAL HISTORY (SIMULATED)</span><button class="q-btn sm" data-r="clr">CLEAR</button></div><div data-r="hist"></div>' +
      '<button class="q-btn red" data-r="rm" style="width:100%;margin-top:10px">REMOVE NOVA QUANTUM</button>' +
      '</div><div class="q-rs"></div>';
    root.appendChild(panel);
    orb = el('div', 'q-orb', 'NQ'); orb.setAttribute('role', 'button'); orb.setAttribute('aria-label', 'Reopen NOVA QUANTUM AI');
    root.appendChild(orb);
    (document.body || document.documentElement).appendChild(root);
    var w = Math.min(window.innerWidth * 0.95, 470), h = Math.min(window.innerHeight * 0.88, 760);
    panel.style.width = w + 'px'; panel.style.height = h + 'px';
    panel.style.left = Math.max(4, (window.innerWidth - w) / 2) + 'px'; panel.style.top = Math.max(4, (window.innerHeight - h) / 2) + 'px';
    chart = R('cv'); ctx = chart.getContext('2d');
  }

  /* ---------- Window behaviour ---------- */
  function drag(handle, target, tap) {
    var a = false, m = false, sx, sy, ox, oy;
    on(handle, 'pointerdown', function (e) {
      if (e.target.closest('[data-a]')) return;
      a = true; m = false; sx = e.clientX; sy = e.clientY; var r = target.getBoundingClientRect(); ox = r.left; oy = r.top;
      try { handle.setPointerCapture(e.pointerId); } catch (x) {}
    });
    on(handle, 'pointermove', function (e) {
      if (!a) return; var dx = e.clientX - sx, dy = e.clientY - sy;
      if (!m && Math.hypot(dx, dy) < 6) return; m = true;
      if (target.classList.contains('max')) return;
      target.style.left = Math.min(Math.max(0, ox + dx), window.innerWidth - 70) + 'px';
      target.style.top = Math.min(Math.max(0, oy + dy), window.innerHeight - 40) + 'px';
      target.style.right = 'auto'; target.style.bottom = 'auto';
    });
    on(handle, 'pointerup', function () { var t = a && !m; a = false; if (t && tap) tap(); });
    on(handle, 'pointercancel', function () { a = false; });
  }
  function show() { panel.classList.remove('hide', 'min'); orb.classList.remove('on'); }
  function hide() { panel.classList.add('hide'); orb.classList.add('on'); }

  function wireWindow() {
    drag(panel.querySelector('.q-hd'), panel); drag(orb, orb, show);
    var rs = panel.querySelector('.q-rs'), z = null;
    on(rs, 'pointerdown', function (e) { var r = panel.getBoundingClientRect(); z = { x: e.clientX, y: e.clientY, w: r.width, h: r.height }; try { rs.setPointerCapture(e.pointerId); } catch (x) {} });
    on(rs, 'pointermove', function (e) {
      if (!z) return;
      panel.style.width = Math.min(Math.max(300, z.w + e.clientX - z.x), window.innerWidth - 6) + 'px';
      panel.style.height = Math.min(Math.max(380, z.h + e.clientY - z.y), window.innerHeight - 6) + 'px';
    });
    on(rs, 'pointerup', function () { z = null; }); on(rs, 'pointercancel', function () { z = null; });
    Array.prototype.forEach.call(panel.querySelectorAll('[data-a]'), function (b) {
      on(b, 'click', function () {
        var a = b.getAttribute('data-a');
        if (a === 'min') panel.classList.toggle('min'); else if (a === 'max') { panel.classList.remove('min'); panel.classList.toggle('max'); } else hide();
      });
    });
    on(window, 'resize', function () {
      var r = panel.getBoundingClientRect();
      if (r.right > window.innerWidth) panel.style.left = Math.max(0, window.innerWidth - r.width) + 'px';
      if (r.bottom > window.innerHeight) panel.style.top = Math.max(0, window.innerHeight - r.height) + 'px';
    });
  }

  /* ---------- Chart rendering ---------- */
  function draw() {
    RAF = requestAnimationFrame(draw);
    if (!alive || panel.classList.contains('hide') || panel.classList.contains('min')) return;
    var w = chart.clientWidth, h = chart.clientHeight; if (!w || !h) return;
    var dpr = window.devicePixelRatio || 1;
    if (chart.width !== Math.round(w * dpr) || chart.height !== Math.round(h * dpr)) { chart.width = Math.round(w * dpr); chart.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, w, h);
    var all = series(S.sim), M = Math.max(20, Math.min(70, Math.floor((w - 60) / 8))), off = all.length - M;
    var vis = all.slice(-M), i, hi = -Infinity, lo = Infinity, cl = all.map(function (x) { return x.c; });
    for (i = 0; i < vis.length; i++) { if (vis[i].h > hi) hi = vis[i].h; if (vis[i].l < lo) lo = vis[i].l; }
    var pd = (hi - lo) * 0.1 || S.pair.v; hi += pd; lo -= pd;
    var pw = 56, cw = (w - pw) / vis.length, y = function (p) { return 6 + (hi - p) / (hi - lo) * (h - 12); };
    ctx.font = '10px ui-monospace,Menlo,Consolas,monospace'; ctx.textBaseline = 'middle';
    for (i = 0; i <= 4; i++) {
      var gy = 6 + i * (h - 12) / 4; ctx.strokeStyle = '#161c25'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w - pw, gy); ctx.stroke();
      ctx.fillStyle = '#5d6877'; ctx.fillText((hi - i * (hi - lo) / 4).toFixed(S.pair.d), w - pw + 4, gy);
    }
    for (i = 0; i < vis.length; i++) {
      var k = vis[i], x = i * cw + cw / 2, up = k.c >= k.o, col = up ? '#19d37a' : '#ff4560';
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y(k.h)); ctx.lineTo(x, y(k.l)); ctx.stroke();
      var t = y(Math.max(k.o, k.c)), bh = Math.max(1, Math.abs(y(k.o) - y(k.c)));
      ctx.fillRect(x - cw * 0.32, t, cw * 0.64, bh);
    }
    [[ema(cl, 9), '#18c8ff'], [ema(cl, 21), '#ffb62e']].forEach(function (e) {
      ctx.strokeStyle = e[1]; ctx.lineWidth = 1.4; ctx.beginPath(); var st = false;
      for (var j = 0; j < vis.length; j++) { var v = e[0][off + j]; if (v == null) continue; var xx = j * cw + cw / 2; if (!st) { ctx.moveTo(xx, y(v)); st = true; } else ctx.lineTo(xx, y(v)); }
      ctx.stroke();
    });
    var last = cl[cl.length - 1], ly = y(last), lc = last >= vis[vis.length - 1].o ? '#19d37a' : '#ff4560';
    ctx.setLineDash([4, 3]); ctx.strokeStyle = lc; ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(w - pw, ly); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = lc; ctx.fillRect(w - pw, ly - 8, pw, 16); ctx.fillStyle = '#000'; ctx.fillText(last.toFixed(S.pair.d), w - pw + 4, ly);
    ctx.fillStyle = 'rgba(24,200,255,.35)'; ctx.fillText('SIMULATED DATA', 8, h - 9);
  }

  function updateInd() {
    var cl = series(S.sim).map(function (x) { return x.c; }), c = calc(cl); if (!c) return;
    var i = cl.length - 1;
    R('px').textContent = fp(cl[i]);
    R('i9').textContent = fp(c.e9[i]); R('i21').textContent = fp(c.e21[i]); R('irsi').textContent = c.rsi.toFixed(1);
    var mb = R('imacd'); mb.textContent = (c.hist >= 0 ? '+' : '') + c.hist.toPrecision(2); mb.className = c.hist >= 0 ? 'up' : 'dn';
    var tb = R('itr'); tb.textContent = c.trend; tb.className = c.trend === 'UP' ? 'up' : (c.trend === 'DOWN' ? 'dn' : '');
  }

  /* ---------- Sound ---------- */
  function beep(dir) {
    if (!S.sound) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      [dir === 'UP' ? [660, 0] : [520, 0], dir === 'UP' ? [880, 0.16] : [380, 0.16]].forEach(function (n) {
        var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + n[1];
        o.type = 'sine'; o.frequency.value = n[0]; o.connect(g); g.connect(ac.destination);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
        o.start(t); o.stop(t + 0.17);
      });
    } catch (e) {}
  }

  /* ---------- Deep Scan visual readout (cosmetic; honestly labeled; reads only the local simulation) ---------- */
  var DLOG = ['Linking local simulation engine', 'Sampling simulated candles', 'Computing EMA 9 / EMA 21', 'Computing RSI 14', 'Computing MACD histogram', 'Scoring simulated confluence', 'Simulated signal ready'];
  var dWaveTimer = 0, dLogShown = 0;
  function hexId() { var s = ''; while (s.length < 8) s += Math.floor(Math.random() * 16).toString(16); return 'SIM-' + s.slice(0, 4).toUpperCase() + '-' + s.slice(4).toUpperCase(); }
  function buildWave() {
    var w = R('dwave'); w.innerHTML = '';
    for (var i = 0; i < 28; i++) w.appendChild(el('i'));
  }
  function tickWave() {
    var bars = R('dwave') ? R('dwave').children : [];
    for (var i = 0; i < bars.length; i++) bars[i].style.height = (18 + Math.random() * 80) + '%';
  }
  function deepReadout() {
    var cur = S.sim && (S.sim.cur || S.sim.cs[S.sim.cs.length - 1]);
    if (!cur) return;
    R('dopen').textContent = cur.o.toFixed(S.pair.d); R('dhigh').textContent = cur.h.toFixed(S.pair.d); R('dlow').textContent = cur.l.toFixed(S.pair.d);
  }
  function deepLogLine(msg, strong) {
    var box = R('dlog'); if (!box) return;
    var d = el('div'); d.innerHTML = (strong ? '<b>&#10003; </b>' : '&middot; ') + msg;
    box.appendChild(d); box.scrollTop = box.scrollHeight;
    while (box.children.length > 7) box.removeChild(box.firstChild);
  }
  function deepRing(p) {
    var r = R('dring'); if (!r) return;
    r.style.strokeDashoffset = (100.5 * (1 - p)).toFixed(1); R('dpct').textContent = Math.round(p * 100) + '%';
  }
  function startDeep() {
    if (!S.deep) { R('deep').classList.remove('on'); return; }
    R('deep').classList.add('on'); R('dsess').textContent = hexId(); R('dlog').innerHTML = ''; dLogShown = 0;
    buildWave(); tickWave(); deepReadout(); deepRing(0);
    if (dWaveTimer) clearInterval(dWaveTimer);
    dWaveTimer = setInterval(function () { if (alive) { tickWave(); deepReadout(); } }, 160);
  }
  function stopDeepWave() { if (dWaveTimer) { clearInterval(dWaveTimer); dWaveTimer = 0; } }

  /* ---------- Scanner ---------- */
  var STEPS = ['Initializing simulation', 'Sampling simulated candles', 'Calculating EMA / RSI / MACD', 'Scoring simulated indicators', 'Finalizing signal'];
  function scan() {
    if (S.scanning || !alive) return;
    S.scanning = true;
    var t0 = performance.now(), D = 3000, go = R('go');
    go.textContent = 'SCANNING...'; go.classList.add('busy'); R('res').innerHTML = '';
    R('pill').textContent = 'SCANNING'; R('pill').className = 'q-pill on';
    R('sc').classList.add('on'); R('chw').classList.add('scan');
    startDeep();
    (function step() {
      if (!alive) return;
      var p = Math.min(1, (performance.now() - t0) / D);
      R('bar').style.width = (p * 100) + '%'; R('el').textContent = ((performance.now() - t0) / 1000).toFixed(1) + 's';
      R('msg').textContent = STEPS[Math.min(STEPS.length - 1, Math.floor(p * STEPS.length))] + '...';
      deepRing(p);
      var want = Math.min(DLOG.length - 1, Math.floor(p * (DLOG.length - 1)));
      while (dLogShown <= want) { deepLogLine(DLOG[dLogShown], dLogShown === DLOG.length - 1); dLogShown++; }
      if (p < 1) { RAF2 = requestAnimationFrame(step); return; }
      finish();
    })();
  }
  var RAF2 = 0;

  function finish() {
    var cl = series(S.sim).map(function (x) { return x.c; }), ind = calc(cl), sg = makeSignal(ind), now = new Date();
    var rec = { t: now.getTime(), pair: S.pair.n, tf: S.tf, exp: S.exp, dir: sg.dir, score: sg.score, px: cl[cl.length - 1], d: S.pair.d };
    S.hist.unshift(rec); S.hist = S.hist.slice(0, 50); S.scanning = false;
    R('sc').classList.remove('on'); R('chw').classList.remove('scan');
    stopDeepWave(); deepRing(1);
    var go = R('go'); go.textContent = 'SCAN AGAIN'; go.classList.remove('busy');
    R('pill').textContent = 'SIGNAL READY'; R('pill').className = 'q-pill ok'; R('msg').textContent = 'Simulated signal generated';
    var box = R('res'); box.innerHTML = '';
    var card = el('div', 'q-res ' + sg.dir);
    card.appendChild(el('div', 'q-sig', sg.dir));
    [['Pair', S.pair.n + ' (SIM)'], ['Timeframe / Expiry', lab(S.tf) + ' / ' + lab(S.exp)], ['Generated', pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds())],
     ['Simulated reference price', rec.px.toFixed(rec.d)], ['SIMULATED score (not a probability)', sg.score + ' / 100']].forEach(function (r) {
      var d = el('div', 'q-row'); d.appendChild(el('span', '', r[0])); d.appendChild(el('b', '', r[1])); card.appendChild(d);
    });
    card.appendChild(el('div', 'q-note', 'SIMULATION: derived from random-walk candles. It does not predict any real market and is not a chance of winning.'));
    box.appendChild(card);
    renderHist(); beep(sg.dir);
  }

  function renderHist() {
    var b = R('hist'); b.innerHTML = '';
    if (!S.hist.length) { b.appendChild(el('div', 'q-st', 'No simulated signals yet.')); return; }
    S.hist.forEach(function (r) {
      var it = el('div', 'q-it'), l = el('div'), d = new Date(r.t);
      l.appendChild(el('b', r.dir === 'UP' ? 'up' : 'dn', r.dir + ' \u2022 ' + r.pair));
      l.appendChild(el('small', '', pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + ' \u2022 ' + lab(r.tf) + ' / ' + lab(r.exp)));
      var rr = el('div'); rr.style.textAlign = 'right'; rr.appendChild(el('b', '', r.px.toFixed(r.d))); rr.appendChild(el('small', '', 'sim score ' + r.score));
      it.appendChild(l); it.appendChild(rr); b.appendChild(it);
    });
  }

  function cancelScan() {
    if (RAF2) cancelAnimationFrame(RAF2);
    S.scanning = false; R('sc').classList.remove('on'); R('chw').classList.remove('scan');
    stopDeepWave();
  }

  function reset() { cancelScan(); S.sim = newSim(S.pair, S.tf); R('go').textContent = 'START SCANNING'; R('go').classList.remove('busy'); R('pill').textContent = 'SCANNER IDLE'; R('pill').className = 'q-pill'; R('res').innerHTML = ''; R('bar').style.width = '0'; R('msg').textContent = 'Ready'; R('el').textContent = '0.0s'; R('deep').classList.remove('on'); updateInd(); }

  function destroy() {
    alive = false; if (RAF) cancelAnimationFrame(RAF); if (RAF2) cancelAnimationFrame(RAF2);
    stopDeepWave();
    TM.forEach(clearTimeout); IV.forEach(clearInterval); TM = []; IV = [];
    L.forEach(function (x) { try { x[0].removeEventListener(x[1], x[2], x[3]); } catch (e) {} }); L = [];
    try { if (ac && ac.close) ac.close(); } catch (e) {}
    if (root && root.parentNode) root.parentNode.removeChild(root);
    try { delete window.__NOVA_QUANTUM__; } catch (e) { window.__NOVA_QUANTUM__ = undefined; }
    window.__NOVA_Q_LOADING__ = 0;
  }

  /* ---------- Wiring / init ---------- */
  function wire() {
    var sp = R('pair'), st = R('tf'), se = R('exp');
    PAIRS.forEach(function (p, i) { var o = el('option', '', p.n + ' (SIM)'); o.value = i; sp.appendChild(o); });
    TFS.forEach(function (t) { var o = el('option', '', t[1]); o.value = t[0]; if (t[0] === S.tf) o.selected = true; st.appendChild(o); var o2 = el('option', '', t[1]); o2.value = t[0]; if (t[0] === S.exp) o2.selected = true; se.appendChild(o2); });
    on(sp, 'change', function () { S.pair = PAIRS[+sp.value]; reset(); });
    on(st, 'change', function () { S.tf = +st.value; reset(); });
    on(se, 'change', function () { S.exp = +se.value; });
    on(R('go'), 'click', scan);
    on(R('snd'), 'click', function () { S.sound = !S.sound; R('snd').textContent = S.sound ? 'SOUND ON' : 'SOUND OFF'; if (S.sound) beep('UP'); });
    on(R('deepTog'), 'click', function () {
      S.deep = !S.deep; R('deepTog').textContent = S.deep ? 'DEEP SCAN ON' : 'DEEP SCAN OFF';
      if (!S.deep) { R('deep').classList.remove('on'); stopDeepWave(); } else if (S.scanning) startDeep();
    });
    on(R('clr'), 'click', function () { S.hist = []; renderHist(); });
    var armed = false, tid = 0, rm = R('rm');
    on(rm, 'click', function () {
      if (!armed) { armed = true; rm.textContent = 'TAP AGAIN TO REMOVE'; tid = later(function () { armed = false; rm.textContent = 'REMOVE NOVA QUANTUM'; }, 3000); return; }
      clearTimeout(tid); destroy();
    });
    function clock() { var d = new Date(); R('clk').textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
    clock(); every(clock, 1000);
    every(function () { if (!alive) return; tickSim(S.sim); }, 200);
    every(function () { if (alive && !panel.classList.contains('hide') && !panel.classList.contains('min')) updateInd(); }, 400);
  }

  try {
    build(); wireWindow(); wire();
    S.sim = newSim(S.pair, S.tf); updateInd(); renderHist(); RAF = requestAnimationFrame(draw);
    window.__NOVA_QUANTUM__ = { version: VER, show: show, hide: hide, destroy: destroy };
    window.__NOVA_Q_LOADING__ = 0;
  } catch (err) {
    try { destroy(); } catch (e) {}
    if (window.console) console.error('NOVA QUANTUM AI failed to start:', err);
  }
})();
