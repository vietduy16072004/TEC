export type Item = { role: string; label: string };
export type Task = { name: string; goals: string[] };
export function task(raw: string): Task | undefined {
  const s = raw.trim().replace(/[.!?]+$/, "");
  const sequence = s.match(/^(?:open|launch|mở|truy cập)\s+(?:ứng dụng |app |website |trang web )?(.+?)\s*,?\s+(?:then|and|rồi|sau đó|và)\s+((?:click|select|scroll|fill|type|nhấn|bấm|chọn|cuộn|nhập|điền)\s+.+)$/iu);
  const match = sequence ?? s.match(
    /^(?:trong|trên|on|in|dùng|use)\s+(.+?)\s*(?:,|:(?!\/\/)|\s+(?:để|to)\s+)\s*(.+)$/iu,
  );
  const suffix = s.match(
    /^((?:nhấn|bấm|chọn|click|select|type|fill|điền|nhập|tìm|search|find|kiểm tra|inspect)\s+.+?)\s+(?:trên|trong|on|in)\s+(.+)$/iu,
  );
  if (!match && !suffix) return;
  let name = (match?.[1] ?? suffix![2]).trim();
  const goal = (match?.[2] ?? suffix![1]).trim();
  if (!name || name.length > 120 || !goal) return;
  if (/^(?:https:\/\/)?[\w.-]+\.[a-z]{2,}$/i.test(name)) {
    name = "https://" + name.replace(/^https:\/\//i, "").toLowerCase();
  } else if (/[\\/<>:;|]/.test(name)) return;
  const goals = goal.split(/\s+(?:rồi|sau đó|then)\s+/iu);
  const steps = goals.flatMap(decompose);
  if (steps.length > 8) return;
  return { name, goals: steps };
}
export function instruction(goal: string) {
  const fill = goal.match(
    /^(?:nhập|điền|type|fill)\s+(.+?)\s+(?:vào(?: ô)?|into|in)\s+(.+)$/iu,
  );
  return {
    value: fill?.[1] ?? "",
    label:
      fill?.[2] ??
      goal.replace(
        /^(?:nhấn|bấm|chọn|click|select|mở|open|find|tìm)(?: nút)?\s+/iu,
        "",
      ),
  };
}
export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d")
    .trim();
export function propose(items: Item[], goal: string, hint: number | null) {
  const { label, value } = instruction(goal);
  const eligible = (c: Item) => !value || c.role === "input";
  if (hint != null && items[hint] && eligible(items[hint])) return hint;
  const exact = items
    .map((c, i) => (eligible(c) && norm(label) === norm(c.label) ? i : -1))
    .filter((i) => i >= 0);
  return exact.length === 1 ? exact[0] : -1;
}

// Classify navigation by the requested destination, never by model output alone.
const places = [
  ["home", "trang chủ"],
  ["library", "thư viện"],
  ["history", "lịch sử"],
  ["settings", "cài đặt"],
  ["profile", "hồ sơ"],
  ["issues", "vấn đề"],
  ["pull requests"],
  ["projects", "dự án"],
  ["notifications", "thông báo"],
  ["search", "tìm kiếm"],
  ["appearance", "giao diện"],
  ["display", "hiển thị"],
  ["language", "ngôn ngữ"],
  ["themes", "chủ đề"],
  ["general", "chung"],
  ["about", "giới thiệu"],
  ["downloads", "tải xuống"],
  ["documents", "tài liệu"],
  ["folders", "thư mục"],
  ["help", "trợ giúp"],
  ["overview", "tổng quan"],
  ["explore", "khám phá"],
  ["bookmarks", "dấu trang"],
  ["videos", "video"],
  ["photos", "ảnh"],
  ["recent", "gần đây"],
  ["playlists", "danh sách phát"],
  ["inbox", "hộp thư đến"],
  ["favorites", "yêu thích"],
  ["releases"],
  ["actions"],
  ["code"],
  ["wiki"],
];
const destination = (s: string) =>
  places.findIndex((names) => names.some((n) => n === s.toLowerCase().trim()));
export function navigation(items: Item[], goal: string) {
  const { label, value } = instruction(goal);
  const id = destination(label);
  if (value) return -1;
  if (/^scroll (up|down)$/i.test(label) || /^cuộn (lên|xuống)$/iu.test(label)) {
    const target = /up|lên/iu.test(label) ? "Scroll up" : "Scroll down";
    const found = items
      .map((c, i) => (c.role === "scroll" && c.label === target ? i : -1))
      .filter((n) => n !== -1);
    return found.length === 1 ? found[0] : -1;
  }
  if (id < 0) return -1;
  const hits = items
    .map((c, i) => (destination(c.label) === id ? i : -1))
    .filter((i) => i >= 0);
  return hits.length === 1 &&
    ["link", "menu", "tab", "button"].includes(items[hits[0]].role)
    ? hits[0]
    : -1;
}
export function decompose(goal: string) {
  if (instruction(goal).value) return [goal];
  const parts = goal.split(
    /\s*(?:→|>)\s*|\s+(?:và mở|và chọn|and open|and select|and click)\s+/iu,
  );
  if (
    parts.length > 1 &&
    parts.every((p) => destination(instruction(p).label) >= 0)
  )
    return parts;
  const nested = goal.match(
    /^(?:open|mở|xem|go to|show) (.+?) (?:in|trong|under|của) (.+)$/iu,
  );
  if (nested && destination(nested[1]) >= 0 && destination(nested[2]) >= 0)
    return [nested[2], nested[1]];
  return [goal];
}
export type Observation = {
  screen: {
    scope: string;
    controls: Item[];
    verified: boolean;
    visual?: string;
    image?: string;
  };
  snapshot: string;
  hint: number | null;
  changed: boolean;
};
export type Action = (
  index: number,
  prior?: Observation,
  pick?: Item,
) => Promise<Observation>;
export async function navigate(
  goals: string[],
  start: number,
  act: Action,
  stop: () => boolean,
  report: (i: number, s: Observation) => void,
) {
  const seen = new Set<string>();
  let state: Observation | undefined;
  for (let i = start; i < goals.length && i < 8; i++) {
    if (stop()) return "stopped";
    let retried = false;
    for (;;) {
      if (stop()) return "stopped";
      if (!state) state = await act(i);
      report(i, state);
      if (stop()) return "stopped";
      const n = navigation(state.screen.controls, goals[i]);
      if (n < 0) {
        if (retried || destination(instruction(goals[i]).label) < 0)
          return "review";
        retried = true;
        state = undefined;
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      const c = state.screen.controls[n];
      const key = state.snapshot + "|" + c.role + "|" + c.label;
      if (seen.has(key)) return "loop";
      await new Promise((r) => setTimeout(r, 400));
      if (stop()) return "stopped";
      try {
        const after: Observation = await act(i, state, c);
        seen.add(key);
        report(i, after);
        if (
          !after.changed ||
          (!after.screen.verified && after.snapshot === state.snapshot)
        )
          return "uncertain";
        state = after;
        break;
      } catch (e) {
        // Only a confirmed pre-dispatch rejection may be retried.
        if (retried || !String(e).includes("BEFORE_STALE")) throw e;
        retried = true;
        state = undefined;
      }
    }
  }
  return "done";
}

export function matchVision(items: Item[], hint: unknown) {
  if (!hint || typeof hint !== "object") return -1;
  const { x, y, label } = hint as Record<string, unknown>;
  if (
    typeof label !== "string" ||
    !label.trim() ||
    typeof x !== "number" ||
    typeof y !== "number" ||
    ![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000)
  )
    return -1;
  const matches = items
    .map((c, i) => {
      const pos = c.label.match(/^Icon \[(\d+),(\d+)\]$/);
      if (pos && c.role === "visual")
        return Math.hypot(+pos[1] - x, +pos[2] - y) < 36 ? i : -1;
      return norm(c.label) === norm(label) ? i : -1;
    })
    .filter((i) => i >= 0);
  return matches.length === 1 ? matches[0] : -1;
}
