// Talks to the ChatGPT sign-in on the local server (bin/stepwise.mjs). Elsewhere status() is null.
async function call(method, body, query = '') {
  const res = await fetch(`/api/chatgpt${query}`, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body && JSON.stringify(body) })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.error || 'Couldn’t reach the local Stepwise server.')
  return data
}

export const chatgptStatus = () => call('GET').then((s) => (s.local ? s : null), () => null)
export const chatgptModels = () => call('GET', null, '?models=1').then((d) => d.models)
export const chatgptSignIn = async () => { location.href = (await call('POST', { action: 'start' })).url }
export const chatgptSignOut = () => call('POST', { action: 'signout' })
export const chatgptSetModels = (models) => call('POST', { action: 'models', models })
