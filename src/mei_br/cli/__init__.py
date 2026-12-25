"""Interface CLI (`mei-br`) construída com Click e saída opcional em JSON."""

from __future__ import annotations

import click

from mei_br import __version__
from mei_br.cli.auditoria import raio_x, validar_xml
from mei_br.cli.mei_core import (
    cnae,
    compras_publicas,
    desenquadramento,
    funcionario,
    perdao,
    preco_nfse,
)
from mei_br.cli.meta import demo, params, serve
from mei_br.cli.operacional import (
    calendario,
    canais,
    capital_giro,
    conflitos,
    credito,
    exportar_produtos,
    guia,
    importar,
    previdencia,
    rescisao,
)
from mei_br.cli.tributario import (
    exportacao,
    fator_r,
    irpf,
    nanoempreendedor,
    parcelamento,
    reforma_me,
    retirada_socios,
    segregacao_pgdas,
    simples_presumido,
)


@click.group(help="Motor determinístico, offline e zero-PII para MEI e ME no Brasil.")
@click.version_option(version=__version__, prog_name="mei-br")
def main() -> None:
    """Grupo principal da CLI `mei-br`."""


for _command in (
    params,
    demo,
    cnae,
    desenquadramento,
    perdao,
    funcionario,
    preco_nfse,
    compras_publicas,
    irpf,
    fator_r,
    previdencia,
    reforma_me,
    exportacao,
    conflitos,
    credito,
    guia,
    segregacao_pgdas,
    simples_presumido,
    nanoempreendedor,
    retirada_socios,
    parcelamento,
    canais,
    rescisao,
    calendario,
    capital_giro,
    validar_xml,
    raio_x,
    importar,
    exportar_produtos,
    serve,
):
    main.add_command(_command)


__all__ = ["main"]
