import {
  getActiveStructure,
  getContainerForStructure,
  getContainerId,
  onActiveStructureChange,
} from '../state/structures.js';
import { LOAD_HASH_RE } from '../io/SessionReceiver.js';
import { structureContent } from '../model/structureRevision.js';
import { diffSnapshots, takeSnapshot } from './userChanges.js';
import { setDownloadSink, settleDownloads } from './downloadSink.js';
import {
  COMMAND_HANDLERS,
  ERROR_KINDS,
  addressedIndices,
  checkExpectedRevision,
  commandError,
  errorRecord,
  requirePeriodicOption,
  responseOrThrow,
  safeError,
  safeName,
  sameOriginURL,
  snapshotForContainer,
  strictFetch,
} from './commands.js';
import { watchSelection } from './query.js';

const PROTOCOL_VERSION = 1;
const EVENT_NAMES = new Set([
  'ready',
  'structure_loaded',
  'active_structure_changed',
  'error',
  'closed',
  // The user's hand edits as they happen, in host-launched windows (watchUserChanges).
  'user_changed',
]);
/** Quiet time after the user's last interaction before the window is compared (ms). */
const USER_CHECK_DELAY_MS = 250;

function deepFreeze(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  for (const child of Object.values(value)) deepFreeze(child, seen);
  return Object.freeze(value);
}

function errorFromThrown(error, fallbackCode = 'COMMAND_FAILED') {
  return safeError(error, fallbackCode);
}

function activeSnapshot() {
  const structure = getActiveStructure();
  const container = getContainerForStructure(structure);
  if (!container) return null;
  const frame = container.structures.indexOf(structure);
  return { id: getContainerId(container), frame };
}

function normalizeEvent(event, data = undefined) {
  if (!EVENT_NAMES.has(event)) return null;
  const record = { event };
  if (data !== undefined) {
    if (event === 'error') record.data = safeError(data);
    else if (event === 'ready') record.data = { protocolVersion: PROTOCOL_VERSION };
    else if (event === 'structure_loaded') record.data = {
      id: String(data.id), name: String(data.name), frames: Number(data.frames),
      active: data.active === true, activeFrame: data.activeFrame == null ? null : Number(data.activeFrame),
    };
    else if (event === 'active_structure_changed') record.data = {
      id: String(data.id), frame: Number(data.frame),
    };
    else if (event === 'user_changed') record.data = JSON.parse(JSON.stringify(data));
  }
  return deepFreeze(record);
}

function removeQueryParameter(name) {
  const url = new URL(window.location.href);
  url.searchParams.delete(name);
  window.history.replaceState({}, document.title, url.toString());
}

/**
 * Build and install the frozen browser host facade. The returned controller is
 * intentionally private to the bootstrap coordinator; only the frozen facade
 * is put on window.
 */
/** @param {{loadStructure?: Function, selectStructure?: Function, applyFrameFast?: Function, commitPositions?: Function, recenterCamera?: Function, rotateCamera?: Function, setViewDirection?: Function, setRenderPipeline?: Function, getRenderPipeline?: Function, requestRender?: Function, captureSceneToPng?: Function, captureSceneToSvg?: Function}} [initialDeps] */
export function createBrowserHost(initialDeps = {}) {
  const initialOrigin = window.location.origin;
  const subscribers = new Set();
  const replay = new Map();
  /** @type {Record<string, any>} the app functions the command handlers call */
  const deps = { ...initialDeps };
  let bridgeCapability;
  let bridgeReceiver = null;
  let ready = false;
  /** The window as the last command left it (userChanges.js), null before the first. */
  let lastSnapshot = null;
  /** Atom ids per revision this host has seen, newest last: the expectedRevision guard compares them. */
  const revisionIds = new Map();
  const REMEMBERED_REVISIONS = 64;
  function remember(snapshot) {
    if (!snapshot.revision || !snapshot.ids) return;
    revisionIds.delete(snapshot.revision);
    revisionIds.set(snapshot.revision, snapshot.ids);
    if (revisionIds.size > REMEMBERED_REVISIONS) revisionIds.delete(revisionIds.keys().next().value);
  }
  let closed = false;
  /** Commands running now, and how many have started: the user-change watcher stays out of their way. */
  let inFlight = 0;
  let commandsStarted = 0;

  function configure(next = {}) {
    for (const [name, value] of Object.entries(next)) {
      if (typeof value === 'function') deps[name] = value;
    }
  }

  // A download offered by downloadBlob: when Python saves downloads (a download
  // folder is set), the host reserves a one-use upload URL (the route save_image
  // uses), the file goes there, and Python saves it. Resolves false when the host
  // declines, and the app downloads it the usual way.
  async function saveThroughHost(fileName, blob) {
    const api = window.pywebview?.api;
    if (!bridgeCapability || typeof api?.reserve_download !== 'function') return false;
    const type = (blob.type || 'application/octet-stream').toLowerCase();
    const url = await api.reserve_download(bridgeCapability, String(fileName), type);
    if (typeof url !== 'string') return false;
    const response = await strictFetch(url, { method: 'POST', headers: { 'Content-Type': type }, body: blob });
    await responseOrThrow(response, 'DOWNLOAD_UPLOAD_FAILED', 'Could not hand the download to the host');
    return await api.download_done(bridgeCapability, url) === true;
  }

  function captureBridgeReceiver() {
    if (bridgeReceiver) return;
    const api = window.pywebview?.api;
    if (!api || typeof api.receive_event !== 'function') return;
    const receiveEvent = api.receive_event;
    bridgeReceiver = (capability, record) => receiveEvent.call(api, capability, record);
  }

  window.addEventListener('pywebviewready', captureBridgeReceiver);
  captureBridgeReceiver();

  function forwardToBridge(record) {
    if (!bridgeCapability) return;
    if (!bridgeReceiver) return;
    let current;
    try {
      current = new URL(window.location.href);
    } catch {
      return;
    }
    if (current.origin !== initialOrigin
      || !/^https?:$/.test(current.protocol)
      || !['127.0.0.1', 'localhost'].includes(current.hostname)) return;
    try {
      const result = bridgeReceiver(bridgeCapability, record);
      Promise.resolve(result).catch(() => console.warn('CrysViz host bridge callback failed'));
    } catch {
      console.warn('CrysViz host bridge callback failed');
    }
  }

  function emit(event, data = undefined) {
    const record = normalizeEvent(event, data);
    if (!record) return;
    if (event === 'ready' || event === 'closed') replay.set(event, record);
    forwardToBridge(record);
    for (const callback of [...subscribers]) {
      try { callback(record); } catch (error) { console.error('CrysViz host subscriber failed', error); }
    }
  }

  function reportError(error, code = 'BOOTSTRAP_FAILED') {
    const normalized = errorFromThrown(error, code);
    emit('error', normalized);
    return normalized;
  }

  async function dispatchRequest(request) {
    if (!request || typeof request !== 'object' || Array.isArray(request)
      || typeof request.command !== 'string') {
      const error = errorRecord('INVALID_REQUEST', 'Request must contain a command string');
      emit('error', error);
      return { ok: false, error };
    }
    if (!Object.hasOwn(COMMAND_HANDLERS, request.command)) {
      const error = errorRecord('UNKNOWN_COMMAND', `Unknown host command: ${request.command}`);
      emit('error', error);
      return { ok: false, error };
    }
    inFlight += 1;
    commandsStarted += 1;
    // What the user changed by hand since the previous command (or since the
    // watcher last reported) goes back with this one.
    const now = await takeSnapshot(deps);
    remember(now);
    const sinceLastCall = diffSnapshots(lastSnapshot, now);
    // A command that changed the structure without saying so (crysviz:atoms-changed) is
    // announced here, so open windows that mirror it, such as the structure editor, follow.
    const before = getActiveStructure();
    const beforeContent = before ? structureContent(before) : null;
    let announced = false;
    const heard = () => { announced = true; };
    document.addEventListener('crysviz:atoms-changed', heard);
    try {
      const ctx = { deps, emit, origin: window.location.origin };
      let args = request.args;
      // Any command may carry expectedRevision (a structure.revision the caller saw):
      // it runs as long as the atoms it addresses by index are still the same atoms.
      if (args && typeof args === 'object' && !Array.isArray(args) && 'expectedRevision' in args) {
        const { expectedRevision, exactRevision, ...rest } = args;
        checkExpectedRevision(expectedRevision, addressedIndices(rest), (revision) => revisionIds.get(revision),
          exactRevision === true);
        args = rest;
      }
      const result = await COMMAND_HANDLERS[request.command](args, ctx);
      // Files a command caused through the app's own download path (a clicked
      // Save or Download button) are written before the command answers.
      await settleDownloads();
      const plain = result && typeof result === 'object' && !Array.isArray(result);
      return { ok: true, result: sinceLastCall && plain ? { ...result, sinceLastCall } : result };
    } catch (error) {
      const normalized = errorFromThrown(error);
      // The world saying no (the structure changed, a job is running, atoms would
      // collide) is an ordinary result, so the client does not report a failed tool.
      if (ERROR_KINDS[normalized.code] === 'outcome') {
        return { ok: true, result: {
          applied: false, reason: normalized.message, code: normalized.code,
          ...(normalized.details || {}), ...(sinceLastCall ? { sinceLastCall } : {}),
        } };
      }
      if (sinceLastCall) normalized.details = { ...(normalized.details || {}), sinceLastCall };
      emit('error', normalized);
      return { ok: false, error: normalized };
    } finally {
      document.removeEventListener('crysviz:atoms-changed', heard);
      if (!announced && before && getActiveStructure() === before && structureContent(before) !== beforeContent) {
        document.dispatchEvent(new CustomEvent('crysviz:atoms-changed'));
      }
      // The app redraws on demand, asked by a catch-all on the user's DOM
      // events (render/AnimateModule.js wireRenderOnDemand). A host command
      // has no such event, so it asks once itself, or a change it made (a
      // colour, a highlight) would show only on the user's next click.
      deps.requestRender?.();
      // The window as this command left it: the next command compares against it.
      lastSnapshot = await takeSnapshot(deps);
      remember(lastSnapshot);
      inFlight -= 1;
    }
  }

  // The user's hand edits as they happen. A moment after any user interaction
  // (or an atoms-changed from a window), the window is compared with the last
  // baseline using the same snapshot and diff a command attaches as
  // sinceLastCall, and a difference goes out as a user_changed event. Either
  // way the baseline moves on, so a change is reported once: by this event, or
  // by the next command's sinceLastCall if no check ran in between. Nothing is
  // compared while a command runs, and what a command does is its own result.
  let watchTimer = 0;
  let watching = false;
  function scheduleUserCheck() {
    clearTimeout(watchTimer);
    watchTimer = setTimeout(checkUserChanges, USER_CHECK_DELAY_MS);
  }
  async function checkUserChanges() {
    watchTimer = 0;
    if (closed || !ready || !lastSnapshot) return;
    if (inFlight) { scheduleUserCheck(); return; }
    const started = commandsStarted;
    const now = await takeSnapshot(deps);
    // A command ran meanwhile: its own snapshot is the newer baseline.
    if (inFlight || commandsStarted !== started) { scheduleUserCheck(); return; }
    const changes = diffSnapshots(lastSnapshot, now);
    lastSnapshot = now;
    remember(now);
    if (changes) emit('user_changed', changes);
  }
  /** Start watching (host-launched windows and subscribers only: a plain browser visit pays nothing). */
  function watchUserChanges() {
    if (watching) return;
    watching = true;
    // The same user events that ask for a redraw (render/AnimateModule.js), plus the wheel (zoom).
    for (const type of ['pointerup', 'change', 'keyup', 'wheel']) {
      document.addEventListener(type, scheduleUserCheck, { capture: true, passive: true });
    }
    document.addEventListener('crysviz:atoms-changed', scheduleUserCheck);
    onActiveStructureChange(scheduleUserCheck);
    takeBaseline();
  }
  /** The baseline the first check compares against, once ready, if no command has set one yet. */
  function takeBaseline() {
    if (!watching || !ready || lastSnapshot) return;
    takeSnapshot(deps).then((snapshot) => { if (!lastSnapshot) { lastSnapshot = snapshot; remember(snapshot); } });
  }

  async function dispatch(request) {
    if (closed) return { ok: false, error: errorRecord('VIEWER_CLOSED', 'Viewer host is closed') };
    if (!ready) return { ok: false, error: errorRecord('NOT_READY', 'Viewer host is not ready') };
    return dispatchRequest(request);
  }

  // This is the sole Python-to-browser trigger. Python never interpolates a
  // command or data into JavaScript: the descriptor arrives through the
  // capability-protected pywebview API and binary content is fetched through
  // an exact loopback capability URL.
  async function processBridgeCommand() {
    captureBridgeReceiver();
    const api = window.pywebview?.api;
    if (!bridgeCapability || !api
      || typeof api.next_command !== 'function' || typeof api.command_result !== 'function') return;
    let descriptor;
    try {
      descriptor = await api.next_command(bridgeCapability);
      if (!descriptor || typeof descriptor.id !== 'string' || !descriptor.request
        || typeof descriptor.request !== 'object') return;
      const request = descriptor.request;
      if (request.args?.inputUrl !== undefined) {
        if (request.command === 'load') requirePeriodicOption(request.args.periodic);
        const inputUrl = sameOriginURL(request.args.inputUrl, window.location.origin);
        if (!inputUrl || inputUrl.username || inputUrl.password) {
          throw commandError('INVALID_INPUT_URL', 'Managed input URL must be same-origin');
        }
        const response = await strictFetch(inputUrl);
        await responseOrThrow(response, 'INPUT_FETCH_FAILED', 'Could not fetch managed host input');
        // A Blob, as the file picker hands over: loadStructure reads it by its
        // detected format, so a random-access CHGCAR or WAVECAR is never made
        // one string (Chromium returns '' from text() past ~512 MiB).
        request.args = { ...request.args, data: await response.blob() };
        delete request.args.inputUrl;
      }
      const result = await dispatch(request);
      await api.command_result(bridgeCapability, descriptor.id, result);
    } catch (error) {
      const result = { ok: false, error: errorFromThrown(error, 'HOST_COMMAND_FAILED') };
      try {
        if (descriptor?.id) await api.command_result(bridgeCapability, descriptor.id, result);
      } catch { /* Parent will time out and poison the host. */ }
    }
  }

  const facade = Object.freeze({
    protocolVersion: PROTOCOL_VERSION,
    dispatch,
    processBridgeCommand,
    subscribe(callback) {
      if (typeof callback !== 'function') return () => {};
      for (const event of ['ready', 'closed']) {
        const record = replay.get(event);
        if (record) {
          try { callback(record); } catch (error) { console.error('CrysViz host subscriber failed', error); }
        }
      }
      subscribers.add(callback);
      watchUserChanges();
      return () => subscribers.delete(callback);
    },
  });

  function install(capability = undefined) {
    bridgeCapability = capability;
    Object.defineProperty(window, 'crysvizHost', {
      value: facade,
      enumerable: false,
      writable: false,
      configurable: false,
    });
    return facade;
  }

  function markReady() {
    if (closed || ready) return;
    ready = true;
    emit('ready', { protocolVersion: PROTOCOL_VERSION });
    takeBaseline();
  }

  function emitLoaded(container) {
    if (container) emit('structure_loaded', snapshotForContainer(container, getActiveStructure()));
  }

  function close() {
    if (closed) return;
    closed = true;
    emit('closed');
  }

  window.addEventListener('pagehide', close, { once: true });

  function getFacade() { return facade; }

  return {
    facade,
    configure,
    install,
    dispatchInternal: dispatchRequest,
    markReady,
    emit,
    emitLoaded,
    reportError,
    close,
    getFacade,
    setBridgeCapability(value) {
      bridgeCapability = typeof value === 'string' ? value : undefined;
      captureBridgeReceiver();
      // A host-launched window (Python): its hand edits go out as user_changed,
      // and the app's downloads are saved by the host (host/downloadSink.js).
      if (bridgeCapability) {
        watchUserChanges();
        setDownloadSink(saveThroughHost);
        watchSelection(); // so get_state can say how the user's selection was made
      }
    },
    observeSelection: onActiveStructureChange((structure) => {
      const snapshot = activeSnapshot();
      if (snapshot) emit('active_structure_changed', snapshot);
    }),
    removeQueryParameter,
    sameOriginURL,
  };
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw commandError('INVALID_MANIFEST', 'Host manifest must be an object');
  }
  const manifestKeys = Object.keys(manifest);
  if (manifestKeys.some((key) => !['version', 'inputs', 'bridgeCapability'].includes(key))) {
    throw commandError('INVALID_MANIFEST', 'Host manifest contains an unknown field');
  }
  if (manifest.version !== 1 || !Array.isArray(manifest.inputs)) {
    throw commandError('INVALID_MANIFEST', 'Host manifest is not a valid version 1 manifest');
  }
  if (manifest.bridgeCapability !== undefined && typeof manifest.bridgeCapability !== 'string') {
    throw commandError('INVALID_MANIFEST', 'Host manifest bridgeCapability must be a string');
  }
  return manifest.inputs.map((input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw commandError('INVALID_MANIFEST', 'Host manifest input must be an object');
    }
    if (Object.keys(input).some((key) => !['url', 'name', 'format'].includes(key))) {
      throw commandError('INVALID_MANIFEST', 'Host manifest input contains an unknown field');
    }
    if (!safeName(input.name) || typeof input.url !== 'string') {
      throw commandError('INVALID_MANIFEST', 'Host manifest input requires url and name');
    }
    const url = sameOriginURL(input.url, window.location.origin);
    if (!url || url.username || url.password) {
      throw commandError('INVALID_MANIFEST', 'Host manifest input URL must be same-origin');
    }
    if (input.format !== undefined && (!safeName(input.format) || input.format.includes('/'))) {
      throw commandError('INVALID_MANIFEST', 'Host manifest input format must be a nonempty format name');
    }
    return { url, name: input.name, format: input.format };
  });
}

function completionError(original, completion) {
  return Object.assign(commandError(
    'MANIFEST_COMPLETE_FAILED',
    'Could not complete host manifest',
  ), {
    details: {
      original: errorFromThrown(original, 'BOOTSTRAP_FAILED'),
      completion: errorFromThrown(completion, 'MANIFEST_COMPLETE_FAILED'),
    },
  });
}

// Whether this session was launched by the desktop host (a _crysviz_manifest
// capability in the launch URL; host/early.js strips it before anything else
// runs). The Share dialog reads it: a desktop session is served from
// 127.0.0.1, which a share link must not name.
let launchedByHost = false;

/** True when the desktop/CLI host launched this session. */
export function wasLaunchedByHost() {
  return launchedByHost;
}

// A share link carries its payload in the fragment (#z= / #q=, ui/ShareModule.js).
const SHARE_FRAGMENT = /^#(z|q)=/;

/** @param {{host: any, launch: {present:boolean, capability:string|null}, initialize: Function, loadShared?: Function, loadHash?: Function, loadDefault?: Function}} deps */
export async function bootstrapAuthoritative(deps) {
  const { host, launch, initialize } = deps;
  launchedByHost = !!launch?.present;
  // Opening a share link in a tab that already shows CrysViz only changes the
  // fragment, which browsers treat as same-document navigation: no reload, so
  // the link would do nothing. Reload so it boots like a fresh open. The app's
  // own URL cleanup uses history.replaceState, which fires no hashchange.
  window.addEventListener('hashchange', () => {
    if (SHARE_FRAGMENT.test(window.location.hash)) window.location.reload();
  });
  if (launch?.present) {
    const capability = launch.capability;
    host.setBridgeCapability(undefined);
    const route = `${window.location.origin}/_crysviz/manifest/${encodeURIComponent(capability)}`;
    let terminalCompletionPosted = false;
    const postCompletion = async (body) => {
      if (terminalCompletionPosted) throw commandError('MANIFEST_COMPLETE_FAILED', 'Host manifest completion was already posted');
      terminalCompletionPosted = true;
      try {
        const response = await strictFetch(`${route}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        await responseOrThrow(response, 'MANIFEST_COMPLETE_FAILED', 'Could not complete host manifest');
      } catch (error) {
        if (error?.code === 'MANIFEST_COMPLETE_FAILED') throw error;
        const wrapped = commandError('MANIFEST_COMPLETE_FAILED', 'Could not complete host manifest');
        wrapped.details = { cause: errorFromThrown(error, 'MANIFEST_COMPLETE_FAILED') };
        throw wrapped;
      }
    };
    try {
      const initialized = await initialize();
      const response = await responseOrThrow(
        await strictFetch(route), 'MANIFEST_FETCH_FAILED', 'Could not fetch host manifest');
      const manifest = await response.json();
      const inputs = validateManifest(manifest);
      host.setBridgeCapability(typeof manifest.bridgeCapability === 'string' ? manifest.bridgeCapability : undefined);
      for (const input of inputs) {
        const inputResponse = await responseOrThrow(
          await strictFetch(input.url), 'INPUT_FETCH_FAILED', `Could not fetch host input ${input.name}`);
        const result = await host.dispatchInternal({
          command: 'load',
          args: { name: input.name, data: await inputResponse.blob(), format: input.format },
        });
        if (!result.ok) throw Object.assign(new Error(result.error.message), result.error);
      }
      // The structures kept in this browser (opt-in) come back after the
      // host's files, behind them: the last file stays the one shown.
      const kept = (await initialized?.restoreKept?.({ behind: inputs.length > 0 })) || 0;
      if (inputs.length === 0 && !kept) {
        const loadDefault = initialized?.loadDefault || deps.loadDefault;
        if (typeof loadDefault !== 'function') {
          throw commandError('DEFAULT_LOAD_UNAVAILABLE', 'The built-in default structure loader is unavailable');
        }
        await loadDefault();
      }
      await postCompletion({ ok: true });
      return { source: 'host' };
    } catch (error) {
      if (!terminalCompletionPosted) {
        const original = errorFromThrown(error, 'BOOTSTRAP_FAILED');
        try {
          await postCompletion({ ok: false, error: original });
        } catch (completeError) {
          throw completionError(original, completeError);
        }
      }
      throw error;
    }
  }

  const initialized = await initialize();
  const loadShared = initialized?.loadShared || deps.loadShared;
  const loadHash = initialized?.loadHash || deps.loadHash;
  const loadDefault = initialized?.loadDefault || deps.loadDefault;
  // The structures kept in this browser (opt-in) come back after a share link
  // or a file to open, behind it: what the link opened is drawn first and
  // stays the one shown. Without one, they replace the example structure.
  const restoreKept = (behind) => initialized?.restoreKept?.({ behind }) ?? Promise.resolve(0);

  // Share links: #z= / #q= in the fragment, or one of the pre-#144 query forms
  // (?z= deflated, ?state= plain, ?e= encrypted). ShareModule owns them all and
  // loadShared() picks whichever is present (encrypted ones prompt for the
  // password).
  const query = new URLSearchParams(window.location.search);
  if (SHARE_FRAGMENT.test(window.location.hash)
    || query.has('state') || query.has('z') || query.has('e')) {
    const result = await loadShared();
    await restoreKept(!!result);
    if (!result) throw commandError('SHARED_STATE_FAILED', 'Shared state was present but could not be loaded');
    return { source: 'shared' };
  }
  if (LOAD_HASH_RE.test(window.location.hash)) {
    const result = await loadHash();
    // 'fell-back' (io/FileURLLoader.js LOAD_FELL_BACK): an #example= link
    // that could not be opened. Its error is on screen; the start-up goes on
    // below as without a hash, so the viewer still works.
    if (result !== 'fell-back') {
      await restoreKept(result === true);
      if (result === 'cancelled') throw commandError('LOAD_CANCELLED', 'Load cancelled by the user');
      if (!result) throw commandError('HASH_LOAD_FAILED', 'The load hash was present but could not be loaded');
      return { source: 'hash' };
    }
  }
  if (await restoreKept(false)) return { source: 'kept' };
  await loadDefault();
  return { source: 'default' };
}
