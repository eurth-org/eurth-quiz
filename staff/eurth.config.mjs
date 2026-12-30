// The facts @eurth/style puts in the header, the footer and the About window of the staff pages.
// Build time only: never import this from a Svelte component (HANDBOOK.md of eurth-style, Launch).
import { defineSite } from '@eurth/style/build';

export const site = defineSite({
  id: 'quiz',
  name: 'Big Fat Quiz',
  url: 'https://quiz.eurth.org',
  title: 'Big Fat Quiz of Eurth',
  description: 'The staff pages of the Big Fat Quiz of Eurth: write the quiz, check it in the preview and publish it.',
  tagline: 'How well do you know Eurth?',
  pages: [{ href: '/staff/', label: 'Editor' }],
  repo: 'https://github.com/eurth-org/eurth-quiz',
  ogAlt: 'Big Fat Quiz of Eurth, at quiz.eurth.org: the Eurth yurt beside the name of the quiz.',
  // The quiz makes nothing that lives in a link, so About leaves that line out.
  makes: false,
  about: [
    'Here staff write the Big Fat Quiz of Eurth, check it in the preview and publish it. Members play it in its topic on the forum.',
    "The quiz is the exception among Eurth's tools: it needs your eurth.org account, keeps one sign-in cookie for 30 days, and saves drafts, quizzes and scores on its own server. It needs a connection to save.",
  ],
});
