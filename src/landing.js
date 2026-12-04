/**
 * Draws the landing screen ahead of the app.
 *
 * Fills the version badges, draws the landing's icons and the template rows,
 * starts downloading the template diagrams when asked to and then sets
 * `data-drawn` on the landing, which shows the card in its final layout.
 */

import { initIcons } from './icons.js';
import { VERSION } from './version.js';
import { downloadTemplates, drawTemplateList } from './template-list.js';
import { $, queryAll } from './dom.js';

/**
 * Draws the landing. `download` starts the template downloads, which a page
 * that opens a diagram of its own leaves off.
 */
export function drawLanding({ download }) {
  const landing = $('landing');

  queryAll('[data-version]').forEach((el) => {
    el.textContent = VERSION;
  });

  initIcons(landing);
  drawTemplateList();

  if (download) {
    downloadTemplates();
  }

  landing.toggleAttribute('data-drawn', true);
}
