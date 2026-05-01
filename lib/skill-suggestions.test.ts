import assert from "node:assert/strict";
import test from "node:test";

import {
  getActiveSkillToken,
  replaceActiveSkillToken,
} from "./skill-suggestions.ts";

test("detects the active dollar skill token before the cursor", () => {
  assert.deepEqual(getActiveSkillToken("please use $front here", 17), {
    start: 11,
    end: 17,
    prefix: "front",
  });
});

test("does not detect prices or tokens after whitespace", () => {
  assert.equal(getActiveSkillToken("cost is $12", 11), null);
  assert.equal(getActiveSkillToken("use $front now", 14), null);
});

test("replaces the active dollar skill token and preserves surrounding text", () => {
  assert.equal(
    replaceActiveSkillToken("use $front now", { start: 4, end: 10 }, "frontend-design"),
    "use $frontend-design now",
  );
});
