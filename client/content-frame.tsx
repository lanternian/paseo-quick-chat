import { type ReactNode, useCallback, useMemo, useState } from "react";
import {
  type LayoutChangeEvent,
  StyleSheet,
  type StyleProp,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import {
  CONTENT_GUTTER_PERCENT,
  CONTENT_MAX_WIDTH,
  contentFrameForPanel,
  type ContentFrameMetrics,
} from "./content-layout";

/** Window-sized fallback for callers that only need a reasonable standalone frame. */
export function useContentFrame(hostCompact = false): ContentFrameMetrics {
  const { width } = useWindowDimensions();
  return useMemo(
    () => contentFrameForPanel(undefined, width, hostCompact),
    [width, hostCompact],
  );
}

/**
 * Measures the actual panel handed to the plugin screen. Using the full window width would give a
 * 360px sidebar panel 48px gutters whenever the surrounding desktop window is wide.
 */
export function useMeasuredContentFrame(hostCompact = false): {
  frame: ContentFrameMetrics;
  onLayout: (event: LayoutChangeEvent) => void;
} {
  const { width: windowWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (!Number.isFinite(next) || next <= 0) return;
    setMeasuredWidth((current) => (current === next ? current : next));
  }, []);
  const frame = useMemo(
    () => contentFrameForPanel(measuredWidth, windowWidth, hostCompact),
    [measuredWidth, windowWidth, hostCompact],
  );
  return { frame, onLayout };
}

/**
 * Shared measurement boundary for both Chats and Sessions. Keeping the measurement above the page
 * switch means the tab, search row and list column stay fixed while switching without remounting
 * the measured surface.
 */
export function ContentFrameSurface({
  hostCompact = false,
  style,
  children,
}: {
  hostCompact?: boolean;
  style?: StyleProp<ViewStyle>;
  children: (frame: ContentFrameMetrics) => ReactNode;
}) {
  const { frame, onLayout } = useMeasuredContentFrame(hostCompact);
  return (
    <View onLayout={onLayout} style={[styles.surface, style]}>
      {children(frame)}
    </View>
  );
}

/**
 * Centers page content on a shared responsive column. The outer view supplies the fluid gutter
 * and full-width background/borders; the inner view caps the column at CONTENT_MAX_WIDTH.
 */
export function ContentFrame({
  frame,
  style,
  innerStyle,
  children,
}: {
  frame: ContentFrameMetrics;
  style?: StyleProp<ViewStyle>;
  innerStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const paddingHorizontal = frame.measured === false ? CONTENT_GUTTER_PERCENT : frame.gutter;
  return (
    <View style={[styles.outer, { paddingHorizontal }, style]}>
      <View style={[styles.inner, innerStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    flex: 1,
  },
  outer: {
    width: "100%",
    alignItems: "center",
  },
  inner: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH,
  },
});
