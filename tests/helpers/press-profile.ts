/** A synthetic v2 output profile with identity shaper tables and a deliberately
 * constant PCS-to-device recipe, suitable for detecting a skipped RGB transform. */
export const pressTestRecipe = [64, 128, 32, 16] as const;
export function makePressTestProfile(): Uint8Array {
  const signatures = new TextEncoder();
  const put = (bytes: Uint8Array, at: number, text: string) => bytes.set(signatures.encode(text), at);
  const setWhite = (view: DataView, offset: number) => {
    [0xf6d6, 0x10000, 0xd32d].forEach((v, i) => view.setUint32(offset + i * 4, v));
  };
  function lut(inputs: number, outputs: number, constant: readonly number[]) {
    const entries = 2 ** inputs, bytes = new Uint8Array(48 + 256 * inputs + entries * outputs + 256 * outputs);
    put(bytes, 0, 'mft1'); bytes.set([inputs, outputs, 2], 8);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < 3; i++) view.setUint32(12 + 16 * i, 0x10000);
    const ramp = Uint8Array.from({length: 256}, (_, i) => i);
    let at = 48;
    for (let i = 0; i < inputs; i++, at += 256) bytes.set(ramp, at);
    for (let i = 0; i < entries; i++, at += outputs) bytes.set(constant, at);
    for (let i = 0; i < outputs; i++, at += 256) bytes.set(ramp, at);
    return bytes;
  }
  const white = new Uint8Array(20);
  put(white, 0, 'XYZ '); setWhite(new DataView(white.buffer), 8);
  const description = new Uint8Array(12 + 15 + 8 + 2 + 1 + 67);
  put(description, 0, 'desc'); new DataView(description.buffer).setUint32(8, 15); put(description, 12, 'OMS test press');
  const copyright = new Uint8Array(24);
  put(copyright, 0, 'text'); put(copyright, 8, 'OMS test data');
  const tags = new Map([['desc', description], ['cprt', copyright], ['wtpt', white],
    ['A2B0', lut(4, 3, [128,128,128])], ['B2A0', lut(3, 4, pressTestRecipe)]]);
  const align = (size: number) => Math.ceil(size / 4) * 4;
  let start = 132 + 12 * tags.size;
  const size = [...tags.values()].reduce((sum, tag) => sum + align(tag.length), start);
  const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
  view.setUint32(0, size); view.setUint32(8, 0x02400000);
  put(bytes, 12, 'prtrCMYKLab '); put(bytes, 36, 'acsp'); put(bytes, 40, 'APPL');
  [2024, 1, 1, 0, 0, 0].forEach((v, i) => view.setUint16(24 + i * 2, v));
  setWhite(view, 68); view.setUint32(128, tags.size);
  let directory = 132;
  for (const [name, data] of tags) {
    put(bytes, directory, name); view.setUint32(directory + 4, start); view.setUint32(directory + 8, data.length);
    bytes.set(data, start); start += align(data.length); directory += 12;
  }
  return bytes;
}
