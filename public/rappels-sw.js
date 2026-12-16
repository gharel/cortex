// Réveillé par le relais, sans aucun contenu : les rappels à montrer sont lus sur l'appareil.
const ouvrir = () =>
  new Promise((ok, ko) => {
    const r = indexedDB.open('cortex-rappels', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('etat');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });

async function dus() {
  const bd = await ouvrir();
  return new Promise((ok, ko) => {
    const t = bd.transaction('etat', 'readwrite');
    const s = t.objectStore('etat');
    const l = s.get('etat');
    const r = [];
    l.onsuccess = () => {
      const e = l.result;
      if (!e) return;
      for (const x of e.rappels)
        if (x.quand <= Date.now() + 60000 && !e.montres[x.cle]) {
          e.montres[x.cle] = Date.now();
          r.push(x);
        }
      s.put(e, 'etat');
    };
    t.oncomplete = () => ok(r);
    t.onerror = () => ko(t.error);
  });
}

self.addEventListener('push', (ev) => {
  ev.waitUntil(
    (async () => {
      const l = await dus().catch(() => []);
      const icone = { icon: 'pwa-192x192.png', badge: 'pwa-64x64.png' };
      // iOS exige une notification à chaque réveil, même si le rappel vient d'un appareil pas encore synchronisé.
      if (!l.length) return self.registration.showNotification('Cortex', { ...icone, body: 'Un rappel est arrivé à échéance.', tag: 'cortex' });
      for (const r of l) await self.registration.showNotification(r.titre, { ...icone, body: r.chemin.replace(/\.md$/, ''), tag: r.cle, data: { chemin: r.chemin } });
    })(),
  );
});

self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  const chemin = ev.notification.data?.chemin;
  const url = new URL(chemin ? `./#note/${encodeURIComponent(chemin)}` : './#jour', self.registration.scope).href;
  ev.waitUntil(
    (async () => {
      const [f] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (!f) return self.clients.openWindow(url);
      await f.focus();
      f.postMessage({ type: 'ouvrir', hash: new URL(url).hash });
    })(),
  );
});
