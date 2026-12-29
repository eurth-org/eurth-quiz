import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuiz, publicQuiz, grade } from '../src/parse.js';

const good = '# Quiz 2027\nHello.\n\n1. One?\n- a\n+ b\n> Because.\n\n2. Two?\n![Map](https://eurth.org/m.png)\n+ c\n- d\n';

test('reads a good quiz', () => {
  const { quiz, errors } = parseQuiz(good);
  assert.deepEqual(errors, []);
  assert.equal(quiz.title, 'Quiz 2027');
  assert.equal(quiz.intro, 'Hello.');
  assert.deepEqual(quiz.questions[0], { text: 'One?', image: null, options: ['a', 'b'], answer: 1, note: 'Because.' });
  assert.equal(quiz.questions[1].image.src, 'https://eurth.org/m.png');
});
test('Windows line ends give the same quiz', () => assert.deepEqual(parseQuiz(good.replace(/\n/g, '\r\n')), parseQuiz(good)));
test('the public quiz has no answers', () => {
  const text = JSON.stringify(publicQuiz(parseQuiz(good).quiz));
  assert.ok(!/answer|note|Because/.test(text));
});
test('finds mistakes', () => {
  const has = (src, re) => assert.ok(parseQuiz(src).errors.some((e) => re.test(e)), `${re} in ${parseQuiz(src).errors}`);
  has('', /title/); has('# T', /no questions/);
  has('# T\n\nQ?\n- a\n- b', /right answer/);
  has('# T\n\nQ?\n+ a\n+ b', /more than one/);
  has('# T\n\nQ?\n+ a', /at least two/);
  has('# T\n\n- a\n+ b', /question text/);
  has('# T\n\nQ?\n- a\n+ a', /the same/);
  has('# T\n\nQ?\n![x](javascript:alert(1))\n- a\n+ b', /https/);
  has('# T\n\nQ?\n- a\n+ b\n\nForgotten?', /no answers/);
});
test('grades', () => {
  const { quiz } = parseQuiz(good);
  assert.equal(grade(quiz, [1, 0]).score, 2);
  assert.equal(grade(quiz, [0, 0]).score, 1);
  for (const bad of [null, [], [1], [1, 2], [1, '0'], [1, null], [1, 0, 0], [-1, 0]]) assert.equal(grade(quiz, bad), null);
});
