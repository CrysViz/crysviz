"""Model families for the CrysViz ASE server, as plugins.

A *model spec* names what the server computes with:

    family[:variant][@version][+modifier[:argument]...][,key=value...]

    mace-mp:medium-mpa-0          orb:orb-v3-conservative-inf-omat
    pet-mad-s@1.5.0               upet:/data/finetuned.ckpt
    sevennet:7net-mf-ompa,modal=mpa
    mace-mp:medium+d3             (a D3 dispersion correction added)
    chgnet+d3,d3_xc=pbesol        (options always come last)
    mypackage.calculators:MyCalc  (any ASE calculator class or factory)

Each family is a function decorated with @family(...) in a module under
families/, in a plugin file (--plugin, or CRYSVIZ_ASE_PLUGINS), or in a
package that declares the "crysviz_ase.families" entry point. A family
imports its packages inside the function, so listing families (--list) needs
none of them installed, and a missing package is reported with the pip
command that installs it.

A plugin, complete:

    from crysviz_ase import family, Model

    @family("my-model", help="My potential", requires="my-package", modules=("my_package",))
    def my_model(variant, ctx):
        from my_package import MyCalculator
        return Model(MyCalculator(device=ctx.device), label="My potential")
"""
from __future__ import annotations

import dataclasses
import importlib
import importlib.util
import os
import pkgutil
import re
import sys
import warnings
from typing import Any, Callable

__all__ = [
    "Context", "Model", "Family", "Modifier", "ModelError", "family", "modifier",
    "parse_spec", "check", "load", "discover", "list_families", "list_modifiers", "describe_families",
    "pick_device", "symbols",
]


class ModelError(Exception):
    """A spec that cannot be loaded, with a message a user can act on."""


@dataclasses.dataclass
class Context:
    """What a family gets besides the variant."""
    device: str                      # cpu, cuda, mps
    dtype: str                       # float32, float64
    version: str | None = None       # the spec's @version
    options: dict[str, str] = dataclasses.field(default_factory=dict)  # the spec's key=value

    def option(self, key: str, default: Any = None, cast: Callable[[str], Any] = str) -> Any:
        """An option, converted with `cast` (bool understands yes/no/true/false/1/0)."""
        if key not in self.options:
            return default
        raw = self.options[key]
        if cast is bool:
            return raw.strip().lower() in ("1", "true", "yes", "on")
        try:
            return cast(raw)
        except (TypeError, ValueError) as error:
            raise ModelError(f"option {key}={raw!r}: {error}") from error

    def unused(self, *known: str) -> None:
        """Refuse options a family does not know (a typo would be silently ignored)."""
        extra = sorted(set(self.options) - set(known))
        if extra:
            raise ModelError(f"unknown option(s) {', '.join(extra)}"
                             + (f"; this model takes {', '.join(known)}" if known else "; this model takes none"))


@dataclasses.dataclass
class Model:
    """A loaded model: the ASE calculator and what CrysViz shows about it."""
    calc: Any
    label: str
    elements: list[str] | None = None   # elements it has parameters for, when known
    dtype: str | None = None            # its precision, when the family fixes it


@dataclasses.dataclass
class Family:
    name: str
    make: Callable[[str | None, Context], Model]
    help: str
    requires: str = ""                  # what to pip install
    modules: tuple[str, ...] = ()       # import names that must be present
    variants: dict[str, str] = dataclasses.field(default_factory=dict)
    default: str | None = None
    any_variant: bool = False           # also takes variants not listed (paths, URLs, new names)
    claims: Callable[[str], bool] | None = None  # takes whole specs like "pet-mad-s"
    aliases: tuple[str, ...] = ()
    origin: str = ""

    def installed(self) -> bool:
        return all(_has_module(m) for m in self.modules)


@dataclasses.dataclass
class Modifier:
    name: str
    apply: Callable[[Model, str | None, Context], Model]
    help: str
    requires: str = ""
    modules: tuple[str, ...] = ()       # any one of them suffices
    options: tuple[str, ...] = ()       # spec options it takes (kept from the family)
    origin: str = ""

    def installed(self) -> bool:
        return not self.modules or any(_has_module(m) for m in self.modules)


_FAMILIES: dict[str, Family] = {}
_MODIFIERS: dict[str, Modifier] = {}


def _has_module(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def family(name: str, *, help: str, requires: str = "", modules: tuple[str, ...] = (),
           variants: dict[str, str] | None = None, default: str | None = None,
           any_variant: bool = False, claims: Callable[[str], bool] | None = None,
           aliases: tuple[str, ...] = ()):
    """Register `fn(variant, ctx) -> Model` as model family `name`."""
    def register(fn):
        fam = Family(name=name, make=fn, help=help, requires=requires, modules=tuple(modules),
                     variants=dict(variants or {}), default=default, any_variant=any_variant,
                     claims=claims, aliases=tuple(aliases), origin=fn.__module__)
        for key in (name, *aliases):
            if key in _FAMILIES and _FAMILIES[key].origin != fam.origin:
                warnings.warn(f"model family {key!r} from {fam.origin} replaces the one from {_FAMILIES[key].origin}")
            _FAMILIES[key] = fam
        return fn
    return register


def modifier(name: str, *, help: str, requires: str = "", modules: tuple[str, ...] = (),
             options: tuple[str, ...] = ()):
    """Register `fn(model, argument, ctx) -> Model` as modifier `+name[:argument]`."""
    def register(fn):
        _MODIFIERS[name] = Modifier(name=name, apply=fn, help=help, requires=requires,
                                    modules=tuple(modules), options=tuple(options), origin=fn.__module__)
        return fn
    return register


def list_families() -> list[Family]:
    """Registered families, each once, by name."""
    seen = {}
    for fam in _FAMILIES.values():
        seen.setdefault(fam.name, fam)
    return sorted(seen.values(), key=lambda f: f.name)


def list_modifiers() -> list[Modifier]:
    return sorted(_MODIFIERS.values(), key=lambda m: m.name)


@dataclasses.dataclass
class Spec:
    text: str
    family: str
    variant: str | None
    version: str | None
    options: dict[str, str]
    modifiers: list[tuple[str, str | None]]


_VERSION = re.compile(r"^(?:v?\d[\w.\-]*|latest)$")


def parse_spec(text: str) -> Spec:
    """Split a spec into its parts (no lookup; see load)."""
    text = text.strip()
    if not text:
        raise ModelError("empty model spec")
    head, *opts = text.split(",")
    head, *mods = head.split("+")
    options = {}
    for opt in opts:
        key, sep, value = opt.partition("=")
        if not sep or not key.strip():
            raise ModelError(f"{text!r}: options are key=value, got {opt!r}")
        options[key.strip()] = value.strip()
    name, _, variant = head.partition(":")
    version = None
    tail = variant if variant else name
    if "@" in tail:
        stem, _, maybe = tail.rpartition("@")
        if _VERSION.match(maybe):
            version = maybe
            if variant:
                variant = stem
            else:
                name = stem
    parsed_mods = []
    for mod in mods:
        mname, _, marg = mod.partition(":")
        if not mname.strip():
            raise ModelError(f"{text!r}: empty modifier after '+'")
        parsed_mods.append((mname.strip(), marg.strip() or None))
    return Spec(text=text, family=name.strip(), variant=variant.strip() or None, version=version,
                options=options, modifiers=parsed_mods)


def _resolve(spec: Spec) -> tuple[Family, str | None]:
    fam = _FAMILIES.get(spec.family)
    if fam is not None:
        return fam, spec.variant
    # A whole spec a family claims ("pet-mad-s", "pkg.module:Factory").
    whole = spec.family + (f":{spec.variant}" if spec.variant else "")
    for candidate in list_families():
        if candidate.claims and candidate.claims(whole):
            return candidate, whole
    known = ", ".join(f.name for f in list_families())
    raise ModelError(f"unknown model {spec.text!r}. Model families: {known}. "
                     "crysviz-ase --list shows them with their models.")


def check(text: str) -> Family:
    """The family a spec names (ModelError if none); loads nothing."""
    return _resolve(parse_spec(text))[0]


def load(text: str, device: str = "cpu", dtype: str = "float32") -> tuple[Model, Spec]:
    """Load a model spec; raises ModelError with what to do when it cannot."""
    spec = parse_spec(text)
    fam, variant = _resolve(spec)
    if not fam.installed():
        raise ModelError(f"{fam.name} needs {fam.requires or ', '.join(fam.modules)}: "
                         f"pip install {fam.requires or ' '.join(fam.modules)}")
    variant = variant or fam.default
    if fam.variants and not fam.any_variant and variant not in fam.variants:
        raise ModelError(f"{fam.name} has no model {variant!r}; it has {', '.join(fam.variants)}")
    mods = []
    for mname, marg in spec.modifiers:
        mod = _MODIFIERS.get(mname)
        if mod is None:
            raise ModelError(f"unknown modifier +{mname}; modifiers: {', '.join(_MODIFIERS) or 'none'}")
        if not mod.installed():
            raise ModelError(f"+{mname} needs {mod.requires}: pip install {mod.requires}")
        mods.append((mod, marg))
    # Options a modifier takes are its own; the rest go to the family.
    mod_keys = {key for mod, _ in mods for key in mod.options}
    ctx = Context(device=device, dtype=dtype, version=spec.version,
                  options={k: v for k, v in spec.options.items() if k not in mod_keys})
    try:
        model = fam.make(variant, ctx)
    except ModelError:
        raise
    except ImportError as error:
        raise ModelError(f"{fam.name}: {error}. Install it with: pip install {fam.requires}") from error
    for mod, marg in mods:
        mctx = Context(device=device, dtype=dtype, version=spec.version,
                       options={k: v for k, v in spec.options.items() if k in mod.options})
        model = mod.apply(model, marg, mctx)
    return model, spec


def discover(plugin_paths: list[str] | tuple[str, ...] = ()) -> list[str]:
    """Import the built-in families, plugin files and entry points; returns warnings."""
    problems = []
    builtin = importlib.import_module(f"{__name__}.families")
    for info in pkgutil.iter_modules(builtin.__path__):
        try:
            importlib.import_module(f"{builtin.__name__}.{info.name}")
        except Exception as error:  # a broken family must not take the others down
            problems.append(f"built-in family module {info.name}: {error}")
    env = os.environ.get("CRYSVIZ_ASE_PLUGINS", "")
    paths = [*plugin_paths, *(p for p in env.split(os.pathsep) if p)]
    for path in paths:
        try:
            name = f"crysviz_ase_plugin_{abs(hash(os.path.abspath(path)))}"
            spec = importlib.util.spec_from_file_location(name, path)
            if spec is None or spec.loader is None:
                raise ImportError("not a Python file")
            module = importlib.util.module_from_spec(spec)
            sys.modules[name] = module
            spec.loader.exec_module(module)
        except Exception as error:
            problems.append(f"plugin {path}: {error}")
    try:
        from importlib.metadata import entry_points
        for ep in entry_points(group="crysviz_ase.families"):
            try:
                ep.load()
            except Exception as error:
                problems.append(f"entry point {ep.name} ({ep.value}): {error}")
    except Exception as error:  # pragma: no cover - very old Python
        problems.append(f"entry points: {error}")
    return problems


def describe_families() -> str:
    """The --list text: every family with its models, and whether it is installed."""
    lines = []
    for fam in list_families():
        mark = "installed" if fam.installed() else f"pip install {fam.requires or ' '.join(fam.modules)}"
        names = f"{fam.name} (also {', '.join(fam.aliases)})" if fam.aliases else fam.name
        lines.append(f"{names}  [{mark}]")
        lines.append(f"    {fam.help}")
        for v, about in fam.variants.items():
            default = "  (default)" if v == fam.default else ""
            lines.append(f"    {fam.name}:{v}{default}" + (f"  {about}" if about else ""))
        lines.append("")
    if _MODIFIERS:
        lines.append("Modifiers (append to any model):")
        for mod in list_modifiers():
            mark = "installed" if mod.installed() else f"pip install {mod.requires}"
            lines.append(f"    +{mod.name}  {mod.help}  [{mark}]")
    return "\n".join(lines).rstrip()


def pick_device(requested: str) -> str:
    """auto: CUDA, then Apple MPS, then CPU."""
    if requested != "auto":
        return requested
    try:
        import torch
    except ImportError:
        return "cpu"
    if torch.cuda.is_available():
        return "cuda"
    mps = getattr(torch.backends, "mps", None)
    if mps is not None and mps.is_available():
        return "mps"
    return "cpu"


_SYMBOLS = (
    "X H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn "
    "Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce "
    "Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn "
    "Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl "
    "Mc Lv Ts Og"
).split()


def symbols(numbers) -> list[str] | None:
    """Atomic numbers -> sorted-by-Z element symbols (None when not given)."""
    if numbers is None:
        return None
    zs = sorted({int(z) for z in numbers if 0 < int(z) < len(_SYMBOLS)})
    return [_SYMBOLS[z] for z in zs] or None
