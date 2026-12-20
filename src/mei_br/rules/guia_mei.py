"""Ferramenta 15: Guia Interativo Anti-Golpe (Abrir, Alterar, Migrar MEI->ME ou Baixar)."""

from __future__ import annotations

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import ZERO, format_brl, quantize_brl
from mei_br.models import (
    GuiaOperacaoMeiInput,
    GuiaOperacaoMeiResult,
    RetencaoDocumentalItem,
)
from mei_br.params import StatutoryParams

_URL_QUERO_SER_MEI = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/quero-ser-mei"
_URL_ALTERAR_MEI = (
    "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/"
    "atualizacao-cadastral-de-mei"
)
_URL_BAIXAR_MEI = (
    "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/baixa-de-mei"
)
_URL_REDESIM = "https://www.gov.br/empresas-e-negocios/pt-br/redesim"
_URL_PGMEI = (
    "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao"
)
_URL_DASN_SIMEI = (
    "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/"
    "Identificacao"
)
_URL_DESENQ_SIMEI = (
    "https://www8.receita.fazenda.gov.br/SimplesNacional/Servicos/Grupo.aspx?grp=t&area=2"
)
_URL_NFSE = "https://www.nfse.gov.br/EmissorNacional"
_URL_REGULARIZE = "https://www.regularize.pgfn.gov.br/"
_URL_GOVBR_CONTA = "https://www.gov.br/governodigital/pt-br/identidade/conta-gov-br"
_URL_LC123 = "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm"
_URL_CGSN140 = "https://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=92278"
_URL_CTN = "https://www.planalto.gov.br/ccivil_03/leis/l5172compilado.htm"

_SINAIS_DE_GOLPE: list[str] = [
    (
        "Anúncio patrocinado levando para site terminado em .com, .com.br, .net ou .org "
        "imitando cores e brasão do governo."
    ),
    (
        "Cobrança via Pix, boleto ou cartão de R$ 150,00 a R$ 500,00 para formalizar, alterar "
        "CNAE/endereço, desenquadrar ou emitir baixa do MEI."
    ),
    (
        "E-mail, SMS ou WhatsApp cobrando 'Taxa Associativa', 'Contribuição Sindical "
        "Obrigatória' ou 'Registro Empresarial' após abrir ou alterar o CNPJ."
    ),
    (
        "Solicitação de senha da conta Gov.br ou envio de código SMS para terceiros por "
        "chat ou telefone."
    ),
    (
        "Guia DAS fora do PGMEI oficial: confira sempre o endereço terminado em .gov.br "
        "antes de gerar ou pagar qualquer boleto."
    ),
]


def evaluate_guia_operacao_mei(
    inp: GuiaOperacaoMeiInput,
    params: StatutoryParams,
) -> GuiaOperacaoMeiResult:
    """Retorna fluxo oficial .gov.br, alerta anti-golpe e retenção documental legal."""
    valor_taxa = quantize_brl(inp.valor_taxa_cobrada_brl)
    alerta_golpe_ativo = inp.recebeu_cobranca_taxa_abertura_ou_baixa or valor_taxa > ZERO

    if alerta_golpe_ativo and valor_taxa > ZERO:
        mensagem_antigolpe = (
            f"GOLPE CONFIRMADO: NÃO pague a cobrança de {format_brl(valor_taxa)}! "
            "Abrir, alterar ou baixar o MEI e solicitar o desenquadramento SIMEI tem "
            "custo oficial de R$ 0,00 no Portal do Empreendedor (.gov.br)."
        )
    elif alerta_golpe_ativo:
        mensagem_antigolpe = (
            "GOLPE DETECTADO: Desconsidere boletos, links patrocinados ou taxas privadas "
            "de intermediação/contribuição associativa. Todo o procedimento oficial do "
            "MEI no Portal .gov.br custa R$ 0,00."
        )
    else:
        mensagem_antigolpe = (
            "Navegação segura: utilize exclusivamente endereços terminados em .gov.br com "
            "sua conta Gov.br (Prata ou Ouro). Sites privados cobram R$ 200 a R$ 500 por "
            "algo gratuito."
        )

    retencao_documental: list[RetencaoDocumentalItem] = [
        RetencaoDocumentalItem(
            documento="Guias DAS pagas e comprovantes de parcelamento PGMEI/PGFN",
            prazo_guarda_anos=5,
            base_legal="CTN art. 173 e 174; Res. CGSN nº 140/2018",
            observacao=(
                "Guarde por 5 anos contados do primeiro dia do exercício seguinte para "
                "comprovar contribuição INSS e evitar cobrança em duplicidade."
            ),
        ),
        RetencaoDocumentalItem(
            documento="DASN-SIMEI (anual e Extinção) + Relatórios Mensais (Anexo X)",
            prazo_guarda_anos=5,
            base_legal="Res. CGSN nº 140/2018, art. 106 e art. 109",
            observacao=(
                "Mantenha recibos de entrega e relatórios mensais com notas de compras e "
                "vendas arquivados em PDF/nuvem."
            ),
        ),
        RetencaoDocumentalItem(
            documento="Notas Fiscais de venda/serviço (NFS-e/NF-e) e compras",
            prazo_guarda_anos=5,
            base_legal="LC nº 123/2006, art. 26 par. 1º",
            observacao=(
                "Necessário para comprovar receita dentro do teto e compras abaixo de 80% "
                "da receita bruta."
            ),
        ),
        RetencaoDocumentalItem(
            documento="CCMEI, Certidão de Baixa ou Termo de Desenquadramento SIMEI",
            prazo_guarda_anos=5,
            base_legal="LC nº 123/2006, art. 4º; Res. CGSIM nº 48/2018",
            observacao=(
                "Comprova abertura, alterações cadastrais ou data exata da baixa na RFB; "
                "recomenda-se guarda permanente."
            ),
        ),
    ]
    if inp.possui_empregado:
        retencao_documental.append(
            RetencaoDocumentalItem(
                documento="eSocial, guias FGTS, recibos salariais, férias e rescisão",
                prazo_guarda_anos=5,
                base_legal="CF art. 7º XXIX; Lei nº 8.036/1990 (STF ARE 709.212)",
                observacao=(
                    "Prazo trabalhista de 5 anos após o desligamento (rescisão deve ocorrer "
                    "no eSocial antes de baixar o CNPJ)."
                ),
            )
        )

    alertas: list[str] = []
    if alerta_golpe_ativo:
        alertas.append(
            "GOLPE ATIVO: Feche sites não terminados em .gov.br, não pague boletos de "
            "intermediários e confira suas obrigações diretamente no Portal do Empreendedor."
        )

    if inp.operacao == "abrir_mei":
        titulo_fluxo = "Abrir MEI (Formalização Gratuita 100% Online)"
        requer_contador = False
        portal_principal = _URL_QUERO_SER_MEI
        requisitos = [
            "Conta Gov.br com selo Prata ou Ouro (validação facial ou banco credenciado).",
            "Título de eleitor ou número dos recibos de IRPF dos últimos 2 anos.",
            (
                "Conferência prévia das ocupações permitidas no Anexo XI e da regra "
                "municipal de alvará."
            ),
            "Não ser titular, sócio ou administrador de outra empresa, nem servidor federal.",
        ]
        prazos = [
            StatutoryDeadline(
                descricao="Vencimento do primeiro DAS mensal após a abertura",
                prazo_quantidade=20,
                unidade="dias_corridos",
                base_legal="Res. CGSN nº 140/2018, art. 40 (dia 20 do mês seguinte)",
            ),
            StatutoryDeadline(
                descricao="Entrega da primeira DASN-SIMEI anual (ano seguinte à abertura)",
                prazo_quantidade=5,
                unidade="meses",
                base_legal="Res. CGSN nº 140/2018, art. 109 (até 31 de maio do ano seguinte)",
            ),
        ]
        passos = [
            ActionStep(
                ordem=1,
                canal="Portal Gov.br - Conta Prata ou Ouro",
                acao=(
                    "Elevar o nível da conta Gov.br para Prata ou Ouro pelo app Gov.br ou "
                    "internet banking antes de iniciar a inscrição."
                ),
                documentos_sugeridos=["CPF", "Biometria facial no app Gov.br ou banco"],
                url_oficial=_URL_GOVBR_CONTA,
            ),
            ActionStep(
                ordem=2,
                canal="Portal do Empreendedor (.gov.br) - Quero ser MEI",
                acao=(
                    "Preencher ocupações principal e secundárias (até 15 secundárias do "
                    "Anexo XI), endereço e emitir na hora o CNPJ e o CCMEI com custo R$ 0,00."
                ),
                documentos_sugeridos=[
                    "CEP residencial/comercial",
                    "Código da ocupação Anexo XI",
                ],
                url_oficial=_URL_QUERO_SER_MEI,
            ),
            ActionStep(
                ordem=3,
                canal="Emissor Nacional NFS-e (.gov.br) / SEFAZ Estadual",
                acao=(
                    "Habilitar o Emissor Nacional de NFS-e (se serviços — novo layout "
                    "pós-07/12/2026, NT 009; cancelamento gratuito em nfse.gov.br/EmissorNacional) "
                    "ou credenciar NF-e na SEFAZ estadual (se comércio) e baixar os DAS apenas "
                    "no PGMEI."
                ),
                documentos_sugeridos=["CCMEI em PDF"],
                url_oficial=_URL_NFSE,
            ),
        ]
        alertas.append(
            "Abertura gratuita: a inscrição e o CCMEI saem imediatamente sem pagamento de "
            "nenhuma taxa; o único tributo oficial passa a ser o DAS mensal a partir do "
            "mês da abertura."
        )
        if inp.possui_dividas_das:
            alertas.append(
                "Histórico de dívidas de CNPJ anterior: regularize eventuais pendências no "
                "PGMEI ou PGFN Regularize em paralelo para manter CND negativa."
            )

    elif inp.operacao == "alterar_mei":
        titulo_fluxo = "Alterar Dados do MEI (CNAE, Endereço, Telefone ou Nome Fantasia)"
        requer_contador = False
        portal_principal = _URL_ALTERAR_MEI
        requisitos = [
            "Conta Gov.br Prata ou Ouro do titular do MEI.",
            "Código correto das novas ocupações do Anexo XI (até 1 principal + 15 secundárias).",
            "Verificação prévia na prefeitura se mudança de endereço ou atividade exige alvará.",
        ]
        prazos = [
            StatutoryDeadline(
                descricao="Atualização imediata do CCMEI e cadastro CNPJ/Redesim",
                prazo_quantidade=1,
                unidade="dias_uteis",
                base_legal="Res. CGSIM nº 48/2018 (alteração cadastral eletrônica integrada)",
            ),
        ]
        passos = [
            ActionStep(
                ordem=1,
                canal="Portal do Empreendedor (.gov.br) - Atualização Cadastral",
                acao=(
                    "Acessar 'Já sou MEI' -> 'Atualização Cadastral' -> 'Alterar dados' com "
                    "Gov.br e atualizar CNAEs, endereço, capital social ou nome fantasia."
                ),
                documentos_sugeridos=["Conta Gov.br Prata/Ouro", "CEP do novo endereço"],
                url_oficial=_URL_ALTERAR_MEI,
            ),
            ActionStep(
                ordem=2,
                canal="Redesim / Cadastro Municipal ou Estadual",
                acao=(
                    "Conferir na Redesim e na prefeitura/SEFAZ se a troca de CNAE ou endereço "
                    "altera enquadramento de ISS/ICMS ou exige atualização do alvará."
                ),
                documentos_sugeridos=["Novo CCMEI atualizado"],
                url_oficial=_URL_REDESIM,
            ),
            ActionStep(
                ordem=3,
                canal="Emissor Nacional NFS-e (.gov.br)",
                acao=(
                    "Se houver inclusão de serviços, conferir cTribNac e cNBS habilitados "
                    "no novo layout pós-07/12/2026 (NT 009; MEI usa opSimpNac = 2). Erros "
                    "e cancelamentos ('Notas Emitidas > Cancelar NFS-e') são feitos "
                    "gratuitamente em nfse.gov.br/EmissorNacional."
                ),
                documentos_sugeridos=["CNAE/Anexo XI atualizado no CCMEI"],
                url_oficial=_URL_NFSE,
            ),
        ]
        if inp.possui_inscricao_municipal_ou_estadual:
            alertas.append(
                "Inscrição Municipal/Estadual ativa: após salvar no Portal do Empreendedor, "
                "verifique a sincronização automática na Prefeitura e na SEFAZ antes de "
                "emitir notas."
            )
        if inp.possui_dividas_das:
            alertas.append(
                "Débitos no DAS não bloqueiam alterações cadastrais no Portal do "
                "Empreendedor, mas devem ser regularizados no PGMEI."
            )

    elif inp.operacao == "migrar_mei_para_me":
        titulo_fluxo = "Migrar de MEI para ME (Desenquadramento SIMEI + Simples Nacional)"
        requer_contador = True
        portal_principal = _URL_DESENQ_SIMEI
        requisitos = [
            "Apuração do motivo (opção voluntária, excesso, ocupação vedada, filial ou sócio).",
            "Código de acesso do Simples Nacional ou conta Gov.br com nível Prata/Ouro.",
            "Contratação de contabilidade obrigatória após sair do MEI (LC 123 art. 27).",
        ]
        prazos = [
            StatutoryDeadline(
                descricao=(
                    "Comunicação obrigatória de desenquadramento SIMEI por fato superveniente "
                    "ou excesso de receita"
                ),
                prazo_quantidade=1,
                unidade="meses",
                base_legal=(
                    "LC nº 123/2006 art. 18-A par. 7º (até o último dia útil do mês "
                    "subsequente ao evento)"
                ),
            ),
            StatutoryDeadline(
                descricao="Início da apuração mensal no PGDAS-D como Microempresa",
                prazo_quantidade=20,
                unidade="dias_corridos",
                base_legal="Res. CGSN nº 140/2018 (vencimento até o dia 20 do mês seguinte)",
            ),
        ]
        passos = [
            ActionStep(
                ordem=1,
                canal="Portal do Simples Nacional (.gov.br) - Desenquadramento SIMEI",
                acao=(
                    "Acessar 'SIMEI - Serviços' -> 'Desenquadramento do SIMEI' e registrar o "
                    "motivo oficial (por opção ou obrigatório). O protocolo no portal "
                    "custa R$ 0,00."
                ),
                documentos_sugeridos=["Conta Gov.br ou Certificado Digital"],
                url_oficial=_URL_DESENQ_SIMEI,
            ),
            ActionStep(
                ordem=2,
                canal="Redesim / Junta Comercial (.gov.br)",
                acao=(
                    "Atualizar o porte para ME (Microempresa) e o requerimento de empresário "
                    "ou contrato social (SLU) na Junta Comercial com apoio contábil."
                ),
                documentos_sugeridos=[
                    "Termo de Desenquadramento do SIMEI",
                    "Documento societário",
                ],
                url_oficial=_URL_REDESIM,
            ),
            ActionStep(
                ordem=3,
                canal="Receita Federal - PGDAS-D e Certificado Digital",
                acao=(
                    "Transmitir a DASN-SIMEI referente ao período ainda como MEI e iniciar "
                    "a apuração mensal no PGDAS-D (Anexos I a V)."
                ),
                documentos_sugeridos=["Livro-Caixa Anexo X do período MEI", "DASN-SIMEI"],
                url_oficial=_URL_DASN_SIMEI,
            ),
        ]
        alertas.append(
            "O pedido no Portal do Simples Nacional custa R$ 0,00, porém a partir dos efeitos "
            "da migração para ME torna-se obrigatória a escrituração contábil/PGDAS-D com "
            "contador e eventual emissão de e-CNPJ."
        )
        if inp.possui_empregado:
            alertas.append(
                "Empregado ativo na migração: atualize o cadastro do trabalhador e alíquotas "
                "no eSocial do regime ME sem rescindir contratos vigentes."
            )
        if inp.possui_dividas_das:
            alertas.append(
                "Pendências de DAS do período MEI permanecem exigíveis e podem impedir "
                "permanência no Simples Nacional se houver edital de exclusão."
            )

    else:  # baixar_mei
        titulo_fluxo = "Baixar / Encerrar MEI Definitivamente (Extinção + DASN Especial)"
        requer_contador = False
        portal_principal = _URL_BAIXAR_MEI
        requisitos = [
            "Conta Gov.br Prata ou Ouro vinculada ao CPF do titular.",
            "Apuração do faturamento total do ano até a data da baixa para a DASN Especial.",
            (
                "Quitação e rescisão no eSocial caso haja empregado registrado."
                if inp.possui_empregado
                else "Confirmação de ausência de vínculo empregatício ativo no eSocial."
            ),
        ]
        prazos = [
            StatutoryDeadline(
                descricao="DASN-SIMEI Especial (Extinção) se baixado entre Maio e Dezembro",
                prazo_quantidade=1,
                unidade="meses",
                base_legal=(
                    "Res. CGSN nº 140/2018 art. 109 par. 1º I (último dia do mês seguinte "
                    "ao evento)"
                ),
            ),
            StatutoryDeadline(
                descricao="DASN-SIMEI Especial (Extinção) se baixado entre Janeiro e Abril",
                prazo_quantidade=6,
                unidade="meses",
                base_legal="Res. CGSN nº 140/2018 art. 109 par. 1º II (até 30 de junho)",
            ),
        ]
        passos = [
            ActionStep(
                ordem=1,
                canal="Portal do Empreendedor (.gov.br) - Baixa de MEI",
                acao=(
                    "Acessar 'Já sou MEI' -> 'Baixa da Empresa', autenticar com Gov.br "
                    "Prata/Ouro, confirmar o encerramento definitivo e salvar a Certidão de "
                    "Baixa (CCMEI)."
                ),
                documentos_sugeridos=["Conta Gov.br Prata/Ouro"],
                url_oficial=_URL_BAIXAR_MEI,
            ),
            ActionStep(
                ordem=2,
                canal=("Portal DASN-SIMEI (.gov.br) - Declaração de Situação Especial (Extinção)"),
                acao=(
                    "Entregar obrigatoriamente a DASN-SIMEI marcando 'Situação Especial "
                    "(Extinção)' com a receita até a data da baixa para evitar multa MAED."
                ),
                documentos_sugeridos=[
                    "Total de receitas até a baixa (Anexo X)",
                    "Certidão de Baixa",
                ],
                url_oficial=_URL_DASN_SIMEI,
            ),
            ActionStep(
                ordem=3,
                canal="PGMEI / PGFN Regularize (.gov.br)",
                acao=(
                    "Emitir ou parcelar guias DAS remanescentes dos meses anteriores à "
                    "baixa; os débitos seguem vinculados ao CPF do titular após a extinção."
                ),
                documentos_sugeridos=["Certidão de Baixa", "Guias pendentes PGMEI"],
                url_oficial=_URL_REGULARIZE if inp.possui_dividas_das else _URL_PGMEI,
            ),
        ]
        if inp.possui_dividas_das:
            alertas.append(
                "ATENÇÃO DÍVIDAS DAS: Débitos em aberto NÃO impedem a baixa gratuita do CNPJ, "
                "porém NÃO são apagados pela extinção e passam a ser cobrados diretamente no "
                "CPF do titular (PGMEI / PGFN Regularize)."
            )
        if inp.possui_empregado:
            alertas.append(
                "ATENÇÃO EMPREGADO ATIVO: Formalize a rescisão trabalhista, pague guias de "
                "FGTS/INSS e encerre o vínculo no eSocial antes ou na data da baixa do MEI."
            )
        if inp.possui_inscricao_municipal_ou_estadual:
            alertas.append(
                "Inscrição Municipal/Estadual: confira com a Prefeitura e SEFAZ se a baixa "
                "integrada pela Redesim encerrou também a inscrição local sem pendências."
            )

    fundamento = [
        LegalCitation(
            norma="Lei Complementar nº 123/2006 (Estatuto ME/EPP e SIMEI)",
            dispositivo="Art. 4º par. 3º e 3º-A (isenção de taxas de abertura/alteração/baixa)",
            url_oficial=_URL_LC123,
            resumo=(
                "Proíbe a cobrança de taxas, emolumentos e demais custos no registro, "
                "alteração e baixa do MEI."
            ),
        ),
        LegalCitation(
            norma="Resolução CGSN nº 140/2018 (Regulamento Simples Nacional / SIMEI)",
            dispositivo="Art. 106, art. 109 e art. 115 (DASN normal/extinção e saída)",
            url_oficial=_URL_CGSN140,
            resumo=(
                "Define obrigações acessórias, prazos da DASN-SIMEI de situação especial "
                "e regras de guarda documental."
            ),
        ),
        LegalCitation(
            norma="Código Tributário Nacional - Lei nº 5.172/1966",
            dispositivo="Art. 173 e art. 174 (decadência e prescrição quinquenal)",
            url_oficial=_URL_CTN,
            resumo=(
                "Fixa o prazo de 5 anos para constituição e cobrança de créditos tributários, "
                "justificando a guarda documental mínima."
            ),
        ),
    ]

    return GuiaOperacaoMeiResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        operacao=inp.operacao,
        titulo_fluxo=titulo_fluxo,
        custo_oficial_portal_brl=ZERO,
        requer_contador=requer_contador,
        portal_principal_url=portal_principal,
        alerta_golpe_ativo=alerta_golpe_ativo,
        mensagem_antigolpe=mensagem_antigolpe,
        sinais_de_golpe=list(_SINAIS_DE_GOLPE),
        requisitos_previos=requisitos,
        retencao_documental=retencao_documental,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_guia_operacao_mei"]
