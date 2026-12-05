/* ============================================================
   Ruang: simulator + kontrol untuk halaman bento.
   State perangkat berbagi kunci dengan dashboard.js (ses-state-v2),
   jadi lampu/kipas/ambang tetap sinkron antar halaman.
   ============================================================ */
(function () {
    'use strict';

    var SHARED = 'ses-state-v2';
    var LOCAL = 'ses-ruang-v1';
    var MAX_POINTS = 60;        // 60 x 2 s = 2 menit
    var TICK_MS = 2000;

    var state = {
        tLm: 27.8, tDht: 28.1, hum: 64,
        lamp: false, fan: false, auto: true,
        tmax: 30, hmax: 70
    };

    var local = { bright: 80, speed: 2, scene: 'santai' };

    var hist = { t: [], h: [], p: [], lm: [] };
    var energy = { wh: 0 };
    var log = [];
    var booting = true;
    var tick = 0;
    var startTs = Date.now();
    var lastUpdate = new Date();

    function $(id) { return document.getElementById(id); }
    function nf(n, d) { return Number(n).toFixed(d); }

    function cssVar(name) {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    }

    function toast(msg) {
        var el = $('toast');
        if (!el) return;
        el.firstElementChild.innerHTML = msg;
        el.classList.add('show');
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { el.classList.remove('show'); }, 2400);
    }

    // ---------- persistensi ----------
    function load() {
        try {
            var raw = localStorage.getItem(SHARED);
            if (raw) {
                var s = JSON.parse(raw);
                if (typeof s.tmax === 'number') state.tmax = s.tmax;
                if (typeof s.hmax === 'number') state.hmax = s.hmax;
                if (typeof s.auto === 'boolean') state.auto = s.auto;
                if (typeof s.lamp === 'boolean') state.lamp = s.lamp;
                if (typeof s.fan === 'boolean') state.fan = s.fan;
            }
            var raw2 = localStorage.getItem(LOCAL);
            if (raw2) {
                var l = JSON.parse(raw2);
                if (typeof l.bright === 'number') local.bright = l.bright;
                if (typeof l.speed === 'number') local.speed = l.speed;
                if (typeof l.scene === 'string') local.scene = l.scene;
            }
        } catch (e) { /* private mode: jalan tanpa persist */ }
    }

    function save() {
        try {
            localStorage.setItem(SHARED, JSON.stringify({
                tmax: state.tmax, hmax: state.hmax,
                auto: state.auto, lamp: state.lamp, fan: state.fan
            }));
            localStorage.setItem(LOCAL, JSON.stringify(local));
        } catch (e) {}
    }

    // ---------- daya ----------
    function lampWatts() {
        if (!state.lamp) return 0;
        // pijar yang di-dimmer nggak linier; 35% dasar + sisanya ikut intensitas
        return 60 * (0.35 + 0.65 * (local.bright / 100));
    }

    function fanWatts() {
        if (!state.fan) return 0;
        return [6, 12, 18][local.speed - 1] || 12;
    }

    function totalWatts() { return lampWatts() + fanWatts(); }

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
            if (state.tDht > state.tmax && !state.fan) {
                state.fan = true;
                pushLog('Kipas nyala — suhu ' + nf(state.tDht, 1) + ' °C lewat ambang');
            } else if (state.tDht < state.tmax - 0.3 && state.fan) {
                state.fan = false;
                pushLog('Kipas mati — suhu turun ke ' + nf(state.tDht, 1) + ' °C');
            }

            if (state.hum > state.hmax && !state.lamp) {
                state.lamp = true;
                pushLog('Lampu nyala — RH ' + Math.round(state.hum) + '% lewat ambang');
            } else if (state.hum < state.hmax - 2 && state.lamp) {
                state.lamp = false;
                pushLog('Lampu mati — RH turun ke ' + Math.round(state.hum) + '%');
            }
        }

        hist.t.push(state.tDht);
        hist.h.push(state.hum);
        hist.lm.push(state.tLm);
        energy.wh += totalWatts() * (TICK_MS / 3600000);
        hist.p.push(energy.wh);
        if (hist.t.length > MAX_POINTS) { hist.t.shift(); hist.h.shift(); hist.lm.shift(); hist.p.shift(); }

        lastUpdate = new Date();
    }

    function pushLog(text) {
        if (booting) return;
        log.unshift({ t: new Date(), text: text });
        if (log.length > 6) log.pop();
        renderLog();
    }

    var emptyLogHTML = null;

    function renderLog() {
        var box = $('log-rows');
        if (!box) return;
        if (emptyLogHTML === null) emptyLogHTML = box.innerHTML;

        if (!log.length) {
            box.className = 'log-rows is-empty';
            box.innerHTML = emptyLogHTML;
            return;
        }
        box.className = 'log-rows';
        box.innerHTML = log.slice(0, 6).map(function (e) {
            var hh = String(e.t.getHours()).padStart(2, '0') + ':' + String(e.t.getMinutes()).padStart(2, '0');
            return '<div class="log-row"><i></i><span>' + e.text + '</span><time>' + hh + '</time></div>';
        }).join('');
    }

    // ---------- indeks panas (Rothfusz, versi ringkas) ----------
    function feelsLike(c, rh) {
        var f = c * 9 / 5 + 32;
        if (f < 80) return c;
        var hi = -42.379 + 2.04901523 * f + 10.14333127 * rh
            - 0.22475541 * f * rh - 6.83783e-3 * f * f
            - 5.481717e-2 * rh * rh + 1.22874e-3 * f * f * rh
            + 8.5282e-4 * f * rh * rh - 1.99e-6 * f * f * rh * rh;
        return (hi - 32) * 5 / 9;
    }

    // ---------- render teks ----------
    function renderText() {
        var t = state.tDht, h = state.hum;

        $('env-temp').textContent = nf(t, 1);
        $('env-hum').textContent = Math.round(h) + '%';
        $('env-feel').textContent = Math.round(feelsLike(t, h)) + '°';

        var desc;
        if (t >= 31.5) desc = 'Panas. Buka ventilasi, udara nggak mengalir.';
        else if (t >= 29.5) desc = 'Gerah. Kipas sebaiknya nyala.';
        else if (h >= 78) desc = 'Lembap, udara terasa lebih berat.';
        else if (h <= 45) desc = 'Kering, ruangan butuh kelembapan.';
        else desc = 'Nyaman buat belajar lama.';
        $('env-desc').textContent = desc;

        // mini cards
        $('lm-val').textContent = nf(state.tLm, 1);
        $('dht-val').textContent = nf(t, 1);
        $('dht-hum').textContent = Math.round(h) + '%';
        var diff = state.tLm - t;
        $('lm-diff').textContent = (diff < 0 ? '−' : '+') + nf(Math.abs(diff), 1) + '°';

        function chipLevel(v, warn, danger) {
            return v >= danger ? ['lewat batas', 'over'] : v >= warn ? ['mendekati', 'warn'] : ['normal', 'normal'];
        }
        var lmChip = $('lm-state');
        var s1 = chipLevel(state.tLm, state.tmax - 2, state.tmax);
        lmChip.textContent = s1[0];
        lmChip.className = 'state-chip ' + s1[1];
        lmChip.title = 'Ambang atas ' + nf(state.tmax, 1) + ' °C';

        var dhtChip = $('dht-state');
        var s2 = chipLevel(t, state.tmax - 2, state.tmax);
        dhtChip.textContent = s2[0];
        dhtChip.className = 'state-chip ' + s2[1];
        dhtChip.title = 'Ambang atas ' + nf(state.tmax, 1) + ' °C';

        // sistem
        $('mode-txt').textContent = state.auto ? 'AUTO' : 'MANUAL';
        $('thr-txt').textContent = nf(state.tmax, 1).replace('.0', '') + ' °C · ' + Math.round(state.hmax) + ' %';
        $('last-update').textContent = lastUpdate.toLocaleTimeString('en-GB', { hour12: false });

        // lampu
        $('bright-val').textContent = state.lamp ? Math.round(local.bright) : 0;
        $('lamp-state').textContent = state.lamp ? 'Nyala' : 'Mati';
        $('lamp-state').className = 'state ' + (state.lamp ? 'on' : 'off');
        $('lamp-power').textContent = Math.round(lampWatts()) + ' W';
        $('lamp-toggle').textContent = state.lamp ? 'Matikan' : 'Nyalakan';
        $('light-card').classList.toggle('is-on', state.lamp);
        $('lamp-dot').classList.toggle('off', !state.lamp);
        $('bright').value = state.lamp ? local.bright : 0;
        $('bright').style.setProperty('--fill', (state.lamp ? local.bright : 0) + '%');

        var ring = $('bright-arc');
        var C = 2 * Math.PI * 43;
        var pct = state.lamp ? local.bright / 100 : 0;
        ring.style.strokeDashoffset = nf(C * (1 - pct), 2);
        ring.style.opacity = state.lamp ? 1 : .28;

        // kipas
        var fanCard = $('fan-card');
        fanCard.classList.toggle('is-spinning', state.fan);
        for (var s = 1; s <= 3; s++) {
            fanCard.classList.toggle('fan-speed-' + s, s === local.speed);
        }
        $('fan-pct').textContent = Math.round(local.speed / 3 * 100);
        $('fan-sub').innerHTML = state.fan
            ? '<b style="color:var(--amber-2)">' + Math.round(fanWatts()) + ' W</b> sekarang'
            : '<b style="color:var(--ink-2)">0 W</b> · mati';
        $('fan-power').textContent = state.fan ? 'ON' : 'OFF';
        $('fan-power').setAttribute('aria-pressed', String(state.fan));
        $('fan-power').style.color = state.fan ? 'var(--amber-2)' : '';
        $('fan-power').style.borderColor = state.fan ? 'rgba(245,166,35,.38)' : '';

        // energi
        $('energy-wh').textContent = energy.wh < 1 ? nf(energy.wh, 2) : energy.wh < 10 ? nf(energy.wh, 1) : Math.round(energy.wh);
        $('energy-lamp').textContent = Math.round(lampWatts()) + ' W';
        $('energy-fan').textContent = Math.round(fanWatts()) + ' W';

        // mode & ambang
        $('dial-val').textContent = nf(state.tmax, 1).replace('.0', '');
        $('dial-mode').textContent = state.auto ? 'otomatis' : ((state.lamp || state.fan) ? 'manual' : 'mati');
        $('auto-dot').classList.toggle('off', !state.auto);
        $('st-rh').textContent = Math.round(state.hmax) + ' %';
        $('st-power').textContent = Math.round(totalWatts()) + ' W';

        // progres menuju ambang kipas
        var span = DIAL.max - DIAL.min;
        var pos = Math.max(0, Math.min(100, (state.tDht - DIAL.min) / span * 100));
        $('wait-fill').style.width = pos.toFixed(1) + '%';
        $('wait-mark').style.left = ((state.tmax - DIAL.min) / span * 100).toFixed(1) + '%';
        $('wait-txt').textContent = nf(state.tDht, 1) + ' °C';
        $('wait-amb').textContent = nf(state.tmax, 1) + ' °C';
        var gap = state.tmax - state.tDht;
        var gapEl = $('wait-gap');
        gapEl.textContent = gap > 0 ? 'kurang ' + nf(gap, 1) + ' °C' : 'lewat ' + nf(-gap, 1) + ' °C';
        gapEl.style.color = gap > 0 ? '' : 'var(--amber-2)';
        $('ch-thr').textContent = nf(state.tmax, 1).replace('.0', '') + ' °C';

        var svg = $('dial-svg');
        svg.setAttribute('aria-valuenow', nf(state.tmax, 1));
        svg.setAttribute('aria-valuetext', nf(state.tmax, 1) + ' derajat');

        // grafik: ringkasan
        if (hist.t.length) {
            $('ch-min').textContent = nf(Math.min.apply(null, hist.t), 1) + ' °C';
            $('ch-max').textContent = nf(Math.max.apply(null, hist.t), 1) + ' °C';
            var sum = hist.t.reduce(function (a, b) { return a + b; }, 0);
            $('ch-avg').textContent = nf(sum / hist.t.length, 1) + ' °C';
        }
    }

    // ---------- dial ----------
    var DIAL = { min: 20, max: 35, start: 180, sweep: 180, r: 100, px: 120, py: 140 };
    var DIAL_C = Math.PI * DIAL.r;

    function dialPct() {
        return (state.tmax - DIAL.min) / (DIAL.max - DIAL.min);
    }

    function paintDial() {
        var pct = dialPct();
        $('dial-arc').setAttribute('stroke-dasharray', nf(DIAL_C * pct, 2) + ' ' + nf(DIAL_C, 2));
        $('dial-needle').style.transform = 'translate(' + DIAL.px + 'px,' + DIAL.py + 'px) rotate(' +
            nf(DIAL.start + DIAL.sweep * pct - 270, 1) + 'deg)';
    }

    function buildTicks() {
        var g = $('dial-ticks');
        var NS = 'http://www.w3.org/2000/svg';
        for (var i = 0; i <= 15; i++) {
            var deg = DIAL.start + (DIAL.sweep * i) / 15;
            var a = deg * Math.PI / 180;
            var major = i % 5 === 0;
            var r1 = major ? 106 : 108;
            var r2 = 115;
            var ln = document.createElementNS(NS, 'line');
            ln.setAttribute('x1', nf(DIAL.px + Math.cos(a) * r1, 1));
            ln.setAttribute('y1', nf(DIAL.py + Math.sin(a) * r1, 1));
            ln.setAttribute('x2', nf(DIAL.px + Math.cos(a) * r2, 1));
            ln.setAttribute('y2', nf(DIAL.py + Math.sin(a) * r2, 1));
            ln.setAttribute('stroke-width', major ? 1.7 : 1);
            if (major) ln.setAttribute('class', 'major');
            g.appendChild(ln);

            if (major) {
                var tx = document.createElementNS(NS, 'text');
                tx.setAttribute('x', nf(DIAL.px + Math.cos(a) * 86, 1));
                tx.setAttribute('y', nf(DIAL.py + Math.sin(a) * 86 + 3, 1));
                tx.textContent = DIAL.min + i;
                g.appendChild(tx);
            }
        }
    }

    function setTmax(v) {
        v = Math.max(DIAL.min, Math.min(DIAL.max, Math.round(v * 2) / 2));
        if (v === state.tmax) return;
        state.tmax = v;
        paintDial();
        renderText();
        save();
    }

    function dialFromEvent(e) {
        var svg = $('dial-svg');
        var b = svg.getBoundingClientRect();
        var x = (e.clientX - b.left) / (b.width / 240) - DIAL.px;
        var y = (e.clientY - b.top) / (b.height / 240) - DIAL.py;
        var deg = Math.atan2(y, x) * 180 / Math.PI;
        var rel = deg - DIAL.start;
        if (rel < 0) rel += 360;
        if (rel > DIAL.sweep) rel = rel > DIAL.sweep + (360 - DIAL.sweep) / 2 ? 0 : DIAL.sweep;
        return DIAL.min + (rel / DIAL.sweep) * (DIAL.max - DIAL.min);
    }

    function bindDial() {
        var svg = $('dial-svg');
        var dragging = false;

        function down(e) {
            dragging = true;
            svg.setPointerCapture && svg.setPointerCapture(e.pointerId);
            setTmax(dialFromEvent(e));
            e.preventDefault();
        }
        function move(e) {
            if (!dragging) return;
            setTmax(dialFromEvent(e));
        }
        function up() { dragging = false; }

        svg.addEventListener('pointerdown', down);
        svg.addEventListener('pointermove', move);
        svg.addEventListener('pointerup', up);
        svg.addEventListener('pointercancel', up);
        svg.addEventListener('pointerleave', up);

        svg.addEventListener('keydown', function (e) {
            var k = e.key;
            if (k === 'ArrowRight' || k === 'ArrowUp') { setTmax(state.tmax + (k === 'ArrowUp' ? 1 : 0.5)); e.preventDefault(); }
            else if (k === 'ArrowLeft' || k === 'ArrowDown') { setTmax(state.tmax - (k === 'ArrowDown' ? 1 : 0.5)); e.preventDefault(); }
            else if (k === 'Home') { setTmax(DIAL.min); e.preventDefault(); }
            else if (k === 'End') { setTmax(DIAL.max); e.preventDefault(); }
        });
    }

    // ---------- canvas ----------
    var chart = $('chart');
    var cctx = chart.getContext('2d');
    var ecanvas = $('energy-canvas');
    var ectx = ecanvas.getContext('2d');

    function fitCanvas(c, ctx) {
        var dpr = window.devicePixelRatio || 1;
        var w = c.clientWidth || 400;
        var h = c.clientHeight || 150;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
            c.width = Math.round(w * dpr);
            c.height = Math.round(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { w: w, h: h };
    }

    function rgba(c, a) {
        var m = String(c).trim();
        if (m.charAt(0) === '#') {
            if (m.length === 4) m = '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3];
            return 'rgba(' + parseInt(m.substr(1, 2), 16) + ',' + parseInt(m.substr(3, 2), 16) + ',' + parseInt(m.substr(5, 2), 16) + ',' + a + ')';
        }
        return m;
    }

    function drawSpark(cv, arr, color, domain) {
        if (!cv || !cv.getContext) return;
        var ctx = cv.getContext('2d');
        var d = fitCanvas(cv, ctx);
        var w = d.w, h = d.h;
        ctx.clearRect(0, 0, w, h);
        if (!arr || arr.length < 2) return;

        var min, max;
        if (domain) { min = domain[0]; max = domain[1]; }
        else {
            min = Math.min.apply(null, arr); max = Math.max.apply(null, arr);
            if (max - min < 0.6) { var m = (min + max) / 2; min = m - 0.3; max = m + 0.3; }
        }
        var padY = 4, x0 = 3, x1 = w - 4;
        var pts = arr.map(function (v, i) {
            return [x0 + i / (arr.length - 1) * (x1 - x0),
                    h - padY - (v - min) / (max - min) * (h - padY * 2)];
        });

        var g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, rgba(color, .26));
        g.addColorStop(1, rgba(color, 0));
        ctx.beginPath();
        ctx.moveTo(pts[0][0], h);
        pts.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
        ctx.lineTo(pts[pts.length - 1][0], h);
        ctx.closePath();
        ctx.fillStyle = g;
        ctx.fill();

        ctx.beginPath();
        pts.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();

        var last = pts[pts.length - 1];
        ctx.beginPath();
        ctx.arc(last[0], last[1], 2.4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
    }

    function drawChart() {
        var d = fitCanvas(chart, cctx);
        var w = d.w, h = d.h;
        var M = { l: 30, r: 34, t: 8, b: 18 };
        var pw = Math.max(10, w - M.l - M.r);
        var ph = Math.max(10, h - M.t - M.b);

        cctx.clearRect(0, 0, w, h);
        if (hist.t.length < 2) return;

        // skala mengikuti data, bukan 20–40 penuh, biar variasi kelihatan
        var tMin = Math.floor(Math.min.apply(null, hist.t) - 1);
        var tMax = Math.ceil(Math.max.apply(null, hist.t) + 1);
        if (tMax - tMin < 4) { var mid = (tMin + tMax) / 2; tMin = Math.floor(mid - 2); tMax = Math.ceil(mid + 2); }

        var hMin = Math.max(15, Math.floor(Math.min.apply(null, hist.h) - 4));
        var hMax = Math.min(100, Math.ceil(Math.max.apply(null, hist.h) + 4));
        if (hMax - hMin < 12) { var hm = (hMin + hMax) / 2; hMin = Math.max(0, Math.floor(hm - 6)); hMax = Math.ceil(hm + 6); }

        var grid = 'rgba(255,255,255,.055)';
        var ink3 = cssVar('--ink-3');
        var amber = cssVar('--amber');
        var cool = cssVar('--cool');
        if (document.documentElement.getAttribute('data-theme') === 'light') {
            grid = 'rgba(20,22,28,.07)';
        }

        cctx.font = '500 9px ui-monospace, Consolas, monospace';
        cctx.lineWidth = 1;

        for (var i = 0; i <= 3; i++) {
            var y = M.t + (ph / 3) * i;
            cctx.strokeStyle = grid;
            cctx.beginPath();
            cctx.moveTo(M.l, y + .5);
            cctx.lineTo(M.l + pw, y + .5);
            cctx.stroke();

            cctx.fillStyle = amber;
            cctx.textAlign = 'right';
            cctx.fillText(Math.round(tMax - (i / 3) * (tMax - tMin)) + '°', M.l - 6, y + 3.5);

            cctx.fillStyle = cool;
            cctx.textAlign = 'left';
            cctx.fillText(Math.round(hMax - (i / 3) * (hMax - hMin)) + '%', M.l + pw + 6, y + 3.5);
        }

        cctx.fillStyle = ink3;
        cctx.textAlign = 'left';   cctx.fillText('-2 mnt', M.l, h - 4);
        cctx.textAlign = 'right';  cctx.fillText('sekarang', M.l + pw, h - 4);

        function series(arr, min, max, color, fillTop) {
            var pts = arr.map(function (v, i) {
                var x = M.l + (arr.length === 1 ? 1 : i / (MAX_POINTS - 1)) * pw;
                return [x, M.t + ph - ((v - min) / (max - min)) * ph];
            });

            var g = cctx.createLinearGradient(0, M.t, 0, M.t + ph);
            g.addColorStop(0, fillTop);
            g.addColorStop(1, 'transparent');
            cctx.beginPath();
            cctx.moveTo(pts[0][0], M.t + ph);
            pts.forEach(function (p) { cctx.lineTo(p[0], p[1]); });
            cctx.lineTo(pts[pts.length - 1][0], M.t + ph);
            cctx.closePath();
            cctx.fillStyle = g;
            cctx.fill();

            cctx.beginPath();
            pts.forEach(function (p, i2) { i2 ? cctx.lineTo(p[0], p[1]) : cctx.moveTo(p[0], p[1]); });
            cctx.strokeStyle = color;
            cctx.lineWidth = 2;
            cctx.lineJoin = 'round';
            cctx.lineCap = 'round';
            cctx.stroke();

            var last = pts[pts.length - 1];
            cctx.beginPath();
            cctx.arc(last[0], last[1], 8, 0, Math.PI * 2);
            cctx.fillStyle = color;
            cctx.globalAlpha = .16;
            cctx.fill();
            cctx.globalAlpha = 1;
            cctx.beginPath();
            cctx.arc(last[0], last[1], 3.2, 0, Math.PI * 2);
            cctx.fillStyle = color;
            cctx.fill();

            return pts;
        }

        series(hist.h, hMin, hMax, cool, 'rgba(88,166,255,.16)');
        series(hist.t, tMin, tMax, amber, 'rgba(245,166,35,.20)');

        // garis ambang suhu
        var ty = M.t + ph - ((state.tmax - tMin) / (tMax - tMin)) * ph;
        cctx.beginPath();
        cctx.setLineDash([4, 4]);
        cctx.moveTo(M.l, ty);
        cctx.lineTo(M.l + pw, ty);
        cctx.strokeStyle = 'rgba(255,90,43,.55)';
        cctx.lineWidth = 1;
        cctx.stroke();
        cctx.setLineDash([]);
    }

    function drawEnergy() {
        var d = fitCanvas(ecanvas, ectx);
        var w = d.w, h = d.h;
        ectx.clearRect(0, 0, w, h);
        if (hist.p.length < 2) return;

        var padL = 2, padR = 14, padT = 8, padB = 5;
        var maxV = Math.max(0.4, Math.max.apply(null, hist.p) * 1.12);
        var pts = hist.p.map(function (v, i) {
            var x = padL + (i / (hist.p.length - 1)) * (w - padL - padR);
            return [x, h - padB - (v / maxV) * (h - padT - padB)];
        });

        var g = ectx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, 'rgba(255,90,43,.30)');
        g.addColorStop(1, 'rgba(245,166,35,0)');
        ectx.beginPath();
        ectx.moveTo(pts[0][0], h - padB);
        pts.forEach(function (p) { ectx.lineTo(p[0], p[1]); });
        ectx.lineTo(pts[pts.length - 1][0], h - padB);
        ectx.closePath();
        ectx.fillStyle = g;
        ectx.fill();

        // garis dasar
        ectx.beginPath();
        ectx.moveTo(padL, h - padB + .5);
        ectx.lineTo(w - padR, h - padB + .5);
        ectx.strokeStyle = 'rgba(255,255,255,.07)';
        ectx.lineWidth = 1;
        ectx.stroke();

        var lg = ectx.createLinearGradient(0, 0, w, 0);
        lg.addColorStop(0, cssVar('--amber'));
        lg.addColorStop(1, cssVar('--ember'));
        ectx.beginPath();
        pts.forEach(function (p, i) { i ? ectx.lineTo(p[0], p[1]) : ectx.moveTo(p[0], p[1]); });
        ectx.strokeStyle = lg;
        ectx.lineWidth = 2;
        ectx.lineJoin = 'round';
        ectx.stroke();

        var last = pts[pts.length - 1];
        ectx.beginPath();
        ectx.arc(last[0], last[1], 7, 0, Math.PI * 2);
        ectx.fillStyle = cssVar('--ember');
        ectx.globalAlpha = .22;
        ectx.fill();
        ectx.globalAlpha = 1;
        ectx.beginPath();
        ectx.arc(last[0], last[1], 2.6, 0, Math.PI * 2);
        ectx.fillStyle = cssVar('--amber-2');
        ectx.fill();
    }

    function render() {
        syncMode();
        renderText();
        paintDial();
        drawChart();
        drawEnergy();
        var lo = Math.min.apply(null, hist.lm), hi = Math.max.apply(null, hist.lm);
        var pad = Math.max(0.35, (hi - lo) * 0.2);
        drawSpark($('spark-lm'), hist.lm, cssVar('--amber'), [lo - pad, hi + pad]);
        drawSpark($('spark-dht'), hist.h, cssVar('--cool'));
    }

    // ---------- event ----------
    function syncMode() {
        [].forEach.call(document.querySelectorAll('[data-mode]'), function (b) {
            var m = b.dataset.mode;
            b.setAttribute('aria-pressed', String(
                (m === 'auto' && state.auto) ||
                (m === 'manual' && !state.auto && (state.lamp || state.fan)) ||
                (m === 'off' && !state.auto && !state.lamp && !state.fan)
            ));
        });
    }

    function setManual() {
        if (state.auto) {
            state.auto = false;
            syncMode();
            toast('Mode <b>MANUAL</b> — perangkat nggak ikut sensor');
        }
    }

    function bind() {
        $('bright').addEventListener('input', function (e) {
            var v = parseInt(e.target.value, 10);
            local.scene = '';
            [].forEach.call(document.querySelectorAll('[data-scene]'), function (b) {
                b.setAttribute('aria-pressed', 'false');
            });
            if (v <= 0) {
                state.lamp = false;
                setManual();
            } else {
                local.bright = v;
                state.lamp = true;
                setManual();
            }
            renderText();
            save();
        });

        [].forEach.call(document.querySelectorAll('[data-scene]'), function (btn) {
            btn.addEventListener('click', function () {
                var map = { santai: 35, fokus: 75, terang: 100 };
                local.scene = btn.dataset.scene;
                local.bright = map[local.scene];
                state.lamp = true;
                [].forEach.call(document.querySelectorAll('[data-scene]'), function (b) {
                    b.setAttribute('aria-pressed', String(b === btn));
                });
                render();
                save();
                toast('Scene <b>' + btn.textContent + '</b> · ' + local.bright + '%');
            });
        });

        $('lamp-toggle').addEventListener('click', function () {
            state.lamp = !state.lamp;
            setManual();
            render();
            save();
        });

        $('fan-power').addEventListener('click', function () {
            state.fan = !state.fan;
            setManual();
            render();
            save();
        });

        [].forEach.call(document.querySelectorAll('[data-speed]'), function (btn) {
            btn.addEventListener('click', function () {
                local.speed = parseInt(btn.dataset.speed, 10);
                state.fan = true;
                setManual();
                [].forEach.call(document.querySelectorAll('[data-speed]'), function (b) {
                    b.setAttribute('aria-pressed', String(b === btn));
                });
                render();
                save();
            });
        });

        [].forEach.call(document.querySelectorAll('[data-mode]'), function (btn) {
            btn.addEventListener('click', function () {
                var m = btn.dataset.mode;
                if (m === 'auto') {
                    state.auto = true;
                    toast('Mode <b>AUTO</b> — kipas & lampu ikut ambang');
                } else if (m === 'manual') {
                    state.auto = false;
                    toast('Mode <b>MANUAL</b>');
                } else {
                    state.auto = false;
                    state.lamp = false;
                    state.fan = false;
                    toast('Semua perangkat <b>dimatikan</b>');
                }
                [].forEach.call(document.querySelectorAll('[data-mode]'), function (b) {
                    b.setAttribute('aria-pressed', String(b === btn));
                });
                syncMode();
                render();
                save();
            });
        });

        window.addEventListener('resize', function () { render(); });

        window.__onThemeChange = function () {
            syncMode();
            render();
        };
    }

    // ---------- jam ----------
    function clock() {
        var s = Math.floor((Date.now() - startTs) / 1000);
        var p = function (n) { return String(n).padStart(2, '0'); };
        $('uptime').textContent = p(Math.floor(s / 3600)) + ':' + p(Math.floor((s % 3600) / 60)) + ':' + p(s % 60);
        $('st-uptime').textContent = p(Math.floor(s / 60)) + ':' + p(s % 60);
    }

    function dateLine() {
        var d = new Date();
        var days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        $('today').textContent = days[d.getDay()] + ', ' + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
    }

    function syncModeButtons() {
        [].forEach.call(document.querySelectorAll('[data-mode]'), function (b) {
            var m = b.dataset.mode;
            b.setAttribute('aria-pressed', String(
                (m === 'auto' && state.auto) ||
                (m === 'manual' && !state.auto && (state.lamp || state.fan)) ||
                (m === 'off' && !state.auto && !state.lamp && !state.fan)
            ));
        });
        [].forEach.call(document.querySelectorAll('[data-speed]'), function (b) {
            b.setAttribute('aria-pressed', String(parseInt(b.dataset.speed, 10) === local.speed));
        });
        [].forEach.call(document.querySelectorAll('[data-scene]'), function (b) {
            b.setAttribute('aria-pressed', String(b.dataset.scene === local.scene));
        });
    }

    // ---------- boot ----------
    function boot() {
        load();
        buildTicks();
        bindDial();
        dateLine();

        $('bright').value = local.bright;
        syncModeButtons();

        for (var i = 0; i < MAX_POINTS; i++) step();
        booting = false;
        renderLog();
        bind();
        clock();
        render();

        setInterval(function () { step(); render(); }, TICK_MS);
        setInterval(clock, 1000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
