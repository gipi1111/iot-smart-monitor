/* Dark-only theme. No toggle — reference design is dark navy only. */
(function () {
    var KEY = 'ses-theme';
    var root = document.documentElement;

    function apply(theme) {
        root.setAttribute('data-theme', theme);
        // Trigger chart/any component redraw
        if (window.__onThemeChange) window.__onThemeChange();
    }

    function init() {
        // Always dark for this design
        apply('dark');
        try { localStorage.setItem(KEY, 'dark'); } catch (e) {}
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
