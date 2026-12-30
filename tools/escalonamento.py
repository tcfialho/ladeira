#!/usr/bin/env python3
"""Indica quando solicitar juiz estratégico; não bloqueia nem decide alterações."""
import argparse
import json
import sys

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('arquivo', help='JSON com avaliações em ordem cronológica no campo avaliacoes')
p.add_argument('frente', help='Frente a avaliar')
a = p.parse_args()
try:
    with open(a.arquivo, encoding='utf-8') as f:
        data = json.load(f)
    rows = data['avaliacoes']
    if not isinstance(rows, list):
        raise ValueError('avaliacoes precisa ser uma lista')
    selected = [r for r in rows if isinstance(r, dict) and r.get('frente') == a.frente]
    if any(r.get('resultado') not in ('APROVADO', 'REPROVADO', 'REVIEW_REQUIRED') for r in selected):
        raise ValueError('resultado ausente ou inválido')
    count = 0
    for row in reversed(selected):
        if row['resultado'] == 'APROVADO':
            break
        count += 1
    print(json.dumps({'frente': a.frente, 'consecutivas_sem_aprovacao': count,
                      'juiz_estrategico_recomendado': count >= 3,
                      'status': 'REVIEW_REQUIRED' if count >= 3 else 'ACOMPANHAR',
                      'motivo': 'Três ou mais avaliações consecutivas sem aprovação.' if count >= 3 else 'Limite de três avaliações ainda não atingido.'}, ensure_ascii=False))
except (OSError, ValueError, KeyError, json.JSONDecodeError) as e:
    print(json.dumps({'status': 'REVIEW_REQUIRED', 'motivo': f'Histórico indisponível ou inválido: {e}'}, ensure_ascii=False))
    sys.exit(1)
