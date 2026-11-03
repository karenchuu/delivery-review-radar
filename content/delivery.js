// foodpanda / Uber Eats 頁面：回報目前店家資訊，並在 SPA 換頁時通知背景。
(() => {
  const get = () => globalThis.RR_extract(document, location.href);
  let lastUrl = '';

  async function report() {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    let info = get();
    // SPA 載入較慢時重試幾次
    for (let i = 0; i < 6 && info.isStore && !(info.name && info.address); i++) { await new Promise((r) => setTimeout(r, 800)); info = get(); }
    chrome.runtime.sendMessage({ type: 'RR_STORE_CHANGED', store: info }).catch(() => {});
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type === 'RR_GET_STORE') { reply(get()); }
  });

  new MutationObserver(() => location.href !== lastUrl && setTimeout(report, 400)).observe(document, { subtree: true, childList: true });
  report();
})();
