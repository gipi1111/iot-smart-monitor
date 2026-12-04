/* ============================================================
   Dashboard: simulator sensor, gauge, grafik, kontrol.
   ============================================================ */
(function () {
    'use strict';

    var LS_KEY = 'ses-state-v2';
    var MAX_POINTS = 60;      // 60 titik x 2 detik = 2 menit
    var TICK_MS = 2000;

    var state = {
        tLm: 27.8, tDht: 28.1, hum: 64,
        lamp: false, fan: false, auto: true,
        tmax: 30, hmax: 70
    };

    var hist = { t: [], h: [] };
    var tick = 0;
    var startTs = Date.now();

    // ---------- util ----------
    function $(id) { return document.getElementById(id); }

    function cssVar(name) {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    }

    function toast(msg) {
        var el = $('toast');
        if (!el) return;
        el.firstElementChild.innerHTML = msg;
        el.classList.add('show');
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
    }

    // ---------- persistensi ----------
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
        } catch (e) { /* storage penuh / private mode: jalan tanpa persist */ }
    }

    function save() {
        try {
            localStorage.setItem(LS_KEY, JSON.stringify({
                tmax: state.tmax, hmax: state.hmax,
                auto: state.auto, lamp: state.lamp, fan: state.fan
            }));
        } catch (e) {}
    }

    // ---------- simulator ----------
    function step() {
        tick++;
        var tTarget = 29.4 + 2.8 * Math.sin(tick * 0.11);
        state.tDht += (tTarget - state.tDht) * 0.08 + (Math.random() - 0.5) * 0.18;
        state.tLm += (state.tDht - state.tLm) * 0.3 + (Math.random() - 0.5) * 0.08;

        var hTarget = 70 - (state.tDht - 29.4) * 4 + 3.5 * Math.sin(tick * 0.045);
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

        hist.t.push(state.tDht);
        hist.h.push(state.hum);
        if (hist.t.length > MAX_POINTS) { hist.t.shift(); hist.h.shift(); }
    }

    // ---------- gauge ----------
    var START = Math.PI * 0.75;   // 135°
    var SWEEP = Math.PI * 1.5;    // 270°

    function gaugeColor(v, warn, danger) {
        if (v >= danger) return cssVar('--hot');
        if (v >= warn) return cssVar('--warn');
        return cssVar('--accent');
    }

    function drawGauge(canvas, opt) {
        var dpr = window.devicePixelRatio || 1;
        var w = canvas.clientWidth || 220;
        var h = canvas.clientHeight || 170;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
        }
        var ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        // geometri: busur 270° + ruang buat penanda ambang di luar busur
        var r = Math.min(w * 0.42, (h - 41) / 1.72);
        var lw = Math.max(8, r * 0.14);
        var cx = w / 2;
        var cy = r + lw / 2 + 18;

        var v = Math.min(opt.max, Math.max(opt.min, opt.value));
        var pct = (v - opt.min) / (opt.max - opt.min);
        var col = gaugeColor(opt.value, opt.warn, opt.danger);

        // track
        ctx.beginPath();
        ctx.arc(cx, cy, r, START, START + SWEEP);
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.strokeStyle = cssVar('--line');
        ctx.stroke();

        // zona bahaya (dari ambang sampai maks) — tipis, biar kebaca sebagai skala
        var tpct = (opt.threshold - opt.min) / (opt.max - opt.min);
        if (tpct > 0.02 && tpct < 0.98) {
            var ta0 = START + SWEEP * tpct;
            ctx.save();
            ctx.globalAlpha = 0.3;
            ctx.beginPath();
            ctx.arc(cx, cy, r, ta0, START + SWEEP);
            ctx.strokeStyle = cssVar('--hot');
            ctx.stroke();
            ctx.restore();
        }

        // nilai
        if (pct > 0.002) {
            ctx.beginPath();
            ctx.arc(cx, cy, r, START, START + SWEEP * pct);
            ctx.strokeStyle = col;
            ctx.stroke();
        }

        // tick
        var steps = opt.steps || 10;
        for (var i = 0; i <= steps; i++) {
            var a = START + (SWEEP * i) / steps;
            var major = i % 2 === 0;
            var inner = r - (major ? 15 : 10);
            var outer = r - 5;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
            ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
            ctx.lineWidth = major ? 1.6 : 1;
            ctx.strokeStyle = major ? cssVar('--ink-3') : cssVar('--line');
            ctx.stroke();
        }

        // penanda ambang
        if (tpct > 0 && tpct < 1) {
            var ta = START + SWEEP * tpct;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(ta) * (r + lw / 2 + 4), cy + Math.sin(ta) * (r + lw / 2 + 4));
            ctx.lineTo(cx + Math.cos(ta) * (r + lw / 2 + 9), cy + Math.sin(ta) * (r + lw / 2 + 9));
            ctx.lineWidth = 2.5;
            ctx.lineCap = 'round';
            ctx.strokeStyle = cssVar('--hot');
            ctx.stroke();

            // titik di ujung penanda biar gampang ketemu mata
            ctx.beginPath();
            ctx.arc(cx + Math.cos(ta) * (r + lw / 2 + 13), cy + Math.sin(ta) * (r + lw / 2 + 13), 2.4, 0, Math.PI * 2);
            ctx.fillStyle = cssVar('--hot');
            ctx.fill();
        }

        // jarum: cuma di pita luar, biar nggak nabrak angka di tengah
        var na = START + SWEEP * pct;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(na) * r * 0.34, cy + Math.sin(na) * r * 0.34);
        ctx.lineTo(cx + Math.cos(na) * r * 0.82, cy + Math.sin(na) * r * 0.82);
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.strokeStyle = cssVar('--ink');
        ctx.stroke();

        // poros
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(4, r * 0.055), 0, Math.PI * 2);
        ctx.fillStyle = cssVar('--ink');
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1.4, r * 0.02), 0, Math.PI * 2);
        ctx.fillStyle = cssVar('--panel');
        ctx.fill();

        // angka + satuan di bawah poros (area kosong busur 270°)
        var bigFont = '600 ' + Math.round(r * 0.36) + 'px ui-monospace, Consolas, monospace';
        var smallFont = '600 ' + Math.round(r * 0.15) + 'px ui-monospace, Consolas, monospace';
        var num = opt.value.toFixed(opt.decimals);
        ctx.font = bigFont;
        var numW = ctx.measureText(num).width;
        ctx.font = smallFont;
        var unitW = ctx.measureText(opt.unit).width;
        var baseY = cy + r * 0.52;
        var startX = cx - (numW + 3 + unitW) / 2;

        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = bigFont;
        ctx.fillStyle = cssVar('--ink');
        ctx.fillText(num, startX, baseY);
        ctx.font = smallFont;
        ctx.fillStyle = cssVar('--ink-3');
        ctx.fillText(opt.unit, startX + numW + 3, baseY);

        // min / max skala di ujung busur
        ctx.font = '500 9.5px ui-monospace, Consolas, monospace';
        ctx.fillStyle = cssVar('--ink-2');
        ctx.textAlign = 'center';
        var lr = r + 11;
        ctx.fillText(String(opt.min), cx + Math.cos(START) * lr, cy + Math.sin(START) * lr + 3);
        ctx.fillText(String(opt.max), cx + Math.cos(START + SWEEP) * lr, cy + Math.sin(START + SWEEP) * lr + 3);
    }

    // ---------- grafik ----------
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
        var M = { l: 34, r: 40, t: 10, b: 22 };
        var pw = Math.max(10, w - M.l - M.r);
        var ph = Math.max(10, h - M.t - M.b);
        // 5 garis bantu: suhu 20–40 (step 5), RH 35–95 (step 15) -> label bulat semua
        var tMin = 20, tMax = 40, hMin = 35, hMax = 95;

        ctx.clearRect(0, 0, w, h);
        if (hist.t.length < 2) return;

        var grid = cssVar('--line-soft');
        var ink3 = cssVar('--ink-3');
        var hot = cssVar('--hot');
        var cool = cssVar('--cool');

        ctx.font = '500 9.5px ui-monospace, Consolas, monospace';
        ctx.lineWidth = 1;
        for (var i = 0; i <= 4; i++) {
            var y = M.t + (ph / 4) * i;
            ctx.strokeStyle = grid;
            ctx.beginPath(); ctx.moveTo(M.l, y + .5); ctx.lineTo(M.l + pw, y + .5); ctx.stroke();

            ctx.fillStyle = hot;
            ctx.textAlign = 'right';
            ctx.fillText(Math.round(tMax - (i / 4) * (tMax - tMin)) + '°', M.l - 6, y + 3.5);

            ctx.fillStyle = cool;
            ctx.textAlign = 'left';
            ctx.fillText(Math.round(hMax - (i / 4) * (hMax - hMin)) + '%', M.l + pw + 6, y + 3.5);
        }

        ctx.fillStyle = ink3;
        ctx.textAlign = 'left';   ctx.fillText('-2 mnt', M.l, h - 6);
        ctx.textAlign = 'center'; ctx.fillText('-1 mnt', M.l + pw / 2, h - 6);
        ctx.textAlign = 'right';  ctx.fillText('sekarang', M.l + pw, h - 6);

        function series(arr, min, max, color, fill) {
            var pts = arr.map(function (v, i) {
                return [
                    M.l + (i / (MAX_POINTS - 1)) * pw,
                    M.t + ph - ((v - min) / (max - min)) * ph
                ];
            });

            if (fill) {
                var g = ctx.createLinearGradient(0, M.t, 0, M.t + ph);
                g.addColorStop(0, fill);
                g.addColorStop(1, 'transparent');
                ctx.beginPath();
                ctx.moveTo(pts[0][0], M.t + ph);
                pts.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
                ctx.lineTo(pts[pts.length - 1][0], M.t + ph);
                ctx.closePath();
                ctx.fillStyle = g;
                ctx.fill();
            }

            ctx.beginPath();
            pts.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.stroke();

            var last = pts[pts.length - 1];
            ctx.beginPath();
            ctx.arc(last[0], last[1], 3, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(last[0], last[1], 5.5, 0, Math.PI * 2);
            ctx.strokeStyle = color;
            ctx.globalAlpha = .3;
            ctx.stroke();
            ctx.globalAlpha = 1;

            return pts;
        }

        var tPts = series(hist.t, tMin, tMax, hot, 'rgba(168,69,44,.10)');
        var hPts = series(hist.h, hMin, hMax, cool, 'rgba(43,100,136,.08)');

        // crosshair saat disentuh / di-hover
        if (hoverX !== null && hoverX >= M.l && hoverX <= M.l + pw) {
            var idx = Math.round(((hoverX - M.l) / pw) * (MAX_POINTS - 1));
            idx = Math.max(0, Math.min(hist.t.length - 1, idx));

            ctx.beginPath();
            ctx.moveTo(tPts[idx][0] + .5, M.t);
            ctx.lineTo(tPts[idx][0] + .5, M.t + ph);
            ctx.strokeStyle = ink3;
            ctx.globalAlpha = .45;
            ctx.setLineDash([3, 3]);
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;

            [[tPts, hist.t, hot], [hPts, hist.h, cool]].forEach(function (s) {
                var p = s[0][idx];
                ctx.beginPath();
                ctx.arc(p[0], p[1], 3.4, 0, Math.PI * 2);
                ctx.fillStyle = s[2];
                ctx.fill();
                ctx.beginPath();
                ctx.arc(p[0], p[1], 7, 0, Math.PI * 2);
                ctx.strokeStyle = s[2];
                ctx.globalAlpha = .35;
                ctx.stroke();
                ctx.globalAlpha = 1;
            });

            var label = hist.t[idx].toFixed(1) + '°C  ·  ' + hist.h[idx].toFixed(0) + '%';
            ctx.font = '600 10px ui-monospace, Consolas, monospace';
            var tw = ctx.measureText(label).width + 14;
            var bx = Math.min(Math.max(tPts[idx][0] - tw / 2, M.l), M.l + pw - tw);
            ctx.fillStyle = cssVar('--ink');
            ctx.beginPath();
            ctx.roundRect ? ctx.roundRect(bx, M.t, tw, 18, 4) : ctx.rect(bx, M.t, tw, 18);
            ctx.fill();
            ctx.fillStyle = cssVar('--panel');
            ctx.textAlign = 'center';
            ctx.fillText(label, bx + tw / 2, M.t + 12.5);
        }
    }

    // ---------- render ----------
    var gauges = {};

    function gaugeState(v, warn, danger) {
        if (v >= danger) return ['LEWAT BATAS', 'over'];
        if (v >= warn) return ['MENDEKATI BATAS', 'warn'];
        return ['NORMAL', 'normal'];
    }

    function render() {
        var tLm = state.tLm, tDht = state.tDht, hum = state.hum;

        // kartu angka (dipakai kalau gauge belum siap)
        if ($('temp-lm')) $('temp-lm').textContent = tLm.toFixed(1);
        if ($('temp-dht')) $('temp-dht').textContent = tDht.toFixed(1);
        if ($('hum')) $('hum').textContent = hum.toFixed(0);

        // gauge LM35
        drawGauge(gauges.lm, {
            value: tLm, min: 20, max: 40, unit: '°C', decimals: 1,
            warn: state.tmax - 2, danger: state.tmax, threshold: state.tmax, steps: 10
        });
        // gauge DHT22 suhu
        drawGauge(gauges.dht, {
            value: tDht, min: 20, max: 40, unit: '°C', decimals: 1,
            warn: state.tmax - 2, danger: state.tmax, threshold: state.tmax, steps: 10
        });
        // gauge kelembapan
        drawGauge(gauges.hum, {
            value: hum, min: 30, max: 95, unit: '%', decimals: 0,
            warn: state.hmax - 5, danger: state.hmax, threshold: state.hmax, steps: 13
        });

        var s1 = gaugeState(tLm, state.tmax - 2, state.tmax);
        var s2 = gaugeState(tDht, state.tmax - 2, state.tmax);
        var s3 = gaugeState(hum, state.hmax - 5, state.hmax);

        [['lm', s1], ['dht', s2], ['hum', s3]].forEach(function (p) {
            var el = $('state-' + p[0]);
            if (!el) return;
            el.textContent = p[1][0];
            el.className = 'state ' + p[1][1];
        });

        // status perangkat
        var lampEl = $('lamp-status');
        if (lampEl) {
            lampEl.textContent = state.lamp ? 'ON' : 'OFF';
            lampEl.className = 'value ' + (state.lamp ? 'on' : 'off');
        }
        var fanEl = $('fan-status');
        if (fanEl) {
            fanEl.textContent = state.fan ? 'ON' : 'OFF';
            fanEl.className = 'value ' + (state.fan ? 'on' : 'off');
        }
        var autoEl = $('auto-status');
        if (autoEl) {
            autoEl.textContent = state.auto ? 'AUTO' : 'MANUAL';
            autoEl.className = 'value ' + (state.auto ? 'auto' : 'manual');
        }

        if ($('sw-lamp')) $('sw-lamp').checked = state.lamp;
        if ($('sw-fan')) $('sw-fan').checked = state.fan;
        if ($('last-update')) {
            $('last-update').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
        }

        // ringkasan grafik
        if ($('stat-min')) {
            $('stat-min').textContent = Math.min.apply(null, hist.t).toFixed(1) + ' °C';
            $('stat-max').textContent = Math.max.apply(null, hist.t).toFixed(1) + ' °C';
            $('stat-avg').textContent = (hist.t.reduce(function (a, b) { return a + b; }, 0) / hist.t.length).toFixed(1) + ' °C';
            $('stat-hum').textContent = hum.toFixed(0) + ' %';
        }

        drawChart();
    }

    // ---------- event ----------
    function setAction(txt) {
        if ($('last-action')) $('last-action').textContent = txt;
    }

    function bind() {
        if ($('sw-lamp')) {
            $('sw-lamp').addEventListener('change', function (e) {
                state.lamp = e.target.checked;
                setAction('Lampu ' + (state.lamp ? 'ON' : 'OFF'));
                if (state.auto) { state.auto = false; toast('Mode <b>MANUAL</b> aktif'); }
                save(); render();
            });
        }

        if ($('sw-fan')) {
            $('sw-fan').addEventListener('change', function (e) {
                state.fan = e.target.checked;
                setAction('Kipas ' + (state.fan ? 'ON' : 'OFF'));
                if (state.auto) { state.auto = false; toast('Mode <b>MANUAL</b> aktif'); }
                save(); render();
            });
        }

        if ($('btn-auto')) {
            $('btn-auto').addEventListener('click', function () {
                state.auto = true;
                setAction('Kembali ke AUTO');
                save(); render();
                toast('Mode <b>AUTO</b> aktif lagi');
            });
        }

        if ($('btn-save')) {
            $('btn-save').addEventListener('click', function () {
                var t = parseFloat($('in-tmax').value);
                var hu = parseFloat($('in-hmax').value);
                if (!isFinite(t) || t < 20 || t > 40) {
                    toast('Batas suhu harus di antara <b>20–40 °C</b>');
                    return;
                }
                if (!isFinite(hu) || hu < 30 || hu > 95) {
                    toast('Batas kelembapan harus di antara <b>30–95 %</b>');
                    return;
                }
                state.tmax = t;
                state.hmax = hu;
                save(); render();
                setAction('Batas ' + t + ' °C / ' + hu + ' %');
                toast('Batas disimpan: <b>' + t + ' °C</b> / <b>' + hu + ' %</b>');
            });
        }

        window.addEventListener('resize', function () {
            fitCanvas();
            render();
        });

        // crosshair grafik
        function pos(e) {
            var r = canvas.getBoundingClientRect();
            var x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
            return x;
        }

        canvas.addEventListener('pointermove', function (e) { hoverX = pos(e); drawChart(); });
        canvas.addEventListener('pointerdown', function (e) { hoverX = pos(e); drawChart(); });
        canvas.addEventListener('pointerleave', function () { hoverX = null; drawChart(); });

        // tema berubah -> gambar ulang
        window.__onThemeChange = function () { render(); };
    }

    // ---------- indikator geser gauge (mobile) ----------
    function gaugeDots() {
        var strip = document.querySelector('.gauges');
        var box = document.querySelector('.gauge-dots');
        if (!strip || !box) return;
        var cards = [].slice.call(strip.children);
        box.innerHTML = cards.map(function (_, i) {
            return '<i' + (i === 0 ? ' class="on"' : '') + '></i>';
        }).join('');
        var dots = [].slice.call(box.children);
        var raf = 0;

        function sync() {
            var mid = strip.scrollLeft + strip.clientWidth / 2;
            var best = 0;
            var bestD = Infinity;
            cards.forEach(function (c, i) {
                var d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
                if (d < bestD) { bestD = d; best = i; }
            });
            dots.forEach(function (d, i) { d.className = i === best ? 'on' : ''; });
        }

        strip.addEventListener('scroll', function () {
            if (raf) return;
            raf = requestAnimationFrame(function () { raf = 0; sync(); });
        }, { passive: true });
        window.addEventListener('resize', sync);
        sync();
    }

    // ---------- boot ----------
    function boot() {
        load();

        gauges.lm = $('gauge-lm');
        gauges.dht = $('gauge-dht');
        gauges.hum = $('gauge-hum');

        if ($('in-tmax')) $('in-tmax').value = state.tmax;
        if ($('in-hmax')) $('in-hmax').value = state.hmax;

        for (var i = 0; i < MAX_POINTS; i++) step();

        fitCanvas();
        bind();
        render();
        gaugeDots();

        setInterval(function () { step(); render(); }, TICK_MS);
        setInterval(function () {
            var s = Math.floor((Date.now() - startTs) / 1000);
            var p = function (n) { return String(n).padStart(2, '0'); };
            if ($('uptime')) {
                $('uptime').textContent =
                    p(Math.floor(s / 3600)) + ':' + p(Math.floor((s % 3600) / 60)) + ':' + p(s % 60);
            }
        }, 1000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
