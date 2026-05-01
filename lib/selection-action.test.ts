import assert from "node:assert/strict";
import test from "node:test";

import { shouldPublishSelectionAction } from "./selection-action.ts";

test("does not publish pointer selections while the drag is still active", () => {
  assert.equal(
    shouldPublishSelectionAction({
      isPointerSelecting: true,
      trigger: "selectionchange",
    }),
    false,
  );
});

test("publishes the selection when pointer selection ends", () => {
  assert.equal(
    shouldPublishSelectionAction({
      isPointerSelecting: true,
      trigger: "selectionend",
    }),
    true,
  );
});

test("publishes non-pointer selections immediately", () => {
  assert.equal(
    shouldPublishSelectionAction({
      isPointerSelecting: false,
      trigger: "selectionchange",
    }),
    true,
  );
});
