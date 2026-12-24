"""Pruebas del formato de respaldo con datos ficticios totalmente en memoria."""

from dataclasses import replace
import gzip
from hashlib import sha256
from io import BytesIO
import json
import tarfile
import unittest

from ensayos.paquete import Paquete, comparar, empaquetar


SCHEMA = "demo_1"
SQL = b"--\n-- PostgreSQL database dump\n--\n\nSELECT 1;\n\n--\n-- PostgreSQL database dump complete\n--\n\n"
FILES = {"demo/a.txt": b"uno\n", "demo/b.txt": b"dos\n", "vacio": b""}
HASHES = {key: sha256(value).hexdigest() for key, value in FILES.items()}
ROWS = [{"n": 1}, {"n": 2}]


def make_tar(extra=None, *, kind=None):
    """Incluye directorios, prefijos ./ y metadatos que deben descartarse."""
    output = BytesIO()
    with tarfile.open(fileobj=output, mode="w") as archive:
        for name in ("./", "./demo/"):
            directory = tarfile.TarInfo(name)
            directory.type = tarfile.DIRTYPE
            archive.addfile(directory)
        for index, (path, content) in enumerate(FILES.items()):
            item = tarfile.TarInfo("./" + path)
            item.uid = 1001
            item.mode = 0o755
            if index == 1 and kind is not None:
                item.type = kind
                item.linkname = "./demo/a.txt"
                archive.addfile(item)
                continue
            item.size = len(content)
            archive.addfile(item, BytesIO(content))
        if extra is not None:
            archive.addfile(extra)
    return output.getvalue()


def with_gzip(package, payload):
    """Recalcula la huella para ejercitar la validación del formato interno."""
    manifest = json.loads(package.manifiesto)
    manifest["sql_gz"] = sha256(payload).hexdigest()
    return replace(package, sql_gz=payload, manifiesto=json.dumps(manifest).encode())


class PackageTests(unittest.TestCase):
    def setUp(self):
        self.archive = make_tar()
        self.package = Paquete.crear(SQL, self.archive, ROWS, SCHEMA, esperados=FILES)
        self.digest = sha256(self.package.manifiesto).hexdigest()

    def test_round_trip_with_bytes_or_hashes(self):
        for expected in (FILES, HASHES):
            with self.subTest(mode=type(expected["vacio"]).__name__):
                package = Paquete.crear(SQL, self.archive, ROWS, SCHEMA, esperados=expected)
                self.assertEqual(package.manifiesto, self.package.manifiesto)
                sql, restored = package.abrir(self.digest, SCHEMA, esperados=expected)
                self.assertEqual(sql, SQL)
                with tarfile.open(fileobj=BytesIO(restored), mode="r:") as archive:
                    self.assertCountEqual(archive.getnames(), FILES)
                    for item in archive:
                        self.assertTrue(item.isreg())
                        self.assertEqual((item.uid, item.mode), (0, 0o600))
                        self.assertEqual(archive.extractfile(item).read(), FILES[item.name])
                self.assertIsNone(comparar(package, ROWS, restored, esperados=expected))

    def test_dump_with_matching_markers(self):
        sql = SQL.replace(b"SELECT", b"\\restrict Ab123\nSELECT") + b"\\unrestrict Ab123\n\n"
        package = Paquete.crear(sql, self.archive, ROWS, SCHEMA, esperados=HASHES)
        digest = sha256(package.manifiesto).hexdigest()
        self.assertEqual(package.abrir(digest, SCHEMA, esperados=HASHES)[0], sql)

    def test_incomplete_dump_or_extra_sql(self):
        for dump in (b"", SQL[:40], SQL[-40:], SQL + b"SELECT 2;\n",
                     SQL.replace(b"SELECT", b"\\restrict A\nSELECT"),
                     SQL.replace(b"SELECT", b"\\restrict A\nSELECT") + b"\\unrestrict B\n"):
            with self.subTest(size=len(dump)), self.assertRaises(ValueError):
                Paquete.crear(dump, self.archive, ROWS, SCHEMA, esperados=FILES)

    def test_invalid_gzip_even_when_checksum_matches(self):
        payload = self.package.sql_gz
        for data in (payload[:-1], payload + gzip.compress(b""), payload + b"extra",
                     b"invalid", gzip.compress(SQL[:50]), payload[:-8] + bytes(8)):
            package = with_gzip(self.package, data)
            with self.subTest(size=len(data)), self.assertRaises(ValueError):
                package.abrir(sha256(package.manifiesto).hexdigest(), SCHEMA, esperados=FILES)

    def test_open_rejects_modified_sql_tar_or_manifest(self):
        for field in ("sql_gz", "uploads", "manifiesto"):
            original = getattr(self.package, field)
            for altered in (original[:-1], bytes([original[0] ^ 1]) + original[1:]):
                changed = replace(self.package, **{field: altered})
                with self.subTest(field=field, size=len(altered)), self.assertRaises(ValueError):
                    changed.abrir(self.digest, SCHEMA, esperados=FILES)

    def test_expected_schema_and_file_hashes(self):
        for schema in ("", SCHEMA + "\n"):
            with self.assertRaises(ValueError):
                Paquete.crear(SQL, self.archive, ROWS, schema, esperados=FILES)
        with self.assertRaises(ValueError):
            self.package.abrir(self.digest, "demo_2", esperados=FILES)
        for value in ("a" * 63, "z" * 64, "0" * 64, b"otro"):
            expected = {**HASHES, "demo/b.txt": value}
            with self.assertRaises(ValueError):
                self.package.abrir(self.digest, SCHEMA, esperados=expected)

    def test_truncated_or_concatenated_tar(self):
        with tarfile.open(fileobj=BytesIO(self.archive), mode="r:") as archive:
            partial = archive.getmember("./demo/b.txt").offset_data + 1
            end = archive.getmembers()[-1].offset_data
        for data in (self.archive[:partial], self.archive[:end + 512],
                     self.archive[:-1], self.archive + self.archive):
            with self.subTest(size=len(data)), self.assertRaises(ValueError):
                Paquete.crear(SQL, data, ROWS, SCHEMA, esperados=HASHES)

    def test_invalid_paths_even_when_supplied_by_caller(self):
        for path in ("", ".", "../a", "a/../b", "/root", "./a", "a//b", "a/", "a\\b",
                     "C:/a", "a:b", "a\x00b", "a\nb"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                empaquetar({path: b"x"})
        with self.assertRaises(ValueError):
            empaquetar({"a": b"x", "a/b": b"y"})

    def test_duplicate_unknown_and_unsafe_entries(self):
        for path in ("demo/a.txt", "./demo/a.txt", "extra", "../demo/a.txt", "/demo/a.txt"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                Paquete.crear(SQL, make_tar(tarfile.TarInfo(path)), ROWS, SCHEMA, esperados=FILES)
        for kind in (tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.FIFOTYPE, tarfile.CHRTYPE):
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                Paquete.crear(SQL, make_tar(kind=kind), ROWS, SCHEMA, esperados=FILES)

    def test_compare_rejects_changed_inventory_or_files(self):
        for rows in (ROWS[::-1], ROWS[:1], [{"n": True}, ROWS[1]]):
            with self.assertRaises(ValueError):
                comparar(self.package, rows, self.archive, esperados=FILES)
        for files in ({"vacio": b""}, {**FILES, "demo/a.txt": b"uno!"},
                      {**FILES, "demo/a.txt": b"dos\n", "demo/b.txt": b"uno\n"}):
            with self.assertRaises(ValueError):
                comparar(self.package, ROWS, empaquetar(files), esperados=HASHES)
