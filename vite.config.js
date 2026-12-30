// Works from any folder. Set SITE_URL to the final address so link previews find their picture.
const site = process.env.SITE_URL ? process.env.SITE_URL.replace(/\/*$/, '/') : './';

export default {
  base: './',
  plugins: [{ name: 'site-url', transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%SITE%', site) } }],
};
