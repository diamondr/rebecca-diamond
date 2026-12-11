import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'docs');
async function files(dir) {
  return (await Promise.all((await readdir(dir,{withFileTypes:true})).map(e=>e.isDirectory()?files(path.join(dir,e.name)):path.join(dir,e.name)))).flat();
}
const generated = await files(output);
const htmlFiles = generated.filter(f=>f.endsWith('.html'));
const documents = new Map(await Promise.all(htmlFiles.map(async f=>[f,await readFile(f,'utf8')])));
let linkCount=0;
for(const [file,html] of documents) {
  assert.equal((html.match(/<h1[\s>]/g)||[]).length, 1, `One H1: ${file}`);
  assert.match(html,/<html lang="en">/);
  assert.match(html,/<meta name="viewport"/);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length,`Duplicate IDs: ${file}`);
  for(const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const value=match[1].replaceAll('&amp;','&');
    if(/^(?:https?:|mailto:)/.test(value)) continue;
    const [pathname,hash] = value.split('#');
    const clean=decodeURIComponent(pathname.split('?')[0]);
    let target=clean?path.resolve(path.dirname(file),clean):file;
    assert.ok(target.startsWith(output+path.sep)||target===output,`Link escapes output: ${value}`);
    const info=await stat(target).catch(()=>null);
    assert.ok(info,`Missing target ${value} in ${file}`);
    if(info.isDirectory()) target=path.join(target,'index.html');
    assert.ok(await stat(target).catch(()=>null),`Missing page ${target}`);
    if(hash) assert.ok((documents.get(target)||'').includes(`id="${hash}"`),`Missing anchor ${value} in ${file}`);
    linkCount++;
  }
}
// Reading a paper must not require navigating through a duplicate detail page.
const home = documents.get(path.join(output,'index.html'));
const research = documents.get(path.join(output,'research/index.html'));
for (const html of [home,research]) {
  assert.ok(!html.includes('>Details</a>'));
  assert.match(html, /<div class="abstract" id="abs-/, 'Verified abstracts are in the page itself');
  assert.match(html, /<a href="\.\.?\/files\/rebecca-diamond-cv\.pdf">CV <span class="tag">PDF<\/span><\/a>/, 'The CV link says it is a PDF');
  assert.match(html, /<script src="\.\.?\/assets\/site\.js" defer>/);
  const titles = [...html.matchAll(/<h3 class="paper-title"><a href="([^"]+)"/g)];
  assert.ok(titles.length > 0);
  for (const m of titles) assert.match(m[1],/^\.\.?\/files\/[^/]+\.pdf$/,'Paper titles open locally hosted PDFs directly');
}
// Every page carries the same header navigation and the contact footer.
for (const [file,html] of documents) {
  assert.match(html, /<nav class="site-nav" aria-label="Main">\s*<ul>\s*<li><a href="[^"]*research\/"[^>]*>Research<\/a><\/li>\s*<li><a href="[^"]*rebecca-diamond-cv\.pdf">CV /, `Same navigation: ${file}`);
  assert.match(html, /<footer class="site-footer">[\s\S]*mailto:/, `Contact footer: ${file}`);
}
assert.match(home, /aria-current="page">Rebecca Diamond</, 'Home marks itself as the current page');
assert.match(research, /aria-current="page">Research</, 'Research marks itself as the current page');
// A notice in profile.json (e.g. a hiring call) appears above the introduction, with its link.
const profile = JSON.parse(await readFile(path.join(root,'content/profile.json'),'utf8'));
if (profile.notice) {
  const notice = home.match(/<aside class="notice" aria-labelledby="notice-title">[\s\S]*?<\/aside>/)?.[0];
  assert.ok(notice && home.indexOf(notice) < home.indexOf('<p class="lead">'), 'The notice sits above the introduction');
  assert.match(profile.notice.link, /^https:\/\//, 'The notice links to an https page');
  assert.ok(notice.includes(`href="${profile.notice.link.replaceAll('&','&amp;')}"`), 'The notice button opens its link');
  assert.ok(notice.includes(`>${profile.notice.label}<`), 'The notice button shows its label');
}
assert.equal((research.match(/<article class="paper"/g)||[]).length, 24, 'Research lists every paper and project');
const papers = JSON.parse(await readFile(path.join(root,'content/papers.json'),'utf8'));
assert.equal(papers.length,21,'All existing papers are retained');
assert.equal(new Set(papers.map(p=>p.slug)).size,21,'Unique paper URLs');
assert.equal(papers.filter(p=>p.recent).length,3);
assert.ok(papers.filter(p=>p.recent).every(p=>p.year===2026));
assert.ok(papers.filter(p=>p.recent).every(p=>p.abstract.length>100&&p.citation));
const selected = papers.filter(p=>p.selected);
assert.ok(selected.length>0&&selected.every(p=>p.category==='Published papers'&&!p.recent),'Selected publications are published papers');
for (const p of [...papers.filter(p=>p.recent),...selected]) assert.ok(home.includes(`<article class="paper" id="${p.slug}"`),`Homepage shows ${p.slug}`);
for(const html of documents.values()) {
  assert.ok(!/>(?:Code|Data|Replication|Awards|Featured press)<\//i.test(html),'No excluded sections or resource links');
}

const manifest = JSON.parse(await readFile(path.join(root,'content/pdf-manifest.json'),'utf8'));
assert.equal(manifest.length,23,'All original papers and CV are hosted locally');
assert.equal((await readdir(path.join(root,'files'))).length,23,'No stray downloads');
for (const record of manifest) {
  for (const base of [root,output]) {
    const bytes = await readFile(path.join(base,record.file));
    assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
    assert.equal(bytes.length,record.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),record.sha256,`Original PDF preserved: ${record.file}`);
  }
}
for (const html of documents.values()) assert.ok(!html.includes('sharepoint.com'),'No SharePoint links');

// Exercise the actual browser script against a minimal DOM to verify filtering,
// Unicode matching, query restoration, empty states, reset behavior, and abstracts.
const controls = {};
const element = props => ({hidden:false, listeners:{}, attributes:{}, addEventListener(name,fn){this.listeners[name]=fn;}, setAttribute(name,value){this.attributes[name]=value;}, getAttribute(name){return this.attributes[name];}, ...props});
controls['paper-search']=element({value:'',focus(){this.focused=true;}});
controls['result-count']=element({textContent:''});
controls['no-results']=element({hidden:true});
controls['clear-filters']=element({});
controls['toggle-abstracts']=element({textContent:'Show all abstracts'});
controls['abs-glp']=element({classList:{toggle(_name,open){controls['abs-glp'].open=open;}}});
const abstractButton=element({dataset:{abstract:'abs-glp'}});
const chips=['','Housing','Labor','Methods'].map(topic=>element({dataset:{topic}}));
const rows = [
  element({dataset:{search:'GLP-1 Rebecca Diamond 2026',topics:'Labor'}}),
  element({dataset:{search:'Rental Property Stephanie Kestelman 2026',topics:'Housing'}}),
  element({dataset:{search:'Clustering Michal Kolesár 2012',topics:'Methods'}})
];
const group = element({id:'working-papers',querySelectorAll(){return rows;}});
const groupCount=element({textContent:''});
const groupLink=element({parentElement:element({}),querySelector(){return groupCount;}});
const location={pathname:'/research/',search:'?q=kolesar',hash:''};
let lastUrl='';
const selectors={'[data-abstract]':[abstractButton],'.chip[data-topic]':chips,'[data-paper]':rows,'.group':[group]};
const document={getElementById(id){return controls[id];},querySelectorAll(selector){assert.ok(selector in selectors,`Unexpected selector ${selector}`);return selectors[selector];},querySelector(){return groupLink;}};
vm.runInNewContext(await readFile(path.join(root,'assets/site.js'),'utf8'),{document,location,history:{replaceState(_a,_b,url){lastUrl=url;}},URLSearchParams});
assert.deepEqual(rows.map(r=>r.hidden),[true,true,false],'Restore query and match diacritics');
controls['paper-search'].value='2026'; chips[1].listeners.click();
assert.deepEqual(rows.map(r=>r.hidden),[true,false,true],'Combine search and topic');
assert.match(lastUrl,/q=2026&topic=Housing/);
assert.deepEqual(chips.map(c=>c.attributes['aria-pressed']),['false','true','false','false'],'Only the chosen topic is pressed');
assert.equal(groupCount.textContent,1,'Section count follows the filter');
assert.equal(controls['result-count'].textContent,'Showing 1 of 3 in Housing');
controls['paper-search'].value='nonexistent'; controls['paper-search'].listeners.input();
assert.equal(controls['no-results'].hidden,false); assert.equal(group.hidden,true); assert.equal(groupLink.parentElement.hidden,true);
controls['clear-filters'].listeners.click();
assert.ok(rows.every(r=>!r.hidden)); assert.equal(group.hidden,false); assert.equal(controls['no-results'].hidden,true); assert.equal(lastUrl,'/research/');
assert.equal(controls['result-count'].textContent,'');
abstractButton.listeners.click();
assert.equal(controls['abs-glp'].open,true); assert.equal(abstractButton.attributes['aria-expanded'],'true');
abstractButton.listeners.click();
assert.equal(controls['abs-glp'].open,false); assert.equal(abstractButton.attributes['aria-expanded'],'false');
controls['toggle-abstracts'].listeners.click();
assert.equal(controls['abs-glp'].open,true); assert.equal(controls['toggle-abstracts'].textContent,'Hide all abstracts');
console.log(`Passed: ${htmlFiles.length} HTML pages, ${linkCount} internal links/assets, 23 original PDFs, research migration, and search interaction checks.`);
