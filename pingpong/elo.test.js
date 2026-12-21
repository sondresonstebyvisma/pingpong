const test = require('node:test');
const assert = require('node:assert');
const { expectedScore, eloDelta } = require('./elo');

test('equal players have 50% chance', () => {
  assert.strictEqual(expectedScore(1000, 1000), 0.5);
});
test('equal players: winner gains 16', () => {
  assert.strictEqual(eloDelta(1000, 1000), 16);
});
test('upset pays more than expected win', () => {
  assert.ok(eloDelta(900, 1100) > eloDelta(1100, 900));
});
test('delta is always positive and below K', () => {
  const d = eloDelta(1500, 1000);
  assert.ok(d >= 0 && d <= 32);
});
