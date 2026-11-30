import { isHolodoriVariant } from 'common/holodori';
import { getPerfIcon } from 'common/perf-icons';
import { i18n } from 'i18n';
import { scalashogiCharPair } from 'shogiops/compat';
import { initialSfen, makeSfen, parseSfen } from 'shogiops/sfen';
import type { MoveOrDrop } from 'shogiops/types';
import { parseUsi } from 'shogiops/util';
import { path as treePath } from 'tree';
import type AnalyseCtrl from './ctrl';
import type { AnalyseData, AnalyseOpts } from './interfaces';

type Rules = Parameters<typeof initialSfen>[0];

const variants = [
  'standard',
  'minishogi',
  'chushogi',
  'annanshogi',
  'kyotoshogi',
  'checkshogi',
  'dobutsu',
  'dobutsu4x4',
] as const satisfies readonly Rules[];

const variantNames: Record<string, string> = {
  standard: 'Standard',
  minishogi: 'Minishogi',
  chushogi: 'Chūshogi',
  annanshogi: 'Annanshogi',
  kyotoshogi: 'Kyotoshogi',
  checkshogi: 'Check shogi',
  dobutsu: 'Dōbutsu shogi',
  dobutsu4x4: 'Dōbutsu shogi 4×4',
};

function isVariantKey(value: string | undefined): value is Rules {
  return !!value && (variants as readonly string[]).includes(value);
}

// The analysis dropdown is rendered from data-icon attributes plus i18n text
// on the normal site. The static shell has no server-rendered dropdown, so
// restore the same labels and glyphs once the current variant is known.
function selectorVariantName(key: Rules): string {
  return key === 'standard' ? i18n('shogi') : i18n(key);
}

function syncVariantSelector(current: Rules): void {
  const label = document.querySelector<HTMLElement>('.mselect__label span.text');
  if (label) {
    label.dataset.icon = getPerfIcon(current) ?? '';
    const inner = label.querySelector<HTMLElement>('.inner');
    if (inner) inner.textContent = selectorVariantName(current);
  }

  document.querySelectorAll<HTMLAnchorElement>('.mselect__list a').forEach(a => {
    const key = a.getAttribute('href')?.split('/').pop();
    if (!isVariantKey(key)) return;
    a.dataset.icon = getPerfIcon(key) ?? '';
    const inner = a.querySelector<HTMLElement>('.inner');
    if (inner) inner.textContent = selectorVariantName(key);
    a.classList.toggle('current', key === current);
  });
}

function decodePosition(value: string): string {
  try {
    return decodeURIComponent(value).replace(/_/g, ' ').trim();
  } catch {
    return value.replace(/_/g, ' ').trim();
  }
}

function colorFromSfen(sfen: string): Color {
  return sfen.split(' ')[1] === 'w' ? 'gote' : 'sente';
}

function oppositeColor(color: Color): Color {
  return color === 'sente' ? 'gote' : 'sente';
}

function colorFromParam(value: string | null): Color | undefined {
  if (value === 'sente' || value === 'b') return 'sente';
  if (value === 'gote' || value === 'w') return 'gote';
  return undefined;
}

// Tree paths identify a node by its id. It must depend on the move, not the
// ply, or an alternative move after undoing resolves to the existing child.
function nodeId(move: MoveOrDrop, rules: Rules): string {
  return scalashogiCharPair(move, rules);
}

function player(color: Color) {
  return {
    id: '',
    name: '?',
    color,
    onGame: true,
    gone: false,
    version: 0,
  };
}

function urlParts(): string[] {
  const marker = '/analysis';
  const index = location.pathname.indexOf(marker);
  if (index < 0) return [];
  return location.pathname
    .slice(index + marker.length)
    .split('/')
    .filter(Boolean);
}

export function makeStaticUrlsRelative(): void {
  const xhr = window.lishogi.xhr;
  const original = xhr.urlWithParams;
  xhr.urlWithParams = (base, params) => {
    const url = original(base, params);
    return url.startsWith('/') ? `.${url}` : url;
  };
}

const serviceWorkerReloadKey = 'lishogi.static.service-worker-reloaded';

function serviceWorkerReloaded(): boolean {
  try {
    return sessionStorage.getItem(serviceWorkerReloadKey) === '1';
  } catch {
    return false;
  }
}

function markServiceWorkerReloaded(): void {
  try {
    sessionStorage.setItem(serviceWorkerReloadKey, '1');
  } catch {
    // Session storage may be unavailable; the reloading flag still prevents loops.
  }
}

export async function registerStaticServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

  const isolated = () =>
    (window as Window & { crossOriginIsolated?: boolean }).crossOriginIsolated === true &&
    typeof SharedArrayBuffer === 'function';
  if (isolated()) return;

  const swUrl = new URL('sw.js', document.baseURI);
  let reloading = false;
  const reloadOnce = (force = false) => {
    if (reloading || isolated() || serviceWorkerReloaded()) return;
    if (!force && !navigator.serviceWorker.controller) return;
    reloading = true;
    markServiceWorkerReloaded();
    location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => reloadOnce());

  try {
    const registration = await navigator.serviceWorker.register(swUrl.href, {
      scope: new URL('.', swUrl).href,
    });
    if (isolated()) return;
    await navigator.serviceWorker.ready;
    registration.active?.postMessage('claim');
    setTimeout(() => reloadOnce(true), 300);
  } catch (e) {
    console.debug('static service worker unavailable:', e);
  }
}

// The static page has no analysis socket, so answer anaUsi locally instead of
// dropping it. Without this the board moves visually but no tree node is added,
// which stops ceval and practice after the first move.
export function makeStaticSocketSend(getCtrl: () => AnalyseCtrl | undefined): Socket.Send {
  return (type, data) => {
    if (type !== 'anaUsi' || !data?.usi || typeof data.path !== 'string') return;
    const ctrl = getCtrl();
    if (!ctrl) return;

    // Defer so socket.sendAnaUsi can install its retry timeout before the
    // synthetic node response clears it.
    queueMicrotask(() => {
      const key: Rules = isVariantKey(data.variant)
        ? data.variant
        : isVariantKey(ctrl.data.game.variant.key)
          ? ctrl.data.game.variant.key
          : 'standard';
      const parsed = parseSfen(key, data.sfen ?? ctrl.node.sfen, false);
      if (parsed.isErr) return;
      const move = parseUsi(data.usi);
      if (!move || !parsed.value.isLegal(move)) return;

      const position = parsed.value.play(move);
      const ply = treePath.size(data.path as Tree.Path) + 1;
      const node: Tree.Node = {
        id: nodeId(move, key),
        ply,
        sfen: makeSfen(position),
        usi: data.usi,
        children: [],
        check: position.isCheck(),
      };
      ctrl.socket.receive('node', { node, path: data.path });
    });
  };
}

export function buildStaticOpts(): AnalyseOpts {
  const params = new URLSearchParams(location.search);
  const parts = urlParts();
  const variantKey: Rules = isVariantKey(parts[0]) ? parts[0] : 'standard';
  const holodori = params.has('holodori') && isHolodoriVariant(variantKey);
  syncVariantSelector(variantKey);
  const pathSfen = parts.length > 1 ? decodePosition(parts.slice(1).join('/')) : '';
  const querySfen = params.get('sfen');
  const defaultSfen = initialSfen(variantKey);
  let startSfen = pathSfen || (querySfen ? decodePosition(querySfen) : '') || defaultSfen;

  let parsed = parseSfen(variantKey, startSfen, false);
  if (parsed.isErr) {
    startSfen = defaultSfen;
    parsed = parseSfen(variantKey, startSfen, false);
  }
  if (parsed.isErr) throw parsed.error;

  let position = parsed.unwrap();
  const treeParts: Tree.Node[] = [
    { id: '', ply: 0, sfen: startSfen, children: [], check: position.isCheck() },
  ];

  const usis = (params.get('moves') || '').split('_').filter(Boolean).slice(0, 300);

  for (const usi of usis) {
    const move = parseUsi(usi);
    if (!move || !position.isLegal(move)) break;
    position = position.play(move);
    treeParts.push({
      id: nodeId(move, variantKey),
      ply: treeParts.length,
      usi,
      sfen: makeSfen(position),
      children: [],
      check: position.isCheck(),
    });
  }

  const finalSfen = makeSfen(position);
  const plies = treeParts.length - 1;
  const orientation = colorFromParam(params.get('color')) ?? colorFromSfen(startSfen);

  const data = {
    game: {
      id: 'synthetic',
      status: { id: 10, name: 'created' },
      player: colorFromSfen(finalSfen),
      plies,
      startedAtStep: 1,
      startedAtPly: 1,
      source: 'api',
      variant: { key: variantKey, name: variantNames[variantKey] ?? variantKey },
      initialSfen: startSfen,
      sfen: finalSfen,
      perf: variantKey,
    },
    player: player(orientation),
    opponent: player(oppositeColor(orientation)),
    orientation,
    takebackable: false,
    moretimeable: false,
    userAnalysis: true,
    treeParts,
    evalPut: false,
    path: plies,
    pref: {
      animationDuration: 150,
      coords: 1,
      moveEvent: 2,
      resizeHandle: 1,
      highlightLastDests: true,
      highlightCheck: true,
      squareOverlay: true,
      destination: true,
      dropDestination: true,
    },
  } as unknown as AnalyseData;

  return {
    mode: 'analyse',
    data,
    embed: false,
    static: true,
    holodori,
    userId: null,
    socketVersion: 0,
    socketSend: () => {},
    chat: undefined,
  } as AnalyseOpts;
}
