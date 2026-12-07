(function () {
    "use strict";

    // --- CONFIGURATION ---
    const CONFIG = {
        ROOT_ID: "nova-quotex-ai-root",
        VERSION: "1.0.0",
        MAX_CANDLES_REQUIRED: 200, // Minimum for reliable analysis
        COLORS: {
            bg: "#0a0e1a",
            panel: "rgba(16, 22, 40, 0.85)",
            accent: "#00d4ff",
            accentGlow: "rgba(0, 212, 255, 0.3)",
            up: "#00e676",
            down: "#ff5252",
            wait: "#ffab40",
            text: "#e0e6ed",
            textMuted: "#8892a4"
        }
    };

    // --- 1. CLEANUP & SINGLETON GUARD ---
    if (document.getElementById(CONFIG.ROOT_ID)) {
        const existing = document.getElementById(CONFIG.ROOT_ID);
        if (existing._novaCleanup) existing._novaCleanup();
        existing.remove();
    }

    // --- 2. STATE ---
    const state = {
        isOpen: false,
        symbol: "EURUSD_otc",
        timeframe: 60, // seconds
        expiry: 5,
        amount: 10,
        autoTrade: false,
        emergencyStop: false,
        candles: [], // { time, open, high, low, close }
        lastSignal: "WAIT",
        signalStrength: 0, // 0-100 (confidence/alignment, NOT win probability)
        tradeHistory: [],
        sessionStats: { wins: 0, losses: 0, totalPnl: 0, consecutiveLosses: 0, sessionStart: Date.now() },
        analysisStatus: "IDLE",
        dataSource: "NONE", // NONE, MANUAL, VERIFIED_FEED
        timers: [],
        lastPrice: null,
        indicators: {}
    };

    // --- 3. UTILITIES ---
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    function formatTime(ts) { return new Date(ts).toLocaleTimeString(); }
    function fmtNum(n, d = 5) { return Number(n).toFixed(d); }

    // --- 4. TECHNICAL ANALYSIS ENGINE (Self-Contained, No Dependencies) ---
    const Indicators = {
        ema: (data, period) => {
            const k = 2 / (period + 1);
            const result = [];
            let prev = null;
            for (let i = 0; i < data.length; i++) {
                if (i < period - 1) { result.push(null); continue; }
                if (prev === null) { prev = data.slice(0, period).reduce((a, b) => a + b, 0) / period; }
                else { prev = data[i] * k + prev * (1 - k); }
                result.push(prev);
            }
            return result;
        },
        rsi: (closes, period = 14) => {
            if (closes.length < period + 1) return new Array(closes.length).fill(null);
            const result = new Array(closes.length).fill(null);
            let gains = 0, losses = 0;
            for (let i = 1; i <= period; i++) {
                const diff = closes[i] - closes[i - 1];
                if (diff >= 0) gains += diff; else losses -= diff;
            }
            let avgGain = gains / period, avgLoss = losses / period;
            result[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
            for (let i = period + 1; i < closes.length; i++) {
                const diff = closes[i] - closes[i - 1];
                const gain = diff > 0 ? diff : 0;
                const loss = diff < 0 ? -diff : 0;
                avgGain = (avgGain * (period - 1) + gain) / period;
                avgLoss = (avgLoss * (period - 1) + loss) / period;
                result[i] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
            }
            return result;
        },
        macd: (closes, fast = 12, slow = 26, signalPeriod = 9) => {
            const emaFast = Indicators.ema(closes, fast);
            const emaSlow = Indicators.ema(closes, slow);
            const macdLine = emaFast.map((f, i) => (f !== null && emaSlow[i] !== null) ? f - emaSlow[i] : null);
            // Simple signal line (EMA of MACD)
            const validMacd = macdLine.filter(v => v !== null);
            const signalLineRaw = Indicators.ema(validMacd, signalPeriod);
            const signalLine = new Array(closes.length).fill(null);
            let offset = macdLine.findIndex(v => v !== null);
            for (let i = 0; i < signalLineRaw.length; i++) {
                if (signalLineRaw[i] !== null) signalLine[offset + i] = signalLineRaw[i];
            }
            const histogram = macdLine.map((m, i) => (m !== null && signalLine[i] !== null) ? m - signalLine[i] : null);
            return { macdLine, signalLine, histogram };
        },
        atr: (candles, period = 14) => {
            if (candles.length < period + 1) return null;
            const trs = [];
            for (let i = 1; i < candles.length; i++) {
                const h = candles[i].high, l = candles[i].low, pc = candles[i - 1].close;
                trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
            }
            let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
            for (let i = period; i < trs.length; i++) {
                atr = (atr * (period - 1) + trs[i]) / period;
            }
            return atr;
        },
        supportResistance: (candles, lookback = 20) => {
            if (candles.length < lookback) return { support: null, resistance: null };
            const recent = candles.slice(-lookback);
            const highs = recent.map(c => c.high);
            const lows = recent.map(c => c.low);
            return {
                resistance: Math.max(...highs),
                support: Math.min(...lows)
            };
        },
        detectPatterns: (candles) => {
            if (candles.length < 3) return { bullish: false, bearish: false, name: "Insufficient data" };
            const c = candles[candles.length - 1];
            const p = candles[candles.length - 2];
            const body = Math.abs(c.close - c.open);
            const range = c.high - c.low;
            const upperWick = c.high - Math.max(c.open, c.close);
            const lowerWick = Math.min(c.open, c.close) - c.low;

            // Simple Engulfing
            if (p.close < p.open && c.close > c.open && c.close > p.open && c.open < p.close && body > Math.abs(p.close - p.open)) {
                return { bullish: true, bearish: false, name: "Bullish Engulfing" };
            }
            if (p.close > p.open && c.close < c.open && c.close < p.open && c.open > p.close && body > Math.abs(p.close - p.open)) {
                return { bullish: false, bearish: true, name: "Bearish Engulfing" };
            }
            // Hammer / Shooting Star
            if (lowerWick > body * 2 && upperWick < body * 0.5 && c.close > c.open) {
                return { bullish: true, bearish: false, name: "Hammer" };
            }
            if (upperWick > body * 2 && lowerWick < body * 0.5 && c.close < c.open) {
                return { bullish: false, bearish: true, name: "Shooting Star" };
            }
            return { bullish: false, bearish: false, name: "None" };
        }
    };

    // --- 5. SIGNAL LOGIC (Multi-Confirmation, No Fake Probability) ---
    function analyzeMarket() {
        if (state.candles.length < 30) {
            return { signal: "WAIT", reason: "INSUFFICIENT_VERIFIED_DATA", strength: 0, details: {} };
        }

        const closes = state.candles.map(c => c.close);
        const ema9 = Indicators.ema(closes, 9);
        const ema21 = Indicators.ema(closes, 21);
        const rsi = Indicators.rsi(closes, 14);
        const macd = Indicators.macd(closes);
        const sr = Indicators.supportResistance(state.candles, 20);
        const pattern = Indicators.detectPatterns(state.candles);
        const atr = Indicators.atr(state.candles, 14);

        const latestIdx = closes.length - 1;
        const currentPrice = closes[latestIdx];
        const currentEma9 = ema9[latestIdx];
        const currentEma21 = ema21[latestIdx];
        const currentRsi = rsi[latestIdx];
        const currentMacd = macd.macdLine[latestIdx];
        const currentSignal = macd.signalLine[latestIdx];
        const currentHist = macd.histogram[latestIdx];

        // --- Scoring (Confirmation-based, NOT probability) ---
        let bullishScore = 0;
        let bearishScore = 0;
        const reasons = [];

        // 1. EMA Trend
        if (currentEma9 > currentEma21) { bullishScore += 25; reasons.push("EMA9>EMA21"); }
        else if (currentEma9 < currentEma21) { bearishScore += 25; reasons.push("EMA9<EMA21"); }

        // 2. RSI Momentum
        if (currentRsi > 50 && currentRsi < 70) { bullishScore += 20; reasons.push("RSI Bullish Zone"); }
        else if (currentRsi < 50 && currentRsi > 30) { bearishScore += 20; reasons.push("RSI Bearish Zone"); }
        else if (currentRsi >= 70) { bearishScore += 10; reasons.push("RSI Overbought"); } // Potential reversal
        else if (currentRsi <= 30) { bullishScore += 10; reasons.push("RSI Oversold"); }

        // 3. MACD
        if (currentMacd > currentSignal && currentHist > 0) { bullishScore += 20; reasons.push("MACD Bullish Cross"); }
        else if (currentMacd < currentSignal && currentHist < 0) { bearishScore += 20; reasons.push("MACD Bearish Cross"); }

        // 4. Candlestick Pattern
        if (pattern.bullish) { bullishScore += 15; reasons.push(pattern.name); }
        if (pattern.bearish) { bearishScore += 15; reasons.push(pattern.name); }

        // 5. Support/Resistance Proximity (Simple)
        if (sr.support && sr.resistance) {
            const range = sr.resistance - sr.support;
            if (range > 0) {
                if (currentPrice > sr.resistance - range * 0.1) { bearishScore += 10; reasons.push("Near Resistance"); }
                if (currentPrice < sr.support + range * 0.1) { bullishScore += 10; reasons.push("Near Support"); }
            }
        }

        // --- Multi-Timeframe Confirmation (Requires at least 50 candles for higher TF proxy) ---
        let htfConfirmation = "NEUTRAL";
        if (state.candles.length >= 50) {
            const htfCloses = state.candles.map(c => c.close);
            const htfEma9 = Indicators.ema(htfCloses, 9);
            const htfEma21 = Indicators.ema(htfCloses, 21);
            const htfIdx = htfCloses.length - 1;
            if (htfEma9[htfIdx] > htfEma21[htfIdx]) { htfConfirmation = "BULLISH"; bullishScore += 15; reasons.push("HTF Bullish"); }
            else if (htfEma9[htfIdx] < htfEma21[htfIdx]) { htfConfirmation = "BEARISH"; bearishScore += 15; reasons.push("HTF Bearish"); }
        }

        // --- Final Signal Determination ---
        const THRESHOLD = 65; // Requires strong confluence
        let signal = "WAIT";
        let strength = 0;
        let primaryReason = reasons.join(", ");

        if (bullishScore >= THRESHOLD && bullishScore > bearishScore * 1.5) {
            signal = "UP";
            strength = Math.min(100, bullishScore);
        } else if (bearishScore >= THRESHOLD && bearishScore > bullishScore * 1.5) {
            signal = "DOWN";
            strength = Math.min(100, bearishScore);
        } else {
            signal = "WAIT";
            strength = Math.max(bullishScore, bearishScore);
            primaryReason = "Conflicting or weak signals. Score: B" + bullishScore + " / S" + bearishScore;
        }

        return {
            signal, strength, reason: primaryReason,
            details: { ema9: currentEma9, ema21: currentEma21, rsi: currentRsi, macdHist: currentHist, pattern: pattern.name, atr, htfConfirmation }
        };
    }

    // --- 6. UI GENERATION ---
    function buildUI() {
        const root = document.createElement("div");
        root.id = CONFIG.ROOT_ID;
        root.innerHTML = `
            <style>
                #${CONFIG.ROOT_ID} {
                    position: fixed; bottom: 20px; right: 20px; z-index: 2147483647;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                    color: ${CONFIG.COLORS.text}; user-select: none; -webkit-user-select: none;
                    touch-action: manipulation;
                }
                #${CONFIG.ROOT_ID} * { box-sizing: border-box; }
                .nova-orb {
                    width: 60px; height: 60px; border-radius: 50%;
                    background: radial-gradient(circle at 30% 30%, ${CONFIG.COLORS.accent}, #004488);
                    box-shadow: 0 0 20px ${CONFIG.COLORS.accentGlow}, 0 0 40px rgba(0,0,0,0.5);
                    cursor: pointer; display: flex; align-items: center; justify-content: center;
                    font-weight: bold; font-size: 11px; color: #fff; text-shadow: 0 0 5px #000;
                    transition: transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
                    border: 2px solid rgba(255,255,255,0.2);
                    animation: nova-pulse 3s infinite ease-in-out;
                }
                .nova-orb:hover { transform: scale(1.1); }
                @keyframes nova-pulse { 0%, 100% { box-shadow: 0 0 20px ${CONFIG.COLORS.accentGlow}; } 50% { box-shadow: 0 0 40px ${CONFIG.COLORS.accentGlow}, 0 0 60px ${CONFIG.COLORS.accentGlow}; } }

                .nova-dashboard {
                    position: absolute; bottom: 70px; right: 0;
                    width: min(420px, calc(100vw - 30px));
                    height: min(650px, calc(100vh - 100px));
                    background: ${CONFIG.COLORS.bg};
                    backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
                    border-radius: 16px; border: 1px solid rgba(0, 212, 255, 0.2);
                    box-shadow: 0 10px 40px rgba(0,0,0,0.8), 0 0 30px ${CONFIG.COLORS.accentGlow};
                    display: none; flex-direction: column; overflow: hidden;
                    opacity: 0; transform: translateY(20px) scale(0.95);
                    transition: opacity 0.3s ease, transform 0.3s ease;
                }
                .nova-dashboard.open { display: flex; opacity: 1; transform: translateY(0) scale(1); }

                .nova-header {
                    padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,0.05);
                    display: flex; justify-content: space-between; align-items: center;
                    background: rgba(0,0,0,0.3); flex-shrink: 0;
                }
                .nova-title { font-weight: 700; font-size: 14px; letter-spacing: 1px; color: ${CONFIG.COLORS.accent}; text-transform: uppercase; }
                .nova-close { background: none; border: none; color: ${CONFIG.COLORS.textMuted}; font-size: 20px; cursor: pointer; padding: 0 5px; }
                .nova-close:hover { color: ${CONFIG.COLORS.down}; }

                .nova-content { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }

                .nova-panel {
                    background: ${CONFIG.COLORS.panel}; border: 1px solid rgba(255,255,255,0.05);
                    border-radius: 10px; padding: 10px;
                }
                .nova-label { font-size: 10px; color: ${CONFIG.COLORS.textMuted}; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; }
                .nova-value { font-size: 13px; font-weight: 600; }

                .nova-signal-box { text-align: center; padding: 15px; border-radius: 10px; font-weight: 800; font-size: 22px; letter-spacing: 2px; transition: all 0.3s; }
                .nova-signal-box.UP { color: ${CONFIG.COLORS.up}; text-shadow: 0 0 15px ${CONFIG.COLORS.up}; border: 1px solid ${CONFIG.COLORS.up}; }
                .nova-signal-box.DOWN { color: ${CONFIG.COLORS.down}; text-shadow: 0 0 15px ${CONFIG.COLORS.down}; border: 1px solid ${CONFIG.COLORS.down}; }
                .nova-signal-box.WAIT { color: ${CONFIG.COLORS.wait}; text-shadow: 0 0 15px ${CONFIG.COLORS.wait}; border: 1px solid ${CONFIG.COLORS.wait}; }

                .nova-row { display: flex; gap: 8px; }
                .nova-col { flex: 1; }
                .nova-select, .nova-input {
                    width: 100%; background: rgba(0,0,0,0.5); border: 1px solid rgba(255,255,255,0.1);
                    color: ${CONFIG.COLORS.text}; padding: 6px 8px; border-radius: 6px; font-size: 12px; outline: none;
                }
                .nova-select:focus, .nova-input:focus { border-color: ${CONFIG.COLORS.accent}; }

                .nova-btn {
                    background: linear-gradient(135deg, #004488, ${CONFIG.COLORS.accent});
                    border: none; color: #fff; padding: 8px 12px; border-radius: 6px;
                    font-weight: 600; font-size: 12px; cursor: pointer; transition: opacity 0.2s;
                }
                .nova-btn:hover { opacity: 0.9; }
                .nova-btn:disabled { opacity: 0.4; cursor: not-allowed; }
                .nova-btn.stop { background: linear-gradient(135deg, #660000, ${CONFIG.COLORS.down}); }

                .nova-stat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; font-size: 11px; }
                .nova-stat-item { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px solid rgba(255,255,255,0.03); }

                .nova-chart-container { height: 100px; position: relative; background: rgba(0,0,0,0.3); border-radius: 6px; overflow: hidden; }
                .nova-chart-canvas { width: 100%; height: 100%; }

                .nova-data-alert {
                    background: rgba(255, 171, 64, 0.1); border: 1px solid ${CONFIG.COLORS.wait};
                    color: ${CONFIG.COLORS.wait}; padding: 8px; border-radius: 6px; font-size: 11px;
                    text-align: center; margin-bottom: 5px;
                }
                .nova-history-log { max-height: 80px; overflow-y: auto; font-size: 10px; }
                .nova-history-item { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px solid rgba(255,255,255,0.03); }
                .nova-history-item .up { color: ${CONFIG.COLORS.up}; }
                .nova-history-item .down { color: ${CONFIG.COLORS.down}; }
                .nova-history-item .wait { color: ${CONFIG.COLORS.wait}; }
            </style>

            <div class="nova-orb" id="novaOrb">NOVA</div>

            <div class="nova-dashboard" id="novaDashboard">
                <div class="nova-header">
                    <span class="nova-title">NOVA AI <span style="font-weight:400;font-size:10px;color:${CONFIG.COLORS.textMuted}">DEMO</span></span>
                    <button class="nova-close" id="novaCloseBtn">×</button>
                </div>
                <div class="nova-content">

                    <!-- Data Status -->
                    <div id="novaDataAlert" class="nova-data-alert">NO VERIFIED DATA – WAITING FOR CANDLES</div>

                    <!-- Signal Display -->
                    <div class="nova-signal-box WAIT" id="novaSignalBox">WAIT</div>
                    <div style="font-size:10px;color:${CONFIG.COLORS.textMuted};text-align:center;" id="novaSignalReason">Awaiting sufficient verified candles...</div>

                    <!-- Chart -->
                    <div class="nova-chart-container">
                        <canvas class="nova-chart-canvas" id="novaChartCanvas"></canvas>
                    </div>

                    <!-- Controls -->
                    <div class="nova-row">
                        <div class="nova-col">
                            <div class="nova-label">Symbol</div>
                            <input type="text" class="nova-input" id="novaSymbol" value="${state.symbol}">
                        </div>
                        <div class="nova-col">
                            <div class="nova-label">TF (sec)</div>
                            <select class="nova-select" id="novaTimeframe">
                                <option value="5">5s</option><option value="15">15s</option><option value="30">30s</option>
                                <option value="60" selected>1m</option><option value="300">5m</option><option value="900">15m</option>
                            </select>
                        </div>
                    </div>

                    <div class="nova-row">
                        <div class="nova-col">
                            <div class="nova-label">Expiry (sec)</div>
                            <input type="number" class="nova-input" id="novaExpiry" value="${state.expiry}" min="1" max="300">
                        </div>
                        <div class="nova-col">
                            <div class="nova-label">Amount ($)</div>
                            <input type="number" class="nova-input" id="novaAmount" value="${state.amount}" min="1" max="1000">
                        </div>
                    </div>

                    <!-- Data Entry -->
                    <div class="nova-panel">
                        <div class="nova-label">Manual OHLC Entry (Fallback)</div>
                        <div class="nova-row" style="margin-bottom:4px;">
                            <input type="number" class="nova-input" id="novaOpen" placeholder="Open" step="any" style="font-size:11px;">
                            <input type="number" class="nova-input" id="novaHigh" placeholder="High" step="any" style="font-size:11px;">
                        </div>
                        <div class="nova-row" style="margin-bottom:4px;">
                            <input type="number" class="nova-input" id="novaLow" placeholder="Low" step="any" style="font-size:11px;">
                            <input type="number" class="nova-input" id="novaClose" placeholder="Close" step="any" style="font-size:11px;">
                        </div>
                        <button class="nova-btn" id="novaAddCandleBtn" style="width:100%;">Add Candle</button>
                        <button class="nova-btn" id="novaClearDataBtn" style="width:100%;margin-top:4px;background:rgba(255,255,255,0.05);color:${CONFIG.COLORS.textMuted};font-size:10px;">Clear All Data</button>
                    </div>

                    <!-- Auto Trade (Signal Only) -->
                    <div class="nova-panel" style="display:flex;align-items:center;justify-content:space-between;">
                        <div>
                            <div class="nova-label">Auto-Signal Mode</div>
                            <div style="font-size:10px;color:${CONFIG.COLORS.textMuted};">Alerts only. No orders placed.</div>
                        </div>
                        <label style="position:relative;display:inline-block;width:36px;height:20px;">
                            <input type="checkbox" id="novaAutoTradeToggle" style="opacity:0;width:0;height:0;">
                            <span style="position:absolute;cursor:pointer;top:0;left:0;right:0;bottom:0;background:#333;border-radius:20px;transition:0.3s;" id="novaToggleTrack"></span>
                        </label>
                    </div>

                    <!-- Stats -->
                    <div class="nova-panel">
                        <div class="nova-label">Demo Session Stats</div>
                        <div class="nova-stat-grid">
                            <div class="nova-stat-item"><span>Wins</span><span id="novaStatWins">0</span></div>
                            <div class="nova-stat-item"><span>Losses</span><span id="novaStatLosses">0</span></div>
                            <div class="nova-stat-item"><span>P&L</span><span id="novaStatPnl">$0.00</span></div>
                            <div class="nova-stat-item"><span>Streak</span><span id="novaStatStreak">0</span></div>
                        </div>
                    </div>

                    <!-- Trade History -->
                    <div class="nova-panel">
                        <div class="nova-label">Signal History</div>
                        <div class="nova-history-log" id="novaHistoryLog">
                            <div style="color:${CONFIG.COLORS.textMuted};font-size:10px;text-align:center;padding:10px;">No signals yet.</div>
                        </div>
                    </div>

                    <!-- Emergency Stop -->
                    <button class="nova-btn stop" id="novaEmergencyStopBtn" style="width:100%;">EMERGENCY STOP & REMOVE</button>
                    <div style="font-size:9px;color:${CONFIG.COLORS.textMuted};text-align:center;padding-bottom:5px;">
                        v${CONFIG.VERSION} | DEMO ANALYSIS ONLY. NO REAL TRADES.
                    </div>

                </div>
            </div>
        `;
        document.body.appendChild(root);
        return root;
    }

    // --- 7. CHART RENDERING (Canvas) ---
    function drawChart() {
        const canvas = document.getElementById("novaChartCanvas");
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * 2; // Retina
        canvas.height = rect.height * 2;
        ctx.scale(2, 2);
        const w = rect.width, h = rect.height;
        ctx.clearRect(0, 0, w, h);

        if (state.candles.length < 2) {
            ctx.fillStyle = CONFIG.COLORS.textMuted;
            ctx.font = "12px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("NO VERIFIED CANDLES", w / 2, h / 2);
            return;
        }

        const visible = state.candles.slice(-50);
        const highs = visible.map(c => c.high);
        const lows = visible.map(c => c.low);
        const max = Math.max(...highs);
        const min = Math.min(...lows);
        const range = max - min || 1;
        const padding = 5;
        const chartH = h - padding * 2;

        const candleW = (w - padding * 2) / visible.length;
        visible.forEach((c, i) => {
            const x = padding + i * candleW + candleW / 2;
            const yHigh = padding + chartH - ((c.high - min) / range) * chartH;
            const yLow = padding + chartH - ((c.low - min) / range) * chartH;
            const yOpen = padding + chartH - ((c.open - min) / range) * chartH;
            const yClose = padding + chartH - ((c.close - min) / range) * chartH;
            const color = c.close >= c.open ? CONFIG.COLORS.up : CONFIG.COLORS.down;

            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x, yHigh); ctx.lineTo(x, yLow); ctx.stroke();

            const bodyW = Math.max(2, candleW * 0.6);
            ctx.fillStyle = color;
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(1, Math.abs(yOpen - yClose));
            ctx.fillRect(x - bodyW / 2, bodyTop, bodyW, bodyH);
        });
    }

    // --- 8. CORE LOGIC & EVENT HANDLERS ---
    let cleanupHandlers = [];

    function addCandle() {
        const open = parseFloat($("#novaOpen")?.value);
        const high = parseFloat($("#novaHigh")?.value);
        const low = parseFloat($("#novaLow")?.value);
        const close = parseFloat($("#novaClose")?.value);

        if ([open, high, low, close].some(v => isNaN(v))) {
            alert("NOVA: Please enter valid numbers for Open, High, Low, Close.");
            return;
        }
        if (high < Math.max(open, close) || low > Math.min(open, close)) {
            alert("NOVA: High must be >= max(Open,Close) and Low <= min(Open,Close).");
            return;
        }

        state.candles.push({ time: Date.now(), open, high, low, close });
        state.dataSource = "MANUAL";
        state.lastPrice = close;

        // Clear inputs
        ["novaOpen", "novaHigh", "novaLow", "novaClose"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });

        updateAnalysis();
        drawChart();
        updateUI();
    }

    function updateAnalysis() {
        if (state.candles.length < 30) {
            state.lastSignal = "WAIT";
            state.signalStrength = 0;
            state.analysisStatus = "INSUFFICIENT_VERIFIED_DATA";
            const alertEl = document.getElementById("novaDataAlert");
            if (alertEl) alertEl.textContent = `NO VERIFIED DATA – NEED ${30 - state.candles.length} MORE CANDLES`;
            return;
        }
        const result = analyzeMarket();
        state.lastSignal = result.signal;
        state.signalStrength = result.strength;
        state.indicators = result.details;
        state.analysisStatus = result.signal === "WAIT" ? "WAITING" : "CONFIRMED";

        const alertEl = document.getElementById("novaDataAlert");
        if (alertEl) {
            alertEl.textContent = `DATA SOURCE: MANUAL | ${state.candles.length} CANDLES`;
            alertEl.style.background = "rgba(0, 212, 255, 0.1)";
            alertEl.style.borderColor = CONFIG.COLORS.accent;
            alertEl.style.color = CONFIG.COLORS.accent;
        }

        // Log signal change (prevent spam)
        const lastLogged = state.tradeHistory[0];
        if (!lastLogged || lastLogged.signal !== result.signal) {
            if (result.signal !== "WAIT") {
                state.tradeHistory.unshift({
                    time: Date.now(),
                    signal: result.signal,
                    price: state.lastPrice,
                    strength: result.strength,
                    reason: result.reason
                });
                if (state.tradeHistory.length > 20) state.tradeHistory.pop();
            }
        }
    }

    function updateUI() {
        const signalBox = $("#novaSignalBox");
        if (signalBox) {
            signalBox.textContent = state.lastSignal;
            signalBox.className = "nova-signal-box " + state.lastSignal;
        }
        const reasonEl = $("#novaSignalReason");
        if (reasonEl) reasonEl.textContent = state.analysisStatus === "INSUFFICIENT_VERIFIED_DATA" ? "Awaiting more candles..." : (state.indicators.pattern || "");

        // Stats
        $("#novaStatWins").textContent = state.sessionStats.wins;
        $("#novaStatLosses").textContent = state.sessionStats.losses;
        $("#novaStatPnl").textContent = "$" + state.sessionStats.totalPnl.toFixed(2);
        $("#novaStatStreak").textContent = state.sessionStats.consecutiveLosses;

        // History
        const log = $("#novaHistoryLog");
        if (log) {
            if (state.tradeHistory.length === 0) {
                log.innerHTML = `<div style="color:${CONFIG.COLORS.textMuted};font-size:10px;text-align:center;padding:10px;">No signals yet.</div>`;
            } else {
                log.innerHTML = state.tradeHistory.map(h => `
                    <div class="nova-history-item">
                        <span class="${h.signal.toLowerCase()}">${h.signal}</span>
                        <span>${fmtNum(h.price)}</span>
                        <span style="color:${CONFIG.COLORS.textMuted}">${formatTime(h.time)}</span>
                    </div>
                `).join("");
            }
        }

        // Toggle track
        const track = $("#novaToggleTrack");
        if (track) track.style.background = state.autoTrade ? CONFIG.COLORS.accent : "#333";
    }

    // --- 9. INITIALIZATION ---
    function init() {
        const root = buildUI();
        const orb = $("#novaOrb");
        const dash = $("#novaDashboard");
        const closeBtn = $("#novaCloseBtn");

        // Orb toggle
        orb.addEventListener("click", () => {
            state.isOpen = !state.isOpen;
            dash.classList.toggle("open", state.isOpen);
            if (state.isOpen) setTimeout(drawChart, 100);
        });

        closeBtn.addEventListener("click", () => {
            state.isOpen = false;
            dash.classList.remove("open");
        });

        // Add Candle
        $("#novaAddCandleBtn").addEventListener("click", addCandle);

        // Clear Data
        $("#novaClearDataBtn").addEventListener("click", () => {
            if (confirm("Clear all manually entered candle data?")) {
                state.candles = [];
                state.tradeHistory = [];
                state.lastSignal = "WAIT";
                state.dataSource = "NONE";
                state.sessionStats = { wins: 0, losses: 0, totalPnl: 0, consecutiveLosses: 0, sessionStart: Date.now() };
                const alertEl = $("#novaDataAlert");
                if (alertEl) {
                    alertEl.textContent = "NO VERIFIED DATA – WAITING FOR CANDLES";
                    alertEl.style.background = "rgba(255, 171, 64, 0.1)";
                    alertEl.style.borderColor = CONFIG.COLORS.wait;
                    alertEl.style.color = CONFIG.COLORS.wait;
                }
                updateUI();
                drawChart();
            }
        });

        // Auto Trade Toggle (Signal only, no orders)
        $("#novaAutoTradeToggle").addEventListener("change", (e) => {
            state.autoTrade = e.target.checked;
            updateUI();
            if (state.autoTrade) {
                alert("NOVA: Auto-Signal Mode is now ON. This will NOT place real orders. It only monitors and displays signals.");
            }
        });

        // Timeframe change
        $("#novaTimeframe").addEventListener("change", (e) => {
            state.timeframe = parseInt(e.target.value, 10);
        });

        // Symbol change
        $("#novaSymbol").addEventListener("input", (e) => {
            state.symbol = e.target.value.trim() || "UNKNOWN";
        });

        // Expiry / Amount
        $("#novaExpiry").addEventListener("input", (e) => { state.expiry = parseInt(e.target.value, 10) || 5; });
        $("#novaAmount").addEventListener("input", (e) => { state.amount = parseFloat(e.target.value) || 10; });

        // Emergency Stop
        $("#novaEmergencyStopBtn").addEventListener("click", () => {
            state.emergencyStop = true;
            state.autoTrade = false;
            const toggle = $("#novaAutoTradeToggle");
            if (toggle) toggle.checked = false;
            updateUI();
            // Remove everything
            cleanup();
            if (root) root.remove();
        });

        // Resize chart
        const resizeObserver = new ResizeObserver(() => { if (state.isOpen) drawChart(); });
        resizeObserver.observe(dash);

        // Cleanup registration
        cleanupHandlers.push(() => { resizeObserver.disconnect(); });

        // Initial draw
        setTimeout(drawChart, 200);
        updateUI();

        // Expose cleanup
        root._novaCleanup = cleanup;
    }

    function cleanup() {
        state.emergencyStop = true;
        state.autoTrade = false;
        state.timers.forEach(t => clearInterval(t));
        state.timers = [];
        cleanupHandlers.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
        cleanupHandlers = [];
    }

    // --- 10. BOOTSTRAP ---
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

})();