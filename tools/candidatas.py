#!/usr/bin/env python3
"""Gestão local de cópias isoladas e pareceres; não integra alterações."""
import argparse
import datetime
import json
import os
from pathlib import Path
import re
import shutil
import sys
import uuid

DEFAULT_ROOT = Path(__file__).resolve().parent.parent
NAME_PATTERN = re.compile(r'[a-z0-9]+(?:[-_][a-z0-9]+)*\Z')
MANIFEST = '.candidata.json'
VERDICTS = ('melhor', 'pior', 'REVIEW_REQUIRED')


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def candidate_path(root, name):
    if not NAME_PATTERN.fullmatch(name):
        raise ValueError('Nome inválido: use letras minúsculas, números, hífen ou sublinhado.')
    base = root / 'candidates'
    if base.is_symlink():
        raise ValueError('A pasta candidates não pode ser um link simbólico.')
    path = base / name
    if path.is_symlink():
        raise ValueError('A candidata não pode ser um link simbólico.')
    return path


def load_manifest(path):
    manifest_path = path / MANIFEST
    if manifest_path.is_symlink():
        raise ValueError('O manifesto não pode ser um link simbólico.')
    with manifest_path.open(encoding='utf-8') as handle:
        data = json.load(handle)
    if data.get('name') != path.name or not isinstance(data.get('reviews'), list):
        raise ValueError('Manifesto inválido ou incompatível com a candidata.')
    return data


def save_new(path, data):
    with (path / MANIFEST).open('x', encoding='utf-8') as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.write('\n')


def create(root, name):
    path = candidate_path(root, name)
    source = root / 'game'
    if not source.is_dir():
        raise ValueError(f'Jogo base não encontrado: {source}')
    path.parent.mkdir(parents=True, exist_ok=True)
    # copytree refuses an existing target and never overwrites an earlier candidate.
    shutil.copytree(source, path, symlinks=True)
    save_new(path, {'name': name, 'created_at': now(), 'base': 'game',
                    'status': 'aguardando parecer', 'reviews': []})
    print(f'Candidata criada: {path}')


def review(root, name, verdict, feedback, judge):
    path = candidate_path(root, name)
    lock = path / '.candidata.lock'
    fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(fd)
    try:
        data = load_manifest(path)
        data['reviews'].append({'verdict': verdict, 'feedback': feedback,
                                'judge': judge, 'at': now()})
        data['status'] = verdict
        target = path / MANIFEST
        suffix = uuid.uuid4().hex
        backup = path / f'{MANIFEST}.{suffix}.bak'
        temporary = path / f'{MANIFEST}.{suffix}.tmp'
        shutil.copy2(target, backup)
        try:
            with temporary.open('x', encoding='utf-8') as handle:
                json.dump(data, handle, ensure_ascii=False, indent=2)
                handle.write('\n')
            os.replace(temporary, target)
        finally:
            if temporary.exists():
                temporary.unlink()
        print(f'Parecer registrado em {target}; backup em {backup.name}.')
    finally:
        lock.unlink()


def status(root, name):
    base = root / 'candidates'
    if name:
        paths = [candidate_path(root, name)]
    elif base.is_dir():
        paths = sorted(p for p in base.iterdir() if p.is_dir() and not p.is_symlink())
    else:
        paths = []
    for path in paths:
        try:
            data = load_manifest(path)
            print(f"{path.name}: {data['status']} ({len(data['reviews'])} parecer(es))")
        except (OSError, ValueError, json.JSONDecodeError):
            print(f'{path.name}: sem manifesto válido')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=DEFAULT_ROOT, help='Pasta com game/ e candidates/; padrão: projeto local')
    sub = parser.add_subparsers(dest='command', required=True)
    new = sub.add_parser('criar', help='Copiar a versão jogável para uma candidata nova')
    new.add_argument('nome')
    show = sub.add_parser('status', help='Listar estado das candidatas')
    show.add_argument('nome', nargs='?')
    verdict = sub.add_parser('parecer', help='Registrar parecer sem integrar a candidata')
    verdict.add_argument('nome')
    verdict.add_argument('resultado', choices=VERDICTS)
    verdict.add_argument('--juiz', required=True)
    verdict.add_argument('--feedback', required=True)
    args = parser.parse_args()
    root = args.root.expanduser().resolve()
    try:
        if args.command == 'criar':
            create(root, args.nome)
        elif args.command == 'status':
            status(root, args.nome)
        else:
            review(root, args.nome, args.resultado, args.feedback, args.juiz)
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f'Erro: {error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
