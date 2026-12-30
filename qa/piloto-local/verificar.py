"""Ejecutar dentro del entorno aislado con una copia del ejercicio."""
import sys
import unittest
from pathlib import Path
from runpy import run_path


class Pruebas(unittest.TestCase):
    def comprobar(self, eventos, esperado):
        original = eventos.copy()
        resultado = resumen(eventos)
        self.assertIsInstance(resultado, dict)
        self.assertEqual(resultado, esperado)
        # Al comparar diccionarios, False y True equivalen a 0 y 1.
        for total in resultado.values():
            self.assertNotIsInstance(total, bool)
        self.assertEqual(eventos, original)
        # True == 1 y 2.0 == 2 aunque la solución haya cambiado la entrada.
        for (_, antes), (_, despues) in zip(original, eventos):
            self.assertIs(type(despues), type(antes))

    def test_vacio(self):
        self.comprobar([], {})

    def test_acumular(self):
        self.comprobar([("arte", 2), ("arte", 4), ("cine", 3)], {"arte": 6, "cine": 3})
        self.comprobar([(" Arte ", 2), ("cine", 3), ("ARTE", 4)], {"arte": 6, "cine": 3})
        # Dos eventos idénticos también cuentan dos veces.
        self.comprobar([("arte", 3), ("arte", 3)], {"arte": 6})
        # Una suma entera no debe redondearse al pasar por un flotante.
        self.comprobar([("arte", 2**53), ("arte", 1)], {"arte": 2**53 + 1})

    def test_normalizar(self):
        self.comprobar([(" MÚSICA ", 1), ("música", 2), ("  ", 5)], {"música": 3})
        # strip() también elimina tabulaciones. lower() no convierte ß en ss.
        self.comprobar([("\tArte\t", 1), ("\t", 4)], {"arte": 1})
        self.comprobar([("Straße", 2), ("STRASSE", 3)], {"straße": 2, "strasse": 3})
        # strip() quita los espacios de los extremos y conserva los interiores.
        self.comprobar(
            [("\u00a0Aula  Uno\n", 2), ("aula uno", 5), ("AULA  UNO", 1), ("\n\u00a0", 3)],
            {"aula  uno": 3, "aula uno": 5},
        )

    def test_tipos(self):
        self.comprobar([("a", True), ("b", False), ("c", 2.0), ("d", "3"), ("e", None)], {})
        # Descartar solo el evento inválido, sin borrar ni interrumpir la suma.
        self.comprobar(
            [("arte", 2), ("arte", True), ("arte", 4), ("cine", None), ("cine", 0)],
            {"arte": 6, "cine": 0},
        )

    def test_limites(self):
        self.comprobar([("x", -1), ("y", 0), ("z", 5), ("z", -2)], {"y": 0, "z": 5})
        # Un cero conserva la suma anterior de la categoría.
        self.comprobar([("arte", 3), ("arte", 0), ("cine", 1)], {"arte": 3, "cine": 1})


if __name__ == "__main__":
    resumen = run_path(str(Path(sys.argv.pop(1)).resolve()))["resumen"]
    unittest.main()
