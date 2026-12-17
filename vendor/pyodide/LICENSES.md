# Pyodide and Python packages

These files are the Pyodide 314.0.8 runtime (https://github.com/pyodide/pyodide,
npm package "pyodide" and the GitHub release), unchanged:

| Files | Project | License |
|---|---|---|
| pyodide.mjs, pyodide.asm.mjs, pyodide.asm.wasm, pyodide-lock.json | Pyodide | MPL-2.0 (source: https://github.com/pyodide/pyodide) |
| python_stdlib.zip, CPython in pyodide.asm.wasm | CPython 3.14 | PSF License |
| cffi-2.0.0-*.whl | cffi | MIT |
| pycparser-3.0-*.whl | pycparser | BSD-3-Clause |
| jinja2-3.1.6-*.whl | Jinja2 | BSD-3-Clause |
| markupsafe-3.0.3-*.whl | MarkupSafe | BSD-3-Clause |

The license texts are in each project's source and in each wheel (`*.dist-info`).
