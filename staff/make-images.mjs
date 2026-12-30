// Makes the favicon, the home-screen icons and the sharing image in public/, with the Chrome on
// this machine: npm run images. The quiz is no tool of the suite, so it wears the plain Eurth yurt.
import { makeImages, sharingImage } from '@eurth/style/images';
import { site } from './eurth.config.mjs';

const out = new URL('./public', import.meta.url).pathname;
console.log(await makeImages({ out, sharing: [{ file: 'og.png', html: sharingImage({ site }) }] }));
