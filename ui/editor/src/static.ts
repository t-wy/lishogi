import { isHolodoriVariant } from 'common/holodori';
import { initialSfen, makeSfen, parseSfen } from 'shogiops/sfen';
import type { Rules } from 'shogiops/types';
import type { EditorData } from './interfaces';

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

function isVariantKey(value: string | undefined): value is Rules {
  return !!value && (variants as readonly string[]).includes(value);
}

function decodePosition(value: string): string {
  try {
    return decodeURIComponent(value).replace(/_/g, ' ').trim();
  } catch {
    return value.replace(/_/g, ' ').trim();
  }
}

function colorFromParam(value: string | null): Color | undefined {
  if (value === 'sente' || value === 'b') return 'sente';
  if (value === 'gote' || value === 'w') return 'gote';
  return undefined;
}

function urlParts(): string[] {
  const marker = '/editor';
  const index = location.pathname.indexOf(marker);
  if (index < 0) return [];
  return location.pathname
    .slice(index + marker.length)
    .split('/')
    .filter(Boolean);
}

// Links produced by common/links are root-relative. On a static host they must
// stay below the build-time <base href> instead of pointing at the domain root.
export function makeStaticUrlsRelative(): void {
  const xhr = window.lishogi.xhr;
  const original = xhr.urlWithParams;
  xhr.urlWithParams = (base, params) => {
    const url = original(base, params);
    return url.startsWith('/') ? `.${url}` : url;
  };
}

export function buildStaticOpts(): EditorData {
  const params = new URLSearchParams(location.search);
  const parts = urlParts();
  const variant: Rules = isVariantKey(parts[0]) ? parts[0] : 'standard';
  const pathSfen = parts.length > 1 ? decodePosition(parts.slice(1).join('/')) : '';
  const querySfen = params.get('sfen');
  const defaultSfen = initialSfen(variant);
  let startSfen = pathSfen || (querySfen ? decodePosition(querySfen) : '') || defaultSfen;

  let parsed = parseSfen(variant, startSfen, false);
  if (parsed.isErr) {
    startSfen = defaultSfen;
    parsed = parseSfen(variant, startSfen, false);
  }
  if (parsed.isErr) throw parsed.error;

  const orientation =
    colorFromParam(params.get('orientation')) ?? colorFromParam(params.get('color')) ?? 'sente';

  // common/links.editor already adds the static base prefix, so no extra base
  // is needed here. Generated links stay inside the path chosen by BASE_PATH.
  return {
    element: undefined,
    baseUrl: '',
    sfen: makeSfen(parsed.unwrap()),
    variant,
    options: {
      orientation,
      holodori: params.has('holodori') && isHolodoriVariant(variant),
    },
    pref: {
      animation: 150,
      coords: 1,
      moveEvent: 2,
      resizeHandle: 1,
      highlightLastDests: true,
      squareOverlay: true,
    },
    embed: false,
    static: true,
  };
}
