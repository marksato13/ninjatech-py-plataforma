"""Pruebas del selector con dos versiones ficticias."""

import json
import unittest
from unittest.mock import patch

from ensayos.versiones import select_images, validate_manifest


class VersionSelectionTests(unittest.TestCase):
    def setUp(self):
        self.previous = {
            "sha": "1" * 40,
            "esquema": "prueba_1",
            "backend": "registro.invalid:5000/demo/api@sha256:" + "a" * 64,
            "frontend": "registro.invalid:5000/demo/web@sha256:" + "b" * 64,
        }
        self.candidate = {
            **self.previous,
            "sha": "2" * 40,
            "frontend": "registro.invalid:5000/demo/web@sha256:" + "c" * 64,
        }

    def manifest(self):
        return json.dumps({"anterior": self.previous, "candidata": self.candidate}).encode()

    def test_reversion_selects_the_same_pair_as_the_previous_version(self):
        for step, version in [
            ("anterior", self.previous),
            ("candidata", self.candidate),
            ("reversion", self.previous),
        ]:
            with self.subTest(step=step):
                self.assertEqual(select_images(self.manifest(), step), {
                    "STAGING_BACKEND_IMAGE": version["backend"],
                    "STAGING_FRONTEND_IMAGE": version["frontend"],
                })

    def test_unknown_step_does_not_fall_back_to_another_version(self):
        with self.assertRaises(ValueError):
            select_images(self.manifest(), "otro")

    def test_exact_local_ids_require_explicit_opt_in(self):
        for version in (self.previous, self.candidate):
            for key in ("backend", "frontend"):
                version[key] = version[key].rpartition("@")[2]
        data = self.manifest()
        with self.assertRaises(ValueError):
            validate_manifest(data)
        with self.assertRaises(ValueError):
            select_images(data, "candidata")
        with self.assertRaises(ValueError):
            select_images(data, "candidata", local="false")
        self.assertEqual(validate_manifest(data, local=True)["candidata"], self.candidate)
        self.assertEqual(select_images(data, "reversion", local=True), {
            "STAGING_BACKEND_IMAGE": "sha256:" + "a" * 64,
            "STAGING_FRONTEND_IMAGE": "sha256:" + "b" * 64,
        })
        self.assertEqual(
            select_images(data, "candidata", local=True)["STAGING_FRONTEND_IMAGE"],
            "sha256:" + "c" * 64,
        )

    def test_local_mode_still_requires_immutable_references(self):
        for image in ("demo/web:latest", "sha256:" + "a" * 63, "sha256:" + "a" * 64 + "\n"):
            self.previous["backend"] = image
            with self.subTest(image=image), self.assertRaises(ValueError):
                select_images(self.manifest(), "reversion", local=True)

    def test_schema_change_blocks_all_steps(self):
        self.candidate["esquema"] = "prueba_2"
        for step in ("anterior", "candidata", "reversion"):
            with self.subTest(step=step), self.assertRaisesRegex(ValueError, "esquemas distintos"):
                select_images(self.manifest(), step)

    def test_same_digests_under_another_name_are_not_a_change(self):
        self.candidate["frontend"] = "otro/web@sha256:" + "b" * 64
        with self.assertRaisesRegex(ValueError, "mismos digests"):
            validate_manifest(self.manifest())

    def test_rejects_mutable_or_invalid_references_in_either_version(self):
        for image in (
            "demo/web:latest",
            "demo/web:1.0",
            "demo/web:latest@sha256:" + "c" * 64,
            "demo/web@sha256:" + "c" * 63,
            "demo/web@sha256:" + "g" * 64,
            "sha256:" + "c" * 64,
            "registro.invalid:99999/web@sha256:" + "c" * 64,
            "demo/../web@sha256:" + "c" * 64,
            self.previous["backend"] + "\nOTRA=1",
            "demo/$(OTRA)@sha256:" + "c" * 64,
        ):
            for version in (self.previous, self.candidate):
                with self.subTest(image=image), patch.dict(version, {"backend": image}):
                    with self.assertRaisesRegex(ValueError, "imagen por digest"):
                        select_images(self.manifest(), "reversion")

    def test_rejects_malformed_fields(self):
        for key, value in (
            ("sha", ""),
            ("sha", "0" * 40),
            ("sha", "1" * 40 + "\n"),
            ("esquema", ""),
            ("esquema", "prueba_1\r"),
            ("frontend", None),
            ("otro", "valor"),
        ):
            with self.subTest(key=key, value=value), patch.dict(self.candidate, {key: value}):
                with self.assertRaises(ValueError):
                    validate_manifest(self.manifest())

    def test_rejects_invalid_json_and_missing_or_duplicate_fields(self):
        data = self.manifest()
        for raw in (
            b"{",
            b"[]",
            b"{}",
            b"\xff",
            data.replace(b'"anterior":', b'"anterior": {}, "anterior":'),
            data.replace(b'"sha":', b'"sha": "", "sha":', 1),
            data.replace(b'"sha":', b'"otro":', 1),
        ):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                validate_manifest(raw)
