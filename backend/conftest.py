# textstat (a dev dependency since #228) ships a top-level "tests" package that shadows
# backend/tests, which has no __init__.py. Bind the name to this project's tests first.
import sys
import types
from pathlib import Path

_tests = types.ModuleType("tests")
_tests.__path__ = [str(Path(__file__).parent / "tests")]
sys.modules["tests"] = _tests
