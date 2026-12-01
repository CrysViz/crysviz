"""crysviz-mlip-server: serve ASE calculators to CrysViz."""

from __future__ import annotations

import argparse
import sys
from typing import Sequence

from . import ALIASES, DEFAULT_MODEL, DEFAULT_PORT, ModelError, serve

EPILOG = f"""\
A SPEC is {' or '.join(ALIASES)} (mace takes a model name, URL or file: mace:medium-omat-0),
or any ASE calculator class or factory: module:factory or path/to/file.py:factory.
Keyword arguments follow as ,key=value:

  crysviz-mlip-server --model mace,dispersion=true,device=cuda
  crysviz-mlip-server --model ase.calculators.lj:LennardJones,sigma=2.3
  crysviz-mlip-server --model orb_models.forcefield.pretrained:orb_v3_conservative_inf_omat
"""


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="crysviz-mlip-server", epilog=EPILOG, formatter_class=argparse.RawDescriptionHelpFormatter,
        description="Serve ASE calculators to the ASE potential of CrysViz's Atomistic window.")
    parser.add_argument("--model", action="append", metavar="SPEC",
                        help=f"a model to offer; repeat it to offer several, the first is the default "
                             f"(default: {DEFAULT_MODEL})")
    parser.add_argument("--host", default="127.0.0.1",
                        help="interface to listen on; 0.0.0.0 serves other machines, with no authentication")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    args = parser.parse_args(argv)
    specs = args.model or [DEFAULT_MODEL]
    try:
        serve({spec: spec for spec in specs}, args.host, args.port)
    except (ModelError, ImportError, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
