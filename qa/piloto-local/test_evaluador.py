"""Ejecuta solo los dos controles versionados del piloto, nunca una entrega."""

import subprocess
import sys
import unittest
from pathlib import Path


class EvaluatorControls(unittest.TestCase):
    def check_control(self, script, exit_code, summary):
        result = subprocess.run(
            [sys.executable, "-I", "-B", "-X", "utf8", "verificar.py", script],
            cwd=Path(__file__).resolve().parent,
            capture_output=True,
            encoding="utf-8",
            timeout=15,
        )
        self.assertEqual(result.returncode, exit_code, result.stderr)
        self.assertIn("Ran 5 tests in ", result.stderr)
        self.assertTrue(result.stderr.rstrip().endswith(summary), result.stderr)

    def test_initial_exercise(self):
        self.check_control("base/resumen.py", 1, "FAILED (failures=4)")

    def test_reference_solution(self):
        self.check_control("referencia.py", 0, "OK")
