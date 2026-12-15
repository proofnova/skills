"""Resolve the registered logical skill paths to the Client's canonical files."""
import os
from pathlib import Path
import re

SKILL_PATH = re.compile(r"skills/([a-z0-9][a-z0-9-]{0,100})/SKILL\.md")

def document_path(root, document):
    logical = document["path"]
    if document.get("kind") == "skill":
        match = SKILL_PATH.fullmatch(logical)
        if not match or match[1] != document["id"]:
            raise ValueError("스킬 경로 또는 ID가 올바르지 않습니다")
        configured = os.environ.get("SNC_SKILLS_SOURCE")
        source = Path(configured) if configured else root.parent / "snc-skills-client/knowledge/skills"
        if not source.is_dir():
            raise ValueError("클라이언트 스킬 원본을 찾을 수 없습니다. SNC_SKILLS_SOURCE를 확인하세요.")
        expected = source.resolve() / match[1] / "SKILL.md"
        if expected.resolve() != expected or not expected.is_file():
            raise ValueError("클라이언트 스킬 원본을 확인하세요: " + match[1])
        return expected
    relative = Path(logical)
    file = (root / relative).resolve()
    if relative.is_absolute() or not file.is_relative_to(root.resolve()):
        raise ValueError("저장 범위를 벗어난 자료")
    return file
