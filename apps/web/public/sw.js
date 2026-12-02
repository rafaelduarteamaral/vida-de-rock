// Service worker mínimo: deixa o RockVita ser instalado como aplicativo e abre o jogo ao tocar num aviso.
// Não guarda nada em cache (o jogo é on-line e cada versão nova precisa chegar na hora).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* rede normal */ });
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('/');
  }));
});
