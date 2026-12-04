/* Tema terang/gelap + tombol toggle. Dipakai di semua halaman. */
(function () {
    var KEY = 'ses-theme';
    var root = document.documentElement;

    function apply(theme) {
        root.setAttribute('data-theme', theme);
        var btn = document.getElementById('theme-toggle');
        if (btn) {
            var dark = theme === 'dark';
            btn.setAttribute('aria-label', dark ? 'Ganti ke tema terang' : 'Ganti ke tema gelap');
            btn.setAttribute('title', dark ? 'Tema terang' : 'Tema gelap');
            btn.setAttribute('aria-pressed', String(dark));
            var sun = btn.querySelector('[data-icon="sun"]');
            var moon = btn.querySelector('[data-icon="moon"]');
            var lbl = btn.querySelector('.lbl');
            if (sun) sun.style.display = dark ? 'block' : 'none';
            if (moon) moon.style.display = dark ? 'none' : 'block';
            if (lbl) lbl.textContent = dark ? 'Terang' : 'Gelap';
        }
        // chart & gauge ikut warna tema
        if (window.__onThemeChange) window.__onThemeChange();
    }

    function current() {
        return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    }

    function init() {
        var btn = document.getElementById('theme-toggle');
        if (btn) {
            btn.addEventListener('click', function () {
                var next = current() === 'dark' ? 'light' : 'dark';
                try { localStorage.setItem(KEY, next); } catch (e) {}
                apply(next);
            });
        }
        apply(current());
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
