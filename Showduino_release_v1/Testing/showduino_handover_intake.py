#!/usr/bin/env python3
"""Verify and reassemble Muse's handover; create smaller transport chunks.
No files from the archive are extracted or executed. Originals are read-only.
Usage: python showduino_handover_intake.py "C:\\path\\to\\parts"
"""
import argparse
import hashlib
import json
import shutil
import sys
import zipfile
from pathlib import Path

PREFIX = 'SHOWDUINO_FULL_HANDOVER.zip'
EXPECTED = {
    'part01a': (273712894, '689900e0a29627fb1a427da4c2c9ad9c34902baf2fc633252b47fedc947d1e63'),
    'part01b': (273712894, 'fb77375ba5db7974b44bbffeddeab539823224c54ba918e59c11c018451dcc9d'),
    'part01c': (273712893, 'aafa309af57229f094a436be47d7604eea44583d1174d327bbc9d532e650c56d'),
    'part01d': (273712893, '2aa5f52c59d95b4f854b31a4d64a7e32ed1c6e73cec1e7a78a3724c287561497'),
}
BLOCK = 1024 * 1024
CHUNK_SIZE = 100 * BLOCK


def digest(path):
    """Read in small blocks to avoid loading the entire archive into RAM."""
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(BLOCK), b''):
            h.update(block)
    return h.hexdigest()


def intake(source, expected=EXPECTED, chunk_size=CHUNK_SIZE):
    """Validate original parts, join in order, inspect ZIP, and split for upload."""
    parts = []
    for suffix, (size, checksum) in sorted(expected.items()):
        path = source / f'{PREFIX}.{suffix}'
        if not path.is_file() or path.stat().st_size != size:
            raise ValueError(f'Missing part or incorrect size: {path.name}')
        print(f'Checking {path.name}', flush=True)
        if digest(path) != checksum:
            raise ValueError(f'SHA-256 mismatch: {path.name}')
        parts.append(path)
    total = sum(size for size, _ in expected.values())
    if shutil.disk_usage(source).free < 2 * total + 64 * BLOCK:
        raise OSError('At least two archive sizes of free disk space are needed.')
    output = source / 'Showduino_intake_output'
    output.mkdir(exist_ok=False)
    archive = output / PREFIX
    with archive.open('xb') as dest:
        for path in parts:
            print(f'Joining {path.name}', flush=True)
            with path.open('rb') as stream:
                shutil.copyfileobj(stream, dest, BLOCK)
    # Check the central directory and CRCs without extracting files or running code.
    with zipfile.ZipFile(archive) as z:
        entries = z.infolist()
        print(f'Checking ZIP CRCs ({len(entries)} entries)', flush=True)
        bad = z.testzip()
        if bad is not None:
            raise ValueError(f'ZIP CRC mismatch: {bad!r}')
        inventory = [{'path': x.filename, 'bytes': x.file_size, 'compressed_bytes': x.compress_size} for x in entries]
    (output / 'archive_inventory.json').write_text(json.dumps(inventory, indent=2, ensure_ascii=True), encoding='utf-8')
    transport = output / 'transport'
    transport.mkdir()
    chunks = []
    whole_hash = hashlib.sha256()
    with archive.open('rb') as stream:
        number = 1
        while True:
            data = stream.read(chunk_size)
            if not data:
                break
            name = f'{PREFIX}.chunk{number:03d}'
            (transport / name).write_bytes(data)
            whole_hash.update(data)
            chunks.append({'name': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
            print(f'Created {name}', flush=True)
            number += 1
    manifest = {'archive': PREFIX, 'bytes': archive.stat().st_size, 'sha256': whole_hash.hexdigest(), 'zip_crc_check': 'passed', 'chunks': chunks}
    (transport / 'transport_manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print(f'SUCCESS: {len(chunks)} chunks in {transport}', flush=True)
    print('Keep original parts unchanged. Review inventory for private paths before sharing.', flush=True)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', nargs='?', default='.', type=Path, help='Folder containing the four original parts')
    args = parser.parse_args()
    try:
        intake(args.source.resolve())
    except (OSError, ValueError, RuntimeError, NotImplementedError, zipfile.BadZipFile) as exc:
        print(f'FAILED: {exc}', file=sys.stderr)
        print('Original files remain untouched. A partial output folder may exist.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
