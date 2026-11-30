"""CrysViz compute server: ASE calculators behind Socket.IO.

CrysViz (docs/atomistic/aseClient.js) uses it the way it uses its in-browser
potentials: one `compute` request per energy / forces / stress evaluation, so
EFS, relaxation, MD (NVT/NPT, annealing), EOS and phonons all run with the
models this server offers, on this machine's CPU or GPU.

    crysviz-ase                                       # MACE-MPA-0 (downloaded once), best device
    crysviz-ase --list                                # every model family, installed or not
    crysviz-ase --model mace-mp:medium-mpa-0 --model orb --model pet-mad-s
    crysviz-ase --model emt                           # ASE's EMT (tests; no PyTorch)
    crysviz-ase --plugin my_models.py --model my-model

Install with pip install 'crysviz[ase]' (ASE, Flask-SocketIO); each model
family needs its own package as well (crysviz-ase --list names them).
python -m crysviz_ase is the same command.

Models are named by specs (crysviz_ase/__init__.py): family[:variant][@version]
[+modifier][,key=value...], e.g. mace-mp:medium+d3, upet:finetuned.ckpt,
sevennet:7net-mf-ompa,modal=mpa, or any ASE calculator as module:Factory.
Several --model: the first is the default, the page can switch between them,
and each loads on first use (--preload loads all at start).

Events (all answered through the Socket.IO acknowledgement):
    info     -> {server, protocol, models: [{id, label, loaded, elements, dtype}],
                 default, model, device, dtype, threads, elements}
    select   {model} -> {id, label, elements, dtype} or {error}   (loads it)
    compute  {numbers: int32 bytes, positions: float64 bytes (N x 3, Å),
              cell: 9 floats (rows a, b, c), pbc: bool, stress: bool, model?: id}
             -> {energy (eV), forces: float64 bytes (N x 3, eV/Å),
                 stress: 6 floats (ASE Voigt xx yy zz yz xz xy, eV/Å³) | None,
                 ms, model} or {error}
    getSpacegroup  (httk_symgen, optional)
"""
import argparse
import os
import socket
import sys
import threading
import time

import crysviz_ase

PROTOCOL = 3
# MACE-MPA-0 medium: mace-torch downloads it on first use and caches it (it
# used to be read from backend/external/MACE, which an installed package lacks).
DEFAULT_MODEL = "mace-mp:medium-mpa-0"


def parse_args(argv=None):
    p = argparse.ArgumentParser(description="CrysViz ASE compute server",
                                epilog="crysviz-ase --list shows every model family and its models.")
    p.add_argument("--model", action="append", metavar="SPEC",
                   help="a model to offer (repeatable; the first is the default). "
                        f"Default: {DEFAULT_MODEL}, MACE-MPA-0 medium (mace-torch downloads it once)")
    p.add_argument("--list", action="store_true", help="list model families and their models, then exit")
    p.add_argument("--plugin", action="append", default=[], metavar="FILE",
                   help="a Python file that registers more model families (repeatable; also CRYSVIZ_ASE_PLUGINS)")
    p.add_argument("--preload", action="store_true", help="load every --model at start instead of on first use")
    p.add_argument("--device", default="auto", help="auto (cuda, then mps, then cpu), cpu, cuda, mps")
    p.add_argument("--dtype", default="float32", choices=["float32", "float64"],
                   help="model precision where the model lets you choose; float32 is about twice as fast")
    p.add_argument("--threads", type=int, default=0,
                   help="CPU threads: PyTorch's, OpenMP's (xTB, NEP) and TensorFlow's (GRACE); default: theirs")
    p.add_argument("--host", default="127.0.0.1",
                   help="interface to listen on; 0.0.0.0 exposes the server (no authentication) to the network")
    p.add_argument("--port", type=int, default=5001)
    return p.parse_args(argv)


def apply_threads(n):
    """--threads: PyTorch's where it is installed; OpenMP (xTB, NEP) and
    TensorFlow (GRACE) read the variables when they load, after this. It used
    to import torch unasked, so a server without PyTorch failed on --threads."""
    for variable in ("OMP_NUM_THREADS", "TF_NUM_INTRAOP_THREADS"):
        os.environ[variable] = str(n)
    try:
        import torch
    except ImportError:
        return
    torch.set_num_threads(n)


def torch_threads():
    try:
        import torch
        return torch.get_num_threads()
    except ImportError:
        return None


class ModelPool:
    """The models this server offers, loaded on first use and kept."""

    def __init__(self, specs, device, dtype):
        self.specs = list(dict.fromkeys(specs))
        self.default = self.specs[0]
        self.device = device
        self.dtype = dtype
        self.loaded = {}     # spec -> crysviz_ase.Model
        self.atoms = {}      # spec -> Atoms kept between requests (neighbour caches)
        self.errors = {}     # spec -> message of the last failed load
        self.lock = threading.Lock()

    def get(self, spec):
        if spec not in self.specs:
            raise crysviz_ase.ModelError(f"this server does not offer {spec!r}; it offers {', '.join(self.specs)}")
        with self.lock:
            if spec not in self.loaded:
                t0 = time.perf_counter()
                print(f"loading {spec} …", flush=True)
                try:
                    model, _ = crysviz_ase.load(spec, device=self.device, dtype=self.dtype)
                except Exception as error:
                    self.errors[spec] = str(error)
                    raise
                self.errors.pop(spec, None)
                self.loaded[spec] = model
                print(f"loaded {spec}: {model.label} ({time.perf_counter() - t0:.1f} s)", flush=True)
            return self.loaded[spec]

    def describe(self, spec):
        model = self.loaded.get(spec)
        return {
            "id": spec,
            "label": model.label if model else spec,
            "loaded": model is not None,
            "elements": model.elements if model else None,
            "dtype": (model.dtype or self.dtype) if model else None,
            "error": self.errors.get(spec),
        }


def startup_line(pool, host, port):
    """What the server prints once it listens. The precision is the default
    model's, as info reports it: a family may fix its own (EMT runs in
    float64 whatever --dtype says), and --dtype only applies where it does not."""
    default = pool.describe(pool.default)
    others = f"; also offers {', '.join(pool.specs[1:])}" if len(pool.specs) > 1 else ""
    return (f"CrysViz ASE server: {default['label']} on {pool.device} ({default['dtype'] or pool.dtype}, "
            f"{torch_threads() or 1} CPU threads){others} at http://{host}:{port}")


def create_app(pool):
    import numpy as np
    from ase import Atoms
    from flask import Flask
    from flask_socketio import SocketIO, emit

    app = Flask(__name__)
    socketio = SocketIO(app, cors_allowed_origins="*", max_http_buffer_size=64 * 1024 * 1024)
    # One evaluation at a time: calculators are not thread-safe, and a GPU runs
    # one model at a time anyway.
    compute_lock = threading.Lock()

    def atoms_for(spec, model, numbers, positions, cell, pbc):
        # The Atoms object is kept per model (positions and cell updated in
        # place) so calculators that cache neighbour data can.
        atoms = pool.atoms.get(spec)
        if atoms is None or len(atoms) != len(numbers) or not np.array_equal(atoms.numbers, numbers) \
                or bool(atoms.pbc.all()) != pbc:
            atoms = Atoms(numbers=numbers, positions=positions, cell=cell, pbc=pbc)
            atoms.calc = model.calc
            pool.atoms[spec] = atoms
        else:
            atoms.set_cell(cell, scale_atoms=False)
            atoms.positions = positions
        return atoms

    @socketio.on("info")
    def info():
        default = pool.describe(pool.default)
        return {
            "server": "crysviz-ase",
            "protocol": PROTOCOL,
            "models": [pool.describe(s) for s in pool.specs],
            "default": pool.default,
            # protocol 2 fields, for the default model
            "model": default["label"],
            "device": pool.device,
            "dtype": default["dtype"] or pool.dtype,
            "threads": torch_threads(),
            "elements": default["elements"],
        }

    @socketio.on("select")
    def select(data):
        spec = (data or {}).get("model") or pool.default
        try:
            pool.get(spec)
        except crysviz_ase.ModelError as error:
            return {"error": str(error)}
        except Exception as error:
            return {"error": f"{type(error).__name__}: {error}"}
        return pool.describe(spec)

    @socketio.on("compute")
    def compute(data):
        spec = data.get("model") or pool.default
        try:
            model = pool.get(spec)
            numbers = np.frombuffer(data["numbers"], dtype=np.int32)
            positions = np.frombuffer(data["positions"], dtype=np.float64).reshape(-1, 3)
            cell = np.asarray(data["cell"], dtype=np.float64).reshape(3, 3)
            pbc = bool(data.get("pbc", True))
            want_stress = bool(data.get("stress", True)) and pbc
            if len(numbers) != len(positions):
                return {"error": f"{len(numbers)} atomic numbers for {len(positions)} positions"}
            if model.elements:
                missing = sorted({crysviz_ase.symbols([z])[0] for z in set(numbers.tolist())} - set(model.elements))
                if missing:
                    return {"error": f"{model.label} has no parameters for {', '.join(missing)}"}
            with compute_lock:
                t0 = time.perf_counter()
                atoms = atoms_for(spec, model, numbers, positions, cell, pbc)
                energy = float(atoms.get_potential_energy())
                forces = np.ascontiguousarray(atoms.get_forces(), dtype=np.float64)
                stress = atoms.get_stress(voigt=True).tolist() if want_stress else None
                ms = (time.perf_counter() - t0) * 1000.0
            return {"energy": energy, "forces": forces.tobytes(), "stress": stress, "ms": ms, "model": spec}
        except crysviz_ase.ModelError as error:
            return {"error": str(error)}
        except Exception as error:  # reported to the page, which shows it
            pool.atoms.pop(spec, None)
            return {"error": f"{type(error).__name__}: {error}"}

    @socketio.on("getSpacegroup")
    def getSpacegroup(data):
        try:
            from httk_symgen.structure_generator import StructureSolver
            from httk_symgen.utils.crystal import StructureRepr_from_dict, StructureSolver_input_from_StructureRepr
            from httk_symgen.utils.symmetry import Spacegroup
        except ImportError:
            emit("result", {"result": "getSpacegroup needs httk_symgen (pip install httk_symgen)"})
            return
        struc = StructureRepr_from_dict({"lattice": data.get("lattice"), "elements": data.get("elements"),
                                         "fractional_coordinates": data.get("positions")})
        solver = StructureSolver.from_protostructure_ID(StructureSolver_input_from_StructureRepr(struc)[0])
        spg = Spacegroup(solver.spgp)
        orbits = " ".join(f"{o.multiplicity}{o.wp_letter}" for o in solver.orbitlist)
        emit("result", {"result": f"{spg.symbol} ({spg.number}), {orbits}"})

    return app, socketio


def nodelay_accept():
    # Every request is a few small WebSocket frames; with Nagle's algorithm on,
    # the server's second small write of a reply waits for the client's delayed
    # ACK, about 40 ms per request (measured: 44 ms round trip for a 0.5 ms EMT
    # evaluation). Werkzeug does not set TCP_NODELAY on accepted sockets.
    accept = socket.socket.accept

    def accept_nodelay(self):
        conn, addr = accept(self)
        try:
            conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except OSError:
            pass
        return conn, addr

    socket.socket.accept = accept_nodelay


def main(argv=None):
    args = parse_args(argv)
    for problem in crysviz_ase.discover(args.plugin):
        print(f"warning: {problem}", file=sys.stderr)
    if args.list:
        print(crysviz_ase.describe_families())
        return 0
    # The server's own needs (the [ase] extra); --list above works without them.
    try:
        import ase  # noqa: F401
        import flask  # noqa: F401
        import flask_socketio  # noqa: F401
    except ImportError as error:
        print(f"crysviz-ase needs {error.name or 'ASE and Flask-SocketIO'}: pip install 'crysviz[ase]'", file=sys.stderr)
        return 2
    specs = args.model or [DEFAULT_MODEL]
    for spec in specs:  # fail fast on a typo, before anything loads
        try:
            crysviz_ase.check(spec)
        except crysviz_ase.ModelError as error:
            print(f"error: {error}", file=sys.stderr)
            return 2
    if args.threads > 0:
        apply_threads(args.threads)
    pool = ModelPool(specs, crysviz_ase.pick_device(args.device), args.dtype)
    # The default model loads now (so a broken install shows at start); the
    # others on first use unless --preload.
    for spec in (pool.specs if args.preload else [pool.default]):
        try:
            pool.get(spec)
        except Exception as error:
            print(f"error: {spec}: {error}", file=sys.stderr)
            return 1
    nodelay_accept()
    app, socketio = create_app(pool)
    print(startup_line(pool, args.host, args.port), flush=True)
    socketio.run(app, host=args.host, port=args.port, allow_unsafe_werkzeug=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
