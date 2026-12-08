/* 由预览页按需注入到各个 iframe，用于同步滚动 */
(() => {
  const CH = 'viewport-mount';
  if (window.top === window) return;
  if (window.__vmScrollBridge) {
    window.parent.postMessage({ ch: CH, type: 'ready' }, '*');
    return;
  }
  window.__vmScrollBridge = true;

  let suppress = 0;
  let scheduled = false;

  window.parent.postMessage({ ch: CH, type: 'ready' }, '*');

  function maxScroll() {
    const doc = document.scrollingElement || document.documentElement;
    if (!doc) return 0;
    return Math.max(0, doc.scrollHeight - window.innerHeight);
  }

  window.addEventListener(
    'scroll',
    () => {
      if (suppress > 0 || scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const max = maxScroll();
        if (!max) return;
        window.parent.postMessage(
          { ch: CH, type: 'scroll', ratio: Math.min(1, Math.max(0, window.scrollY / max)) },
          '*'
        );
      });
    },
    { passive: true }
  );

  window.addEventListener(
    'wheel',
    (event) => {
      if (!event.shiftKey) return;
      const raw = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      if (!raw) return;
      const delta = event.deltaMode === 1 ? raw * 32 : event.deltaMode === 2 ? raw * window.innerHeight : raw;
      event.preventDefault();
      window.parent.postMessage({ ch: CH, type: 'pan-x', delta }, '*');
    },
    { passive: false }
  );

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const data = event.data;
    if (!data || data.ch !== CH || data.type !== 'scroll') return;
    const max = maxScroll();
    suppress++;
    window.scrollTo(window.scrollX, data.ratio * max);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        suppress = Math.max(0, suppress - 1);
      });
    });
  });
})();
