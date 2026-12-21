"""Comprueba en memoria el paquete del ensayo con el inventario sintético."""

import json
import sqlite3
import tarfile
import unittest
from contextlib import closing
from dataclasses import replace
from hashlib import sha256
from io import BytesIO

from ensayos import adjuntos
from ensayos.paquete import Paquete, comparar, empaquetar


SCHEMA = "20261222_14"
SQL = b"--\n-- PostgreSQL database dump\n--\n\nSELECT 1;\n\n--\n-- PostgreSQL database dump complete\n--\n\n"


def inventory():
    with closing(sqlite3.connect(":memory:")) as db:
        db.create_function("json_build_object", -1, lambda *args: json.dumps(
            dict(zip(args[::2], args[1::2], strict=True))
        ))
        db.executescript(adjuntos.SQL_PREPARAR)
        return [json.loads(line) for (line,) in db.execute(adjuntos.SQL_INVENTARIO)]


def make_tar(extra=None, *, link_type=None):
    """Simula el prefijo ./ de tar y permite agregar una entrada de control."""
    output = BytesIO()
    with tarfile.open(fileobj=output, mode="w") as archive:
        directory = tarfile.TarInfo("./organizations/")
        directory.type = tarfile.DIRTYPE
        archive.addfile(directory)
        for index, (path, content) in enumerate(adjuntos.ARCHIVOS.items()):
            item = tarfile.TarInfo("./" + path)
            item.uid = 1001
            if index == 1 and link_type is not None:
                item.type = link_type
                item.linkname = "./" + next(iter(adjuntos.ARCHIVOS))
                archive.addfile(item)
                continue
            item.size = len(content)
            archive.addfile(item, BytesIO(content))
        if extra is not None:
            archive.addfile(extra, BytesIO(b"x" * extra.size))
    return output.getvalue()


class PackageTests(unittest.TestCase):
    def setUp(self):
        self.rows = inventory()
        self.archive = make_tar()
        self.package = Paquete.crear(SQL, self.archive, self.rows, SCHEMA)
        self.checksum = sha256(self.package.manifiesto).hexdigest()

    def test_round_trip_validates_and_rebuilds_regular_files(self):
        sql, restored = self.package.abrir(self.checksum, SCHEMA)
        self.assertEqual(sql, SQL)
        self.assertEqual(json.loads(self.package.manifiesto)["inventario"], self.rows)
        with tarfile.open(fileobj=BytesIO(restored), mode="r:") as archive:
            self.assertCountEqual(archive.getnames(), adjuntos.ARCHIVOS)
            for item in archive:
                self.assertTrue(item.isreg())
                self.assertEqual((item.uid, item.mode), (0, 0o600))
                self.assertEqual(archive.extractfile(item).read(), adjuntos.ARCHIVOS[item.name])
        self.assertIsNone(comparar(self.package, self.rows, restored))

    def test_dump_with_unrestrict_is_accepted(self):
        dump = SQL.replace(b"SELECT", b"\\restrict Qa123\nSELECT") + b"\\unrestrict Qa123\n\n"
        package = Paquete.crear(dump, self.archive, self.rows, SCHEMA)
        sql, _ = package.abrir(sha256(package.manifiesto).hexdigest(), SCHEMA)
        self.assertEqual(sql, dump)

    def test_open_rejects_modified_sql_tar_or_manifest(self):
        for field in ("sql_gz", "uploads", "manifiesto"):
            original = getattr(self.package, field)
            for altered in (original[:-1], bytes([original[0] ^ 1]) + original[1:]):
                with self.subTest(field=field, size=len(altered)), self.assertRaises(ValueError):
                    replace(self.package, **{field: altered}).abrir(self.checksum, SCHEMA)

    def test_schema_required_and_must_match_on_open(self):
        for schema in ("", SCHEMA + "\n"):
            with self.subTest(schema=schema), self.assertRaises(ValueError):
                Paquete.crear(SQL, self.archive, self.rows, schema)
        with self.assertRaises(ValueError):
            self.package.abrir(self.checksum, "20261222_15")

    def test_truncated_dump_or_unexpected_sql_after_footer(self):
        for dump in (b"", SQL[:40], SQL[-40:], SQL + b"SELECT 2;\n"):
            with self.subTest(dump=dump), self.assertRaises(ValueError):
                Paquete.crear(dump, self.archive, self.rows, SCHEMA)

    def test_incomplete_or_concatenated_tar(self):
        with tarfile.open(fileobj=BytesIO(self.archive), mode="r:") as archive:
            last = archive.getmembers()[-1]
        for data in (
            self.archive[:last.offset_data + 1],
            self.archive[:last.offset_data + 512],
            self.archive[:-1],
            self.archive + self.archive,
        ):
            with self.subTest(size=len(data)), self.assertRaises((ValueError, tarfile.ReadError)):
                Paquete.crear(SQL, data, self.rows, SCHEMA)

    def test_unknown_paths_duplicate_and_links(self):
        path, content = next(iter(adjuntos.ARCHIVOS.items()))
        for name in ("../" + path, "/" + path, "extra.txt", path):
            extra = tarfile.TarInfo(name)
            extra.size = len(content)
            with self.subTest(name=name), self.assertRaises(ValueError):
                Paquete.crear(SQL, make_tar(extra), self.rows, SCHEMA)
        for kind in (tarfile.SYMTYPE, tarfile.LNKTYPE):
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                Paquete.crear(SQL, make_tar(link_type=kind), self.rows, SCHEMA)
        with self.assertRaises(ValueError):
            empaquetar({"../fuera.txt": content})

    def test_compare_rejects_changed_inventory_or_attachment_bytes(self):
        changed = [{**self.rows[0], "version": 99}, *self.rows[1:]]
        with self.assertRaises(ValueError):
            comparar(self.package, changed, self.archive)
        key, value = next(iter(adjuntos.ARCHIVOS.items()))
        files = {**adjuntos.ARCHIVOS, key: b"!" + value[1:]}
        with self.assertRaises(ValueError):
            comparar(self.package, self.rows, empaquetar(files))


if __name__ == "__main__":
    unittest.main()
