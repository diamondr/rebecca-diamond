// Enhancements only: without JavaScript every paper and abstract is shown.

// Abstracts expand in place, on the homepage and the research list.
const abstractButtons = [...document.querySelectorAll('[data-abstract]')];
const setAbstract = (button, open) => {
  document.getElementById(button.dataset.abstract).classList.toggle('open', open);
  button.setAttribute('aria-expanded', String(open));
};
for (const button of abstractButtons) {
  button.addEventListener('click', () => setAbstract(button, button.getAttribute('aria-expanded') !== 'true'));
}
const toggleAll = document.getElementById('toggle-abstracts');
if (toggleAll) {
  toggleAll.addEventListener('click', () => {
    const open = toggleAll.getAttribute('aria-pressed') !== 'true';
    abstractButtons.forEach(button => setAbstract(button, open));
    toggleAll.setAttribute('aria-pressed', String(open));
    toggleAll.textContent = open ? 'Hide all abstracts' : 'Show all abstracts';
  });
}

// Research list: search and topic filter, kept in the URL so a filtered view can be shared.
const search = document.getElementById('paper-search');
const chips = [...document.querySelectorAll('.chip[data-topic]')];
if (search && chips.length) {
  const papers = [...document.querySelectorAll('[data-paper]')];
  const groups = [...document.querySelectorAll('.group')].map(group => ({
    group,
    members: [...group.querySelectorAll('[data-paper]')],
    link: document.querySelector(`.toc a[href="#${group.id}"]`),
  }));
  const count = document.getElementById('result-count');
  const empty = document.getElementById('no-results');
  const normalize = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  let topic = '';
  function apply() {
    const words = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const paper of papers) {
      const text = normalize(paper.dataset.search);
      const visible = words.every(word => text.includes(word)) && (!topic || paper.dataset.topics.split('|').includes(topic));
      paper.hidden = !visible;
      if (visible) shown++;
    }
    for (const { group, members, link } of groups) {
      const visible = members.filter(paper => !paper.hidden).length;
      group.hidden = !visible;
      if (link) {
        link.parentElement.hidden = !visible;
        link.querySelector('span').textContent = visible;
      }
    }
    for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.topic === topic));
    count.textContent = words.length || topic ? `Showing ${shown} of ${papers.length}${topic ? ` in ${topic}` : ''}` : '';
    empty.hidden = shown !== 0;
    const params = new URLSearchParams();
    if (search.value.trim()) params.set('q', search.value.trim());
    if (topic) params.set('topic', topic);
    history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '') + location.hash);
  }
  const params = new URLSearchParams(location.search);
  search.value = params.get('q') || '';
  const wanted = params.get('topic') || '';
  if (chips.some(chip => chip.dataset.topic === wanted)) topic = wanted;
  search.addEventListener('input', apply);
  for (const chip of chips) chip.addEventListener('click', () => { topic = chip.dataset.topic; apply(); });
  document.getElementById('clear-filters').addEventListener('click', () => { search.value = ''; topic = ''; apply(); search.focus(); });
  apply();
}
