// Recover when an open page asks for files from an older release.
(function () {
  'use strict';
  var KEY = 'app-update-reload-at';
  var WINDOW_MS = 60000;
  var reloading = false;
  var pattern = /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css for/i;

  function matches(value) {
    if (!value) return false;
    try { return pattern.test(String(value.message || value)); } catch (e) { return false; }
  }

  function limited(promise, ms) {
    return Promise.race([
      Promise.resolve(promise).catch(function () {}),
      new Promise(function (resolve) { setTimeout(resolve, ms); })
    ]);
  }

  function refreshAndReload() {
    if (reloading) return;
    reloading = true;
    var jobs = [];
    // Refresh the browser's cached HTML before reloading (GitHub Pages can cache it).
    try {
      var u = new URL(location.href); u.hash = '';
      jobs.push(limited(fetch(u.href, { cache: 'reload', credentials: 'same-origin' }).then(function (r) { return r.text(); }), 3000));
    } catch (e) {}
    try {
      if (navigator.serviceWorker) {
        jobs.push(limited(navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) { return r.update().catch(function () {}); }));
        }), 1500));
      }
    } catch (e) {}
    try {
      if (typeof globalThis.__nhyCloudFlush === 'function') {
        jobs.push(limited(globalThis.__nhyCloudFlush(), 3000));
      }
    } catch (e) {}
    Promise.all(jobs).then(function () { location.reload(); }, function () { location.reload(); });
  }

  function showBanner() {
    if (document.getElementById('chunk-recovery-banner')) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', showBanner, { once: true });
      return;
    }
    var box = document.createElement('div');
    box.id = 'chunk-recovery-banner';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;z-index:2147483647;top:0;left:0;right:0;padding:calc(10px + env(safe-area-inset-top,0px)) 12px 10px;background:#242424;color:#fff;text-align:center;font:16px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)';
    var button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Updating, tap to reload';
    button.style.cssText = 'background:transparent;color:inherit;border:0;padding:10px 16px;font:inherit;font-weight:600;cursor:pointer;min-height:44px';
    button.addEventListener('click', function () {
      try { sessionStorage.setItem(KEY, String(Date.now())); } catch (e) {}
      refreshAndReload();
    });
    box.appendChild(button);
    var help = document.createElement('div');
    help.textContent = 'The app could not finish loading. Tap above to try again.';
    help.style.fontSize = '14px';
    box.appendChild(help);
    document.body.appendChild(box);
  }

  function recover() {
    if (reloading) return;
    var now = Date.now();
    try {
      var previous = Number(sessionStorage.getItem(KEY));
      if (previous && now - previous < WINDOW_MS) { showBanner(); return; }
      sessionStorage.setItem(KEY, String(now));
      // Without a persistent guard, an automatic reload could loop.
      if (sessionStorage.getItem(KEY) !== String(now)) { showBanner(); return; }
    } catch (e) {
      showBanner();
      return;
    }
    refreshAndReload();
  }

  window.addEventListener('vite:preloadError', function (event) {
    // Vite also reports errors thrown while a loaded module runs. Only recover from loading failures.
    if (!event.payload || matches(event.payload)) recover();
  });
  window.addEventListener('unhandledrejection', function (event) {
    if (matches(event.reason)) recover();
  });
  window.addEventListener('error', function (event) {
    if (matches(event.error || event.message)) { recover(); return; }
    // The initial entry script can also be missing after a release.
    var t = event.target;
    if (t && t.tagName === 'SCRIPT' && t.type === 'module' && t.src) {
      try {
        var u = new URL(t.src, location.href);
        if (u.origin === location.origin && u.pathname.indexOf('/assets/') === 0) recover();
      } catch (e) {}
    }
  }, true);
})();
