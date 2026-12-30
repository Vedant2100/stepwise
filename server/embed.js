// The same small sentence model World uses in the browser (src/lib/embed.worker.js),
// run here for the scheduled pass. It downloads once per cold start into /tmp.
const MODEL = 'Xenova/all-MiniLM-L6-v2'
let run = null

export async function embedTexts(texts) {
  run ??= import('@huggingface/transformers').then(({ pipeline, env }) => {
    env.cacheDir = process.env.STEPWISE_MODEL_CACHE || '/tmp/stepwise-models'
    env.allowLocalModels = false
    return pipeline('feature-extraction', MODEL, { dtype: 'q8' })
  })
  const embed = await run
  const out = []
  for (let i = 0; i < texts.length; i += 64) {
    const got = await embed(texts.slice(i, i + 64), { pooling: 'mean', normalize: true })
    const dim = got.dims.at(-1)
    for (let k = 0; k < got.dims[0]; k++) out.push(got.data.slice(k * dim, (k + 1) * dim))
  }
  return out
}
