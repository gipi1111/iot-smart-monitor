/* ============================================================
   Dashboard: simulator sensor, single SVG speedometer, chart, controls.
   ============================================================ */
(function () {
    'use strict';

    var LS_KEY = 'ses-state-v2';
    var MAX_POINTS = 60;      // 60 points x 2 sec = 2 minutes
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

    // ---------- persistence ----------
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

    // ---------- single speedometer (SVG) ----------
    var MIN_TEMP = 20;
    var MAX_TEMP = 35;
    var SWEEP_DEG = 180;   // 180° arc (180 to 0 deg in SVG coords)
    var START_DEG = 180;   // leftmost
    var END_DEG = 0;       // rightmost
    var R = 100;           // radius in viewBox units (240x240)
    var arcAnim = { current: 0, target: 0, start: 0, duration: 320 }; // ms

    function degToRad(d) { return d * Math.PI / 180; }

    function valueToAngle(v) {
        v = Math.min(MAX_TEMP, Math.max(MIN_TEMP, v));
        var pct = (v - MIN_TEMP) / (MAX_TEMP - MIN_TEMP);
        return START_DEG - pct * SWEEP_DEG;  // clockwise in SVG
    }

    function drawTicks() {
        var g = $('dial-ticks');
        if (!g) return;
        g.innerHTML = '';

        // 16 ticks: 0..15, every 4 is major (20, 25, 30, 35)
        for (var i = 0; i <= 15; i++) {
            var val = MIN_TEMP + (i / 15) * (MAX_TEMP - MIN_TEMP);
            var angle = valueToAngle(val);
            var rad = degToRad(angle);
            var isMajor = i % 4 === 0;

            var inner = isMajor ? 80 : 87;
            var outer = 96;

            var x1 = 120 + Math.cos(rad) * inner;
            var y1 = 120 + Math.sin(rad) * inner;
            var x2 = 120 + Math.cos(rad) * outer;
            var y2 = 120 + Math.sin(rad) * outer;

            var line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('x1', x1.toFixed(2));
            line.setAttribute('y1', y1.toFixed(2));
            line.setAttribute('x2', x2.toFixed(2));
            line.setAttribute('y2', y2.toFixed(2));
            line.setAttribute('class', 'dial-tick' + (isMajor ? ' major' : ''));
            line.setAttribute('stroke', 'var(--color-ink-subtle)');
            line.setAttribute('stroke-width', isMajor ? '2' : '1');
            line.setAttribute('stroke-linecap', 'round');
            g.appendChild(line);

            if (isMajor) {
                var labelR = 110;
                var lx = 120 + Math.cos(rad) * labelR;
                var ly = 120 + Math.sin(rad) * labelR + 3; // baseline adjust
                var text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                text.setAttribute('x', lx.toFixed(2));
                text.setAttribute('y', ly.toFixed(2));
                text.setAttribute('text-anchor', 'middle');
                text.setAttribute('dominant-baseline', 'central');
                text.setAttribute('fill', 'var(--color-ink-subtle)');
                text.setAttribute('font-family', 'var(--font-mono)');
                text.setAttribute('font-size', '9');
                text.setAttribute('font-weight', '600');
                text.setAttribute('letter-spacing', '0.08em');
                text.textContent = Math.round(val).toString();
                g.appendChild(text);
            }
        }
    }

    function updateDial() {
        var avgTemp = (state.tLm + state.tDht) / 2;
        var angle = valueToAngle(avgTemp);
        var rad = degToRad(angle);

        // update arc (stroke-dasharray) - animated
        var arc = $('dial-arc');
        if (arc) {
            var pct = (avgTemp - MIN_TEMP) / (MAX_TEMP - MIN_TEMP);
            var totalLen = Math.PI * R;
            var targetLen = totalLen * pct;
            console.log('[dial] avgTemp:', avgTemp.toFixed(2), 'targetLen:', targetLen.toFixed(2), 'current:', arcAnim.current.toFixed(2), 'raf:', arcAnim.raf);
            if ($('debug-dial')) $('debug-dial').textContent = 't:' + targetLen.toFixed(1) + ' c:' + arcAnim.current.toFixed(1) + ' raf:' + (arcAnim.raf ? 'y' : 'n');
            arcAnim.target = targetLen;
            arcAnim.start = performance.now();
            // start animation loop if not already running
            if (!arcAnim.raf) animateArc();
        }

        // update needle rotation
        var needle = $('dial-needle');
        if (needle) {
            needle.setAttribute('transform', 'translate(120,120) rotate(' + angle.toFixed(2) + ')');
        }

        // update center value
        var valEl = $('dial-val');
        if (valEl) valEl.textContent = avgTemp.toFixed(1);

        // update mode badge
        var modeEl = $('dial-mode');
        if (modeEl) {
            modeEl.textContent = state.auto ? 'AUTO' : 'MANUAL';
            modeEl.className = 'mode text-subtle text-xs tracking-widest' + (state.auto ? '' : ' text-amber');
        }

        // update cap
        var capEl = $('dial-cap');
        if (capEl) {
            var status = gaugeStatus(avgTemp);
            capEl.textContent = status[0];
            capEl.className = 'cap text-subtle text-xs ' + status[1];
        }

        // update stat strip
        if ($('stat-lm')) $('stat-lm').textContent = state.tLm.toFixed(1) + '°C';
        if ($('stat-dht')) $('stat-dht').textContent = state.tDht.toFixed(1) + '°C';
        if ($('stat-avg')) $('stat-avg').textContent = avgTemp.toFixed(1) + '°C';
        if ($('stat-hum')) $('stat-hum').textContent = state.hum.toFixed(0) + '%';

        // update diff
        var diff = Math.abs(state.tLm - state.tDht);
        if ($('diff-val')) $('diff-val').textContent = diff.toFixed(1);
    }

    function animateArc() {
        var arc = $('dial-arc');
        if (!arc) return;
        var now = performance.now();
        var elapsed = now - arcAnim.start;
        var progress = Math.min(1, elapsed / arcAnim.duration);
        // ease-out cubic
        var eased = 1 - Math.pow(1 - progress, 3);
        var currentLen = arcAnim.current + (arcAnim.target - arcAnim.current) * eased;
        // Debug: update a visible element
        if ($('debug-arc')) $('debug-arc').textContent = 'p:' + progress.toFixed(3) + ' c:' + currentLen.toFixed(2);
        arc.setAttribute('stroke-dasharray', currentLen.toFixed(2) + ', ' + (Math.PI * R).toFixed(2));
        if (progress < 1) {
            arcAnim.raf = requestAnimationFrame(animateArc);
        } else {
            arcAnim.current = arcAnim.target;
            arcAnim.raf = null;
        }
    }

    function gaugeStatus(v) {
        if (v >= state.tmax) return ['LEWAT BATAS', 'text-ember'];
        if (v >= state.tmax - 2) return ['MENDEKATI BATAS', 'text-amber'];
        return ['NORMAL', 'text-emerald'];
    }

    // ---------- chart ----------
    var canvas = $('chart');
    var ctx = canvas ? canvas.getContext('2d') : null;
    var hoverX = null;

    function fitCanvas() {
        if (!canvas) return;
        var dpr = window.devicePixelRatio || 1;
        var w = canvas.clientWidth || 600;
        var h = canvas.clientHeight || 200;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawChart() {
        if (!ctx) return;
        var w = canvas.clientWidth || 600;
        var h = canvas.clientHeight || 200;
        var M = { l: 34, r: 40, t: 10, b: 22 };
        var pw = Math.max(10, w - M.l - M.r);
        var ph = Math.max(10, h - M.t - M.b);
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

        // crosshair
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
            if (ctx.roundRect) ctx.roundRect(bx, M.t, tw, 18, 4);
            else ctx.rect(bx, M.t, tw, 18);
            ctx.fill();
            ctx.fillStyle = cssVar('--panel');
            ctx.textAlign = 'center';
            ctx.fillText(label, bx + tw / 2, M.t + 12.5);
        }
    }

    // ---------- render ----------
    function render() {
        // update dial (single speedometer)
        updateDial();

        // status panel
        var dashTemp = $('dash-temp');
        if (dashTemp) dashTemp.textContent = ((state.tLm + state.tDht) / 2).toFixed(1) + '°C';

        var dashHum = $('dash-hum');
        if (dashHum) dashHum.textContent = state.hum.toFixed(0) + '%';

        var lampEl = $('lamp-status');
        if (lampEl) {
            lampEl.textContent = state.lamp ? 'ON' : 'OFF';
            lampEl.className = 'value badge badge-warn';
        }

        var fanEl = $('fan-status');
        if (fanEl) {
            fanEl.textContent = state.fan ? 'ON' : 'OFF';
            fanEl.className = 'value badge badge-cool';
        }

        var autoEl = $('auto-status');
        if (autoEl) {
            autoEl.textContent = state.auto ? 'AUTO' : 'MANUAL';
            autoEl.className = 'value badge ' + (state.auto ? 'badge-normal' : 'badge-warn');
        }

        if ($('sw-lamp')) $('sw-lamp').checked = state.lamp;
        if ($('sw-fan')) $('sw-fan').checked = state.fan;
        if ($('last-update')) {
            $('last-update').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
        }

        // chart summary
        if (hist.t.length > 0 && $('stat-min')) {
            $('stat-min').textContent = Math.min.apply(null, hist.t).toFixed(1) + ' °C';
            $('stat-max').textContent = Math.max.apply(null, hist.t).toFixed(1) + ' °C';
            var avg = hist.t.reduce(function (a, b) { return a + b; }, 0) / hist.t.length;
            $('stat-avg').textContent = avg.toFixed(1) + ' °C';
            $('stat-hum').textContent = state.hum.toFixed(0) + ' %';
        }

        drawChart();
    }

    // ---------- events ----------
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

        // chart crosshair
        if (canvas) {
            function pos(e) {
                var r = canvas.getBoundingClientRect();
                var x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
                return x;
            }
            canvas.addEventListener('pointermove', function (e) { hoverX = pos(e); drawChart(); });
            canvas.addEventListener('pointerdown', function (e) { hoverX = pos(e); drawChart(); });
            canvas.addEventListener('pointerleave', function () { hoverX = null; drawChart(); });
        }

        // theme change -> re-render
        window.__onThemeChange = function () { render(); };
    }

    // ---------- boot ----------
    function boot() {
        load();

        // init inputs
        if ($('in-tmax')) $('in-tmax').value = state.tmax;
        if ($('in-hmax')) $('in-hmax').value = state.hmax;

        // warm up history
        for (var i = 0; i < MAX_POINTS; i++) step();

        drawTicks();
        fitCanvas();
        bind();
        render();

        // init arc animation to current value (no animation on first load)
        var avgTemp = (state.tLm + state.tDht) / 2;
        var pct = (avgTemp - MIN_TEMP) / (MAX_TEMP - MIN_TEMP);
        var totalLen = Math.PI * R;
        var initialLen = totalLen * pct;
        arcAnim.current = initialLen;
        arcAnim.target = initialLen;
        if ($('dial-arc')) {
            $('dial-arc').setAttribute('stroke-dasharray', initialLen.toFixed(2) + ', ' + totalLen.toFixed(2));
        }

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
