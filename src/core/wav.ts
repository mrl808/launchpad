/** WAV 16-bit stereo. */
export function wav(l: Float32Array[], r: Float32Array[], rate: number): Uint8Array<ArrayBuffer> {
  const n = l.reduce((s, x) => s + x.length, 0);
  const v = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  let o = 44;
  const q = (x: number) => { v.setInt16(o, Math.max(-1, Math.min(1, x)) * 32767, true); o += 2; };
  l.forEach((part, k) => { for (let i = 0; i < part.length; i++) { q(part[i]); q(r[k][i]); } });
  return new Uint8Array(v.buffer);
}
