// UI: hash routing, rendering and event handling. The DOM is built with createElement and
// text nodes; the only markup ever parsed is session abstracts, re-filtered through an allowlist.

import { buildIcs } from "./ics.js";
import {
  conflicts,
  dayKey,
  dayLabel,
  days,
  hhmm,
  isLive,
  isPickable,
  matches,
  nowNext,
  picked,
  prepare,
  roomSlug,
  rooms,
  shortRoom,
  slots,
} from "./schedule.js";
import {
  decodeLink,
  emptyState,
  encodeLink,
  load,
  merge,
  PICKS,
  save,
  validate,
} from "./store.js";

const main = document.getElementById("main");
const tabs = document.getElementById("tabs");
const banner = document.getElementById("nownext");

const PICK_LABELS = { must: "Must", maybe: "Maybe", skip: "Skip" };
// The official venue map, saved by hand (see the README); the Map view copes with it missing.
const FLOOR_PLAN = "data/floor-plan.png";
const filters = { query: "", track: "", hideSkipped: false };

let sessions = [];
let byId = new Map();
let dayKeys = [];
let state = load();
let pendingImport = null; // { state, source } waiting for confirmation in the Data view

// Debugging aid: "?now=2026-12-09T10:30" pretends the clock is frozen at that time (UTC = London in December).
const nowParam = new URLSearchParams(location.search).get("now");
const frozenNow = nowParam
  ? Date.parse(/Z|[+-]\d\d:\d\d$/.test(nowParam) ? nowParam : `${nowParam}Z`)
  : NaN;
const now = () => (Number.isNaN(frozenNow) ? Date.now() : frozenNow);

// ---------- DOM helpers ----------

/** Flattens nested child lists and drops null/false, so `cond && node` can be used inline. */
const clean = (children) =>
  children.flat(Infinity).filter((c) => c != null && c !== false);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    el.setAttribute(name, value === true ? "" : value);
  }
  el.append(...clean(children));
  return el;
}

/** Replaces an element's content; always use this instead of replaceChildren. */
const fill = (el, ...children) => el.replaceChildren(...clean(children));

const RICH_TAGS = new Set([
  "P",
  "UL",
  "OL",
  "LI",
  "BR",
  "EM",
  "STRONG",
  "B",
  "I",
  "CODE",
]);

/** Rebuilds abstract HTML from allowlisted tags and plain text only (no attributes survive). */
function richText(html) {
  const out = document.createDocumentFragment();
  const copy = (from, to) => {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) to.append(node.data);
      else if (node.nodeType === Node.ELEMENT_NODE) {
        if (RICH_TAGS.has(node.tagName))
          copy(
            node,
            to.appendChild(document.createElement(node.tagName.toLowerCase())),
          );
        else copy(node, to);
      }
    }
  };
  copy(new DOMParser().parseFromString(html, "text/html").body, out);
  return out;
}

const external = (href, text, cls) =>
  h(
    "a",
    { href, class: cls, target: "_blank", rel: "noopener noreferrer" },
    text,
  );
const slotCode = (ms) => hhmm(ms).replace(":", "");
const slotHref = (s) => `#/day/${s.day}/${slotCode(s.startMs)}`;
const roomHref = (room) => `#/map/${roomSlug(room)}`;

function download(filename, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- State ----------

function setPick(id, pick) {
  if (state.picks[id] === pick) delete state.picks[id];
  else state.picks[id] = pick;
  save(state);
  refreshPicks();
}

let noteTimer;
function setNote(id, text) {
  if (text.trim()) state.notes[id] = text;
  else delete state.notes[id];
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => save(state), 300);
  for (const flag of main.querySelectorAll(
    `.card[data-id="${CSS.escape(id)}"] .has-note`,
  ))
    flag.hidden = !state.notes[id];
}

function replaceState(next) {
  state = next;
  save(state);
}

// ---------- Session cards ----------

function sessionCard(s, { showDay = false } = {}) {
  const live = isLive(s);
  const when = live
    ? `${showDay ? `${dayLabel(s.day)} · ` : ""}${hhmm(s.startMs)}–${hhmm(s.endMs)}`
    : "On-demand";
  const meta = [when, live && shortRoom(s.room), `${s.minutes} min`]
    .filter(Boolean)
    .join(" · ");
  const badges = [
    s.kind === "keynote" && "Keynote",
    s.kind === "bonus" && "Bonus · in-person only",
    s.unconfirmed && "Time unconfirmed",
  ].filter(Boolean);

  const card = h(
    "article",
    { class: "card", "data-id": s.id },
    h(
      "details",
      {},
      h(
        "summary",
        {},
        h("span", { class: "meta" }, meta),
        h("span", { class: "title" }, s.title),
        s.speakers.length > 0 &&
          h(
            "span",
            { class: "speakers" },
            s.speakers.map((p) => p.name).join(", "),
          ),
        h(
          "span",
          { class: "badges" },
          badges.map((b) => h("span", { class: "badge" }, b)),
          h(
            "span",
            { class: "badge has-note", hidden: !state.notes[s.id] },
            "✎ note",
          ),
        ),
      ),
      h(
        "div",
        { class: "body" },
        s.tracks.length > 0 &&
          h(
            "p",
            { class: "tracks" },
            s.tracks.map((t) => h("span", { class: "chip" }, t)),
          ),
        s.description && richText(s.description),
        s.takeaways && [h("h3", {}, "Takeaways"), richText(s.takeaways)],
        s.speakers.length > 0 && [
          h("h3", {}, "Speakers"),
          h(
            "ul",
            { class: "people" },
            s.speakers.map((p) =>
              h(
                "li",
                {},
                p.url ? external(p.url, p.name) : p.name,
                p.company && ` · ${p.company}`,
                p.role !== "Speaker" && ` (${p.role})`,
              ),
            ),
          ),
        ],
        h(
          "label",
          { class: "note" },
          "My note",
          h(
            "textarea",
            {
              rows: 3,
              "data-note": s.id,
              placeholder: "Private: stays on this device",
            },
            state.notes[s.id] ?? "",
          ),
        ),
        h(
          "p",
          { class: "links" },
          live &&
            h("a", { href: roomHref(s.room) }, "Find the room on the map"),
          external(s.url, "Official session page ↗"),
        ),
      ),
    ),
    h(
      "div",
      { class: "picks", role: "group", "aria-label": "Pick" },
      PICKS.map((p) =>
        h(
          "button",
          {
            type: "button",
            class: `pick-${p}`,
            "data-pick": p,
            "aria-pressed": "false",
          },
          PICK_LABELS[p],
        ),
      ),
    ),
  );
  paintCard(card, conflicts(sessions, state.picks));
  return card;
}

function paintCard(card, clash) {
  const id = card.dataset.id;
  const pick = state.picks[id];
  for (const p of PICKS) card.classList.toggle(`is-${p}`, pick === p);
  card.classList.toggle("is-conflict", clash.has(id));
  for (const btn of card.querySelectorAll("[data-pick]"))
    btn.setAttribute("aria-pressed", String(btn.dataset.pick === pick));
}

/** Slot header summary: visible parallel sessions, and how many Musts/Maybes were picked. */
function paintSlots() {
  for (const slot of main.querySelectorAll("[data-slot]")) {
    const shown = [...slot.querySelectorAll(".card")].filter(
      (c) => !c.hidden,
    ).length;
    slot.querySelector(".slot-count").textContent =
      shown > 1 ? `${shown} in parallel` : "";
    const ids = [...slot.querySelectorAll(".card")].map((c) => c.dataset.id);
    const musts = ids.filter((id) => state.picks[id] === "must").length;
    const maybes = ids.filter((id) => state.picks[id] === "maybe").length;
    const status = slot.querySelector(".slot-status");
    status.className = `slot-status${musts > 1 ? " warn" : musts === 1 ? " ok" : ""}`;
    status.textContent =
      musts > 1
        ? `⚠ ${musts} Musts overlap`
        : [musts && "✓ Must picked", maybes && `${maybes} Maybe`]
            .filter(Boolean)
            .join(" · ");
  }
}

function refreshPicks() {
  const clash = conflicts(sessions, state.picks);
  for (const card of main.querySelectorAll(".card")) paintCard(card, clash);
  applyFilters();
  paintSlots();
  updateBanner();
}

// ---------- Views ----------

function renderDay(day, slot) {
  const tracks = [
    ...new Set(sessions.filter((s) => s.day === day).flatMap((s) => s.tracks)),
  ].sort();
  if (!tracks.includes(filters.track)) filters.track = "";

  const timeline = h("ol", { class: "timeline" });
  for (const { startMs, sessions: list } of slots(sessions, day)) {
    const talks = list.filter(isPickable);
    if (!talks.length) {
      for (const b of list) {
        timeline.append(
          h(
            "li",
            { class: "break" },
            h(
              "span",
              { class: "slot-time" },
              `${hhmm(b.startMs)}–${hhmm(b.endMs)}`,
            ),
            h(
              "span",
              {},
              `${b.title.replace(/^Briefings /, "")} · ${shortRoom(b.room)}`,
            ),
          ),
        );
      }
      continue;
    }
    timeline.append(slotItem(startMs, talks, `slot-${slotCode(startMs)}`));
  }

  fill(
    main,
    h(
      "form",
      { class: "filters", role: "search" },
      h("input", {
        type: "search",
        name: "query",
        value: filters.query,
        placeholder: "Search titles, speakers, abstracts…",
        "aria-label": "Search",
      }),
      h(
        "select",
        { name: "track", "aria-label": "Track" },
        h("option", { value: "" }, "All tracks"),
        tracks.map((t) =>
          h("option", { value: t, selected: t === filters.track }, t),
        ),
      ),
      h(
        "label",
        { class: "toggle" },
        h("input", {
          type: "checkbox",
          name: "hideSkipped",
          checked: filters.hideSkipped,
        }),
        "Hide skipped",
      ),
    ),
    timeline,
    h(
      "p",
      { class: "empty", id: "no-match", hidden: true },
      "No session matches the filters.",
    ),
  );
  applyFilters();

  // Jump to the requested slot, or during the conference to the first slot that is not over yet.
  let target = slot && document.getElementById(`slot-${slot}`);
  if (!target && day === dayKey(now())) {
    const t = now();
    target = [...main.querySelectorAll("[data-slot]")].find((el) =>
      [...el.querySelectorAll(".card")].some(
        (c) => byId.get(c.dataset.id).endMs > t,
      ),
    );
  }
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

function applyFilters() {
  const form = main.querySelector(".filters");
  if (!form) return;
  let visible = 0;
  for (const slot of main.querySelectorAll("[data-slot]")) {
    let shown = 0;
    for (const card of slot.querySelectorAll(".card")) {
      const s = byId.get(card.dataset.id);
      card.hidden = !(
        matches(s, filters.query) &&
        (!filters.track || s.tracks.includes(filters.track)) &&
        !(filters.hideSkipped && state.picks[s.id] === "skip")
      );
      if (!card.hidden) shown++;
    }
    slot.hidden = shown === 0;
    visible += shown;
  }
  main.querySelector("#no-match").hidden = visible > 0;
  paintSlots();
}

/** A time slot whose sessions sit side by side in a horizontally scrollable lane. */
function slotItem(startMs, list, id) {
  return h(
    "li",
    { class: "slot", id, "data-slot": startMs },
    h(
      "h2",
      { class: "slot-head" },
      h("span", { class: "slot-time" }, hhmm(startMs)),
      h("span", { class: "slot-count" }),
      h("span", { class: "slot-status" }),
    ),
    h(
      "div",
      { class: "lane" },
      list.map((s) => sessionCard(s)),
    ),
  );
}

function renderMine() {
  const mine = picked(sessions, state.picks);
  const sections = dayKeys.map((day) => {
    const timeline = h("ol", { class: "timeline" });
    for (const { startMs, sessions: list } of slots(sessions, day)) {
      const talks = list.filter(isPickable);
      if (!talks.length) continue;
      const chosen = picked(talks, state.picks);
      timeline.append(
        chosen.length
          ? slotItem(startMs, chosen)
          : h(
              "li",
              { class: "slot gap" },
              h(
                "a",
                { href: `#/day/${day}/${slotCode(startMs)}` },
                `${hhmm(startMs)} · nothing picked · ${talks.length} option${talks.length > 1 ? "s" : ""} →`,
              ),
            ),
      );
    }
    return h(
      "section",
      {},
      h("h2", { class: "day-head" }, dayLabel(day)),
      timeline,
    );
  });
  const onDemand = mine.filter((s) => !isLive(s));

  fill(
    main,
    mine.length === 0 &&
      h(
        "p",
        { class: "empty" },
        "Nothing picked yet. Mark sessions Must or Maybe in the day views.",
      ),
    sections,
    onDemand.length > 0 &&
      h(
        "section",
        {},
        h("h2", { class: "day-head" }, "On-demand"),
        h(
          "div",
          { class: "cards" },
          onDemand.map((s) => sessionCard(s)),
        ),
      ),
  );
  paintSlots();
  window.scrollTo(0, 0);
}

function renderOnDemand() {
  fill(
    main,
    h(
      "p",
      { class: "hint" },
      "Not presented live: these are released as recordings only.",
    ),
    h(
      "div",
      { class: "cards" },
      sessions.filter((s) => !isLive(s)).map((s) => sessionCard(s)),
    ),
  );
  window.scrollTo(0, 0);
}

function renderMap(slug) {
  const t = now();
  const list = rooms(sessions);
  const target = list.find((r) => roomSlug(r.room) === slug)?.room;

  const plan = h(
    "figure",
    { class: "plan" },
    h("img", { src: FLOOR_PLAN, alt: "Venue floor plan" }),
  );
  const zoom = button("Zoom in", () => {
    const zoomed = plan.classList.toggle("zoomed");
    zoom.textContent = zoomed ? "Fit to screen" : "Zoom in";
  });
  const tools = h(
    "div",
    { class: "row" },
    zoom,
    external(FLOOR_PLAN, "Open full size ↗"),
  );
  plan.querySelector("img").addEventListener("error", () => {
    tools.remove();
    fill(
      plan,
      h(
        "p",
        { class: "empty" },
        "The floor plan is not available. Rooms are listed below.",
      ),
    );
  });

  const when = (s) =>
    s.day === dayKey(t)
      ? hhmm(s.startMs)
      : `${dayLabel(s.day)} ${hhmm(s.startMs)}`;
  const directory = list.map(({ room, sessions: here }) => {
    const { current, next } = nowNext(here, t);
    const mine = picked(here, state.picks);
    return h(
      "section",
      { class: `panel${room === target ? " attention" : ""}` },
      h("h2", {}, room),
      current.length > 0 &&
        h(
          "p",
          {},
          `Now: ${current[0].title} · until ${hhmm(current[0].endMs)}`,
        ),
      next.length > 0 &&
        h("p", {}, `Next: ${next[0].title} · ${when(next[0])}`),
      !current.length &&
        !next.length &&
        h("p", { class: "hint" }, "Nothing more scheduled here."),
      mine.length > 0 &&
        h(
          "ul",
          { class: "room-picks" },
          mine.map((s) =>
            h(
              "li",
              {},
              h(
                "a",
                { href: slotHref(s) },
                h(
                  "span",
                  { class: `tag-${state.picks[s.id]}` },
                  PICK_LABELS[state.picks[s.id]],
                ),
                ` ${dayLabel(s.day)} ${hhmm(s.startMs)} · ${s.title}`,
              ),
            ),
          ),
        ),
    );
  });

  fill(
    main,
    target &&
      h("p", { class: "looking-for" }, "Looking for ", h("strong", {}, target)),
    plan,
    tools,
    h("h2", { class: "day-head" }, "Rooms"),
    directory,
  );
  window.scrollTo(0, 0);
}

function renderData() {
  const counts = Object.fromEntries(
    PICKS.map((p) => [
      p,
      Object.values(state.picks).filter((v) => v === p).length,
    ]),
  );
  const notes = Object.keys(state.notes).length;
  const knownIds = new Set(byId.keys());

  const importPanel =
    pendingImport &&
    (() => {
      const incoming = pendingImport.state;
      const n = Object.keys(incoming.picks).length;
      const m = Object.keys(incoming.notes).length;
      const finish = (next) => {
        if (next) replaceState(next);
        pendingImport = null;
        renderData();
        updateBanner();
      };
      return h(
        "section",
        { class: "panel attention" },
        h("h2", {}, "Import"),
        h(
          "p",
          {},
          `The ${pendingImport.source} contains ${n} pick${n === 1 ? "" : "s"} and ${m} note${m === 1 ? "" : "s"}.`,
        ),
        h(
          "div",
          { class: "row" },
          button(
            "Merge into mine",
            () => finish(merge(state, incoming)),
            "primary",
          ),
          button(
            "Replace mine",
            () =>
              confirm("Replace all your picks and notes?") && finish(incoming),
          ),
          button("Cancel", () => finish(null)),
        ),
      );
    })();

  const includeMaybe = h("input", { type: "checkbox", checked: true });
  const alarm = h(
    "select",
    { "aria-label": "Reminder" },
    [0, 5, 10, 15].map((m) =>
      h(
        "option",
        { value: m, selected: m === 10 },
        m ? `${m} min before` : "No reminder",
      ),
    ),
  );
  const fileInput = h("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
  });
  fileInput.addEventListener("change", async () => {
    const [file] = fileInput.files;
    if (!file) return;
    try {
      pendingImport = {
        state: validate(JSON.parse(await file.text()), knownIds),
        source: "file",
      };
    } catch {
      alert("That file is not a planner backup.");
    }
    renderData();
  });
  const linkBox = h("input", {
    class: "linkbox",
    readonly: true,
    hidden: true,
    "aria-label": "Transfer link",
  });

  fill(
    main,
    importPanel,
    h(
      "section",
      { class: "panel" },
      h("h2", {}, "My picks"),
      h(
        "p",
        { class: "stats" },
        `${counts.must} Must · ${counts.maybe} Maybe · ${counts.skip} Skip · ${notes} note${notes === 1 ? "" : "s"}`,
      ),
      h(
        "p",
        { class: "hint" },
        "Picks and notes are stored only in this browser. Nothing is sent anywhere.",
      ),
    ),
    h(
      "section",
      { class: "panel" },
      h("h2", {}, "Calendar file (.ics)"),
      h(
        "p",
        { class: "hint" },
        "Downloads your picks as a standard calendar file to open with any calendar app. On-demand sessions are left out.",
      ),
      h(
        "div",
        { class: "row" },
        h("label", { class: "toggle" }, includeMaybe, "Include Maybe"),
        alarm,
      ),
      h(
        "div",
        { class: "row" },
        button(
          "Download .ics",
          () =>
            download(
              "blackhat-eu-2026.ics",
              "text/calendar",
              buildIcs(sessions, state, {
                includeMaybe: includeMaybe.checked,
                alarmMinutes: Number(alarm.value),
              }),
            ),
          "primary",
        ),
      ),
    ),
    h(
      "section",
      { class: "panel" },
      h("h2", {}, "Backup and transfer"),
      h(
        "p",
        { class: "hint" },
        "Move picks between devices with a backup file or a link. The link carries your picks and notes " +
          "after the #, which browsers never send to the server, but anyone you send the link to can read them.",
      ),
      h(
        "div",
        { class: "row" },
        button("Download backup", () =>
          download(
            "blackhat-eu-2026-picks.json",
            "application/json",
            JSON.stringify(state, null, 1),
          ),
        ),
        button("Import backup…", () => fileInput.click()),
        fileInput,
      ),
      h(
        "div",
        { class: "row" },
        button("Copy transfer link", async () => {
          linkBox.value = `${location.origin}${location.pathname}#import=${encodeLink(state)}`;
          linkBox.hidden = false;
          linkBox.select();
          try {
            await navigator.clipboard.writeText(linkBox.value);
          } catch {
            // The link stays selected in the box for a manual copy.
          }
        }),
      ),
      linkBox,
    ),
    h(
      "section",
      { class: "panel" },
      h("h2", {}, "Reset"),
      h(
        "div",
        { class: "row" },
        button(
          "Clear all picks and notes",
          () => {
            if (!confirm("Delete all picks and notes on this device?")) return;
            replaceState(emptyState());
            renderData();
            updateBanner();
          },
          "danger",
        ),
      ),
    ),
    h(
      "p",
      { class: "hint" },
      "Schedule data from blackhat.com. Keynote times are unconfirmed. All times are London time.",
    ),
  );
  window.scrollTo(0, 0);
}

function button(label, onClick, kind = "") {
  const b = h("button", { type: "button", class: `btn ${kind}`.trim() }, label);
  b.addEventListener("click", onClick);
  return b;
}

// ---------- Now / next banner ----------

function updateBanner() {
  if (!sessions.length) return;
  const t = now();
  const mine = picked(sessions, state.picks).filter(isLive);
  const pool = mine.length
    ? mine
    : sessions.filter((s) => isLive(s) && isPickable(s));
  const { current, next } = nowNext(pool, t);

  const describe = (list) =>
    mine.length || list.length === 1
      ? `${list[0].title}${list.length > 1 ? ` (+${list.length - 1})` : ""} · ${shortRoom(list[0].room)}`
      : `${list.length} sessions`;
  const startsIn = (ms) => {
    const min = Math.round((ms - t) / 60000);
    if (min >= 12 * 60) return `${dayLabel(dayKey(ms))} ${hhmm(ms)}`;
    return `${hhmm(ms)} · in ${min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`}`;
  };
  const row = (cls, label, list, when) =>
    h(
      "a",
      { class: `nn-row ${cls}`, href: slotHref(list[0]) },
      h("span", { class: "nn-label" }, label),
      h("span", { class: "nn-text" }, describe(list)),
      h("span", { class: "nn-when" }, when),
    );

  fill(
    banner,
    current.length > 0 &&
      row("now", "Now", current, `until ${hhmm(current[0].endMs)}`),
    next.length > 0 && row("next", "Next", next, startsIn(next[0].startMs)),
    !current.length &&
      !next.length &&
      h(
        "p",
        {},
        mine.length
          ? "All your picked sessions are over."
          : "The Briefings are over.",
      ),
    !mine.length &&
      next.length > 0 &&
      h("p", {}, "Pick sessions to see them here."),
  );
}

// ---------- Routing ----------

function renderTabs(active) {
  const items = [
    ...dayKeys.map((d) => [
      `#/day/${d}`,
      dayLabel(d).replace(/ \w+$/, ""),
      `day/${d}`,
    ]),
    ["#/mine", "My picks", "mine"],
    ["#/ondemand", "On-demand", "ondemand"],
    ["#/map", "Map", "map"],
    ["#/data", "Data", "data"],
  ];
  fill(
    tabs,
    ...items.map(([href, label, key]) =>
      h("a", { href, "aria-current": key === active ? "page" : null }, label),
    ),
  );
  tabs
    .querySelector("[aria-current]")
    ?.scrollIntoView({ inline: "nearest", block: "nearest" });
}

function takeImportLink() {
  try {
    const incoming = validate(
      decodeLink(location.hash.slice("#import=".length)),
      new Set(byId.keys()),
    );
    pendingImport = { state: incoming, source: "link" };
  } catch {
    alert("This import link is damaged.");
  }
  history.replaceState(
    null,
    "",
    `${location.pathname}${location.search}#/data`,
  );
}

function route() {
  if (location.hash.startsWith("#import=")) takeImportLink();
  const [, view, arg, slot] =
    location.hash.match(/^#\/(\w+)(?:\/([\w-]+))?(?:\/(\d{4}))?$/) ?? [];
  // Timelines use the full screen width for side-by-side sessions; other views stay readable.
  main.classList.toggle("narrow", view !== "day" && view !== "mine");
  if (view === "day" && dayKeys.includes(arg)) {
    renderTabs(`day/${arg}`);
    renderDay(arg, slot);
  } else if (view === "mine" || view === "ondemand" || view === "data") {
    renderTabs(view);
    ({ mine: renderMine, ondemand: renderOnDemand, data: renderData })[view]();
  } else if (view === "map") {
    renderTabs(view);
    renderMap(arg);
  } else {
    const today = dayKey(now());
    location.replace(`#/day/${dayKeys.includes(today) ? today : dayKeys[0]}`);
  }
}

// ---------- Events ----------

main.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-pick]");
  if (btn) setPick(btn.closest(".card").dataset.id, btn.dataset.pick);
});

main.addEventListener("input", (e) => {
  const t = e.target;
  if (t.matches("textarea[data-note]")) setNote(t.dataset.note, t.value);
  else if (t.closest(".filters")) {
    filters[t.name] = t.type === "checkbox" ? t.checked : t.value;
    applyFilters();
  }
});

main.addEventListener("submit", (e) => e.preventDefault());

// Flush a pending note save when the app is backgrounded or closed.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    clearTimeout(noteTimer);
    save(state);
  } else updateBanner();
});

// Another tab changed the picks.
window.addEventListener("storage", () => {
  state = load();
  route();
  updateBanner();
});

window.addEventListener("hashchange", route);

// ---------- Start ----------

async function start() {
  try {
    const response = await fetch("data/sessions.json");
    if (!response.ok) throw new Error(response.statusText);
    sessions = prepare((await response.json()).sessions);
  } catch {
    fill(
      main,
      h(
        "p",
        { class: "empty" },
        "Could not load the schedule. Open the app once while online.",
      ),
    );
    return;
  }
  byId = new Map(sessions.map((s) => [s.id, s]));
  dayKeys = days(sessions);
  route();
  updateBanner();
  setInterval(updateBanner, 30000);

  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}

start();
