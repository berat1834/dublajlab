from __future__ import annotations

from backend.services.voice_script import (
    assign_speaker_slots,
    expressive_text,
    parse_line,
    parse_script,
    strip_tags,
)


def test_parse_line_splits_speaker_from_text() -> None:
    line = parse_line("Sincap: Bugün bu kelebek benim!")
    assert line.speaker == "Sincap"
    assert line.body == "Bugün bu kelebek benim!"


def test_parse_line_keeps_plain_text_and_times_untouched() -> None:
    assert parse_line("Merhaba dünya").speaker is None
    assert parse_line("Saat 10:30 oldu").speaker is None
    long_prefix = parse_line("Bunu sana çok uzun zamandır söylemek istiyordum: seni seviyorum")
    assert long_prefix.speaker is None


def test_parse_script_drops_blank_lines() -> None:
    lines = parse_script("Sincap: Bugün bu kelebek benim!\n\nTavşan: Ne yapıyorsunuz siz?!\n")
    assert [line.speaker for line in lines] == ["Sincap", "Tavşan"]


def test_strong_punctuation_becomes_a_shout_and_single_bang_excited() -> None:
    assert expressive_text("Ne yapıyorsunuz siz?!") == "[shouting] Ne yapıyorsunuz siz?!"
    assert expressive_text("YETER ARTIK!") == "[shouting] YETER ARTIK!"
    assert expressive_text("Bugün bu kelebek benim!") == "[excited] Bugün bu kelebek benim!"
    assert expressive_text("Nasılsın?") == "Nasılsın?"


def test_turkish_tags_are_translated_and_user_tags_win() -> None:
    assert expressive_text("[bağırarak] Ne yapıyorsunuz?!") == "[shouting] Ne yapıyorsunuz?!"
    assert expressive_text("[Fısıldayarak] Sessiz ol.") == "[whispers] Sessiz ol."
    assert expressive_text("[sarcastic] Harika!") == "[sarcastic] Harika!"


def test_strip_tags_gives_subtitle_text() -> None:
    assert strip_tags("[bağırarak] Ne  yapıyorsunuz?!") == "Ne yapıyorsunuz?!"
    assert parse_line("Tavşan: [öfkeyle] Defol!").spoken_text == "Defol!"


def test_speaker_slots_are_stable_per_speaker() -> None:
    lines = parse_script("Sincap: A\nTavşan: B\nsincap: C\nAnlatıcı olmayan satır\nKelebek: D")
    assert assign_speaker_slots(lines) == [0, 1, 0, 0, 2]


def test_panic_tag_and_spaced_punctuation() -> None:
    assert expressive_text("[panikleyerek] Kızınızın arkadaşıyım.") == "[panicked] Kızınızın arkadaşıyım."
    assert expressive_text("Sen kimsin? !") == "[shouting] Sen kimsin? !"
    assert expressive_text("Sen kimsin? Söyle!") == "[excited] Sen kimsin? Söyle!"


def test_speaker_is_found_after_a_leading_tag() -> None:
    line = parse_line("[sinirli] Kayınpeder: Sen kimsin?!")
    assert (line.speaker, line.spoken_text) == ("Kayınpeder", "Sen kimsin?!")
    assert line.expressive_text == "[angry, loud and harsh voice] Sen kimsin?!"
    assert line.is_intense and not parse_line("Merhaba.").is_intense
    assert parse_line("[sinirli] Sen kimsin?").speaker is None


def test_counting_words_are_spoken_not_speakers() -> None:
    line = parse_line("Bir: Asla düşünme!")
    assert (line.speaker, line.spoken_text) == (None, "Bir: Asla düşünme!")
