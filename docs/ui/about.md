# CrysViz - Crystal Structure Visualisation & Analysis

## Light-weight browser-based crystal structure visualisation and analysis with on-device rendering.

Version {{version}} Beta

Source code and issues: [github.com/CrysViz/crysviz](https://github.com/CrysViz/crysviz)

Manual: [crysviz.github.io/manual](https://crysviz.github.io/manual/#home)

## Maintainers
- **[Florian Trybel](https://github.com/ftrybel)** - Project lead
- **[Abhijith S Parackal](https://github.com/Abhivega)**
- **[Rickard Armiento](https://github.com/rartino)**
- **[Oscar Bulancea-Lindvall](https://github.com/oscarlindbul)**
- **[Henricus R.A. ten Eikelder](https://github.com/RicktenE)**



## Key Features
- No backend required; runs entirely in the browser. Runs in nearly every device (in particular smartphones and tablets) and in every browser. 
- Visualise Input and output from VASP, Quantum Espresso, and CIF files.
- Measure distances and angles.
- Use custom bond lengths with the optional ability to display atoms outside the unit cell that are bonded neighbours.
- Customizable color schemes can be chosen for any individual atoms 
- Forces and spin visualisation. Dynamically for relaxation or MD trajectories
- Trajectory player. Load VASP OUTCARs and Quantum Espresso vc-relax output files directly and visualise the trajectories. A trajectory larger than the memory limit in Settings asks what to load (every n-th frame, the first frames, or everything).
- Symmetry analysis and structure refinement (powered by Moyo WASM)
- Relaxations and molecular dynamics simulations directly on your device with the NEP and PET-MAD potentials (up to 15,000 and 1,000 atoms). 
- Possibility to activate a calculation backend. This allows structural relaxations with any ASE compatible calculator, e.g., MACE, UPET, VASP, QE; trajectory is added and can be played using the trajectory player.
- Bond length, force, coordination and polyhedra histograms.
- and many more...


## Notes
If you are looking for a desktop application with more features →[VESTA](https://jp-minerals.org/vesta/en/).
If you look for Jupyter Notebook support → [Matterviz](https://matterviz.janosh.dev/).
If you want a JS tool that you can embed in your webpage → [JSmol](https://jmol.sourceforge.net)
This project is under very active development and an early beta phase with some bugs that we are trying to fix. Please report them on github or directly to Abhijith Parackal (abhijith.s.parackal@liu.se) and Florian Trybel (florian.trybel@liu.se)

## Legal and privacy information

**Local processing and user-provided data.** The website is designed to perform its functionality in the user’s browser. Data loaded into or created with the tool, such as crystal structures, configuration data, or application state, is used to provide the requested functionality. Unless explicitly stated for a specific feature, this data is not uploaded to our servers by the website.

**Cookies and persistent storage.** This website may use cookies, local storage, or similar browser storage mechanisms to store information on your device. *We do not use cookies, local storage, or similar technologies for advertising, analytics, profiling, cross-site tracking, or identifying users across websites.*

We use these mechanisms only for storage that is necessary to provide functionality requested or selected by the user, for example, remembering selected display options, configuration settings, application state crystal structures, or other data that the user has chosen to work with, so that the website can restore or continue that functionality between visits or page reloads. The amount and kind of information stored can be chosen by the user via the “Storage Information” setting. The stored data remains in your browser until you change the relevant settings, reset the website configuration, overwrite the stored data, or clear your browser’s site data.

Because this storage is limited to what is necessary to provide functionality requested or selected by the user, we treat it as strictly necessary storage and do not request separate “cookie consent” for it.

**Server logs and hosting provider.** The website may be served either from our own infrastructure or by a third-party hosting provider. In either case, the server or hosting provider will receive basic technical information needed to deliver the website, such as the requested page, time of access, browser type, referrer, and IP address.

This information may be logged or otherwise processed for purposes such as delivering the website, maintaining security, diagnosing technical problems, and producing aggregate usage statistics. We do not use this information for advertising, profiling, cross-site tracking, or identifying individual users.

**Third-party services.** The website may contain links to third-party services. These third-party services operate as separate entities from this website and our services. Visits to them are subject to their own respective terms of service and privacy policies.

*The website does not embed advertising trackers, profiling tools, cross-site tracking tools, or user-tracking analytics services.*

**No warranty.** This website is provided as a technical/scientific tool. While we aim for correctness, results may be incomplete, inaccurate, or unsuitable for a particular purpose. Users should independently verify any results before relying on them.

## Use of AI

Software used in our projects, e.g., as part of this website, and otherwise for executing computations, analyzing results, disseminating research data, and as part of computational pipelines generating data, are created by humans that use generative and other forms of AI as part of their tools. Generative AI based on large language models (LLMs) can greatly speed up many tasks in programming and data processing, but the final outcome is almost always a result of many iterations with substantial human input to instruct and control these tools.

## External libraries
- [Three.js](https://threejs.org/) for the WebGL rendering pipeline, with rendering pipelines options built on [three-wboit](https://github.com/stevinz/three-wboit), [three-depthpeeling-demo](https://github.com/gkjohnson/three-depthpeeling-demo), [THREE.js-RayTracing-Renderer](https://github.com/erichlof/THREE.js-RayTracing-Renderer), [THREE.js-PathTracing-Renderer](https://github.com/erichlof/THREE.js-PathTracing-Renderer).
- Symmetry analysis is based on [moyo](https://github.com/spglib/moyo).
- Video export writes its MP4 and WebM files with [Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0).
- ON-the-fly relaxations and molecular dynamics uses [NEP-CPU](https://github.com/brucefan1983/NEP_CPU) and the NEP89 weights from [GPUMD](https://github.com/brucefan1983/GPUMD).

## Other credits

- CrysViz use some color maps from the [Scientific colour maps by Fabio Crameri](https://doi.org/10.5281/zenodo.1243862) (Version 8).
- [OPTIMADE](https://www.optimade.org/) compatible structure providers including Materials Project and Alexandria.

## How to cite

If you use CrysViz in your work, please cite our preprint: A. S. Parackal, O. Bulancea-Lindvall, H. R. A. ten Eikelder, R. Armiento and F. Trybel, *CrysViz: A Portable, Browser-Based Tool for Crystal Structure Visualisation and Analysis*, [arXiv:2611.41613](https://arxiv.org/abs/2611.41613) (2026).

```
@misc{parackal2026crysviz,
  title         = {{CrysViz}: A Portable, Browser-Based Tool for Crystal Structure Visualisation and Analysis},
  author        = {Parackal, Abhijith S. and Bulancea-Lindvall, Oscar and ten Eikelder, Henricus R. A. and Armiento, Rickard and Trybel, Florian},
  year          = {2026},
  eprint        = {2611.41613},
  archivePrefix = {arXiv},
  primaryClass  = {cond-mat.mtrl-sci},
  url           = {https://arxiv.org/abs/2611.41613}
}
```

Copyright (C) 2025-2026 Florian Trybel, Abhijith S Parackal, Oscar Bulancea-Lindvall, Henricus R.A. ten Eikelder and Rickard Armiento

This project is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).

CrysViz is a standalone visualisation tool built on top of Three.js. Paste a POSCAR/OUTCAR/CIF snippet, drop a local file (POSCAR, OUTCAR, CIF or QE input/output), or grab a structure by its OPTIMADE URL (Materials Project and other providers) or its Alexandria ID (`agm…`). Your structures stay on your device unless you connect to a calculation server or share a link.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License along with this program. If not, see https://www.gnu.org/licenses/.
