import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'vitest';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { buildNativeCdr } from '../../src/lib/components/canvas/cad-native-cdr';
import { convertVectorFile } from '../../src/lib/server/cad/convert-vector';

const available = process.platform === 'linux' &&
  spawnSync('/usr/bin/python3', ['-I', '-c', 'import uno']).status === 0 &&
  spawnSync('soffice', ['--version']).status === 0 && spawnSync('gs', ['--version']).status === 0;
if (available) describe('CorelDRAW pasteboard conversion', () => {
  it('exports a 150 mm square above and left of an empty A4 page at its physical size', async () => {
    const bytes = buildNativeCdr({ widthMm: 210, heightMm: 297, paths: [{
      contours: [{ closed: true, nodes: [[-300,-480],[-150,-480],[-150,-330],[-300,-330]].map(([x,y]) => nodeAt({x,y})) }],
      fill: '#d42a55', stroke: 'none', strokeWidthMm: 0,
    }] });
    const pdf = await convertVectorFile(bytes, 1);
    const gs = spawnSync('gs', ['-q','-dSAFER','-dBATCH','-dNOPAUSE','-sDEVICE=bbox','-'], { input: pdf, timeout: 10000 });
    assert.equal(gs.status, 0);
    const bbox = /%%HiResBoundingBox: ([\d. ]+)/.exec(gs.stderr.toString());
    assert.ok(bbox);
    const [x,y,right,bottom] = bbox[1].trim().split(/\s+/).map(Number);
    for (const distance of [right-x,bottom-y]) assert.ok(Math.abs(distance * 25.4 / 72 - 150) < .1);
    await assert.rejects(convertVectorFile(bytes, 2), (e: any) => e.code === 'page');
  });
});
