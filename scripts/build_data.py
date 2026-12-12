#!/usr/bin/env python3
"""Build data/sessions.json from the files saved from blackhat.com into raw/.

Inputs (gitignored, saved manually from a browser):
  raw/sessions.json                                   - schedule viewer data feed
  raw/Black Hat Europe 2026 _ Briefings Schedule.html - optional, for session page slugs

Output (committed): data/sessions.json - public schedule data only, no personal info.
"""

import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
OUT = ROOT / "data" / "sessions.json"
# Archived event pages: the /europe/ pages move on to the next edition.
SCHEDULE_URL = "https://www.blackhat.com/eu-26/briefings/schedule/"
SPEAKERS_URL = SCHEDULE_URL + "speakers.html"

# Keynotes are not part of the briefings feed. Times come from a third-party agenda
# listing (see README), hence "unconfirmed".
KEYNOTES = [
    {
        "id": "keynote-1",
        "title": "Keynote: AI Security is Not AI Safety: The Co-option and Conflation "
        "of Security and Safety Methodology in AI",
        "start": "2026-12-09T09:00:00+00:00",
        "end": "2026-12-09T10:00:00+00:00",
        "speakers": [{"name": "Heidy Khlaaf", "company": "AI Now Institute", "role": "Speaker"}],
    },
    {
        "id": "keynote-2",
        "title": 'Keynote: Tracking Cybercriminals in "The Com": A Conversation with Allison Nixon',
        "start": "2026-12-10T09:00:00+00:00",
        "end": "2026-12-10T10:00:00+00:00",
        "speakers": [
            {"name": "Allison Nixon", "company": "Unit 221B", "role": "Speaker"},
            {"name": "Kim Zetter", "company": "", "role": "Moderator"},
        ],
    },
]


class Sanitizer(HTMLParser):
    """Keep a small whitelist of formatting tags and drop all attributes."""

    ALLOWED = frozenset({"p", "ul", "ol", "li", "br", "em", "strong", "b", "i", "code"})

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []

    def handle_starttag(self, tag, attrs):
        if tag in self.ALLOWED:
            self.out.append(f"<{tag}>")

    def handle_endtag(self, tag):
        if tag in self.ALLOWED and tag != "br":
            self.out.append(f"</{tag}>")

    def handle_data(self, data):
        self.out.append(html.escape(data, quote=False))


def sanitize(fragment):
    if not fragment:
        return ""
    s = Sanitizer()
    s.feed(fragment)
    s.close()
    return re.sub(r"\s+", " ", "".join(s.out)).strip()


def normalize_room(room):
    room = (room or "").strip()
    room = re.sub(r"^George V, ", "George V ", room)
    return room


def plain_text(value):
    # The feed HTML-escapes plain-text fields (e.g. "&amp;"); the app renders them as text.
    return html.unescape(value or "").strip()


def speaker_anchor(name):
    # Matches blackhat.com: non-ASCII letters and punctuation are dropped, spaces become dashes.
    kept = re.sub(r"[^a-z0-9\s-]", "", name.lower())
    return re.sub(r"[\s-]+", "-", kept).strip("-")


def load_slugs():
    page = RAW / "Black Hat Europe 2026 _ Briefings Schedule.html"
    if not page.exists():
        return {}
    text = page.read_text(encoding="utf-8")
    return {int(i): slug for i, slug in re.findall(r'data-id="(\d+)"[^>]*href="#([^"]+)"', text)}


def kind_of(s):
    if s["room"] == "On-Demand":
        return "on-demand"
    if not s["speakers"]:
        return "break"
    if s["format"] == "Bonus Content":
        return "bonus"
    return "briefing"


def main():
    feed = json.loads((RAW / "sessions.json").read_text(encoding="utf-8"))
    people = feed["speakers"]
    slugs = load_slugs()

    sessions = []
    for s in feed["sessions"].values():
        if s["cancelled"] or not s["is_scheduled"]:
            continue
        speakers = []
        for ref in s["speakers"]:
            p = people.get(str(ref["person_id"]), {})
            full_name = f"{p.get('first_name', '')} {p.get('last_name', '')}"
            name = plain_text(p.get("display_name")) or plain_text(full_name)
            speakers.append(
                {
                    "name": name,
                    "company": plain_text(p.get("company")),
                    "role": ref["role"],
                    "url": f"{SPEAKERS_URL}#{speaker_anchor(name)}-{ref['person_id']}",
                }
            )
        kind = kind_of(s)
        slug = slugs.get(s["id"])
        sessions.append(
            {
                "id": str(s["id"]),
                "kind": kind,
                "title": plain_text(s["title"]),
                "start": s["iso_start_date"],
                "end": s["iso_end_date"],
                "room": normalize_room(plain_text(s["room"])),
                "duration": s["duration"] or "",
                "tracks": [plain_text(t) for t in (s["track_1"], s["track_2"]) if t],
                "speakers": speakers,
                "description": sanitize(s["description"]),
                "takeaways": sanitize(s["takeaway"]),
                "url": f"{SCHEDULE_URL}#{slug}" if slug else SCHEDULE_URL,
            }
        )

    for k in KEYNOTES:
        sessions.append(
            {
                "kind": "keynote",
                "room": "George V 1 & 2, Level 3",
                "duration": "60-Minute",
                "tracks": [],
                "description": "",
                "takeaways": "",
                "unconfirmed": True,
                "url": "https://www.blackhat.com/eu-26/features.html",
                **k,
            }
        )

    sessions.sort(key=lambda x: (x["start"], x["room"]))
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(
        json.dumps(
            {
                "event": "Black Hat Europe 2026 Briefings",
                "timezone": "Europe/London",
                "sessions": sessions,
            },
            ensure_ascii=False,
            indent=1,
        )
        + "\n",
        encoding="utf-8",
    )

    counts = {}
    for x in sessions:
        counts[x["kind"]] = counts.get(x["kind"], 0) + 1
    print(f"wrote {OUT.relative_to(ROOT)}: {len(sessions)} entries {counts}")


if __name__ == "__main__":
    main()
