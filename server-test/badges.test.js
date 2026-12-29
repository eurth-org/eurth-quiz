import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuiz } from '../src/parse.js';
import { earned, badgeIds } from '../src/badges.js';

const { quiz } = parseQuiz('# T\n\n1. Easy · A?\n+ a\n- b\n\n2. Easy · B?\n+ a\n- b\n\n3. Hard · C?\n+ a\n- b');
const row = (level, score) => ({ level, score });

test('a finished level, all right, and all levels', () => {
  assert.deepEqual(earned(quiz, []), []);
  assert.deepEqual(earned(quiz, [row('Easy', 1)]), ['Easy']);
  assert.deepEqual(earned(quiz, [row('Easy', 2)]), ['Easy', 'perfect']);
  assert.deepEqual(earned(quiz, [row('Easy', 0), row('Hard', 0)]), ['Easy', 'Hard', 'all']);
  assert.deepEqual(earned(quiz, [row('Easy', 2), row('Hard', 1)]), ['Easy', 'Hard', 'perfect', 'all']);
});
test('a quiz without levels has no level badge', () => {
  const plain = parseQuiz('# T\n\nA?\n+ a\n- b').quiz;
  assert.deepEqual(earned(plain, [row('', 0)]), ['all']);
  assert.deepEqual(earned(plain, [row('', 1)]), ['perfect', 'all']);
});
test('only real badge numbers count', () => {
  assert.deepEqual(badgeIds({}), {});
  assert.deepEqual(badgeIds({ BADGES: { Easy: 101, Hard: 0, all: null, perfect: '7' } }), { Easy: 101 });
  assert.deepEqual(badgeIds({ BADGES: '{"Easy":101}' }), { Easy: 101 });
});
