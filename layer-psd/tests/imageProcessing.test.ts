import assert from 'node:assert/strict';
import test from 'node:test';
import { boxSum2d, despeckleAndComputeBounds } from '../src/utils/imageProcessing';

test('boxSum2d sums neighborhood counts accurately', () => {
  const mask = new Uint8Array(9);
  mask[4] = 1; // center of 3x3
  const out = boxSum2d(mask, 3, 3, 1);
  for (let i = 0; i < 9; i++) {
    assert.equal(out[i], 1);
  }
});

test('despeckleAndComputeBounds removes isolated alpha speckles and tight-crops main object', () => {
  const width = 64;
  const height = 64;
  const rgba = new Uint8ClampedArray(width * height * 4);

  // Solid 12x12 object at (20..31, 16..27)
  for (let y = 16; y < 28; y++) {
    for (let x = 20; x < 32; x++) {
      const idx = (y * width + x) * 4;
      rgba[idx] = 200;
      rgba[idx + 1] = 120;
      rgba[idx + 2] = 80;
      rgba[idx + 3] = 255;
    }
  }

  // Isolated 1px speckle far away at (2, 2)
  const speckleIdx = (2 * width + 2) * 4;
  rgba[speckleIdx] = 255;
  rgba[speckleIdx + 3] = 200;

  const result = despeckleAndComputeBounds(rgba, width, height);

  assert.equal(result.empty, false);
  // Speckle must have been zeroed out
  assert.equal(rgba[speckleIdx + 3], 0);
  // Tight bounds should surround (20..31, 16..27) with 2px pad => x=18, y=14, w=16, h=16
  assert.deepEqual(result.bounds, { x: 18, y: 14, w: 16, h: 16 });
  assert.equal(result.coveragePct, Number(((144 / (64 * 64)) * 100).toFixed(2)));
});

test('despeckleAndComputeBounds handles completely transparent image', () => {
  const rgba = new Uint8ClampedArray(64 * 64 * 4);
  const result = despeckleAndComputeBounds(rgba, 64, 64);
  assert.equal(result.empty, true);
  assert.deepEqual(result.bounds, { x: 0, y: 0, w: 4, h: 4 });
  assert.equal(result.coveragePct, 0);
});
