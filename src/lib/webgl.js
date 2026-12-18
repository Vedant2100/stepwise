let drawable
export const cantDrawMap = () => { drawable = false }
export function canDrawMap() {
  if (drawable === undefined) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2')
      drawable = Boolean(gl)
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch { drawable = false }
  }
  return drawable
}
