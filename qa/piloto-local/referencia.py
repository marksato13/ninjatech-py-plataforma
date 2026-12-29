"""Control positivo del evaluador. No entregar a los agentes."""


def resumen(eventos):
    total = {}
    for nombre, valor in eventos:
        categoria = nombre.strip().lower()
        if categoria and type(valor) is int and valor >= 0:
            total[categoria] = total.get(categoria, 0) + valor
    return total
