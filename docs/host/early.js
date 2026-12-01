import { bootstrapAuthoritative, createBrowserHost } from './BrowserHost.js';
import { startSessionReceiver } from '../io/SessionReceiver.js';
import { ensureIsolation } from './coi.js';
import { setLoadStep, finishLoadProgress, startBootProgress, isFirstStart } from '../ui/BootProgress.js';

// The load progress overlay is on screen from the first paint (index.html):
// from here on its seconds counter runs and its bar moves with the download.
startBootProgress();

// This module is loaded before the application module. It captures the
// launch capability in module-private state and removes it before any later
// application fetch can inherit it through a Referer header.
const launch = (() => {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('_crysviz_manifest')) return { present: false, capability: null };
  const capability = params.get('_crysviz_manifest');
  const url = new URL(window.location.href);
  url.searchParams.delete('_crysviz_manifest');
  window.history.replaceState({}, document.title, url.toString());
  return { present: true, capability };
})();

// Widget mode (?widget=1): capture the launch URL and suppress the full-UI
// chrome up front so it never flashes before WidgetMode.js takes over. The
// href is captured here, before FileURLLoader strips the #load-file hash, so
// the widget's logo can link back to the same structure in the full UI.
//
// `restorePrefs`: whether the embed re-applies the per-structure preferences
// (per-atom colours, focus regions — state/structurePrefs.js) this browser
// saved for the same structure in an earlier full-app session. Off by
// default: the embed has no UI to see, change or reset them, so a viewer
// would be stuck with someone's old customisation and no way out. `prefs=1`
// opts in (an embedder that wants the viewer's own tweaks to carry over).
const widget = (() => {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('widget')) return { present: false, href: '', restorePrefs: true };
  const href = window.location.href;
  const restorePrefs = params.get('prefs') === '1';
  document.body.classList.add('widget-mode', 'panel-hidden');
  document.getElementById('ui')?.classList.add('panel-hidden');
  return { present: true, href, restorePrefs };
})();

// #load-message / #load-opener: the structure arrives over postMessage rather
// than in the URL (io/SessionReceiver.js). Listen now, before the app module
// graph loads, so a sender that posts as soon as the page exists is not missed.
if (window.location.hash === '#load-message') startSessionReceiver('message');
else if (window.location.hash === '#load-opener') startSessionReceiver('opener');

// Install the public object while the core module graph is still evaluating.
// It remains NOT_READY until core supplies its private callbacks and finishes
// the authoritative bootstrap.
const hostController = createBrowserHost();
hostController.install();

async function start() {
  // Opt-in cross-origin isolation (multi-threaded PET-MAD): when the user has
  // asked for it and the page is not isolated yet, this registers the header
  // service worker and reloads — nothing else should boot in that case.
  if (await ensureIsolation()) return;
  try {
    await bootstrapAuthoritative({
      host: hostController,
      launch,
      initialize: async () => {
        if (widget.present) {
          // Before initializeCore: the default / #load-file structure is
          // loaded inside it, and initializeUIOnLoad reads this flag then.
          const { general } = await import('../state/store.js');
          general.restoreStoredPrefs = widget.restorePrefs;
        }
        const core = await import('../core/crystal-viewer.js');
        setLoadStep('Starting the viewer…', { fraction: 0.55 });
        // A first start-up in this browser (no saved settings yet) that shows
        // the example structure draws it before downloading and building the
        // windows: on a slow connection it is on screen ~1.3 s sooner. Later
        // start-ups build the windows first, as their code applies saved
        // settings (per-structure prefs, custom colours) before the first
        // structure. Not for a host launch (its files may need the full app,
        // e.g. the CIF symmetry prompt) nor the embed (no windows).
        const structureFirst = !launch.present && !widget.present && isFirstStart();
        // keep: the structures kept in this browser come back in the app,
        // never inside an embed.
        return core.initializeCore(hostController, { structureFirst, keep: !widget.present });
      },
    });
    hostController.markReady();
    finishLoadProgress();
    if (widget.present) {
      const { initWidgetMode } = await import('../ui/WidgetMode.js');
      await initWidgetMode({ href: widget.href });
    } else {
      // Files the OS opened with the installed app: after start-up, so they
      // load after the default structure and are the one shown.
      const { acceptLaunchedFiles } = await import('../ui/StructureInputModule.js');
      acceptLaunchedFiles();
    }
  } catch (error) {
    finishLoadProgress();
    hostController.reportError(error);
    hostController.close();
    const status = document.getElementById('status');
    if (status) status.textContent = `Error: ${error.message}`;
    // The embed hides all app chrome, so a boot failure would otherwise be a
    // silent blank iframe. Surface a minimal plain-text notice (styled in
    // widgetMode.css). document.body already carries widget-mode from the top.
    if (widget.present && !document.getElementById('widgetBootError')) {
      const el = document.createElement('div');
      el.id = 'widgetBootError';
      el.className = 'widget-boot-error';
      el.textContent = 'CrysViz could not load this structure.';
      document.body.appendChild(el);
    }
    // Message first: Firefox reports a bare Error argument's text as just
    // "Error", which leaves console scrapers (and the browser tests) blind.
    console.error(`CrysViz boot failed: ${error?.message ?? error}`, error);
  }
}

void start();
