/* ============================================================
   Dashboard: MQTT over WebSocket (HiveMQ) + local fallback.
   Dark navy theme — numerical cards + dual-axis chart + controls.
   ============================================================ */
(function () {
    'use strict';

    // ===== Config =====
    var MQTT_BROKER = 'wss://broker.hivemq.com:8884/mqtt';  // HiveMQ public WSS
    var TOPIC_SENSOR = 'ses/sensor';
    var TOPIC_CMD = 'ses/cmd';
    var TOPIC_STATUS = 'ses/status';
    var CLIENT_ID = 'ses-web-' + Math.random().toString(16).slice(2, 10);

    var LS_KEY = 'ses-state-v2';
    var MAX_POINTS = 60;      // 60 points x ~3s = ~3 minutes
    var RECONNECT_MS = 5000;

    // ===== State =====
    var state = {
        tLm: 27.8, tDht: 28.1, hum: 64,
        lamp: false, fan: false, auto: true,
        tmax: 30, hmax: 70
    };
    var hist = { t: [], h: [] };
    var mqtt = null;
    var connected = false;
    var useSimulator = false;      // fallback flag
    var simTick = 0;
    var lastSensorMs = 0;

    // ===== Utils =====
    function $(id) { return document.getElementById(id); }
    function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
    function toast(msg) {
        var el = $('toast');
        if (!el) return;
        el.firstElementChild.innerHTML = msg;
        el.classList.add('show');
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
    }
    function setConnectionStatus(online) {
        var el = $('conn-status');
        if (!el) return;
        el.textContent = online ? '● TERHUBUNG' : '● PUTUS (SIMULASI)';
        el.className = 'conn-badge ' + (online ? 'badge-ok' : 'badge-hot');
    }

    // ===== Persistence =====
    function load() {
        try {
            var raw = localStorage.getItem(LS_KEY);
            if (!raw) return;
            var s = JSON.parse(raw);
            if (typeof s.tmax === 'number') state.tmax = s.tmax;
            if (typeof s.hmax === 'number') state.hmax = s.hmax;
            if (typeof s.auto === 'boolean') state.auto = s.auto;
            if (typeof s.lamp === 'boolean') state.lamp = s.lamp;
            if (typeof s.fan === 'boolean') state.fan = s.fan;
        } catch (e) {}
    }
    function save() {
        try {
            localStorage.setItem(LS_KEY, JSON.stringify({
                tmax: state.tmax, hmax: state.hmax,
                auto: state.auto, lamp: state.lamp, fan: state.fan
            }));
        } catch (e) {}
    }

    // ===== Simulator (fallback) =====
    function simStep() {
        simTick++;
        var tTarget = 29.4 + 2.8 * Math.sin(simTick * 0.11);
        state.tDht += (tTarget - state.tDht) * 0.08 + (Math.random() - 0.5) * 0.18;
        state.tLm += (state.tDht - state.tLm) * 0.3 + (Math.random() - 0.5) * 0.08;
        var hTarget = 70 - (state.tDht - 29.4) * 4 + 3.5 * Math.sin(simTick * 0.045);
        state.hum += (hTarget - state.hum) * 0.08 + (Math.random() - 0.5) * 0.7;
        state.tDht = Math.min(38, Math.max(22, state.tDht));
        state.tLm = Math.min(38, Math.max(22, state.tLm));
        state.hum = Math.min(95, Math.max(35, state.hum));

        if (state.auto) {
            if (state.tDht > state.tmax) state.fan = true;
            else if (state.tDht < state.tmax - 0.3) state.fan = false;
            if (state.hum > state.hmax) state.lamp = true;
            else if (state.hum < state.hmax - 2) state.lamp = false;
        }
        pushHistory(state.tDht, state.hum);
    }
    function pushHistory(t, h) {
        hist.t.push(t); hist.h.push(h);
        if (hist.t.length > MAX_POINTS) { hist.t.shift(); hist.h.shift(); }
    }

    // ===== MQTT Setup =====
    function initMqtt() {
        if (typeof mqttClient === 'undefined') {
            console.warn('[MQTT] mqtt.js not loaded, using simulator');
            startSimulator();
            return;
        }

        mqtt = mqttClient.connect(MQTT_BROKER, {
            clientId: CLIENT_ID,
            clean: true,
            reconnectPeriod: RECONNECT_MS,
            connectTimeout: 10000,
            keepalive: 30
        });

        mqtt.on('connect', function () {
            connected = true;
            useSimulator = false;
            setConnectionStatus(true);
            toast('MQTT <b>terhubung</b> ke broker');
            mqtt.subscribe(TOPIC_SENSOR, { qos: 0 }, function (err) {
                if (err) console.error('[MQTT] Subscribe error:', err);
            });
            mqtt.subscribe(TOPIC_STATUS, { qos: 0 });
            publishCmd({ get_state: true });
        });

        mqtt.on('message', function (topic, payload) {
            var msg = payload.toString();
            if (topic === TOPIC_SENSOR) handleSensor(msg);
            else if (topic === TOPIC_STATUS) handleStatus(msg);
        });

        mqtt.on('error', function (err) {
            console.error('[MQTT] Error:', err.message);
        });

        mqtt.on('close', function () {
            if (connected) {
                connected = false;
                setConnectionStatus(false);
                toast('MQTT <b>terputus</b>, pakai simulasi');
                startSimulator();
            }
        });

        mqtt.on('offline', function () {
            connected = false;
            setConnectionStatus(false);
        });
    }

    function handleSensor(msg) {
        try {
            var d = JSON.parse(msg);
            if (typeof d.t_lm !== 'number' || typeof d.t_dht !== 'number' || typeof d.hum !== 'number') return;

            state.tLm = d.t_lm;
            state.tDht = d.t_dht;
            state.hum = d.hum;
            lastSensorMs = Date.now();

            pushHistory(state.tDht, state.hum);
            render();
        } catch (e) { console.error('[MQTT] Parse error:', e); }
    }

    function handleStatus(msg) {
        try {
            var d = JSON.parse(msg);
            if (d.status === 'online' && !connected) {
                connected = true;
                useSimulator = false;
                setConnectionStatus(true);
                toast('Bridge <b>online</b>');
            }
        } catch (e) {}
    }

    function publishCmd(obj) {
        if (mqtt && connected) {
            mqtt.publish(TOPIC_CMD, JSON.stringify(obj), { qos: 0, retain: false });
        }
    }

    // ===== Simulator Fallback =====
    function startSimulator() {
        if (useSimulator) return;
        useSimulator = true;
        for (var i = 0; i < MAX_POINTS; i++) simStep();
        render();
        setInterval(function () {
            if (useSimulator) { simStep(); render(); }
        }, 3000);
    }

    // ===== Chart (dual Y-axis) =====
    var canvas = $('chart');
    var ctx = canvas.getContext('2d');
    var hoverX = null;

    function fitCanvas() {
        var dpr = window.devicePixelRatio || 1;
        var w = canvas.clientWidth || 600;
        var h = canvas.clientHeight || 200;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawChart() {
        var w = canvas.clientWidth || 600;
        var h = canvas.clientHeight || 200;
        var M = { l: 38, r: 44, t: 10, b: 24 };
        var pw = Math.max(10, w - M.l - M.r);
        var ph = Math.max(10, h - M.t - M.b);
        var tMin = 20, tMax = 40, hMin = 35, hMax = 95;

        ctx.clearRect(0, 0, w, h);
        if (hist.t.length < 2) return;

        var grid = cssVar('--line-soft');
        var ink3 = cssVar('--ink-3');
        var hot = cssVar('--chart-temp');
        var cool = cssVar('--chart-hum');

        ctx.font = '500 9.5px ui-monospace, Consolas, monospace';
        ctx.lineWidth = 1;

        for (var i = 0; i <= 4; i++) {
            var y = M.t + (ph / 4) * i;
            ctx.strokeStyle = grid;
            ctx.beginPath();
            ctx.moveTo(M.l, y + 0.5);
            ctx.lineTo(M.l + pw, y + 0.5);
            ctx.stroke();
            ctx.fillStyle = hot; ctx.textAlign = 'right';
            ctx.fillText(Math.round(tMax - (i / 4) * (tMax - tMin)) + '°', M.l - 8, y + 3.5);
            ctx.fillStyle = cool; ctx.textAlign = 'left';
            ctx.fillText(Math.round(hMax - (i / 4) * (hMax - hMin)) + '%', M.l + pw + 8, y + 3.5);
        }

        ctx.fillStyle = ink3; ctx.textAlign = 'left';
        ctx.fillText('-2 mnt', M.l, h - 6);
        ctx.textAlign = 'center';
        ctx.fillText('-1 mnt', M.l + pw / 2, h - 6);
        ctx.textAlign = 'right';
        ctx.fillText('sekarang', M.l + pw, h - 6);

        function series(arr, min, max, color, fill) {
            var pts = arr.map(function (v, i) {
                return [ M.l + (i / (MAX_POINTS - 1)) * pw, M.t + ph - ((v - min) / (max - min)) * ph ];
            });
            if (fill) {
                var g = ctx.createLinearGradient(0, M.t, 0, M.t + ph);
                g.addColorStop(0, fill); g.addColorStop(1, 'transparent');
                ctx.beginPath();
                ctx.moveTo(pts[0][0], M.t + ph);
                pts.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
                ctx.lineTo(pts[pts.length - 1][0], M.t + ph);
                ctx.closePath(); ctx.fillStyle = g; ctx.fill();
            }
            ctx.beginPath();
            pts.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
            ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
            var last = pts[pts.length - 1];
            ctx.beginPath(); ctx.arc(last[0], last[1], 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
            ctx.beginPath(); ctx.arc(last[0], last[1], 5.5, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.globalAlpha = 0.3; ctx.stroke(); ctx.globalAlpha = 1;
            return pts;
        }

        var tPts = series(hist.t, tMin, tMax, hot, 'rgba(255,107,92,.10)');
        var hPts = series(hist.h, hMin, hMax, cool, 'rgba(88,196,255,.08)');

        if (hoverX !== null && hoverX >= M.l && hoverX <= M.l + pw) {
            var idx = Math.round(((hoverX - M.l) / pw) * (MAX_POINTS - 1));
            idx = Math.max(0, Math.min(hist.t.length - 1, idx));
            ctx.beginPath();
            ctx.moveTo(tPts[idx][0] + 0.5, M.t); ctx.lineTo(tPts[idx][0] + 0.5, M.t + ph);
            ctx.strokeStyle = ink3; ctx.globalAlpha = 0.45; ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.stroke();
            ctx.setLineDash([]); ctx.globalAlpha = 1;
            [[tPts, hist.t, hot], [hPts, hist.h, cool]].forEach(function (s) {
                var p = s[0][idx];
                ctx.beginPath(); ctx.arc(p[0], p[1], 3.4, 0, Math.PI * 2); ctx.fillStyle = s[2]; ctx.fill();
                ctx.beginPath(); ctx.arc(p[0], p[1], 7, 0, Math.PI * 2); ctx.strokeStyle = s[2]; ctx.globalAlpha = 0.35; ctx.stroke(); ctx.globalAlpha = 1;
            });
            var label = hist.t[idx].toFixed(1) + '°C  ·  ' + hist.h[idx].toFixed(0) + '%';
            ctx.font = '600 10px ui-monospace, Consolas, monospace';
            var tw = ctx.measureText(label).width + 14;
            var bx = Math.min(Math.max(tPts[idx][0] - tw / 2, M.l), M.l + pw - tw);
            ctx.fillStyle = cssVar('--ink');
            ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, M.t, tw, 18, 4) : ctx.rect(bx, M.t, tw, 18); ctx.fill();
            ctx.fillStyle = cssVar('--panel'); ctx.textAlign = 'center'; ctx.fillText(label, bx + tw / 2, M.t + 12.5);
        }
    }

    // ===== Render =====
    function setAction(txt) { var el = $('last-action'); if (el) el.textContent = txt; }

    function render() {
        if ($('val-analog')) $('val-analog').textContent = state.tLm.toFixed(1);
        if ($('val-digital')) $('val-digital').textContent = state.tDht.toFixed(1);

        var lampEl = $('status-lamp');
        if (lampEl) { lampEl.textContent = state.lamp ? 'ON' : 'OFF'; lampEl.className = 'badge ' + (state.lamp ? 'badge-hot' : ''); }
        var fanEl = $('status-fan');
        if (fanEl) { fanEl.textContent = state.fan ? 'ON' : 'OFF'; fanEl.className = 'badge ' + (state.fan ? 'badge-cool' : ''); }
        var modeEl = $('status-mode');
        if (modeEl) { modeEl.textContent = state.auto ? 'AUTO' : 'MANUAL'; modeEl.className = 'badge ' + (state.auto ? 'badge-ok' : 'badge badge-hot'); }
        if ($('status-update')) $('status-update').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });

        if ($('sw-lamp')) $('sw-lamp').checked = state.lamp;
        if ($('sw-fan')) $('sw-fan').checked = state.fan;
        if ($('in-tmax')) $('in-tmax').value = state.tmax;
        if ($('in-hmax')) $('in-hmax').value = state.hmax;

        drawChart();
    }

    // ===== Events =====
    function bind() {
        if ($('sw-lamp')) {
            $('sw-lamp').addEventListener('change', function (e) {
                state.lamp = e.target.checked;
                setAction('Lampu ' + (state.lamp ? 'ON' : 'OFF'));
                if (state.auto) { state.auto = false; toast('Mode <b>MANUAL</b> aktif'); }
                save(); render();
                publishCmd({ lamp: state.lamp, mode: state.auto ? 'auto' : 'manual', tmax: state.tmax, hmax: state.hmax });
            });
        }
        if ($('sw-fan')) {
            $('sw-fan').addEventListener('change', function (e) {
                state.fan = e.target.checked;
                setAction('Kipas ' + (state.fan ? 'ON' : 'OFF'));
                if (state.auto) { state.auto = false; toast('Mode <b>MANUAL</b> aktif'); }
                save(); render();
                publishCmd({ fan: state.fan, mode: state.auto ? 'auto' : 'manual', tmax: state.tmax, hmax: state.hmax });
            });
        }
        if ($('btn-auto')) {
            $('btn-auto').addEventListener('click', function () {
                state.auto = true;
                setAction('Kembali ke AUTO');
                save(); render();
                toast('Mode <b>AUTO</b> aktif lagi');
                publishCmd({ mode: 'auto', tmax: state.tmax, hmax: state.hmax });
            });
        }
        if ($('btn-save')) {
            $('btn-save').addEventListener('click', function () {
                var t = parseFloat($('in-tmax').value);
                var hu = parseFloat($('in-hmax').value);
                if (!isFinite(t) || t < 20 || t > 40) { toast('Batas suhu <b>20–40 °C</b>'); return; }
                if (!isFinite(hu) || hu < 30 || hu > 95) { toast('Batas kelembapan <b>30–95 %</b>'); return; }
                state.tmax = t; state.hmax = hu;
                save(); render(); setAction('Batas ' + t + ' °C / ' + hu + ' %');
                toast('Batas disimpan: <b>' + t + ' °C</b> / <b>' + hu + ' %</b>');
                publishCmd({ tmax: t, hmax: hu, mode: state.auto ? 'auto' : 'manual' });
            });
        }

        window.addEventListener('resize', function () { fitCanvas(); render(); });

        function getX(e) { var r = canvas.getBoundingClientRect(); return (e.touches ? e.touches[0].clientX : e.clientX) - r.left; }
        canvas.addEventListener('pointermove', function (e) { hoverX = getX(e); drawChart(); });
        canvas.addEventListener('pointerdown', function (e) { hoverX = getX(e); drawChart(); });
        canvas.addEventListener('pointerleave', function () { hoverX = null; drawChart(); });

        window.__onThemeChange = function () { render(); };
    }

    // ===== Boot =====
    function boot() {
        load();
        if ($('in-tmax')) $('in-tmax').value = state.tmax;
        if ($('in-hmax')) $('in-hmax').value = state.hmax;

        fitCanvas();
        bind();

        var script = document.createElement('script');
        script.src = 'https://unpkg.com/mqtt@5.3.4/dist/mqtt.min.js';
        script.onload = function () { initMqtt(); };
        script.onerror = function () {
            console.warn('[MQTT] CDN load failed, using simulator');
            startSimulator();
        };
        document.head.appendChild(script);

        setTimeout(function () {
            if (!connected && lastSensorMs === 0) {
                toast('Tidak ada data sensor, mode <b>simulasi</b>');
                startSimulator();
            }
        }, 10000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
