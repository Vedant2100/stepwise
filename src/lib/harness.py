import sys, io, json, time, traceback, os, types

_res = {"setup": None, "tests": [], "stdout": ""}
if MODULE:
    import shutil, importlib
    sys.dont_write_bytecode = True
    _ex = os.environ.get("STEPWISE_EX", "/ex")
    shutil.rmtree(_ex + "/__pycache__", ignore_errors=True)
    importlib.invalidate_caches()
    os.makedirs(_ex, exist_ok=True)
    with open(_ex + "/" + MODULE, "w") as _f:
        _f.write(USER)
    open(_ex + "/__init__.py", "w").close()
    for _p in (_ex, os.path.dirname(_ex)):
        if _p not in sys.path:
            sys.path.insert(0, _p)
    for _m in (MODULE[:-3], "ex", "ex." + MODULE[:-3]):
        sys.modules.pop(_m, None)
    try:
        import pytest
    except ImportError:
        import math, re
        _pt = types.ModuleType("pytest")
        class _Approx:
            def __init__(self, expected, rel=None, abs=None):
                self.e, self.rel, self.abs = expected, 1e-6 if rel is None else rel, 1e-12 if abs is None else abs
            def __eq__(self, actual):
                try:
                    import numpy as np
                    return bool(np.allclose(actual, self.e, rtol=self.rel, atol=self.abs))
                except ImportError:
                    return math.isclose(actual, self.e, rel_tol=self.rel, abs_tol=self.abs)
            def __repr__(self):
                return "approx(%r)" % (self.e,)
        class _Raises:
            def __init__(self, kind, match=None):
                self.kind, self.match = kind, match
            def __enter__(self):
                return self
            def __exit__(self, kind, value, tb):
                if kind is None:
                    raise AssertionError("DID NOT RAISE %s" % (self.kind,))
                if not issubclass(kind, self.kind):
                    return False
                if self.match and not re.search(self.match, str(value)):
                    raise AssertionError("%r does not match %r" % (str(value), self.match))
                self.value = value
                return True
        class _Skip(Exception):
            pass
        def _skip(reason=""):
            raise _Skip(reason)
        _pt.approx, _pt.raises, _pt.skip = _Approx, _Raises, _skip
        _pt.fixture = lambda *a, **k: a[0] if a and callable(a[0]) else (lambda f: f)
        _pt.mark = types.SimpleNamespace(parametrize=lambda *a, **k: (lambda f: f), skip=lambda *a, **k: (lambda f: f), slow=lambda f: f)
        sys.modules["pytest"] = _pt
_ns = {"__name__": "__main__"}
_buf = io.StringIO()
_old = sys.stdout
sys.stdout = _buf
try:
    exec(compile(USER, "solution.py", "exec"), _ns)
except BaseException:
    _res["setup"] = traceback.format_exc()[-1500:]
for _t in json.loads(TESTS_JSON):
    _t0 = time.perf_counter()
    _ms = lambda: round((time.perf_counter() - _t0) * 1000, 1)
    if _res["setup"]:
        _res["tests"].append({"name": _t["name"], "ok": False, "err": "Your code didn't run (see the error above).", "ms": 0})
        continue
    try:
        exec(compile(_t["code"], "test", "exec"), dict(_ns))
        _res["tests"].append({"name": _t["name"], "ok": True, "err": "", "ms": _ms()})
    except AssertionError as e:
        _res["tests"].append({"name": _t["name"], "ok": False, "err": "AssertionError: " + (str(e) or "assert failed"), "ms": _ms()})
    except BaseException:
        _tb = traceback.format_exc().strip().splitlines()
        _res["tests"].append({"name": _t["name"], "ok": False, "err": "\n".join(_tb[-3:])[-700:], "ms": _ms()})
sys.stdout = _old
_res["stdout"] = _buf.getvalue()[-4000:]
json.dumps(_res)
