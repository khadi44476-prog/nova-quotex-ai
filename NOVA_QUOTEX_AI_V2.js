/*! NOVA QUOTEX AI V2 - Advanced Market Scanner (educational analysis / DEMO use only)
 *  - No random or synthetic candles. No order automation. No credential access.
 *  - Signals are technical-analysis readings, NOT predictions or guarantees.
 */
(function () {
  'use strict';

  var VERSION = '2.0.0';
  var ROOT_ID = 'nova-v2-root';
  var LS_KEY = 'nova_v2_history';
  var TFS = [
    { s: 5, l: '5s' }, { s: 15, l: '15s' }, { s: 30, l: '30s' },
    { s: 60, l: '1m' }, { s: 300, l: '5m' }, { s: 900, l: '15m' }
  ];
  function tfLabel(s) { for (var i = 0; i < TFS.length; i++) if (TFS[i].s === s) return TFS[i].l; return s + 's'; }

  /* =====================================================================
   *  ANALYSIS ENGINE (pure functions, no DOM)
   * ===================================================================== */
  var Engine = (function () {
    var MIN = 35;
    function isNum(x) { return typeof x === 'number' && isFinite(x); }

    // Strict validation: any bad row rejects the whole data set (gaps would corrupt indicators).
    function validate(raw) {
      var errs = [], out = [], lastT = null;
      if (!Array.isArray(raw) || !raw.length) return { ok: false, candles: [], errors: ['No candles supplied'] };
      for (var i = 0; i < raw.length; i++) {
        var k = raw[i], row = 'Row ' + (i + 1) + ': ';
        if (!k || !isNum(k.o) || !isNum(k.h) || !isNum(k.l) || !isNum(k.c)) { errs.push(row + 'non-numeric OHLC'); continue; }
        if (k.o <= 0 || k.h <= 0 || k.l <= 0 || k.c <= 0) { errs.push(row + 'prices must be > 0'); continue; }
        if (k.h < Math.max(k.o, k.c) || k.l > Math.min(k.o, k.c)) { errs.push(row + 'high/low inconsistent with open/close'); continue; }
        if (k.t != null) {
          if (!isNum(k.t)) { errs.push(row + 'bad timestamp'); continue; }
          if (lastT != null && k.t <= lastT) { errs.push(row + 'timestamps not strictly ascending'); continue; }
          lastT = k.t;
        }
        out.push(k);
      }
      return { ok: errs.length === 0, candles: out, errors: errs.slice(0, 5) };
    }

    function ema(v, p) {
      var r = new Array(v.length).fill(null);
      if (v.length < p) return r;
      var s = 0, i;
      for (i = 0; i < p; i++) s += v[i];
      var e = s / p, k = 2 / (p + 1);
      r[p - 1] = e;
      for (i = p; i < v.length; i++) { e = v[i] * k + e * (1 - k); r[i] = e; }
      return r;
    }

    function rsi(c, p) {
      var r = new Array(c.length).fill(null);
      if (c.length <= p) return r;
      var g = 0, l = 0, i, d;
      for (i = 1; i <= p; i++) { d = c[i] - c[i - 1]; if (d >= 0) g += d; else l -= d; }
      g /= p; l /= p;
      r[p] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
      for (i = p + 1; i < c.length; i++) {
        d = c[i] - c[i - 1];
        g = (g * (p - 1) + (d > 0 ? d : 0)) / p;
        l = (l * (p - 1) + (d < 0 ? -d : 0)) / p;
        r[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
      }
      return r;
    }

    function macd(c) {
      var n = c.length, e12 = ema(c, 12), e26 = ema(c, 26), line = [], sig = new Array(n).fill(null), hist = new Array(n).fill(null), i;
      for (i = 0; i < n; i++) line.push(e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null);
      var first = -1;
      for (i = 0; i < n; i++) if (line[i] != null) { first = i; break; }
      if (first >= 0) {
        var es = ema(line.slice(first), 9);
        for (i = 0; i < es.length; i++) sig[first + i] = es[i];
      }
      for (i = 0; i < n; i++) if (line[i] != null && sig[i] != null) hist[i] = line[i] - sig[i];
      return { line: line, signal: sig, hist: hist };
    }

    function atr(cs, p) {
      var n = cs.length, r = new Array(n).fill(null), tr = [0], i;
      for (i = 1; i < n; i++) tr.push(Math.max(cs[i].h - cs[i].l, Math.abs(cs[i].h - cs[i - 1].c), Math.abs(cs[i].l - cs[i - 1].c)));
      if (n <= p) return r;
      var a = 0;
      for (i = 1; i <= p; i++) a += tr[i];
      a /= p; r[p] = a;
      for (i = p + 1; i < n; i++) { a = (a * (p - 1) + tr[i]) / p; r[i] = a; }
      return r;
    }

    function levels(cs) {
      var look = cs.slice(-60), hi = [], lo = [], i, close = cs[cs.length - 1].c;
      for (i = 2; i < look.length - 2; i++) {
        var x = look[i];
        if (x.h > look[i - 1].h && x.h > look[i - 2].h && x.h >= look[i + 1].h && x.h >= look[i + 2].h) hi.push(x.h);
        if (x.l < look[i - 1].l && x.l < look[i - 2].l && x.l <= look[i + 1].l && x.l <= look[i + 2].l) lo.push(x.l);
      }
      var up = hi.filter(function (v) { return v > close; }).sort(function (a, b) { return a - b; });
      var dn = lo.filter(function (v) { return v < close; }).sort(function (a, b) { return b - a; });
      var maxH = Math.max.apply(null, look.map(function (k) { return k.h; }));
      var minL = Math.min.apply(null, look.map(function (k) { return k.l; }));
      return { resistance: up.length ? up[0] : maxH, support: dn.length ? dn[0] : minL, swing: !!(up.length && dn.length) };
    }

    function patterns(cs) {
      var n = cs.length, a = cs[n - 1], b = cs[n - 2], c = cs[n - 3];
      function body(x) { return Math.abs(x.c - x.o); }
      function rng(x) { return x.h - x.l; }
      function up(x) { return x.c > x.o; }
      function dn(x) { return x.c < x.o; }
      var ctxDown = n >= 6 && cs[n - 2].c < cs[n - 5].c, ctxUp = n >= 6 && cs[n - 2].c > cs[n - 5].c;
      if (dn(b) && up(a) && a.o <= b.c && a.c >= b.o && body(a) > body(b)) return { name: 'Bullish engulfing', bias: 1 };
      if (up(b) && dn(a) && a.o >= b.c && a.c <= b.o && body(a) > body(b)) return { name: 'Bearish engulfing', bias: -1 };
      if (dn(c) && rng(b) > 0 && body(b) < body(c) * 0.5 && up(a) && a.c > (c.o + c.c) / 2) return { name: 'Morning star', bias: 1 };
      if (up(c) && rng(b) > 0 && body(b) < body(c) * 0.5 && dn(a) && a.c < (c.o + c.c) / 2) return { name: 'Evening star', bias: -1 };
      if (rng(a) > 0) {
        var uw = a.h - Math.max(a.o, a.c), lw = Math.min(a.o, a.c) - a.l, bd = body(a);
        if (bd <= rng(a) * 0.1) return { name: 'Doji (indecision)', bias: 0 };
        if (lw >= 2 * bd && uw <= bd * 0.5) return ctxDown ? { name: 'Hammer', bias: 1 } : { name: 'Hammer shape (no downtrend context)', bias: 0 };
        if (uw >= 2 * bd && lw <= bd * 0.5) return ctxUp ? { name: 'Shooting star', bias: -1 } : { name: 'Shooting-star shape (no uptrend context)', bias: 0 };
      }
      return { name: 'None', bias: 0 };
    }

    function trendOf(cs) {
      if (cs.length < MIN) return null;
      var c = cs.map(function (x) { return x.c; }), e9 = ema(c, 9), e21 = ema(c, 21), i = c.length - 1;
      if (e9[i] > e21[i] && c[i] > e21[i]) return 'UP';
      if (e9[i] < e21[i] && c[i] < e21[i]) return 'DOWN';
      return 'FLAT';
    }

    // opt.htf = { trend:'UP'|'DOWN'|'FLAT', label:'1m' } from SEPARATELY sourced higher-timeframe data, or null
    function analyze(cs, opt) {
      opt = opt || {};
      var n = cs.length;
      if (n < MIN) return { signal: 'WAIT', insufficient: true, reasons: ['Only ' + n + ' valid candles; at least ' + MIN + ' are required for EMA21 + MACD.'] };
      var c = cs.map(function (x) { return x.c; });
      var e9 = ema(c, 9), e21 = ema(c, 21), r = rsi(c, 14), m = macd(c), at = atr(cs, 14), i = n - 1;
      var close = c[i], score = 0, reasons = [];

      var trend = 'FLAT';
      if (e9[i] > e21[i] && close > e21[i]) { trend = 'UP'; score += 2; reasons.push('EMA9 > EMA21 with price above EMA21 (bullish trend)'); }
      else if (e9[i] < e21[i] && close < e21[i]) { trend = 'DOWN'; score -= 2; reasons.push('EMA9 < EMA21 with price below EMA21 (bearish trend)'); }
      else reasons.push('EMAs and price do not agree (no clear trend)');
      var slope = e21[i] - e21[i - 3];
      if (slope > 0) score += 1; else if (slope < 0) score -= 1;

      var rv = r[i];
      if (rv > 80) { score -= 1; reasons.push('RSI ' + rv.toFixed(1) + ' overbought (exhaustion risk)'); }
      else if (rv >= 55) { score += 1; reasons.push('RSI ' + rv.toFixed(1) + ' shows bullish momentum'); }
      else if (rv >= 45) reasons.push('RSI ' + rv.toFixed(1) + ' neutral');
      else if (rv >= 20) { score -= 1; reasons.push('RSI ' + rv.toFixed(1) + ' shows bearish momentum'); }
      else { score += 1; reasons.push('RSI ' + rv.toFixed(1) + ' oversold (bounce risk for shorts)'); }

      var mdir = m.line[i] > m.signal[i] ? 'BULLISH' : (m.line[i] < m.signal[i] ? 'BEARISH' : 'NEUTRAL');
      if (mdir === 'BULLISH') score += 1; else if (mdir === 'BEARISH') score -= 1;
      var histRise = m.hist[i] > m.hist[i - 1];
      score += histRise ? 1 : -1;
      reasons.push('MACD ' + mdir.toLowerCase() + ', histogram ' + (histRise ? 'rising' : 'falling'));

      var pat = patterns(cs);
      score += pat.bias;
      if (pat.name !== 'None') reasons.push('Pattern: ' + pat.name);

      var lv = levels(cs), a = at[i], tol = a * 0.5;
      if (lv.resistance - close <= tol) { score -= 1; reasons.push('Price is pressing resistance'); }
      if (close - lv.support <= tol) { score += 1; reasons.push('Price is sitting on support'); }

      var recent = at.filter(function (v) { return v != null; }).slice(-30), avg = 0;
      recent.forEach(function (v) { avg += v; });
      avg = recent.length ? avg / recent.length : a;
      var ratio = avg > 0 ? a / avg : 1;
      var vol = ratio > 1.5 ? 'HIGH' : (ratio < 0.6 ? 'LOW' : 'NORMAL');

      var htfState = 'UNAVAILABLE', htfConflict = false;
      if (opt.htf && opt.htf.trend) {
        if (opt.htf.trend === 'UP') score += 1; else if (opt.htf.trend === 'DOWN') score -= 1;
        htfState = opt.htf.label + ' trend ' + opt.htf.trend;
        reasons.push('Higher timeframe (' + opt.htf.label + ') trend: ' + opt.htf.trend);
      } else reasons.push('No separately sourced higher-timeframe data: multi-timeframe confirmation unavailable');

      var thr = 4 + (opt.htf && opt.htf.trend ? 0 : 1) + (vol === 'LOW' ? 1 : 0);
      var cand = score >= thr ? 'UP' : (score <= -thr ? 'DOWN' : null);
      if (cand && opt.htf && ((cand === 'UP' && opt.htf.trend === 'DOWN') || (cand === 'DOWN' && opt.htf.trend === 'UP'))) htfConflict = true;
      var aligned = cand === 'UP' ? (trend === 'UP' && mdir === 'BULLISH') : (cand === 'DOWN' ? (trend === 'DOWN' && mdir === 'BEARISH') : false);

      var signal = 'WAIT';
      if (cand && htfConflict) reasons.push('WAIT: higher timeframe disagrees with the setup');
      else if (cand && !aligned) reasons.push('WAIT: EMA trend and MACD conflict');
      else if (cand) signal = cand;
      else reasons.push('WAIT: confluence ' + (score > 0 ? '+' : '') + score + ' is below the required +/-' + thr);

      return {
        signal: signal, score: score, threshold: thr, maxScore: 9,
        strength: Math.min(100, Math.round(Math.abs(score) / 9 * 100)),
        trend: trend, rsi: rv, macdDir: mdir, macd: m.line[i], macdSignal: m.signal[i], hist: m.hist[i],
        ema9: e9[i], ema21: e21[i], support: lv.support, resistance: lv.resistance, swing: lv.swing,
        pattern: pat.name, volatility: vol, atr: a, htf: htfState, entry: close,
        lastT: cs[i].t == null ? null : cs[i].t, reasons: reasons
      };
    }

    return { MIN: MIN, validate: validate, analyze: analyze, trendOf: trendOf, ema: ema, rsi: rsi, macd: macd, atr: atr, levels: levels, patterns: patterns };
  })();

  if (typeof module !== 'undefined' && module.exports) module.exports = { Engine: Engine };
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  /* =====================================================================
   *  DUPLICATE-INSTANCE PREVENTION
   * ===================================================================== */
  if (window.__NOVA_V2__) { try { window.__NOVA_V2__.toggle(); } catch (e) {} return; }

  /* =====================================================================
   *  STATE, REGISTRIES, HELPERS
   * ===================================================================== */
  var S = {
    tf: 5, expiry: 5, amount: 1, symbol: '',
    store: {},            // store[tfSeconds] = {candles, source, live, symbol, savedAt}
    scanning: false, abort: false, halted: false, dataDone: false,
    result: null, signals: [], trades: [], tradeLogged: false
  };
  var L = [], T = [], RAF = 0, root, panel, orb, overlay, lineEl;

  function on(t, e, f, o) { t.addEventListener(e, f, o); L.push([t, e, f, o]); }
  function later(fn, ms) { var id = setTimeout(fn, ms); T.push(id); return id; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function $(sel) { return root.querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }
  function fmtP(x) { if (x == null || !isFinite(x)) return '-'; var a = Math.abs(x); return x.toFixed(a >= 100 ? 2 : (a >= 1 ? 4 : 6)); }
  function fmtT(ts) { return new Date(ts).toLocaleTimeString(); }
  function fmtDT(ts) { return new Date(ts).toLocaleString(); }
  function sleep(ms) { return new Promise(function (r) { later(r, ms); }); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }  // ids only, never market data
  function expLabel(s) { return s >= 60 ? (s / 60) + 'm' : s + 's'; }

  function loadHist() {
    try {
      var d = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
      if (d && Array.isArray(d.signals) && Array.isArray(d.trades)) { S.signals = d.signals.slice(0, 200); S.trades = d.trades.slice(0, 200); }
    } catch (e) {}
  }
  function saveHist() { try { localStorage.setItem(LS_KEY, JSON.stringify({ signals: S.signals.slice(0, 200), trades: S.trades.slice(0, 200) })); } catch (e) {} }

  /* =====================================================================
   *  CSS (every rule scoped under #nova-v2-root)
   * ===================================================================== */
  var CSS = [
    '&{position:fixed;inset:0;pointer-events:none;z-index:2147483600;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#dffcff;font-size:14px;line-height:1.35;-webkit-text-size-adjust:100%}',
    '& *{box-sizing:border-box;margin:0;padding:0;font-family:inherit;letter-spacing:normal;text-transform:none}',
    '& button,& input,& select,& textarea{pointer-events:auto;font:inherit;color:inherit;outline:none}',
    '& .nv-panel{position:fixed;pointer-events:auto;display:flex;flex-direction:column;background:linear-gradient(160deg,rgba(3,6,16,.94),rgba(5,16,42,.92));border:1px solid rgba(0,229,255,.38);border-radius:18px;box-shadow:0 0 0 1px rgba(0,255,157,.08),0 18px 60px rgba(0,0,0,.7),0 0 40px rgba(0,229,255,.16);-webkit-backdrop-filter:blur(18px) saturate(140%);backdrop-filter:blur(18px) saturate(140%);overflow:hidden;animation:nvIn .35s ease;transition:box-shadow .3s}',
    '& .nv-panel.hide{display:none}',
    '& .nv-panel.max{left:8px!important;top:8px!important;width:calc(100vw - 16px)!important;height:calc(100vh - 16px)!important}',
    '& .nv-panel.min{height:auto!important;min-height:0!important}',
    '& .nv-panel.min .nv-bd,& .nv-panel.min .nv-rs{display:none}',
    '& .nv-hd{display:flex;align-items:center;gap:10px;padding:10px 12px;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;border-bottom:1px solid rgba(0,229,255,.18);background:linear-gradient(90deg,rgba(0,229,255,.1),rgba(0,255,157,.05))}',
    '& .nv-logo{width:30px;height:30px;border-radius:50%;flex:none;background:radial-gradient(circle at 35% 30%,#b8fff0,#00e5ff 40%,#0a3cff 80%);box-shadow:0 0 14px #00e5ff}',
    '& .nv-title{flex:1;font-weight:800;letter-spacing:.08em!important;font-size:14px}',
    '& .nv-title b{color:#00ff9d}',
    '& .nv-title small{display:block;font-weight:500;font-size:10px;letter-spacing:.12em!important;color:#7fb8c9}',
    '& .nv-wc{display:flex;gap:6px}',
    '& .nv-wc button{width:34px;height:34px;border-radius:10px;border:1px solid rgba(0,229,255,.3);background:rgba(0,229,255,.07);cursor:pointer;font-size:16px;line-height:1;transition:.2s}',
    '& .nv-wc button:active{transform:scale(.92)}',
    '& .nv-wc button[data-a=close]{border-color:rgba(255,59,92,.5);color:#ff6b86}',
    '& .nv-bd{flex:1;min-height:0;display:flex;flex-direction:column}',
    '& .nv-tabs{display:flex;gap:6px;padding:8px 10px 0}',
    '& .nv-tabs button{flex:1;padding:9px 4px;border-radius:10px 10px 0 0;border:1px solid transparent;background:transparent;color:#7fb8c9;font-weight:700;font-size:12px;letter-spacing:.1em!important;cursor:pointer;transition:.2s}',
    '& .nv-tabs button.on{color:#00ff9d;border-color:rgba(0,229,255,.25);border-bottom-color:transparent;background:rgba(0,229,255,.08)}',
    '& .nv-pane{display:none;flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:12px;-webkit-overflow-scrolling:touch}',
    '& .nv-pane.on{display:block;animation:nvFade .3s ease}',
    '& .nv-card{background:rgba(255,255,255,.04);border:1px solid rgba(0,229,255,.16);border-radius:14px;padding:12px;margin-bottom:12px;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}',
    '& .nv-lbl{display:block;font-size:10px;font-weight:700;letter-spacing:.14em!important;color:#6fb2c4;margin-bottom:5px}',
    '& .nv-in{width:100%;min-height:44px;padding:10px 12px;border-radius:10px;border:1px solid rgba(0,229,255,.28);background:rgba(2,8,22,.8);font-size:16px}',
    '& .nv-in:focus{border-color:#00e5ff;box-shadow:0 0 0 2px rgba(0,229,255,.2)}',
    '& textarea.nv-in{min-height:120px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;resize:vertical}',
    '& .nv-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
    '& .nv-chips{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}',
    '& .nv-chip{min-height:42px;border-radius:10px;border:1px solid rgba(0,229,255,.28);background:rgba(0,229,255,.06);cursor:pointer;font-weight:700;font-size:13px;transition:.2s}',
    '& .nv-chip.on{background:linear-gradient(135deg,#00e5ff,#0a6cff);color:#001018;border-color:#00e5ff;box-shadow:0 0 14px rgba(0,229,255,.5)}',
    '& .nv-scan{width:100%;min-height:62px;border-radius:16px;border:1px solid #00ff9d;cursor:pointer;font-weight:900;font-size:19px;letter-spacing:.14em!important;color:#00140c;background:linear-gradient(135deg,#00ff9d,#00e5ff);box-shadow:0 0 26px rgba(0,255,157,.45);transition:.2s;position:relative;overflow:hidden}',
    '& .nv-scan:active{transform:scale(.98)}',
    '& .nv-scan.busy{background:linear-gradient(135deg,#0a3a2c,#08304a);color:#00ff9d;animation:nvPulse 1.2s infinite}',
    '& .nv-scan:disabled{opacity:.45;cursor:not-allowed;animation:none}',
    '& .nv-prog{height:8px;border-radius:6px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:10px}',
    '& .nv-prog i{display:block;height:100%;width:0;background:linear-gradient(90deg,#00e5ff,#00ff9d);box-shadow:0 0 10px #00ff9d;transition:width .15s linear}',
    '& .nv-stat{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:#8fd0df;margin-top:6px}',
    '& .nv-row{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dashed rgba(0,229,255,.12);font-size:13px}',
    '& .nv-row:last-child{border-bottom:0}',
    '& .nv-row span{color:#7fb8c9;flex:none}',
    '& .nv-row b{text-align:right;word-break:break-word}',
    '& .nv-sig{text-align:center;font-weight:900;font-size:42px;letter-spacing:.12em!important;padding:6px 0 2px}',
    '& .nv-sig.UP{color:#00ff9d;text-shadow:0 0 24px rgba(0,255,157,.7)}',
    '& .nv-sig.DOWN{color:#ff3b5c;text-shadow:0 0 24px rgba(255,59,92,.7)}',
    '& .nv-sig.WAIT{color:#ffc400;text-shadow:0 0 24px rgba(255,196,0,.5)}',
    '& .nv-warn{padding:10px 12px;border-radius:10px;font-size:12px;border:1px solid rgba(255,196,0,.4);background:rgba(255,196,0,.08);color:#ffe08a}',
    '& .nv-bad{border-color:rgba(255,59,92,.55);background:rgba(255,59,92,.1);color:#ff9bab;font-weight:800;text-align:center;font-size:14px;letter-spacing:.06em!important}',
    '& .nv-ok{border-color:rgba(0,255,157,.45);background:rgba(0,255,157,.08);color:#9bffd0}',
    '& .nv-expl{font-size:12px;color:#a9dce8;margin-top:8px}',
    '& .nv-expl li{margin-left:16px;margin-bottom:3px}',
    '& .nv-meter{height:8px;border-radius:6px;background:rgba(255,255,255,.08);overflow:hidden;margin:4px 0 2px}',
    '& .nv-meter i{display:block;height:100%}',
    '& .nv-go{width:100%;min-height:64px;border-radius:16px;border:0;cursor:pointer;font-weight:900;font-size:18px;letter-spacing:.08em!important;margin-top:10px;transition:.2s}',
    '& .nv-go:active{transform:scale(.98)}',
    '& .nv-go.UP{background:linear-gradient(135deg,#00ff9d,#00b36b);color:#00140c;box-shadow:0 0 24px rgba(0,255,157,.45)}',
    '& .nv-go.DOWN{background:linear-gradient(135deg,#ff3b5c,#b3002b);color:#fff;box-shadow:0 0 24px rgba(255,59,92,.45)}',
    '& .nv-go:disabled{opacity:.4;cursor:not-allowed}',
    '& .nv-btn{min-height:44px;padding:8px 12px;border-radius:12px;border:1px solid rgba(0,229,255,.35);background:rgba(0,229,255,.08);cursor:pointer;font-weight:700;font-size:13px;transition:.2s}',
    '& .nv-btn:active{transform:scale(.97)}',
    '& .nv-btn.red{border-color:rgba(255,59,92,.6);background:rgba(255,59,92,.14);color:#ff9bab}',
    '& .nv-btn.grn{border-color:rgba(0,255,157,.55);background:rgba(0,255,157,.12);color:#9bffd0}',
    '& .nv-btn.sm{min-height:36px;padding:4px 10px;font-size:12px}',
    '& .nv-flex{display:flex;gap:8px;flex-wrap:wrap}',
    '& .nv-flex>*{flex:1;min-width:110px}',
    '& .nv-stats{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
    '& .nv-stats div{background:rgba(0,229,255,.06);border:1px solid rgba(0,229,255,.16);border-radius:12px;padding:10px;text-align:center}',
    '& .nv-stats b{display:block;font-size:20px;color:#00ff9d}',
    '& .nv-stats span{font-size:10px;letter-spacing:.1em!important;color:#7fb8c9}',
    '& .nv-item{border:1px solid rgba(0,229,255,.14);border-radius:12px;padding:9px 10px;margin-bottom:8px;background:rgba(255,255,255,.03);font-size:12px}',
    '& .nv-item .t{display:flex;justify-content:space-between;gap:8px;font-weight:700;margin-bottom:3px}',
    '& .nv-item .UP{color:#00ff9d}& .nv-item .DOWN{color:#ff3b5c}& .nv-item .WAIT{color:#ffc400}',
    '& .nv-item .m{color:#8fd0df}',
    '& .nv-item .ctl{display:flex;gap:6px;margin-top:8px;align-items:center}',
    '& .nv-item .ctl input{flex:1;min-width:0;min-height:36px;padding:4px 8px;border-radius:8px;border:1px solid rgba(0,229,255,.28);background:rgba(2,8,22,.8);font-size:14px}',
    '& .nv-h{font-size:11px;font-weight:800;letter-spacing:.14em!important;color:#00e5ff;margin:4px 0 8px}',
    '& .nv-rs{position:absolute;right:0;bottom:0;width:30px;height:30px;touch-action:none;pointer-events:auto;cursor:nwse-resize;background:linear-gradient(135deg,transparent 55%,rgba(0,229,255,.7) 56%,transparent 62%,transparent 72%,rgba(0,229,255,.7) 73%,transparent 79%)}',
    '& .nv-orb{position:fixed;width:58px;height:58px;border-radius:50%;pointer-events:auto;touch-action:none;cursor:pointer;user-select:none;-webkit-user-select:none;background:radial-gradient(circle at 35% 30%,#c8fff3,#00e5ff 38%,#0a3cff 78%);box-shadow:0 0 22px #00e5ff,0 0 46px rgba(0,229,255,.4);animation:nvFloat 3s ease-in-out infinite;display:flex;align-items:center;justify-content:center;font-weight:900;color:#001018;font-size:13px}',
    '& .nv-orb:after{content:"";position:absolute;inset:-6px;border-radius:50%;border:2px solid transparent;border-top-color:#00ff9d;opacity:0}',
    '& .nv-orb.busy:after{opacity:1;animation:nvSpin .9s linear infinite}',
    '& .nv-ov{position:fixed;pointer-events:none;display:none;overflow:hidden;border:1px solid rgba(0,255,157,.55);box-shadow:inset 0 0 40px rgba(0,255,157,.12),0 0 18px rgba(0,255,157,.25);background:rgba(0,255,157,.025)}',
    '& .nv-ov.on{display:block}',
    '& .nv-ln{position:absolute;left:0;right:0;height:3px;background:linear-gradient(90deg,transparent,#00ff9d 15%,#b6ffe0 50%,#00ff9d 85%,transparent);box-shadow:0 0 12px 3px #00ff9d,0 0 36px 12px rgba(0,255,157,.45)}',
    '& .nv-ln:before{content:"";position:absolute;left:0;right:0;top:-60px;height:60px;background:linear-gradient(to top,rgba(0,255,157,.22),transparent)}',
    '& .nv-ov .tag{position:absolute;left:8px;top:6px;font-size:10px;font-weight:800;letter-spacing:.14em!important;color:#00ff9d;text-shadow:0 0 8px #00ff9d}',
    '@keyframes nvIn{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}',
    '@keyframes nvFade{from{opacity:0}to{opacity:1}}',
    '@keyframes nvPulse{0%,100%{box-shadow:0 0 14px rgba(0,255,157,.3)}50%{box-shadow:0 0 34px rgba(0,255,157,.7)}}',
    '@keyframes nvFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}',
    '@keyframes nvSpin{to{transform:rotate(360deg)}}'
  ].join('\n').replace(/&/g, '#' + ROOT_ID);

  /* =====================================================================
   *  BUILD UI
   * ===================================================================== */
  function build() {
    var old = document.getElementById(ROOT_ID);
    if (old) old.remove();
    root = el('div'); root.id = ROOT_ID;
    var st = el('style'); st.textContent = CSS; root.appendChild(st);

    overlay = el('div', 'nv-ov'); lineEl = el('div', 'nv-ln');
    overlay.appendChild(lineEl); overlay.appendChild(el('div', 'tag', 'NOVA SCANNING'));
    root.appendChild(overlay);

    panel = el('div', 'nv-panel');
    panel.innerHTML =
      '<div class="nv-hd"><div class="nv-logo"></div><div class="nv-title">NOVA <b>AI</b> V2<small>MARKET SCANNER &middot; DEMO</small></div>' +
      '<div class="nv-wc"><button data-a="min" aria-label="Minimize">&minus;</button><button data-a="max" aria-label="Maximize">&#9633;</button><button data-a="close" aria-label="Close">&times;</button></div></div>' +
      '<div class="nv-bd"><div class="nv-tabs"><button data-tab="scan" class="on">SCAN</button><button data-tab="data">DATA</button><button data-tab="hist">HISTORY</button></div>' +

      '<div class="nv-pane on" data-pane="scan">' +
        '<div class="nv-card"><label class="nv-lbl">SYMBOL (as shown on the platform)</label><input class="nv-in" data-r="sym" placeholder="e.g. EUR/USD" autocomplete="off" autocapitalize="characters" spellcheck="false">' +
        '<label class="nv-lbl" style="margin-top:10px">CHART TIMEFRAME</label><div class="nv-chips" data-r="chips"></div>' +
        '<div class="nv-grid2" style="margin-top:10px"><div><label class="nv-lbl">EXPIRY (order, separate from timeframe)</label><select class="nv-in" data-r="exp"></select></div>' +
        '<div><label class="nv-lbl">DEMO AMOUNT</label><input class="nv-in" data-r="amt" type="number" inputmode="decimal" min="0" step="any" value="1"></div></div></div>' +
        '<div class="nv-warn nv-bad" data-r="halt" style="display:none;margin-bottom:12px">EMERGENCY STOP ACTIVE<button class="nv-btn grn" data-r="resume" style="margin-top:8px;width:100%">RESUME</button></div>' +
        '<button class="nv-scan" data-r="scan">SCAN MARKET</button>' +
        '<div class="nv-prog"><i data-r="bar"></i></div>' +
        '<div class="nv-stat"><span data-r="status">Idle</span><span data-r="elapsed">0.0s</span></div>' +
        '<div class="nv-flex" style="margin-top:10px"><button class="nv-btn" data-r="stop">STOP SCANNER</button><button class="nv-btn red" data-r="emer">EMERGENCY STOP</button></div>' +
        '<div data-r="result" style="display:none;margin-top:14px"></div>' +
        '<div data-r="confirm" style="display:none"></div>' +
        '<div class="nv-warn" style="margin-top:14px">Educational analysis for DEMO testing. A signal is an indicator reading, not a prediction or a guaranteed outcome. Trading carries a risk of loss.</div>' +
        '<button class="nv-btn red" data-r="remove" style="width:100%;margin-top:12px">REMOVE NOVA</button>' +
      '</div>' +

      '<div class="nv-pane" data-pane="data">' +
        '<div class="nv-card"><div class="nv-h">DATA SOURCES</div><div class="nv-expl" style="margin:0">NOVA only uses (1) a page-provided interface such as <b>window.NOVA_FEED.getCandles</b> or a TradingView-style chart API, or (2) OHLC you enter yourself. It never reads cookies, tokens or private endpoints, never draws random candles, and never infers prices from the animation or screenshots.</div>' +
        '<button class="nv-btn" data-r="probe" style="width:100%;margin-top:10px">CHECK PAGE FOR DATA INTERFACE</button><div class="nv-expl" data-r="probeMsg"></div></div>' +
        '<div class="nv-card"><div class="nv-h">MANUAL OHLC FOR SELECTED TIMEFRAME</div>' +
        '<label class="nv-lbl">ONE CANDLE PER LINE, OLDEST FIRST: open,high,low,close  OR  time,open,high,low,close</label>' +
        '<textarea class="nv-in" data-r="ohlc" placeholder="1.08512,1.08540,1.08490,1.08521&#10;1.08521,1.08555,1.08510,1.08548" spellcheck="false"></textarea>' +
        '<div class="nv-flex" style="margin-top:8px"><button class="nv-btn grn" data-r="saveOhlc">SAVE FOR <span data-r="tfn">5s</span></button><button class="nv-btn red" data-r="clearOhlc">CLEAR THIS TIMEFRAME</button></div>' +
        '<div class="nv-expl" data-r="ohlcMsg"></div></div>' +
        '<div class="nv-card"><div class="nv-h">LOADED DATA</div><div data-r="loaded"></div></div>' +
      '</div>' +

      '<div class="nv-pane" data-pane="hist">' +
        '<div class="nv-stats" data-r="stats"></div>' +
        '<div class="nv-h" style="margin-top:14px">MANUALLY CONFIRMED TRADE RECORDS</div><div data-r="trades"></div>' +
        '<div class="nv-h" style="margin-top:14px">SIGNAL HISTORY</div><div data-r="sigs"></div>' +
        '<button class="nv-btn red" data-r="clear" style="width:100%;margin-top:6px">CLEAR HISTORY</button>' +
      '</div></div><div class="nv-rs"></div>';
    root.appendChild(panel);

    orb = el('div', 'nv-orb', 'N'); orb.setAttribute('role', 'button'); orb.setAttribute('aria-label', 'NOVA orb');
    root.appendChild(orb);
    (document.body || document.documentElement).appendChild(root);

    var w = Math.min(window.innerWidth * 0.94, 430), h = Math.min(window.innerHeight * 0.8, 680);
    panel.style.width = w + 'px'; panel.style.height = h + 'px';
    panel.style.left = Math.max(6, (window.innerWidth - w) / 2) + 'px'; panel.style.top = Math.max(6, (window.innerHeight - h) / 2) + 'px';
    orb.style.right = '14px'; orb.style.bottom = '90px';
  }

  /* =====================================================================
   *  WINDOW BEHAVIOUR: drag, resize, min/max/close, tabs
   * ===================================================================== */
  function makeDrag(handle, target, onTap) {
    var active = false, moved = false, sx, sy, ox, oy;
    on(handle, 'pointerdown', function (e) {
      if (e.target.closest('[data-a]')) return;
      active = true; moved = false; sx = e.clientX; sy = e.clientY;
      var r = target.getBoundingClientRect(); ox = r.left; oy = r.top;
      try { handle.setPointerCapture(e.pointerId); } catch (x) {}
    });
    on(handle, 'pointermove', function (e) {
      if (!active) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      if (target.classList.contains('max')) return;
      var r = target.getBoundingClientRect();
      target.style.left = Math.min(Math.max(0, ox + dx), window.innerWidth - Math.min(r.width, 80)) + 'px';
      target.style.top = Math.min(Math.max(0, oy + dy), window.innerHeight - 40) + 'px';
      target.style.right = 'auto'; target.style.bottom = 'auto';
    });
    on(handle, 'pointerup', function () { var tap = active && !moved; active = false; if (tap && onTap) onTap(); });
    on(handle, 'pointercancel', function () { active = false; });
  }

  function wireWindow() {
    makeDrag($('.nv-hd'), panel);
    makeDrag(orb, orb, function () { togglePanel(); });

    var rs = $('.nv-rs'), rz = null;
    on(rs, 'pointerdown', function (e) {
      var r = panel.getBoundingClientRect(); rz = { x: e.clientX, y: e.clientY, w: r.width, h: r.height };
      try { rs.setPointerCapture(e.pointerId); } catch (x) {}
      e.stopPropagation();
    });
    on(rs, 'pointermove', function (e) {
      if (!rz) return;
      panel.style.width = Math.min(Math.max(290, rz.w + e.clientX - rz.x), window.innerWidth - 8) + 'px';
      panel.style.height = Math.min(Math.max(320, rz.h + e.clientY - rz.y), window.innerHeight - 8) + 'px';
    });
    on(rs, 'pointerup', function () { rz = null; });
    on(rs, 'pointercancel', function () { rz = null; });

    $$('[data-a]').forEach(function (b) {
      on(b, 'click', function () {
        var a = b.getAttribute('data-a');
        if (a === 'min') panel.classList.toggle('min');
        else if (a === 'max') { panel.classList.remove('min'); panel.classList.toggle('max'); }
        else if (a === 'close') panel.classList.add('hide');
      });
    });
    $$('[data-tab]').forEach(function (b) {
      on(b, 'click', function () {
        $$('[data-tab]').forEach(function (x) { x.classList.toggle('on', x === b); });
        $$('[data-pane]').forEach(function (p) { p.classList.toggle('on', p.getAttribute('data-pane') === b.getAttribute('data-tab')); });
        if (b.getAttribute('data-tab') === 'hist') renderHist();
        if (b.getAttribute('data-tab') === 'data') renderLoaded();
      });
    });
    on(window, 'resize', function () {
      var r = panel.getBoundingClientRect();
      if (r.right > window.innerWidth) panel.style.left = Math.max(0, window.innerWidth - r.width) + 'px';
      if (r.bottom > window.innerHeight) panel.style.top = Math.max(0, window.innerHeight - r.height) + 'px';
    });
  }

  function togglePanel() { panel.classList.toggle('hide'); if (!panel.classList.contains('hide')) panel.classList.remove('min'); }
  function R(name) { return root.querySelector('[data-r="' + name + '"]'); }

  /* =====================================================================
   *  DATA ENGINE
   * ===================================================================== */
  function normCandles(arr) {
    if (!Array.isArray(arr)) return null;
    return arr.map(function (x) {
      if (!x) return null;
      var t = x.t != null ? x.t : (x.time != null ? x.time : x.timestamp);
      var o = Number(x.o != null ? x.o : x.open), h = Number(x.h != null ? x.h : x.high), l = Number(x.l != null ? x.l : x.low), c = Number(x.c != null ? x.c : x.close);
      t = t == null ? null : Number(t);
      if (t != null && t > 1e12) t = Math.floor(t / 1000);
      return { t: t, o: o, h: h, l: l, c: c };
    });
  }

  function resToSec(res) {
    if (res == null) return null;
    res = String(res).toUpperCase();
    if (/^\d+S$/.test(res)) return parseInt(res, 10);
    if (/^\d+$/.test(res)) return parseInt(res, 10) * 60;
    return null;
  }

  // Probes ONLY permitted, page-exposed interfaces. Returns {tf, candles, source} or {none:true, tried:[]}
  async function probeLive() {
    var tried = [], w = window;
    try {
      if (w.NOVA_FEED && typeof w.NOVA_FEED.getCandles === 'function') {
        tried.push('window.NOVA_FEED');
        var r = await w.NOVA_FEED.getCandles({ symbol: S.symbol, timeframe: S.tf });
        var arr = normCandles(Array.isArray(r) ? r : (r && r.candles));
        if (arr && arr.length) return { tf: S.tf, candles: arr, source: 'NOVA_FEED (page-provided interface)' };
      }
    } catch (e) { tried.push('NOVA_FEED error: ' + (e && e.message)); }
    try {
      var tv = w.tvWidget || w.widget;
      if (tv && typeof tv.activeChart === 'function') {
        tried.push('TradingView-style chart API');
        var ch = tv.activeChart(), tfs = ch && typeof ch.resolution === 'function' ? resToSec(ch.resolution()) : null;
        if (ch && typeof ch.exportData === 'function' && tfs) {
          var ex = await ch.exportData({ includeTime: true, includeSeries: true, includedStudies: [] });
          var names = (ex.schema || []).map(function (s) { return (s.title || s.type || '').toString().toLowerCase(); });
          var ix = { t: names.indexOf('time'), o: names.indexOf('open'), h: names.indexOf('high'), l: names.indexOf('low'), c: names.indexOf('close') };
          if (ix.t >= 0 && ix.o >= 0 && ix.h >= 0 && ix.l >= 0 && ix.c >= 0) {
            var cs = ex.data.map(function (d) { return { t: d[ix.t], o: d[ix.o], h: d[ix.h], l: d[ix.l], c: d[ix.c] }; });
            return { tf: tfs, candles: normCandles(cs), source: 'Chart API exportData (page-provided)' };
          }
        }
      }
    } catch (e2) { tried.push('Chart API error: ' + (e2 && e2.message)); }
    return { none: true, tried: tried };
  }

  async function gatherData() {
    var msg = '';
    try {
      var res = await Promise.race([probeLive(), sleep(4000).then(function () { return { none: true, tried: ['timeout'] }; })]);
      if (res && !res.none) {
        S.store[res.tf] = { candles: res.candles, source: res.source, live: true, symbol: S.symbol, savedAt: Date.now() };
        msg = 'Live data from ' + res.source + ' (' + tfLabel(res.tf) + ')';
      } else msg = 'No page data interface found' + (res && res.tried && res.tried.length ? ' (' + res.tried.join('; ') + ')' : '');
    } catch (e) { msg = 'Data probe failed: ' + (e && e.message); }
    S.dataDone = true;
    return msg;
  }

  function parseOHLC(text) {
    var out = [], errs = [], seen = false;
    text.split(/\r?\n/).forEach(function (line, idx) {
      line = line.trim(); if (!line) return;
      line = line.replace(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/, '$1T$2');
      var p = line.split(/[\s,;\t]+/).filter(Boolean), t = null, v;
      if (p.length === 5) {
        t = Number(p[0]);
        if (isNaN(t)) { var d = Date.parse(p[0]); t = isNaN(d) ? NaN : d; }
        if (!isNaN(t) && t > 1e12) t = Math.floor(t / 1000); else if (!isNaN(t) && t < 1e11 && String(p[0]).indexOf('-') > -1) t = Math.floor(t / 1000);
        v = p.slice(1).map(Number);
      } else if (p.length === 4) v = p.map(Number);
      else { if (!seen) return; errs.push('Line ' + (idx + 1) + ': expected 4 or 5 values'); return; }
      if (v.some(isNaN) || (p.length === 5 && isNaN(t))) { if (!seen) return; errs.push('Line ' + (idx + 1) + ': non-numeric value'); return; }
      seen = true;
      out.push({ t: p.length === 5 ? t : null, o: v[0], h: v[1], l: v[2], c: v[3] });
    });
    return { candles: out, errors: errs.slice(0, 5) };
  }

  function dataStatus(tf) {
    var d = S.store[tf];
    if (!d) return { ok: false, reason: 'No data loaded for ' + tfLabel(tf) };
    if (!d.symbol || !S.symbol || d.symbol.toUpperCase() !== S.symbol.toUpperCase()) return { ok: false, reason: 'Loaded data is for "' + (d.symbol || '?') + '", not "' + (S.symbol || '(no symbol)') + '"' };
    var v = Engine.validate(d.candles);
    if (!v.ok) return { ok: false, reason: 'Validation failed: ' + v.errors.join('; ') };
    var last = v.candles[v.candles.length - 1];
    if (d.live) {
      if (last.t == null) return { ok: false, reason: 'Live data has no timestamps' };
      if (Date.now() / 1000 - last.t > tf * 3 + 10) return { ok: false, reason: 'Live data is stale (last candle ' + fmtT(last.t * 1000) + ')' };
    }
    return { ok: true, candles: v.candles, d: d, lastT: last.t };
  }

  /* =====================================================================
   *  SCANNER
   * ===================================================================== */
  function chartRect() {
    var best = null, ba = 0, cv = document.getElementsByTagName('canvas'), i;
    for (i = 0; i < cv.length; i++) {
      if (root.contains(cv[i])) continue;
      var r = cv[i].getBoundingClientRect(), a = r.width * r.height;
      if (r.width > 200 && r.height > 120 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth && a > ba) { ba = a; best = r; }
    }
    if (best) return { left: best.left, top: best.top, width: best.width, height: best.height, found: true };
    return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight, found: false };
  }

  function setBusy(b) {
    var btn = R('scan');
    btn.textContent = b ? 'ANALYZING MARKET...' : 'SCAN MARKET';
    btn.classList.toggle('busy', b); btn.disabled = S.halted;
    orb.classList.toggle('busy', b);
  }

  function stopScan(silent) {
    S.abort = true;
    if (RAF) { cancelAnimationFrame(RAF); RAF = 0; }
    overlay.classList.remove('on');
    S.scanning = false; setBusy(false);
    if (!silent) { R('status').textContent = 'Scanner stopped'; R('bar').style.width = '0'; }
  }

  var STEPS = ['Locating chart area', 'Reading market data', 'Validating candles', 'Computing indicators', 'Scoring confluence'];

  function runAnimation() {
    return new Promise(function (resolve) {
      var t0 = performance.now(), CYC = 3200, note = '';
      overlay.classList.add('on');
      function frame(now) {
        if (S.abort) { RAF = 0; return resolve(false); }
        var el = now - t0, rc = chartRect();
        overlay.style.left = rc.left + 'px'; overlay.style.top = rc.top + 'px'; overlay.style.width = rc.width + 'px'; overlay.style.height = rc.height + 'px';
        var p = (el % CYC) / CYC, d = p < 0.5 ? p * 2 : (1 - p) * 2, e = d * d * (3 - 2 * d);  // top -> bottom -> top, eased
        lineEl.style.top = (e * (rc.height - 3)) + 'px';
        var prog = Math.min(el / CYC, 1), shown = (S.dataDone || prog < 0.99) ? prog : 0.99;
        R('bar').style.width = (shown * 100).toFixed(0) + '%';
        R('elapsed').textContent = (el / 1000).toFixed(1) + 's';
        R('status').textContent = STEPS[Math.min(STEPS.length - 1, Math.floor(prog * STEPS.length))] + '... ' + (rc.found ? '' : '(viewport area)');
        if (el >= CYC && S.dataDone) { RAF = 0; overlay.classList.remove('on'); return resolve(true); }
        RAF = requestAnimationFrame(frame);
      }
      RAF = requestAnimationFrame(frame);
    });
  }

  async function startScan() {
    if (S.scanning || S.halted) return;
    S.symbol = R('sym').value.trim(); S.scanning = true; S.abort = false; S.dataDone = false;
    R('result').style.display = 'none'; R('confirm').style.display = 'none'; S.result = null; S.tradeLogged = false;
    setBusy(true);
    var dataP = gatherData();
    var ok = await runAnimation();
    var info = await dataP;
    if (!ok || S.abort) return;
    var res = buildResult(info);
    S.scanning = false; setBusy(false);
    R('status').textContent = 'Analysis complete: ' + res.signal; R('bar').style.width = '100%';
    S.result = res;
    S.signals.unshift({ id: res.id, ts: res.ts, symbol: res.symbol, tf: res.tf, signal: res.signal, entry: res.entry, source: res.source, noData: !!res.noData, strength: res.strength });
    S.signals = S.signals.slice(0, 200); saveHist();
    renderResult(res); renderConfirm();
  }

  function buildResult(info) {
    var base = { id: uid(), ts: Date.now(), symbol: S.symbol || '(not set)', tf: S.tf, probe: info };
    if (!S.symbol) return Object.assign(base, { signal: 'WAIT', noData: true, source: '-', reasons: ['Enter the symbol you are analyzing.'] });
    var ds = dataStatus(S.tf);
    if (!ds.ok) return Object.assign(base, { signal: 'WAIT', noData: true, source: '-', reasons: [ds.reason, 'Use the DATA tab to enter OHLC manually, or open a page that exposes a permitted data interface.'] });
    var htf = null, nxt = null, i;
    for (i = 0; i < TFS.length; i++) if (TFS[i].s > S.tf) { nxt = TFS[i].s; break; }
    if (nxt) { var hs = dataStatus(nxt); if (hs.ok) { var tr = Engine.trendOf(hs.candles); if (tr) htf = { trend: tr, label: tfLabel(nxt) }; } }
    var a = Engine.analyze(ds.candles, { htf: htf });
    return Object.assign(base, a, { source: ds.d.source, dataTs: ds.lastT, candles: ds.candles.length, noData: false });
  }

  /* =====================================================================
   *  RESULT + CONFIRMATION PANELS
   * ===================================================================== */
  function rowEl(k, v) { var r = el('div', 'nv-row'); r.appendChild(el('span', '', k)); r.appendChild(el('b', '', v)); return r; }

  function renderResult(r) {
    var box = R('result'); box.innerHTML = ''; box.style.display = 'block';
    var card = el('div', 'nv-card');
    if (r.noData) {
      card.appendChild(el('div', 'nv-warn nv-bad', 'NO VERIFIED MARKET DATA'));
      card.appendChild(el('div', 'nv-sig WAIT', 'WAIT'));
    } else if (r.insufficient) {
      card.appendChild(el('div', 'nv-warn nv-bad', 'INSUFFICIENT DATA'));
      card.appendChild(el('div', 'nv-sig WAIT', 'WAIT'));
    } else card.appendChild(el('div', 'nv-sig ' + r.signal, r.signal));
    card.appendChild(rowEl('Symbol', r.symbol));
    card.appendChild(rowEl('Chart timeframe', tfLabel(r.tf)));
    card.appendChild(rowEl('Analysis time', fmtDT(r.ts)));
    card.appendChild(rowEl('Data source', r.source || '-'));
    if (!r.noData && !r.insufficient) {
      card.appendChild(rowEl('Data timestamp', r.dataTs ? fmtDT(r.dataTs * 1000) : 'not provided (manual)'));
      card.appendChild(rowEl('Candles used', String(r.candles)));
      card.appendChild(rowEl('Entry reference price', fmtP(r.entry) + ' (last close, not a fill price)'));
      card.appendChild(rowEl('EMA trend', r.trend + '  (9: ' + fmtP(r.ema9) + ' / 21: ' + fmtP(r.ema21) + ')'));
      card.appendChild(rowEl('RSI (14)', r.rsi.toFixed(1)));
      card.appendChild(rowEl('MACD direction', r.macdDir + '  (hist ' + (r.hist >= 0 ? '+' : '') + r.hist.toPrecision(3) + ')'));
      card.appendChild(rowEl('Support', fmtP(r.support) + (r.swing ? '' : ' (range low)')));
      card.appendChild(rowEl('Resistance', fmtP(r.resistance) + (r.swing ? '' : ' (range high)')));
      card.appendChild(rowEl('Pattern', r.pattern));
      card.appendChild(rowEl('Volatility', r.volatility));
      card.appendChild(rowEl('Multi-timeframe', r.htf));
      var lab = el('span', 'nv-lbl', 'SIGNAL STRENGTH (confluence ' + (r.score > 0 ? '+' : '') + r.score + ' of +/-' + r.maxScore + ', need +/-' + r.threshold + ')  \u2014 NOT a win probability');
      lab.style.marginTop = '10px'; card.appendChild(lab);
      var mt = el('div', 'nv-meter'), fill = el('i'); fill.style.width = r.strength + '%';
      fill.style.background = r.signal === 'UP' ? '#00ff9d' : (r.signal === 'DOWN' ? '#ff3b5c' : '#ffc400'); mt.appendChild(fill); card.appendChild(mt);
      card.appendChild(el('div', 'nv-stat', r.strength + '%'));
    }
    var ul = el('ul', 'nv-expl'); (r.reasons || []).forEach(function (x) { ul.appendChild(el('li', '', x)); });
    var h = el('div', 'nv-h', 'WHY'); h.style.marginTop = '10px'; card.appendChild(h); card.appendChild(ul);
    box.appendChild(card);
  }

  function renderConfirm() {
    var box = R('confirm'), r = S.result;
    box.innerHTML = '';
    if (!r || (r.signal !== 'UP' && r.signal !== 'DOWN') || S.halted) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    var card = el('div', 'nv-card');
    card.appendChild(el('div', 'nv-h', 'TRADE CONFIRMATION (MANUAL)'));
    card.appendChild(rowEl('Symbol', r.symbol));
    card.appendChild(rowEl('Direction', r.signal));
    card.appendChild(rowEl('Demo amount', String(S.amount)));
    card.appendChild(rowEl('Order expiry', expLabel(S.expiry) + ' (chart timeframe is ' + tfLabel(r.tf) + ')'));
    var w = el('div', 'nv-warn', 'Risk warning: indicators can be wrong and the result may be a total loss of the stake. This SIGNAL is not a trade. Confirming below only records your decision in NOVA\u2019s log; NOVA does not click Buy/Sell or send orders. Place any order yourself on the platform, DEMO account only.');
    w.style.marginTop = '8px'; card.appendChild(w);
    var b = el('button', 'nv-go ' + r.signal, r.signal === 'UP' ? 'CONFIRM BUY / UP' : 'CONFIRM SELL / DOWN');
    b.disabled = S.tradeLogged;
    if (S.tradeLogged) b.textContent = 'RECORDED \u2014 place the order yourself on the platform';
    on(b, 'click', function () { confirmTrade(); });
    card.appendChild(b);
    box.appendChild(card);
  }

  function confirmTrade() {
    var r = S.result;
    if (!r || S.tradeLogged || S.halted || (r.signal !== 'UP' && r.signal !== 'DOWN')) return;
    if (Date.now() - r.ts > 60000) { R('status').textContent = 'Signal expired (older than 60s). Scan again.'; S.result = null; renderConfirm(); return; }
    if (!(S.amount > 0)) { R('status').textContent = 'Enter a demo amount above 0.'; return; }
    S.trades.unshift({ id: uid(), sigId: r.id, ts: Date.now(), symbol: r.symbol, dir: r.signal, amount: S.amount, expiry: S.expiry, tf: r.tf, entry: r.entry, status: 'PENDING', pnl: null });
    S.trades = S.trades.slice(0, 200); S.tradeLogged = true; saveHist(); renderConfirm();
    R('status').textContent = 'Recorded as MANUALLY CONFIRMED (no order was sent by NOVA)';
  }

  /* =====================================================================
   *  DATA / HISTORY RENDERING
   * ===================================================================== */
  function renderLoaded() {
    var box = R('loaded'); box.innerHTML = '';
    var any = false;
    TFS.forEach(function (t) {
      var d = S.store[t.s]; if (!d) return; any = true;
      var v = Engine.validate(d.candles), last = d.candles[d.candles.length - 1];
      var it = el('div', 'nv-item');
      var tt = el('div', 't'); tt.appendChild(el('span', '', t.l + ' \u2022 ' + d.symbol)); tt.appendChild(el('span', v.ok ? 'UP' : 'DOWN', v.ok ? 'VALID' : 'INVALID')); it.appendChild(tt);
      it.appendChild(el('div', 'm', d.candles.length + ' candles \u2022 ' + d.source + ' \u2022 saved ' + fmtT(d.savedAt) + (last && last.t ? ' \u2022 last candle ' + fmtT(last.t * 1000) : '')));
      box.appendChild(it);
    });
    if (!any) box.appendChild(el('div', 'nv-expl', 'No data loaded yet.'));
  }

  function renderHist() {
    var tr = S.trades, closed = tr.filter(function (t) { return t.status === 'WIN' || t.status === 'LOSS'; });
    var wins = closed.filter(function (t) { return t.status === 'WIN'; }).length;
    var withPnl = tr.filter(function (t) { return t.pnl != null; }), pnl = withPnl.reduce(function (a, t) { return a + t.pnl; }, 0);
    var st = R('stats'); st.innerHTML = '';
    [['SIGNALS', S.signals.length], ['TRADES (CONFIRMED)', tr.length], ['RESULTS RECORDED', closed.length],
     ['WIN RATE', closed.length ? (wins / closed.length * 100).toFixed(1) + '%' : '-'],
     ['WINS / LOSSES', wins + ' / ' + (closed.length - wins)],
     ['SESSION P/L', withPnl.length ? (pnl >= 0 ? '+' : '') + pnl.toFixed(2) : '-']].forEach(function (x) {
      var d = el('div'); d.appendChild(el('b', '', String(x[1]))); d.appendChild(el('span', '', x[0])); st.appendChild(d);
    });

    var tb = R('trades'); tb.innerHTML = '';
    if (!tr.length) tb.appendChild(el('div', 'nv-expl', 'No manually confirmed trades.'));
    tr.slice(0, 40).forEach(function (t) {
      var it = el('div', 'nv-item'), h = el('div', 't');
      h.appendChild(el('span', t.dir, t.dir + ' \u2022 ' + t.symbol)); h.appendChild(el('span', '', t.status)); it.appendChild(h);
      it.appendChild(el('div', 'm', fmtDT(t.ts) + ' \u2022 amount ' + t.amount + ' \u2022 expiry ' + expLabel(t.expiry) + ' \u2022 ref ' + fmtP(t.entry) + (t.pnl != null ? ' \u2022 P/L ' + (t.pnl >= 0 ? '+' : '') + t.pnl : '')));
      if (t.status === 'PENDING') {
        var c = el('div', 'ctl'), inp = el('input'); inp.type = 'number'; inp.inputMode = 'decimal'; inp.step = 'any'; inp.placeholder = 'P/L amount (optional)';
        function setRes(status) {
          var v = parseFloat(inp.value); t.status = status;
          t.pnl = isFinite(v) ? (status === 'WIN' ? Math.abs(v) : (status === 'LOSS' ? -Math.abs(v) : null)) : null;
          if (status === 'VOID') t.pnl = null;
          saveHist(); renderHist();
        }
        var w = el('button', 'nv-btn grn sm', 'WIN'), l = el('button', 'nv-btn red sm', 'LOSS'), v2 = el('button', 'nv-btn sm', 'VOID');
        on(w, 'click', function () { setRes('WIN'); }); on(l, 'click', function () { setRes('LOSS'); }); on(v2, 'click', function () { setRes('VOID'); });
        c.appendChild(inp); c.appendChild(w); c.appendChild(l); c.appendChild(v2); it.appendChild(c);
      }
      tb.appendChild(it);
    });
    if (tr.some(function (t) { return t.status === 'PENDING'; })) tb.appendChild(el('div', 'nv-expl', 'Enter the real outcome yourself. P/L is only counted when you type an amount; NOVA never assumes payouts.'));

    var sb = R('sigs'); sb.innerHTML = '';
    if (!S.signals.length) sb.appendChild(el('div', 'nv-expl', 'No signals yet.'));
    S.signals.slice(0, 40).forEach(function (s) {
      var it = el('div', 'nv-item'), h = el('div', 't');
      h.appendChild(el('span', s.signal, s.signal + ' \u2022 ' + s.symbol + ' \u2022 ' + tfLabel(s.tf))); h.appendChild(el('span', '', fmtT(s.ts))); it.appendChild(h);
      it.appendChild(el('div', 'm', s.noData ? 'NO VERIFIED MARKET DATA' : ('ref ' + fmtP(s.entry) + ' \u2022 strength ' + s.strength + '% \u2022 ' + s.source)));
      sb.appendChild(it);
    });
  }

  /* =====================================================================
   *  SAFETY CONTROLS
   * ===================================================================== */
  function emergencyStop() {
    S.halted = true; stopScan(true);
    R('halt').style.display = 'block'; R('scan').disabled = true; R('status').textContent = 'EMERGENCY STOP: all NOVA actions halted';
    R('bar').style.width = '0'; S.result = null; renderConfirm();
    var rb = R('result'); if (rb) rb.style.display = 'none';
  }
  function resume() { S.halted = false; R('halt').style.display = 'none'; R('scan').disabled = false; R('status').textContent = 'Idle'; }

  function armConfirm(btn, label, action) {
    var armed = false, tid = 0;
    on(btn, 'click', function () {
      if (!armed) { armed = true; btn.textContent = 'TAP AGAIN TO CONFIRM'; tid = later(function () { armed = false; btn.textContent = label; }, 3000); return; }
      armed = false; clearTimeout(tid); btn.textContent = label; action();
    });
  }

  function destroy() {
    S.abort = true; if (RAF) cancelAnimationFrame(RAF);
    T.forEach(clearTimeout); T = [];
    L.forEach(function (x) { try { x[0].removeEventListener(x[1], x[2], x[3]); } catch (e) {} }); L = [];
    if (root && root.parentNode) root.parentNode.removeChild(root);
    try { delete window.__NOVA_V2__; } catch (e) { window.__NOVA_V2__ = undefined; }
    window.__NOVA_LOADING__ = 0;
  }

  /* =====================================================================
   *  WIRING + INIT
   * ===================================================================== */
  function wireControls() {
    var chips = R('chips'), ex = R('exp');
    TFS.forEach(function (t) {
      var b = el('button', 'nv-chip' + (t.s === S.tf ? ' on' : ''), t.l);
      on(b, 'click', function () {
        S.tf = t.s; $$('.nv-chip').forEach(function (x) { x.classList.toggle('on', x === b); });
        R('tfn').textContent = t.l;
      });
      chips.appendChild(b);
      var o = el('option', '', expLabel(t.s)); o.value = t.s; if (t.s === S.expiry) o.selected = true; ex.appendChild(o);
    });
    on(ex, 'change', function () { S.expiry = parseInt(ex.value, 10); renderConfirm(); });
    on(R('amt'), 'input', function () { var v = parseFloat(R('amt').value); S.amount = isFinite(v) ? v : 0; if (S.result && !S.tradeLogged) renderConfirm(); });
    on(R('sym'), 'input', function () { S.symbol = R('sym').value.trim(); });
    on(R('scan'), 'click', startScan);
    on(R('stop'), 'click', function () { if (S.scanning) stopScan(); else R('status').textContent = 'Scanner is not running'; });
    on(R('emer'), 'click', emergencyStop);
    on(R('resume'), 'click', resume);
    armConfirm(R('remove'), 'REMOVE NOVA', destroy);
    armConfirm(R('clear'), 'CLEAR HISTORY', function () { S.signals = []; S.trades = []; S.tradeLogged = false; saveHist(); renderHist(); renderConfirm(); });

    on(R('probe'), 'click', async function () {
      R('probeMsg').textContent = 'Checking...';
      S.symbol = R('sym').value.trim();
      var r = await probeLive();
      if (r && !r.none) { S.store[r.tf] = { candles: r.candles, source: r.source, live: true, symbol: S.symbol, savedAt: Date.now() }; R('probeMsg').textContent = 'Found: ' + r.source + ' (' + tfLabel(r.tf) + ', ' + r.candles.length + ' candles).'; renderLoaded(); }
      else R('probeMsg').textContent = 'No permitted data interface found on this page' + (r.tried && r.tried.length ? ' (' + r.tried.join('; ') + ')' : '') + '. Use manual OHLC below.';
    });
    on(R('saveOhlc'), 'click', function () {
      S.symbol = R('sym').value.trim();
      var m = R('ohlcMsg');
      if (!S.symbol) { m.textContent = 'Enter the symbol first (SCAN tab).'; return; }
      var p = parseOHLC(R('ohlc').value);
      if (p.errors.length) { m.textContent = 'Not saved: ' + p.errors.join('; '); return; }
      var v = Engine.validate(p.candles);
      if (!v.ok) { m.textContent = 'Not saved: ' + v.errors.join('; '); return; }
      S.store[S.tf] = { candles: v.candles, source: 'MANUAL OHLC (user-entered)', live: false, symbol: S.symbol, savedAt: Date.now() };
      m.textContent = 'Saved ' + v.candles.length + ' candles for ' + S.symbol + ' ' + tfLabel(S.tf) + (v.candles.length < Engine.MIN ? '. Need at least ' + Engine.MIN + ' for analysis.' : '.');
      renderLoaded();
    });
    on(R('clearOhlc'), 'click', function () { delete S.store[S.tf]; R('ohlcMsg').textContent = 'Cleared ' + tfLabel(S.tf) + ' data.'; renderLoaded(); });
  }

  try {
    loadHist();
    build();
    wireWindow();
    wireControls();
    renderLoaded();
    window.__NOVA_V2__ = { version: VERSION, toggle: togglePanel, destroy: destroy, engine: Engine };
    window.__NOVA_LOADING__ = 0;
  } catch (err) {
    try { destroy(); } catch (e) {}
    if (window.console) console.error('NOVA V2 failed to start:', err);
  }
})();
