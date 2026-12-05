"""Small MP4 box reader used to describe the live fMP4 stream to MSE.

Only the boxes needed for codec discovery are walked.  Keeping this local (and
small) avoids launching a second ffprobe against a live, one-shot Blink stream.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterator


@dataclass(frozen=True)
class Box:
    kind: bytes
    start: int
    payload_start: int
    end: int


def boxes(data: bytes, start: int = 0, end: int | None = None) -> Iterator[Box]:
    """Yield complete ISO-BMFF boxes between *start* and *end*.

    Iteration stops at the first incomplete box.  That is intentional: the
    caller feeds this a growing pipe buffer and asks again when more bytes have
    arrived.
    """

    if end is None:
        end = len(data)
    pos = start
    while pos + 8 <= end:
        size = int.from_bytes(data[pos : pos + 4], "big")
        kind = data[pos + 4 : pos + 8]
        header = 8
        if size == 1:
            if pos + 16 > end:
                return
            size = int.from_bytes(data[pos + 8 : pos + 16], "big")
            header = 16
        elif size == 0:
            size = end - pos
        if size < header or pos + size > end:
            return
        yield Box(kind, pos, pos + header, pos + size)
        pos += size


def moov_end(data: bytes) -> int | None:
    """Return the byte offset just past a complete ``moov`` box, if present."""

    for box in boxes(data):
        if box.kind == b"moov":
            return box.end
    return None


_NON_SYNC = 0x00010000  # sample_is_non_sync_sample


def track_defaults(init: bytes) -> tuple[int | None, dict[int, int]]:
    """Return (video track_ID, {track_ID: trex default_sample_flags})."""

    end = moov_end(init)
    if end is None:
        return None, {}
    video = None
    defaults: dict[int, int] = {}
    moov = next(b for b in boxes(init, 0, end) if b.kind == b"moov")
    for box in boxes(init, moov.payload_start, moov.end):
        if box.kind == b"trak":
            tkhd = _first(init, box.payload_start, box.end, b"tkhd")
            hdlr = _first(init, box.payload_start, box.end, b"hdlr")
            if tkhd is None or hdlr is None:
                continue
            version = init[tkhd.payload_start]
            at = tkhd.payload_start + (20 if version == 1 else 12)
            track_id = int.from_bytes(init[at : at + 4], "big")
            handler = init[hdlr.payload_start + 8 : hdlr.payload_start + 12]
            if handler == b"vide" and video is None:
                video = track_id
        elif box.kind == b"mvex":
            for trex in boxes(init, box.payload_start, box.end):
                if trex.kind == b"trex" and trex.end - trex.payload_start >= 24:
                    p = trex.payload_start
                    track_id = int.from_bytes(init[p + 4 : p + 8], "big")
                    defaults[track_id] = int.from_bytes(init[p + 20 : p + 24], "big")
    return video, defaults


def starts_with_sync_sample(
    moof: bytes, video_track: int | None, defaults: dict[int, int]
) -> bool:
    """True when the moof's video track begins with a keyframe."""

    for traf in boxes(moof, 8):
        if traf.kind != b"traf":
            continue
        track_id = None
        flags = None
        for box in boxes(moof, traf.payload_start, traf.end):
            p = box.payload_start
            box_flags = int.from_bytes(moof[p + 1 : p + 4], "big")
            if box.kind == b"tfhd":
                track_id = int.from_bytes(moof[p + 4 : p + 8], "big")
                if track_id != video_track:
                    break
                flags = defaults.get(track_id, 0)
                at = p + 8
                for bit, size in ((0x1, 8), (0x2, 4), (0x8, 4), (0x10, 4)):
                    if box_flags & bit:
                        at += size
                if box_flags & 0x20:
                    flags = int.from_bytes(moof[at : at + 4], "big")
            elif box.kind == b"trun" and track_id == video_track:
                count = int.from_bytes(moof[p + 4 : p + 8], "big")
                if not count:
                    return False
                at = p + 8 + (4 if box_flags & 0x1 else 0)
                if box_flags & 0x4:
                    flags = int.from_bytes(moof[at : at + 4], "big")
                elif box_flags & 0x400:
                    at += (4 if box_flags & 0x100 else 0) + (4 if box_flags & 0x200 else 0)
                    flags = int.from_bytes(moof[at : at + 4], "big")
                return flags is not None and not flags & _NON_SYNC
    return False


class FragmentSplitter:
    """Cut an fMP4 byte stream into whole ``moof``+``mdat`` fragments.

    ``feed`` takes arbitrary pipe chunks and returns complete fragments as
    ``(bytes, is_keyframe)``. Sending whole fragments lets the bridge keep the
    current GOP, so a viewer who joins late can start on its keyframe.
    """

    def __init__(self, init: bytes) -> None:
        self._video, self._defaults = track_defaults(init)
        self._buffer = bytearray()
        self._pending = bytearray()
        self._key = False

    def feed(self, chunk: bytes) -> list[tuple[bytes, bool]]:
        self._buffer += chunk
        out: list[tuple[bytes, bool]] = []
        consumed = 0
        for box in boxes(self._buffer):
            raw = bytes(self._buffer[box.start : box.end])
            consumed = box.end
            if box.kind == b"moof":
                if self._pending:
                    out.append((bytes(self._pending), self._key))
                self._pending = bytearray(raw)
                self._key = starts_with_sync_sample(raw, self._video, self._defaults)
            else:
                self._pending += raw
                if box.kind == b"mdat":
                    out.append((bytes(self._pending), self._key))
                    self._pending = bytearray()
                    self._key = False
        del self._buffer[:consumed]
        return out


_CONTAINERS = {
    b"moov": 0,
    b"trak": 0,
    b"mdia": 0,
    b"minf": 0,
    b"stbl": 0,
    b"stsd": 8,  # version/flags + entry_count
    b"avc1": 78,  # visual sample entry fields
    b"mp4a": 28,  # audio sample entry version 0 (adjusted for version 1)
    b"wave": 0,
}


def _walk(data: bytes, start: int, end: int, depth: int = 0) -> Iterator[Box]:
    if depth > 8:
        return
    for box in boxes(data, start, end):
        yield box
        skip = _CONTAINERS.get(box.kind)
        if skip is None:
            continue
        if box.kind == b"mp4a":
            # SampleEntry version lives at payload + 8. Version 1 entries add
            # 16 bytes of extra fields before the child boxes.
            if box.payload_start + 10 <= box.end:
                version = int.from_bytes(
                    data[box.payload_start + 8 : box.payload_start + 10], "big"
                )
                skip = 44 if version == 1 else 28
        child_start = box.payload_start + skip
        if child_start < box.end:
            yield from _walk(data, child_start, box.end, depth + 1)


def _first(data: bytes, start: int, end: int, kind: bytes) -> Box | None:
    for box in _walk(data, start, end):
        if box.kind == kind:
            return box
    return None


def _descriptor(data: bytes, offset: int) -> tuple[int, bytes]:
    if offset >= len(data):
        raise ValueError("missing descriptor")
    tag = data[offset]
    offset += 1
    size = 0
    for _ in range(4):
        if offset >= len(data):
            raise ValueError("truncated descriptor size")
        value = data[offset]
        offset += 1
        size = (size << 7) | (value & 0x7F)
        if not value & 0x80:
            break
    else:
        raise ValueError("invalid descriptor size")
    if offset + size > len(data):
        raise ValueError("truncated descriptor")
    return tag, data[offset : offset + size]


def _aac_object_type(esds_payload: bytes) -> int | None:
    try:
        tag, es = _descriptor(esds_payload, 4)  # skip FullBox version/flags
        if tag != 3 or len(es) < 3:
            return None
        offset = 3
        flags = es[2]
        if flags & 0x80:
            offset += 2
        if flags & 0x40:
            if offset >= len(es):
                return None
            offset += 1 + es[offset]
        if flags & 0x20:
            offset += 2
        tag, decoder = _descriptor(es, offset)
        if tag != 4 or len(decoder) < 13:
            return None
        tag, config = _descriptor(decoder, 13)
        if tag != 5 or len(config) < 2 or decoder[0] != 0x40:
            return None
        audio_type = config[0] >> 3
        if audio_type == 31:
            audio_type = 32 + ((config[0] & 7) << 3) + (config[1] >> 5)
        return audio_type or None
    except (IndexError, ValueError):
        return None


def describe_init(data: bytes) -> dict[str, object] | None:
    """Describe the codecs in a complete fMP4 initialization segment.

    Returns ``None`` while the ``moov`` box is still incomplete.  A missing
    audio track is normal (the camera may not expose one, or ``-an`` was used).
    """

    end = moov_end(data)
    if end is None:
        return None

    video_codec = None
    audio_codec = None

    avcc = _first(data, 0, end, b"avcC")
    if avcc is not None and avcc.payload_start + 4 <= avcc.end:
        payload = data[avcc.payload_start : avcc.end]
        video_codec = "avc1.%02X%02X%02X" % (payload[1], payload[2], payload[3])

    esds = _first(data, 0, end, b"esds")
    if esds is not None:
        aot = _aac_object_type(data[esds.payload_start : esds.end])
        if aot is not None:
            audio_codec = f"mp4a.40.{aot}"
        else:
            # Blink sends AAC-LC.  The esds parser can fail on unusual encoders
            # while the track is still perfectly playable as LC.
            audio_codec = "mp4a.40.2"

    if video_codec is None:
        return None
    return {
        "video_codec": video_codec,
        "audio_codec": audio_codec,
        "moov_end": end,
    }
