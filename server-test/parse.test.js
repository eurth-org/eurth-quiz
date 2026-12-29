import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuiz, publicQuestion, grade, levelsOf, atLevel, pagesOf, publicPage } from '../src/parse.js';

const good = '# Quiz 2027\nHello.\n\n1. One?\n- a\n+ b\n> Because.\n\n2. Two?\n![Map](https://eurth.org/m.png)\n+ c\n- d\n';

test('reads a good quiz', () => {
  const { quiz, errors } = parseQuiz(good);
  assert.deepEqual(errors, []);
  assert.equal(quiz.title, 'Quiz 2027');
  assert.equal(quiz.intro, 'Hello.');
  assert.deepEqual(quiz.questions[0], { level: '', category: '', text: 'One?', image: null, options: ['a', 'b'], answer: 1, note: 'Because.' });
  assert.equal(quiz.questions[1].image.src, 'https://eurth.org/m.png');
});
test('Windows line ends give the same quiz', () => assert.deepEqual(parseQuiz(good.replace(/\n/g, '\r\n')), parseQuiz(good)));
test('the public quiz has no answers', () => {
  const text = JSON.stringify(parseQuiz(good).quiz.questions.map(publicQuestion));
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
const levels = '# T\n\n1. Hard · Culture: Rye: which nation?\n- a\n+ b\n\n2. Easy · OOC: Two?\n+ a\n- b\n\n3. easy · Three: or four?\n+ a\n- b\n';
test('reads levels and categories', () => {
  const { quiz, errors } = parseQuiz(levels);
  assert.deepEqual(errors, []);
  assert.deepEqual(levelsOf(quiz), ['Easy', 'Hard']);
  assert.deepEqual(quiz.questions.map((q) => [q.level, q.category, q.text]), [['Hard', 'Culture', 'Rye: which nation?'], ['Easy', 'OOC', 'Two?'], ['Easy', 'Three', 'or four?']]);
  assert.equal(atLevel(quiz, 'Easy').length, 2);
  assert.deepEqual(levelsOf(parseQuiz(good).quiz), ['']);
});
test('a level on some questions only is a mistake', () => {
  assert.ok(parseQuiz(levels + '\n4. No level?\n+ a\n- b').errors.some((e) => /Question 4: the level is missing/.test(e)));
});
test('grades', () => {
  const { questions } = parseQuiz(good).quiz;
  assert.equal(grade(questions, [1, 0]).score, 2);
  assert.equal(grade(questions, [0, 0]).score, 1);
  for (const bad of [null, [], [1], [1, 2], [1, '0'], [1, null], [1, 0, 0], [-1, 0]]) assert.equal(grade(questions, bad), null);
});
test('one page per category, with its header picture', () => {
  const { quiz, errors } = parseQuiz('# T\nHello.\n\nMaps: ![A map](https://eurth.org/a.jpg)\nFood: ![Eel](https://eurth.org/b.jpg)\n\n1. Easy · Maps: A?\n- a\n+ b\n\n2. Easy · Maps: B?\n+ a\n- b\n\n3. Easy · Food: C?\n+ a\n- b\n\n4. Hard · Food: D?\n+ a\n- b');
  assert.deepEqual(errors, []);
  assert.equal(quiz.intro, 'Hello.');
  assert.deepEqual(pagesOf(atLevel(quiz, 'Easy')).map((p) => p.length), [2, 1]);
  const page = publicPage(quiz, pagesOf(atLevel(quiz, 'Easy'))[0]);
  assert.deepEqual(page.header, { alt: 'A map', src: 'https://eurth.org/a.jpg' });
  assert.ok(!/answer|note/.test(JSON.stringify(page)));
  assert.deepEqual(pagesOf(parseQuiz(good).quiz.questions).map((p) => p.length), [1, 1]);
  assert.ok(parseQuiz(good.replace('Hello.', 'Hello.\nMaps: ![x](https://eurth.org/a.jpg)')).errors.some((e) => /no question has that category/.test(e)));
  assert.ok(parseQuiz(levels.replace('# T', '# T\n\nOOC: ![x](http://a.b/c.jpg)')).errors.some((e) => /https/.test(e)));
});
