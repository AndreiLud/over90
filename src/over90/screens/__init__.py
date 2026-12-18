"""The screens of the page, in reading order. Each screen has a text module (this package), a template
(templates/screens/<id>.html.j2), a locale part (site/locales/<lang>/<id>.json) and a stylesheet
(styles/screens/<id>.css). The nine chapters are numbered; the method is outside the count.

Every module exposes texts(D, lang, L, ctx) -> dict: the sentences and values its template uses,
picked for the data and filled from facts.json. D is the site data (render.load), L the merged locale,
ctx the shared formatted values (render.context).
"""

from __future__ import annotations

import importlib
from types import ModuleType

# id, chapter number (None: outside the count), details that live inside the screen.
SCREENS = [
    {"id": "brasil", "n": 1, "details": []},
    {"id": "periodos", "n": 2, "details": []},
    {"id": "indice", "n": 3, "details": []},
    {"id": "modalidades", "n": 4, "details": ["mistura"]},
    {"id": "estados", "n": 5, "details": ["calor"]},
    {"id": "estado", "n": 6, "details": []},
    {"id": "juros", "n": 7, "details": []},
    {"id": "lista", "n": 8, "details": []},
    {"id": "teste", "n": 9, "details": []},
    {"id": "metodo", "n": None, "details": []},
]
ORDER = [s["id"] for s in SCREENS]
CHAPTERS = [s for s in SCREENS if s["n"] is not None]
TOTAL = len(CHAPTERS)


def module(screen_id: str) -> ModuleType:
    return importlib.import_module(f"{__name__}.{screen_id}")
