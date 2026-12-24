"""Publicación de la copia SQL con un volcado ficticio y sin rotación real."""

import gzip
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from uuid import uuid4

SCRIPT = Path(__file__).resolve().parents[1] / "respaldos" / "respaldar.sh"
SHELL = ["busybox", "sh"] if os.name == "nt" else ["sh"]
FILE = "ninjasec-20261224-120000.sql.gz"


@unittest.skipUnless(shutil.which(SHELL[0]), "Hace falta sh o BusyBox para Windows")
class PublicacionSQL(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.gettempdir()).resolve() / f"respaldo-{uuid4().hex}"
        self.root.mkdir()
        self.addCleanup(shutil.rmtree, self.root)
        self.final = self.root / FILE

    def run_backup(self, setup=""):
        # Cargar solo las funciones. Nunca entrar en el bucle del servicio.
        source = SCRIPT.read_text(encoding="utf-8")
        functions, marker, _ = source.partition('mkdir -p "$DESTINO"')
        self.assertTrue(marker)
        functions = functions.replace("/tmp/pg_dump.err", "./pg_dump.err")
        # Datos inertes para set -u. El doble de pg_dump no abre ninguna conexión.
        script = functions + """
DESTINO=.
MINIMO_BYTES=1
PGHOST= POSTGRES_USER= POSTGRES_DB= POSTGRES_PASSWORD=
date() { echo 20261224-120000; }
pg_dump() { echo '-- PostgreSQL database dump complete'; }
find() { echo consulta >> consultas; }
""" + setup + """
respaldar || exit 1
"""
        (self.root / "prueba.sh").write_text(script, encoding="utf-8", newline="\n")
        return subprocess.run(
            [*SHELL, "prueba.sh"], cwd=self.root, timeout=15,
            env={"PATH": os.environ["PATH"]}, text=True, capture_output=True,
        )

    def test_publica_antes_de_limpiar(self):
        result = self.run_backup()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"OK: ./{FILE}", result.stdout)
        self.assertTrue((self.root / "consultas").is_file())
        self.assertIn(b"dump complete", gzip.decompress(self.final.read_bytes()))

    def assert_not_published(self, result):
        self.assertIn("verificado:", result.stdout, result.stderr)
        self.assertNotIn("OK:", result.stdout)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("ERROR:", result.stdout)
        self.assertFalse((self.root / "consultas").exists())
        self.assertFalse((self.root / (FILE + ".parcial")).exists())

    def test_fallo_al_renombrar(self):
        result = self.run_backup("mv() { return 1; }")
        self.assert_not_published(result)
        self.assertFalse(self.final.exists())

    def test_directorio_con_nombre_de_copia(self):
        self.final.mkdir()
        self.assert_not_published(self.run_backup())
        self.assertEqual(list(self.final.iterdir()), [])
