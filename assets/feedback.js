/* Halaman kritik & saran: simpan masukan di localStorage. */
(function () {
    'use strict';

    var KEY = 'ses-feedback-v1';
    var items = [];

    function $(id) { return document.getElementById(id); }

    function toast(msg) {
        var el = $('toast');
        if (!el) return;
        el.firstElementChild.innerHTML = msg;
        el.classList.add('show');
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
    }

    function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function load() {
        try {
            var raw = localStorage.getItem(KEY);
            items = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(items)) items = [];
        } catch (e) { items = []; }
    }

    function persist() {
        try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {}
    }

    function timeAgo(ts) {
        var s = Math.floor((Date.now() - ts) / 1000);
        if (s < 60) return 'baru saja';
        if (s < 3600) return Math.floor(s / 60) + ' menit lalu';
        if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
        return Math.floor(s / 86400) + ' hari lalu';
    }

    function render() {
        var list = $('fb-list');
        if (!list) return;

        $('fb-total').textContent = items.length;
        $('stat-count').textContent = items.length;

        if (!items.length) {
            $('stat-avg').textContent = '–';
            list.innerHTML = '<div class="empty">Belum ada masukan. Yang pertama ngisi bakal muncul di sini.</div>';
            return;
        }

        var scored = items.filter(function (x) { return typeof x.score === 'number'; });
        var avg = scored.length
            ? (scored.reduce(function (a, b) { return a + b.score; }, 0) / scored.length).toFixed(1)
            : '–';
        $('stat-avg').textContent = avg === '–' ? avg : avg + ' / 5';

        list.innerHTML = items.slice().reverse().map(function (x) {
            var meta = [x.role, timeAgo(x.at)].filter(Boolean).join(' · ');
            return '<div class="fb-item">' +
                '<div class="fb-item-top">' +
                '<span class="fb-name">' + esc(x.name) + '</span>' +
                (typeof x.score === 'number' ? '<span class="fb-score">' + x.score + '/5</span>' : '') +
                '</div>' +
                '<div class="fb-meta">' + esc(meta) + '</div>' +
                '<p class="fb-msg">' + esc(x.msg) + '</p>' +
                '</div>';
        }).join('');
    }

    function bind() {
        var msg = $('fb-msg');
        var nameEl = $('fb-name');
        var sendBtn = $('fb-send');

        function valid() {
            return !!(nameEl && nameEl.value.trim() && msg && msg.value.trim().length >= 5);
        }

        function syncSend() {
            if (sendBtn) sendBtn.disabled = !valid();
        }

        if (msg) {
            msg.addEventListener('input', function () {
                $('fb-count').textContent = msg.value.length;
                syncSend();
            });
        }
        if (nameEl) nameEl.addEventListener('input', syncSend);
        syncSend();

        var form = $('fb-form');
        if (form) {
            form.addEventListener('submit', function (e) {
                e.preventDefault();

                var name = $('fb-name').value.trim();
                var role = $('fb-role').value.trim();
                var text = $('fb-msg').value.trim();
                var picked = form.querySelector('input[name="score"]:checked');

                if (!name) { toast('Nama masih kosong'); $('fb-name').focus(); return; }
                if (!text) { toast('Isi kritik atau sarannya dulu'); $('fb-msg').focus(); return; }
                if (text.length < 5) { toast('Tulisannya masih kepepet, tambahin dikit'); $('fb-msg').focus(); return; }

                items.push({
                    name: name,
                    role: role || 'Pengguna',
                    score: picked ? parseInt(picked.value, 10) : null,
                    msg: text,
                    at: Date.now()
                });
                persist();

                form.reset();
                $('fb-count').textContent = '0';
                if (sendBtn) sendBtn.disabled = true;
                render();
                toast('Masukan tersimpan. Makasih, <b>' + esc(name.split(' ')[0]) + '</b>');
            });
        }

        var copy = $('fb-copy');
        if (copy) {
            copy.addEventListener('click', function () {
                var json = JSON.stringify(items, null, 2);
                if (!items.length) { toast('Belum ada masukan buat disalin'); return; }
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(json).then(function () {
                        toast('Semua masukan disalin sebagai JSON');
                    }, function () {
                        toast('Browser nolak akses clipboard');
                    });
                } else {
                    toast('Clipboard nggak tersedia di browser ini');
                }
            });
        }

        var clear = $('fb-clear');
        if (clear) {
            clear.addEventListener('click', function () {
                if (!items.length) { toast('Daftarnya memang masih kosong'); return; }
                if (!window.confirm('Hapus semua masukan yang tersimpan di browser ini?')) return;
                items = [];
                persist();
                render();
                toast('Semua masukan dihapus');
            });
        }
    }

    function boot() {
        load();
        bind();
        render();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
