import type { PressProfile, PressTransform } from './cad-press-profile';
import type { ProcessCMYK } from './cad-print-ink';

interface ColorEngine extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  malloc(bytes: number): number;
  free(pointer: number): void;
  cmsOpenProfileFromMem(pointer: number, bytes: number): number;
  cmsCreate_sRGBProfile(): number;
  cmsCreateTransform(source: number, inputFormat: number, destination: number, outputFormat: number, intent: number, flags: number): number;
  cmsDoTransform(transform: number, input: number, output: number, count: number): void;
  cmsDeleteTransform(transform: number): void;
  cmsCloseProfile(profile: number): void;
}

async function initialize() {
  const [lcms, {default: url}] = await Promise.all([import('lcms-wasm'), import('lcms-wasm/dist/lcms.wasm?url')]);
  const response = await fetch(url);
  if (!response.ok) throw new Error('press-profile-engine');
  const compiled = await WebAssembly.compile(await response.arrayBuffer());
  let engine: ColorEngine | undefined;
  // Use the native buffers for bulk raster conversion. Emscripten owns runtime initialization.
  await lcms.instantiate({ instantiateWasm(imports, receive) {
    const instance = new WebAssembly.Instance(compiled, imports);
    engine = instance.exports as ColorEngine;
    receive(instance, compiled);
    return instance.exports;
  } });
  if (!engine) throw new Error('press-profile-engine');
  return {lcms, engine};
}
let pending: ReturnType<typeof initialize> | undefined;

export async function openPressTransform(profile: PressProfile): Promise<PressTransform> {
  const {lcms, engine} = await (pending ??= initialize().catch(() => { pending = undefined; throw new Error('press-profile-engine'); }));
  const backing = engine.malloc(profile.bytes.length);
  if (!backing) throw new Error('press-profile-engine');
  let destination = 0, source = 0, transform = 0;
  const dispose = () => {
    if (transform) engine.cmsDeleteTransform(transform);
    if (source) engine.cmsCloseProfile(source);
    if (destination) engine.cmsCloseProfile(destination);
    engine.free(backing);
  };
  try {
    new Uint8Array(engine.memory.buffer).set(profile.bytes, backing);
    destination = engine.cmsOpenProfileFromMem(backing, profile.bytes.length);
    if (!destination) throw new Error('press-profile-invalid');
    source = engine.cmsCreate_sRGBProfile();
    if (!source) throw new Error('press-profile-engine');
    transform = engine.cmsCreateTransform(source, lcms.TYPE_RGB_8, destination, lcms.TYPE_CMYK_8,
      lcms.INTENT_RELATIVE_COLORIMETRIC, lcms.cmsFLAGS_BLACKPOINTCOMPENSATION);
    if (!transform) throw new Error('press-profile-invalid');

    const convertPixels = (rgb: Uint8Array) => {
      const count = rgb.length / 3;
      const input = engine.malloc(rgb.length), output = engine.malloc(count * 4);
      try {
        if (!input || !output) throw new Error('press-profile-engine');
        new Uint8Array(engine.memory.buffer).set(rgb, input);
        engine.cmsDoTransform(transform, input, output, count);
        return new Uint8Array(engine.memory.buffer).slice(output, output + count * 4);
      } finally { engine.free(output); engine.free(input); }
    };
    const cache = new Map<string, ProcessCMYK>();
    return { profile, dispose, convertPixels,
      convertHex(hex) {
        const cached = cache.get(hex);
        if (cached) return cached;
        const n = parseInt(hex.slice(1), 16);
        const [c, m, y, k] = convertPixels(Uint8Array.of(n >>> 16, n >>> 8 & 255, n & 255));
        const ink = {c: c * 100 / 255, m: m * 100 / 255, y: y * 100 / 255, k: k * 100 / 255};
        cache.set(hex, ink);
        return ink;
      }
    };
  } catch (error) { dispose(); throw error; }
}
