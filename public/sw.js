// Shows Stepwise's daily review reminder and opens the app when it's tapped.
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : { title: 'Stepwise', body: 'Reviews are due.', url: '/' }
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url } }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((ws) => (ws.length ? ws[0].focus() : self.clients.openWindow(e.notification.data?.url || '/'))))
})
