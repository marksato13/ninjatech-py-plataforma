"""El operador recibe solo metadatos del último SQL. No se necesita Docker."""

import io
import subprocess
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timedelta
from unittest.mock import call, patch

from respaldos import collect_receipt as receipt

NAME = "ninjasec-20261220-120000.sql.gz"
DATE = "2026-12-20T12:00:04-05:00"
MODIFIED = datetime.fromisoformat(DATE)
NOW = MODIFIED + timedelta(minutes=1)
INFO = f"81b4 70829 {int(MODIFIED.timestamp())}"
START = "[2026-12-20 12:00:00] respaldando texto_privado"
CHECK = f"[2026-12-20 12:00:05] verificado: {NAME}.parcial (70829 bytes)"
OK = f"[2026-12-20 12:00:06] OK: /respaldos/{NAME}"
PAIR = f"{CHECK}\n{OK}"
LOG = f"{START}\n{PAIR}"
FILES = "[2026-12-20 12:00:07] OK: /respaldos/ninjasec-adjuntos-20261220-120007.tar.gz (3 archivos)"
EXPECTED = f"{PAIR}\n{DATE} 70829 {NAME}"


class ReceiptTests(unittest.TestCase):
    def collect(self, logs=LOG, info=INFO, date=DATE, now=NOW):
        with patch.object(receipt, "docker", side_effect=[logs, info, date, logs]):
            return receipt.collect(now)

    def test_reads_only_metadata_and_emits_three_lines(self):
        logs = LOG.replace("120000", "110000") + "\n" + LOG + "\n" + FILES + "\ntexto_privado"
        with patch.object(receipt, "docker", side_effect=[logs, INFO, DATE, logs]) as docker:
            self.assertEqual(receipt.collect(NOW), EXPECTED)
        prefix = ("exec", "-w", "/respaldos", "ninjasec-respaldos")
        self.assertEqual(docker.call_args_list, [
            call("logs", "--since", "24h", "ninjasec-respaldos"),
            call(*prefix, "stat", "-c", "%f %s %Y", NAME),
            call(*prefix, "date", "-r", NAME, "-Iseconds"),
            call("logs", "--since", "24h", "ninjasec-respaldos"),
        ])

    def test_console_filters_logs_and_normalizes_offset(self):
        responses = [LOG, INFO, DATE.replace("-05:00", "-0500"), LOG + "\n" + FILES]
        results = [subprocess.CompletedProcess([], 0, (text + "\n").encode()) for text in responses]
        out = io.StringIO()
        with patch.object(receipt.subprocess, "run", side_effect=results) as run, \
                patch.object(receipt, "datetime", wraps=datetime) as clock, redirect_stdout(out):
            clock.now.return_value = NOW
            receipt.main()
        self.assertEqual(out.getvalue(), EXPECTED + "\n")
        self.assertEqual(run.call_count, 4)
        for args, kwargs in run.call_args_list:
            self.assertEqual(args[0][0], "docker")
            self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
            self.assertTrue(kwargs["check"])

    def test_incomplete_old_window_does_not_hide_new_success(self):
        self.assertEqual(self.collect(OK.replace("120000", "110000") + "\n" + LOG), EXPECTED)

    def test_never_falls_back_to_previous_sql(self):
        for later in (START, CHECK, OK, START + "\n" + OK, OK.replace("120000", "130000"),
                      OK.replace("/respaldos/", "/otros/"), OK + ".parcial",
                      "[2026-12-20 13:00:05] respaldo fallido; se reintenta en 24 horas"):
            with self.subTest(later=later), self.assertRaises(ValueError):
                self.collect(LOG + "\n" + later)

    def test_incomplete_or_unrelated(self):
        for logs in ("", FILES, OK, CHECK, CHECK + "\n" + FILES, OK + "\n" + CHECK,
                     LOG.replace(".parcial", ""), LOG.replace(NAME, "../" + NAME)):
            with self.subTest(logs=logs), self.assertRaises(ValueError):
                self.collect(logs)

    def test_cycle_changes_during_metadata_queries(self):
        newer = LOG.replace("120000", "120100").replace("12:00:", "12:01:")
        for last in (LOG + "\n" + START, LOG + "\n" + newer, subprocess.TimeoutExpired("docker", 30)):
            with self.subTest(last=last), redirect_stdout(io.StringIO()) as out, \
                    patch.object(receipt, "docker", side_effect=[LOG, INFO, DATE, last]), \
                    patch.object(receipt, "datetime", wraps=datetime) as clock:
                clock.now.return_value = NOW + timedelta(minutes=1)
                with self.assertRaisesRegex(SystemExit, "^Sin constancia"):
                    receipt.main()
                self.assertEqual(out.getvalue(), "")

    def test_final_file(self):
        for info in ("", INFO.replace("81b4", "41ed"), INFO.replace("81b4", "a1ff"),
                     INFO.replace("70829", "70828"), INFO + "0", INFO + " extra"):
            with self.subTest(info=info), self.assertRaises(ValueError):
                self.collect(info=info)
        for size in ("10239", str(2**63)):
            with self.subTest(size=size), self.assertRaises(ValueError):
                self.collect(LOG.replace("70829", size), INFO.replace("70829", size))

    def test_receipt_expires_during_queries(self):
        limit = MODIFIED + timedelta(hours=24)
        responses = [LOG, INFO, DATE, LOG]
        with patch.object(receipt, "docker", side_effect=responses) as docker, \
                patch.object(receipt, "datetime", wraps=datetime) as clock:
            clock.now.side_effect = lambda zone: limit if docker.call_count == 4 else NOW
            with self.assertRaisesRegex(ValueError, "Ciclo vencido"):
                receipt.collect()

    def test_dates_and_cutoff(self):
        limit = MODIFIED + timedelta(hours=24)
        self.assertEqual(self.collect(now=limit - timedelta(seconds=1)), EXPECTED)
        for now in (limit, limit + timedelta(seconds=1), MODIFIED + timedelta(seconds=1)):
            with self.subTest(now=now), self.assertRaises(ValueError):
                self.collect(now=now)
        for date in (DATE[:-6], DATE.replace("-05:00", "+00:00"), DATE + "\ntexto_privado"):
            with self.subTest(date=date), self.assertRaises(ValueError):
                self.collect(date=date)
        for logs in (LOG.replace("120000", "120007"), LOG.replace("12:00:05", "12:00:03"),
                     LOG.replace("12:00:06", "12:00:04"), LOG.replace("202612", "202613")):
            with self.subTest(logs=logs), self.assertRaises(ValueError):
                self.collect(logs)

    def test_failure_does_not_print_partial_output_or_diagnostics(self):
        for error in (OSError("texto_privado"), subprocess.TimeoutExpired("texto_privado", 30),
                      subprocess.CalledProcessError(1, "texto_privado"), "texto_privado"):
            out, err = io.StringIO(), io.StringIO()
            with self.subTest(error=error), redirect_stdout(out), redirect_stderr(err), \
                    patch.object(receipt, "docker", side_effect=[LOG, INFO, error]), \
                    self.assertRaisesRegex(SystemExit, "^Sin constancia") as failure:
                receipt.main()
            self.assertEqual(out.getvalue() + err.getvalue(), "")
            self.assertNotIn("texto_privado", str(failure.exception))
