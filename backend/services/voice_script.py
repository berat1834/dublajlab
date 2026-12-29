"""Turn a dubbing script into per-line speech requests.

Users write lines such as ``Sincap: Bugün bu kelebek benim!`` or
``Tavşan: [bağırarak] Ne yapıyorsunuz siz?!``. This module splits the speaker
from the text, gives every speaker a stable voice slot, converts Turkish
emotion tags and strong punctuation into ElevenLabs v3 audio tags, and
produces the plain text used for subtitles and for providers without tags.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# "Ad: metin". Up to three words and 24 characters before the colon, so a
# normal sentence such as "Bak: bu iş böyle olmaz" with a long prefix is not
# mistaken for a speaker. Digits are not allowed in the name (e.g. "10:30").
_SPEAKER_RE = re.compile(r"^\s*([^\W\d_][^\W\d_'’.-]*(?:[ '’.-][^\W\d_]+){0,2})\s*:\s*(.+?)\s*$", re.DOTALL)
_MAX_SPEAKER_CHARS = 24
# "[sinirli] Kayınpeder: Sen kimsin?" - the tag may also come before the name.
_LEADING_TAGS_RE = re.compile(r"^\s*((?:\[[^\[\]]{1,40}\]\s*)+)(.*)$", re.DOTALL)
# "Bir: Asla düşünme!" counts, it does not name a speaker.
_NUMBER_WORDS = frozenset({"bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on"})
_TAG_RE = re.compile(r"\[([^\[\]]{1,40})\]")

# A bare "angry" often sounds only slightly annoyed; saying how the voice sounds is clearer.
ANGRY_TAG = "angry, loud and harsh voice"

# Turkish tag (lower-case, without the brackets) -> ElevenLabs v3 audio tag.
TURKISH_TAGS: dict[str, str] = {
    "bağırarak": "shouting",
    "bağır": "shouting",
    "bağırır": "shouting",
    "fısıldayarak": "whispers",
    "fısılda": "whispers",
    "fısıltıyla": "whispers",
    "gülerek": "laughs",
    "güler": "laughs",
    "kahkaha": "laughs",
    "ağlayarak": "crying",
    "ağlar": "crying",
    "öfkeyle": ANGRY_TAG,
    "öfkeli": ANGRY_TAG,
    "sinirli": ANGRY_TAG,
    "sinirle": ANGRY_TAG,
    "kızgın": ANGRY_TAG,
    "heyecanla": "excited",
    "heyecanlı": "excited",
    "alaycı": "sarcastic",
    "alaycı bir şekilde": "sarcastic",
    "korkarak": "scared",
    "korkmuş": "scared",
    "şaşkın": "surprised",
    "şaşırarak": "surprised",
    "iç çekerek": "sighs",
    "üzgün": "sad",
    "zorlanarak": "strained, struggling voice",
    "panikleyerek": "panicked",
    "panikle": "panicked",
    "panik içinde": "panicked",
    "telaşla": "panicked",
}


@dataclass(frozen=True)
class ScriptLine:
    speaker: str | None
    """Speaker name as written, or None when the line has no "Ad:" prefix."""
    body: str
    """Line text without the speaker prefix, tags kept."""

    @property
    def spoken_text(self) -> str:
        """Text without audio tags: for subtitles and providers without tag support."""
        return strip_tags(self.body)

    @property
    def is_intense(self) -> bool:
        """The line is angry or shouted, so the voice may vary more than usual."""
        text = self.expressive_text
        return f"[{ANGRY_TAG}]" in text or "[angry]" in text or "[shouting]" in text

    @property
    def expressive_text(self) -> str:
        """Text for ElevenLabs v3, with Turkish tags translated and emphasis added."""
        return expressive_text(self.body)


def _turkish_lower(value: str) -> str:
    return value.replace("I", "ı").replace("İ", "i").lower()


def parse_line(text: str) -> ScriptLine:
    leading = _LEADING_TAGS_RE.match(text)
    tags, rest = (leading.group(1).strip() + " ", leading.group(2)) if leading else ("", text)
    match = _SPEAKER_RE.match(rest)
    if match and len(match.group(1)) <= _MAX_SPEAKER_CHARS:
        speaker, body = match.group(1).strip(), tags + match.group(2).strip()
        if _turkish_lower(speaker) not in _NUMBER_WORDS:
            return ScriptLine(speaker=speaker, body=body)
    return ScriptLine(speaker=None, body=text.strip())


def parse_script(text: str) -> list[ScriptLine]:
    """Split free text into lines; blank lines are dropped."""
    return [parse_line(line) for line in text.splitlines() if line.strip()]


def strip_tags(text: str) -> str:
    return re.sub(r"\s{2,}", " ", _TAG_RE.sub("", text)).strip()


def _translate_tag(match: re.Match[str]) -> str:
    raw = match.group(1).strip()
    translated = TURKISH_TAGS.get(_turkish_lower(raw))
    return f"[{translated or raw}]"


def expressive_text(body: str) -> str:
    """Translate Turkish tags and add one for strong punctuation when none is given.

    ``?!``, ``!!`` or a mostly upper-case line becomes ``[shouting]``; a single
    ``!`` becomes ``[excited]``. Lines that already carry a tag are left as the
    user wrote them.
    """

    text = _TAG_RE.sub(_translate_tag, body.strip())
    if _TAG_RE.search(text):
        return text
    plain = strip_tags(text)
    letters = [char for char in plain if char.isalpha()]
    mostly_upper = len(letters) >= 4 and sum(char.isupper() for char in letters) / len(letters) > 0.7
    # "? !" is a common way to type "?!".
    plain = re.sub(r"([?!])\s+(?=[?!])", r"\1", plain)
    if "?!" in plain or "!?" in plain or "!!" in plain or (mostly_upper and plain.endswith("!")):
        return f"[shouting] {text}"
    if plain.endswith("!"):
        return f"[excited] {text}"
    return text


_FEMALE_WORDS = frozenset({
    "kadın", "kız", "anne", "annesi", "teyze", "hala", "yenge", "abla", "nine", "babaanne", "anneanne",
    "büyükanne", "gelin", "kaynana", "kayınvalide", "hanım", "kraliçe", "prenses", "celia",
    "ayşe", "fatma", "zeynep", "elif", "merve", "selin", "ece",
})
_MALE_WORDS = frozenset({
    "adam", "erkek", "baba", "babası", "dede", "amca", "dayı", "enişte", "abi", "ağabey", "kayınpeder",
    "damat", "bey", "kral", "prens",
    # Names used in the ready-made scenes.
    "thom", "can", "ali", "emre", "kaan", "mert", "mehmet", "ahmet", "mustafa",
})


def speaker_gender(speaker: str | None) -> str | None:
    """"female"/"male" when the name says so ("Kadın Temsilci", "Damat"), otherwise None."""

    words = set(re.split(r"[^\w]+", _turkish_lower(speaker or "")))
    if words & _FEMALE_WORDS:
        return "female"
    if words & _MALE_WORDS:
        return "male"
    return None


def assign_speaker_slots(lines: list[ScriptLine]) -> list[int]:
    """Return a voice slot per line: 0 for the first speaker (and unnamed lines), 1, 2, ... for the next ones."""

    slots: dict[str, int] = {}
    result: list[int] = []
    for line in lines:
        if line.speaker is None:
            result.append(0)
            continue
        key = _turkish_lower(line.speaker)
        if key not in slots:
            slots[key] = len(slots)
        result.append(slots[key])
    return result
