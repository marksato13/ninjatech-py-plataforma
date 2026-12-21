"""Aislamiento y limpieza del ensayo con Compose y archivos simulados en memoria."""

import io
import json
import unittest
from contextlib import nullcontext, redirect_stdout
from pathlib import Path
from unittest.mock import patch

from ensayos import laboratorio as qa


PROJECT = "ntqa-" + "a" * 20


def staging_model(name=PROJECT):
    mounts = {
        "postgres": {"postgres_data": "/var/lib/postgresql/data"},
        "backend": {"uploads_data": "/data/uploads"},
        "frontend": {},
        "caddy": {"caddy_data": "/data", "caddy_config": "/config"},
    }
    services = {
        service: {
            "container_name": "ninjasec-staging-" + service,
            "pull_policy": "never",
            "healthcheck": {},
            "volumes": [
                {"type": "volume", "source": source, "target": target}
                for source, target in volumes.items()
            ],
        }
        for service, volumes in mounts.items()
    }
    services["caddy"]["ports"] = [{"published": "443", "target": 443}]
    services["caddy"]["volumes"].append({
        "type": "bind", "source": str(qa.INFRA / "Caddyfile.staging"),
        "target": "/etc/caddy/Caddyfile", "read_only": True,
    })
    return {
        "name": name,
        "services": services,
        "networks": {"ninjasec-net": {"name": "ninjasec-staging-net", "internal": True}},
        "volumes": {
            source: {"name": "ninjasec-staging-" + source}
            for volumes in mounts.values() for source in volumes
        },
    }


class LabIsolationTests(unittest.TestCase):
    def test_removes_ports_and_fixed_resource_names(self):
        model = qa.aislar(staging_model(), PROJECT)
        self.assertEqual(model["name"], PROJECT)
        self.assertEqual(model["networks"], {"ninjasec-net": {"internal": True}})
        self.assertEqual(model["volumes"], {key: {} for key in qa.VOLUMENES})
        for name, service in model["services"].items():
            with self.subTest(service=name):
                self.assertNotIn("container_name", service)
                self.assertNotIn("ports", service)
                self.assertEqual(set(service["networks"]), {"ninjasec-net"})
                self.assertEqual(service["restart"], "no")

    def test_requires_matching_ephemeral_project_id(self):
        for name in ("ninjasec-staging", PROJECT[:-1], PROJECT + "0", "ntqa-" + "g" * 20):
            with self.subTest(name=name), self.assertRaises(ValueError):
                qa.aislar(staging_model(name), name)
        with self.assertRaises(ValueError):
            qa.aislar(staging_model("ntqa-" + "b" * 20), PROJECT)

    def test_requires_one_internal_network(self):
        for network in ({}, {"internal": False}):
            model = staging_model()
            model["networks"]["ninjasec-net"] = network
            with self.subTest(network=network), self.assertRaises(ValueError):
                qa.aislar(model, PROJECT)
        model = staging_model()
        model["networks"]["otra"] = {"external": True}
        with self.assertRaises(ValueError):
            qa.aislar(model, PROJECT)

    def test_rejects_unexpected_or_misplaced_mounts(self):
        for service, changes in (
            ("backend", {"source": "ajeno"}),
            ("backend", {"source": "postgres_data"}),
            ("backend", {"target": "/backups"}),
            ("postgres", {"type": "bind"}),
            ("caddy", {"read_only": False}),
            ("caddy", {"source": str(qa.INFRA / "Caddyfile")}),
        ):
            model = staging_model()
            model["services"][service]["volumes"][-1].update(changes)
            with self.subTest(service=service, changes=changes), self.assertRaises(ValueError):
                qa.aislar(model, PROJECT)

    def test_rejected_replacement_never_reaches_cleanup(self):
        files = {}
        removed = []
        filters = []

        def write(path, content, **kwargs):
            files[path] = json.loads(content)

        def replace(path, target):
            files[target] = files.pop(path)

        def run(cmd, *, env=None, entrada=b""):
            if "--filter" in cmd:
                filters.append(cmd[cmd.index("--filter") + 1])
                return b""
            name = cmd[cmd.index("--project-name") + 1]
            path = Path(cmd[cmd.index("-f") + 1])
            if "down" in cmd:
                removed.append((name, files[path]["services"]["backend"]["image"]))
                return b""
            self.assertIn("config", cmd)
            if env:
                model = staging_model(name)
                model["services"]["backend"]["image"] = env["STAGING_BACKEND_IMAGE"]
            else:
                # Compose asigna nombres al resolver el modelo provisional.
                model = json.loads(json.dumps(files[path]))
                for key, resource in {**model["networks"], **model["volumes"]}.items():
                    resource["name"] = name + "_" + key
                if model["services"]["backend"]["image"] == "rechazada":
                    model["volumes"]["uploads_data"]["external"] = True
            return json.dumps(model).encode()

        with (
            patch.object(qa, "comprobar_motor"),
            patch.object(qa, "ejecutar", side_effect=run),
            patch.object(qa.tempfile, "TemporaryDirectory", return_value=nullcontext("simulado")),
            patch.object(Path, "write_text", autospec=True, side_effect=write),
            patch.object(Path, "replace", autospec=True, side_effect=replace),
            patch.object(Path, "exists", autospec=True, side_effect=files.__contains__),
            redirect_stdout(io.StringIO()),
            qa.laboratorio() as lab,
        ):
            lab.seleccionar({"STAGING_BACKEND_IMAGE": "anterior"})
            with self.assertRaisesRegex(ValueError, "Recurso compartido"):
                lab.seleccionar({"STAGING_BACKEND_IMAGE": "rechazada"})

        self.assertEqual(removed, [(lab.nombre, "anterior")])
        self.assertEqual(filters, ["label=com.docker.compose.project=" + lab.nombre] * 3)


if __name__ == "__main__":
    unittest.main()
