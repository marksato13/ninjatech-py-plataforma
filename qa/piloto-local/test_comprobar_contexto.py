"""Pruebas sin descargas, inferencia ni conversaciones reales."""

import contextlib
import io
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

from comprobar_contexto import check_input


class ContextTests(unittest.TestCase):
    def setUp(self):
        runner = patch("comprobar_contexto.subprocess.run")
        self.run_tool = runner.start()
        self.addCleanup(runner.stop)
        self.tool = Path("llama-tokenize").absolute()
        self.model = Path("pesos.gguf").absolute()

    def check(self, message):
        output = io.StringIO()
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            code = check_input(message, self.tool, self.model)
        self.assertNotIn("sintético", output.getvalue())
        return code, output.getvalue()

    def test_full_output_budget(self):
        for count, expected in [(22527, 0), (22528, 0), (22529, 1)]:
            with self.subTest(count=count):
                ids = b"[" + b"1, " * (count - 1) + b"1]"
                self.run_tool.return_value.stdout = (
                    ids + b"\r\nTotal number of tokens: %d\r\n" % count
                )
                code, result = self.check("sintético".encode())
                self.assertEqual(code, expected)
                self.assertIn(str(count), result)
                self.assertIn("2048", result)

    def test_preserves_utf8_special_markers_and_final_lf(self):
        message = "<|im_start|>user\nsintético\\n<|im_end|>\n".encode()
        self.run_tool.return_value.stdout = b"[42]\nTotal number of tokens: 1\n"
        self.assertEqual(self.check(message)[0], 0)
        args, kwargs = self.run_tool.call_args
        self.assertEqual(kwargs["input"], message)
        self.assertNotIn("sintético", str(args))
        self.assertTrue(kwargs["capture_output"])
        self.assertTrue(kwargs["check"])
        for option in ("--stdin", "--no-escape", "--offline", "--log-disable"):
            self.assertIn(option, args[0])
        self.assertNotIn("--no-parse-special", args[0])

    def test_ambiguous_or_invalid_input_never_reaches_tokenizer(self):
        for message in (b"", b"\xff", b"A\r\nB", b"A\x1aB", b"A\0B", b"\xef\xbb\xbfA"):
            with self.subTest(message=message):
                self.assertEqual(self.check(message)[0], 2)
        self.run_tool.assert_not_called()

    def test_rejects_incomplete_or_inconsistent_counts(self):
        for data in (b"", b"[]\nTotal number of tokens: 0\n", b"[1]\n",
                     b"[1]\nTotal number of tokens: 2\n",
                     b"[false]\nTotal number of tokens: 1\n",
                     b"[1]\nTotal number of tokens: 1\nextra\n"):
            with self.subTest(data=data):
                self.run_tool.return_value.stdout = data
                self.assertEqual(self.check(b"A")[0], 2)

    def test_does_not_echo_tokenizer_errors(self):
        for error in (OSError("sintético"), subprocess.TimeoutExpired("sintético", 60),
                      subprocess.CalledProcessError(1, "sintético")):
            with self.subTest(error=type(error)):
                self.run_tool.side_effect = error
                self.assertEqual(self.check(b"A")[0], 2)


if __name__ == "__main__":
    unittest.main()
