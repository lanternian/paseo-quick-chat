import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useRef } from "react";
import type { ScrollView as NativeScrollView, ScrollViewProps } from "react-native";
import type { ListPosition } from "./conversation-navigation";
import { createScrollRestoreController, type ScrollRestoreController } from "./remembered-scroll-state";

// Search results arrive in stages. Wait until the content can reach the saved
// offset, and stop trying as soon as the user starts scrolling (native drag or
// desktop wheel/trackpad).
export function RememberedScroll({
  position,
  onLayout,
  onContentSizeChange,
  onScrollBeginDrag,
  onScroll,
  ...props
}: ScrollViewProps & { position: ListPosition }) {
  const ref = useRef<NativeScrollView>(null);
  const controller = useRef<ScrollRestoreController | null>(null);
  if (!controller.current) controller.current = createScrollRestoreController(position);

  const scrollTo = () => {
    const view = ref.current;
    return view ? (y: number) => view.scrollTo({ y, animated: false }) : null;
  };

  return (
    <ScrollView
      {...props}
      ref={ref}
      scrollEventThrottle={32}
      onLayout={(event) => {
        controller.current!.onLayout(event.nativeEvent.layout.height, scrollTo());
        onLayout?.(event);
      }}
      onContentSizeChange={(width, height) => {
        controller.current!.onContentSizeChange(height, scrollTo());
        onContentSizeChange?.(width, height);
      }}
      onScrollBeginDrag={(event) => {
        controller.current!.onScrollBeginDrag();
        onScrollBeginDrag?.(event);
      }}
      onScroll={(event) => {
        controller.current!.onScroll(event.nativeEvent.contentOffset.y);
        onScroll?.(event);
      }}
    />
  );
}
