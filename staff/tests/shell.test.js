// The checks of @eurth/style that fit pages behind a sign-in. Left out: the ones for public
// tools (search engines, launch date, Random, Save & share).
import { contrastSuite, headersSuite, privacySuite, spoilerSuite } from '@eurth/style/testing';
import { site } from '../eurth.config.mjs';

const dist = new URL('../dist', import.meta.url).pathname;
contrastSuite();
headersSuite({ dist });
privacySuite({ dist });
spoilerSuite({ site, dist });
