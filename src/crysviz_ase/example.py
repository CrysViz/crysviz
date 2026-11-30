"""One model served to CrysViz: the helper behind backend/examples/*/server.py.

An example server is a function that returns an ASE calculator, plus a few
facts about it (its default model, the pip package, where the calculator class
lives). Example.serve() registers that function as a model family and runs
the CrysViz ASE server (crysviz_ase.server, the crysviz-ase command) with it,
so the protocol, the options (--port, --device,
--dtype, --preload, ...) and the page's model menu are the main server's.
Two switches need no model weights at all:

    --check     import the calculator class and print where it lives and the
                package version; loads no model and downloads nothing
    --dry-run   serve ASE's EMT (--dry-run lj: Lennard-Jones) under the
                example's model names, after checking the model options: tests
                the server, the connection from CrysViz and the command line
                without the model's package or weights

    python backend/examples/mace/server.py --check
    python backend/examples/mace/server.py --dry-run --model medium-omat-0

The make function is make(model, device, dtype, **options) -> calculator:
`model` is the name or path after --model, and every keyword argument it
declares is a spec option (--model NAME,key=value), converted to the type of
its default. It may return a crysviz_ase.Model to set the label and elements.
"""
from __future__ import annotations

import argparse
import dataclasses
import importlib
import importlib.metadata
import inspect
import os
import sys
import warnings
from pathlib import Path
from typing import Any, Callable

from crysviz_ase import Model, ModelError, _has_module, discover, family

__all__ = ["Example"]

_YES = ("1", "true", "yes", "on")
_NO = ("0", "false", "no", "off")


def _cast(key: str, raw: str, default: Any) -> Any:
    """An option's text, as the type of the make function's default for it."""
    if isinstance(default, bool):
        word = raw.strip().lower()
        if word not in _YES + _NO:
            raise ModelError(f"option {key}={raw!r}: expected true or false")
        return word in _YES
    if isinstance(default, (int, float)):
        try:
            return type(default)(raw)
        except ValueError as error:
            raise ModelError(f"option {key}={raw!r}: {error}") from error
    return raw  # str, None or no default: the text itself


def _version(package: str) -> str | None:
    try:
        return importlib.metadata.version(package.split("[")[0].strip())
    except importlib.metadata.PackageNotFoundError:
        return None


def _is_calculator(obj: Any) -> bool:
    from ase.calculators.calculator import BaseCalculator
    return inspect.isclass(obj) and issubclass(obj, BaseCalculator)


@dataclasses.dataclass
class Example:
    """A model family for one example server."""
    name: str                            # the family: the page lists models as name:model
    make: Callable[..., Any]             # make(model, device, dtype, **options) -> calculator or Model
    default: str                         # the model served without --model
    label: str = ""                      # what the page shows before the model's name
    imports: tuple[str, ...] = ()        # "module:attribute" that --check imports (nothing is loaded)
    package: str = ""                    # the pip distribution, for --check and --list
    modules: tuple[str, ...] = ()        # import names that must be present (refused early if not)
    models: dict[str, str] = dataclasses.field(default_factory=dict)  # known names -> one line each
    weights: str = ""                    # where the weights come from, for --list

    # -- what the server loads ------------------------------------------------

    def options(self, raw: dict[str, str], version: str | None = None) -> dict[str, Any]:
        """The spec's key=value options as make()'s keyword arguments; refuses unknown ones."""
        params = inspect.signature(self.make).parameters
        known = [name for name, p in list(params.items())[3:]
                 if p.kind in (p.POSITIONAL_OR_KEYWORD, p.KEYWORD_ONLY)]
        raw = dict(raw)
        if version is not None:  # model@1.5.0 is the option version=1.5.0
            if "version" not in known:
                raise ModelError(f"{self.name} takes no @version")
            raw.setdefault("version", version)
        unknown = sorted(set(raw) - set(known))
        if unknown:
            takes = f"; it takes {', '.join(known)}" if known else "; it takes none"
            raise ModelError(f"{self.name}: unknown option(s) {', '.join(unknown)}{takes}")
        return {key: _cast(key, value, params[key].default) for key, value in raw.items()}

    def describe(self, model: str) -> str:
        name = Path(model).name if ("/" in model or "\\" in model) else model
        return f"{self.label or self.name} {name}"

    def calculator(self, model: str, device: str = "cpu", dtype: str = "float32",
                   options: dict[str, str] | None = None, version: str | None = None) -> Model:
        """The real model."""
        result = self.make(model, device, dtype, **self.options(options or {}, version))
        return result if isinstance(result, Model) else Model(result, label=self.describe(model))

    def stand_in(self, model: str, kind: str = "emt", options: dict[str, str] | None = None,
                 version: str | None = None) -> Model:
        """--dry-run: ASE's EMT (or Lennard-Jones) under the model's name; the options are still checked."""
        self.options(options or {}, version)
        label = f"{self.describe(model)} [dry run: {kind.upper()}]"
        if kind == "lj":
            from ase.calculators.lj import LennardJones
            return Model(LennardJones(sigma=2.5, epsilon=0.01, rc=7.5, smooth=True), label=label, dtype="float64")
        from ase.calculators.emt import EMT, parameters
        return Model(EMT(), label=label, elements=sorted(parameters), dtype="float64")

    def register(self, name: str | None = None, dry_run: str | None = None) -> str:
        """Register the family (under `name`, default self.name); returns the name."""
        name = name or self.name

        def make(variant, ctx):
            model = variant or self.default
            if dry_run:
                return self.stand_in(model, dry_run, ctx.options, ctx.version)
            return self.calculator(model, ctx.device, ctx.dtype, ctx.options, ctx.version)

        with warnings.catch_warnings():
            # An example may share its name with a built-in family (mace, orb,
            # ...): replacing it is the point, its own code is what runs.
            warnings.simplefilter("ignore")
            family(name, help=f"{self.label or self.name} (example server)",
                   requires=self.package, modules=() if dry_run else self.modules,
                   variants=self.models, default=self.default, any_variant=True)(make)
        return name

    # -- the command line -----------------------------------------------------

    def requirements(self) -> str:
        """The example's requirements.txt, relative to the working directory when it can be."""
        path = Path(inspect.getfile(self.make)).resolve().parent / "requirements.txt"
        try:
            return os.path.relpath(path)
        except ValueError:  # another drive (Windows)
            return str(path)

    def check(self) -> tuple[bool, str]:
        """Import the calculator class(es) without loading a model: (ok, report)."""
        version = _version(self.package) if self.package else None
        lines = [f"{self.label or self.name}: {self.package or 'no package'} "
                 f"{version or ('not installed' if self.package else '')}".rstrip()]
        ok = True
        for where in self.imports:
            module, _, attribute = where.partition(":")
            try:
                obj = importlib.import_module(module)
                if attribute:
                    obj = getattr(obj, attribute)
            except Exception as error:  # ImportError, AttributeError, or a package failing on import
                ok = False
                lines.append(f"  missing  {where}  ({type(error).__name__}: {error})")
                continue
            kind = "ASE calculator" if _is_calculator(obj) else ("class" if inspect.isclass(obj) else "function")
            lines.append(f"  ok       {where}  ({kind})")
        if not ok:
            lines.append(f"install: pip install -r {self.requirements()}")
        return ok, "\n".join(lines)

    def listing(self) -> str:
        """--list: the known models, where the weights come from, what to install."""
        lines = [f"{self.label or self.name} ({self.package or 'ASE only'}): --model NAME[,option=value]"]
        width = max((len(m) for m in self.models), default=0)
        for model, about in self.models.items():
            mark = "  (default)" if model == self.default else ""
            lines.append(f"  {model.ljust(width)}  {about}{mark}")
        options = [name for name in list(inspect.signature(self.make).parameters)[3:]]
        if options:
            lines.append(f"options: {', '.join(options)}")
        if self.weights:
            lines.append(f"weights: {self.weights}")
        lines.append(f"install: pip install -r {self.requirements()}")
        return "\n".join(lines)

    def serve(self, argv: list[str] | None = None) -> int:
        """The example's command line; everything it does not know goes to crysviz-ase."""
        parser = argparse.ArgumentParser(
            description=f"CrysViz compute server for {self.label or self.name} (an example to build on)",
            epilog="Every other option is crysviz-ase's: --port, --host, --device, --dtype, "
                   "--preload (crysviz-ase --help).")
        parser.add_argument("--model", action="append", metavar="NAME",
                            help=f"a model name or file, options after commas (repeatable; the first is "
                                 f"the default). Default: {self.default}. --list shows the names")
        parser.add_argument("--list", action="store_true", help="list this example's models and exit")
        parser.add_argument("--check", action="store_true",
                            help="import the calculator class and exit: loads no model, downloads nothing")
        parser.add_argument("--dry-run", nargs="?", const="emt", choices=("emt", "lj"),
                            help="serve ASE's EMT (or lj) in place of the model: tests the server and "
                                 "CrysViz without the model's package or weights")
        parser.add_argument("--threads", type=int, default=0,
                            help="CPU threads: PyTorch's, OpenMP's (xTB, NEP) and TensorFlow's (GRACE)")
        args, rest = parser.parse_known_args(argv)
        if args.threads > 0:
            # crysviz-ase sets PyTorch's threads (and needs PyTorch for
            # it); the packages without PyTorch read these when they load.
            for variable in ("OMP_NUM_THREADS", "TF_NUM_INTRAOP_THREADS"):
                os.environ[variable] = str(args.threads)
            if _has_module("torch"):
                rest += ["--threads", str(args.threads)]
        if args.check:
            ok, report = self.check()
            print(report)
            return 0 if ok else 1
        if args.list:
            print(self.listing())
            return 0
        missing = [m for m in self.modules if not _has_module(m)]
        if missing and not args.dry_run:
            print(f"error: {self.label or self.name} needs {self.package or ', '.join(missing)}, which this "
                  f"Python ({sys.executable}) does not have: pip install -r {self.requirements()} "
                  "(or --dry-run to test the server without it)", file=sys.stderr)
            return 2
        from crysviz_ase import server  # the protocol and the rest of the command line
        discover()     # the built-in families first, so this family replaces one of the same name
        self.register(dry_run=args.dry_run)
        if args.dry_run:
            print(f"dry run: {args.dry_run.upper()} stands in for {self.label or self.name}; "
                  "no model is loaded", file=sys.stderr)
        server_argv = []
        for model in args.model or [self.default]:
            server_argv += ["--model", f"{self.name}:{model}"]
        return server.main(server_argv + rest)
