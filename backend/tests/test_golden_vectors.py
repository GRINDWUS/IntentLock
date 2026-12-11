from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.policy import evaluate_policy_check

VECTORS_PATH = ROOT / "shared" / "golden_vectors.json"
VECTORS = json.loads(VECTORS_PATH.read_text(encoding="utf-8"))


def test_vector_count() -> None:
    assert len(VECTORS) == 30


@pytest.mark.parametrize("vec", VECTORS, ids=lambda v: f"{v['id']:02d}_{v['name']}")
def test_golden_vector(vec: dict) -> None:
    result = evaluate_policy_check(vec["intent"], vec["policy"], vec["ctx"])
    assert result.allowed == vec["expectedAllowed"], (
        f"Vector {vec['id']} ({vec['name']}): expected allowed={vec['expectedAllowed']}, "
        f"got allowed={result.allowed}, error={result.error}"
    )
    if vec["expectedAllowed"]:
        assert result.error is None
    else:
        assert result.error == vec["expectedError"], (
            f"Vector {vec['id']} ({vec['name']}): expected error={vec['expectedError']}, "
            f"got error={result.error}"
        )

