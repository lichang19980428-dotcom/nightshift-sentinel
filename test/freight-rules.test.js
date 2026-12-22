import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTAINERS, parseDims, isOverWidth, isOverHeight, suggestBox, checkCargo,
} from '../src/freight-rules.js';

test('parseDims reads metre strings with * separator', () => {
  assert.deepEqual(parseDims('9.112*2.5*3.779'), { lengthM: 9.112, widthM: 2.5, heightM: 3.779 });
});

test('parseDims reads millimetre strings with x separator', () => {
  assert.deepEqual(parseDims('11500x3300x3200'), { lengthM: 11.5, widthM: 3.3, heightM: 3.2 });
});

test('parseDims rejects garbage', () => {
  assert.equal(parseDims('abc'), null);
  assert.equal(parseDims('1*2'), null);
  assert.equal(parseDims(''), null);
  assert.equal(parseDims(42), null);
});

test('width over 2.438 m is OW, at or under is not', () => {
  assert.equal(isOverWidth(2.5), true);
  assert.equal(isOverWidth(2.438), false);
  assert.equal(isOverWidth(2.1), false);
});

test('height judged against the box inner height', () => {
  assert.equal(isOverHeight(3.05, '20OT'), true);   // small open top, 3.05 m cargo
  assert.equal(isOverHeight(2.6, '40OT HC'), false); // high-cube open top swallows it
  assert.equal(isOverHeight(2.6, '40OT'), true);     // standard open top does not
  assert.throws(() => isOverHeight(2, '99XX'), /unknown container type/);
});

test('Davao-style piece: long, wide and tall -> 40FR with OW and OH', () => {
  const r = suggestBox({ lengthM: 9.112, widthM: 2.5, heightM: 3.779 });
  assert.equal(r.containerType, '40FR');
  assert.equal(r.ow, true);
  assert.equal(r.oh, true);
});

test('over-height only -> open top, tall piece -> 40OT HC', () => {
  const r = suggestBox({ lengthM: 8.2, widthM: 2.1, heightM: 3.4 });
  assert.equal(r.containerType, '40OT HC');
  assert.equal(r.ow, false);
});

test('over-width only, short piece -> 20FR', () => {
  const r = suggestBox({ lengthM: 4.2, widthM: 3.3, heightM: 1.8 });
  assert.equal(r.containerType, '20FR');
  assert.equal(r.ow, true);
  assert.equal(r.oh, false);
});

test('ordinary cargo -> dry box, no flags', () => {
  const r = suggestBox({ lengthM: 3, widthM: 2, heightM: 2 });
  assert.equal(r.ow, false);
  assert.equal(r.oh, false);
  assert.equal(CONTAINERS[r.containerType].kind, 'dry');
});

test('checkCargo flags a piece too tall for a standard 40OT', () => {
  const r = checkCargo({ lengthM: 8.2, widthM: 2.1, heightM: 3.4, weightT: 18 }, '40OT');
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.includes('OH')));
});

test('checkCargo passes a conforming 40FR load', () => {
  const r = checkCargo({ lengthM: 9.112, widthM: 2.5, heightM: 3.779, weightT: 13.1 }, '40FR');
  assert.equal(r.ok, true);
});

test('checkCargo warns above the advisory payload', () => {
  const r = checkCargo({ lengthM: 3, widthM: 2, heightM: 2, weightT: 30 }, '20GP');
  assert.ok(r.problems.some((p) => p.includes('advisory payload')));
});
