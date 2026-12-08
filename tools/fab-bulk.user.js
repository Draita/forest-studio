// ==UserScript==
// @name         Fab bulk download (Forest Studio assets)
// @namespace    forest-studio
// @version      0.1
// @description  Lists owned Fab/Megascans assets matching keywords and downloads them one by one, using your own logged-in session.
// @match        https://www.fab.com/*
// @grant        none
// ==/UserScript==
// Status: the library list and listing endpoints are known; DOWNLOAD_INFO below is UNVERIFIED.
// If downloads fail: DevTools > Network, click Download on one asset in Fab, copy the request URL that returns
// the file link, and put its pattern in DOWNLOAD_INFO. Never touches passwords; it only reuses the page's cookies.
(() => {
  const KEYWORDS = /snow|footprint|trampled|ice|frost|frozen|bark|reed|grass|weed|branch|twig|rock|log|stump/i;
  const FORMAT = /gltf|glb/i;   // preferred format; falls back to the first one offered
  const DELAY = 2500;           // ms between requests, be gentle
  const DOWNLOAD_INFO = (uid, fmt, file) => `/i/listings/${uid}/asset-formats/${fmt}/files/${file}/download-info`; // UNVERIFIED

  const csrf = () => document.cookie.match(/fab_csrftoken=([^;]+)/)?.[1] ?? '';
  const api = async (url, opt = {}) => {
    const r = await fetch(url, { credentials: 'include', ...opt, headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-CsrfToken': csrf(), Accept: 'application/json', ...opt.headers } });
    if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json();
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const ui = document.createElement('div');
  ui.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99999;width:380px;max-height:60vh;display:flex;flex-direction:column;gap:6px;padding:10px;background:#16181a;color:#e6e6e6;font:12px monospace;border:1px solid #444;border-radius:8px';
  ui.innerHTML = '<b>Fab bulk download</b><div><button id="fbScan">Scan library</button> <button id="fbGo" disabled>Download checked</button></div><div id="fbList" style="overflow:auto;flex:1"></div><pre id="fbLog" style="margin:0;max-height:120px;overflow:auto;white-space:pre-wrap"></pre>';
  document.body.append(ui);
  const $ = id => ui.querySelector('#' + id), log = m => { $('fbLog').textContent += m + '\n'; $('fbLog').scrollTop = 1e9; console.log('[fab-bulk]', m); };
  let items = [];

  $('fbScan').onclick = async () => {
    items = []; $('fbList').textContent = ''; let cursor = '';
    try {
      do { // owned assets, paged
        const d = await api(`/i/library/entitlements/search?count=100${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
        for (const r of d.results ?? []) { const l = r.listing ?? r.capabilities?.listing ?? r, uid = l.uid ?? r.uid, title = l.title ?? r.title ?? uid; if (uid && KEYWORDS.test(title)) items.push({ uid, title }); }
        cursor = d.cursors?.next ?? d.next ?? ''; await sleep(400);
      } while (cursor);
    } catch (e) { log('Scan failed: ' + e.message); }
    $('fbList').innerHTML = items.map((it, i) => `<label style="display:block"><input type="checkbox" data-i="${i}" checked> ${it.title.replace(/</g, '&lt;')}</label>`).join('');
    $('fbGo').disabled = !items.length; log(`${items.length} matching assets`);
  };

  $('fbGo').onclick = async () => {
    const pick = [...ui.querySelectorAll('input[data-i]:checked')].map(c => items[c.dataset.i]);
    for (const it of pick) {
      try {
        const f = await api(`/i/listings/${it.uid}/asset-formats`), formats = Array.isArray(f) ? f : f.results ?? [];
        const fmt = formats.find(x => FORMAT.test(x.assetFormatType?.code ?? x.code ?? '')) ?? formats[0];
        if (!fmt) { log('No formats: ' + it.title); continue; }
        const code = fmt.assetFormatType?.code ?? fmt.code, files = fmt.files ?? [];
        // smallest texture set: prefer a 1K/2K file when several resolutions are listed
        const file = files.find(x => /1k/i.test(x.name ?? '')) ?? files.find(x => /2k/i.test(x.name ?? '')) ?? files[0];
        if (!file) { log(`No files for ${it.title} (${code})`); continue; }
        const info = await api(DOWNLOAD_INFO(it.uid, code, file.uid));
        const url = info.downloadUrl ?? info.url ?? info.downloadInfo?.[0]?.downloadUrl;
        if (!url) { log('No download URL in response for ' + it.title + ': ' + JSON.stringify(info).slice(0, 200)); continue; }
        Object.assign(document.createElement('a'), { href: url, download: '' }).click(); log('OK ' + it.title);
      } catch (e) { log(`FAIL ${it.title}: ${e.message}`); }
      await sleep(DELAY);
    }
    log('Done. Unzip into one folder, then: python tools/convert.py <folder>');
  };
})();
