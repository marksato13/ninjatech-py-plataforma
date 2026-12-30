"""Comprueba el evaluador con ejemplos del repositorio, sin ejecutar entregas."""

import re
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import referencia
import verificar


class EvaluatorControls(unittest.TestCase):
    cases = ("test_acumular", "test_limites", "test_normalizar", "test_tipos", "test_vacio")

    def check_control(self, script, exit_code, summary, passing):
        result = subprocess.run(
            [sys.executable, "-I", "-B", "-X", "utf8", "verificar.py", script, "-v"],
            cwd=Path(__file__).resolve().parent,
            capture_output=True,
            encoding="utf-8",
            timeout=15,
        )
        self.assertEqual(result.returncode, exit_code, result.stderr)
        self.assertIn("Ran 5 tests in ", result.stderr)
        self.assertTrue(result.stderr.rstrip().endswith(summary), result.stderr)
        outcomes = re.findall(r"^(test_\w+) \(.*\) \.\.\. (ok|FAIL)$", result.stderr, re.MULTILINE)
        expected = [(name, "ok" if name in passing else "FAIL") for name in self.cases]
        self.assertCountEqual(outcomes, expected, result.stderr)

    def test_initial_exercise(self):
        self.check_control("base/resumen.py", 1, "FAILED (failures=4)", {"test_vacio"})

    def test_reference_solution(self):
        self.check_control("referencia.py", 0, "OK", self.cases)

    def test_rejects_boolean_totals(self):
        for value in (0, 1):
            def with_boolean(events, target=value):
                return {
                    key: bool(total) if total == target else total
                    for key, total in referencia.resumen(events).items()
                }

            with self.subTest(value=value), patch.object(
                verificar, "resumen", with_boolean, create=True
            ):
                with self.assertRaises(AssertionError):
                    verificar.Pruebas().test_limites()

    def test_rejects_reset_on_zero(self):
        def reset_on_zero(events):
            totals = referencia.resumen(events)
            for name, minutes in events:
                if type(minutes) is int and minutes == 0:
                    totals[name.strip().lower()] = 0
            return totals

        with patch.object(verificar, "resumen", reset_on_zero, create=True):
            with self.assertRaises(AssertionError):
                verificar.Pruebas().test_limites()
