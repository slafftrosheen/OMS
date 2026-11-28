import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeDxf, decodeDxfAsync, dxfContainsText } from '../../src/lib/components/canvas/cad-dxf-decode';
import { readCadDxf, readCadDxfAsync } from '../../src/lib/components/canvas/cad-import';
import { DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { finishDxfWorkAsync } from '../../src/lib/components/canvas/cad-dxf-work';

describe('interactive DXF reading', () => {
  it('decodes both binary group formats and preserves the original drawing plan', async () => {
    const signal = new AbortController().signal;
    for (const version of ['R12', 'R2010']) {
      const bytes = Buffer.from(readFileSync('tests/fixtures/cad-external/binary-' + version + '.base64', 'utf8'), 'base64');
      assert.equal(await decodeDxfAsync(bytes, signal), decodeDxf(bytes));
    }
    const bytes = readFileSync('tests/fixtures/cad/production-reference.dxf');
    const text = await decodeDxfAsync(bytes, signal);
    for (const keepCoordinates of [true, false]) {
      const options = { keepCoordinates };
      assert.deepEqual(await readCadDxfAsync(DEFAULT_CAD_SETTINGS, text, options, signal),
        readCadDxf(DEFAULT_CAD_SETTINGS, text, options));
    }
  });

  it('recognizes lettering for every supported line ending before loading a font', () => {
    for (const end of ['\r', '\n', '\r\n']) {
      assert.ok(dxfContainsText(['  0', 'MTEXT', '  1', 'Label'].join(end)));
      assert.equal(dxfContainsText(['0', 'LINE', '8', 'MTEXT'].join(end)), false);
    }
  });

  it('lets a queued cancellation stop the current drawing between steps', async () => {
    const controller = new AbortController();
    let steps = 0;
    function* work() {
      const timeout = performance.now() + 1000;
      while (performance.now() < timeout) { steps++; yield; }
      throw new Error('The cancellation did not run');
    }
    setTimeout(() => controller.abort(), 0);
    await assert.rejects(finishDxfWorkAsync(work(), controller.signal), { name: 'AbortError' });
    assert.ok(steps > 0);
    await assert.rejects(readCadDxfAsync(DEFAULT_CAD_SETTINGS, '', { keepCoordinates: true }, controller.signal), { name: 'AbortError' });
    await assert.rejects(decodeDxfAsync(new Uint8Array(), controller.signal), { name: 'AbortError' });
  });
});
