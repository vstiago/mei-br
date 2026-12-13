"""Testes unitários e de resiliência para o coletor PNCP (scripts/fetch_pncp_open.py)."""

from __future__ import annotations

import io
import json
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from scripts import fetch_pncp_open


def _make_raw_notice(
    *,
    cnpj: str = "12345678000199",
    seq: int = 10,
    ano: int = 2027,
    mod_id: int = 8,
    uf: str = "SP",
    mun: str = "São Paulo",
    org: str = "Prefeitura Teste",
    obj: str = "Serviços de pintura e manutenção elétrica predial",
    val: float = 12_000.0,
    fim: str = "2027-01-20T18:00:00",
    sit: int = 1,
    srp: bool = False,
) -> dict[str, Any]:
    return {
        "numeroControlePNCP": f"{cnpj}-1-{seq:06d}/{ano}",
        "modalidadeId": mod_id,
        "situacaoCompraId": sit,
        "valorTotalEstimado": val,
        "dataEncerramentoProposta": fim,
        "dataPublicacaoPncp": "2027-01-10T09:00:00",
        "objetoCompra": obj,
        "srp": srp,
        "anoCompra": ano,
        "sequencialCompra": seq,
        "orgaoEntidade": {"cnpj": cnpj, "razaoSocial": org},
        "unidadeOrgao": {"ufSigla": uf, "municipioNome": mun},
    }


def test_classify_notice_filters_and_tags() -> None:
    now = datetime(2027, 1, 15, 12, 0, tzinfo=UTC)

    # Situação != 1, valor negativo, acima do teto, encerrado e UF inválida são descartados.
    assert fetch_pncp_open.classify_notice(_make_raw_notice(sit=2), now) is None
    assert fetch_pncp_open.classify_notice(_make_raw_notice(val=0.0), now) is None
    assert fetch_pncp_open.classify_notice(_make_raw_notice(val=115_000.0), now) is None
    assert (
        fetch_pncp_open.classify_notice(
            _make_raw_notice(fim="2027-01-15T08:00:00"),
            now,
        )
        is None
    )
    assert fetch_pncp_open.classify_notice(_make_raw_notice(uf="XX"), now) is None

    # Obras de engenharia não recebem tag contratamais mesmo com valor <= 13.098,41.
    obra = fetch_pncp_open.classify_notice(
        _make_raw_notice(obj="Obra de pavimentação de via urbana", val=10_000.0),
        now,
    )
    assert obra is not None
    assert obra["obj_tipo"] == "obras_engenharia"
    assert "contratamais" not in obra["tags"]
    assert "excl_mei_2027" in obra["tags"]

    # Serviços Art. 18-B elegíveis a Contrata+Brasil, MEI 2027, ME/EPP e SRP.
    art18b = fetch_pncp_open.classify_notice(
        _make_raw_notice(val=11_500.0, srp=True),
        now,
    )
    assert art18b is not None
    assert art18b["mod"] == "dispensa"
    assert art18b["obj_tipo"] == "servicos_art_18b"
    assert art18b["tags"] == ["contratamais", "excl_mei_2027", "excl_me_epp", "art_18b", "srp"]

    # Quando excl_mei_cap=0 (regra 2026), excl_mei_2027 não é marcada.
    bens_2026 = fetch_pncp_open.classify_notice(
        _make_raw_notice(obj="Aquisição de materiais de papelaria", val=25_000.0),
        now,
        excl_mei_cap=0.0,
    )
    assert bens_2026 is not None
    assert bens_2026["obj_tipo"] == "bens_comuns"
    assert "excl_mei_2027" not in bens_2026["tags"]
    assert "excl_me_epp" in bens_2026["tags"]

    # Extração via numeroControlePNCP quando cnpj/ano/sequencial não vêm explícitos.
    raw_ctrl: dict[str, Any] = {
        "numeroControlePNCP": "98765432000188-1-000042/2027",
        "valorTotalEstimado": 40_000.0,
        "dataEncerramentoProposta": "2027-01-25T17:00:00",
        "objetoCompra": "Serviços de suporte em TI",
        "orgaoEntidade": {"razaoSocial": "Câmara Municipal"},
        "unidadeOrgao": {"ufSigla": "MG", "municipioNome": "Belo Horizonte"},
    }
    ctrl_parsed = fetch_pncp_open.classify_notice(raw_ctrl, now, fallback_mod_code=6)
    assert ctrl_parsed is not None
    assert ctrl_parsed["mod"] == "pregao"
    assert ctrl_parsed["url"] == "https://pncp.gov.br/app/editais/98765432000188/2027/42"


def test_fetch_open_notices_pagination_204_422_and_dedup(monkeypatch: pytest.MonkeyPatch) -> None:
    now = datetime(2027, 1, 15, 12, 0, tzinfo=UTC)
    item_a = _make_raw_notice(seq=1, uf="SP", fim="2027-01-22T12:00:00", val=15_000.0)
    item_b = _make_raw_notice(seq=2, uf="SP", fim="2027-01-19T12:00:00", val=22_000.0)

    def fake_fetch_page(
        *,
        data_final_yyyymmdd: str,
        modality_code: int,
        page: int,
        page_size: int = 50,
        timeout: float = 20.0,
    ) -> dict[str, Any]:
        assert len(data_final_yyyymmdd) == 8
        assert page_size == 50
        if modality_code == 8 and page == 1:
            return {"data": [item_a], "paginasRestantes": 1}
        if modality_code == 8 and page == 2:
            # Repete item_a (deve deduplicar) e traz item_b com prazo mais urgente
            return {"data": [item_a, item_b], "paginasRestantes": 0}
        # Modality 6 sem resultados (equivalente HTTP 204)
        return {"data": [], "paginasRestantes": 0}

    monkeypatch.setattr(fetch_pncp_open, "fetch_pncp_page", fake_fetch_page)

    by_uf, any_ok = fetch_pncp_open.fetch_open_notices(now_utc=now, inter_page_sleep=0.0)
    assert any_ok is True
    assert list(by_uf.keys()) == ["SP"]
    assert len(by_uf["SP"]) == 2
    # Ordenado do menor fim para o maior fim
    assert by_uf["SP"][0]["fim"].startswith("2027-01-19")
    assert by_uf["SP"][1]["fim"].startswith("2027-01-22")

    # NonRetryablePncpError (HTTP 400/422) em uma modalidade não aborta a outra
    def fake_422_then_ok(
        *,
        data_final_yyyymmdd: str,
        modality_code: int,
        page: int,
        page_size: int = 50,
        timeout: float = 20.0,
    ) -> dict[str, Any]:
        if modality_code == 8:
            raise fetch_pncp_open.NonRetryablePncpError("HTTP 422")
        return {"data": [item_b], "paginasRestantes": 0}

    monkeypatch.setattr(fetch_pncp_open, "fetch_pncp_page", fake_422_then_ok)
    by_uf2, any_ok2 = fetch_pncp_open.fetch_open_notices(now_utc=now, inter_page_sleep=0.0)
    assert any_ok2 is True
    assert len(by_uf2["SP"]) == 1

    # Erro transitório em mod=8 p=1 não aborta p=2, e 4 erros consecutivos encerram mod=6
    err_calls: list[tuple[int, int]] = []

    def fake_transient_then_recover(
        *,
        data_final_yyyymmdd: str,
        modality_code: int,
        page: int,
        page_size: int = 50,
        timeout: float = 40.0,
    ) -> dict[str, Any]:
        err_calls.append((modality_code, page))
        if modality_code == 8 and page == 1:
            raise RuntimeError("timeout simulado p1")
        if modality_code == 8 and page == 2:
            return {"data": [item_a], "paginasRestantes": 0}
        raise RuntimeError(f"falha consecutiva mod={modality_code} p={page}")

    monkeypatch.setattr(fetch_pncp_open, "fetch_pncp_page", fake_transient_then_recover)
    by_uf3, any_ok3 = fetch_pncp_open.fetch_open_notices(
        now_utc=now,
        max_workers=1,
        inter_page_sleep=0.0,
    )
    assert any_ok3 is True
    assert len(by_uf3["SP"]) == 1
    assert err_calls.count((8, 1)) == 1
    assert err_calls.count((8, 2)) == 1
    assert sum(1 for m, _ in err_calls if m == 6) == 4


def test_write_snapshot_shards_stale_cleanup_and_valid_rss(tmp_path: Path) -> None:
    now = datetime(2027, 1, 15, 12, 0, tzinfo=UTC)
    n_sp = fetch_pncp_open.classify_notice(_make_raw_notice(seq=11, uf="SP"), now)
    n_mg = fetch_pncp_open.classify_notice(_make_raw_notice(seq=12, uf="MG", mod_id=6), now)
    assert n_sp is not None and n_mg is not None

    out_dir = tmp_path / "pncp"
    out_dir.mkdir()
    (out_dir / "AC.json").write_text("[]", encoding="utf-8")
    (out_dir / "custom.txt").write_text("keep", encoding="utf-8")
    rss_file = tmp_path / "pncp-mei.xml"

    meta = fetch_pncp_open.write_snapshot(
        out_dir,
        {"SP": [n_sp], "MG": [n_mg]},
        updated_at="2027-01-15T12:00:00-03:00",
        status="ok",
        rss_path=rss_file,
    )
    assert meta["total"] == 2
    assert meta["counts"] == {"MG": 1, "SP": 1}
    assert not (out_dir / "AC.json").exists()
    assert (out_dir / "custom.txt").exists()
    assert json.loads((out_dir / "meta.json").read_text(encoding="utf-8"))["total"] == 2
    assert len(json.loads((out_dir / "SP.json").read_text(encoding="utf-8"))) == 1
    assert len(json.loads((out_dir / "MG.json").read_text(encoding="utf-8"))) == 1

    root = ET.fromstring(rss_file.read_text(encoding="utf-8"))
    assert root.tag == "rss"
    channel = root.find("channel")
    assert channel is not None
    items = channel.findall("item")
    assert len(items) == 2
    assert items[0].findtext("guid") is not None


def test_load_fallback_snapshot_and_main_resilient_exit_zero(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime.now(UTC)
    past_iso = (now - timedelta(hours=2)).isoformat()
    future_iso = (now + timedelta(hours=12)).isoformat()

    n_open = fetch_pncp_open.classify_notice(
        _make_raw_notice(seq=30, uf="RS", fim=future_iso),
        now,
    )
    assert n_open is not None
    n_expired = dict(n_open, id="expired-1", fim=past_iso)

    cached_meta = {
        "updated_at": "2027-01-15T06:00:00-03:00",
        "counts": {"RS": 2},
    }

    class _FakeResp:
        def __init__(self, payload: Any) -> None:
            self._buf = io.BytesIO(json.dumps(payload).encode("utf-8"))

        def read(self) -> bytes:
            return self._buf.read()

        def __enter__(self) -> _FakeResp:
            return self

        def __exit__(self, *args: object) -> None:
            return None

    def fake_urlopen(req: Any, timeout: float = 12.0) -> _FakeResp:
        url = str(req.full_url)
        if url.endswith("/meta.json"):
            return _FakeResp(cached_meta)
        if url.endswith("/RS.json"):
            return _FakeResp([n_open, n_expired])
        raise urllib.error.URLError("not found")

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)

    fallback = fetch_pncp_open.load_fallback_snapshot(
        "https://example.test/data/pncp",
        now,
    )
    assert fallback is not None
    fb_by_uf, fb_updated = fallback
    assert fb_updated == "2027-01-15T06:00:00-03:00"
    assert len(fb_by_uf["RS"]) == 1
    assert fb_by_uf["RS"][0]["id"] == n_open["id"]

    # main() usa fallback quando API ao vivo está indisponível e sai com código 0
    monkeypatch.setattr(
        fetch_pncp_open,
        "fetch_open_notices",
        lambda **kwargs: ({}, False),
    )
    out_fb = tmp_path / "out_fb"
    rss_fb = tmp_path / "rss_fb.xml"
    rc_fb = fetch_pncp_open.main(
        [
            "--output-dir",
            str(out_fb),
            "--rss-path",
            str(rss_fb),
            "--fallback-base-url",
            "https://example.test/data/pncp",
        ]
    )
    assert rc_fb == 0
    meta_fb = json.loads((out_fb / "meta.json").read_text(encoding="utf-8"))
    assert meta_fb["status"] == "fallback_cache"
    assert meta_fb["total"] == 1

    # Queda total sem fallback também gera meta unavailable e sai com código 0
    out_empty = tmp_path / "out_empty"
    rss_empty = tmp_path / "rss_empty.xml"
    rc_empty = fetch_pncp_open.main(["--output-dir", str(out_empty), "--rss-path", str(rss_empty)])
    assert rc_empty == 0
    meta_empty = json.loads((out_empty / "meta.json").read_text(encoding="utf-8"))
    assert meta_empty["status"] == "unavailable"
    assert meta_empty["total"] == 0
    assert rss_empty.is_file()


def test_cnae_groups_and_match_notices_by_cnae() -> None:
    now = datetime(2027, 1, 15, 12, 0, tzinfo=UTC)
    assert len(fetch_pncp_open.CNAE_DIVISION_TO_GROUP) == 50
    n_elet = fetch_pncp_open.classify_notice(
        _make_raw_notice(
            seq=41,
            obj="Manutencao eletrica predial e instalacao de quadros",
            val=18_000.0,
        ),
        now,
    )
    n_pap = fetch_pncp_open.classify_notice(
        _make_raw_notice(
            seq=42,
            obj="Aquisicao de papelaria e material de expediente",
            val=9_000.0,
        ),
        now,
    )
    assert n_elet is not None and n_pap is not None
    assert "obras_manutencao" in n_elet["cnae_grupos"]
    assert "comercio_suprimentos" in n_pap["cnae_grupos"]

    anexo_path = Path(__file__).resolve().parents[1] / "web" / "data" / "anexo_xi.json"
    catalog = json.loads(anexo_path.read_text(encoding="utf-8"))["ocupacoes"]
    matched_elet = fetch_pncp_open.match_notices_by_cnae([n_pap, n_elet], "4321-5/00", catalog)
    assert [m["id"] for m in matched_elet] == [n_elet["id"]]

    matched_pap = fetch_pncp_open.match_notices_by_cnae([n_elet, n_pap], "4761-0/03", catalog)
    assert [m["id"] for m in matched_pap] == [n_pap["id"]]
