#!/usr/bin/env python3
"""저장소 루트에 **한 장씩 들어온 그림**을 마을에 세울 스프라이트로 오려낸다.

    python3 tools/cut_prop.py            # 전부
    python3 tools/cut_prop.py library    # 하나만

**`cut_buildings.py`를 못 쓴다.** 그쪽은 일곱 채를 한 시트에 늘어놓고 **읽는
순서로** 이름을 배정하는 도구다. 여덟 번째를 끼워 넣으면 나머지 일곱의 이름이 전부
밀린다. 이 도구는 **그림 한 장 = 스프라이트 한 장**이라 순서에 기대지 않는다.

원본은 저장소 루트에 있다 — 다원님이 GitHub 웹으로 올리는 자리가 거기다.
**루트는 통째로 배포되므로 `.assetsignore`에 적어 둔다**(`/me-front.png`·`/sign.png`와
같은 함정, 슬래시를 반드시 붙인다).

── 밟은 적 있는 것 둘 ─────────────────────────

**알파 32를 넘는 것만 내용으로 친다.** `getbbox()`는 알파가 0만 아니면 내용으로 보는데,
받아 오는 그림에는 눈에 안 보이는 옅은 테두리(빛 번짐)가 사방에 깔려 있다. 그대로
쓰면 1018x952짜리가 1234x1245로 잡히고, **그만큼 투명한 여백을 끼고 앉으므로 자리를
아무리 맞춰도 어긋난다** — 건물은 작아 보이는데 밑변과 판정은 엉뚱한 데 가 있다.

**채도는 그림마다 다시 잰다.** 마을 일곱 채의 평균이 0.306이고 그중 가장 따뜻한
카페가 0.420이다. 그 사이에 앉으면 맞다. 도서관 첫 그림은 받은 그대로가 0.713이라
0.55까지 깎아야 했고, 지금 그림은 0.457이라 0.75로 맞는다 — 같은 수를 믿고 쓰면 안
된다. 재는 법은 `--tone`.

    python3 tools/cut_prop.py library --tone    # 배율별 채도를 찍어 본다
"""
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cut_buildings import desaturate

OUT = 'assets/sprites/cut'
ALPHA = 32            # 이보다 옅은 것은 빛 번짐으로 본다
QUALITY = 88

# 이름: (원본, 내놓을 파일, 가로 px, 채도 배율)
#
# **가로 px는 마을에서 쓰는 폭에 맞춘다.** 받는 그림은 1000px이 넘는데 마을에서는
# 지도의 5~14%라 그만큼이 갈 일이 없다. 다른 건물들이 285~544px 사이다.
PROPS = {
    'library':  ('library.png',  'building-library.webp',  420, 0.75),
    # 노천탕·운동기구는 **받은 그대로가 이미 마을 범위 안**이다(0.366 · 0.389).
    # 여기에 0.75를 더 곱하면 평균(0.306) 아래로 내려가 흙빛이 된다 — 재 보고 1.0을
    # 쓰는 것이지, 안 재고 넘어간 것이 아니다
    'bath':     ('노천탕.png',    'bath.webp',              360, 1.0),
    'gym':      ('운동기구.png',  'gym.webp',               200, 1.0),
}


def trim(src):
    im = Image.open(src).convert('RGBA')
    al = np.array(im)[:, :, 3]
    ys, xs = np.where(al > ALPHA)
    if not len(xs):
        return None
    return im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def saturation(im):
    a = np.array(im).astype(np.float32)
    px = a[:, :, :3][a[:, :, 3] > 128]
    v = px.max(axis=1)
    return float(np.where(v > 0, (v - px.min(axis=1)) / np.maximum(v, 1), 0).mean()), float(v.mean())


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    tone = '--tone' in sys.argv
    names = args or list(PROPS)
    ok = True
    for name in names:
        if name not in PROPS:
            print(f'{name}? 아는 것은 {", ".join(PROPS)}')
            ok = False
            continue
        src, out, width, sat = PROPS[name]
        if not os.path.exists(src):
            print(f'{src}가 없다. 배포 브랜치에서 받아 온다 — README 「편집용 원본」.')
            ok = False
            continue
        im = trim(src)
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        if tone:
            print(f'{name} — 마을 평균 0.306 · 카페 0.420 사이면 맞다')
            for f in [1.0, 0.85, 0.75, 0.65, 0.55]:
                s, v = saturation(desaturate(im, f))
                print(f'    배율 {f:4.2f}  채도 {s:.3f}  밝기 {v:5.1f}')
            continue
        im = desaturate(im, sat)
        path = f'{OUT}/{out}'
        im.save(path, 'WEBP', quality=QUALITY, alpha_quality=QUALITY, method=6)
        s, v = saturation(im)
        print(f'  {out}  {im.size[0]}x{im.size[1]}  {os.path.getsize(path) // 1024}KB  '
              f'채도 {s:.3f}')
    return 0 if ok else 1


if __name__ == '__main__':
    raise SystemExit(main())
