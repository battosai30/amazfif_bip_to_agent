import struct
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "bipwatch"))
from zepp_opus import split_packets, to_ogg  # noqa: E402

PACKET = bytes([9 << 3]) + b"\x01" * 37  # SILK large bande, 20 ms, une trame


def record(packets):
    return b"".join(struct.pack(">II", len(p), 0xDEADBEEF) + p for p in packets)


def test_reads_the_watch_records():
    assert split_packets(record([PACKET] * 3)) == [PACKET] * 3


def test_drops_the_end_of_an_older_message():
    assert len(split_packets(record([PACKET] * 100), max_ms=1000)) == 50


def test_stops_at_a_truncated_record():
    assert len(split_packets(record([PACKET] * 3)[:-5])) == 2


def test_ogg_pages_are_complete_and_end_at_the_right_position():
    ogg = to_ogg(record([PACKET] * 500))
    pages = ogg.split(b"OggS")[1:]
    assert len(pages) == 2 + 3
    assert b"OpusHead" in pages[0] and b"OpusTags" in pages[1]
    assert pages[-1][1] == 4  # dernière page marquée comme telle
    assert struct.unpack_from("<q", pages[-1], 2)[0] == 500 * 960


def test_keeps_an_ogg_file_and_refuses_anything_else():
    assert to_ogg(b"OggS1234") == b"OggS1234"
    with pytest.raises(ValueError):
        to_ogg(b"RIFF" + b"\0" * 40)
