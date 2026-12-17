/**
 * Shared responsive frame for the Chats and Sessions pages.
 *
 * Measured from the actual panel width (not the full host window): the frame is centered, grows to
 * 1024px and never touches the panel edges. Narrow panels keep a 16px side margin and compact
 * controls; medium widths get a fluid gutter; wide panels cap at 1024px with centered room on both
 * sides.
 */
export const CONTENT_MAX_WIDTH = 1024;
export const CONTENT_MIN_GUTTER = 16;
export const CONTENT_MAX_GUTTER = 48;
/** Used only for the pre-measurement frame; the real gutter comes from the measured panel width. */
export const CONTENT_GUTTER_PERCENT: `${number}%` = "4%";
export const COMPACT_PANEL_BREAKPOINT = 480;
export const COMPACT_FALLBACK_WIDTH = 360;
export const DEFAULT_FALLBACK_WIDTH = 800;

/** Shared search row size so switching tabs never changes its height. */
export const SEARCH_ROW_HEIGHT = 36;
export const SEARCH_ROW_RADIUS = 9;
export const SEARCH_ROW_PADDING_HORIZONTAL = 10;
export const TABS_ROW_HEIGHT = 36;
/** Space between the top row and the search row (header bottom padding / search top margin). */
export const HEADER_GAP = 8;
/** Shared height of the filter pills row and the Sessions filter actions row. */
export const FILTER_ROW_HEIGHT = 32;
/** Shared vertical rhythm after the filter divider for both Chats and Sessions. */
export const LIST_TOP_PADDING = 12;
export const GROUP_HEADER_HEIGHT = 28;
export const GROUP_HEADER_GAP = 8;
/** Distance from a conversation row's outer top to its title line box. */
export const ROW_TITLE_OFFSET = 9;
export const ROW_TITLE_LINE_HEIGHT = 18;

export interface PageRhythm {
  /** Bottom of the shared header/filter section, where its divider sits. */
  headerBottom: number;
  /** Top of the first group header. */
  listTop: number;
  groupHeaderTop: number;
  groupHeaderBottom: number;
  firstRowTop: number;
  firstTitleTop: number;
}

export function pageRhythm(frame: ContentFrameMetrics): PageRhythm {
  const headerBottom =
    frame.headerPaddingTop +
    frame.tabsRowHeight +
    frame.headerGap +
    frame.searchHeight +
    frame.headerGap +
    FILTER_ROW_HEIGHT +
    frame.headerGap;
  const listTop = headerBottom + LIST_TOP_PADDING;
  const groupHeaderBottom = listTop + GROUP_HEADER_HEIGHT;
  const firstRowTop = groupHeaderBottom + GROUP_HEADER_GAP;
  return {
    headerBottom,
    listTop,
    groupHeaderTop: listTop,
    groupHeaderBottom,
    firstRowTop,
    firstTitleTop: firstRowTop + ROW_TITLE_OFFSET,
  };
}

export interface ContentFrameGeometry {
  width: number;
  /** Horizontal padding applied to edge-to-edge rows (headers, bars, scroll content). */
  gutter: number;
  /** Width of the centered content column after the gutter and max width are applied. */
  contentWidth: number;
  /** Visible distance from each window edge to the content column. */
  sideMargin: number;
  /** Content column bounds in window coordinates. */
  left: number;
  right: number;
}

export interface ContentFrameMetrics extends ContentFrameGeometry {
  /** False while the panel width is still the pre-layout fallback. */
  measured?: boolean;
  compact: boolean;
  headerPaddingTop: number;
  headerGap: number;
  /** Distance from the window top to the shared search row. */
  searchTop: number;
  searchHeight: number;
  tabsRowHeight: number;
}

export function contentGutter(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return CONTENT_MIN_GUTTER;
  return Math.min(
    CONTENT_MAX_GUTTER,
    Math.max(CONTENT_MIN_GUTTER, Math.round(width * 0.04)),
  );
}

export function contentFrameGeometry(width: number): ContentFrameGeometry {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
  const gutter = contentGutter(safeWidth);
  const available = Math.max(0, safeWidth - gutter * 2);
  const contentWidth = Math.min(CONTENT_MAX_WIDTH, available);
  const sideMargin = Math.max(0, (safeWidth - contentWidth) / 2);
  return {
    width: safeWidth,
    gutter,
    contentWidth,
    sideMargin,
    left: sideMargin,
    right: sideMargin + contentWidth,
  };
}

export function resolvePanelWidth(
  measuredWidth: number | null | undefined,
  windowWidth?: number | null,
  hostCompact = false,
): number {
  if (typeof measuredWidth === "number" && Number.isFinite(measuredWidth) && measuredWidth > 0) {
    return measuredWidth;
  }
  if (typeof windowWidth === "number" && Number.isFinite(windowWidth) && windowWidth > 0) {
    return hostCompact ? Math.min(windowWidth, COMPACT_FALLBACK_WIDTH) : windowWidth;
  }
  return hostCompact ? COMPACT_FALLBACK_WIDTH : DEFAULT_FALLBACK_WIDTH;
}

export function contentFrame(width: number, hostCompact = false): ContentFrameMetrics {
  const geometry = contentFrameGeometry(width);
  const compact = hostCompact || geometry.width < COMPACT_PANEL_BREAKPOINT;
  const headerPaddingTop = compact ? 8 : 12;
  return {
    ...geometry,
    compact,
    headerPaddingTop,
    headerGap: HEADER_GAP,
    searchTop: headerPaddingTop + TABS_ROW_HEIGHT + HEADER_GAP,
    searchHeight: SEARCH_ROW_HEIGHT,
    tabsRowHeight: TABS_ROW_HEIGHT,
  };
}

export function contentFrameForPanel(
  measuredWidth: number | null | undefined,
  windowWidth?: number | null,
  hostCompact = false,
): ContentFrameMetrics {
  const measured =
    typeof measuredWidth === "number" && Number.isFinite(measuredWidth) && measuredWidth > 0;
  const frame = contentFrame(resolvePanelWidth(measuredWidth, windowWidth, hostCompact), hostCompact);
  return measured ? frame : { ...frame, measured: false };
}

/** Tab label visibility is decided from the shared panel width, not a per-tab onLayout delay. */
export function tabsDisplay(panelWidth: number): {
  paddingHorizontal: number;
  showInactiveLabels: boolean;
} {
  return {
    paddingHorizontal: panelWidth < 420 ? 6 : 10,
    showInactiveLabels: panelWidth >= 360,
  };
}
