/**
 * Draws the landing screen before the diagram libraries and the app load.
 *
 * Runs from the document head, ahead of the deferred vendor scripts, and
 * imports only small modules and the Shoelace button the card shows, so it
 * runs once the button is defined.
 *
 * index.html preloads each of its own modules, so they download together
 * rather than 1 import level at a time.
 */

import '../assets/vendor/shoelace/components/button/button.js';
import { drawLanding } from './landing.js';
import { linkParams } from './doc-link.js';

// A link opens its own diagram, so the page sends no request for it.
drawLanding({ download: !linkParams(window.location.hash) });
