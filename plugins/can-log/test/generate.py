"""Regenerate with python-can 4.6.1 and cantools 45.3.1."""
import json
from pathlib import Path

import can
import cantools
from can.io import blf

folder = Path(__file__).parent
db = cantools.database.load_file(folder / "sample.dbc")
path = folder / "sample.blf"
with can.BLFWriter(path, max_container_size=127) as writer:
    def send(t, mid, payload=bytes(8), extended=False, **options):
        writer(can.Message(timestamp=1700000000 + t, arbitration_id=mid,
                           data=payload, is_extended_id=extended, **options))

    # BLFWriter emits type 100. Pack type 101 with a trailing extension.
    def wide(t, valid, flags, data):
        header = blf.CAN_FD_MSG_64_STRUCT.pack(
            1, 15, valid, 0, 0x9fffffff, 0, flags, 0, 0, 0, 0, 0, 0, 72+len(data), 0)
        writer._add_object(101, header + data + bytes(8), 1700000000+t)

    for i in range(16):
        send(i, 100, db.encode_message(100, dict(Wave=i-8, Level=6-i, Ratio=i+0.5)))
        send(i+0.25, 101, db.encode_message(101, dict(Wave=i/4-1.25)))
    send(16, 100, bytes(range(8, 16)), extended=True)
    for i in range(8):
        send(17+i, 104, db.encode_message("Fast", dict(Current=i-4, Voltage=3.5-i)), is_fd=True)
        payload = db.encode_message("Wide", dict(Torque=4-i, Speed=i-3.25))
        wide(17.25+i, 64, 0x7000, payload)
    wide(24.5, 64, 0x1010, payload)
    wide(24.75, 56, 0x1000, payload)
    send(25, 104, bytes(12), is_fd=True)
    send(26, 104, is_fd=True, is_remote_frame=True)
    send(18, 102)
    send(19, 103)
    send(20, 100, is_error_frame=True)
    send(21, 100, is_remote_frame=True)
    send(22, 100, bytes(4))
    send(15, 100)
    send(14, 100)

expected = {}
with can.BLFReader(path) as reader:
    for frame in reader:
        if frame.is_error_frame or frame.is_remote_frame or frame.arbitration_id in (102, 103):
            continue
        message = db.get_message_by_frame_id(frame.arbitration_id, force_extended_id=frame.is_extended_id)
        if len(frame.data) < message.length:
            continue
        rows = expected.setdefault(message.name, [])
        time = frame.timestamp - reader.start_timestamp
        if rows and time <= rows[-1][0]:
            continue
        values = message.decode(frame.data, decode_choices=False)
        rows.append([time, *[values[s.name] for s in message.signals]])
(folder / "expected.json").write_text(json.dumps(expected, indent=2) + "\n", encoding="utf8")
