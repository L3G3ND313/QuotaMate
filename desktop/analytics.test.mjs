import test from "node:test";
import assert from "node:assert/strict";
import { analytics } from "./analytics.mjs";
import { projectUsage } from "../dist-server/projectUsage.js";
test("analytics", () => {
  assert.deepEqual(
    analytics('name,messages,tool_messages\n"private, user",12,3'),
    { messages: 12, tool_messages: 3 },
  );
  assert.throws(() => analytics("messages\n1\n2"));
  assert.throws(() => analytics("email\nprivate"));
});
test("metadata projection", () => {
  assert.equal(
    JSON.stringify(
      projectUsage(
        '{"payload":{"type":"token_count","text":"SECRET","prompt":{"input_tokens":2},"instructions":"SECRET"}}',
      ),
    ),
    '{"payload":{"type":"token_count"}}',
  );
});
