"""Desde infra, ejecutar python -B -m unittest discover -s tests -p test_versiones_qa.py."""

import hashlib
import io
import json
import runpy
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "ensayos" / "versiones.py"


def run_cli(data, *args):
    """Ejecuta la CLI en memoria, sin escribir archivos ni requerir un motor Docker."""
    out, err = io.StringIO(), io.StringIO()
    with (
        patch.object(sys, "argv", [str(SCRIPT), "versiones.json", *args]),
        patch.object(Path, "read_bytes", return_value=data),
        redirect_stdout(out),
        redirect_stderr(err),
    ):
        try:
            runpy.run_path(str(SCRIPT), run_name="__main__")
        except SystemExit as exit_status:
            return exit_status.code, out.getvalue(), err.getvalue()
    return 0, out.getvalue(), err.getvalue()


class VersionSelectionTests(unittest.TestCase):
    def setUp(self):
        self.previous = {
            "sha": "1" * 40,
            "esquema": "20261222_14",
            "backend": "registro.test:5000/qa/api@sha256:" + "a" * 64,
            "frontend": "registro.test:5000/qa/web@sha256:" + "b" * 64,
        }
        self.candidate = {
            **self.previous,
            "sha": "2" * 40,
            "frontend": "registro.test:5000/qa/web@sha256:" + "c" * 64,
        }

    def manifest(self):
        return json.dumps({"anterior": self.previous, "candidata": self.candidate}).encode()

    def assert_rejected(self, data, *args):
        code, out, err = run_cli(data, "--seleccionar", "reversion", *args)
        self.assertEqual(code, 2)
        self.assertEqual(out, "")
        self.assertNotIn("INYECTADO", err)
        return err

    def test_plan_and_compose_selections_use_original_images(self):
        data = self.manifest()
        code, out, err = run_cli(data)
        self.assertEqual((code, err), (0, ""))
        plan = json.loads(out)
        checksum = hashlib.sha256(data).hexdigest()
        self.assertEqual(plan["sha256_archivo"], checksum)
        for step, version in [
            ("anterior", self.previous),
            ("candidata", self.candidate),
            ("reversion", self.previous),
        ]:
            with self.subTest(step=step):
                self.assertEqual(plan[step], version)
                code, out, err = run_cli(data, "--huella", checksum, "--seleccionar", step)
                self.assertEqual((code, err), (0, ""))
                self.assertEqual(
                    out,
                    f"STAGING_BACKEND_IMAGE={version['backend']}\n"
                    f"STAGING_FRONTEND_IMAGE={version['frontend']}\n",
                )

    def test_changed_manifest_blocks_rollback(self):
        checksum = hashlib.sha256(self.manifest()).hexdigest()
        self.previous["sha"] = "3" * 40
        self.assertIn("huella", self.assert_rejected(self.manifest(), "--huella", checksum))

    def test_exact_local_ids_require_opt_in(self):
        for version in (self.previous, self.candidate):
            for key in ("backend", "frontend"):
                version[key] = version[key].split("@")[1]
        self.assert_rejected(self.manifest())
        self.assert_rejected(self.manifest(), "--loc")
        code, out, err = run_cli(self.manifest(), "--local", "--seleccionar", "reversion")
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(out.splitlines(), [
            "STAGING_BACKEND_IMAGE=sha256:" + "a" * 64,
            "STAGING_FRONTEND_IMAGE=sha256:" + "b" * 64,
        ])

    def test_schema_change_blocks_selection(self):
        self.candidate["esquema"] = "20261222_15"
        self.assertIn("Esquemas distintos", self.assert_rejected(self.manifest()))

    def test_identical_digests_under_other_names_are_not_a_rollback(self):
        self.candidate["frontend"] = "otro/web@sha256:" + "b" * 64
        self.assertIn("mismos digests", self.assert_rejected(self.manifest()))

    def test_mutable_malformed_or_unsafe_values_are_rejected_even_locally(self):
        for key, value in [
            ("sha", ""),
            ("sha", "0" * 40),
            ("sha", "1" * 40 + "\n"),
            ("esquema", ""),
            ("esquema", "20261222_14\r"),
            ("frontend", "qa/web:latest"),
            ("frontend", "qa/web:1.0.0"),
            ("frontend", "qa/web:latest@sha256:" + "c" * 64),
            ("frontend", "sha256:" + "c" * 63),
            ("frontend", "sha256:" + "g" * 64),
            ("backend", self.previous["backend"] + "\nINYECTADO=1"),
            ("backend", "qa/$(INYECTADO)@sha256:" + "c" * 64),
            ("backend", None),
        ]:
            with self.subTest(key=key, value=value), patch.dict(self.candidate, {key: value}):
                self.assert_rejected(self.manifest(), "--local")

    def test_malformed_missing_duplicate_and_unknown_fields_are_rejected(self):
        data = self.manifest()
        for raw in [
            b"{",
            b"[]",
            b"{}",
            b"\xff",
            data.replace(b'"anterior":', b'"anterior": {}, "anterior":'),
            data.replace(b'"sha":', b'"sha": "", "sha":', 1),
            data.replace(b'"sha":', b'"otro":', 1),
            data.replace(b'"sha":', b'"otro": "", "sha":', 1),
        ]:
            with self.subTest(raw=raw):
                self.assert_rejected(raw)


if __name__ == "__main__":
    unittest.main()
