import type { ListPosition } from "./conversation-navigation";

/** Subpixel tolerance for matching programmatic scrollTo offsets across DPR and zoom levels. */
export const SCROLL_RESTORE_TOLERANCE = 1.5;

export type ScrollToOffset = (y: number) => void;

export interface ScrollRestoreController {
  onLayout(viewportHeight: number, scrollTo: ScrollToOffset | null): void;
  onContentSizeChange(contentHeight: number, scrollTo: ScrollToOffset | null): void;
  onScrollBeginDrag(): void;
  onScroll(offsetY: number): void;
  readonly restoring: boolean;
}

/**
 * Restores a remembered list scroll offset as staged content loads, while yielding immediately
 * when the user intervenes via native drag OR desktop wheel/trackpad/scrollbar (which emit
 * onScroll without onScrollBeginDrag).
 */
export function createScrollRestoreController(position: ListPosition): ScrollRestoreController {
  let target = Number.isFinite(position.y) && position.y > 0 ? position.y : 0;
  let viewport = 0;
  let content = 0;
  let lastApplied: number | null = null;

  function cancel() {
    target = 0;
    lastApplied = null;
  }

  function restore(scrollTo: ScrollToOffset | null) {
    if (!target || !scrollTo) return;
    if (!Number.isFinite(position.y) || position.y <= 0) {
      cancel();
      return;
    }
    if (!viewport || !content) return;
    const available = Math.max(0, content - viewport);
    const next = Math.min(available, target);
    if (next > 0 && lastApplied !== next) {
      lastApplied = next;
      scrollTo(next);
    }
    if (available >= target) {
      target = 0;
    }
  }

  return {
    onLayout(viewportHeight: number, scrollTo: ScrollToOffset | null) {
      viewport = viewportHeight;
      restore(scrollTo);
    },
    onContentSizeChange(contentHeight: number, scrollTo: ScrollToOffset | null) {
      content = contentHeight;
      restore(scrollTo);
    },
    onScrollBeginDrag() {
      cancel();
    },
    onScroll(offsetY: number) {
      const y = Number.isFinite(offsetY) ? Math.max(0, offsetY) : 0;
      if (target > 0) {
        const expected = lastApplied ?? 0;
        if (Math.abs(y - expected) <= SCROLL_RESTORE_TOLERANCE) {
          // Programmatic scrollTo echo (or initial y=0 before content can scroll): keep restoring.
          return;
        }
        // Offset diverged from the programmatic target (desktop wheel/trackpad/scrollbar):
        // user took over scrolling, so stop restoring and record the user's new position.
        cancel();
      }
      position.y = y;
    },
    get restoring() {
      return target > 0;
    },
  };
}
