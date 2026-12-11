import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'docs');
const readJSON = async name => JSON.parse(await readFile(path.join(root, 'content', name), 'utf8'));
const [profile, papers, work] = await Promise.all(['profile.json', 'papers.json', 'work-in-progress.json'].map(readJSON));
const origin = (process.env.SITE_URL || 'https://www.rebecca-diamond.com').replace(/\/$/, '');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const authors = values => values.length < 2 ? values.join('') : values.length === 2 ? values.join(' and ') : values.slice(0, -1).join(', ') + ', and ' + values.at(-1);
const resource = (prefix, url) => /^(?:https?:|mailto:)/.test(url) ? url : prefix + url;

// Profile text may italicize a journal with *asterisks* and link a phrase to a paper with [phrase](paper-slug).
const slugs = new Set(papers.map(p => p.slug));
function rich(text, prefix) {
  return esc(text)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, slug) => {
      if (!slugs.has(slug)) throw new Error(`profile.json links to an unknown paper: ${slug}`);
      return `<a href="${prefix}research/#${slug}">${label}</a>`;
    })
    .replace(/\*([^*]+)\*/g, '<cite>$1</cite>');
}

// Working papers are listed newest first by draft date; publications by year.
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const stamp = p => { const [month, year] = (p.date || '').split(' '); return (Number(year) || p.year) * 12 + Math.max(0, months.indexOf(month)); };
const working = papers.filter(p => p.category === 'Working papers').sort((a, b) => stamp(b) - stamp(a));
const published = papers.filter(p => p.category === 'Published papers').sort((a, b) => b.year - a.year);
const recent = papers.filter(p => p.recent).sort((a, b) => stamp(b) - stamp(a));
const selected = papers.filter(p => p.selected && !p.recent);
const topicCounts = {};
for (const p of papers) for (const topic of p.topics || []) topicCounts[topic] = (topicCounts[topic] || 0) + 1;
const topics = Object.keys(topicCounts).sort((a, b) => topicCounts[b] - topicCounts[a] || a.localeCompare(b));
const total = papers.length + work.length;

function page({ title, description, route = '', prefix = './', current = '', body, metadata = '', scripts = false }) {
  const cv = resource(prefix, profile.cv);
  const url = origin + '/' + route;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#141413" media="(prefers-color-scheme: dark)">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(origin)}/assets/rebecca-diamond.jpg">
<link rel="icon" href="${prefix}assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="${prefix}assets/fonts/newsreader-regular.ttf" as="font" type="font/ttf" crossorigin>
<link rel="stylesheet" href="${prefix}assets/style.css">
<script>document.documentElement.classList.add('js')</script>${metadata}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap">
    <a class="wordmark" href="${prefix}"${current === 'home' ? ' aria-current="page"' : ''}>${esc(profile.name)}</a>
    <nav class="site-nav" aria-label="Main">
      <ul>
        <li><a href="${prefix}research/"${current === 'research' ? ' aria-current="page"' : ''}>Research</a></li>
        <li><a href="${esc(cv)}">CV <span class="tag">PDF</span></a></li>
      </ul>
    </nav>
  </div>
</header>
<main id="main" class="wrap">
${body}
</main>
<footer class="site-footer">
  <div class="wrap">
    <div>
      <p class="footer-name">${esc(profile.name)}</p>
      <p>${esc(profile.department)}<br>${esc(profile.institution)}</p>
    </div>
    <div>
      <h2>Contact</h2>
      <p><a href="mailto:${esc(profile.email)}">${esc(profile.email)}</a><br>${esc(profile.office)}${profile.address ? `<br>${esc(profile.address)}` : ''}</p>
    </div>
    <div>
      <h2>Elsewhere</h2>
      <p><a href="${esc(cv)}">Curriculum vitae (PDF)</a>${profile.conference ? `<br><a href="${esc(profile.conference)}">Cities, Housing, and Society conference</a>` : ''}</p>
    </div>
  </div>
</footer>${scripts ? `\n<script src="${prefix}assets/site.js" defer></script>` : ''}
</body>
</html>
`;
}

// Journal names are set in italics; review status is emphasized.
function venue(p) {
  if (p.category === 'Published papers') {
    const comma = p.status.indexOf(',');
    return comma < 0 ? `<cite>${esc(p.status)}</cite>` : `<cite>${esc(p.status.slice(0, comma))}</cite>${esc(p.status.slice(comma))}`;
  }
  const review = /^(Revise and resubmit|Conditionally accepted), (.+)$/.exec(p.status || '');
  const status = review ? `<strong class="status">${esc(review[1])}</strong>, <cite>${esc(review[2])}</cite>` : p.status ? esc(p.status) : 'Working paper';
  return `${status}${p.date ? ` <span class="dot" aria-hidden="true">·</span> ${esc(p.date)}` : ''}`;
}

// One paper: title (opens the PDF), coauthors, then venue and links on a single line.
function paperRow(p, prefix) {
  const pdf = esc(resource(prefix, p.pdf));
  const source = p.abstractSource ? (p.abstractSource.includes('nber.org') ? 'NBER' : 'Project site') : '';
  const links = [
    `<a href="${pdf}" tabindex="-1" aria-hidden="true">PDF</a>`,
    p.abstract ? `<button type="button" class="js-only" data-abstract="abs-${esc(p.slug)}" aria-expanded="false" aria-controls="abs-${esc(p.slug)}">Abstract<span class="sr-only">: ${esc(p.title)}</span></button>` : '',
    p.citation ? `<a href="${prefix}citations/${esc(p.slug)}.bib" download aria-label="BibTeX citation for ${esc(p.title)}">BibTeX</a>` : '',
    source ? `<a href="${esc(p.abstractSource)}" aria-label="${source} page for ${esc(p.title)}">${source}</a>` : '',
  ].join('');
  const searchable = [p.title, profile.name, ...(p.coauthors || []), p.year, p.status, ...(p.topics || [])].join(' ');
  return `<article class="paper" id="${esc(p.slug)}" data-paper data-topics="${esc((p.topics || []).join('|'))}" data-search="${esc(searchable)}">
  <h3 class="paper-title"><a href="${pdf}">${esc(p.title)}<span class="sr-only"> (PDF)</span></a></h3>
  ${p.coauthors?.length ? `<p class="paper-authors">with ${esc(authors(p.coauthors))}</p>` : ''}
  <p class="paper-meta"><span class="venue">${venue(p)}</span><span class="paper-links">${links}</span></p>
  ${p.abstract ? `<div class="abstract" id="abs-${esc(p.slug)}"><p>${esc(p.abstract)}</p></div>` : ''}
</article>`;
}

function workRow(p, index, prefix) {
  return `<article class="paper" id="work-${index}" data-paper data-topics="" data-search="${esc([p.title, ...p.coauthors, profile.name].join(' '))}">
  <h3 class="paper-title">${esc(p.title)}</h3>
  <p class="paper-authors">with ${esc(authors(p.coauthors))}</p>
  ${p.note ? `<p class="paper-meta"><span class="venue">${esc(p.note)}</span>${p.pdf ? `<span class="paper-links"><a href="${esc(resource(prefix, p.pdf))}" aria-label="Original paper (PDF): ${esc(p.title)}">Original paper</a></span>` : ''}</p>` : ''}
</article>`;
}

async function save(name, html) { const dest = path.join(output, name); await mkdir(path.dirname(dest), { recursive: true }); await writeFile(dest, html); }
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(path.join(root, 'assets'), path.join(output, 'assets'), { recursive: true });
await cp(path.join(root, 'files'), path.join(output, 'files'), { recursive: true });

const icons = {
  mail: '<svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M2.5 5h15v10h-15zM2.5 5.5l7.5 6 7.5-6"/></svg>',
  download: '<svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M10 3v10m0 0 4-4m-4 4-4-4M3.5 16.5h13"/></svg>',
  arrow: '<svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M4 10h12m0 0-4.5-4.5M16 10l-4.5 4.5"/></svg>',
};

await save('index.html', page({
  title: `${profile.name} | ${profile.institution}`,
  description: `${profile.title}, ${profile.institution}. Research in housing, cities, labor markets, and economic inequality.`,
  current: 'home',
  scripts: true,
  metadata: `\n<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@type': 'Person', name: profile.name, url: origin + '/', jobTitle: profile.title, affiliation: { '@type': 'Organization', name: profile.institution }, image: origin + '/assets/rebecca-diamond.jpg', email: profile.email })}</script>`,
  body: `
<section class="hero" aria-labelledby="name">
  <img class="portrait" src="./assets/rebecca-diamond.jpg" alt="Portrait of ${esc(profile.name)}" width="200" height="250" fetchpriority="high">
  <div>
    <h1 id="name">${esc(profile.name)}</h1>
    <p class="role"><span>${esc(profile.title)}</span> <span class="dot" aria-hidden="true">·</span> <span>${esc(profile.institution)}</span></p>
    ${profile.notice ? `<aside class="notice" aria-labelledby="notice-title">
      <div>
        <h2 id="notice-title">${esc(profile.notice.title)}</h2>
        <p>${esc(profile.notice.text)}</p>
      </div>
      <a class="button primary" href="${esc(profile.notice.link)}">${esc(profile.notice.label)}${profile.notice.context ? `<span class="sr-only"> ${esc(profile.notice.context)}</span>` : ''}${icons.arrow}</a>
    </aside>` : ''}
    <p class="lead">${esc(profile.bio)}${profile.questions ? ' ' + rich(profile.questions, './') : ''}</p>
    ${profile.background ? `<p class="sub">${rich(profile.background, './')}</p>` : ''}
    <ul class="actions" id="contact">
      <li><a class="button primary" href="mailto:${esc(profile.email)}">${icons.mail}${esc(profile.email)}</a></li>
      <li><a class="button" href="${esc(resource('./', profile.cv))}">${icons.download}Curriculum vitae <span class="tag">PDF</span></a></li>
    </ul>
  </div>
</section>

<section class="band" aria-labelledby="recent-heading">
  <div class="band-head"><h2 id="recent-heading">Recent papers</h2></div>
  <div class="paper-list">${recent.map(p => paperRow(p, './')).join('\n')}</div>
</section>
${selected.length ? `
<section class="band" aria-labelledby="selected-heading">
  <div class="band-head"><h2 id="selected-heading">Selected publications</h2></div>
  <div class="paper-list">${selected.map(p => paperRow(p, './')).join('\n')}</div>
</section>
` : ''}
<section class="band" aria-labelledby="browse-heading">
  <div class="band-head"><h2 id="browse-heading">All research</h2></div>
  <div>
    <p class="browse-intro">${working.length} working papers, ${published.length} publications, and ${work.length} projects in progress.</p>
    <ul class="chips" aria-label="Browse research by topic">
      <li><a class="chip" href="./research/">Everything <span>${total}</span></a></li>
      ${topics.map(topic => `<li><a class="chip" href="./research/?topic=${encodeURIComponent(topic)}">${esc(topic)} <span>${topicCounts[topic]}</span></a></li>`).join('\n      ')}
    </ul>
  </div>
</section>`,
}));

await save('research/index.html', page({
  title: `Research | ${profile.name}`,
  description: `Working papers, published papers, and work in progress by ${profile.name}.`,
  route: 'research/',
  prefix: '../',
  current: 'research',
  scripts: true,
  body: `
<div class="page-head">
  <h1>Research</h1>
  <p class="page-intro">Working papers, publications, and projects in progress. Titles open the paper as a PDF.</p>
</div>
<div class="with-rail">
  <aside class="rail" aria-label="Find a paper">
    <div class="rail-block js-only">
      <label class="rail-label" for="paper-search">Search</label>
      <input id="paper-search" type="search" placeholder="Title or coauthor" autocomplete="off" enterkeyhint="search">
    </div>
    <div class="rail-block js-only" role="group" aria-labelledby="topic-label">
      <p class="rail-label" id="topic-label">Topic</p>
      <ul class="chips stacked">
        <li><button type="button" class="chip" data-topic="" aria-pressed="true">All topics <span>${total}</span></button></li>
        ${topics.map(topic => `<li><button type="button" class="chip" data-topic="${esc(topic)}" aria-pressed="false">${esc(topic)} <span>${topicCounts[topic]}</span></button></li>`).join('\n        ')}
      </ul>
    </div>
    <nav class="rail-block" aria-labelledby="sections-label">
      <p class="rail-label" id="sections-label">Jump to</p>
      <ul class="toc">
        <li><a href="#working-papers">Working papers <span>${working.length}</span></a></li>
        <li><a href="#published-papers">Publications <span>${published.length}</span></a></li>
        <li><a href="#work-in-progress">Work in progress <span>${work.length}</span></a></li>
      </ul>
    </nav>
    <div class="rail-block js-only"><button type="button" class="text-button" id="toggle-abstracts" aria-pressed="false">Show all abstracts</button></div>
  </aside>
  <div class="rail-content">
    <p class="result-count" id="result-count" role="status" aria-live="polite"></p>
    <section class="group" id="working-papers" aria-labelledby="working-heading"><h2 id="working-heading">Working papers</h2><div class="paper-list">${working.map(p => paperRow(p, '../')).join('\n')}</div></section>
    <section class="group" id="published-papers" aria-labelledby="published-heading"><h2 id="published-heading">Publications</h2><div class="paper-list">${published.map(p => paperRow(p, '../')).join('\n')}</div></section>
    <section class="group" id="work-in-progress" aria-labelledby="progress-heading"><h2 id="progress-heading">Work in progress</h2><div class="paper-list">${work.map((p, i) => workRow(p, i, '../')).join('\n')}</div></section>
    <div class="no-results" id="no-results" hidden><p>No papers match.</p><button type="button" class="text-button" id="clear-filters">Clear search and topic</button></div>
  </div>
</div>`,
}));

// Keep previously published URLs working without making them stops in navigation.
function redirect({ title, target, prefix, route }) {
  return page({ title: `${title} | ${profile.name}`, description: title, route, prefix, metadata: `\n<meta name="robots" content="noindex">\n<meta http-equiv="refresh" content="0;url=${esc(target)}">`, body: `<div class="redirect-page"><h1>${esc(title)}</h1><p><a href="${esc(target)}">Continue <span aria-hidden="true">→</span></a></p></div>` });
}
for (const p of papers) {
  await save(`research/${p.slug}/index.html`, redirect({ title: p.title, target: `../#${p.slug}`, prefix: '../../', route: `research/#${p.slug}` }));
  if (p.citation) {
    await save(`citations/${p.slug}.bib`, p.citation + '\n');
    await save(`research/${p.slug}/citation.bib`, p.citation + '\n');
  }
}
await save('cv/index.html', redirect({ title: 'Curriculum vitae', target: resource('../', profile.cv), prefix: '../', route: 'cv/' }));
await save('home/index.html', redirect({ title: profile.name, target: '../', prefix: '../', route: '' }));
await save('404.html', page({ title: `Page not found | ${profile.name}`, description: 'This page could not be found.', prefix: origin + '/', body: `<div class="redirect-page"><h1>Page not found</h1><p>The page may have moved. <a href="${origin}/">Return to the homepage</a> or <a href="${origin}/research/">browse the research</a>.</p></div>` }));
await save('.nojekyll', '');
if (!new URL(origin).hostname.endsWith('.github.io')) await save('CNAME', new URL(origin).hostname + '\n');
await save('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
await save('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['', 'research/'].map(route => `<url><loc>${esc(origin + '/' + route)}</loc></url>`).join('')}</urlset>\n`);
console.log(`Built home and research, retaining ${papers.length} paper URL redirects and citation downloads.`);
