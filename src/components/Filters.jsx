import { useEffect, useRef, useState } from 'preact/hooks';
import { matchingRules } from '../filter.js';

export default function Filters({rules}) {
  const [query, search] = useState('');
  const [family, filter] = useState('');
  const [selected, select] = useState('');
  const [ready, setReady] = useState(false);
  const input = useRef(null);
  const matches = matchingRules(rules, query, family);
  const active = matches.find(rule => rule.id === selected) ?? matches[0];
  useEffect(() => {
    setReady(true);
    // Keep the last visible match through empty results and reset, as offline does.
    if (active) select(active.id);
    for (const article of document.querySelectorAll('[data-rule]')) {
      article.hidden = article.dataset.rule !== active?.id;
    }
  }, [active]);
  return <div class="filters" hidden={!ready}>
    <label>Find a rule<input type="search" ref={input} value={query} onInput={e => search(e.currentTarget.value)} /></label>
    <label>Rule family<select value={family} onChange={e => filter(e.currentTarget.value)}>
      <option value="">All families</option>
      {[...new Set(rules.map(r => r.family))].map(label => <option key={label}>{label}</option>)}
    </select></label>
    <button type="button" onClick={() => { search(''); filter(''); input.current.focus(); }}>Reset filters</button>
    <label>Choose a rule · <span role="status" id="ns-count">{matches.length ? `${matches.length} rule${matches.length === 1 ? '' : 's'}` : 'No matching rules'}</span>
      <select id="ns-rule" disabled={!active} value={active?.id} onChange={e => select(e.currentTarget.value)}>
        {matches.map(r => <option key={r.id} value={r.id}>{r.id} · {r.title}</option>)}
      </select>
    </label>
  </div>;
}
