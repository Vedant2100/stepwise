// Pictures for the illustrated video, drawn by FLUX.1 schnell (open weights,
// Apache 2.0) on its free Hugging Face Space, straight from the learner's
// browser. Each picture is shrunk to a small JPEG so a saved session stays light.
// A failure is reported to the caller; nothing is ever swapped in silently.

export const PICTURE_SPACE = 'https://black-forest-labs-flux-1-schnell.hf.space'
export const PICTURE_STYLE = 'Papercraft diorama made of layered cut paper, soft warm studio light, gentle muted colors, clean simple composition. No text, no letters, no numbers, no signs, no labels.'
const W = 832
const H = 640

// The Space answers "call" requests as a stream of events; the picture's
// address comes in the "complete" event.
export function parseCall(text) {
  const events = [...text.matchAll(/event: (\w+)\ndata: (.*)/g)].map((m) => [m[1], m[2]])
  const done = events.find(([e]) => e === 'complete')
  if (done) {
    const data = JSON.parse(done[1])
    const url = data?.[0]?.url
    if (!url) throw new Error('The picture service sent no picture.')
    return url
  }
  const err = events.find(([e]) => e === 'error')
  if (err) throw new Error(busyMessage(err[1]))
  throw new Error('The picture service didn’t finish.')
}

function busyMessage(raw = '') {
  if (/quota|limit|exceeded/i.test(raw)) return 'The free picture service has used up its free pictures for now.'
  return 'The picture service couldn’t draw this picture.'
}

async function shrink(blob, width = 640, quality = 0.72) {
  const bitmap = await createImageBitmap(blob)
  const h = Math.round((bitmap.height * width) / bitmap.width)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = h
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, h)
  return canvas.toDataURL('image/jpeg', quality)
}

export async function drawPicture(prompt, seed = 7, { fetcher = fetch, signal } = {}) {
  const res = await fetcher(`${PICTURE_SPACE}/gradio_api/call/infer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: [`${prompt} ${PICTURE_STYLE}`, seed, false, W, H, 4] }),
    signal,
  })
  if (!res.ok) throw new Error(res.status === 429 ? busyMessage('limit') : `The picture service answered ${res.status}.`)
  const { event_id: id } = await res.json()
  const stream = await fetcher(`${PICTURE_SPACE}/gradio_api/call/infer/${id}`, { signal })
  const url = parseCall(await stream.text())
  const img = await fetcher(url, { signal })
  if (!img.ok) throw new Error(`The picture couldn’t be fetched (${img.status}).`)
  return shrink(await img.blob())
}
