import test from "node:test";
import assert from "node:assert/strict";
import { matchVision, navigation } from "../src/tasks.ts";
test("Vision suggestions never become arbitrary control IDs", () => {
  const controls = [
    { role: "visual", label: "Icon [300,500]" },
    { role: "button", label: "Documents" },
  ];
  assert.equal(matchVision(controls, { x: 310, y: 508, label: "Inbox" }), 0);
  assert.equal(
    matchVision(controls, { x: 300, y: 500, label: "Documents" }),
    -1,
  );
  assert.equal(matchVision(controls, { x: 100, y: 70, label: "Documents" }), 1);
  for (const hint of [
    null,
    {},
    { x: -1, y: 77, label: "Documents" },
    { x: 300, y: "500", label: "Inbox" },
    { x: 300, y: Infinity, label: "Inbox" },
  ])
    assert.equal(matchVision(controls, hint), -1);
  assert.equal(navigation(controls, "Icon [300,500]"), -1);
});
test("scroll targets cannot be replaced with lookalike buttons", () => {
  const items = [
    { role: "button", label: "Scroll down" },
    { role: "scroll", label: "Scroll down" },
  ];
  assert.equal(navigation(items, "Cuộn xuống"), 1);
  assert.equal(navigation(items, "Scroll up"), -1);
});
