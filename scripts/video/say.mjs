// Reads each line aloud with the voice the app uses (Kokoro, af_heart).
// Run from a folder where kokoro-js is installed: node say.mjs lines.json outdir
import { KokoroTTS } from 'kokoro-js'
import { readFileSync } from 'node:fs'
const lines = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' })
for (const [i, text] of lines.entries()) {
  const audio = await tts.generate(text, { voice: 'af_heart' })
  await audio.save(`${process.argv[3]}/say${i}.wav`)
  console.log(`said ${i + 1}/${lines.length}`)
}
