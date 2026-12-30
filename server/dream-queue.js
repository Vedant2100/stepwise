// Per-account opt-in registry. The cron never scans unrelated account data.
// A rotating cursor keeps daily processing fair without a global source queue.
const USERS = 'dream:users'
export async function registerDreamUser(store, userId) {
  for (let i = 0; i < 5; i++) {
    const cur = (await store.get(USERS)) ?? { version: 0, items: [] }
    if (cur.items.includes(userId)) return true
    if (await store.swapIfVersion(USERS, cur.version, { version: cur.version + 1, items: [...cur.items, userId] })) return true
  }
  return false
}

export async function forgetDreamUser(store, userId) {
  for (let i = 0; i < 5; i++) {
    const cur = (await store.get(USERS)) ?? { version: 0, items: [] }
    if (!cur.items.includes(userId)) return true
    if (await store.swapIfVersion(USERS, cur.version, { version: cur.version + 1, items: cur.items.filter((id) => id !== userId) })) return true
  }
  return false
}

export async function dreamUsers(store) {
  return (await store.get(USERS))?.items ?? []
}
