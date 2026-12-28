import os
import pathlib
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "api"))
os.environ.setdefault("QL_DB_PATH", str(pathlib.Path(tempfile.mkdtemp(prefix="qingli-baseline-")) / "test.db"))
