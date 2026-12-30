#!/usr/bin/env python3
"""Sirva localmente o painel e o jogo: python3 tools/servidor.py [--port 8765]."""
import argparse
import functools
import http.server
import pathlib
import socketserver

ROOT = pathlib.Path(__file__).resolve().parent.parent

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    parser = argparse.ArgumentParser(description='Inicia o painel e o jogo localmente, sem publicar na internet.')
    parser.add_argument('--port', type=int, default=8765, help='Porta local (padrão: 8765)')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('a porta deve estar entre 1 e 65535')
    handler = functools.partial(Handler, directory=str(ROOT))
    try:
        with Server(('127.0.0.1', args.port), handler) as server:
            print(f'Painel: http://127.0.0.1:{args.port}/dashboard/', flush=True)
            print(f'Jogo: http://127.0.0.1:{args.port}/game/', flush=True)
            print('Para encerrar, pressione Ctrl+C.', flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        print('\nServidor encerrado.')
    except OSError as exc:
        parser.exit(1, f'Não foi possível iniciar o servidor: {exc}\n')

if __name__ == '__main__':
    main()
