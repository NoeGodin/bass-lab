const PCM_MAX = 0x7fff;
/** En octets : l'en-tête, puis un échantillon stéréo 16 bits. */
export const WAV_HEADER = 44;
export const WAV_FRAME = 4;

export function encodeWav(chunks, frames, rate) {
  const blockAlign = WAV_FRAME;
  const view = new DataView(new ArrayBuffer(WAV_HEADER + frames * blockAlign));
  const text = (at, str) => { for (let i = 0; i < str.length; i++) view.setUint8(at + i, str.charCodeAt(i)); };
  text(0, "RIFF"); view.setUint32(4, 36 + frames * blockAlign, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * blockAlign, true);
  view.setUint16(32, blockAlign, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, frames * blockAlign, true);
  const pcm = (v) => Math.round(Math.max(-1, Math.min(1, v)) * PCM_MAX);
  let at = WAV_HEADER;
  for (const [left, right] of chunks) {
    for (let i = 0; i < left.length; i++, at += blockAlign) {
      view.setInt16(at, pcm(left[i]), true);
      view.setInt16(at + 2, pcm(right[i]), true);
    }
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}
