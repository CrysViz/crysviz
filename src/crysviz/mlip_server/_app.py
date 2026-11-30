"""The Socket.IO server that CrysViz's ASE potential talks to (docs/atomistic/aseClient.js).

Protocol 3, the one backend/server.py spoke since October 2026, so pages from then on connect
too (CrysViz 0.11.0, with its relaxStructure protocol, does not). Each request is answered through the Socket.IO acknowledgement:

    info     -> {server: "crysviz-ase", protocol: 3, default: id, device, dtype,
                 models: [{id, label, loaded, elements, device, dtype, error}]}
                (device and dtype at the top are the default model's)
    select   {model: id} -> that model's entry once it is loaded, or {error}
    compute  {model: id, numbers: int32 bytes, positions: float64 bytes (N x 3, Å),
              cell: 9 floats (rows a, b, c, Å), pbc: bool, stress: bool}
             -> {energy (eV), forces: float64 bytes (N x 3, eV/Å),
                 stress: 6 floats (ASE Voigt xx yy zz yz xz xy, eV/Å³) or None, ms, model}
                or {error}

A server of your own that answers these three events works with the page too.
Only the models given when the server started can be selected: nothing the page
sends is imported or run.
"""

from __future__ import annotations

import socket
import threading
import time

from ._models import ModelError, ModelPool

PROTOCOL = 3
DEFAULT_PORT = 5001


def create_app(pool: ModelPool):
    """The Flask app and its SocketIO, serving the models in ``pool``."""
    try:
        import numpy as np
        from ase import Atoms
        from flask import Flask
        from flask_socketio import SocketIO
    except ImportError as error:
        raise ImportError(f"the MLIP server needs its extra: pip install 'crysviz[mlip-server]' ({error})") from error

    app = Flask(__name__)
    socketio = SocketIO(app, async_mode="threading", cors_allowed_origins="*", max_http_buffer_size=64 * 1024 * 1024)
    # One evaluation at a time: calculators are not thread-safe, and a GPU runs one model at a time anyway.
    compute_lock = threading.Lock()
    # One Atoms object per model, updated in place, so calculators that cache neighbour lists can.
    atoms_by_model: dict[str, Atoms] = {}

    def atoms_for(model_id, calc, numbers, positions, cell, pbc):
        atoms = atoms_by_model.get(model_id)
        if atoms is None or not np.array_equal(atoms.numbers, numbers) or bool(atoms.pbc.all()) != pbc:
            atoms = Atoms(numbers=numbers, positions=positions, cell=cell, pbc=pbc)
            atoms.calc = calc
            atoms_by_model[model_id] = atoms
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
            "default": pool.default,
            "device": default["device"],
            "dtype": default["dtype"],
            "models": [pool.describe(model_id) for model_id in pool.entries],
        }

    @socketio.on("select")
    def select(data):
        model_id = (data or {}).get("model") or pool.default
        try:
            pool.get(model_id)
        except Exception as error:
            return {"error": _message(error)}
        return pool.describe(model_id)

    @socketio.on("compute")
    def compute(data):
        model_id = data.get("model") or pool.default
        try:
            calc = pool.get(model_id).calc
            numbers = np.frombuffer(data["numbers"], dtype=np.int32)
            positions = np.frombuffer(data["positions"], dtype=np.float64).reshape(-1, 3)
            cell = np.asarray(data["cell"], dtype=np.float64).reshape(3, 3)
            pbc = bool(data.get("pbc", True))
            if len(numbers) != len(positions):
                return {"error": f"{len(numbers)} atomic numbers for {len(positions)} positions"}
            with compute_lock:
                start = time.perf_counter()
                atoms = atoms_for(model_id, calc, numbers, positions, cell, pbc)
                energy = float(atoms.get_potential_energy())
                forces = np.ascontiguousarray(atoms.get_forces(), dtype=np.float64)
                stress = atoms.get_stress(voigt=True).tolist() if pbc and data.get("stress", True) else None
                ms = (time.perf_counter() - start) * 1000.0
            return {"energy": energy, "forces": forces.tobytes(), "stress": stress, "ms": ms, "model": model_id}
        except Exception as error:  # reported to the page, which shows it
            atoms_by_model.pop(model_id, None)
            return {"error": _message(error)}

    return app, socketio


def _message(error: Exception) -> str:
    return str(error) if isinstance(error, ModelError) else f"{type(error).__name__}: {error}"


class Server:
    """An MLIP server on ``host:port`` (port 0 takes any free one).

    ``models`` is what :class:`ModelPool` takes: a calculator, a spec such as ``"mace"``, a
    function that returns a calculator, or a dict of id -> any of these. The default (first)
    model loads now, so a broken install fails here rather than at the first step.
    :meth:`serve_forever` blocks; :meth:`start` serves from a background thread.
    """

    def __init__(self, models: object, host: str = "127.0.0.1", port: int = DEFAULT_PORT):
        self.pool = ModelPool(models)
        app, _ = create_app(self.pool)
        self.pool.get(self.pool.default)
        from werkzeug.serving import ThreadedWSGIServer, WSGIRequestHandler  # installed with flask

        class QuietHandler(WSGIRequestHandler):
            def log_request(self, *args):  # one line per connection is noise in a script; errors still print
                pass

        class NoDelayServer(ThreadedWSGIServer):
            # Without TCP_NODELAY each reply waits ~40 ms for the client's delayed ACK
            # (measured: 44 ms round trip for a 0.5 ms EMT evaluation, 2-3 ms with it).
            def get_request(self):
                connection, address = super().get_request()
                connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                return connection, address

        self._httpd = NoDelayServer(host, port, app, handler=QuietHandler)
        self._thread: threading.Thread | None = None
        self.url = f"http://{host}:{self._httpd.server_port}"

    def serve_forever(self) -> None:
        self._httpd.serve_forever()

    def start(self) -> "Server":
        self._thread = threading.Thread(target=self.serve_forever, name="crysviz-mlip-server", daemon=True)
        self._thread.start()
        return self

    def close(self) -> None:
        if self._thread is not None:
            self._httpd.shutdown()
            self._thread.join()
            self._thread = None
        self._httpd.server_close()

    def __enter__(self) -> "Server":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


def serve(models: object, host: str = "127.0.0.1", port: int = DEFAULT_PORT) -> None:
    """Serve ``models`` until Ctrl-C (see :class:`Server`)."""
    with Server(models, host, port) as server:
        print(f"CrysViz MLIP server: {', '.join(server.pool.entries)} at {server.url}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
