import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Floating pieces shared by the views: menus anchored to a button or a point, the hover tooltip and the
 * confirmation toast with *Undo* (D-051). One of each at a time, as in the prototype.
 */

// ─── Menu ───────────────────────────────────────────────────────────────────────────────────────────

export type MenuAnchor = { kind: 'below'; rect: DOMRect } | { kind: 'point'; x: number; y: number };

export function anchorBelow(element: Element): MenuAnchor {
  return { kind: 'below', rect: element.getBoundingClientRect() };
}

/**
 * A fixed menu. Closes on Escape or a click outside; focuses its checked (or first) item when it opens.
 */
export function Menu({
  anchor,
  onClose,
  className = '',
  label,
  owner,
  children,
}: {
  anchor: MenuAnchor;
  onClose: (refocus: boolean) => void;
  className?: string;
  label: string;
  /** The button that opened it: a press on it toggles the menu instead of closing it here. */
  owner?: HTMLElement;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const desired =
      anchor.kind === 'below'
        ? { left: anchor.rect.left, top: anchor.rect.bottom + 6 }
        : { left: anchor.x, top: anchor.y };
    setPosition({
      left: Math.max(8, Math.min(desired.left, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(desired.top, window.innerHeight - height - 8)),
    });
    const target =
      menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu.querySelector<HTMLElement>('button');
    target?.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose(true);
      }
    };
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (owner?.contains(target)) return;
      if (ref.current && !ref.current.contains(target)) onClose(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [onClose, owner]);

  return (
    <div
      ref={ref}
      className={`menu ${className}`}
      role="menu"
      aria-label={label}
      style={position ? { left: position.left, top: position.top } : { left: -9999, top: -9999 }}
    >
      {children}
    </div>
  );
}

// ─── Tooltip ────────────────────────────────────────────────────────────────────────────────────────

interface TipState {
  rect: DOMRect;
  content: ReactNode;
  /** beside: right of the element (lists); below: centred under it (rune editor). */
  placement: 'beside' | 'below';
}

const TipContext = createContext<{
  show: (el: Element, content: ReactNode, placement?: TipState['placement']) => void;
  hide: () => void;
} | null>(null);

export function useTip() {
  const value = useContext(TipContext);
  if (!value) throw new Error('useTip outside OverlayProvider');
  return value;
}

function Tip({ tip }: { tip: TipState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { rect } = tip;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    if (tip.placement === 'beside') {
      let left = rect.right + 10;
      if (left + width > window.innerWidth - 8) left = rect.left - width - 10;
      setPosition({ left: Math.max(8, left), top: Math.min(rect.top, window.innerHeight - height - 8) });
    } else {
      let top = rect.bottom + 8;
      if (top + height > window.innerHeight - 8) top = rect.top - height - 8;
      const left = Math.max(
        8,
        Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8),
      );
      setPosition({ left, top });
    }
  }, [tip]);
  return (
    <div
      ref={ref}
      className="tip"
      role="tooltip"
      style={position ? { left: position.left, top: position.top } : { left: -9999, top: -9999 }}
    >
      {tip.content}
    </div>
  );
}

// ─── Toast ──────────────────────────────────────────────────────────────────────────────────────────

interface ToastState {
  id: number;
  message: string;
  undo?: () => void;
}

const ToastContext = createContext<((message: string, undo?: () => void) => void) | null>(null);

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast outside OverlayProvider');
  return value;
}

function Toast({ toast, onDone }: { toast: ToastState; onDone: () => void }) {
  const { t } = useTranslation();
  useEffect(() => {
    const timer = window.setTimeout(onDone, toast.undo ? 5000 : 2600);
    return () => window.clearTimeout(timer);
  }, [toast, onDone]);
  return (
    <div className="toast" role="status">
      <span>{toast.message}</span>
      {toast.undo && (
        <button
          type="button"
          onClick={() => {
            toast.undo?.();
            onDone();
          }}
        >
          {t('common.undo')}
        </button>
      )}
    </div>
  );
}

// ─── Provider ───────────────────────────────────────────────────────────────────────────────────────

export function OverlayProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const counter = useRef(0);

  const tipApi = useMemo(
    () => ({
      show: (el: Element, content: ReactNode, placement: TipState['placement'] = 'beside') =>
        setTip({ rect: el.getBoundingClientRect(), content, placement }),
      hide: () => setTip(null),
    }),
    [],
  );
  const showToast = useCallback((message: string, undo?: () => void) => {
    counter.current += 1;
    setToast({ id: counter.current, message, undo });
  }, []);
  const clearToast = useCallback(() => setToast(null), []);

  return (
    <TipContext.Provider value={tipApi}>
      <ToastContext.Provider value={showToast}>
        {children}
        {tip && <Tip tip={tip} />}
        {toast && <Toast key={toast.id} toast={toast} onDone={clearToast} />}
      </ToastContext.Provider>
    </TipContext.Provider>
  );
}
