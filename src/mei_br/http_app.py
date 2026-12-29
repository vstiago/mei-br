"""Servidor ASGI Starlette: MCP Streamable HTTP + API REST zero-PII + Web UI estática."""

from __future__ import annotations

import json
import logging
import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date
from importlib import resources
from pathlib import Path
from typing import TYPE_CHECKING, Any

try:
    import uvicorn
    from starlette.applications import Starlette
    from starlette.datastructures import MutableHeaders
    from starlette.middleware import Middleware
    from starlette.middleware.cors import CORSMiddleware
    from starlette.requests import Request
    from starlette.responses import HTMLResponse, JSONResponse, Response
    from starlette.routing import BaseRoute, Mount, Route
    from starlette.staticfiles import StaticFiles
    from starlette.types import ASGIApp, Message, Receive, Scope, Send
except ImportError as exc:
    raise ImportError(
        "Servidor HTTP requer o extra opcional 'http'. Instale com: pip install 'mei-br[http]'"
    ) from exc

from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, ValidationError

from mei_br import __version__
from mei_br.engine import (
    run_calendario_obrigacoes,
    run_capital_giro_split,
    run_cnae_mei,
    run_compras_publicas_mei,
    run_conflitos_mei,
    run_credito_oficial_mei,
    run_desenquadramento_mei,
    run_exportacao_produtos,
    run_exportacao_servicos,
    run_fator_r_me,
    run_funcionario_mei,
    run_guia_operacao_mei,
    run_importacao_produtos,
    run_irpf_mei,
    run_nanoempreendedor_mei_me,
    run_parcelamento_dividas,
    run_perdao_dividas_mei,
    run_preco_nfse_mei,
    run_previdencia_mei,
    run_raio_x,
    run_reforma_tributaria_me,
    run_rescisao_equipe,
    run_retirada_socios_me,
    run_segregacao_pgdas,
    run_simples_vs_presumido,
    run_unit_economics_difal,
    run_validador_xml,
)
from mei_br.mcp_server import create_mcp_server
from mei_br.models import (
    CalendarioObrigacoesInput,
    CapitalGiroSplitInput,
    CnaeLookupInput,
    ComprasPublicasInput,
    ConflitosMeiInput,
    CreditoOficialInput,
    DesenquadramentoInput,
    ExportacaoProdutosInput,
    ExportacaoServicosInput,
    FatorRInput,
    FuncionarioMeiInput,
    GuiaOperacaoMeiInput,
    ImportacaoProdutosInput,
    IrpfMeiInput,
    NanoempreendedorInput,
    ParcelamentoDividasInput,
    PerdaoDividasInput,
    PrecoNfseInput,
    PrevidenciaMeiInput,
    RaioXInput,
    ReformaTributariaMeInput,
    RescisaoEquipeInput,
    RetiradaSociosMeInput,
    SegregacaoPgdasInput,
    SimplesVsPresumidoInput,
    UnitEconomicsDifalInput,
    ValidadorXmlInput,
)
from mei_br.openapi_spec import build_openapi_schema, render_docs_html
from mei_br.params import list_parameter_versions, load_params

MAX_JSON_BODY_BYTES = 131_072
logger = logging.getLogger(__name__)


class _PayloadTooLargeError(Exception):
    """Exceção lançada quando o corpo JSON ultrapassa o limite seguro."""


class _SecurityHeadersMiddleware:
    """Adiciona cabeçalhos de segurança, CSP, cache no-store e teto de corpo em /mcp."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = str(scope.get("path", ""))
        method = str(scope.get("method", "GET")).upper()
        no_store = path.startswith("/api/") or path == "/mcp" or path.startswith("/mcp/")
        enforce_mcp_cap = method == "POST" and (path == "/mcp" or path.startswith("/mcp/"))
        csp = (
            "default-src 'none'; frame-ancestors 'none'"
            if no_store
            else (
                "default-src 'self'; "
                "script-src 'self'; "
                "style-src 'self' 'unsafe-inline'; "
                "font-src 'self'; "
                "img-src 'self' data:; "
                "connect-src 'self'; "
                "base-uri 'self'; "
                "form-action 'self'; "
                "frame-ancestors 'none'"
            )
        )

        async def _send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.setdefault("x-content-type-options", "nosniff")
                headers.setdefault("referrer-policy", "no-referrer")
                headers.setdefault("x-frame-options", "DENY")
                headers.setdefault("x-robots-tag", "noindex, nofollow")
                headers.setdefault(
                    "permissions-policy",
                    "geolocation=(), microphone=(), camera=(), payment=()",
                )
                headers.setdefault("content-security-policy", csp)
                if no_store:
                    headers["cache-control"] = "no-store"
            await send(message)

        if enforce_mcp_cap:
            raw_headers = dict(scope.get("headers") or ())
            cl_raw = raw_headers.get(b"content-length")
            if cl_raw is not None:
                try:
                    if int(cl_raw.decode("ascii")) > MAX_JSON_BODY_BYTES:
                        resp = JSONResponse(
                            {
                                "error": "payload_too_large",
                                "detail": (
                                    f"Corpo MCP excede o limite de {MAX_JSON_BODY_BYTES} bytes."
                                ),
                            },
                            status_code=413,
                        )
                        await resp(scope, receive, _send_wrapper)
                        return
                except (ValueError, UnicodeDecodeError):
                    pass

            seen_bytes = 0

            async def _limited_receive() -> Message:
                nonlocal seen_bytes
                msg = await receive()
                if msg["type"] == "http.request":
                    body = msg.get("body", b"")
                    seen_bytes += len(body)
                    if seen_bytes > MAX_JSON_BODY_BYTES:
                        raise _PayloadTooLargeError(
                            f"Corpo MCP excede o limite de {MAX_JSON_BODY_BYTES} bytes."
                        )
                return msg

            try:
                await self.app(scope, _limited_receive, _send_wrapper)
            except _PayloadTooLargeError as exc:
                resp = JSONResponse(
                    {"error": "payload_too_large", "detail": str(exc)},
                    status_code=413,
                )
                await resp(scope, receive, _send_wrapper)
            return

        await self.app(scope, receive, _send_wrapper)


def _parse_query_date(request: Request) -> date | None:
    raw = request.query_params.get("data_referencia")
    if raw is None or not raw.strip():
        return None
    try:
        return date.fromisoformat(raw.strip())
    except ValueError as exc:
        raise ValueError(
            f"Parâmetro 'data_referencia' inválido: '{raw}'. Use o formato ISO YYYY-MM-DD."
        ) from exc


async def _read_json_body(request: Request, max_bytes: int = MAX_JSON_BODY_BYTES) -> Any:
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            if int(content_length) > max_bytes:
                raise _PayloadTooLargeError(
                    f"Corpo da requisição excede o limite de {max_bytes} bytes."
                )
        except ValueError:
            pass

    chunks: list[bytes] = []
    total_size = 0
    async for chunk in request.stream():
        total_size += len(chunk)
        if total_size > max_bytes:
            raise _PayloadTooLargeError(
                f"Corpo da requisição excede o limite de {max_bytes} bytes."
            )
        chunks.append(chunk)

    raw_bytes = b"".join(chunks)
    if not raw_bytes.strip():
        raise ValueError("Corpo JSON vazio.")
    try:
        return json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"JSON inválido: {exc}") from exc


def _sanitize_validation_errors(exc: ValidationError) -> list[dict[str, Any]]:
    """Remove valores de entrada (`input`) para jamais refletir PII rejeitado na resposta HTTP."""
    return [
        {
            "loc": [part if isinstance(part, int) else str(part) for part in err["loc"]],
            "msg": str(err["msg"]),
            "type": str(err["type"]),
        }
        for err in exc.errors()
    ]


def _make_tool_endpoint[InputT: BaseModel, OutputT: BaseModel](
    input_cls: type[InputT],
    runner: Callable[[InputT, date | None], OutputT],
) -> Callable[[Request], Any]:
    async def _endpoint(request: Request) -> Response:
        try:
            ref_date = _parse_query_date(request)
            raw_data = await _read_json_body(request)
            model = input_cls.model_validate(raw_data)
            result = runner(model, ref_date)
            return JSONResponse(result.model_dump(mode="json"))
        except _PayloadTooLargeError as exc:
            return JSONResponse({"error": "payload_too_large", "detail": str(exc)}, status_code=413)
        except ValidationError as exc:
            return JSONResponse(
                {"error": "validation_error", "detail": _sanitize_validation_errors(exc)},
                status_code=422,
            )
        except (ValueError, ArithmeticError) as exc:
            return JSONResponse({"error": "bad_request", "detail": str(exc)}, status_code=400)

    return _endpoint


def _parse_csv_env(name: str) -> list[str]:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return []
    return [item.strip() for item in raw.split(",") if item.strip()]


def _resolve_web_dir(web_dir: Path | str | None) -> Path | None:
    if web_dir is not None:
        candidate = Path(web_dir)
        return candidate if candidate.is_dir() else None
    env_dir = os.environ.get("MEI_BR_WEB_DIR", "").strip()
    if env_dir:
        candidate = Path(env_dir)
        return candidate if candidate.is_dir() else None
    repo_web = Path(__file__).resolve().parents[2] / "web"
    return repo_web if repo_web.is_dir() else None


def _build_transport_security(allowed_hosts: list[str] | None) -> TransportSecuritySettings:
    hosts = allowed_hosts if allowed_hosts is not None else _parse_csv_env("MEI_BR_ALLOWED_HOSTS")
    if hosts:
        return TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=hosts,
        )
    return TransportSecuritySettings(enable_dns_rebinding_protection=False)


def create_http_app(
    *,
    serve_web: bool = True,
    web_dir: Path | str | None = None,
    allowed_hosts: list[str] | None = None,
) -> Starlette:
    """Constrói a aplicação ASGI Starlette com API REST, MCP Streamable HTTP e Web UI."""
    openapi_doc = build_openapi_schema(__version__)
    docs_html = render_docs_html(__version__)
    transport_security = _build_transport_security(allowed_hosts)
    mcp_srv = create_mcp_server()
    mcp_http_app = mcp_srv.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        json_response=True,
        transport_security=transport_security,
        host="0.0.0.0",
    )

    @asynccontextmanager
    async def lifespan(_app: Starlette) -> AsyncIterator[None]:
        async with mcp_srv.session_manager.run():
            yield

    async def _health_endpoint(_request: Request) -> Response:
        return JSONResponse(
            {
                "status": "ok",
                "service": "mei-br",
                "version": __version__,
                "zero_pii": True,
                "versoes_normativas": [v.version for v in list_parameter_versions()],
            }
        )

    async def _params_endpoint(request: Request) -> Response:
        try:
            ref_date = _parse_query_date(request)
            active = load_params(ref_date)
        except ValueError as exc:
            return JSONResponse({"error": "bad_request", "detail": str(exc)}, status_code=400)
        return JSONResponse(
            {
                "vigente": active.model_dump(mode="json"),
                "versoes_disponiveis": [
                    v.model_dump(mode="json") for v in list_parameter_versions()
                ],
            }
        )

    async def _openapi_endpoint(_request: Request) -> Response:
        return JSONResponse(openapi_doc)

    async def _docs_endpoint(_request: Request) -> Response:
        return HTMLResponse(docs_html)

    def _make_package_json_endpoint(filename: str) -> Callable[[Request], Any]:
        payload_bytes = resources.files("mei_br.data").joinpath(filename).read_bytes()

        async def _endpoint(_request: Request) -> Response:
            return Response(content=payload_bytes, media_type="application/json; charset=utf-8")

        return _endpoint

    async def _discovery_endpoint(_request: Request) -> Response:
        return JSONResponse(
            {
                "service": "mei-br",
                "version": __version__,
                "zero_pii": True,
                "endpoints": {
                    "health": "/health",
                    "openapi": "/openapi.json",
                    "docs": "/docs",
                    "mcp": "/mcp",
                    "params": "/api/v1/params",
                    "cnae": "/api/v1/cnae",
                    "desenquadramento": "/api/v1/desenquadramento",
                    "perdao": "/api/v1/perdao",
                    "funcionario": "/api/v1/funcionario",
                    "preco_nfse": "/api/v1/preco-nfse",
                    "compras_publicas": "/api/v1/compras-publicas",
                    "irpf_mei": "/api/v1/irpf-mei",
                    "fator_r": "/api/v1/fator-r",
                    "previdencia": "/api/v1/previdencia",
                    "reforma_tributaria": "/api/v1/reforma-tributaria",
                    "exportacao_servicos": "/api/v1/exportacao-servicos",
                    "conflitos_mei": "/api/v1/conflitos-mei",
                    "credito_mei": "/api/v1/credito-mei",
                    "guia_mei": "/api/v1/guia-mei",
                    "segregacao_pgdas": "/api/v1/segregacao-pgdas",
                    "simples_vs_presumido": "/api/v1/simples-vs-presumido",
                    "nanoempreendedor": "/api/v1/nanoempreendedor",
                    "retirada_socios_me": "/api/v1/retirada-socios-me",
                    "parcelamento_dividas": "/api/v1/parcelamento-dividas",
                    "unit_economics_difal": "/api/v1/unit-economics-difal",
                    "rescisao_equipe": "/api/v1/rescisao-equipe",
                    "calendario_obrigacoes": "/api/v1/calendario-obrigacoes",
                    "capital_de_giro_split": "/api/v1/capital-de-giro-split",
                    "validador_xml": "/api/v1/validador-xml",
                    "raio_x": "/api/v1/raio-x",
                    "importacao_produtos": "/api/v1/importacao-produtos",
                    "exportacao_produtos": "/api/v1/exportacao-produtos",
                },
            }
        )

    routes: list[BaseRoute] = [
        Route("/health", endpoint=_health_endpoint, methods=["GET"]),
        Route("/openapi.json", endpoint=_openapi_endpoint, methods=["GET"]),
        Route("/docs", endpoint=_docs_endpoint, methods=["GET"]),
        Route("/api/v1/params", endpoint=_params_endpoint, methods=["GET"]),
        Route(
            "/api/v1/cnae",
            endpoint=_make_tool_endpoint(CnaeLookupInput, run_cnae_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/desenquadramento",
            endpoint=_make_tool_endpoint(DesenquadramentoInput, run_desenquadramento_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/perdao",
            endpoint=_make_tool_endpoint(PerdaoDividasInput, run_perdao_dividas_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/funcionario",
            endpoint=_make_tool_endpoint(FuncionarioMeiInput, run_funcionario_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/preco-nfse",
            endpoint=_make_tool_endpoint(PrecoNfseInput, run_preco_nfse_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/compras-publicas",
            endpoint=_make_tool_endpoint(ComprasPublicasInput, run_compras_publicas_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/irpf-mei",
            endpoint=_make_tool_endpoint(IrpfMeiInput, run_irpf_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/fator-r",
            endpoint=_make_tool_endpoint(FatorRInput, run_fator_r_me),
            methods=["POST"],
        ),
        Route(
            "/api/v1/previdencia",
            endpoint=_make_tool_endpoint(PrevidenciaMeiInput, run_previdencia_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/reforma-tributaria",
            endpoint=_make_tool_endpoint(ReformaTributariaMeInput, run_reforma_tributaria_me),
            methods=["POST"],
        ),
        Route(
            "/api/v1/exportacao-servicos",
            endpoint=_make_tool_endpoint(ExportacaoServicosInput, run_exportacao_servicos),
            methods=["POST"],
        ),
        Route(
            "/api/v1/conflitos-mei",
            endpoint=_make_tool_endpoint(ConflitosMeiInput, run_conflitos_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/credito-mei",
            endpoint=_make_tool_endpoint(CreditoOficialInput, run_credito_oficial_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/guia-mei",
            endpoint=_make_tool_endpoint(GuiaOperacaoMeiInput, run_guia_operacao_mei),
            methods=["POST"],
        ),
        Route(
            "/api/v1/segregacao-pgdas",
            endpoint=_make_tool_endpoint(SegregacaoPgdasInput, run_segregacao_pgdas),
            methods=["POST"],
        ),
        Route(
            "/api/v1/simples-vs-presumido",
            endpoint=_make_tool_endpoint(SimplesVsPresumidoInput, run_simples_vs_presumido),
            methods=["POST"],
        ),
        Route(
            "/api/v1/nanoempreendedor",
            endpoint=_make_tool_endpoint(NanoempreendedorInput, run_nanoempreendedor_mei_me),
            methods=["POST"],
        ),
        Route(
            "/api/v1/retirada-socios-me",
            endpoint=_make_tool_endpoint(RetiradaSociosMeInput, run_retirada_socios_me),
            methods=["POST"],
        ),
        Route(
            "/api/v1/parcelamento-dividas",
            endpoint=_make_tool_endpoint(ParcelamentoDividasInput, run_parcelamento_dividas),
            methods=["POST"],
        ),
        Route(
            "/api/v1/unit-economics-difal",
            endpoint=_make_tool_endpoint(UnitEconomicsDifalInput, run_unit_economics_difal),
            methods=["POST"],
        ),
        Route(
            "/api/v1/rescisao-equipe",
            endpoint=_make_tool_endpoint(RescisaoEquipeInput, run_rescisao_equipe),
            methods=["POST"],
        ),
        Route(
            "/api/v1/calendario-obrigacoes",
            endpoint=_make_tool_endpoint(CalendarioObrigacoesInput, run_calendario_obrigacoes),
            methods=["POST"],
        ),
        Route(
            "/api/v1/capital-de-giro-split",
            endpoint=_make_tool_endpoint(CapitalGiroSplitInput, run_capital_giro_split),
            methods=["POST"],
        ),
        Route(
            "/api/v1/validador-xml",
            endpoint=_make_tool_endpoint(ValidadorXmlInput, run_validador_xml),
            methods=["POST"],
        ),
        Route(
            "/api/v1/raio-x",
            endpoint=_make_tool_endpoint(RaioXInput, run_raio_x),
            methods=["POST"],
        ),
        Route(
            "/api/v1/importacao-produtos",
            endpoint=_make_tool_endpoint(ImportacaoProdutosInput, run_importacao_produtos),
            methods=["POST"],
        ),
        Route(
            "/api/v1/exportacao-produtos",
            endpoint=_make_tool_endpoint(ExportacaoProdutosInput, run_exportacao_produtos),
            methods=["POST"],
        ),
        Route(
            "/data/anexo_xi.json",
            endpoint=_make_package_json_endpoint("anexo_xi.json"),
            methods=["GET"],
        ),
        Route(
            "/data/cnae_sectors.json",
            endpoint=_make_package_json_endpoint("cnae_sectors.json"),
            methods=["GET"],
        ),
    ]
    routes.extend(mcp_http_app.routes)

    resolved_web_dir = _resolve_web_dir(web_dir) if serve_web else None
    if resolved_web_dir is not None:
        routes.append(
            Mount(
                "/",
                app=StaticFiles(directory=str(resolved_web_dir), html=True),
                name="web_static",
            )
        )
    else:
        routes.append(Route("/", endpoint=_discovery_endpoint, methods=["GET"]))

    cors_origins = _parse_csv_env("MEI_BR_CORS_ORIGINS") or ["*"]
    middleware = [
        Middleware(_SecurityHeadersMiddleware),
        Middleware(
            CORSMiddleware,
            allow_origins=cors_origins,
            allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
            allow_headers=["*"],
            expose_headers=["Mcp-Session-Id"],
        ),
    ]

    return Starlette(routes=routes, middleware=middleware, lifespan=lifespan)


def run_http_cli() -> None:
    """Ponto de entrada CLI `mei-br-http`."""
    host = os.environ.get("HOST", "127.0.0.1").strip() or "127.0.0.1"
    port = int(os.environ.get("PORT", "8080"))
    forwarded_ips = os.environ.get("MEI_BR_FORWARDED_ALLOW_IPS", "127.0.0.1").strip() or "127.0.0.1"
    allowed_hosts: list[str] | None = None
    if not _parse_csv_env("MEI_BR_ALLOWED_HOSTS") and host in {"127.0.0.1", "localhost", "::1"}:
        allowed_hosts = [
            f"127.0.0.1:{port}",
            f"localhost:{port}",
            "127.0.0.1",
            "localhost",
        ]
    logging.basicConfig(level=logging.INFO)
    uvicorn.run(
        create_http_app(allowed_hosts=allowed_hosts),
        host=host,
        port=port,
        proxy_headers=True,
        forwarded_allow_ips=forwarded_ips,
        access_log=False,
    )


_DEFAULT_APP: Starlette | None = None


def __getattr__(name: str) -> Any:
    global _DEFAULT_APP
    if name == "app":
        if _DEFAULT_APP is None:
            _DEFAULT_APP = create_http_app()
        return _DEFAULT_APP
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


if TYPE_CHECKING:
    app: Starlette

__all__ = ["app", "create_http_app", "run_http_cli"]
