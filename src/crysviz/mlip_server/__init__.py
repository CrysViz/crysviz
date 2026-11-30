"""Serve any ASE calculator to CrysViz.

From the command line (``pip install 'crysviz[mlip-server]'``; ``crysviz[mace]`` adds MACE)::

    crysviz-mlip-server                                  # MACE-MPA-0
    crysviz-mlip-server --model emt --model my_calc.py:make,cutoff=5

or from Python, with a calculator you built yourself::

    from ase.calculators.emt import EMT
    from crysviz.mlip_server import serve
    serve(EMT())                        # or serve({"emt": EMT(), "mace": "mace"})

In the app, choose the ASE potential in the Atomistic window and press Connect.
``Viewer(calculator=...)`` starts a server and connects it by itself, and
``Viewer.connect_ase(url=...)`` connects to one already running. The wire protocol
is in ``_app.py``; the guide is agent_guides/MLIPServer.md.
"""

from ._app import DEFAULT_PORT, Server, serve
from ._models import ALIASES, DEFAULT_MODEL, Model, ModelError, resolve

__all__ = ["serve", "Server", "Model", "ModelError", "resolve", "ALIASES", "DEFAULT_MODEL", "DEFAULT_PORT"]
