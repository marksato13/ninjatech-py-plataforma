"""Comprobaciones del ahorro con la plantilla y tiempos ficticios."""

import json
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import gettempdir
from uuid import uuid4

from comprobar_ahorro import check_savings


ROOT = Path(__file__).resolve().parent


class SavingsTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((ROOT / "evaluacion.plantilla.json").read_text(encoding="utf-8"))
        self.path = Path(gettempdir()) / f"registro-{uuid4().hex}.json"
        self.addCleanup(self.path.unlink, missing_ok=True)

    def add(self, manual, elapsed, saved, note=None, tool=0):
        entry = dict(self.data["plantillaRegistro"], tiempoManualSegundos=manual,
                     duracionSegundos=elapsed, ahorroSegundos=saved, limitaciones=note)
        self.data["herramientas"][tool]["registros"].append(entry)
        return entry

    def check(self):
        self.path.write_text(json.dumps(self.data), encoding="utf-8")
        return check_savings(self.path)

    def test_empty_template_is_not_a_trial(self):
        self.assertEqual(self.check(), (0, 0))

    def test_zero_negative_and_decimal_times(self):
        self.add(0, 8, -8)
        self.add(2, 0, 2)
        self.add(3, 3, 0)
        self.add(0.3, 0.1, 0.2, tool=1)
        self.assertEqual(self.check(), (4, 0))

    def test_negative_saving_must_not_be_clamped_or_reversed(self):
        for value in (0, 5, None):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "ahorroSegundos"):
                self.data["herramientas"][1]["registros"].clear()
                self.add(7, 12, value, tool=1)
                self.check()

    def test_missing_measurements_need_null_and_explanation(self):
        self.add(None, 4, None, "Sin referencia manual")
        self.add(4, None, None, "Sin cronómetro", tool=1)
        self.assertEqual(self.check(), (0, 2))
        entry = self.add(None, 4, 0, "Sin referencia manual")
        with self.assertRaises(ValueError):
            self.check()
        entry.update(ahorroSegundos=None, limitaciones="  ")
        with self.assertRaises(ValueError):
            self.check()

    def test_noncomparable_times_are_separate(self):
        self.add(3, 4, None, "Las tareas cubrieron alcances diferentes")
        self.assertEqual(self.check(), (0, 1))

    def test_invalid_structure(self):
        for data in (None, {}, {"herramientas": [{}]}, {"herramientas": [{"registros": [None]}]}):
            with self.subTest(data=data), self.assertRaises(ValueError):
                self.data = data
                self.check()

    def test_invalid_numbers(self):
        for values in ((True, 1, 0), (2, False, 2), (3, 2, True), ("2", 2, 0),
                       (1, -1, 2), (-1, 1, -2), (1, 0, float("inf")), (1, float("nan"), 0)):
            with self.subTest(values=values), self.assertRaises(ValueError):
                self.data["herramientas"][0]["registros"].clear()
                self.add(*values)
                self.check()

    def test_missing_field_is_not_explicit_null(self):
        del self.add(None, 4, None, "Sin referencia")["ahorroSegundos"]
        with self.assertRaises(ValueError):
            self.check()

    def run_cli(self):
        return subprocess.run(
            [sys.executable, "-I", "-B", "-X", "utf8", str(ROOT / "comprobar_ahorro.py"), str(self.path)],
            capture_output=True, encoding="utf-8", timeout=15,
        )

    def test_duplicate_keys_cannot_hide_measurements(self):
        documents = (
            '{"herramientas": null, "herramientas": []}',
            r'{"herramientas": [{"registros": [null], "reg\u0069stros": []}]}',
            '{"herramientas": [{"registros": [{"tiempoManualSegundos": 7, '
            '"duracionSegundos": 12, "ahorroSegundos": 5, "ahorroSegundos": -5}]}]}',
        )
        for document in documents:
            with self.subTest(document=document):
                self.path.write_text(document, encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "clave repetida"):
                    check_savings(self.path)

    def test_cli_rejects_duplicate_keys_without_disclosing_them(self):
        self.path.write_text(
            '{"herramientas": [], "dato privado": "valor interno", "dato privado": "valor interno"}', encoding="utf-8"
        )
        result = self.run_cli()
        self.assertEqual(result.returncode, 1)
        self.assertIn("clave repetida", result.stderr)
        self.assertNotIn("dato privado", result.stdout + result.stderr)
        self.assertNotIn("valor interno", result.stdout + result.stderr)

    def test_cli_rejects_bad_record_without_disclosing_it(self):
        self.add(1, 1, 0)
        self.add(3, 4, 1, "nota privada", tool=1)
        original = json.dumps(self.data).encode()
        self.path.write_bytes(original)
        result = self.run_cli()
        self.assertEqual(result.returncode, 1)
        self.assertIn("Herramienta 2, registro 1", result.stderr)
        self.assertNotIn("nota privada", result.stdout + result.stderr)
        self.assertEqual(self.path.read_bytes(), original)
