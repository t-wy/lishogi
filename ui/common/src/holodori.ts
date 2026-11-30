import type { State } from 'shogiground/state';

interface BoardGeometry {
  center: { x: number; y: number };
  scale: number;
  bounds: DOMRect;
}

let board: HTMLElement | undefined;
let activeState: State | undefined;
let center = { x: 0, y: 0 };
let scale = 1;
let unrotatedBounds = new DOMRect(0, 0, 0, 0);
let installed = false;
let observer: ResizeObserver | undefined;

export function isHolodoriVariant(variant: VariantKey): boolean {
  return variant === 'dobutsu' || variant === 'dobutsu4x4';
}

export function withHolodori(url: string, enabled: boolean): string {
  if (!enabled) return url;
  const hashAt = url.indexOf('#');
  const base = hashAt < 0 ? url : url.slice(0, hashAt);
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  return `${base}${base.includes('?') ? '&' : '?'}holodori${hash}`;
}

function defineCoord(obj: object, key: string, value: number): void {
  try {
    Object.defineProperty(obj, key, { value, configurable: true, enumerable: true });
  } catch {
    // Touch objects are not writable in every browser; clientX/Y is enough.
  }
}

// The board is rotated clockwise. Turn a viewport coordinate back through that
// rotation before Shogiground does its axis-aligned hit test. The scale keeps
// rotated 3x4 boards inside the original board slot.
function rotateEvent(e: Event): void {
  if (!board) return;
  // While a drag/draw gesture is active its document-level handlers must keep
  // receiving rotated coordinates even after the cursor leaves the board;
  // otherwise the dragged piece ghost jumps away from the cursor.
  const gestureActive = !!activeState?.draggable.current || !!activeState?.drawable.current;
  if (!gestureActive && !board.contains(e.target as Node)) return;

  const mouse = e as MouseEvent;
  if (typeof mouse.clientX === 'number' && typeof mouse.clientY === 'number') {
    const origX = mouse.clientX;
    const origY = mouse.clientY;
    const x = (origY - center.y) / scale;
    const y = -(origX - center.x) / scale;
    defineCoord(mouse, 'clientX', center.x + x);
    defineCoord(mouse, 'clientY', center.y + y);
    if (typeof mouse.pageX === 'number' && typeof mouse.pageY === 'number') {
      defineCoord(mouse, 'pageX', mouse.pageX + center.x + x - origX);
      defineCoord(mouse, 'pageY', mouse.pageY + center.y + y - origY);
    }
  }

  const touchEvent = e as TouchEvent;
  for (const list of [touchEvent.touches, touchEvent.targetTouches, touchEvent.changedTouches]) {
    if (!list) continue;
    for (const touch of Array.from(list)) {
      const origX = touch.clientX;
      const origY = touch.clientY;
      const x = (origY - center.y) / scale;
      const y = -(origX - center.x) / scale;
      defineCoord(touch, 'clientX', center.x + x);
      defineCoord(touch, 'clientY', center.y + y);
      if (typeof touch.pageX === 'number' && typeof touch.pageY === 'number') {
        defineCoord(touch, 'pageX', touch.pageX + center.x + x - origX);
        defineCoord(touch, 'pageY', touch.pageY + center.y + y - origY);
      }
    }
  }
}

// Applies the visual rotation only. This is shared by the interactive main
// board and view-only boards such as the engine PV preview.
function rotateBoardElement(el: HTMLElement): BoardGeometry | undefined {
  el.style.removeProperty('position');
  el.style.removeProperty('left');
  el.style.removeProperty('top');
  el.style.removeProperty('width');
  el.style.removeProperty('height');
  el.style.removeProperty('transform');

  const rect = el.getBoundingClientRect();
  const parent = el.offsetParent as HTMLElement | null;
  const parentRect = parent?.getBoundingClientRect();
  if (!rect.width || !rect.height || !parentRect) return;

  const layoutCenter = {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
  const boardScale = Math.min(rect.width / rect.height, rect.height / rect.width);

  el.style.position = 'absolute';
  el.style.left = `${layoutCenter.x - parentRect.left}px`;
  el.style.top = `${layoutCenter.y - parentRect.top}px`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${rect.height}px`;
  el.style.transformOrigin = 'center';
  el.style.transform = `translate(-50%, -50%) rotate(90deg) scale(${boardScale})`;

  // translate(-50%, -50%) is applied in the element's own coordinate system,
  // so the painted center is not at left/top. Move it back to the original
  // slot center before deriving the inverse-rotation bounds.
  let painted = el.getBoundingClientRect();
  let paintedCenter = { x: painted.left + painted.width / 2, y: painted.top + painted.height / 2 };
  const dx = layoutCenter.x - paintedCenter.x;
  const dy = layoutCenter.y - paintedCenter.y;
  el.style.left = `${Number.parseFloat(el.style.left) + dx}px`;
  el.style.top = `${Number.parseFloat(el.style.top) + dy}px`;

  painted = el.getBoundingClientRect();
  paintedCenter = { x: painted.left + painted.width / 2, y: painted.top + painted.height / 2 };
  return {
    center: paintedCenter,
    scale: boardScale,
    bounds: new DOMRect(
      paintedCenter.x - rect.width / 2,
      paintedCenter.y - rect.height / 2,
      rect.width,
      rect.height,
    ),
  };
}

function refreshInteractiveBoard(el: HTMLElement): void {
  const geometry = rotateBoardElement(el);
  if (!geometry) return;
  center = geometry.center;
  scale = geometry.scale;
  unrotatedBounds = geometry.bounds;
}

function install(): void {
  if (installed) return;
  installed = true;

  for (const type of [
    'mousedown',
    'mousemove',
    'mouseup',
    'click',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
  ]) {
    document.addEventListener(type, rotateEvent, true);
  }
  window.addEventListener('resize', () => {
    if (board) refreshInteractiveBoard(board);
  });
  // Dragging toward the underboard can scroll the page. The cached center and
  // bounds are viewport coordinates, so they must follow the scroll or the
  // dragged ghost lags behind the cursor by the scroll distance.
  window.addEventListener(
    'scroll',
    () => {
      if (board) refreshInteractiveBoard(board);
    },
    true,
  );
}

export function setupHolodoriBoard(state: State, enabled: boolean): void {
  if (!enabled) return;
  const el = state.dom.elements.board?.board;
  if (!el) return;
  activeState = state;
  board = el;
  refreshInteractiveBoard(el);
  state.dom.bounds.board.bounds = Object.assign(() => unrotatedBounds, { clear: () => {} });
  install();
  // The first insertion can happen before the surrounding grid has settled.
  requestAnimationFrame(() => {
    if (board === el) refreshInteractiveBoard(el);
  });
  observer?.disconnect();
  observer = new ResizeObserver(() => {
    if (board === el) refreshInteractiveBoard(el);
  });
  observer.observe(el.parentElement ?? el);
}

// View-only boards have no pointer hit testing to shim, so they only need the
// visual rotation. Returns a cleanup function for the VNode destroy hook.
export function rotateHolodoriPreviewBoard(el: HTMLElement): () => void {
  const frame = requestAnimationFrame(() => rotateBoardElement(el));
  const previewObserver = new ResizeObserver(() => rotateBoardElement(el));
  previewObserver.observe(el.parentElement ?? el);
  return () => {
    cancelAnimationFrame(frame);
    previewObserver.disconnect();
  };
}
