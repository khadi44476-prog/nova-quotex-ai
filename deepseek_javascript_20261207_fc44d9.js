/*!
 * ==========================================================================
 *  NOVA QUANTUM AI  —  Demo Signal Scanner & Trading Terminal
 *  Version : 1.0.0
 *  Target  : Chrome Bookmarklet (classic script — NO ES modules)
 *  --------------------------------------------------------------------------
 *  ⚠️  EDUCATIONAL SIMULATOR ONLY
 *  All prices, candles, indicators, confidence scores and signals are
 *  RANDOMLY GENERATED DEMO DATA. This script:
 *    • does NOT connect to any live market feed or external API
 *    • does NOT place, open or close any real trade
 *    • does NOT read, store or transmit account credentials
 *    • does NOT predict real market movement
 * ==========================================================================
 */
(function () {
  'use strict';

  /* ======================================================================
   * 1. DUPLICATE INJECTION GUARD
   * ==================================================================== */
  var VERSION  = '1.0.0';
  var NS       = '__NOVA_QUANTUM_AI__';
  var ROOT_ID  = 'nova-quantum-ai-root';

  if (window[NS] && typeof window[NS].open === 'function') {
    try { window[NS].open(); } catch (e) { /* ignore */ }
    return;
  }
  var staleRoot = document.getElementById(ROOT_ID);
  if (staleRoot && staleRoot.parentNode) {
    staleRoot.parentNode.removeChild(staleRoot);
  }

  /* ======================================================================
   * 2. CONSTANTS
   * ==================================================================== */
  var PAIRS = [
    { id: 'EUR/USD', base: 1.08650, vol: 0.00022, digits: 5 },
    { id: 'GBP/USD', base: 1.27120, vol: 0.00028, digits: 5 },
    { id: 'USD/JPY', base: 156.420, vol: 0.03200, digits: 3 },
    { id: 'AUD/USD', base: 0.66240, vol: 0.00020, digits: 5 },
    { id: 'USD/CAD', base: 1.36880, vol: 0.00022, digits: 5 },
    { id: 'EUR/JPY', base: 169.850, vol: 0.03800, digits: 3 },
    { id: 'BTC/USD', base: 67420.0, vol: 28.0000, digits: 1 },
    { id: 'ETH/USD', base: 3512.40, vol: 2.20000, digits: 2 }
  ];

  var TIMEFRAMES = [
    { id: '5s',  ms: 420  },
    { id: '15s', ms: 700  },
    { id: '30s', ms: 1000 },
    { id: '1m',  ms: 1500 },
    { id: '5m',  ms: 2200 }
  ];

  var EXPIRIES = ['30 sec', '1 min', '2 min', '5 min'];

  /* ======================================================================
   * 3. STATE
   * ==================================================================== */
  var state = {
    pair:        PAIRS[0].id,
    timeframe:   TIMEFRAMES[1].id,
    expiry:      EXPIRIES[1],
    anchor:      PAIRS[0].base,
    candles:     [],
    livePrice:   0,
    candleStart: 0,
    scanning:    false,
    scanTimer:   null,
    history:     [],
    sound:       true,
    minimized:   false,
    maximized:   false,
    visible:     true,
    rafId:       null,
    clockTimer:  null,
    lastIndUpdate: 0,
    lastFrame:   0,
    destroyed:   false
  };

  var host = null;
  var shadow = null;
  var ctx = null;
  var els = {};
  var audioCtx = null;

  /* ======================================================================
   * 4. UTILITIES
   * ==================================================================== */
  function randn() {
    var u = 0, v = 0;
    while (u === 0) { u = Math.random(); }
    while (v === 0) { v = Math.random(); }
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function formatPrice(value, digits) {
    if (!isFinite(value)) { return '--'; }
    return value.toFixed(digits);
  }

  function timeString(d) {
    d = d || new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function getPair() {
    for (var i = 0; i < PAIRS.length; i++) {
      if (PAIRS[i].id === state.pair) { return PAIRS[i]; }
    }
    return PAIRS[0];
  }

  function getTimeframe() {
    for (var i = 0; i < TIMEFRAMES.length; i++) {
      if (TIMEFRAMES[i].id === state.timeframe) { return TIMEFRAMES[i]; }
    }
    return TIMEFRAMES[1];
  }

  /* ======================================================================
   * 5. TECHNICAL INDICATORS  (calculated from simulated candles only)
   * ==================================================================== */
  function ema(values, period) {
    var out = [];
    if (!values.length) { return out; }
    var k = 2 / (period + 1);
    var prev = values[0];
    out.push(prev);
    for (var i = 1; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out.push(prev);
    }
    return out;
  }

  function rsi(values, period) {
    period = period || 14;
    if (values.length < period + 1) { return 50; }
    var gain = 0, loss = 0, i, d;
    for (i = 1; i <= period; i++) {
      d = values[i] - values[i - 1];
      if (d >= 0) { gain += d; } else { loss -= d; }
    }
    var avgG = gain / period;
    var avgL = loss / period;
    for (i = period + 1; i < values.length; i++) {
      d = values[i] - values[i - 1];
      var g = d > 0 ? d : 0;
      var l = d < 0 ? -d : 0;
      avgG = (avgG * (period - 1) + g) / period;
      avgL = (avgL * (period - 1) + l) / period;
    }
    if (avgL === 0) { return 100; }
    var rs = avgG / avgL;
    return 100 - (100 / (1 + rs));
  }

  function macd(values) {
    if (values.length < 27) {
      return { macd: 0, signal: 0, hist: 0 };
    }
    var e12 = ema(values, 12);
    var e26 = ema(values, 26);
    var line = [];
    for (var i = 0; i < values.length; i++) {
      line.push(e12[i] - e26[i]);
    }
    var sig = ema(line, 9);
    var m = line[line.length - 1];
    var s = sig[sig.length - 1];
    return { macd: m, signal: s, hist: m - s };
  }

  /* ======================================================================
   * 6. SIMULATED MARKET DATA GENERATOR
   * ==================================================================== */
  function buildCandles(pair, count) {
    var candles = [];
    var price = pair.base;
    for (var i = 0; i < count; i++) {
      var o = price;
      var c = o + randn() * pair.vol * 2.6;
      var h = Math.max(o, c) + Math.abs(randn()) * pair.vol * 1.1;
      var l = Math.min(o, c) - Math.abs(randn()) * pair.vol * 1.1;
      candles.push({ o: o, h: h, l: l, c: c });
      price = c;
    }
    return candles;
  }

  function applyPair(pairId) {
    var pair = PAIRS[0];
    for (var i = 0; i < PAIRS.length; i++) {
      if (PAIRS[i].id === pairId) { pair = PAIRS[i]; break; }
    }
    state.pair   = pair.id;
    state.anchor = pair.base;
    state.candles = buildCandles(pair, 90);
    state.livePrice = state.candles[state.candles.length - 1].c;
    state.candleStart = Date.now();

    if (els.chartTag) {
      els.chartTag.textContent = pair.id + ' · SIMULATED DATA';
    }
    drawChart();
    updateIndicators(true);
  }

  /* ======================================================================
   * 7. CHART ENGINE (custom canvas candlestick renderer)
   * ==================================================================== */
  function resizeChart() {
    if (!els.chart) { return; }
    var rect = els.chart.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    var w = Math.max(1, Math.round(rect.width));
    var h = Math.max(1, Math.round(rect.height));
    els.chart.width  = Math.round(w * dpr);
    els.chart.height = Math.round(h * dpr);
    ctx = els.chart.getContext('2d');
    if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    drawChart();
  }

  function drawChart() {
    if (!els.chart || !ctx) { return; }
    var canvas = els.chart;
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    if (w <= 0 || h <= 0) { return; }

    ctx.clearRect(0, 0, w, h);

    var candles = state.candles;
    if (!candles || candles.length < 3) { return; }

    var visible  = Math.min(candles.length, 46);
    var startIdx = candles.length - visible;

    var min = Infinity, max = -Infinity, i;
    for (i = startIdx; i < candles.length; i++) {
      if (candles[i].l < min) { min = candles[i].l; }
      if (candles[i].h > max) { max = candles[i].h; }
    }
    if (!isFinite(min) || !isFinite(max)) { return; }
    if (max - min < 1e-9) { max += 0.0001; min -= 0.0001; }

    var padRange = (max - min) * 0.14;
    min -= padRange;
    max += padRange;
    var range = max - min;
    if (range <= 0) { return; }

    var padTop = 6, padBottom = 6;
    var plotH = h - padTop - padBottom;

    function yOf(p) {
      return padTop + ((max - p) / range) * plotH;
    }

    /* ---- horizontal grid ---- */
    ctx.strokeStyle = 'rgba(120, 180, 210, 0.08)';
    ctx.lineWidth = 1;
    for (i = 1; i <= 4; i++) {
      var gy = Math.round(padTop + (plotH * i / 5)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    /* ---- candles ---- */
    var slot  = w / visible;
    var bodyW = clamp(slot * 0.62, 2, 9);

    for (i = 0; i < visible; i++) {
      var cd   = candles[startIdx + i];
      var xc   = slot * i + slot / 2;
      var bull = cd.c >= cd.o;
      var col  = bull ? '#00e0a4' : '#ff3b6b';

      ctx.strokeStyle = col;
      ctx.fillStyle   = col;
      ctx.lineWidth   = 1;

      var hiY = yOf(cd.h);
      var loY = yOf(cd.l);
      var xx  = Math.round(xc) + 0.5;

      ctx.beginPath();
      ctx.moveTo(xx, hiY);
      ctx.lineTo(xx, loY);
      ctx.stroke();

      var oY  = yOf(cd.o);
      var cY  = yOf(cd.c);
      var top = Math.min(oY, cY);
      var bh  = Math.max(1.5, Math.abs(cY - oY));

      ctx.fillRect(xc - bodyW / 2, top, bodyW, bh);
    }

    /* ---- EMA overlays ---- */
    var closes = [], j;
    for (j = 0; j < candles.length; j++) { closes.push(candles[j].c); }

    var e9  = ema(closes, 9);
    var e21 = ema(closes, 21);

    function drawSeries(arr, color, width) {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (var k = 0; k < visible; k++) {
        var idx = startIdx + k;
        var x = slot * k + slot / 2;
        var y = yOf(arr[idx]);
        if (k === 0) { ctx.moveTo(x, y); } else { ctx.lineTo(x, y); }
      }
      ctx.stroke();
    }

    drawSeries(e9,  'rgba(0, 229, 255, 0.85)', 1.4);
    drawSeries(e21, 'rgba(178, 122, 255, 0.85)', 1.4);

    /* ---- live price line ---- */
    var liveY = yOf(state.livePrice);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(liveY) + 0.5);
    ctx.lineTo(w, Math.round(liveY) + 0.5);
    ctx.stroke();
    ctx.restore();

    /* ---- live price tag ---- */
    var pair   = getPair();
    var label  = formatPrice(state.livePrice, pair.digits);
    ctx.font = '10px ui-monospace, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    var tw   = ctx.measureText(label).width;
    var tagW = tw + 10;
    var tagX = w - tagW - 2;
    var tagY = clamp(liveY - 7, 2, h - 16);

    ctx.fillStyle = 'rgba(0, 229, 255, 0.92)';
    ctx.fillRect(tagX, tagY, tagW, 14);
    ctx.fillStyle = '#04121a';
    ctx.fillText(label, tagX + 5, tagY + 7.5);
  }

  /* ======================================================================
   * 8. INDICATOR PANEL UPDATE
   * ==================================================================== */
  function updateIndicators(force) {
    var now = Date.now();
    if (!force && now - state.lastIndUpdate < 220) { return; }
    state.lastIndUpdate = now;

    var candles = state.candles;
    if (!candles || candles.length < 30) { return; }

    var closes = [], i;
    for (i = 0; i < candles.length; i++) { closes.push(candles[i].c); }

    var e9arr  = ema(closes, 9);
    var e21arr = ema(closes, 21);
    var e9     = e9arr[e9arr.length - 1];
    var e21    = e21arr[e21arr.length - 1];
    var r      = rsi(closes, 14);
    var md     = macd(closes);
    var pair   = getPair();

    if (els.ema9)  { els.ema9.textContent  = formatPrice(e9, pair.digits); }
    if (els.ema21) { els.ema21.textContent = formatPrice(e21, pair.digits); }
    if (els.rsi)   { els.rsi.textContent   = r.toFixed(1); }
    if (els.macd)  { els.macd.textContent  = (md.hist >= 0 ? '+' : '') + md.hist.toFixed(pair.digits); }

    if (els.rsi) {
      els.rsi.className = 'nq-ind-v ' + (r >= 50 ? 'up' : 'down');
    }
    if (els.macd) {
      els.macd.className = 'nq-ind-v ' + (md.hist >= 0 ? 'up' : 'down');
    }

    var trend = 'NEUTRAL';
    var trendCls = '';
    if (e9 > e21 && md.hist > 0)      { trend = 'BULLISH'; trendCls = 'up'; }
    else if (e9 < e21 && md.hist < 0) { trend = 'BEARISH'; trendCls = 'down'; }
    else if (e9 > e21)                { trend = 'MILD BULL'; trendCls = 'up'; }
    else if (e9 < e21)                { trend = 'MILD BEAR'; trendCls = 'down'; }

    if (els.trend) {
      els.trend.textContent = trend;
      els.trend.className = 'nq-ind-v ' + trendCls;
    }
  }

  /* ======================================================================
   * 9. AUDIO
   * ==================================================================== */
  function getAudio() {
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { return null; }
        audioCtx = new AC();
      }
      if (audioCtx.state === 'suspended') { audioCtx.resume(); }
      return audioCtx;
    } catch (e) {
      return null;
    }
  }

  function tone(ac, freq, start, dur) {
    try {
      var osc  = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(start);
      osc.stop(start + dur + 0.03);
    } catch (e) { /* ignore audio errors */ }
  }

  function playSignalSound(dir) {
    if (!state.sound) { return; }
    var ac = getAudio();
    if (!ac) { return; }
    var t = ac.currentTime;
    var freqs = dir === 'UP' ? [620, 880] : [560, 360];
    tone(ac, freqs[0], t, 0.12);
    tone(ac, freqs[1], t + 0.14, 0.14);
  }

  /* ======================================================================
   * 10. SIGNAL SIMULATION ENGINE
   * ==================================================================== */
  function generateSignal() {
    var candles = state.candles;
    var closes = [], i;
    for (i = 0; i < candles.length; i++) { closes.push(candles[i].c); }

    var e9arr  = ema(closes, 9);
    var e21arr = ema(closes, 21);
    var e9     = e9arr[e9arr.length - 1];
    var e21    = e21arr[e21arr.length - 1];
    var r      = rsi(closes, 14);
    var md     = macd(closes);

    var bull = 0, bear = 0;
    if (e9 > e21) { bull++; } else { bear++; }
    if (r >= 50)  { bull++; } else { bear++; }
    if (md.hist >= 0) { bull++; } else { bear++; }

    var bias  = (Math.random() * 2 - 1) * 1.7;
    var score = (bull - bear) + bias;
    var dir   = score >= 0 ? 'UP' : 'DOWN';

    /* Simulated confidence — a demo value, NOT a real win probability */
    var agreement = Math.abs(bull - bear);            /* 0..3 */
    var base = 60 + Math.random() * 26;               /* 60..86 */
    var conf = base + agreement * 3.2;                /* up to ~95.6 */
    conf = clamp(conf, 61, 96);

    return {
      dir: dir,
      conf: Math.round(conf),
      pair: state.pair,
      tf: state.timeframe,
      expiry: state.expiry,
      time: timeString()
    };
  }

  /* ======================================================================
   * 11. UI TEMPLATE + CSS
   * ==================================================================== */
  var CSS = `
.nq-panel {
  all: initial;
  position: fixed;
  z-index: 2147483647;
  display: flex;
  flex-direction: column;
  width: 372px;
  max-width: calc(100vw - 12px);
  max-height: calc(100vh - 16px);
  box-sizing: border-box;
  background: linear-gradient(180deg, #0b1117 0%, #05080b 100%);
  border: 1px solid rgba(0, 229, 255, 0.22);
  border-radius: 14px;
  box-shadow: 0 24px 64px rgba(0,0,0,.80), 0 0 0 1px rgba(0,0,0,.60),
              0 0 40px rgba(0, 229, 255, .07);
  color: #cfe2ee;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  font-size: 13px;
  line-height: 1.35;
  text-align: left;
  letter-spacing: 0;
  overflow: hidden;
  pointer-events: auto;
  color-scheme: dark;
  touch-action: manipulation;
}
.nq-panel * { box-sizing: border-box; }

/* ---------- header ---------- */
.nq-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px;
  flex: 0 0 auto;
  background: linear-gradient(180deg, rgba(0,229,255,.10) 0%, rgba(0,229,255,.015) 100%);
  border-bottom: 1px solid rgba(0,229,255,.16);
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.nq-panel.nq-dragging .nq-header { cursor: grabbing; }
.nq-brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
.nq-logo {
  width: 22px; height: 22px; border-radius: 7px; flex: 0 0 auto;
  background: radial-gradient(circle at 30% 28%, #6ff3ff, #00b8d4 48%, #00566b 100%);
  box-shadow: 0 0 12px rgba(0,229,255,.55), inset 0 0 6px rgba(255,255,255,.35);
  animation: nq-pulse 2.4s ease-in-out infinite;
}
@keyframes nq-pulse {
  0%,100% { box-shadow: 0 0 10px rgba(0,229,255,.40), inset 0 0 6px rgba(255,255,255,.30); }
  50%     { box-shadow: 0 0 20px rgba(0,229,255,.85), inset 0 0 8px rgba(255,255,255,.50); }
}
.nq-title {
  font-size: 12.5px; font-weight: 800; letter-spacing: 1.4px;
  color: #e8fbff; white-space: nowrap;
  text-shadow: 0 0 12px rgba(0,229,255,.35);
}
.nq-sub { font-size: 8.5px; letter-spacing: 1.2px; color: #4e7d92; white-space: nowrap; }
.nq-head-right { display: flex; align-items: center; gap: 7px; }
.nq-clock {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 10.5px; color: #7fe9ff; letter-spacing: .5px;
  background: rgba(0,229,255,.07);
  border: 1px solid rgba(0,229,255,.15);
  border-radius: 5px; padding: 2px 5px;
  white-space: nowrap;
}
.nq-wbtns { display: flex; gap: 4px; }
.nq-wbtn {
  appearance: none; -webkit-appearance: none;
  width: 22px; height: 20px;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 0; margin: 0;
  border: 1px solid rgba(0,229,255,.22);
  border-radius: 5px;
  background: rgba(0,229,255,.06);
  color: #8fd8ea;
  font-family: inherit; font-size: 11px; line-height: 1;
  cursor: pointer;
}
.nq-wbtn:hover { background: rgba(0,229,255,.16); }
.nq-wbtn.nq-close { color: #ff8aa4; border-color: rgba(255,90,130,.30); background: rgba(255,90,130,.08); }
.nq-wbtn.nq-close:hover { background: rgba(255,90,130,.20); }

/* ---------- body ---------- */
.nq-body {
  flex: 1 1 auto;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 9px 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: rgba(0,229,255,.30) transparent;
}
.nq-body::-webkit-scrollbar { width: 6px; }
.nq-body::-webkit-scrollbar-thumb { background: rgba(0,229,255,.25); border-radius: 3px; }
.nq-panel.nq-min .nq-body { display: none; }

/* ---------- demo badge ---------- */
.nq-demo {
  display: flex; align-items: center; gap: 6px;
  font-size: 9.5px; letter-spacing: .6px; font-weight: 700;
  color: #ffca4d;
  background: rgba(255,190,60,.08);
  border: 1px solid rgba(255,190,60,.25);
  border-radius: 6px;
  padding: 4px 7px;
}

/* ---------- controls ---------- */
.nq-controls { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.nq-field { display: flex; flex-direction: column; gap: 3px; }
.nq-field.nq-full { grid-column: 1 / -1; }
.nq-label { font-size: 8.5px; letter-spacing: 1px; color: #54808f; font-weight: 700; }
.nq-select {
  width: 100%;
  background-color: #0b151c;
  color: #b9e6f5;
  border: 1px solid rgba(0,229,255,.20);
  border-radius: 6px;
  padding: 6px 7px;
  font-size: 11.5px;
  font-family: inherit;
  font-weight: 600;
  outline: none;
  cursor: pointer;
}
.nq-select:focus {
  border-color: rgba(0,229,255,.60);
  box-shadow: 0 0 0 2px rgba(0,229,255,.12);
}

/* ---------- status bar ---------- */
.nq-statusbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.nq-status { font-size: 9.5px; letter-spacing: .8px; font-weight: 700; color: #5b8ea3; }
.nq-status.is-scanning { color: #ffd24a; animation: nq-blink 1s ease-in-out infinite; }
.nq-status.is-ready { color: #00e0a4; }
@keyframes nq-blink { 50% { opacity: .30; } }
.nq-sound {
  cursor: pointer;
  font-size: 12px;
  padding: 1px 5px;
  border-radius: 5px;
  border: 1px solid rgba(0,229,255,.16);
  background: rgba(0,229,255,.05);
  user-select: none;
  -webkit-user-select: none;
}
.nq-sound.off { opacity: .40; }

/* ---------- chart ---------- */
.nq-chart-wrap {
  position: relative;
  width: 100%;
  height: 148px;
  background: radial-gradient(120% 100% at 50% 0%, rgba(0,229,255,.05), transparent 70%), #060b0f;
  border: 1px solid rgba(0,229,255,.13);
  border-radius: 9px;
  overflow: hidden;
}
.nq-chart { display: block; width: 100%; height: 100%; }
.nq-chart-tag {
  position: absolute; top: 5px; left: 7px;
  font-size: 9px; letter-spacing: .8px; font-weight: 700;
  color: #4d8ca3; pointer-events: none;
}

/* ---------- indicators ---------- */
.nq-inds { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.nq-ind {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  background: rgba(255,255,255,.025);
  border: 1px solid rgba(0,229,255,.09);
  border-radius: 6px;
  padding: 4px 7px;
}
.nq-ind-k { font-size: 8.5px; letter-spacing: .7px; color: #4e7c8e; font-weight: 700; }
.nq-ind-v {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 10.5px; font-weight: 700; color: #a9dcec;
}
.nq-ind-v.up   { color: #00e0a4; }
.nq-ind-v.down { color: #ff5c7e; }

/* ---------- signal box ---------- */
.nq-signal {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 9px 10px 10px;
  background: linear-gradient(180deg, rgba(0,229,255,.05), rgba(0,0,0,0));
  border: 1px solid rgba(0,229,255,.16);
  border-radius: 9px;
}
.nq-scanline {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  opacity: 0;
  transition: opacity .2s ease;
}
.nq-signal.is-scanning .nq-scanline { opacity: 1; }
.nq-scanline::after {
  content: "";
  position: absolute;
  top: 0; left: -45%;
  width: 45%; height: 100%;
  background: linear-gradient(90deg, transparent, rgba(0,229,255,.20), transparent);
  animation: nq-sweep 1.05s linear infinite;
}
@keyframes nq-sweep { 0% { left: -45%; } 100% { left: 100%; } }

.nq-dir {
  position: relative;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 29px;
  font-weight: 800;
  letter-spacing: 2px;
  line-height: 1.1;
  color: #5c7385;
  transition: color .2s ease, text-shadow .2s ease;
}
.nq-dir.up   { color: #00ffa8; text-shadow: 0 0 18px rgba(0,255,168,.55); }
.nq-dir.down { color: #ff3b6b; text-shadow: 0 0 18px rgba(255,59,107,.55); }
.nq-dir.nq-pop { animation: nq-pop .34s cubic-bezier(.2,1.4,.5,1); }
@keyframes nq-pop {
  0%   { transform: scale(.82); opacity: .45; }
  60%  { transform: scale(1.06); opacity: 1; }
  100% { transform: scale(1); }
}
.nq-conf {
  font-size: 9px;
  letter-spacing: 1px;
  font-weight: 700;
  color: #4e7c8e;
}
.nq-conf b {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  color: #a9dcec;
  font-size: 11px;
  margin-left: 3px;
}
.nq-scan-time {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 9px;
  color: #3f6b7d;
  letter-spacing: .3px;
}
.nq-btn {
  width: 100%;
  margin-top: 7px;
  padding: 9px 10px;
  border: 1px solid rgba(0,229,255,.50);
  border-radius: 8px;
  background: linear-gradient(180deg, #00d7f0 0%, #0097b2 100%);
  color: #00171d;
  font-family: inherit;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 1.2px;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(0,229,255,.25);
  transition: transform .08s ease, filter .15s ease;
}
.nq-btn:active:not(:disabled) { transform: scale(.985); filter: brightness(1.10); }
.nq-btn:disabled { opacity: .55; cursor: default; box-shadow: none; }

/* ---------- history ---------- */
.nq-history { border: 1px solid rgba(0,229,255,.10); border-radius: 9px; overflow: hidden; }
.nq-hist-head {
  display: flex; justify-content: space-between;
  padding: 5px 8px;
  font-size: 9px; letter-spacing: 1px; font-weight: 700; color: #4d7f93;
  background: rgba(0,229,255,.05);
  border-bottom: 1px solid rgba(0,229,255,.10);
}
.nq-hist-list { max-height: 108px; overflow-y: auto; }
.nq-hist-empty { padding: 9px 8px; font-size: 9.5px; color: #3f6b7d; text-align: center; }
.nq-hist-row {
  display: grid;
  grid-template-columns: 44px 1fr auto auto;
  gap: 6px;
  align-items: center;
  padding: 4px 8px;
  font-size: 10px;
  border-bottom: 1px solid rgba(255,255,255,.04);
}
.nq-hist-row:last-child { border-bottom: none; }
.nq-hist-dir { font-weight: 800; letter-spacing: .6px; font-size: 9.5px; }
.nq-hist-dir.up   { color: #00e0a4; }
.nq-hist-dir.down { color: #ff5c7e; }
.nq-hist-pair {
  color: #7fa9bb; font-size: 9.5px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.nq-hist-conf {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  color: #9fd6e8; font-size: 9.5px;
}
.nq-hist-time {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  color: #3f6b7d; font-size: 9px;
}

/* ---------- footer ---------- */
.nq-foot {
  font-size: 8.5px;
  line-height: 1.45;
  color: #3f6577;
  text-align: center;
  padding: 0 2px 2px;
}

/* ---------- maximize ---------- */
.nq-panel.nq-maxed {
  left: 0 !important;
  top: 0 !important;
  width: 100vw !important;
  max-width: 100vw !important;
  height: 100vh !important;
  max-height: 100vh !important;
  border-radius: 0 !important;
}
.nq-panel.nq-maxed .nq-chart-wrap { height: 240px; }
.nq-panel.nq-maxed .nq-hist-list { max-height: 180px; }

/* ---------- reopen button ---------- */
.nq-reopen {
  all: initial;
  position: fixed;
  right: 14px;
  bottom: 14px;
  z-index: 2147483647;
  width: 46px;
  height: 46px;
  display: none;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid rgba(255,255,255,.30);
  background: radial-gradient(circle at 30% 25%, #29e5ff, #0088a8);
  color: #00171d;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: .5px;
  box-shadow: 0 8px 24px rgba(0,229,255,.40);
  cursor: pointer;
  pointer-events: auto;
}
.nq-reopen.nq-show { display: flex; }

/* ---------- mobile ---------- */
@media (max-width: 640px) {
  .nq-panel {
    width: calc(100vw - 12px);
    max-height: 80vh;
  }
  .nq-chart-wrap { height: 130px; }
  .nq-dir { font-size: 26px; }
  .nq-select { font-size: 12px; padding: 7px; }
}
`;

  var TEMPLATE = `
<div class="nq-panel" id="nqPanel">
  <div class="nq-header" id="nqHeader">
    <div class="nq-brand">
      <div class="nq-logo"></div>
      <div>
        <div class="nq-title">NOVA QUANTUM AI</div>
        <div class="nq-sub">DEMO SIMULATION TERMINAL</div>
      </div>
    </div>
    <div class="nq-head-right">
      <div class="nq-clock" id="nqClock">--:--:--</div>
      <div class="nq-wbtns">
        <button class="nq-wbtn" id="nqMin" type="button" title="Minimize">_</button>
        <button class="nq-wbtn" id="nqMax" type="button" title="Maximize">&#9633;</button>
        <button class="nq-wbtn nq-close" id="nqClose" type="button" title="Close">&#10005;</button>
      </div>
    </div>
  </div>

  <div class="nq-body" id="nqBody">
    <div class="nq-demo">&#9888; DEMO MODE — NO REAL MARKET DATA</div>

    <div class="nq-controls">
      <div class="nq-field">
        <div class="nq-label">PAIR</div>
        <select class="nq-select" id="nqPair"></select>
      </div>
      <div class="nq-field">
        <div class="nq-label">TIMEFRAME</div>
        <select class="nq-select" id="nqTf"></select>
      </div>
      <div class="nq-field nq-full">
        <div class="nq-label">EXPIRY</div>
        <select class="nq-select" id="nqExp"></select>
      </div>
    </div>

    <div class="nq-statusbar">
      <span class="nq-status" id="nqScannerStatus">● SCANNER IDLE</span>
      <span class="nq-sound" id="nqSound" title="Toggle sound">&#128266;</span>
    </div>

    <div class="nq-chart-wrap">
      <canvas class="nq-chart" id="nqChart"></canvas>
      <div class="nq-chart-tag" id="nqChartTag">EUR/USD · SIMULATED DATA</div>
    </div>

    <div class="nq-inds">
      <div class="nq-ind"><span class="nq-ind-k">EMA 9</span><span class="nq-ind-v" id="nqEma9">--</span></div>
      <div class="nq-ind"><span class="nq-ind-k">EMA 21</span><span class="nq-ind-v" id="nqEma21">--</span></div>
      <div class="nq-ind"><span class="nq-ind-k">RSI 14</span><span class="nq-ind-v" id="nqRsi">--</span></div>
      <div class="nq-ind"><span class="nq-ind-k">MACD</span><span class="nq-ind-v" id="nqMacd">--</span></div>
      <div class="nq-ind" style="grid-column:1 / -1;">
        <span class="nq-ind-k">TREND DIRECTION</span><span class="nq-ind-v" id="nqTrend">--</span>
      </div>
    </div>

    <div class="nq-signal" id="nqSignalBox">
      <div class="nq-scanline"></div>
      <div class="nq-dir" id="nqDir">IDLE</div>
      <div class="nq-conf">SIMULATED CONFIDENCE <b id="nqConf">--</b></div>
      <div class="nq-scan-time" id="nqScanTime">Awaiting scan…</div>
      <button class="nq-btn" id="nqScanBtn" type="button">START SCANNING</button>
    </div>

    <div class="nq-history">
      <div class="nq-hist-head">
        <span>SIGNAL HISTORY</span>
        <span id="nqHistCount">0</span>
      </div>
      <div class="nq-hist-list" id="nqHistList">
        <div class="nq-hist-empty">No signals yet — press START SCANNING</div>
      </div>
    </div>

    <div class="nq-foot">
      Educational demo simulation only. All data, indicators and confidence
      scores are randomly generated. Not financial advice. No real trades are
      placed and no account data is accessed.
    </div>
  </div>
</div>

<button class="nq-reopen" id="nqReopen" type="button" title="Open NOVA QUANTUM AI">NQ</button>
`;

  /* ======================================================================
   * 12. UI BUILD
   * ==================================================================== */
  function buildUI() {
    host = document.createElement('div');
    host.id = ROOT_ID;
    host.style.cssText =
      'position:fixed;top:0;left:0;width:0;height:0;overflow:visible;' +
      'z-index:2147483647;pointer-events:none;';

    if (host.attachShadow) {
      shadow = host.attachShadow({ mode: 'open' });
    }
    var root = shadow || host;

    var styleEl = document.createElement('style');
    styleEl.textContent = CSS;
    root.appendChild(styleEl);

    var wrap = document.createElement('div');
    wrap.innerHTML = TEMPLATE;
    root.appendChild(wrap);

    els.panel     = wrap.querySelector('#nqPanel');
    els.header    = wrap.querySelector('#nqHeader');
    els.body      = wrap.querySelector('#nqBody');
    els.clock     = wrap.querySelector('#nqClock');
    els.minBtn    = wrap.querySelector('#nqMin');
    els.maxBtn    = wrap.querySelector('#nqMax');
    els.closeBtn  = wrap.querySelector('#nqClose');
    els.pairSel   = wrap.querySelector('#nqPair');
    els.tfSel     = wrap.querySelector('#nqTf');
    els.expSel    = wrap.querySelector('#nqExp');
    els.status    = wrap.querySelector('#nqScannerStatus');
    els.soundBtn  = wrap.querySelector('#nqSound');
    els.chart     = wrap.querySelector('#nqChart');
    els.chartTag  = wrap.querySelector('#nqChartTag');
    els.ema9      = wrap.querySelector('#nqEma9');
    els.ema21     = wrap.querySelector('#nqEma21');
    els.rsi       = wrap.querySelector('#nqRsi');
    els.macd      = wrap.querySelector('#nqMacd');
    els.trend     = wrap.querySelector('#nqTrend');
    els.signalBox = wrap.querySelector('#nqSignalBox');
    els.dir       = wrap.querySelector('#nqDir');
    els.conf      = wrap.querySelector('#nqConf');
    els.scanTime  = wrap.querySelector('#nqScanTime');
    els.scanBtn   = wrap.querySelector('#nqScanBtn');
    els.histList  = wrap.querySelector('#nqHistList');
    els.histCount = wrap.querySelector('#nqHistCount');
    els.reopen    = wrap.querySelector('#nqReopen');

    (document.body || document.documentElement).appendChild(host);
  }

  /* ======================================================================
   * 13. UI ACTIONS
   * ==================================================================== */
  function fillSelects() {
    var i, opt;

    els.pairSel.innerHTML = '';
    for (i = 0; i < PAIRS.length; i++) {
      opt = document.createElement('option');
      opt.value = PAIRS[i].id;
      opt.textContent = PAIRS[i].id;
      if (PAIRS[i].id === state.pair) { opt.selected = true; }
      els.pairSel.appendChild(opt);
    }

    els.tfSel.innerHTML = '';
    for (i = 0; i < TIMEFRAMES.length; i++) {
      opt = document.createElement('option');
      opt.value = TIMEFRAMES[i].id;
      opt.textContent = TIMEFRAMES[i].id;
      if (TIMEFRAMES[i].id === state.timeframe) { opt.selected = true; }
      els.tfSel.appendChild(opt);
    }

    els.expSel.innerHTML = '';
    for (i = 0; i < EXPIRIES.length; i++) {
      opt = document.createElement('option');
      opt.value = EXPIRIES[i];
      opt.textContent = EXPIRIES[i];
      if (EXPIRIES[i] === state.expiry) { opt.selected = true; }
      els.expSel.appendChild(opt);
    }
  }

  function setStatus(kind, text) {
    if (!els.status) { return; }
    els.status.textContent = text;
    els.status.className = 'nq-status';
    if (kind === 'scanning') { els.status.classList.add('is-scanning'); }
    else if (kind === 'ready') { els.status.classList.add('is-ready'); }
  }

  function positionPanel() {
    if (!els.panel || state.maximized) { return; }
    var w = els.panel.offsetWidth;
    var h = els.panel.offsetHeight;
    var vw = window.innerWidth;
    var vh = window.innerHeight;

    if (vw < 640) {
      els.panel.style.left = Math.max(4, (vw - w) / 2) + 'px';
      els.panel.style.top  = Math.max(6, vh - h - 8) + 'px';
    } else {
      els.panel.style.left = Math.max(8, vw - w - 24) + 'px';
      els.panel.style.top  = Math.max(8, vh - h - 24) + 'px';
    }
  }

  function makeDraggable(handle, panel) {
    var dragging = false;
    var startX = 0, startY = 0, origX = 0, origY = 0;

    handle.addEventListener('pointerdown', function (ev) {
      if (state.maximized) { return; }
      if (ev.target && ev.target.closest && ev.target.closest('.nq-wbtn')) { return; }
      if (ev.button !== undefined && ev.button !== 0) { return; }

      var rect = panel.getBoundingClientRect();
      panel.style.left   = rect.left + 'px';
      panel.style.top    = rect.top + 'px';
      panel.style.right  = 'auto';
      panel.style.bottom = 'auto';

      dragging = true;
      startX = ev.clientX;
      startY = ev.clientY;
      origX = rect.left;
      origY = rect.top;

      panel.classList.add('nq-dragging');
      try { handle.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      ev.preventDefault();
    });

    handle.addEventListener('pointermove', function (ev) {
      if (!dragging) { return; }
      var w = panel.offsetWidth;
      var h = panel.offsetHeight;
      var nx = origX + (ev.clientX - startX);
      var ny = origY + (ev.clientY - startY);

      nx = clamp(nx, 4, Math.max(4, window.innerWidth - w - 4));
      ny = clamp(ny, 4, Math.max(4, window.innerHeight - 44));

      panel.style.left = nx + 'px';
      panel.style.top  = ny + 'px';
      ev.preventDefault();
    });

    function endDrag() {
      if (!dragging) { return; }
      dragging = false;
      panel.classList.remove('nq-dragging');
    }

    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
    handle.addEventListener('lostpointercapture', endDrag);
  }

  function openPanel() {
    if (!els.panel) { return; }
    state.visible = true;
    state.minimized = false;
    els.panel.style.display = 'flex';
    els.panel.classList.remove('nq-min');
    if (els.minBtn) { els.minBtn.textContent = '_'; }
    if (els.reopen) { els.reopen.classList.remove('nq-show'); }
    resizeChart();
    setTimeout(resizeChart, 60);
  }

  function closePanel() {
    if (!els.panel) { return; }
    state.visible = false;
    els.panel.style.display = 'none';
    if (els.reopen) { els.reopen.classList.add('nq-show'); }
  }

  function toggleMinimize() {
    state.minimized = !state.minimized;
    els.panel.classList.toggle('nq-min', state.minimized);
    if (els.minBtn) { els.minBtn.textContent = state.minimized ? '□' : '_'; }
    setTimeout(resizeChart, 40);
  }

  function toggleMaximize() {
    state.maximized = !state.maximized;
    els.panel.classList.toggle('nq-maxed', state.maximized);
    if (state.maximized) {
      els.panel.style.left = '0px';
      els.panel.style.top  = '0px';
      els.panel.style.width = '100vw';
    } else {
      els.panel.style.width = '';
      els.panel.style.left = '';
      els.panel.style.top = '';
      positionPanel();
    }
    setTimeout(resizeChart, 50);
  }

  /* ======================================================================
   * 14. SCANNER FLOW
   * ==================================================================== */
  function startScan() {
    if (state.scanning) { return; }
    state.scanning = true;

    /* Unlock audio on user gesture */
    getAudio();

    els.scanBtn.disabled = true;
    els.scanBtn.textContent = 'SCANNING…';
    els.signalBox.classList.add('is-scanning');
    els.dir.textContent = '···';
    els.dir.className = 'nq-dir';
    els.conf.textContent = '--';
    els.scanTime.textContent = 'Analyzing simulated data…';
    setStatus('scanning', '● SCANNING…');

    var duration = 1700 + Math.random() * 900;

    state.scanTimer = setTimeout(function () {
      state.scanTimer = null;
      finishScan();
    }, duration);
  }

  function finishScan() {
    var sig = generateSignal();

    els.signalBox.classList.remove('is-scanning');
    els.dir.textContent = sig.dir;
    els.dir.className = 'nq-dir ' + (sig.dir === 'UP' ? 'up' : 'down') + ' nq-pop';
    els.conf.textContent = sig.conf + '%';
    els.scanTime.textContent =
      'Scan #' + (state.history.length + 1) +
      ' · ' + sig.time +
      ' · Expiry ' + sig.expiry;

    setStatus('ready', '● SIGNAL READY');
    playSignalSound(sig.dir);

    state.history.unshift(sig);
    if (state.history.length > 40) { state.history.length = 40; }
    renderHistory();

    els.scanBtn.disabled = false;
    els.scanBtn.textContent = 'SCAN AGAIN';
    state.scanning = false;
  }

  function renderHistory() {
    if (!els.histList) { return; }
    els.histList.innerHTML = '';

    if (!state.history.length) {
      var empty = document.createElement('div');
      empty.className = 'nq-hist-empty';
      empty.textContent = 'No signals yet — press START SCANNING';
      els.histList.appendChild(empty);
    } else {
      var items = state.history.slice(0, 14);
      for (var i = 0; i < items.length; i++) {
        var h = items[i];
        var row = document.createElement('div');
        row.className = 'nq-hist-row';

        var d = document.createElement('span');
        d.className = 'nq-hist-dir ' + (h.dir === 'UP' ? 'up' : 'down');
        d.textContent = h.dir;

        var p = document.createElement('span');
        p.className = 'nq-hist-pair';
        p.textContent = h.pair + ' · ' + h.tf;

        var c = document.createElement('span');
        c.className = 'nq-hist-conf';
        c.textContent = h.conf + '%';

        var t = document.createElement('span');
        t.className = 'nq-hist-time';
        t.textContent = h.time;

        row.appendChild(d);
        row.appendChild(p);
        row.appendChild(c);
        row.appendChild(t);
        els.histList.appendChild(row);
      }
    }

    els.histCount.textContent = String(state.history.length);
  }

  /* ======================================================================
   * 15. MAIN ANIMATION LOOP
   * ==================================================================== */
  function loop(ts) {
    if (state.destroyed) { return; }
    state.rafId = window.requestAnimationFrame(loop);

    if (!state.lastFrame) { state.lastFrame = ts; }
    var dt = Math.min(ts - state.lastFrame, 80);
    state.lastFrame = ts;

    if (!state.visible || state.minimized || document.hidden) { return; }

    var pair = getPair();
    var tf   = getTimeframe();

    /* --- simulated price movement --- */
    var step = randn() * pair.vol * 0.055 * (dt / 16.67);
    var revert = (state.anchor - state.livePrice) * 0.0009;
    state.livePrice += step + revert;

    /* --- candle rollover --- */
    var now = Date.now();
    var candles = state.candles;

    if (!candles.length) { return; }

    if (now - state.candleStart >= tf.ms) {
      state.candleStart = now;
      candles.push({
        o: state.livePrice,
        h: state.livePrice,
        l: state.livePrice,
        c: state.livePrice
      });
      if (candles.length > 140) { candles.shift(); }
    }

    var last = candles[candles.length - 1];
    last.c = state.livePrice;
    if (last.c > last.h) { last.h = last.c; }
    if (last.c < last.l) { last.l = last.c; }

    drawChart();
    updateIndicators(false);
  }

  /* ======================================================================
   * 16. CLOCK
   * ==================================================================== */
  function startClock() {
    function tick() {
      if (els.clock) { els.clock.textContent = timeString(); }
    }
    tick();
    state.clockTimer = setInterval(tick, 1000);
  }

  /* ======================================================================
   * 17. EVENT WIRING
   * ==================================================================== */
  function wireEvents() {
    /* window controls */
    els.minBtn.addEventListener('click', toggleMinimize);
    els.maxBtn.addEventListener('click', toggleMaximize);
    els.closeBtn.addEventListener('click', closePanel);
    els.reopen.addEventListener('click', openPanel);

    /* drag */
    makeDraggable(els.header, els.panel);

    /* selectors */
    els.pairSel.addEventListener('change', function () {
      applyPair(els.pairSel.value);
    });

    els.tfSel.addEventListener('change', function () {
      state.timeframe = els.tfSel.value;
      state.candleStart = Date.now();
      updateIndicators(true);
    });

    els.expSel.addEventListener('change', function () {
      state.expiry = els.expSel.value;
    });

    /* sound toggle */
    els.soundBtn.addEventListener('click', function () {
      state.sound = !state.sound;
      els.soundBtn.textContent = state.sound ? '\uD83D\uDD0A' : '\uD83D\uDD07';
      els.soundBtn.classList.toggle('off', !state.sound);
    });

    /* scan */
    els.scanBtn.addEventListener('click', startScan);

    /* responsive */
    window.addEventListener('resize', function () {
      if (!state.maximized) {
        var w = els.panel.offsetWidth;
        var h = els.panel.offsetHeight;
        var rect = els.panel.getBoundingClientRect();
        var nx = clamp(rect.left, 4, Math.max(4, window.innerWidth - w - 4));
        var ny = clamp(rect.top, 4, Math.max(4, window.innerHeight - 44));
        els.panel.style.left = nx + 'px';
        els.panel.style.top  = ny + 'px';
      }
      resizeChart();
    });

    if (typeof ResizeObserver !== 'undefined') {
      try {
        var ro = new ResizeObserver(function () { resizeChart(); });
        ro.observe(els.chart.parentNode);
      } catch (e) { /* ignore */ }
    }
  }

  /* ======================================================================
   * 18. PUBLIC API + INIT
   * ==================================================================== */
  function destroy() {
    state.destroyed = true;
    if (state.rafId) { window.cancelAnimationFrame(state.rafId); }
    if (state.clockTimer) { clearInterval(state.clockTimer); }
    if (state.scanTimer) { clearTimeout(state.scanTimer); }
    if (host && host.parentNode) { host.parentNode.removeChild(host); }
    try { delete window[NS]; } catch (e) { window[NS] = undefined; }
  }

  function init() {
    try {
      buildUI();
      fillSelects();
      wireEvents();

      applyPair(state.pair);
      positionPanel();
      startClock();
      renderHistory();
      setStatus('idle', '● SCANNER IDLE');

      els.scanBtn.textContent = 'START SCANNING';

      setTimeout(resizeChart, 80);
      state.rafId = window.requestAnimationFrame(loop);
    } catch (err) {
      /* Clean failure message — no silent breakage */
      try {
        if (host && host.parentNode) { host.parentNode.removeChild(host); }
      } catch (e) { /* ignore */ }
      var msg = 'NOVA QUANTUM AI — initialization failed.\n\n' +
                (err && err.message ? err.message : String(err));
      if (window.console && console.error) { console.error('[NOVA QUANTUM AI]', err); }
      alert(msg);
    }
  }

  window[NS] = {
    version: VERSION,
    open: openPanel,
    close: closePanel,
    destroy: destroy,
    isAlive: true
  };

  init();
})();