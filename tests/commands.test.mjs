import test from "node:test";
import assert from "node:assert/strict";
import { command } from "../src/commands.ts";

for (const [input, target, query] of [
  ["Hey TEC, open Chrome.", "chrome"],
  ["Open calculator.", "calculator"],
  ["Mở máy tính", "calculator"],
  ["Mở Notepad!", "notepad"],
  ["Ghi chú: Họp lúc 16h", "draft", "Ghi chú: Họp lúc 16h"],
  ["Search for high speed trains", "web", "high speed trains"],
  ["Tìm trên YouTube Rust", "youtube", "Rust"],
  ["What time is it?", "time"],
  ["Open powershell.exe", "invalid"],
  ["Open Chrome & delete this file", "invalid"],
])
  test(input, () => {
    const result = command(input);
    assert.equal(result.target, target);
    if (query) assert.equal(result.query, query);
  });

for (const input of ["Open Settings", "Mở cài đặt"]) {
  test(input, () => assert.equal(command(input).target, "settings"));
}
test("Vietnamese note preserves content", () => {
  assert.equal(
    command("Ghi chú: Mua sữa lúc 7 giờ.").query,
    "Ghi chú: Mua sữa lúc 7 giờ.",
  );
});
for (const [input, query] of [
  ["Mở Spotify", "Spotify"],
  ["mở facebook.", "facebook"],
  ["mở ứng dụng ABC", "ABC"],
  ["Hey TEC, launch Visual Studio Code!", "Visual Studio Code"],
  ["Please open the app Firefox", "Firefox"],
  ["Bật Zalo giúp tôi", "Zalo"],
  ["Mở app C++", "C++"],
  ["Khởi động Đồng hồ", "Đồng hồ"],
])
  test(input, () => {
    const step = command(input);
    assert.equal(step.target, "app");
    assert.equal(step.query, query);
  });
test("note prefix cannot save from Assistant", () =>
  assert.equal(command("Ghi chú: Mở Spotify").target, "draft"));
test("no raw path", () =>
  assert.equal(command("Open C:\\foo.exe").target, "invalid"));

for (const input of [
  "mở cho tôi spotify",
  "mở cho tôi ứng dụng spotify",
  "TEC ơi, mở ứng dụng Spotify giúp mình nhé!",
  "Bạn có thể mở cho mình app Spotify được không?",
  "mo cho toi ung dung Spotify",
  "Khởi động giúp tôi phần mềm Spotify.",
  "Can you please open the app Spotify for me?",
])
  test(input, () => {
    const a = command(input);
    assert.equal(a.target, "app");
    assert.equal(a.query.toLowerCase(), "spotify");
  });
for (const input of [
  "Đừng mở Spotify",
  "Tôi chưa muốn mở Spotify",
  "Note: Open Spotify",
  "Ghi chú: Mở Spotify",
])
  test(input, () => assert.equal(command(input).target, "draft"));

for (const [input, target, query] of [
  ["tắt spotify", "close", "spotify"],
  ["đóng cho tôi ứng dụng Zalo", "close", "Zalo"],
  ["Close Visual Studio Code", "close", "Visual Studio Code"],
  ["thoát Chrome giúp tôi", "close", "Chrome"],
  ["mở playlists US", "playlist", "US"],
  ["open Spotify playlist Deep Focus", "playlist", "Deep Focus"],
  ["Mở danh sách phát Nhạc Việt trên Spotify", "playlist", "Nhạc Việt"],
  ["Tắt tất cả ứng dụng", "invalid", "tất cả ứng dụng"],
])
  test(input, () => {
    const a = command(input);
    assert.equal(a.target, target);
    assert.equal(a.query, query);
  });

for (const [input, target, query] of [
  ["play nhạc lists", "playList", ""],
  ["play playlist US", "playList", "US"],
  ["Phát danh sách phát Nhạc Việt", "playList", "Nhạc Việt"],
  ["play nhạc đang nghe", "resume", ""],
  ["phát tiếp bài hiện tại", "resume", ""],
  ["chuyển bài", "next", ""],
  ["lùi lại bài", "previous", ""],
  ["bài trước", "previous", ""],
  ["next track", "next", ""],
  ["mở playlist US", "playlist", "US"],
  ["không chuyển bài", "draft", "không chuyển bài"],
])
  test(input, () => {
    const a = command(input);
    assert.equal(a.target, target);
    assert.equal(a.query, query);
  });
