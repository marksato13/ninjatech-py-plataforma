"""Pruebas locales de la muestra. El ensayo con PostgreSQL se ejecuta por separado."""

import json
import sqlite3
import unittest

from ensayos.adjuntos import ARCHIVOS, SQL_INVENTARIO, SQL_PREPARAR, validar


def _json_build_object(*pairs):
    """Equivalente de la función de PostgreSQL para los escalares de esta consulta."""
    return json.dumps(dict(zip(pairs[::2], pairs[1::2], strict=True)))


class TestAdjuntosQA(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.create_function("json_build_object", -1, _json_build_object)
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(SQL_PREPARAR)

    def inventory(self):
        return [json.loads(line) for (line,) in self.db.execute(SQL_INVENTARIO)]

    def test_inventario_de_ambas_organizaciones_y_versiones(self):
        rows = self.inventory()
        self.assertEqual([(r["organization_id"], r["version"]) for r in rows],
                         [(11, 2), (11, 3), (22, 2), (22, 3)])
        for row in rows:
            self.assertRegex(row["file_key"], rf"^organizations/{row['organization_id']}/documents/"
                                              r"[a-f0-9]{12}4[a-f0-9]{3}[89ab][a-f0-9]{15}\.txt$")
            self.assertEqual(row["file_size"], len(ARCHIVOS[row["file_key"]]))
        self.assertIsNone(validar(rows, ARCHIVOS))

    def test_rechaza_proyecto_de_otra_organizacion(self):
        self.db.execute("UPDATE project_docs SET project_id = 202 WHERE id = 1001")
        with self.assertRaises(ValueError):
            validar(self.inventory(), ARCHIVOS)

    def test_rechaza_historial_de_otra_organizacion(self):
        self.db.execute("UPDATE project_doc_versions SET organization_id = 22 WHERE id = 5012")
        with self.assertRaises(ValueError):
            validar(self.inventory(), ARCHIVOS)

    def test_rechaza_referencia_perdida(self):
        self.db.execute("UPDATE project_doc_versions SET file_key = NULL WHERE id = 5012")
        with self.assertRaises(ValueError):
            validar(self.inventory(), ARCHIVOS)

    def test_rechaza_cambios_en_identidad_version_y_metadatos(self):
        rows = self.inventory()
        for field in rows[0]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                validar([{**rows[0], field: rows[-1][field] if field == "file_key" else None},
                         *rows[1:]], ARCHIVOS)
        with self.assertRaises(ValueError):
            validar([*rows, rows[0]], ARCHIVOS)

    def test_rechaza_archivo_ausente_y_huerfano(self):
        rows = self.inventory()
        files = ARCHIVOS.copy()
        files.pop(rows[0]["file_key"])
        with self.assertRaises(ValueError):
            validar(rows, files)
        with self.assertRaises(ValueError):
            validar(rows, {**ARCHIVOS, "sobrante.txt": b"extra"})

    def test_rechaza_archivos_intercambiados_del_mismo_tamano(self):
        rows = self.inventory()
        for index in (1, 2):
            with self.subTest(index=index):
                first, second = rows[0]["file_key"], rows[index]["file_key"]
                files = ARCHIVOS.copy()
                self.assertEqual(len(files[first]), len(files[second]))
                files[first], files[second] = files[second], files[first]
                with self.assertRaises(ValueError):
                    validar(rows, files)

    def test_rechaza_un_byte_alterado_sin_cambio_de_tamano(self):
        rows = self.inventory()
        key = rows[1]["file_key"]
        with self.assertRaises(ValueError):
            validar(rows, {**ARCHIVOS, key: ARCHIVOS[key][:-1] + b"!"})
