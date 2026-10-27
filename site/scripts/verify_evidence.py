"""근거 문장 대조: evidence가 evidenceRef 쪽(또는 다음 쪽)의 학습모듈 원문에 실제로 있는지 검사한다.

사용법: python scripts/verify_evidence.py <json 파일 또는 폴더...> [--sample N]
학습모듈 PDF는 ../docs/04_NCS_학습모듈 에서 찾는다(저장소에는 없음, 로컬 전용).
"""
import glob
import json
import os
import random
import re
import sys

import fitz  # PyMuPDF

HERE = os.path.dirname(os.path.abspath(__file__))
MODULE_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "docs", "04_NCS_학습모듈"))

_TRANS = str.maketrans({"∙": "·", "ㆍ": "·", "･": "·", "‧": "·", "“": '"', "”": '"', "‘": "'", "’": "'", "∼": "~", "～": "~"})


# 학습모듈 PDF의 글머리 기호가 한글 음절(숕, 숖, 숗)로 깨져 나온다. 인용에서 빼도 맞게 양쪽에서 지운다.
_BULLETS = re.compile(r"[숕숖숗]")


def norm(s):
    s = _BULLETS.sub("", s.translate(_TRANS))
    return re.sub(r"[\s​﻿]+", "", s)


_docs = {}


def page_text(file, page):
    if file not in _docs:
        path = os.path.join(MODULE_DIR, file)
        if not os.path.exists(path):
            return None
        _docs[file] = fitz.open(path)
    doc = _docs[file]
    if page < 1 or page > len(doc):
        return None
    text = doc[page - 1].get_text()
    if page < len(doc):
        text += doc[page].get_text()
    return norm(text)


def check(q):
    ev, ref = q.get("evidence"), q.get("evidenceRef")
    if q.get("unit") == "etc" and not ev:
        return None
    if not ev or not ref:
        return "evidence/evidenceRef 없음"
    text = page_text(ref["file"], ref["page"])
    if text is None:
        return f"파일 또는 쪽을 찾을 수 없음: {ref['file']} p{ref['page']}"
    # '…' 또는 '...'로 생략한 경우 조각마다 검사
    parts = [p for p in re.split(r"…|\.\.\.", ev) if len(norm(p)) >= 4]
    if not parts:
        return "근거 문장이 너무 짧음(생략 기호로 나눈 조각이 모두 4자 미만)"
    missing = [p.strip() for p in parts if norm(p) not in text]
    if missing:
        return "원문에 없음: " + " | ".join(m[:60] for m in missing)
    return None


def main(argv):
    sample = None
    if "--sample" in argv:
        i = argv.index("--sample")
        sample = int(argv[i + 1])
        argv = argv[:i] + argv[i + 2:]
    files = []
    for p in argv or ["data/parts"]:
        if os.path.isdir(p):
            files += sorted(glob.glob(os.path.join(p, "*.json")))
        else:
            files.append(p)
    items = []
    for f in files:
        with open(f, encoding="utf-8") as fh:
            items.extend(json.load(fh))
    targets = [q for q in items if q.get("unit") != "etc"]
    if sample:
        random.seed(0)
        targets = random.sample(targets, min(sample, len(targets)))
    bad = 0
    for q in targets:
        r = check(q)
        if r:
            bad += 1
            print(f"✗ {q.get('id')}: {r}")
    print(f"근거 대조 {len(targets)}문항 중 실패 {bad}건")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1:])
