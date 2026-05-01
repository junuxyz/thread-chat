export type SelectionPublishTrigger = "selectionchange" | "selectionend";

export function shouldPublishSelectionAction({
  isPointerSelecting,
  trigger,
}: {
  isPointerSelecting: boolean;
  trigger: SelectionPublishTrigger;
}) {
  return trigger === "selectionend" || !isPointerSelecting;
}
