"""Testes de integridade de metadados para PyPI, Official MCP Registry e Glama/mcp.so."""

from __future__ import annotations

import json
import tomllib
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]


def test_pyproject_pep639_and_mcp_entrypoints() -> None:
    assert (ROOT_DIR / "LICENSE").is_file()
    data = tomllib.loads((ROOT_DIR / "pyproject.toml").read_text(encoding="utf-8"))
    project = data["project"]
    assert project["name"] == "mei-br"
    assert project["license"] == "MIT"
    assert project["license-files"] == ["LICENSE"]
    assert project["readme"] == "README.md"
    assert not any(str(c).startswith("License ::") for c in project.get("classifiers", []))
    scripts = project["scripts"]
    assert scripts["mei-br"] == "mei_br.cli:main"
    assert scripts["mei-br-mcp"] == "mei_br.mcp_server:run_stdio_cli"
    urls = project["urls"]
    assert urls["Homepage"] == "https://vstiago.github.io/mei-br/"
    assert urls["Repository"] == "https://github.com/vstiago/mei-br"
    assert urls["Documentation"] == "https://vstiago.github.io/mei-br/"
    assert urls["Issues"] == "https://github.com/vstiago/mei-br/issues"


def test_readme_ownership_proof_uvx_snippets_and_ecosystem() -> None:
    readme = (ROOT_DIR / "README.md").read_text(encoding="utf-8")
    lines = [line.strip() for line in readme.splitlines()]
    assert "<!-- mcp-name: io.github.vstiago/mei-br -->" in lines
    for client_token in ("Claude Desktop", "Cursor", "Claude Code", "VS Code", '"uvx"'):
        assert client_token in readme
    for repo_ref in (
        "vstiago/direitos-br",
        "vstiago/estudante-br",
        "vstiago/atlas-risco-br",
        "vstiago/mei-br",
    ):
        assert repo_ref in readme


def test_server_json_matches_mcp_registry_constraints() -> None:
    pyproject_ver = tomllib.loads((ROOT_DIR / "pyproject.toml").read_text(encoding="utf-8"))[
        "project"
    ]["version"]
    srv = json.loads((ROOT_DIR / "server.json").read_text(encoding="utf-8"))
    assert srv["name"] == "io.github.vstiago/mei-br"
    assert srv["version"] == pyproject_ver
    assert 1 <= len(srv["description"]) <= 100
    assert len(srv["packages"]) == 1
    pkg = srv["packages"][0]
    assert pkg["registryType"] == "pypi"
    assert pkg["identifier"] == "mei-br"
    assert pkg["version"] == pyproject_ver
    assert pkg["runtimeHint"] == "uvx"
    assert pkg["transport"] == {"type": "stdio"}


def test_release_workflow_contains_oidc_pypi_and_mcp_registry() -> None:
    wf_path = ROOT_DIR / ".github" / "workflows" / "release.yml"
    assert wf_path.is_file()
    wf = wf_path.read_text(encoding="utf-8")
    for token in (
        "tags:",
        "v*",
        "uv build",
        "pypa/gh-action-pypi-publish",
        "id-token: write",
        "mcp-publisher login github-oidc",
        "mcp-publisher publish",
        "sha256sum -c",
        "d338561760933e87af6dfce4673b0b9e76d2bb7b954f8d090a9285a77a2d449c",
    ):
        assert token in wf, f"Missing '{token}' in release.yml"


def test_github_workflows_pin_commit_shas() -> None:
    import re

    workflows_dir = ROOT_DIR / ".github" / "workflows"
    workflow_files = sorted(workflows_dir.glob("*.yml"))
    assert len(workflow_files) >= 3
    uses_pattern = re.compile(r"^\s*-?\s*uses:\s*([^\s#]+)")
    sha_pattern = re.compile(r"^[^@]+@[0-9a-f]{40}$")
    for wf_path in workflow_files:
        text = wf_path.read_text(encoding="utf-8")
        matches = [m.group(1) for line in text.splitlines() if (m := uses_pattern.match(line))]
        assert matches, f"No uses entries found in {wf_path.name}"
        for action_ref in matches:
            assert sha_pattern.match(action_ref), (
                f"Action '{action_ref}' in {wf_path.name} must pin a 40-char commit SHA"
            )
