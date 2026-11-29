// Mesure le temps d'affichage d'une page comme le fait Google (PageSpeed / Lighthouse),
// avec le Chrome installé sur la machine, sans rien télécharger.
//
//   node scripts/mesure-vitesse.mjs                       → le site en ligne, 3 passages
//   node scripts/mesure-vitesse.mjs http://localhost:3000/fr 5
//
// Deux profils : « mobile 4G » (réseau lent 1,6 Mb/s + 150 ms, processeur ralenti ×4,
// les réglages de Google pour le mobile) et « ordinateur » (10 Mb/s + 40 ms).
// Chiffre clé : LCP = moment où le plus gros élément visible (titre, image) est affiché.
// Objectif MyAppFactory : LCP ≤ 2 s sur mobile 4G.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? 'https://www.myappfactory.site/fr';
const runs = Number(process.argv[3] ?? 3);
const OBJECTIF_MS = 2000;
const PORT = 9333;

const PROFILS = {
  mobile: {
    nom: 'Mobile 4G',
    latency: 150,
    down: 1.6e6 / 8,
    up: 750e3 / 8,
    cpu: 4,
    width: 412,
    height: 823,
    dpr: 1.75,
    mobile: true,
    ua: 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  },
  ordinateur: {
    nom: 'Ordinateur',
    latency: 40,
    down: 10e6 / 8,
    up: 10e6 / 8,
    cpu: 1,
    width: 1350,
    height: 940,
    dpr: 1,
    mobile: false,
  },
};

function trouverChrome() {
  const candidats = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const trouve = candidats.find((c) => c && existsSync(c));
  if (!trouve) throw new Error('Chrome introuvable : indiquer son chemin dans CHROME_PATH.');
  return trouve;
}

// Petit client du protocole DevTools (WebSocket natif de Node 22).
async function connecter(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, ko) => {
    ws.onopen = ok;
    ws.onerror = ko;
  });
  let id = 0;
  const attente = new Map();
  const ecouteurs = new Set();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && attente.has(msg.id)) {
      const { ok, ko } = attente.get(msg.id);
      attente.delete(msg.id);
      msg.error ? ko(new Error(msg.error.message)) : ok(msg.result);
    } else if (msg.method) {
      ecouteurs.forEach((f) => f(msg));
    }
  };
  return {
    send: (method, params = {}, sessionId) =>
      new Promise((ok, ko) => {
        const i = ++id;
        attente.set(i, { ok, ko });
        ws.send(JSON.stringify({ id: i, method, params, sessionId }));
      }),
    on: (f) => ecouteurs.add(f),
    off: (f) => ecouteurs.delete(f),
    close: () => ws.close(),
  };
}

// Injecté dans la page avant tout chargement : relève LCP, décalages de mise en page et tâches longues.
const SONDE = `
window.__lcp = [];
new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp.push({
  t: e.startTime,
  el: e.element ? e.element.tagName.toLowerCase() + ' « ' + (e.element.textContent || '').trim().slice(0, 50) + ' »' : '',
  url: e.url || '' }); }).observe({ type: 'largest-contentful-paint', buffered: true });
window.__cls = 0;
window.__sauts = {};
new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) {
  window.__cls += e.value;
  for (const src of e.sources || []) {
    const n = src.node;
    if (!n || !n.tagName) continue;
    const nom = n.tagName.toLowerCase() + ' « ' + (n.textContent || '').trim().slice(0, 40) + ' »';
    window.__sauts[nom] = (window.__sauts[nom] || 0) + e.value;
  }
} }).observe({ type: 'layout-shift', buffered: true });
window.__blocage = 0;
new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__blocage += Math.max(0, e.duration - 50); })
  .observe({ type: 'longtask', buffered: true });
`;

async function mesurer(navigateur, profil) {
  const { browserContextId } = await navigateur.send('Target.createBrowserContext');
  const { targetId } = await navigateur.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await navigateur.send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => navigateur.send(m, p, sessionId);

  const octets = { script: 0, image: 0, police: 0, style: 0, page: 0, media: 0, autre: 0 };
  const types = new Map();
  const ecoute = (msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Network.responseReceived') types.set(msg.params.requestId, msg.params.type);
    if (msg.method === 'Network.loadingFinished') {
      const t = types.get(msg.params.requestId);
      const cle =
        { Script: 'script', Image: 'image', Font: 'police', Stylesheet: 'style', Document: 'page', Media: 'media' }[t] ??
        'autre';
      octets[cle] += msg.params.encodedDataLength;
    }
  };
  navigateur.on(ecoute);

  await s('Page.enable');
  await s('Network.enable');
  await s('Network.setCacheDisabled', { cacheDisabled: true });
  await s('Network.emulateNetworkConditions', {
    offline: false,
    latency: profil.latency,
    downloadThroughput: profil.down,
    uploadThroughput: profil.up,
  });
  await s('Emulation.setCPUThrottlingRate', { rate: profil.cpu });
  await s('Emulation.setDeviceMetricsOverride', {
    width: profil.width,
    height: profil.height,
    deviceScaleFactor: profil.dpr,
    mobile: profil.mobile,
  });
  if (profil.ua) await s('Emulation.setUserAgentOverride', { userAgent: profil.ua });
  await s('Page.addScriptToEvaluateOnNewDocument', { source: SONDE });

  const charge = new Promise((ok) => {
    const f = (msg) => {
      if (msg.sessionId === sessionId && msg.method === 'Page.loadEventFired') {
        navigateur.off(f);
        ok();
      }
    };
    navigateur.on(f);
  });
  await s('Page.navigate', { url });
  await Promise.race([charge, new Promise((ok) => setTimeout(ok, 60000))]);
  await new Promise((ok) => setTimeout(ok, 4000)); // laisse le LCP se stabiliser

  const { result } = await s('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const n = performance.getEntriesByType('navigation')[0];
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      return { ttfb: n.responseStart, fcp: fcp ? fcp.startTime : null, lcp: window.__lcp.at(-1) || null,
               cls: window.__cls, blocage: window.__blocage, chargement: n.loadEventEnd,
               sauts: Object.entries(window.__sauts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k) };
    })()`,
  });
  navigateur.off(ecoute);
  await navigateur.send('Target.disposeBrowserContext', { browserContextId });
  return { ...result.value, octets };
}

const mediane = (valeurs) => {
  const v = valeurs.filter((x) => x != null).sort((a, b) => a - b);
  return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
};
const sec = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(2)} s`);
const ko = (o) => `${Math.round(o / 1024)} Ko`;

const dossier = mkdtempSync(join(tmpdir(), 'mesure-vitesse-'));
const chrome = spawn(
  trouverChrome(),
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${dossier}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

try {
  let wsUrl;
  for (let i = 0; i < 50 && !wsUrl; i++) {
    await new Promise((ok) => setTimeout(ok, 200));
    wsUrl = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      .then((r) => r.json())
      .then((j) => j.webSocketDebuggerUrl)
      .catch(() => null);
  }
  if (!wsUrl) throw new Error('Chrome ne répond pas.');
  const navigateur = await connecter(wsUrl);

  console.log(`\nPage mesurée : ${url}  (${runs} passages par profil, médiane)\n`);
  for (const profil of Object.values(PROFILS)) {
    const resultats = [];
    for (let i = 0; i < runs; i++) resultats.push(await mesurer(navigateur, profil));
    const lcp = mediane(resultats.map((r) => r.lcp?.t));
    const dernier = resultats.at(-1);
    const total = Object.values(dernier.octets).reduce((a, b) => a + b, 0);
    const verdict = lcp == null ? '?' : lcp <= OBJECTIF_MS ? 'OK' : 'TROP LENT';
    console.log(`== ${profil.nom} ==`);
    console.log(`  Réponse du serveur (TTFB)        ${sec(mediane(resultats.map((r) => r.ttfb)))}`);
    console.log(`  Premier affichage (FCP)          ${sec(mediane(resultats.map((r) => r.fcp)))}`);
    console.log(`  Contenu principal affiché (LCP)  ${sec(lcp)}   objectif ${sec(OBJECTIF_MS)} → ${verdict}`);
    console.log(`  Élément du LCP                   ${dernier.lcp?.el || dernier.lcp?.url || '—'}`);
    console.log(`  Blocage du processeur            ${Math.round(mediane(resultats.map((r) => r.blocage)))} ms`);
    const cls = mediane(resultats.map((r) => r.cls));
    console.log(`  Décalages de mise en page (CLS)  ${cls.toFixed(3)}   objectif 0.100 → ${cls <= 0.1 ? 'OK' : 'TROP'}`);
    if (cls > 0.1) console.log(`  Éléments qui bougent             ${dernier.sauts.join(' | ')}`);
    console.log(
      `  Poids téléchargé                 ${ko(total)}  (` +
        Object.entries(dernier.octets)
          .filter(([, o]) => o > 0)
          .map(([k, o]) => `${k} ${ko(o)}`)
          .join(', ') +
        ')\n',
    );
  }
  navigateur.close();
} finally {
  chrome.kill();
  await new Promise((ok) => setTimeout(ok, 500));
  rmSync(dossier, { recursive: true, force: true });
}
