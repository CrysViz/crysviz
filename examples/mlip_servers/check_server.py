"""Check a running CrysViz MLIP server (crysviz-mlip-server, an example here, or your own) the way CrysViz uses it: one energy,
forces and stress evaluation of small cells, then finite differences of the
energy against the forces and the stress, which catch wrong units and signs
(a stress in GPa instead of eV/Å³, say) before a relaxation goes wrong.

    python examples/mlip_servers/check_server.py                          # http://localhost:5001: Si and NaCl
    python examples/mlip_servers/check_server.py --url http://localhost:5002 --model emt
    python examples/mlip_servers/check_server.py --wait 1800              # the server is still downloading its model
    python examples/mlip_servers/check_server.py --structures cu          # crysviz-mlip-server --model emt (EMT has no Si)
    python examples/mlip_servers/check_server.py --no-fd                  # direct-force models (orb-v3-direct, ...)

Needs the server's packages and a Socket.IO client: pip install 'crysviz[mlip-server]'
websocket-client. Exits 0 when every check passes, 1 otherwise.
"""
import argparse
import math
import sys
import time

import numpy as np

GPA = 160.21766208  # eV/Å³ -> GPa

# Forces are compared at h = 0.01 Å, the stress at strain 0.5 %: wide enough for
# float32 models (energy noise ~1e-4 eV), narrow enough that the derivative holds.
FORCE_STEP, STRAIN_STEP = 0.01, 0.005
FORCE_TOL, STRESS_TOL_GPA, REL_TOL = 0.05, 0.05, 0.05


def structures(names):
    """Small rattled, slightly strained cells (so forces and stress are not zero by symmetry)."""
    from ase.build import bulk
    made = {
        "si": ("Si diamond", lambda: bulk("Si", "diamond", a=5.43, cubic=True)),
        "nacl": ("NaCl rocksalt", lambda: bulk("NaCl", "rocksalt", a=5.64, cubic=True)),
        "cu": ("Cu fcc", lambda: bulk("Cu", "fcc", a=3.61, cubic=True)),
    }
    for name in names:
        if name not in made:
            raise SystemExit(f"unknown structure {name!r}; choose from {', '.join(made)}")
        title, build = made[name]
        atoms = build()
        atoms.rattle(0.03, seed=7)
        atoms.set_cell(atoms.cell.array @ np.diag([1.01, 1.0, 0.995]), scale_atoms=True)
        yield title, atoms


def request(atoms, model):
    data = {"numbers": atoms.numbers.astype(np.int32).tobytes(), "positions": atoms.positions.astype(np.float64).tobytes(),
            "cell": atoms.cell.array.reshape(-1).tolist(), "pbc": True, "stress": True}
    if model:
        data["model"] = model
    return data


def check(call, names=("si", "nacl"), model=None, fd=True, out=print):
    """Run the checks through `call(event, data=None) -> reply`; True when all pass."""
    info = call("info")
    ids = [m["id"] for m in info.get("models", [])]
    out(f"server: {info.get('server')} protocol {info.get('protocol')}, device {info.get('device')}, "
        f"models: {', '.join(ids)}")
    chosen = model or info.get("default")
    selected = call("select", {"model": chosen})
    if selected.get("error"):  # a model's entry carries error: None once it loads
        out(f"FAIL select {chosen}: {selected['error']}")
        return False
    out(f"model: {chosen} ({selected.get('label')}, {selected.get('device')}, {selected.get('dtype')})"
        + ("" if model else ", the server's default"))
    ok = True

    def energy(atoms):
        reply = call("compute", request(atoms, model))
        if reply.get("error"):
            raise RuntimeError(reply["error"])
        return reply

    for title, atoms in structures(names):
        try:
            reply = energy(atoms)
        except RuntimeError as error:
            out(f"FAIL {title}: {error}")
            ok = False
            continue
        e = reply["energy"]
        forces = np.frombuffer(reply["forces"], dtype=np.float64).reshape(-1, 3)
        stress = np.asarray(reply["stress"] if reply["stress"] is not None else [math.nan] * 6)
        n = len(atoms)
        out(f"{title} ({n} atoms): E = {e:.4f} eV ({e / n:.4f} eV/atom), max |F| {np.abs(forces).max():.3f} eV/Å, "
            f"stress xx yy zz {' '.join(f'{s * GPA:.2f}' for s in stress[:3])} GPa, {reply.get('ms', 0):.0f} ms")
        if not (np.isfinite(e) and np.isfinite(forces).all() and np.isfinite(stress).all()) or forces.shape != (n, 3):
            out("  FAIL: energy, forces or stress missing or not finite")
            ok = False
            continue
        if not fd:
            continue
        try:
            # Force on atom 0 along x: -dE/dx.
            shifted = []
            for sign in (1, -1):
                moved = atoms.copy()
                moved.positions[0, 0] += sign * FORCE_STEP
                shifted.append(energy(moved)["energy"])
            f_fd = -(shifted[0] - shifted[1]) / (2 * FORCE_STEP)
            good = abs(f_fd - forces[0, 0]) <= FORCE_TOL + REL_TOL * abs(f_fd)
            out(f"  force atom 0 x: {forces[0, 0]:.4f}, finite difference {f_fd:.4f} eV/Å  {'ok' if good else 'FAIL'}")
            ok &= good
            # Stress xx: (1/V) dE/d(strain xx), positive under tension as in ASE.
            strained = []
            for sign in (1, -1):
                cell = atoms.copy()
                cell.set_cell(atoms.cell.array @ np.diag([1 + sign * STRAIN_STEP, 1, 1]), scale_atoms=True)
                strained.append(energy(cell)["energy"])
            s_fd = (strained[0] - strained[1]) / (2 * STRAIN_STEP * atoms.get_volume()) * GPA
            good = abs(s_fd - stress[0] * GPA) <= STRESS_TOL_GPA + REL_TOL * abs(s_fd)
            out(f"  stress xx: {stress[0] * GPA:.3f}, finite difference {s_fd:.3f} GPa  {'ok' if good else 'FAIL'}"
                + ("" if good else "  (eV/Å³ and ASE's sign expected; a GPa stress is 160x too large)"))
            ok &= good
        except RuntimeError as error:
            out(f"  FAIL finite differences: {error}")
            ok = False
    out("all checks passed" if ok else "some checks FAILED")
    return ok


def connect(url, wait):
    """A python-socketio client, retrying until the server listens (it loads its model first)."""
    try:
        import socketio
    except ImportError:
        raise SystemExit("needs python-socketio: pip install 'crysviz[mlip-server]'")
    # Checked first: without it python-socketio only logs a warning and every
    # connect fails as "Unexpected connection error", which would look like a
    # server that is not up yet until --wait runs out.
    try:
        import websocket  # noqa: F401  (websocket-client)
    except ImportError:
        raise SystemExit("needs websocket-client: pip install websocket-client")
    deadline = time.monotonic() + wait
    while True:
        client = socketio.Client()
        try:
            client.connect(url, transports=["websocket"], wait_timeout=10)
            return client
        except Exception as error:  # not listening yet
            if time.monotonic() > deadline:
                raise SystemExit(f"no CrysViz ASE server at {url} ({error})")
            time.sleep(2)


def main(argv=None):
    p = argparse.ArgumentParser(description="Check a CrysViz ASE server: energy, forces, stress, finite differences")
    p.add_argument("--url", default="http://localhost:5001")
    p.add_argument("--model", help="a model id the server offers (default: the server's default)")
    p.add_argument("--structures", default="si,nacl", help="comma-separated: si, nacl, cu (default si,nacl)")
    p.add_argument("--no-fd", action="store_true",
                   help="skip the finite-difference checks (models whose forces are not the energy's derivative)")
    p.add_argument("--wait", type=float, default=60, help="seconds to wait for the server to listen (default 60)")
    args = p.parse_args(argv)
    client = connect(args.url, args.wait)
    try:
        ok = check(lambda event, data=None: client.call(event, data, timeout=1800),
                   names=[s.strip() for s in args.structures.split(",") if s.strip()],
                   model=args.model, fd=not args.no_fd)
    finally:
        client.disconnect()
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
