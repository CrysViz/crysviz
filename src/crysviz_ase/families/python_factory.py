"""Any ASE calculator: a class or factory function from a module or a .py file.

    python:ase.calculators.lj:LennardJones,sigma=2.3
    mypackage.calculators:make_calculator         (the "python:" may be left out)
    python:/path/to/my_calculator.py:make

Options are passed as keyword arguments (numbers, true/false and JSON values
are converted). A factory may return an ASE calculator, or a crysviz_ase.Model
to set the label and elements itself.
"""
import importlib
import importlib.util
import json
import os
import re

from crysviz_ase import Model, ModelError, family

_DOTTED = re.compile(r"^[A-Za-z_][\w.]*:[A-Za-z_]\w*$")


def _claims(whole):
    """module:Factory or path.py:Factory without the python: prefix."""
    return bool(_DOTTED.match(whole)) or bool(re.match(r"^.+\.py:[A-Za-z_]\w*$", whole))


def _value(raw):
    try:
        return json.loads(raw)
    except ValueError:
        return raw


@family("python", help="Any ASE calculator: python:<module or file.py>:<class or factory>[,keyword=value...]",
        any_variant=True, claims=_claims)
def python_factory(variant, ctx):
    if not variant or ":" not in variant:
        raise ModelError("python: needs <module or file.py>:<class or factory>, e.g. ase.calculators.lj:LennardJones")
    where, _, name = variant.rpartition(":")
    if where.endswith(".py") or os.sep in where:
        path = os.path.abspath(os.path.expanduser(where))
        spec = importlib.util.spec_from_file_location(f"crysviz_ase_user_{abs(hash(path))}", path)
        if spec is None or spec.loader is None:
            raise ModelError(f"cannot import {path}")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    else:
        module = importlib.import_module(where)
    factory = getattr(module, name, None)
    if factory is None:
        raise ModelError(f"{where} has no {name}")
    result = factory(**{k: _value(v) for k, v in ctx.options.items()})
    if isinstance(result, Model):
        return result
    return Model(result, label=variant)
