"""Valida el modelo de staging sin iniciar servicios ni leer un archivo de entorno."""

import json
import os
import shutil
import subprocess
import unittest
from pathlib import Path


INFRA = Path(__file__).resolve().parents[1]
IMAGES = {
    "backend": "qa.invalid/backend@sha256:" + "a" * 64,
    "frontend": "qa.invalid/frontend@sha256:" + "b" * 64,
}


def staging_model(project="prueba-a", *, port=None, omit=None):
    # Simular opciones externas activas en la base para detectar herencias.
    env = {k: os.environ[k] for k in ("PATH", "SystemRoot", "TEMP", "TMP") if k in os.environ}
    env.update(
        COMPOSE_DISABLE_ENV_FILE="1",
        DOCKER_CONFIG=str(INFRA / "tests" / "docker-sin-configuracion"),
        DOMAIN="externo.invalid",
        CORS_ORIGINS="https://externo.invalid",
        POSTGRES_DB="prueba",
        POSTGRES_USER="prueba",
        POSTGRES_PASSWORD="sintetico",
        POSTGRES_HOST="externo.invalid",
        POSTGRES_PORT="9999",
        JWT_SECRET_KEY="sintetico",
        STAGING_HOSTNAME="qa.localhost",
        STAGING_CORS_ORIGINS="https://qa.localhost",
        STAGING_BACKEND_IMAGE=IMAGES["backend"],
        STAGING_FRONTEND_IMAGE=IMAGES["frontend"],
        STAGING_BIND_ADDRESS="0.0.0.0",
        STAGING_BACKUP_PATH=str(INFRA / "backups"),
        GOOGLE_CLIENT_ID="externo.invalid",
        SMTP_HOST="externo.invalid",
        STAGING_SMTP_HOST="externo.invalid",
        GITHUB_APP_ID="123",
        GITHUB_APP_PRIVATE_KEY_PATH="/run/secretos/ejemplo",
        CAPSULAS_ACTIVAS="telemetria",
        NEXT_PUBLIC_API_URL="https://externo.invalid",
        NEXT_PUBLIC_RECOVERY_EMAIL_ENABLED="true",
    )
    if port:
        env["STAGING_HTTPS_PORT"] = port
        env["STAGING_CORS_ORIGINS"] += ":" + port
    if omit:
        del env[omit]
    # En Windows, Docker Desktop también instala Compose como ejecutable.
    standalone = os.name == "nt" and shutil.which("docker-compose")
    cmd = [standalone] if standalone else ["docker", "compose"]
    result = subprocess.run(
        [
            *cmd, "--project-name", project, "--env-file", os.devnull,
            "-f", "docker-compose.prod.yml", "-f", "docker-compose.staging.yml",
            "--profile", "*", "config", "--format", "json",
        ],
        cwd=INFRA, env=env, capture_output=True, check=True, timeout=60,
    )
    return json.loads(result.stdout)


class PrivateStagingTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = staging_model()
        cls.services = cls.model["services"]

    def test_services_and_images(self):
        self.assertEqual(set(self.services), {"backend", "frontend", "postgres", "caddy"})
        for name, service in self.services.items():
            self.assertNotIn("container_name", service)
            self.assertNotIn("build", service)
            self.assertEqual(service["pull_policy"], "never")
            self.assertEqual(service["restart"], "unless-stopped")
            if name in IMAGES:
                self.assertEqual(service["image"], IMAGES[name])

    def test_missing_image_blocks_config(self):
        for key in ("STAGING_BACKEND_IMAGE", "STAGING_FRONTEND_IMAGE"):
            with self.subTest(key=key):
                with self.assertRaises(subprocess.CalledProcessError) as failure:
                    staging_model(omit=key)
                self.assertIn(key.encode(), failure.exception.stderr)

    def test_projects_isolate_resources_and_publish_only_local_https(self):
        second = staging_model("prueba-b", port="18443")
        for model, project, port in (
            (self.model, "prueba-a", "443"),
            (second, "prueba-b", "18443"),
        ):
            with self.subTest(project=project):
                self.assertEqual(model["name"], project)
                self.assertEqual(set(model["networks"]), {"ninjasec-net"})
                self.assertTrue(model["networks"]["ninjasec-net"]["internal"])
                for group in ("networks", "volumes"):
                    for key, resource in model[group].items():
                        self.assertEqual(resource["name"], f"{project}_{key}")
                        self.assertFalse(resource.get("external") or resource.get("driver_opts"))
                for name, service in model["services"].items():
                    self.assertEqual(set(service["networks"]), {"ninjasec-net"})
                    if name != "caddy":
                        self.assertFalse(service.get("ports"))
                published, = model["services"]["caddy"]["ports"]
                self.assertEqual(published["host_ip"], "127.0.0.1")
                self.assertEqual(published["protocol"], "tcp")
                self.assertEqual(published["target"], 443)
                self.assertEqual(published["published"], port)
        backend = second["services"]["backend"]["environment"]
        self.assertEqual(backend["CORS_ORIGINS"], "https://qa.localhost:18443")

    def test_mounts(self):
        self.assertEqual(
            set(self.model["volumes"]), {"postgres_data", "uploads_data", "caddy_data", "caddy_config"}
        )
        mounts = {
            (name, mount["type"], mount["source"], mount["target"])
            for name, service in self.services.items()
            for mount in service.get("volumes", [])
        }
        self.assertEqual(mounts, {
            ("postgres", "volume", "postgres_data", "/var/lib/postgresql/data"),
            ("backend", "volume", "uploads_data", "/data/uploads"),
            ("caddy", "volume", "caddy_data", "/data"),
            ("caddy", "volume", "caddy_config", "/config"),
            ("caddy", "bind", str(INFRA / "Caddyfile.staging"), "/etc/caddy/Caddyfile"),
        })
        bind, = [v for v in self.services["caddy"]["volumes"] if v["type"] == "bind"]
        self.assertTrue(bind["read_only"])
        self.assertFalse(bind["bind"]["create_host_path"])

    def test_local_dependencies(self):
        self.assertEqual(
            self.services["postgres"]["healthcheck"]["test"],
            ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "prueba", "-d", "prueba"],
        )
        backend = self.services["backend"]["environment"]
        self.assertEqual(
            backend["DATABASE_URL"], "postgresql+psycopg://prueba:sintetico@postgres:5432/prueba"
        )
        self.assertEqual(backend["CORS_ORIGINS"], "https://qa.localhost")
        self.assertEqual(backend["APP_ENV"], "production")
        self.assertEqual(backend["SEED_ON_STARTUP"], "false")
        self.assertEqual(backend["HOMEPAGE_ORGANIZATION_ID"], "0")
        for key in (
            "SEED_PASSWORD", "CAPSULAS_ACTIVAS", "RECOVERY_ORIGIN", "SMTP_HOST",
            "SMTP_FROM", "SMTP_USER", "SMTP_PASSWORD", "REDIS_URL", "GOOGLE_CLIENT_ID",
            "GITHUB_APP_ID", "GITHUB_APP_PRIVATE_KEY_PATH", "ABUSEIPDB_API_KEY",
            "VIRUSTOTAL_API_KEY", "GREYNOISE_API_KEY",
        ):
            self.assertEqual(backend[key], "", key)
        frontend = self.services["frontend"]["environment"]
        self.assertEqual(frontend["BACKEND_INTERNAL_URL"], "http://backend:8024")
        self.assertEqual(
            self.services["caddy"]["environment"], {"DOMAIN": "qa.localhost", "ACME_EMAIL": ""}
        )


if __name__ == "__main__":
    unittest.main()
