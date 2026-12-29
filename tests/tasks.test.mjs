import test from "node:test";
import assert from "node:assert/strict";
import { task, instruction, propose } from "../src/tasks.ts";
test("website and app scopes", () => {
  assert.deepEqual(task("Trên github.com, nhấn Issues rồi nhấn New"), {
    name: "https://github.com",
    goals: ["nhấn Issues", "nhấn New"],
  });
  assert.equal(
    task("On https://example.org, click News").name,
    "https://example.org",
  );
  assert.equal(task("Nhấn File trong Notepad").name, "Notepad");
  assert.equal(task("Mở Spotify"), undefined);
  assert.equal(task("On https://example.org/x, click Page"), undefined);
});
test("typed action and duplicate labels", () => {
  const goal = "Nhập Hello vào ô Title";
  assert.deepEqual(instruction(goal), { label: "Title", value: "Hello" });
  const items = [
    { label: "Title", role: "button" },
    { label: "Title", role: "input" },
  ];
  assert.equal(propose(items, goal, null), 1);
  assert.equal(propose(items, "click Title", null), -1);
  assert.equal(propose(items, "click Title", 0), 0);
});
import { navigate, navigation, decompose } from "../src/tasks.ts";
const screen = (label, id) => ({
  snapshot: String(id),
  changed: true,
  screen: { verified: false, controls: [{ label, role: "button" }] },
});
test("automatic navigation and risky boundary", async () => {
  assert.deepEqual(decompose("mở Giao diện trong Cài đặt"), [
    "Cài đặt",
    "Giao diện",
  ]);
  const labels = ["Settings", "Appearance", "Delete"];
  const calls = [];
  const end = await navigate(
    ["Cài đặt", "Appearance", "Delete"],
    0,
    async (i, s, c) => {
      if (c) calls.push(c.label);
      return screen(labels[c ? i + 1 : i], c ? i + 1 : i);
    },
    () => false,
    () => {},
  );
  assert.equal(end, "review");
  assert.deepEqual(calls, ["Settings", "Appearance"]);
  for (const label of [
    "Pay",
    "Confirm",
    "Xóa",
    "Send",
    "Delete",
    "Allow",
    "Đặt hàng",
    "Save",
    "Next",
    "Install",
  ])
    assert.equal(navigation([{ label, role: "button" }], label), -1);
  assert.equal(navigation([{ label: "Home", role: "visual" }], "Home"), -1);
  assert.equal(
    navigation(
      [
        { label: "Home", role: "button" },
        { label: "Home", role: "link" },
      ],
      "Home",
    ),
    -1,
  );
});
test("no blind retry or click after cancel", async () => {
  let count = 0;
  const act = async (i, s, c) => {
    if (c) count++;
    return screen("Home", 1);
  };
  assert.equal(
    await navigate(
      ["Home"],
      0,
      act,
      () => false,
      () => {},
    ),
    "uncertain",
  );
  assert.equal(
    await navigate(
      ["Home"],
      0,
      act,
      () => true,
      () => {},
    ),
    "stopped",
  );
  assert.equal(count, 1);
});
test("replan only before dispatch", async () => {
  let reads = 0;
  const act = async (i, s, c) => {
    if (!c) return screen("Home", ++reads);
    if (reads === 1) throw Error("BEFORE_STALE");
    return screen("Profile", 3);
  };
  assert.equal(
    await navigate(
      ["Home"],
      0,
      act,
      () => false,
      () => {},
    ),
    "done",
  );
  assert.equal(reads, 2);
});
