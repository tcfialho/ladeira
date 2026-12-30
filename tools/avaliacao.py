#!/usr/bin/env python3
"""Registra pareceres locais explícitos sem modificar ou promover candidatas."""
import argparse
from datetime import datetime, timezone
import fcntl
import json
import math
import os
from pathlib import Path
import tempfile

FORMATO = 'ladeira.avaliacoes.v1'
RESULTADOS = ('APROVADO', 'REPROVADO', 'REVIEW_REQUIRED')


def texto(valor):
    if not valor.strip():
        raise argparse.ArgumentTypeError('Informe um texto não vazio.')
    return valor.strip()


def caminho_local(caminho):
    caminho = caminho.absolute()
    if '..' in caminho.parts or any(p.is_symlink() for p in (caminho, *caminho.parents)):
        raise ValueError('Use caminhos diretos, sem links simbólicos ou "..".')
    return caminho


def imagem(pasta, nome):
    arquivo = caminho_local(pasta / nome)
    relativo = arquivo.relative_to(pasta)
    if not arquivo.is_file():
        raise ValueError(f'Imagem ausente: {relativo}')
    with arquivo.open('rb') as entrada:
        cabecalho = entrada.read(32)
    tipo = arquivo.suffix.lower()
    if tipo == '.png':
        valido = cabecalho.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')
    elif tipo in ('.jpg', '.jpeg'):
        valido = cabecalho.startswith(b'\xff\xd8\xff')
    elif tipo == '.webp':
        valido = cabecalho.startswith(b'RIFF') and cabecalho[8:12] == b'WEBP'
    else:
        valido = False
    if not valido or len(cabecalho) < 32:
        raise ValueError(f'Cabeçalho de imagem inválido: {relativo}')
    return str(relativo)


def registrar(destino, parecer):
    historico = {'formato': FORMATO, 'avaliacoes': []}
    if destino.exists():
        if not destino.is_file():
            raise ValueError('Destino inválido.')
        historico = json.loads(destino.read_text(encoding='utf-8'))
        if (not isinstance(historico, dict) or historico.get('formato') != FORMATO
                or not isinstance(historico.get('avaliacoes'), list)):
            raise ValueError('O JSON existente não é um histórico de avaliações.')
    historico['avaliacoes'].append(parecer)
    with tempfile.NamedTemporaryFile(dir=destino.parent, mode='w', encoding='utf-8',
                                     delete=False) as saida:
        temporario = Path(saida.name)
        try:
            json.dump(historico, saida, ensure_ascii=False, indent=2, allow_nan=False)
            saida.write('\n')
            saida.flush()
            os.fsync(saida.fileno())
            os.replace(temporario, destino)
        finally:
            temporario.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('arquivo', type=Path, help='Histórico .json em pasta existente')
    for campo in ('candidata', 'avaliador', 'realismo', 'legibilidade', 'artefatos'):
        parser.add_argument('--' + campo, required=True, type=texto)
    parser.add_argument('--fps', type=float, required=True, help='FPS medido')
    parser.add_argument('--resultado', required=True, choices=RESULTADOS)
    parser.add_argument('--evidencia', action='append', default=[], type=Path,
                        help='PNG, JPEG ou WebP dentro da pasta do JSON, relativo a ela. '
                             'Repetível. Obrigatório para APROVADO.')
    parecer = vars(parser.parse_args())
    try:
        destino = caminho_local(parecer.pop('arquivo'))
        if destino.suffix.lower() != '.json':
            raise ValueError('Especifique um arquivo .json.')
        if not math.isfinite(parecer['fps']) or parecer['fps'] < 0:
            raise ValueError('FPS deve ser finito e não negativo.')
        if parecer['resultado'] == 'APROVADO' and not parecer['evidencia']:
            raise ValueError('APROVADO exige ao menos uma imagem.')
        pasta = os.open(destino.parent, os.O_DIRECTORY | os.O_RDONLY)
        try:
            fcntl.flock(pasta, fcntl.LOCK_EX)
            parecer['evidencia'] = [imagem(destino.parent, p) for p in parecer['evidencia']]
            parecer['data'] = datetime.now(timezone.utc).isoformat()
            registrar(destino, parecer)
            os.fsync(pasta)
        finally:
            os.close(pasta)
    except (ValueError, OSError) as erro:
        parser.error(str(erro))
    print(f'Parecer registrado em {destino}')


if __name__ == '__main__':
    main()
