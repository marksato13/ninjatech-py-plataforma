"""Comprueba el presupuesto de una solicitud ya serializada para 33-P-11."""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path


CONTEXT = 24_576
OUTPUT = 2_048


def count_tokens(message, tokenizer, model):
    # En Windows, la entrada de texto del ejecutable convierte CRLF y se corta en Ctrl+Z.
    if not message or message.startswith(b"\xef\xbb\xbf") or any(
        char in message for char in (b"\r", b"\x1a", b"\x00")
    ):
        raise ValueError
    message.decode("utf-8")

    result = subprocess.run(
        [str(tokenizer), "-m", str(model), "--offline", "--log-disable",
         "--no-escape", "--stdin", "--ids", "--show-count"],
        input=message,
        capture_output=True,
        check=True,
        timeout=60,
        env={key: os.environ[key] for key in ("SYSTEMROOT", "WINDIR", "TMP", "TEMP", "PATH")
             if key in os.environ},
    )
    ids_line, summary = result.stdout.splitlines()
    ids = json.loads(ids_line)
    if not isinstance(ids, list) or not ids or any(type(i) is not int or i < 0 for i in ids):
        raise ValueError
    if summary != b"Total number of tokens: %d" % len(ids):
        raise ValueError
    return len(ids)


def check_input(message, tokenizer, model):
    try:
        count = count_tokens(message, tokenizer, model)
    except (OSError, ValueError, subprocess.SubprocessError):
        print("Detener. No se pudo verificar la entrada UTF-8 con el tokenizador local.",
              file=sys.stderr)
        return 2

    exceeds = count > CONTEXT - OUTPUT
    status = "Excede el límite" if exceeds else "Dentro del límite"
    print(f"{status}. Entrada {count}/{CONTEXT - OUTPUT}. Salida reservada {OUTPUT}.")
    return 1 if exceeds else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tokenizador", type=Path, required=True, help="Ruta a llama-tokenize")
    parser.add_argument("--modelo", type=Path, required=True, help="Ruta al GGUF local")
    args = parser.parse_args()
    if args.tokenizador.name.lower() not in ("llama-tokenize", "llama-tokenize.exe"):
        parser.error("Indica la ruta al ejecutable local llama-tokenize.")
    if not args.tokenizador.is_file() or not args.modelo.is_file():
        parser.error("Falta el tokenizador o el modelo local.")
    return check_input(sys.stdin.buffer.read(), args.tokenizador.absolute(), args.modelo.absolute())


if __name__ == "__main__":
    sys.exit(main())
