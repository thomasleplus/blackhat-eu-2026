import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  conflicts,
  dayKey,
  dayLabel,
  days,
  hhmm,
  matches,
  nowNext,
  picked,
  prepare,
  roomSlug,
  rooms,
  shortRoom,
  slots,
} from "../js/schedule.js";

const data = JSON.parse(
  readFileSync(new URL("../data/sessions.json", import.meta.url), "utf8"),
);
const sessions = prepare(data.sessions);
const byTitle = (t) => sessions.find((s) => s.title.startsWith(t));

test("formats times in London time", () => {
  assert.equal(hhmm(Date.parse("2026-12-09T10:20:00Z")), "10:20");
  assert.equal(dayKey(Date.parse("2026-12-09T23:30:00Z")), "2026-12-09");
  assert.equal(dayKey(Date.parse("2026-07-09T23:30:00Z")), "2026-07-10"); // BST, to prove the zone is applied
  assert.equal(dayLabel("2026-12-09"), "Wed 9 Dec");
  assert.equal(shortRoom("Victoria 4, Level 3"), "Victoria 4");
  assert.equal(shortRoom("On-Demand"), "On-Demand");
  assert.equal(roomSlug("George V 1 & 2, Level 3"), "george-v-1-2-level-3");
});

test("groups live sessions by room", () => {
  const list = rooms(sessions);
  const names = list.map((r) => r.room);
  assert.deepEqual(
    names,
    [...names].sort((a, b) => a.localeCompare(b)),
  );
  assert.ok(!names.includes("On-Demand"));
  assert.equal(new Set(names.map(roomSlug)).size, names.length);
  for (const { room, sessions: here } of list) {
    assert.ok(here.every((s) => s.room === room));
    assert.ok(
      here.every((s, i) => i === 0 || s.startMs >= here[i - 1].startMs),
    );
  }
  const live = sessions.filter((s) => s.kind !== "on-demand").length;
  assert.equal(list.flatMap((r) => r.sessions).length, live);
});

test("prepares the real data", () => {
  assert.deepEqual(days(sessions), ["2026-12-09", "2026-12-10"]);
  for (const s of sessions) {
    assert.ok(s.endMs > s.startMs, s.title);
    assert.ok(s.url.startsWith("https://www.blackhat.com/"), s.title);
  }
  const wed = slots(sessions, "2026-12-09");
  assert.equal(hhmm(wed[0].startMs), "08:00");
  assert.ok(
    wed.every((slot, i) => i === 0 || slot.startMs > wed[i - 1].startMs),
  );
  assert.ok(
    !wed.flatMap((x) => x.sessions).some((s) => s.kind === "on-demand"),
  );
});

test("finds conflicts between overlapping Musts only", () => {
  const wed1020 = slots(sessions, "2026-12-09").find(
    (x) => hhmm(x.startMs) === "10:20",
  ).sessions;
  const [a, b, c] = wed1020;
  const picks = { [a.id]: "must", [b.id]: "must", [c.id]: "maybe" };
  const result = conflicts(sessions, picks);
  assert.deepEqual(result.get(a.id), [b.id]);
  assert.deepEqual(result.get(b.id), [a.id]);
  assert.equal(result.has(c.id), false);
});

test("back-to-back sessions do not conflict", () => {
  const first = sessions.find(
    (s) =>
      s.day === "2026-12-09" &&
      hhmm(s.startMs) === "10:20" &&
      s.kind === "briefing",
  );
  const second = sessions.find(
    (s) =>
      s.day === "2026-12-09" &&
      hhmm(s.startMs) === "11:20" &&
      s.kind === "briefing",
  );
  assert.equal(
    conflicts(sessions, { [first.id]: "must", [second.id]: "must" }).size,
    0,
  );
});

test("now/next follows picks, Musts first", () => {
  const wed1120 = slots(sessions, "2026-12-09").find(
    (x) => hhmm(x.startMs) === "11:20",
  ).sessions;
  const wed1330 = slots(sessions, "2026-12-09").find(
    (x) => hhmm(x.startMs) === "13:30",
  ).sessions;
  const picks = {
    [wed1120[0].id]: "maybe",
    [wed1120[1].id]: "must",
    [wed1330[0].id]: "must",
  };
  const list = picked(sessions, picks);
  assert.deepEqual(
    list.slice(0, 2).map((s) => s.id),
    [wed1120[1].id, wed1120[0].id],
  );

  const during = nowNext(list, Date.parse("2026-12-09T11:30:00Z"));
  assert.deepEqual(
    during.current.map((s) => s.id),
    [wed1120[1].id, wed1120[0].id],
  );
  assert.deepEqual(
    during.next.map((s) => s.id),
    [wed1330[0].id],
  );

  const after = nowNext(list, Date.parse("2026-12-11T09:00:00Z"));
  assert.deepEqual(after, { current: [], next: [] });
});

test("search matches every word across fields", () => {
  const s = byTitle("Below the Model");
  assert.ok(matches(s, ""));
  assert.ok(matches(s, "chromium koren"));
  assert.ok(matches(s, "AI & ML"));
  assert.ok(!matches(s, "chromium bluetooth"));
});
