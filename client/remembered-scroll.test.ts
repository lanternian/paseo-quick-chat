import { describe, expect, it, vi } from "vitest";
import { createScrollRestoreController } from "./remembered-scroll-state";

describe("createScrollRestoreController", () => {
  it("yields to desktop wheel/trackpad scroll without onScrollBeginDrag during staged loading", () => {
    const position = { y: 2200 };
    const scrollTo = vi.fn();
    const controller = createScrollRestoreController(position);

    controller.onLayout(500, scrollTo);
    // Stage 1: 18 rows (height 1100, available 600) -> clamps restore to 600.
    controller.onContentSizeChange(1100, scrollTo);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith(600);
    expect(controller.restoring).toBe(true);

    // Desktop mouse wheel scrolls up to y=200 without firing onScrollBeginDrag.
    controller.onScroll(200);
    expect(controller.restoring).toBe(false);
    expect(position.y).toBe(200);

    // Stage 2: 180 rows (height 11000) arrives -> must NOT yank back to 2200.
    controller.onContentSizeChange(11000, scrollTo);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(position.y).toBe(200);
  });

  it("ignores programmatic scrollTo echoes (including subpixel rounding) before yielding to user wheel", () => {
    const position = { y: 2200 };
    const scrollTo = vi.fn();
    const controller = createScrollRestoreController(position);

    controller.onLayout(500, scrollTo);
    controller.onContentSizeChange(1100, scrollTo);
    expect(scrollTo).toHaveBeenLastCalledWith(600);

    // Programmatic scroll echoes around 600 must NOT cancel restore or overwrite position.y.
    controller.onScroll(600);
    controller.onScroll(600.5);
    controller.onScroll(599.2);
    expect(controller.restoring).toBe(true);
    expect(position.y).toBe(2200);

    // User wheels up to 200 (or even all the way back to top y=0).
    controller.onScroll(200);
    expect(controller.restoring).toBe(false);
    expect(position.y).toBe(200);

    controller.onContentSizeChange(11000, scrollTo);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(position.y).toBe(200);
  });

  it("treats scrolling back to top (y=0) after a programmatic restore as user takeover", () => {
    const position = { y: 2200 };
    const scrollTo = vi.fn();
    const controller = createScrollRestoreController(position);

    controller.onLayout(500, scrollTo);
    controller.onContentSizeChange(1100, scrollTo);
    expect(scrollTo).toHaveBeenLastCalledWith(600);

    controller.onScroll(0);
    expect(controller.restoring).toBe(false);
    expect(position.y).toBe(0);

    controller.onContentSizeChange(11000, scrollTo);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(position.y).toBe(0);
  });

  it("completes multi-stage restoration to 2200 when the user does not scroll", () => {
    const position = { y: 2200 };
    const scrollTo = vi.fn();
    const controller = createScrollRestoreController(position);

    controller.onLayout(500, scrollTo);
    // Initial short placeholder before list grows: available=0, y=0 echo must not cancel restore.
    controller.onContentSizeChange(400, scrollTo);
    expect(scrollTo).not.toHaveBeenCalled();
    controller.onScroll(0);
    expect(controller.restoring).toBe(true);

    // Stage 1: 18 rows -> scrollTo(600), programmatic echo ignored.
    controller.onContentSizeChange(1100, scrollTo);
    expect(scrollTo).toHaveBeenNthCalledWith(1, 600);
    controller.onScroll(600);
    expect(controller.restoring).toBe(true);
    expect(position.y).toBe(2200);

    // Stage 2: intermediate batch -> scrollTo(1100), programmatic echo ignored.
    controller.onContentSizeChange(1600, scrollTo);
    expect(scrollTo).toHaveBeenNthCalledWith(2, 1100);
    controller.onScroll(1100.4);
    expect(controller.restoring).toBe(true);
    expect(position.y).toBe(2200);

    // Stage 3: 180 rows -> scrollTo(2200), restore finishes.
    controller.onContentSizeChange(11000, scrollTo);
    expect(scrollTo).toHaveBeenNthCalledWith(3, 2200);
    expect(controller.restoring).toBe(false);
    controller.onScroll(2200);
    expect(position.y).toBe(2200);

    // Subsequent user scroll updates saved position normally.
    controller.onScroll(1750);
    expect(position.y).toBe(1750);
  });

  it("preserves native onScrollBeginDrag cancellation", () => {
    const position = { y: 2200 };
    const scrollTo = vi.fn();
    const controller = createScrollRestoreController(position);

    controller.onLayout(500, scrollTo);
    controller.onContentSizeChange(1100, scrollTo);
    expect(scrollTo).toHaveBeenCalledTimes(1);

    controller.onScrollBeginDrag();
    expect(controller.restoring).toBe(false);
    controller.onScroll(200);
    expect(position.y).toBe(200);

    controller.onContentSizeChange(11000, scrollTo);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(position.y).toBe(200);
  });

  it("stays at top after search/filter reset (remount or in-place position.y = 0)", () => {
    // Remount with reset position (e.g. search cleared).
    const cleared = { y: 0 };
    const scrollToCleared = vi.fn();
    const fresh = createScrollRestoreController(cleared);
    fresh.onLayout(500, scrollToCleared);
    fresh.onContentSizeChange(11000, scrollToCleared);
    expect(scrollToCleared).not.toHaveBeenCalled();
    expect(cleared.y).toBe(0);

    // In-place reset of position.y = 0 during an active restore (e.g. non-query filter change).
    const inPlace = { y: 2200 };
    const scrollToInPlace = vi.fn();
    const active = createScrollRestoreController(inPlace);
    active.onLayout(500, scrollToInPlace);
    active.onContentSizeChange(1100, scrollToInPlace);
    expect(scrollToInPlace).toHaveBeenCalledTimes(1);

    inPlace.y = 0;
    active.onContentSizeChange(11000, scrollToInPlace);
    expect(scrollToInPlace).toHaveBeenCalledTimes(1);
    expect(active.restoring).toBe(false);
    expect(inPlace.y).toBe(0);
  });
});
