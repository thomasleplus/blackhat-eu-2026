// Pure schedule helpers, shared by the UI and the tests (no DOM access here).

export const TZ = "Europe/London";

const dayKeyFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dayLabelFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  weekday: "short",
  day: "numeric",
  month: "short",
});

/** "2026-12-09" for an instant, in conference local time. */
export const dayKey = (ms) => dayKeyFmt.format(ms);
/** "10:20" for an instant, in conference local time. */
export const hhmm = (ms) => timeFmt.format(ms);
/** "Wed 9 Dec" for a day key. */
export const dayLabel = (key) =>
  dayLabelFmt.format(Date.parse(`${key}T12:00:00Z`));
/** "Victoria 4, Level 3" -> "Victoria 4" (every room is on Level 3). */
export const shortRoom = (room) => room.replace(/,\s*Level \d+$/, "");
/** "George V 1 & 2, Level 3" -> "george-v-1-2-level-3", for links to a room. */
export const roomSlug = (room) =>
  room
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const isPickable = (s) => s.kind !== "break";
export const isLive = (s) => s.kind !== "on-demand";

/** Adds parsed timestamps and the local day to each raw session, sorted by start then room. */
export function prepare(raw) {
  return raw
    .map((s) => {
      const startMs = Date.parse(s.start);
      const endMs = Date.parse(s.end);
      return {
        ...s,
        startMs,
        endMs,
        day: dayKey(startMs),
        minutes: Math.round((endMs - startMs) / 60000),
      };
    })
    .sort((a, b) => a.startMs - b.startMs || a.room.localeCompare(b.room));
}

/** Sorted day keys that have live sessions. */
export function days(sessions) {
  return [...new Set(sessions.filter(isLive).map((s) => s.day))].sort();
}

/** Live sessions of a day grouped by start time: [{ startMs, sessions }]. */
export function slots(sessions, day) {
  const bySlot = new Map();
  for (const s of sessions) {
    if (!isLive(s) || s.day !== day) continue;
    if (!bySlot.has(s.startMs)) bySlot.set(s.startMs, []);
    bySlot.get(s.startMs).push(s);
  }
  return [...bySlot]
    .sort(([a], [b]) => a - b)
    .map(([startMs, list]) => ({ startMs, sessions: list }));
}

/** Rooms with live sessions in name order, each with its sessions in start order: [{ room, sessions }]. */
export function rooms(sessions) {
  const byRoom = new Map();
  for (const s of sessions) {
    if (!isLive(s)) continue;
    if (!byRoom.has(s.room)) byRoom.set(s.room, []);
    byRoom.get(s.room).push(s);
  }
  return [...byRoom]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([room, list]) => ({
      room,
      sessions: list.sort((a, b) => a.startMs - b.startMs),
    }));
}

export const overlaps = (a, b) => a.startMs < b.endMs && b.startMs < a.endMs;

/** Map of session id -> ids of other overlapping live sessions with the given pick. */
export function conflicts(sessions, picks, pick = "must") {
  const chosen = sessions.filter((s) => isLive(s) && picks[s.id] === pick);
  const result = new Map();
  for (const a of chosen) {
    const others = chosen
      .filter((b) => b !== a && overlaps(a, b))
      .map((b) => b.id);
    if (others.length) result.set(a.id, others);
  }
  return result;
}

const pickRank = { must: 0, maybe: 1 };

/**
 * What is on now and what starts next among the given sessions (input order is kept,
 * so pass `picked()` output to get Musts first). `next` holds every session at the
 * earliest upcoming start.
 */
export function nowNext(list, nowMs) {
  const live = list.filter(isLive);
  const current = live.filter((s) => s.startMs <= nowMs && nowMs < s.endMs);
  const upcoming = live.filter((s) => s.startMs > nowMs);
  const nextStart = Math.min(...upcoming.map((s) => s.startMs));
  const next = upcoming.filter((s) => s.startMs === nextStart);
  return { current, next };
}

/** Sessions the user picked as Must or Maybe, Musts first within equal start times. */
export function picked(sessions, picks) {
  return sessions
    .filter((s) => picks[s.id] === "must" || picks[s.id] === "maybe")
    .sort(
      (a, b) =>
        a.startMs - b.startMs || pickRank[picks[a.id]] - pickRank[picks[b.id]],
    );
}

/** Case-insensitive match of every search word against title, speakers, tracks, room and abstract. */
export function matches(s, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = [
    s.title,
    s.room,
    ...s.tracks,
    ...s.speakers.flatMap((p) => [p.name, p.company]),
    s.description.replace(/<[^>]+>/g, " "),
  ]
    .join(" ")
    .toLowerCase();
  return words.every((w) => haystack.includes(w));
}
