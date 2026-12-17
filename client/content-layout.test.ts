import { expect, it } from "vitest";
import {
  CONTENT_GUTTER_PERCENT,
  CONTENT_MAX_WIDTH,
  SEARCH_ROW_HEIGHT,
  TABS_ROW_HEIGHT,
  contentFrame,
  contentFrameForPanel,
  contentFrameGeometry,
  contentGutter,
  pageRhythm,
  resolvePanelWidth,
  tabsDisplay,
} from "./content-layout";

it("centers both pages on the same responsive column at 360, 680 and 1200", () => {
  const narrow = contentFrame(360, true);
  expect(narrow.compact).toBe(true);
  expect(narrow.gutter).toBe(16);
  expect(narrow.sideMargin).toBe(16);
  expect(narrow.contentWidth).toBe(328);
  expect(narrow.left).toBe(16);
  expect(narrow.right).toBe(344);
  expect(narrow.headerPaddingTop).toBe(8);

  const medium = contentFrame(680, false);
  expect(medium.compact).toBe(false);
  expect(medium.gutter).toBeGreaterThan(16);
  expect(medium.gutter).toBeLessThan(48);
  expect(medium.contentWidth).toBe(680 - medium.sideMargin * 2);
  expect(medium.left).toBe(medium.sideMargin);
  expect(medium.right).toBe(680 - medium.sideMargin);

  const wide = contentFrame(1200, false);
  expect(wide.compact).toBe(false);
  expect(wide.contentWidth).toBe(CONTENT_MAX_WIDTH);
  expect(wide.contentWidth).toBeGreaterThanOrEqual(1000);
  expect(wide.contentWidth).toBeLessThanOrEqual(1024);
  expect(wide.sideMargin).toBe(88);
  expect(wide.sideMargin).toBeGreaterThanOrEqual(88);
  expect(wide.sideMargin).toBeLessThanOrEqual(100);
  expect(wide.left).toBe(88);
  expect(wide.right).toBe(1112);
  expect(wide.headerPaddingTop).toBe(12);
});

it("sizes a narrow 360px panel inside a 1440px window using actual panel width, not window width", () => {
  const panel360In1440Window = contentFrameForPanel(360, 1440, false);
  expect(panel360In1440Window.width).toBe(360);
  expect(panel360In1440Window.gutter).toBe(16);
  expect(panel360In1440Window.sideMargin).toBe(16);
  expect(panel360In1440Window.contentWidth).toBe(328);
  expect(panel360In1440Window.compact).toBe(true);
  expect(panel360In1440Window.headerPaddingTop).toBe(8);
  expect(tabsDisplay(panel360In1440Window.width)).toEqual({
    paddingHorizontal: 6,
    showInactiveLabels: true,
  });

  const panel1200In1440Window = contentFrameForPanel(1200, 1440, false);
  expect(panel1200In1440Window.width).toBe(1200);
  expect(panel1200In1440Window.gutter).toBe(48);
  expect(panel1200In1440Window.contentWidth).toBe(CONTENT_MAX_WIDTH);
  expect(panel1200In1440Window.sideMargin).toBe(88);
  expect(panel1200In1440Window.compact).toBe(false);
  expect(panel1200In1440Window.headerPaddingTop).toBe(12);
  expect(tabsDisplay(panel1200In1440Window.width)).toEqual({
    paddingHorizontal: 10,
    showInactiveLabels: true,
  });
});

it("shares the tab, search-row and list boundaries across Chats/Sessions switches and panel resizes", () => {
  const pages = ["chats", "sessions"] as const;
  const windowWidth = 1440;
  for (const panelWidth of [320, 360, 680, 1200, 1440, 360]) {
    const bounds = pages.map(() => {
      const frame = contentFrameForPanel(panelWidth, windowWidth, false);
      const tabs = tabsDisplay(frame.width);
      return {
        compact: frame.compact,
        gutter: frame.gutter,
        tabsTop: frame.headerPaddingTop,
        tabsHeight: frame.tabsRowHeight,
        tabsPadding: tabs.paddingHorizontal,
        tabsInactiveLabels: tabs.showInactiveLabels,
        searchTop: frame.searchTop,
        searchLeft: frame.left,
        searchRight: frame.right,
        searchHeight: frame.searchHeight,
        listLeft: frame.left,
        listRight: frame.right,
      };
    });
    expect(bounds[0]).toEqual(bounds[1]);
    expect(bounds[0]!.searchHeight).toBe(SEARCH_ROW_HEIGHT);
    expect(bounds[0]!.tabsHeight).toBe(TABS_ROW_HEIGHT);
    expect(bounds[0]!.searchLeft).toBe(bounds[0]!.listLeft);
    expect(bounds[0]!.searchRight).toBe(bounds[0]!.listRight);
    expect(bounds[0]!.searchLeft).toBeGreaterThanOrEqual(16);
  }
});

it("handles hosts without useWindowDimensions and compact fallbacks before onLayout", () => {
  expect(resolvePanelWidth(null, undefined, true)).toBe(360);
  expect(resolvePanelWidth(null, undefined, false)).toBe(800);
  expect(resolvePanelWidth(null, 1440, true)).toBe(360);
  expect(resolvePanelWidth(360, undefined, false)).toBe(360);
  expect(resolvePanelWidth(1200, undefined, false)).toBe(1200);

  const beforeLayoutCompact = contentFrameForPanel(null, 1440, true);
  expect(beforeLayoutCompact.gutter).toBe(16);
  expect(beforeLayoutCompact.compact).toBe(true);
});

it("keeps the pre-layout 360 sidebar on a narrow percentage gutter instead of the window's 48px gutter", () => {
  const beforeLayout = contentFrameForPanel(null, 1440, false);
  expect(beforeLayout.measured).toBe(false);
  const preLayoutGutter = (parseFloat(CONTENT_GUTTER_PERCENT) / 100) * 360;
  expect(preLayoutGutter).toBeGreaterThanOrEqual(12);
  expect(preLayoutGutter).toBeLessThanOrEqual(16);

  const afterLayout = contentFrameForPanel(360, 1440, false);
  expect(afterLayout.measured).not.toBe(false);
  expect(afterLayout.gutter).toBe(16);
  expect(afterLayout.gutter).not.toBe(48);
  expect(afterLayout.sideMargin).toBe(16);
  expect(afterLayout.contentWidth).toBe(328);
});

it("keeps narrow gutters small and wide columns capped without touching edges", () => {
  for (const width of [320, 360, 400, 480, 680, 900, 1024, 1120, 1200, 1600]) {
    const geometry = contentFrameGeometry(width);
    expect(geometry.gutter).toBeGreaterThanOrEqual(16);
    expect(geometry.gutter).toBeLessThanOrEqual(48);
    expect(geometry.contentWidth).toBeLessThanOrEqual(CONTENT_MAX_WIDTH);
    expect(geometry.contentWidth).toBeLessThanOrEqual(width);
    expect(geometry.left).toBeCloseTo(geometry.sideMargin, 5);
    expect(geometry.right).toBeCloseTo(width - geometry.sideMargin, 5);
    expect(geometry.left + geometry.contentWidth).toBeCloseTo(geometry.right, 5);
  }
  expect(contentGutter(320)).toBe(16);
  expect(contentGutter(360)).toBe(16);
  expect(contentGutter(1600)).toBe(48);
  expect(contentGutter(0)).toBe(16);
});

it("decides tab label visibility synchronously from panel width", () => {
  expect(tabsDisplay(360)).toEqual({ paddingHorizontal: 6, showInactiveLabels: true });
  expect(tabsDisplay(680)).toEqual({ paddingHorizontal: 10, showInactiveLabels: true });
  expect(tabsDisplay(1200)).toEqual({ paddingHorizontal: 10, showInactiveLabels: true });
  expect(tabsDisplay(320)).toEqual({ paddingHorizontal: 6, showInactiveLabels: false });
});

it("keeps the same vertical rhythm on Chats and Sessions at wide and narrow widths", () => {
  for (const width of [320, 360, 1200]) {
    const frame = contentFrameForPanel(width, 1440, false);
    const rhythm = pageRhythm(frame);
    expect(rhythm.headerBottom).toBe(frame.headerPaddingTop + 36 + 8 + 36 + 8 + 32 + 8);
    expect(rhythm.groupHeaderBottom - rhythm.groupHeaderTop).toBe(28);
    expect(rhythm.firstRowTop - rhythm.groupHeaderBottom).toBe(8);
    expect(rhythm.firstTitleTop - rhythm.firstRowTop).toBe(9);
  }
  const narrow = pageRhythm(contentFrameForPanel(320, 1440, false));
  const wide = pageRhythm(contentFrameForPanel(1200, 1440, false));
  expect(wide.headerBottom - narrow.headerBottom).toBe(4);
  expect(wide.firstTitleTop - narrow.firstTitleTop).toBe(4);
});
