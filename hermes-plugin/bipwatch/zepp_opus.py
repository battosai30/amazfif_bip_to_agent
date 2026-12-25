"""Remet l'Opus enregistré par une montre Zepp OS dans un conteneur Ogg lisible partout.

La montre n'écrit pas un fichier Ogg : chaque paquet Opus est précédé de 8 octets,
[taille, uint32 gros-boutiste][état final du codeur, uint32]. 16 kHz, mono.
"""

import struct

_MAX_PACKET = 1275 * 3 + 7
_RATE = 48000  # les positions Ogg Opus sont toujours comptées à 48 kHz
_PRE_SKIP = 312


def _crc_table() -> tuple[int, ...]:
    table = []
    for i in range(256):
        r = i << 24
        for _ in range(8):
            r = ((r << 1) ^ 0x04C11DB7) if r & 0x80000000 else r << 1
        table.append(r & 0xFFFFFFFF)
    return tuple(table)


_CRC = _crc_table()


def _crc(data: bytes) -> int:
    r = 0
    for b in data:
        r = ((r << 8) & 0xFFFFFFFF) ^ _CRC[(r >> 24) ^ b]
    return r


def packet_samples(packet: bytes) -> int:
    """Durée d'un paquet Opus en échantillons à 48 kHz (RFC 6716, section 3.1)."""
    config, code = packet[0] >> 3, packet[0] & 3
    if config < 12:
        frame = (480, 960, 1920, 2880)[config & 3]
    elif config < 16:
        frame = (480, 960)[config & 1]
    else:
        frame = (120, 240, 480, 960)[config & 3]
    if code == 3:
        return frame * (packet[1] & 63) if len(packet) > 1 else 0
    return frame * (1 if code == 0 else 2)


def split_packets(data: bytes, max_ms: int = 0) -> list[bytes]:
    """Paquets de l'enregistrement. S'arrête au premier enregistrement incohérent, ou après `max_ms` :
    l'enregistreur de la montre peut laisser la fin d'un ancien message derrière le nouveau."""
    packets, pos, samples = [], 0, 0
    limit = max_ms * _RATE // 1000
    while pos + 8 < len(data):
        size = struct.unpack_from(">I", data, pos)[0]
        packet = data[pos + 8 : pos + 8 + size]
        if not 0 < size <= _MAX_PACKET or len(packet) != size:
            break
        duration = packet_samples(packet)
        if not duration or (limit and samples + duration > limit):
            break
        packets.append(packet)
        samples += duration
        pos += 8 + size
    return packets


def _page(payload: bytes, lacing: bytes, granule: int, sequence: int, flags: int) -> bytes:
    head = struct.pack("<4sBBqIII", b"OggS", 0, flags, granule, 0x42495057, sequence, 0)
    page = bytearray(head + bytes([len(lacing)]) + lacing + payload)
    struct.pack_into("<I", page, 22, _crc(bytes(page)))
    return bytes(page)


def _lacing(size: int) -> bytes:
    return b"\xff" * (size // 255) + bytes([size % 255])


def to_ogg(data: bytes, max_ms: int = 0) -> bytes:
    """Fichier Ogg Opus. Un fichier déjà en Ogg est rendu tel quel. `ValueError` si rien n'est lisible."""
    if data[:4] == b"OggS":
        return data
    packets = split_packets(data, max_ms)
    if not packets:
        raise ValueError(f"Opus non reconnu, début : {data[:16].hex()}")
    head = struct.pack("<8sBBHIhB", b"OpusHead", 1, 1, _PRE_SKIP, 16000, 0, 0)
    vendor = b"bipwatch"
    tags = b"OpusTags" + struct.pack("<I", len(vendor)) + vendor + struct.pack("<I", 0)
    out = [_page(head, _lacing(len(head)), 0, 0, 2), _page(tags, _lacing(len(tags)), 0, 1, 0)]
    granule, sequence = 0, 2
    body, laces = bytearray(), bytearray()
    for index, packet in enumerate(packets):
        body += packet
        laces += _lacing(len(packet))
        granule += packet_samples(packet)
        last = index == len(packets) - 1
        # Une page porte au plus 255 segments, et un paquet en prend au plus 16 ici.
        if last or len(laces) > 230:
            out.append(_page(bytes(body), bytes(laces), granule, sequence, 4 if last else 0))
            sequence += 1
            body, laces = bytearray(), bytearray()
    return b"".join(out)
