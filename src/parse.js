// Turns the text a staff member types into a quiz.
//
//   # Title
//   An optional introduction.
//
//   1. Easy · Geography: The question?
//   ![What the picture shows](https://…)
//   - a wrong answer
//   + the right answer
//   > An optional explanation, shown after the quiz.
//
// The level (Easy, Normal or Hard) and the category are optional. Use a level on every
// question or on none.

export const LEVELS = ['Easy', 'Normal', 'Hard'];

export function parseQuiz(source) {
  const errors = [];
  const blocks = String(source || '').replace(/\r/g, '').split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  let title = '';
  const intro = [];
  const questions = [];
  for (const lines of blocks) {
    if (!title && /^#\s+/.test(lines[0])) title = lines.shift().replace(/^#\s+/, '');
    if (!lines.length) continue;
    if (!lines.some((l) => /^[+-]\s+/.test(l))) {
      if (questions.length) errors.push(`"${lines[0].slice(0, 60)}" has no answers. Start each answer with - or +.`);
      else intro.push(lines.join(' '));
      continue;
    }
    const q = { level: '', category: '', text: '', image: null, options: [], answer: -1, note: '' };
    const n = questions.length + 1;
    for (const line of lines) {
      const img = line.match(/^!\[([^\]]*)\]\((\S+)\)$/);
      if (img) {
        if (/^https:\/\//.test(img[2])) q.image = { alt: img[1], src: img[2] };
        else errors.push(`Question ${n}: the picture address must start with https://`);
      } else if (/^[+-]\s+/.test(line)) {
        if (line[0] === '+') {
          if (q.answer >= 0) errors.push(`Question ${n}: it has more than one right answer (+).`);
          q.answer = q.options.length;
        }
        q.options.push(line.replace(/^[+-]\s+/, ''));
      } else if (/^>\s*/.test(line)) q.note = `${q.note} ${line.replace(/^>\s*/, '')}`.trim();
      else q.text = `${q.text} ${line}`.trim();
    }
    q.text = q.text.replace(/^\d+[.)]\s+/, '');
    const head = q.text.match(/^(Easy|Normal|Hard)\s*·\s*(?:([^:?]{1,24}):\s+)?(.*)$/i);
    if (head) {
      q.level = LEVELS.find((l) => l.toLowerCase() === head[1].toLowerCase());
      q.category = head[2] || '';
      q.text = head[3];
    }
    if (!q.text) errors.push(`Question ${n}: the question text is missing.`);
    if (q.options.length < 2) errors.push(`Question ${n}: it needs at least two answers.`);
    if (q.options.length > 8) errors.push(`Question ${n}: it has more than eight answers.`);
    if (new Set(q.options).size !== q.options.length) errors.push(`Question ${n}: two answers are the same.`);
    if (q.answer < 0) errors.push(`Question ${n}: mark the right answer with +.`);
    questions.push(q);
  }
  if (!title) errors.push('The title is missing. Start the first line with #.');
  if (!questions.length) errors.push('There are no questions.');
  if (questions.some((q) => q.level)) {
    questions.forEach((q, i) => { if (!q.level) errors.push(`Question ${i + 1}: the level is missing. Start with "Easy · ", "Normal · " or "Hard · ".`); });
  }
  if (questions.length > 100) errors.push('There are more than 100 questions.');
  return { quiz: { title, intro: intro.join('\n'), questions }, errors };
}

// The levels in this quiz, in order. A quiz without levels has one level with an empty name.
export const levelsOf = (quiz) => ['', ...LEVELS].filter((l) => quiz.questions.some((q) => q.level === l));
export const atLevel = (quiz, level) => quiz.questions.filter((q) => q.level === level);

// What a player may see before the end: no right answer, no explanation.
export const publicQuestion = ({ category, text, image, options }) => ({ category, text, image, options });

export const isOption = (question, answer) => Number.isInteger(answer) && answer >= 0 && answer < question.options.length;

export function grade(questions, answers) {
  if (!Array.isArray(answers) || answers.length !== questions.length || !answers.every((a, i) => isOption(questions[i], a))) return null;
  const review = questions.map((q, i) => ({ ...publicQuestion(q), yours: answers[i], correct: q.answer, right: answers[i] === q.answer, note: q.note }));
  return { score: review.filter((r) => r.right).length, total: review.length, review };
}
