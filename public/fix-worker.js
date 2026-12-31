// Works out fix options away from the page, so dragging and typing never stutter while it thinks.
// It only ever receives a design and the person's unit settings, and only sends back option lists.
import { checks } from './design.js';
import { fixOptions } from './fixes.js';
import { len } from './settings.js';

self.onmessage = ({ data }) => {
  const { id, design, settings } = data || {};
  try {
    const S = { units: settings?.units === 'in' ? 'in' : 'cm' };
    const L = n => len(n, S);
    let n = 0;
    const out = checks(design, L).filter(c => c.level === 'problem')
      .map(c => [c.text, fixOptions(design, c, L, n++)]);
    self.postMessage({ id, options: out });
  } catch {
    self.postMessage({ id, options: null });
  }
};
