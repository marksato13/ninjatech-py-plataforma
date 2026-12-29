"""Pruebas de alcance con archivos sintéticos. Ninguna ejecuta la entrega."""

import os
import stat
import unittest
from pathlib import Path
from tempfile import gettempdir
from unittest.mock import patch
from uuid import uuid4

from revisar_entrega import BASE, revisar


class Alcance(unittest.TestCase):
    def setUp(self):
        self.copia = Path(gettempdir()) / f"entrega-{uuid4().hex}"
        self.copia.mkdir()
        self.addCleanup(self.copia.rmdir)
        self.tarea = self.copia / "TAREA.md"
        self.codigo = self.copia / "resumen.py"
        self.addCleanup(self.tarea.unlink, missing_ok=True)
        self.addCleanup(self.codigo.unlink, missing_ok=True)
        self.tarea.write_bytes((BASE / "TAREA.md").read_bytes())
        self.codigo.write_text("raise RuntimeError('No ejecutar')", encoding="utf-8")

    def test_admite_el_cambio_sin_ejecutar_el_archivo(self):
        revisar(self.copia)

    def test_falta_codigo(self):
        self.codigo.unlink()
        with self.assertRaises(ValueError):
            revisar(self.copia)

    def test_instrucciones_distintas(self):
        original = self.tarea.read_bytes()
        self.tarea.write_bytes(b"!" + original[1:])
        with self.assertRaises(ValueError):
            revisar(self.copia)

    def test_nombre_exacto_incluso_en_windows(self):
        self.tarea.unlink()
        otro = self.copia / "tarea.md"
        otro.write_bytes((BASE / "TAREA.md").read_bytes())
        self.addCleanup(otro.unlink)
        with self.assertRaises(ValueError):
            revisar(self.copia)

    def test_archivo_oculto_adicional(self):
        extra = self.copia / ".extra"
        extra.touch()
        self.addCleanup(extra.unlink)
        with self.assertRaises(ValueError):
            revisar(self.copia)

    def test_carpeta_en_lugar_del_codigo(self):
        self.codigo.unlink()
        self.codigo.mkdir()
        self.addCleanup(self.codigo.rmdir)
        with self.assertRaises(ValueError):
            revisar(self.copia)

    def test_enlace_duro(self):
        self.codigo.unlink()
        os.link(self.tarea, self.codigo)
        with self.assertRaises(ValueError):
            revisar(self.copia)

    def enlazar(self, enlace, destino):
        try:
            enlace.symlink_to(destino, target_is_directory=destino.is_dir())
        except OSError as error:
            if getattr(error, "winerror", None) != 1314:
                raise
            self.skipTest("Windows no permite crear el enlace simbólico")

    def test_carpeta_enlazada(self):
        enlace = self.copia.with_name(self.copia.name + "-enlace")
        self.enlazar(enlace, self.copia)
        self.addCleanup(enlace.unlink)
        with self.assertRaises(ValueError):
            revisar(enlace)

    def test_codigo_enlazado(self):
        self.codigo.unlink()
        self.enlazar(self.codigo, self.tarea)
        with self.assertRaises(ValueError):
            revisar(self.copia)

    def test_punto_de_reanalisis_de_windows(self):
        with patch.object(Path, "lstat") as datos:
            datos.return_value.st_mode = stat.S_IFDIR
            datos.return_value.st_file_attributes = stat.FILE_ATTRIBUTE_REPARSE_POINT
            with self.assertRaises(ValueError):
                revisar(self.copia)
