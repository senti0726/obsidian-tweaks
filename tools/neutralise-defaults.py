#!/usr/bin/env python3
"""Blank the personal folder scope out of the published cpp-inline-auto copy.

The vault copy of the plugin carries my own include/exclude folders as its
DEFAULTS, which are meaningless in anyone else's vault. sync-from-vault.sh runs
this after copying so the published copy always starts neutral.
"""
import pathlib
import re
import sys

target = pathlib.Path(sys.argv[1] if len(sys.argv) > 1
                      else pathlib.Path(__file__).parent.parent
                      / "plugins/cpp-inline-auto/main.js")
src = target.read_text()
patched = re.sub(
    r"(const DEFAULTS = \{\n)"
    r"(?:  //[^\n]*\n)*"
    r"  includeFolders: \[[^\]]*\],\n"
    r"  excludeFolders: \[[^\]]*\],\n",
    r"\1  // Point these at your own vault in the plugin's settings tab. While\n"
    r"  // includeFolders is empty, nothing is highlighted.\n"
    r"  includeFolders: [],\n"
    r"  excludeFolders: [],\n",
    src, count=1)
if patched == src:
    print("cpp-inline-auto: already neutral (or the DEFAULTS block moved)")
else:
    target.write_text(patched)
    print("cpp-inline-auto: blanked folder defaults")
