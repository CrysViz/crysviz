"""Equation-of-state fits and checks, the same code the CrysViz EOS window runs.

    from crysviz.eos import fit_eos, analyze_eos
    result = analyze_eos(volumes, energies, pressures, form="vinet", n_atoms=8)
    result["warnings"], result["outliers"]["points"], result["transition"]

Needs numpy and scipy (``pip install 'crysviz[eos]'``); no viewer is opened.
Volumes in Å³ and energies in eV per cell, pressures and bulk moduli in GPa.
Forms: ``"bm3"``, ``"bm2"`` (K0' held at 4), ``"vinet"``. See
``analyze_eos.__doc__`` and the other functions' docstrings for what each
check does and returns.

The implementation lives in the packaged web app
(``crysviz.web/eos/eos_analysis.py``), where the browser runs it through
Pyodide; this module loads that one file, so the app and a script agree.
"""

from importlib import util as _util
from importlib.resources import as_file as _as_file, files as _files

_source = _files("crysviz.web").joinpath("eos/eos_analysis.py")
with _as_file(_source) as _path:
    _spec = _util.spec_from_file_location("crysviz._eos_analysis", _path)
    _module = _util.module_from_spec(_spec)
    _spec.loader.exec_module(_module)

__all__ = list(_module.__all__)
globals().update({name: getattr(_module, name) for name in __all__})


def __getattr__(name):
    # The rest of the file (A3_GPA_TO_EV, the per-form functions, helpers)
    # as `import eos_analysis` would give it; `from crysviz.eos import *`
    # still takes __all__ only.
    try:
        return getattr(_module, name)
    except AttributeError:
        raise AttributeError(f"module 'crysviz.eos' has no attribute {name!r}") from None
