// Turns the text a staff member types into a quiz.
//
//   # Title
//   An optional introduction.
//
//   1. The question?
//   ![What the picture shows](https://…)
//   - a wrong answer
//   + the right answer
//   > An optional explanation, shown after the quiz.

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
    const q = { text: '', image: null, options: [], answer: -1, note: '' };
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
    if (!q.text) errors.push(`Question ${n}: the question text is missing.`);
    if (q.options.length < 2) errors.push(`Question ${n}: it needs at least two answers.`);
    if (q.options.length > 8) errors.push(`Question ${n}: it has more than eight answers.`);
    if (new Set(q.options).size !== q.options.length) errors.push(`Question ${n}: two answers are the same.`);
    if (q.answer < 0) errors.push(`Question ${n}: mark the right answer with +.`);
    questions.push(q);
  }
  if (!title) errors.push('The title is missing. Start the first line with #.');
  if (!questions.length) errors.push('There are no questions.');
  if (questions.length > 100) errors.push('There are more than 100 questions.');
  return { quiz: { title, intro: intro.join('\n'), questions }, errors };
}

// What a player may see before the end: no right answers, no explanations.
export const publicQuiz = (quiz) => ({
  title: quiz.title,
  intro: quiz.intro,
  questions: quiz.questions.map(({ text, image, options }) => ({ text, image, options })),
});

export function grade(quiz, answers) {
  if (!Array.isArray(answers) || answers.length !== quiz.questions.length) return null;
  const ok = answers.every((a, i) => Number.isInteger(a) && a >= 0 && a < quiz.questions[i].options.length);
  if (!ok) return null;
  const review = quiz.questions.map((q, i) => ({ yours: answers[i], correct: q.answer, right: answers[i] === q.answer, note: q.note }));
  return { score: review.filter((r) => r.right).length, total: review.length, review };
}
