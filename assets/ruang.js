/* ============================================================
   RUANG — High-density control panel logic
   Matches new compact HTML structure
   ============================================================ */

(function () {
    'use strict';

    /* ---- Shared state keys ---- */
    const STATE_KEY = 'ses-state-v2';
    const RUANG_KEY = 'ses-ruang-v1';
    const TICK_MS = 2000;
    const MAX_POINTS = 60; // 2 minutes @ 2s

    /* ---- Simulator constants ---- */
    const BASE_TEMP = 28.5;
    const TEMP_AMPL = 1.8;
    const BASE_HUM = 62;
    const HUM_AMPL = 6;
    const NOISE_T = 0.35;
    const NOISE_H = 1.2;

    const MIN_TEMP = 20, MAX_TEMP = 35;
    const MIN_HUM = 30, MAX_HUM = 95;

    /* ---- Power model (Watts) ---- */
    const P_LAMP_MAX = 12; // 12W at 100%
    const P_FAN = [0, 8, 12, 18]; // off, low, med, high

    /* ---- State ---- */
    let state = {
        tmax: 30, hmax: 70,
        lamp: 0, fan: 0, auto: 1,
        bright: 80, fanSpeed: 2, scene: 'santai',
        energyWh: 0,
        tLm: 27.8, tDht: 28.1, hum: 64
    };
    let ruang = { bright: 80, speed: 2, scene: 'santai' };
    let history = { temp: [], hum: [], time: [] };
    let logs = [];
    let tick = 0;
    let startTs = Date.now();

    /* ---- DOM cache ---- */
    const $ = (id) => document.getElementById(id);
    const $$ = (sel) => Array.from(document.querySelectorAll(sel));
    const els = {};

    function cacheElements() {
        // Top bar
        els.modePill = $('mode-pill');
        els.stTemp = $('st-temp');
        els.stHum = $('st-hum');
        els.stFeel = $('st-feel');
        els.stPower = $('st-power');
        els.today = $('today');

        // Gauges
        els.gtVal = $('gt-val'); els.gtLm = $('gt-lm'); els.gtDht = $('gt-dht');
        els.ghVal = $('gh-val'); els.ghFeel = $('gh-feel'); els.ghThr = $('gh-thr');
        els.gthrVal = $('gthr-val'); els.gthrMode = $('gthr-mode');
        els.gaugeTempArc = $('gauge-temp-arc');
        els.gaugeHumArc = $('gauge-hum-arc');
        els.gaugeThrArc = $('gauge-thr-arc');
        els.gaugeTempNeedle = $('gauge-temp-needle');
        els.gaugeHumNeedle = $('gauge-hum-needle');
        els.gaugeThrNeedle = $('gauge-thr-needle');
        els.gaugeTempTicks = $('gauge-temp-ticks');
        els.gaugeHumTicks = $('gauge-hum-ticks');
        els.gaugeThrTicks = $('gauge-thr-ticks');

        // Lamp
        els.lampInd = $('lamp-ind');
        els.lampStateTxt = $('lamp-state-txt');
        els.knobVal = $('knob-val');
        els.knobArc = $('knob-arc');
        els.lampPct = $('lamp-pct');
        els.lampWatt = $('lamp-watt');
        els.lampScene = $('lamp-scene');
        els.lampSlider = $('lamp-slider');
        els.lampToggle = $('lamp-toggle');
        els.lampPresets = $$('lamp-presets .btn[data-scene]');

        // Fan
        els.fanInd = $('fan-ind');
        els.fanStateTxt = $('fan-state-txt');
        els.fanVisual = $('fan-visual');
        els.fanBlades = $('fan-visual')?.querySelector('.fan-blades');
        els.fanPct = $('fan-pct');
        els.fanWatt = $('fan-watt');
        els.fanStatus = $('fan-status');
        els.fanSpeeds = $$('fan-speeds .btn[data-speed]');
        els.fanToggle = $('fan-toggle');

        // Auto
        els.autoInd = $('auto-ind');
        els.autoStateTxt = $('auto-state-txt');
        els.autoSegs = $$('.seg-btn[data-mode]');
        els.autoTmax = $('auto-tmax');
        els.autoHmax = $('auto-hmax');
        els.autoTmaxIn = $('auto-tmax-in');
        els.autoHmaxIn = $('auto-hmax-in');

        // Chart
        els.chartCanvas = $('chart');
        els.chMin = $('ch-min');
        els.chMax = $('ch-max');
        els.chAvg = $('ch-avg');

        // Log
        els.logList = $('log-list');

        // Sensor table
        els.sLm = $('s-lm');
        els.sLmChip = $('s-lm-chip');
        els.sLmDiff = $('s-lm-diff');
        els.sDht = $('s-dht');
        els.sDhtHum = $('s-dht-hum');
        els.sDhtChip = $('s-dht-chip');
        els.sparkLm = $('spark-lm');
        els.sparkDht = $('spark-dht');
        els.sparkHum = $('spark-hum');

        // Energy
        els.eWh = $('e-wh');
        els.eLamp = $('e-lamp');
        els.eFan = $('e-fan');
        els.energyChart = $('energy-chart');
    }

    /* ---- Persistence ---- */
    function load() {
        try {
            const s = JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
            const r = JSON.parse(localStorage.getItem(RUANG_KEY) || '{}');
            state = { ...state, ...s };
            ruang = { ...ruang, ...r };
        } catch (e) {}
        // Sync ruang to state
        state.lamp = ruang.bright > 0 ? 1 : 0;
        state.bright = ruang.bright;
        state.fanSpeed = ruang.speed;
        state.fan = ruang.speed > 0 ? 1 : 0;
        state.scene = ruang.scene;
    }

    function save() {
        localStorage.setItem(STATE_KEY, JSON.stringify(state));
        localStorage.setItem(RUANG_KEY, JSON.stringify(ruang));
    }

    /* ---- Gauge rendering ---- */
    const GAUGE_R = 80;
    const GAUGE_CX = 100, GAUGE_CY = 100;
    const GAUGE_START = -Math.PI/2; // -90°
    const GAUGE_SWEEP = Math.PI; // 180°
    const TOTAL_LEN = Math.PI * GAUGE_R; // half circumference

    function buildTicks(el, min, max, step, majorStep, labelFn) {
        if (!el) return;
        el.innerHTML = '';
        for (let v = min; v <= max + 1e-9; v += step) {
            const pct = (v - min) / (max - min);
            const ang = GAUGE_START + GAUGE_SWEEP * pct;
            const isMajor = Math.abs((v - min) % majorStep) < 1e-9;
            const r1 = isMajor ? 66 : 70;
            const r2 = 80;
            const x1 = GAUGE_CX + r1 * Math.cos(ang);
            const y1 = GAUGE_CY + r1 * Math.sin(ang);
            const x2 = GAUGE_CX + r2 * Math.cos(ang);
            const y2 = GAUGE_CY + r2 * Math.sin(ang);
            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('x1', x1.toFixed(2));
            line.setAttribute('y1', y1.toFixed(2));
            line.setAttribute('x2', x2.toFixed(2));
            line.setAttribute('y2', y2.toFixed(2));
            line.setAttribute('class', isMajor ? 'major' : '');
            el.appendChild(line);
            if (isMajor && labelFn) {
                const lx = GAUGE_CX + 54 * Math.cos(ang);
                const ly = GAUGE_CY + 54 * Math.sin(ang) + 4;
                const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                txt.setAttribute('x', lx.toFixed(2));
                txt.setAttribute('y', ly.toFixed(2));
                txt.setAttribute('text-anchor', 'middle');
                txt.setAttribute('dominant-baseline', 'middle');
                txt.setAttribute('font-size', '9');
                txt.setAttribute('fill', '#8a8f9b');
                txt.setAttribute('font-family', 'JetBrains Mono, monospace');
                txt.textContent = labelFn(v);
                el.appendChild(txt);
            }
        }
    }

    function setArc(arcEl, pct) {
        if (!arcEl) return;
        pct = Math.max(0, Math.min(1, pct));
        const len = TOTAL_LEN * pct;
        arcEl.setAttribute('stroke-dasharray', len.toFixed(2) + ', ' + TOTAL_LEN.toFixed(2));
    }

    function setNeedle(needleEl, pct) {
        if (!needleEl) return;
        const ang = GAUGE_START + GAUGE_SWEEP * pct;
        const deg = (ang * 180 / Math.PI).toFixed(2);
        needleEl.setAttribute('transform', `translate(${GAUGE_CX},${GAUGE_CY}) rotate(${deg})`);
    }

    function initGauges() {
        buildTicks(els.gaugeTempTicks, MIN_TEMP, MAX_TEMP, 1, 5, v => v % 5 === 0 ? v : '');
        buildTicks(els.gaugeHumTicks, MIN_HUM, MAX_HUM, 5, 10, v => v % 10 === 0 ? v : '');
        buildTicks(els.gaugeThrTicks, MIN_TEMP, MAX_TEMP, 1, 5, v => v % 5 === 0 ? v : '');
    }

    /* ---- Simulator ---- */
    function step() {
        tick++;
        const phase = tick * 0.11;
        const noiseT = (Math.random() - 0.5) * 2 * NOISE_T;
        const noiseH = (Math.random() - 0.5) * 2 * NOISE_H;

        state.tLm = BASE_TEMP + TEMP_AMPL * Math.sin(phase) + noiseT;
        state.tDht = BASE_TEMP + TEMP_AMPL * Math.sin(phase + 0.15) + noiseT;
        state.hum = Math.max(MIN_HUM, Math.min(MAX_HUM, BASE_HUM + HUM_AMPL * Math.sin(phase * 0.7) + noiseH));

        // Auto logic
        const avgTemp = (state.tLm + state.tDht) / 2;
        if (state.auto) {
            if (!state.fan && avgTemp >= state.tmax) { state.fan = 1; ruang.speed = 2; logAuto('fan', `Kipas nyala otomatis (${avgTemp.toFixed(1)}°C ≥ ${state.tmax}°C)`); }
            else if (state.fan && avgTemp <= state.tmax - 0.3) { state.fan = 0; ruang.speed = 0; logAuto('fan', `Kipas mati otomatis (${avgTemp.toFixed(1)}°C ≤ ${state.tmax - 0.3}°C)`); }
            if (!state.lamp && state.hum >= state.hmax) { state.lamp = 1; ruang.bright = 60; ruang.scene = 'santai'; logAuto('lamp', `Lampu nyala otomatis (RH ${state.hum.toFixed(0)}% ≥ ${state.hmax}%)`); }
            else if (state.lamp && state.hum <= state.hmax - 2) { state.lamp = 0; ruang.bright = 0; logAuto('lamp', `Lampu mati otomatis (RH ${state.hum.toFixed(0)}% ≤ ${state.hmax - 2}%)`); }
        }

        // Energy accumulation (Wh per tick)
        const pLamp = state.lamp ? (P_LAMP_MAX * ruang.bright / 100) : 0;
        const pFan = state.fan ? P_FAN[ruang.speed] : 0;
        state.energyWh += (pLamp + pFan) * (TICK_MS / 3600000);

        // History
        history.temp.push(avgTemp);
        history.hum.push(state.hum);
        history.time.push(Date.now());
        if (history.temp.length > MAX_POINTS) { history.temp.shift(); history.hum.shift(); history.time.shift(); }

        save();
    }

    /* ---- Render ---- */
    function render() {
        const avgTemp = (state.tLm + state.tDht) / 2;
        const feel = avgTemp + 0.33 * state.hum - 4; // simplified heat index

        // Top bar
        els.stTemp.textContent = avgTemp.toFixed(1);
        els.stHum.textContent = Math.round(state.hum);
        els.stFeel.textContent = Math.round(feel);
        const pLamp = state.lamp ? (P_LAMP_MAX * ruang.bright / 100) : 0;
        const pFan = state.fan ? P_FAN[ruang.speed] : 0;
        els.stPower.textContent = Math.round(pLamp + pFan);

        // Gauges
        const tPct = (avgTemp - MIN_TEMP) / (MAX_TEMP - MIN_TEMP);
        const hPct = (state.hum - MIN_HUM) / (MAX_HUM - MIN_HUM);
        const thrPct = (state.tmax - MIN_TEMP) / (MAX_TEMP - MIN_TEMP);
        setArc(els.gaugeTempArc, tPct); setNeedle(els.gaugeTempNeedle, tPct);
        setArc(els.gaugeHumArc, hPct); setNeedle(els.gaugeHumNeedle, hPct);
        setArc(els.gaugeThrArc, thrPct); setNeedle(els.gaugeThrNeedle, thrPct);

        els.gtVal.textContent = avgTemp.toFixed(1);
        els.gtLm.textContent = state.tLm.toFixed(1);
        els.gtDht.textContent = state.tDht.toFixed(1);
        els.ghVal.textContent = Math.round(state.hum);
        els.ghFeel.textContent = Math.round(feel);
        els.ghThr.textContent = state.hmax;
        els.gthrVal.textContent = state.tmax;
        els.gthrMode.textContent = state.auto ? 'AUTO' : (state.fan || state.lamp ? 'MANUAL' : 'OFF');

        // Lamp
        const lampOn = state.lamp && ruang.bright > 0;
        els.lampInd.classList.toggle('on', lampOn);
        els.lampStateTxt.textContent = lampOn ? 'Menyala' : 'Mati';
        els.lampStateTxt.style.color = lampOn ? 'var(--on)' : 'var(--fg-1)';
        const knobPct = ruang.bright / 100;
        const knobOffset = 276 * (1 - knobPct) - 70; // 276 = 2π*44
        els.knobArc.style.strokeDashoffset = knobOffset.toFixed(1);
        els.knobVal.textContent = ruang.bright + '%';
        els.lampPct.textContent = ruang.bright + '%';
        els.lampWatt.textContent = Math.round(pLamp) + ' W';
        els.lampScene.textContent = ruang.scene.charAt(0).toUpperCase() + ruang.scene.slice(1);
        els.lampSlider.value = ruang.bright;
        // preset buttons
        els.lampPresets.forEach(b => {
            const active = b.dataset.scene === ruang.scene;
            b.setAttribute('aria-pressed', active);
            if (active) { b.style.background = 'linear-gradient(135deg, rgba(245,166,35,.2), rgba(255,90,43,.15))'; b.style.borderColor = 'var(--amber)'; b.style.color = 'var(--amber)'; }
            else { b.style.background = ''; b.style.borderColor = ''; b.style.color = ''; }
        });
        els.lampToggle.setAttribute('aria-pressed', state.lamp ? 'true' : 'false');
        els.lampToggle.textContent = state.lamp ? 'Matikan' : 'Hidupkan';

        // Fan
        const fanOn = state.fan;
        els.fanInd.classList.toggle('on', fanOn);
        els.fanStateTxt.textContent = fanOn ? 'Menyala' : 'Mati';
        els.fanStateTxt.style.color = fanOn ? 'var(--on)' : 'var(--fg-1)';
        if (els.fanBlades) els.fanBlades.classList.toggle('spinning', fanOn);
        els.fanPct.textContent = ruang.speed > 0 ? [0, 33, 66, 100][ruang.speed] + '%' : '0%';
        els.fanWatt.textContent = pFan + ' W';
        els.fanStatus.textContent = fanOn ? ['—', 'Lambat', 'Sedang', 'Cepat'][ruang.speed] : 'Mati';
        els.fanSpeeds.forEach(b => {
            const active = parseInt(b.dataset.speed) === ruang.speed;
            b.setAttribute('aria-pressed', active);
            if (active) { b.style.background = 'linear-gradient(135deg, rgba(245,166,35,.2), rgba(255,90,43,.15))'; b.style.borderColor = 'var(--amber)'; b.style.color = 'var(--amber)'; }
            else { b.style.background = ''; b.style.borderColor = ''; b.style.color = ''; }
        });
        els.fanToggle.setAttribute('aria-pressed', fanOn ? 'true' : 'false');
        els.fanToggle.textContent = fanOn ? 'OFF' : 'ON';

        // Auto
        els.autoInd.classList.toggle('on', state.auto);
        els.autoStateTxt.textContent = state.auto ? 'Aktif' : (state.fan || state.lamp ? 'Manual' : 'Mati');
        els.autoSegs.forEach(b => {
            const active = b.dataset.mode === (state.auto ? 'auto' : (state.fan || state.lamp ? 'manual' : 'off'));
            b.setAttribute('aria-pressed', active);
            if (active) { b.style.background = 'linear-gradient(135deg, var(--amber), var(--coral))'; b.style.borderColor = 'transparent'; b.style.color = '#141418'; b.style.boxShadow = '0 2px 8px rgba(245,166,35,.35)'; }
            else { b.style.background = ''; b.style.borderColor = ''; b.style.color = ''; b.style.boxShadow = ''; }
        });
        els.autoTmax.textContent = state.tmax;
        els.autoHmax.textContent = state.hmax;
        els.autoTmaxIn.value = state.tmax;
        els.autoHmaxIn.value = state.hmax;

        // Chart
        drawChart();
        if (history.temp.length) {
            els.chMin.textContent = Math.min(...history.temp).toFixed(1);
            els.chMax.textContent = Math.max(...history.temp).toFixed(1);
            els.chAvg.textContent = (history.temp.reduce((a,b)=>a+b,0)/history.temp.length).toFixed(1);
        } else { els.chMin.textContent = els.chMax.textContent = els.chAvg.textContent = '—'; }

        // Log
        renderLog();

        // Sensor table
        els.sLm.textContent = state.tLm.toFixed(1);
        els.sDht.textContent = state.tDht.toFixed(1);
        els.sDhtHum.textContent = Math.round(state.hum);
        const diff = state.tLm - state.tDht;
        els.sLmDiff.textContent = (diff >= 0 ? '+' : '') + diff.toFixed(1) + '°';
        els.sLmDiff.style.color = diff >= 0 ? 'var(--coral)' : 'var(--mint)';
        [els.sLmChip, els.sDhtChip].forEach(ch => { ch.textContent = 'normal'; ch.className = 'chip normal'; });

        // Sparks
        drawSpark(els.sparkLm, history.temp.slice(-60));
        drawSpark(els.sparkDht, history.temp.slice(-60));
        drawSpark(els.sparkHum, history.hum.slice(-60));

        // Energy
        els.eWh.textContent = state.energyWh.toFixed(2);
        els.eLamp.textContent = Math.round(pLamp) + ' W';
        els.eFan.textContent = Math.round(pFan) + ' W';
        drawEnergyChart();

        // Date/uptime
        els.today.textContent = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }

    /* ---- Chart drawing ---- */
    let chartCtx = null;
    function drawChart() {
        const cv = els.chartCanvas; if (!cv) return;
        const dpr = window.devicePixelRatio || 1;
        const w = cv.clientWidth, h = 160;
        if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
        const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        const n = history.temp.length; if (n < 2) return;
        const xStep = w / (MAX_POINTS - 1);
        const tMin = Math.min(...history.temp), tMax = Math.max(...history.temp);
        const tRange = Math.max(1, tMax - tMin);
        const hMin = Math.min(...history.hum), hMax = Math.max(...history.hum);
        const hRange = Math.max(1, hMax - hMin);

        // Grid
        ctx.strokeStyle = '#2a2f38'; ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const y = (h * i / 4) + 0.5;
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }

        // Threshold line
        const thrY = h - (state.tmax - tMin) / tRange * h;
        ctx.strokeStyle = 'rgba(245,166,35,.3)'; ctx.lineWidth = 1; ctx.setLineDash([4,4]);
        ctx.beginPath(); ctx.moveTo(0, thrY); ctx.lineTo(w, thrY); ctx.stroke(); ctx.setLineDash([]);

        // Humidity (background)
        ctx.strokeStyle = 'rgba(63,127,196,.5)'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        history.hum.forEach((v, i) => {
            const x = i * xStep;
            const y = h - (v - hMin) / hRange * h;
            i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Temperature (foreground)
        ctx.strokeStyle = '#f5a623'; ctx.lineWidth = 2;
        ctx.beginPath();
        history.temp.forEach((v, i) => {
            const x = i * xStep;
            const y = h - (v - tMin) / tRange * h;
            i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Current point
        const lastX = (n - 1) * xStep;
        const lastTY = h - (history.temp[n-1] - tMin) / tRange * h;
        ctx.fillStyle = '#f5a623'; ctx.beginPath(); ctx.arc(lastX, lastTY, 3.5, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(lastX, lastTY, 1.5, 0, Math.PI*2); ctx.fill();
    }

    function drawSpark(canvas, data) {
        if (!canvas || !data.length) return;
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth || 200, h = 30;
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
        const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);
        const min = Math.min(...data), max = Math.max(...data), range = Math.max(1, max - min);
        const xStep = w / (data.length - 1 || 1);
        ctx.strokeStyle = '#f5a623'; ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath();
        data.forEach((v, i) => {
            const x = i * xStep;
            const y = h - (v - min) / range * (h - 4) - 2;
            i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.stroke();
    }

    function drawEnergyChart() {
        const cv = els.energyChart; if (!cv) return;
        const dpr = window.devicePixelRatio || 1;
        const w = cv.clientWidth || 300, h = 60;
        if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
        const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        // Simple accumulating bars per minute (simulated)
        const bars = 30; const barW = w / bars;
        for (let i = 0; i < bars; i++) {
            const val = Math.random() * 20;
            const bh = (val / 20) * (h - 10);
            const x = i * barW + 1;
            ctx.fillStyle = i % 2 === 0 ? 'rgba(245,166,35,.6)' : 'rgba(63,127,196,.6)';
            ctx.fillRect(x, h - bh, barW - 2, bh);
        }
    }

    /* ---- Log ---- */
    function logAuto(type, msg) {
        logs.unshift({ time: Date.now(), type, msg });
        if (logs.length > 100) logs.pop();
    }

    function renderLog() {
        if (!els.logList) return;
        if (!logs.length) {
            els.logList.innerHTML = `
                <div class="log-empty">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>
                    <span>Belum ada aksi otomatis</span>
                </div>`;
            return;
        }
        els.logList.innerHTML = logs.map(l => {
            const tm = new Date(l.time);
            const hh = String(tm.getHours()).padStart(2, '0');
            const mm = String(tm.getMinutes()).padStart(2, '0');
            const ss = String(tm.getSeconds()).padStart(2, '0');
            return `<div class="log-item">
                <span class="log-time">${hh}:${mm}:${ss}</span>
                <span class="log-msg">${l.msg}</span>
                <span class="log-type ${l.type}">${l.type.toUpperCase()}</span>
            </div>`;
        }).join('');
    }

    /* ---- Event bindings ---- */
    function bind() {
        // Lamp slider
        els.lampSlider?.addEventListener('input', e => {
            ruang.bright = parseInt(e.target.value);
            if (ruang.bright > 0 && !state.lamp) { state.lamp = 1; }
            else if (ruang.bright === 0 && state.lamp) { state.lamp = 0; }
            save(); render();
        });
        // Lamp presets
        els.lampPresets?.forEach(b => b.addEventListener('click', () => {
            ruang.scene = b.dataset.scene;
            const presets = { santai: 40, fokus: 80, terang: 100 };
            ruang.bright = presets[ruang.scene] || 80;
            if (ruang.bright > 0) state.lamp = 1;
            els.lampSlider.value = ruang.bright;
            save(); render();
        }));
        // Lamp toggle
        els.lampToggle?.addEventListener('click', () => {
            state.lamp = state.lamp ? 0 : 1;
            if (!state.lamp) ruang.bright = 0;
            else if (ruang.bright === 0) ruang.bright = 80;
            els.lampSlider.value = ruang.bright;
            save(); render();
        });

        // Fan speeds
        els.fanSpeeds?.forEach(b => b.addEventListener('click', () => {
            ruang.speed = parseInt(b.dataset.speed);
            state.fan = ruang.speed > 0 ? 1 : 0;
            save(); render();
        }));
        // Fan toggle
        els.fanToggle?.addEventListener('click', () => {
            state.fan = state.fan ? 0 : 1;
            if (!state.fan) ruang.speed = 0;
            else if (ruang.speed === 0) ruang.speed = 2;
            save(); render();
        });

        // Auto mode segs
        els.autoSegs?.forEach(b => b.addEventListener('click', () => {
            const mode = b.dataset.mode;
            if (mode === 'auto') { state.auto = 1; }
            else if (mode === 'manual') { state.auto = 0; }
            else { state.auto = 0; state.lamp = 0; state.fan = 0; ruang.bright = 0; ruang.speed = 0; }
            save(); render();
        }));

        // Threshold inputs
        els.autoTmaxIn?.addEventListener('change', e => { state.tmax = parseFloat(e.target.value); save(); render(); });
        els.autoHmaxIn?.addEventListener('change', e => { state.hmax = parseInt(e.target.value); save(); render(); });

        // Threshold gauge keyboard
        const thrGauge = $('gauge-threshold');
        thrGauge?.addEventListener('keydown', e => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); state.tmax = Math.min(35, state.tmax + 0.5); save(); render(); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); state.tmax = Math.max(20, state.tmax - 0.5); save(); render(); }
        });
    }

    /* ---- Boot ---- */
    function boot() {
        load();
        cacheElements();
        initGauges();
        bind();
        render();

        setInterval(() => { step(); render(); }, TICK_MS);
        setInterval(() => {
            const s = Math.floor((Date.now() - startTs) / 1000);
            const p = n => String(n).padStart(2, '0');
            const uptime = p(Math.floor(s / 3600)) + ':' + p(Math.floor((s % 3600) / 60)) + ':' + p(s % 60);
            // update uptime in top bar if needed
        }, 1000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();