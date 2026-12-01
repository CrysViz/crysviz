"""What the server computes with: ASE calculators, given as objects or by name."""

from __future__ import annotations

import dataclasses
import importlib
import importlib.util
import json
import os
import threading
from typing import Any

# Short names on the command line: name -> (module, factory, the keyword name:argument sets, its default).
# mace: mace:medium-omat-0, mace:/path/to/file.model; MPA-0 pinned, as mace-torch's own default has changed.
ALIASES = {
    "mace": ("mace.calculators", "mace_mp", "model", "medium-mpa-0"),
    "emt": ("ase.calculators.emt", "EMT", None, None),
}
DEFAULT_MODEL = "mace"


class ModelError(Exception):
    """A model that cannot be named or loaded, with a message a user can act on."""


@dataclasses.dataclass
class Model:
    """An ASE calculator, and what the page shows about it."""

    calc: Any
    label: str | None = None
    elements: list[str] | None = None  # the elements it has parameters for, when known
    dtype: str | None = None  # "float32" or "float64", for calculators without a default_dtype attribute


def resolve(spec: str) -> Model:
    """The calculator a spec names::

        mace   mace:medium-omat-0   emt                (the ALIASES)
        module:factory   path/to/file.py:factory   (any ASE calculator class or factory)

    followed by keyword arguments as ``,key=value`` (numbers, true/false and JSON are
    converted): ``mace,dispersion=true``, ``ase.calculators.lj:LennardJones,sigma=2.3``.
    """
    target, *pairs = spec.split(",")
    kwargs = {}
    for pair in pairs:
        key, sep, raw = pair.partition("=")
        if not sep or not key.strip():
            raise ModelError(f"{spec}: options are key=value, not {pair!r}")
        kwargs[key.strip()] = _value(raw.strip())
    name, _, argument = target.partition(":")
    if name in ALIASES:
        module, factory, keyword, default = ALIASES[name]
        if argument and keyword is None:
            raise ModelError(f"{name} takes no :argument")
        if argument or default:
            kwargs[keyword] = argument or default
    else:
        module, sep, factory = target.rpartition(":")
        if not sep or not module or not factory:
            raise ModelError(f"{spec!r} is not {', '.join(ALIASES)} or <module or file.py>:<class or factory>")
    make = getattr(_import(module), factory, None)
    if make is None:
        raise ModelError(f"{module} has no {factory}")
    result = make(**kwargs)
    return result if isinstance(result, Model) else Model(result, label=spec)


def _value(raw: str) -> Any:
    try:
        return json.loads(raw)
    except ValueError:
        return raw


def _import(module: str) -> Any:
    try:
        if module.endswith(".py") or os.sep in module or "/" in module:
            path = os.path.abspath(os.path.expanduser(module))
            if not os.path.isfile(path):
                raise ModelError(f"no file {path}")
            spec = importlib.util.spec_from_file_location(f"crysviz_mlip_{abs(hash(path))}", path)
            if spec is None or spec.loader is None:
                raise ModelError(f"cannot import {path}")
            loaded = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(loaded)
            return loaded
        return importlib.import_module(module)
    except ImportError as error:
        hint = " (pip install 'crysviz[mace]')" if module.startswith("mace") else ""
        raise ModelError(f"cannot import {module}: {error}{hint}") from error


class ModelPool:
    """The models a server offers by id, each loaded on first use and kept.

    ``models`` is a calculator, a Model, a spec string, a function that returns one of
    these, or a dict of id -> any of them (the first is the default).
    """

    def __init__(self, models: object):
        if not isinstance(models, dict):
            models = {_name(models): models}
        if not models:
            raise ModelError("no models to serve")
        self.entries = {str(key): value for key, value in models.items()}
        self.default = next(iter(self.entries))
        self.loaded: dict[str, Model] = {}
        self.errors: dict[str, str] = {}
        self.lock = threading.Lock()

    def get(self, model_id: str) -> Model:
        if model_id not in self.entries:
            raise ModelError(f"this server does not offer {model_id!r}; it offers {', '.join(self.entries)}")
        with self.lock:
            if model_id not in self.loaded:
                try:
                    self.loaded[model_id] = _load(self.entries[model_id])
                except Exception as error:
                    self.errors[model_id] = str(error)
                    raise
                self.errors.pop(model_id, None)
            return self.loaded[model_id]

    def describe(self, model_id: str) -> dict[str, Any]:
        """A model as info and select report it. device and dtype are what the calculator says
        (its device and default_dtype attributes, as MACE has), else the Model's dtype, else
        cpu and float64."""
        model = self.loaded.get(model_id)
        calc = model.calc if model else None
        return {
            "id": model_id,
            "label": (model.label if model else None) or model_id,
            "loaded": model is not None,
            "elements": (model.elements or _elements(calc)) if model else None,
            "device": str(getattr(calc, "device", "cpu")) if model else None,
            "dtype": str(getattr(calc, "default_dtype", None) or model.dtype or "float64") if model else None,
            "error": self.errors.get(model_id),
        }


def _is_calculator(value: object) -> bool:
    """An ASE calculator instance (a calculator class is a factory)."""
    return not isinstance(value, type) and hasattr(value, "get_potential_energy")


def _name(entry: object) -> str:
    if isinstance(entry, str):
        return entry
    if isinstance(entry, Model):
        return entry.label or type(entry.calc).__name__
    if _is_calculator(entry):
        return type(entry).__name__
    return getattr(entry, "__name__", "model")


def _load(entry: object) -> Model:
    if isinstance(entry, str):
        return resolve(entry)
    if callable(entry) and not _is_calculator(entry):
        entry = entry()
    if isinstance(entry, Model):
        return entry
    if not _is_calculator(entry):
        raise ModelError(f"{entry!r} is not an ASE calculator")
    return Model(entry)


def _elements(calc: object) -> list[str] | None:
    """The elements a MACE model covers (its z_table); None for calculators that do not say."""
    zs = getattr(getattr(calc, "z_table", None), "zs", None)
    if not zs:
        return None
    from ase.data import chemical_symbols

    return [chemical_symbols[z] for z in sorted({int(z) for z in zs})]

