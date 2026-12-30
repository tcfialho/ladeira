#!/usr/bin/env python3
"""Observe candidatas e capturas locais; não infere agentes nem julgamentos."""
import argparse
import ctypes
import datetime as dt
import json
import os
from pathlib import Path
import select
import shutil
import struct
import tempfile
import time
from urllib.parse import quote

IN_MODIFY = 0x00000002
IN_ATTRIB = 0x00000004
IN_CLOSE_WRITE = 0x00000008
IN_MOVED_FROM = 0x00000040
IN_MOVED_TO = 0x00000080
IN_CREATE = 0x00000100
IN_DELETE = 0x00000200
IN_DELETE_SELF = 0x00000400
IN_MOVE_SELF = 0x00000800
IN_Q_OVERFLOW = 0x00004000
IN_IGNORED = 0x00008000
IN_ISDIR = 0x40000000
WATCH_MASK = (IN_MODIFY | IN_ATTRIB | IN_CLOSE_WRITE | IN_MOVED_FROM | IN_MOVED_TO |
              IN_CREATE | IN_DELETE | IN_DELETE_SELF | IN_MOVE_SELF)
IMAGE_EXTENSIONS = {'.png', '.jpg', '.jpeg', '.webp'}
IGNORE_DIRS = {'.git', 'node_modules', '__pycache__'}
EVENT_FORMAT = struct.Struct('iIII')
LIBC = ctypes.CDLL(None, use_errno=True)
LIBC.inotify_init1.argtypes = [ctypes.c_int]
LIBC.inotify_init1.restype = ctypes.c_int
LIBC.inotify_add_watch.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_uint32]
LIBC.inotify_add_watch.restype = ctypes.c_int


def timestamp(value=None):
    return dt.datetime.fromtimestamp(value, dt.timezone.utc).isoformat(timespec='seconds') if value is not None else dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')


def files_under(folder):
    if not folder.is_dir() or folder.is_symlink():
        return
    for current, directories, filenames in os.walk(folder, followlinks=False):
        directories[:] = [name for name in directories if name not in IGNORE_DIRS and not (Path(current) / name).is_symlink()]
        for filename in filenames:
            path = Path(current) / filename
            if not path.is_symlink() and path.is_file():
                yield path


def snapshot(root):
    candidates, images = [], []
    folder = root / 'candidates'
    if folder.is_dir():
        for candidate in sorted(folder.iterdir(), key=lambda p: p.name.casefold()):
            if not candidate.is_dir() or candidate.is_symlink():
                continue
            latest = candidate.stat().st_mtime_ns
            for entry in files_under(candidate):
                try:
                    latest = max(latest, entry.stat().st_mtime_ns)
                except FileNotFoundError:
                    continue
            candidates.append({'name': candidate.name, 'path': '../candidates/' + quote(candidate.name, safe='') + '/',
                               'updated_at': timestamp(latest / 1_000_000_000), 'mtime_ns': latest})
    folder = root / 'comparacoes'
    for entry in files_under(folder):
        if entry.suffix.lower() not in IMAGE_EXTENSIONS:
            continue
        try:
            mtime = entry.stat().st_mtime_ns
        except FileNotFoundError:
            continue
        relative = entry.relative_to(root).as_posix()
        images.append({'src': '../' + quote(relative, safe='/'), 'title': entry.name,
                       'updated_at': timestamp(mtime / 1_000_000_000), 'mtime_ns': mtime})
    images.sort(key=lambda item: (-item['mtime_ns'], item['src']))
    return {'candidates': candidates, 'images': images[:120]}


def existing_state(path):
    try:
        state = json.loads(path.read_text(encoding='utf-8'))
        return state if isinstance(state, dict) else {}
    except (OSError, ValueError):
        return {}


def publish(root, state):
    output = root / 'live.json'
    # Os snapshots anteriores ficam separados e não são sobrescritos.
    if output.exists():
        backup_dir = root / '.temp' / 'live-backups'
        backup_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(output, backup_dir / f'live-{time.time_ns()}.json')
    fd, temp = tempfile.mkstemp(prefix='.live-', suffix='.json', dir=root)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            json.dump(state, handle, ensure_ascii=False, indent=2)
            handle.write('\n')
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, output)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def update(root, events, previous):
    current = snapshot(root)
    previous_snapshot = {key: previous.get(key, []) for key in ('candidates', 'images')}
    if current == previous_snapshot and not events and 'updated_at' in previous:
        return previous
    history = previous.get('events', [])
    if not isinstance(history, list):
        history = []
    state = {'updated_at': timestamp(), **current, 'events': (events + history)[:80]}
    publish(root, state)
    return state


def add_tree(fd, root, mapping):
    # Adicionar novamente um diretório já observado não duplica o watch do inotify.
    for base in (root / 'candidates', root / 'comparacoes'):
        if not base.is_dir() or base.is_symlink():
            continue
        for current, directories, _ in os.walk(base, followlinks=False):
            directories[:] = [name for name in directories if name not in IGNORE_DIRS and not (Path(current) / name).is_symlink()]
            wd = LIBC.inotify_add_watch(fd, os.fsencode(current), WATCH_MASK)
            if wd < 0:
                raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()), current)
            mapping[wd] = Path(current)


def monitor(root):
    fd = LIBC.inotify_init1(os.O_NONBLOCK | os.O_CLOEXEC)
    if fd < 0:
        raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))
    watches = {}
    try:
        # Observa também a raiz para o caso de candidates/ ou comparacoes/ nascerem depois.
        wd = LIBC.inotify_add_watch(fd, os.fsencode(root), WATCH_MASK)
        if wd < 0:
            raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()), str(root))
        watches[wd] = root
        add_tree(fd, root, watches)
        previous = update(root, [], existing_state(root / 'live.json'))
        while True:
            select.select([fd], [], [])
            events, needs_tree = [], False
            # Agrupa eventos que chegam na mesma janela sem varredura periódica.
            while True:
                try:
                    data = os.read(fd, 256 * 1024)
                except BlockingIOError:
                    break
                offset = 0
                while offset + EVENT_FORMAT.size <= len(data):
                    watch, mask, _, name_len = EVENT_FORMAT.unpack_from(data, offset)
                    offset += EVENT_FORMAT.size
                    raw_name = data[offset:offset + name_len].split(b'\0', 1)[0]
                    offset += name_len
                    base = watches.get(watch)
                    if mask & IN_Q_OVERFLOW:
                        needs_tree = True
                        events.append({'path': '', 'kind': 'overflow', 'at': timestamp()})
                        continue
                    if base is None:
                        continue
                    name = os.fsdecode(raw_name)
                    path = base / name if name else base
                    try:
                        relative = path.relative_to(root).as_posix()
                    except ValueError:
                        continue
                    if not (relative == 'candidates' or relative.startswith('candidates/') or
                            relative == 'comparacoes' or relative.startswith('comparacoes/')):
                        continue
                    if mask & (IN_CREATE | IN_MOVED_TO | IN_DELETE | IN_MOVED_FROM | IN_DELETE_SELF | IN_MOVE_SELF):
                        needs_tree = True
                    if mask & IN_IGNORED:
                        watches.pop(watch, None)
                        continue
                    if mask & (IN_CLOSE_WRITE | IN_MOVED_TO | IN_CREATE | IN_DELETE | IN_MOVED_FROM | IN_DELETE_SELF | IN_MOVE_SELF):
                        kind = 'removido' if mask & (IN_DELETE | IN_MOVED_FROM | IN_DELETE_SELF | IN_MOVE_SELF) else 'alterado'
                        events.append({'path': relative, 'kind': kind, 'at': timestamp()})
            if needs_tree:
                add_tree(fd, root, watches)
            if events:
                unique = list({(item['path'], item['kind']): item for item in events}.values())
                previous = update(root, list(reversed(unique))[:80], previous)
    finally:
        os.close(fd)


def main():
    parser = argparse.ArgumentParser(description='Monitora arquivos locais de candidatas e comparações; não infere atividade de agentes.')
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent, help='Pasta do projeto local')
    parser.add_argument('--once', action='store_true', help='Publica um snapshot e termina')
    args = parser.parse_args()
    root = args.root.resolve(strict=True)
    if not root.is_dir():
        parser.error('--root deve apontar para uma pasta')
    if args.once:
        update(root, [], existing_state(root / 'live.json'))
    else:
        try:
            monitor(root)
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
