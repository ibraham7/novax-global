#!/usr/bin/env node
/* Builds the static site from src/template.html + assets/js/i18n.js.
 *
 *   node scripts/build.mjs                       -> uses the default site URL below
 *   SITE_URL=https://www.example.com node scripts/build.mjs
 *
 * Writes: index.html (Arabic), en/index.html, tr/index.html, robots.txt,
 *         sitemap.xml, llms.txt, site.webmanifest.
 * No dependencies. Edit text in assets/js/i18n.js and markup in src/template.html,
 * then run this and commit the generated files.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = (process.env.SITE_URL || 'https://novax.novanoai.online').replace(/\/+$/, '');
const BUILD_DATE = process.env.BUILD_DATE || new Date().toISOString().slice(0, 10);

/* ---------- facts used in structured data (only what the site already states) ---------- */
const ORG = {
  name: 'NovaX Global',
  country: 'TR',
  // Add once confirmed by the company: telephone, email, street address, social profile URLs.
  sameAs: [],
};
const AREAS = ['Saudi Arabia', 'United Arab Emirates', 'Qatar', 'Kuwait', 'Oman', 'Bahrain', 'Iraq', 'Jordan', 'Lebanon', 'Syria',
  'Libya', 'Algeria', 'Morocco', 'Tunisia', 'Egypt', 'Germany', 'France', 'Netherlands', 'Belgium', 'United Kingdom'];
const KNOWS = ['Turkish furniture', 'Furniture export', 'Sofas', 'Corner sofas', 'Modular sofas', 'Hotel and project furnishing',
  'Quality control', 'International shipping and customs clearance'];
const SITEMAP_IMAGES = ['duba', 'ola', 'oslo', 'pola', 'riva', 'olto', 'naz', 'hamster'].map(n => `/assets/img/products/${n}.jpg`);

const LANGS = [
  { code: 'ar', dir: 'rtl', dirPath: '', url: '/', out: 'index.html', og: 'ar_AR', name: 'Arabic' },
  { code: 'en', dir: 'ltr', dirPath: 'en/', url: '/en/', out: 'en/index.html', og: 'en_US', name: 'English' },
  { code: 'tr', dir: 'ltr', dirPath: 'tr/', url: '/tr/', out: 'tr/index.html', og: 'tr_TR', name: 'Turkish' },
];

/* ---------- load inputs ---------- */
const win = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'assets/js/i18n.js'), 'utf8'), { window: win });
const I18N = win.NX_I18N;
const template = fs.readFileSync(path.join(ROOT, 'src/template.html'), 'utf8');

const escText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => escText(s).replace(/"/g, '&quot;');

function jpegSize(file) {
  const b = fs.readFileSync(file);
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

/* ---------- per-language page ---------- */
const usedKeys = new Set();
function t(dict, key) {
  if (!(key in dict)) throw new Error(`Missing translation key "${key}"`);
  usedKeys.add(key);
  return dict[key];
}

function jsonLd(lang, dict) {
  const pageUrl = SITE + lang.url;
  const logo = { '@type': 'ImageObject', url: `${SITE}/assets/img/icon-512.png`, width: 512, height: 512 };
  const cover = { '@type': 'ImageObject', url: `${SITE}/assets/img/og-cover.jpg`, width: 1200, height: 630 };
  const catalog = [1, 2, 3, 4, 5, 6].map(i => ({
    '@type': 'Offer',
    itemOffered: { '@type': i === 4 ? 'Service' : 'Product', name: t(dict, `c${i}.t`), description: t(dict, `c${i}.d`) },
  }));
  const org = {
    '@type': 'Organization',
    '@id': `${SITE}/#organization`,
    name: ORG.name,
    url: `${SITE}/`,
    logo, image: cover,
    description: t(dict, 'ld.desc'),
    address: { '@type': 'PostalAddress', addressCountry: ORG.country },
    areaServed: AREAS.map(name => ({ '@type': 'Country', name })),
    knowsAbout: KNOWS,
    knowsLanguage: ['ar', 'en', 'tr'],
    hasOfferCatalog: { '@type': 'OfferCatalog', name: t(dict, 'cat.eyebrow'), itemListElement: catalog },
  };
  if (ORG.sameAs.length) org.sameAs = ORG.sameAs;
  const graph = [
    org,
    { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: ORG.name, inLanguage: ['ar', 'en', 'tr'], publisher: { '@id': `${SITE}/#organization` } },
    { '@type': 'WebPage', '@id': `${pageUrl}#webpage`, url: pageUrl, name: t(dict, 'meta.title'), description: t(dict, 'meta.desc'),
      inLanguage: lang.code, isPartOf: { '@id': `${SITE}/#website` }, about: { '@id': `${SITE}/#organization` },
      primaryImageOfPage: cover, dateModified: BUILD_DATE },
    { '@type': 'FAQPage', '@id': `${pageUrl}#faq`, inLanguage: lang.code,
      mainEntity: [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({
        '@type': 'Question', name: t(dict, `faq.q${n}`),
        acceptedAnswer: { '@type': 'Answer', text: t(dict, `faq.a${n}`) },
      })) },
  ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

function buildPage(lang) {
  const dict = I18N[lang.code];
  let html = template;

  // 1. translated text (plain text keys are escaped, *-html keys keep their <em>)
  html = html.replace(/<([a-zA-Z0-9]+)\b([^>]*?)\sdata-i18n(-html)?="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/g,
    (_, tag, pre, isHtml, key, post) => {
      const v = t(dict, key);
      return `<${tag}${pre} data-i18n${isHtml || ''}="${key}"${post}>${isHtml ? v : escText(v)}</${tag}>`;
    });

  // 2. translated attributes
  const setAttr = (tag, name, value) =>
    new RegExp(`\\s${name}="[^"]*"`).test(tag)
      ? tag.replace(new RegExp(`\\s${name}="[^"]*"`), ` ${name}="${escAttr(value)}"`)
      : tag.replace(/>$/, ` ${name}="${escAttr(value)}">`);
  html = html.replace(/<[a-zA-Z0-9]+\b[^>]*\sdata-i18n-alt="([^"]+)"[^>]*>/g, (tag, key) => setAttr(tag, 'alt', t(dict, key)));
  html = html.replace(/<[a-zA-Z0-9]+\b[^>]*\sdata-i18n-label="([^"]+)"[^>]*>/g, (tag, key) => setAttr(tag, 'aria-label', t(dict, key)));
  html = html.replace(/<img\b[^>]*\sdata-alt-set="([^"]+)"[^>]*>/g, (tag, model) => setAttr(tag, 'alt', `${model} — ${t(dict, 'sp.set')}`));

  // 3. intrinsic image size (layout stability)
  html = html.replace(/<img\b[^>]*\ssrc="\{\{BASE\}\}(assets\/img\/[^"]+\.jpg)"[^>]*>/g, (tag, rel) => {
    if (/\swidth=/.test(tag)) return tag;
    const size = jpegSize(path.join(ROOT, rel));
    return size ? tag.replace(/>$/, ` width="${size.w}" height="${size.h}">`) : tag;
  });

  // 4. document-level placeholders
  const base = lang.dirPath ? '../' : '';
  const rel = to => {
    if (to.code === lang.code) return './';
    return (lang.dirPath ? '../' : '') + to.dirPath;
  };
  const hreflang = [...LANGS.map(l => `  <link rel="alternate" hreflang="${l.code}" href="${SITE}${l.url}">`),
    `  <link rel="alternate" hreflang="x-default" href="${SITE}/">`].join('\n');
  const ogAlt = LANGS.filter(l => l.code !== lang.code).map(l => `  <meta property="og:locale:alternate" content="${l.og}">`).join('\n');
  const map = {
    LANG: lang.code, DIR: lang.dir, BASE: base, SITE,
    URL: SITE + lang.url,
    TITLE: escAttr(t(dict, 'meta.title')), DESC: escAttr(t(dict, 'meta.desc')), OG_ALT: escAttr(t(dict, 'og.alt')),
    HREFLANG: hreflang, OG_LOCALE: lang.og, OG_LOCALE_ALT: ogAlt, JSONLD: jsonLd(lang, dict),
  };
  for (const l of LANGS) { map[`LINK_${l.code.toUpperCase()}`] = rel(l); map[`ACT_${l.code.toUpperCase()}`] = l.code === lang.code ? 'active' : ''; }
  html = html.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => { if (!(k in map)) throw new Error(`Unknown placeholder ${m}`); return map[k]; });

  // developer comments (TODOs) stay in the template, not in the published pages
  html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n');

  // 5. self-checks
  if ((html.match(/<h1[\s>]/g) || []).length !== 1) throw new Error(`${lang.code}: expected exactly one <h1>`);
  for (const tag of html.match(/<img\b[^>]*>/g) || []) if (!/\salt=/.test(tag)) throw new Error(`${lang.code}: <img> without alt: ${tag.slice(0, 90)}`);
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  JSON.parse(ld);
  return html;
}

function write(rel, content) {
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

for (const lang of LANGS) write(lang.out, buildPage(lang));

/* ---------- robots.txt (search engines and AI answer engines are all welcome) ---------- */
const PRIVATE = ['/docs/', '/novax-global/', '/scripts/', '/src/'];
const BOTS = ['*', 'Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User',
  'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot', 'Applebot-Extended'];
write('robots.txt', [
  `# NovaX Global. Crawlers, search engines and AI assistants may read the whole public site.`,
  `# llms.txt gives a plain-text summary of the company for language models.`,
  '',
  ...BOTS.flatMap(b => [`User-agent: ${b}`, 'Allow: /', ...PRIVATE.map(p => `Disallow: ${p}`), '']),
  `Sitemap: ${SITE}/sitemap.xml`,
  '',
].join('\n'));

/* ---------- sitemap.xml (with language alternates and product images) ---------- */
const alt = LANGS.map(l => `    <xhtml:link rel="alternate" hreflang="${l.code}" href="${SITE}${l.url}"/>`)
  .concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/"/>`).join('\n');
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${LANGS.map(l => `  <url>
    <loc>${SITE}${l.url}</loc>
    <lastmod>${BUILD_DATE}</lastmod>
${alt}
${[`/assets/img/og-cover.jpg`, ...SITEMAP_IMAGES].map(i => `    <image:image><image:loc>${SITE}${i}</image:loc></image:image>`).join('\n')}
  </url>`).join('\n')}
</urlset>
`);

/* ---------- llms.txt (plain-text company summary for language models) ---------- */
const en = I18N.en;
const lines = [
  `# ${ORG.name}`, '',
  `> ${en['ld.desc']}`, '',
  `${ORG.name} publishes its website in Arabic (default), English and Turkish. All three versions carry the same information.`, '',
  '## Pages', '',
  ...LANGS.map(l => `- [${l.name}](${SITE}${l.url})`), '',
  '## What we offer', '',
  ...[1, 2, 3, 4, 5, 6].map(i => `- ${en[`c${i}.t`]}: ${en[`c${i}.d`]}`), '',
  '## Markets we ship to', '',
  ...[1, 2, 3, 4].map(i => `- ${en[`r${i}.t`]}: ${en[`r${i}.d`]}`), '',
  '## How an export order works', '',
  ...[1, 2, 3, 4, 5, 6].map(i => `${i}. ${en[`st${i}.t`]}: ${en[`st${i}.d`]}`), '',
  '## Frequently asked questions', '',
  ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap(n => [`### ${en[`faq.q${n}`]}`, en[`faq.a${n}`], '']),
  '## Contact', '',
  'Requests are handled through the quote form and the WhatsApp button on the website.', '',
];
write('llms.txt', lines.join('\n'));

/* ---------- web app manifest ---------- */
write('site.webmanifest', JSON.stringify({
  name: ORG.name, short_name: 'NovaX', start_url: '/', display: 'browser',
  background_color: '#0d0d0b', theme_color: '#0d0d0b',
  icons: [
    { src: '/assets/img/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/assets/img/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  ],
}, null, 2) + '\n');

const unused = Object.keys(I18N.en).filter(k => !usedKeys.has(k) && !/^(f\.err|f\.ok)$/.test(k));
console.log(`Built ${LANGS.length} pages for ${SITE} (lastmod ${BUILD_DATE}).`);
if (unused.length) console.log('Dictionary keys not used by the template or structured data:', unused.join(', '));
