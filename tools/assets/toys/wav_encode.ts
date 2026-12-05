/**
 * A minimal WAV writer for the generated sandbox audio (M14 §17.1): mono, 16-bit PCM, a `fmt `
 * and a `data` chunk, nothing else. Same samples, same bytes on every OS.
 *
 * @module
 */

/** Bytes of the RIFF header, the `fmt ` chunk and the `data` chunk header. */
const HEADER_BYTES = 44;

/**
 * One float sample (−1..1, clamped) as a signed 16-bit integer: rounded to the nearest step,
 * scaled by 32767 so +1 and −1 map to ±32767.
 */
export function toPcm16(sample: number): number {
  const clamped = sample > 1 ? 1 : sample < -1 ? -1 : sample;
  return Math.round(clamped * 32767);
}

/** Encodes mono `samples` (−1..1) at `sampleRate` Hz as a 16-bit PCM WAV file. */
export function encodeWavMono16(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 2;
  const bytes = new Uint8Array(HEADER_BYTES + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, HEADER_BYTES - 8 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(HEADER_BYTES + i * 2, toPcm16(samples[i]), true);
  }
  return bytes;
}

/** Scales `samples` in place so their largest magnitude is `peak` (silence stays silent). */
export function normalizePeak(samples: Float32Array, peak: number): Float32Array {
  let max = 0;
  for (let i = 0; i < samples.length; i++) max = Math.max(max, Math.abs(samples[i]));
  if (max === 0) return samples;
  const gain = peak / max;
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}
