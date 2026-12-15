#!/usr/bin/env python3
"""배경 지도에서 지울 것을 지운다 (`assets/map/town-web.jpg`).

**이 저장소에는 지도의 원본이 없다.** `assets/map/town.jpg`는 `.gitignore`에 있어서
새 컨테이너에는 안 들어오고, 사이트가 쓰는 `town-web.jpg`는 `cut_sprites.py`가 그것을
줄여 만든 **생성물**이다. 그래서 지도에 손댈 일이 생기면 고친 것을 어딘가 적어 둬야
한다 — 안 그러면 다음에 `cut_sprites.py`를 돌리는 순간 **지웠던 것이 조용히
되살아난다.** 여기가 그 자리다.

    python3 tools/patch_map.py          # 지우고 저장한다
    python3 tools/patch_map.py --check  # 이미 지워져 있는지만 본다 (안 고친다)

`cut_sprites.py`로 지도를 다시 만들었으면 **이어서 이것을 한 번 돌린다.**

── 어떻게 지우나 ────────────────────────────
덧칠하지 않는다. **같은 띠의 깨끗한 열을 가로로 되풀이해 덮는다.** 이 지도의 잔디
섬은 가로로 결이 같다(위에서부터 길 · 연석 · 잔디 · 연석). 그래서 나무가 없는 열
몇 개를 골라 그 열을 그대로 옆으로 이어 붙이면, 띠의 높이가 저절로 맞는다 —
색을 지어내지 않으므로 물감 자국이 안 남는다.

**되풀이 주기는 연석 돌 두 장쯤으로 잡는다.** 잔디는 어차피 지저분해서 티가 안 나는데
연석은 규칙적인 무늬라, 주기가 돌 크기와 어긋나면 그 줄만 이가 빠진 것처럼 보인다.

**가장자리는 몇 픽셀 섞는다.** 같은 재질이라 이어 붙이기만 해도 거의 안 보이지만,
연석의 밝은 면이 딱 끊기면 세로선 하나가 남는다.

**두 번 돌려도 같은 그림이 나온다.** 베끼는 열은 지우는 칸 **바깥**이라 한 번 지운
뒤에도 그대로다.
"""
import os
import sys

import numpy as np
from PIL import Image

MAP = 'assets/map/town-web.jpg'
QUALITY = 86          # 원본(cut_sprites.py)과 같은 눈금

# 지울 것들. box는 (x0, y0, x1, y1), src는 베껴 올 깨끗한 열 구간 (x0, x1).
# **좌표는 1792x1434 기준이다** — 지도 크기가 바뀌면 여기도 다시 잰다.
# 지울 것들. **띠마다 메우는 법이 다르다** — 한 가지로 덮으면 꼭 어딘가 티가 난다.
# 처음에는 섬의 오른쪽을 통째로 베껴 가로로 되풀이했는데, 그 안에 꽃과 길의 흰
# 점선이 들어 있어서 **꽃 다섯 송이와 점선이 나란히 복제됐다.** 띠를 갈라 놓는다.
#
#   tile     옆으로 되풀이한다. 평평한 길처럼 무늬가 없는 데에
#   phase    같은 주기로 이어 붙인다. 연석처럼 **규칙적인 무늬**가 있는 데에 —
#            주기가 돌 크기와 어긋나면 그 줄만 이가 빠진 것처럼 보인다
#   grass    **다른 데의 민민한 잔디**를 가져다 깔고, 행마다 밝기만 이 자리에 맞춘다.
#            섬 안에는 쓸 만한 잔디가 없다 — 꽃과 풀포기가 박혀 있어서, 섬에서
#            베끼면 그것들이 줄줄이 복제된다(두 번 해 보고 알았다). 밝기를 행마다
#            맞추므로 연석 쪽이 어두워지는 명암은 그대로 남는다
#
# **좌표는 1792x1434 기준이다** — 지도 크기가 바뀌면 여기도 다시 잰다.
# **지금은 지울 것이 없다**(2026-12-14). 운동기구를 걷으며 섬의 나무를 되살렸다 —
# 지도를 그 전 판(82a414b)으로 되돌렸다. 메우는 법을 다시 쓸 일이 있을 때 보라고
# 그때의 칸은 아래 RETIRED에 남긴다(돌리지 않는다).
ERASE = []

RETIRED = [
    {
        'what': '공원 아래 작은 섬의 나무 (2026-12-08, 운동기구 자리를 내려고 — 2026-12-14에 되살렸다)',
        'x': (414, 514),
        'feather': 3,
        'bands': [
            # 길 — 캐노피 꼭대기가 길 위로 올라와 있다. 이 구간에 점선은 없다(확인함)
            {'y': (1064, 1097), 'mode': 'tile', 'src': (549, 601)},
            # 연석 — 돌 세 장(36px)이 한 주기다. **오른쪽**의 성한 연석에서 이어
            # 붙인다. 왼쪽(x 387~)에서 떠 왔더니 그쪽이 공원 나무 그늘이라
            # **그 칸만 20쯤 어두워져 가로줄 하나가 그어졌다**
            # 아래로 잔디 몇 줄까지 끌고 내려온다. 연석 밑에는 옅은 그늘이 한 줄
            # 있는데, 거기서 띠를 끊으면 **그 줄만 유난히 어두운 가로줄**이 남는다
            # (밝기를 재는 창이 그 행에서는 아직 연석이라 중앙값이 끌려 내려간다)
            {'y': (1097, 1128), 'mode': 'phase', 'src0': 496, 'period': 36},
            # 잔디 — 꽃이 없는 열은 여기 열일곱뿐이라 되풀이하면 줄이 선다
            {'y': (1128, 1176), 'mode': 'grass',
             'src': (880, 990), 'src_y': 196,      # 학교 마당 — 지도에서 가장 민민하다
             # 밝기를 잴 자리는 **오른쪽만**이다. 왼쪽은 공원 나무 그늘이 져서
             # 같이 재면 메운 자리가 통째로 어두워진다
             'keep': ((516, 546),)},
        ],
    },
]

SEED = 20261208      # 섞어 뽑는 자리를 못 박는다 — 돌릴 때마다 그림이 바뀌면 안 된다


def erased(a, e):
    """이미 지워졌나 — 칸 안에 나무(짙은 초록·갈색 줄기)가 남아 있는지 본다."""
    # **칸 안만 센다.** 둘레에는 풀포기 같은 짙은 초록이 더러 있는데, 그것까지
    # 세면 다 지우고도 「아직 남았다」가 된다
    x0, x1 = e['x']
    y0, y1 = e['bands'][0]['y'][0], e['bands'][-1]['y'][1]
    s = a[y0:y1, x0:x1].astype(np.int16)
    r, g, b = s[:, :, 0], s[:, :, 1], s[:, :, 2]
    canopy = (g > 70) & (g < 165) & (g - r > 20) & (g - b > 25)
    trunk = (r > 90) & (r < 190) & (r - b > 35) & (g - b > 10) & (r - g > 15)
    return int((canopy | trunk).sum())


def fill(a, x0, x1, band, rng):
    """한 띠를 메운다. 베껴 올 열은 **지우는 칸 바깥**이라 두 번 돌려도 같다."""
    y0, y1 = band['y']
    w = x1 - x0
    if band['mode'] == 'tile':
        # **되풀이할 때는 한 장 건너 뒤집는다.** 길은 평평해 보여도 아주 옅은
        # 기울기가 있어서, 그냥 이어 붙이면 이음매마다 **세로 실금**이 하나씩 남는다.
        # 뒤집어 붙이면 이음매에서 값이 이어지므로 금이 안 생긴다
        s0, s1 = band['src']
        strip = a[y0:y1, s0:s1]
        pair = np.concatenate([strip, strip[:, ::-1]], axis=1)
        reps = w // pair.shape[1] + 1
        return np.concatenate([pair] * reps, axis=1)[:, :w].copy()
    if band['mode'] == 'phase':
        p, s0 = band['period'], band['src0']
        cols = [s0 + ((x - s0) % p) for x in range(x0, x1)]
        return a[y0:y1, cols].copy()
    if band['mode'] == 'grass':
        # 민민한 잔디를 떠다 깔고 **행마다 밝기만 맞춘다.** 섬의 잔디는 행이
        # 내려갈수록 어두워지는데(연석 그늘), 그 결을 잃지 않으려는 것이다.
        # 목표 밝기는 **같은 행에서 칸 바깥에 있는 잔디의 중앙값**이다 —
        # 평균이면 꽃 한 송이에 끌려가지만 중앙값은 안 흔들린다
        s0, s1 = band['src']
        sy = band['src_y']
        src = a[sy:sy + (y1 - y0), s0:s1].astype(np.float32)
        reps = w // (s1 - s0) + 1
        src = np.concatenate([src] * reps, axis=1)[:, :w]

        keep = band['keep']          # 밝기를 잴 바깥 열들
        cols = [x for lo, hi in keep for x in range(lo, hi)]
        near = a[y0:y1, cols].astype(np.float32)
        r, g, b = near[:, :, 0], near[:, :, 1], near[:, :, 2]
        isg = (g > 140) & (g - r > 15) & (g - b > 35)
        out = src.copy()
        for i in range(y1 - y0):
            m = isg[i]
            if not m.any():
                continue
            want = np.median(near[i][m], axis=0)
            out[i] += want - src[i].reshape(-1, 3).mean(axis=0)
        return np.clip(out, 0, 255).astype(a.dtype)
    raise ValueError(band['mode'])


def apply(a, e):
    x0, x1 = e['x']
    w = x1 - x0
    rng = np.random.default_rng(SEED)
    f = e.get('feather', 0)
    ramp = np.ones(w, dtype=np.float32)
    if f:
        # 좌우 가장자리만 섞는다 — 같은 재질이라도 연석의 밝은 면이 딱 끊기면
        # 세로선 하나가 남는다. 위아래는 띠 안이라 섞을 것이 없다
        ramp[:f] = np.linspace(0, 1, f, endpoint=False)
        ramp[-f:] = np.linspace(1, 0, f, endpoint=False)
    m = ramp[None, :, None]
    for band in e['bands']:
        y0, y1 = band['y']
        patch = fill(a, x0, x1, band, rng).astype(np.float32)
        mm = m
        # 잔디는 **아래쪽만** 섞는다. 남의 잔디를 가져다 깐 자리라 띠의 끝이 눈에
        # 띄는데, **위쪽을 섞으면 안 된다** — 바로 위는 방금 내가 메운 연석이 아니라
        # 아직 나무가 그려져 있는 원본이라, 섞는 만큼 나무가 도로 배어 나온다.
        # 실제로 그렇게 해서 잔디 맨 윗줄에 **짙은 가로줄 하나**가 남았다
        if band['mode'] == 'grass' and f:
            v = np.ones(y1 - y0, dtype=np.float32)
            v[-f:] = np.linspace(1, 0, f, endpoint=False)
            mm = m * v[:, None, None]
        a[y0:y1, x0:x1] = (patch * mm + a[y0:y1, x0:x1] * (1 - mm)).astype(a.dtype)


def main():
    check = '--check' in sys.argv
    if not os.path.exists(MAP):
        print(f'{MAP}이 없다.')
        return 1
    im = Image.open(MAP).convert('RGB')
    if im.size != (1792, 1434):
        print(f'지도 크기가 {im.size}다. ERASE의 좌표는 1792x1434 기준이라 다시 재야 한다.')
        return 1
    if not ERASE:
        # 지울 것이 없으면 **다시 저장하지도 않는다** — JPEG를 다시 구우면 그것만으로 그림이 바랜다
        print('지울 것이 없다 — 지도는 그대로 둔다.')
        return 0
    a = np.array(im)

    left = 0
    for e in ERASE:
        n = erased(a, e)
        print(f'  {e["what"]}')
        if check:
            print(f'    남은 나무 픽셀 {n}')
            left += n
            continue
        apply(a, e)
        print(f'    지웠다 ({n} → {erased(a, e)})')

    if check:
        print('\n' + ('아직 지울 것이 남아 있다 — 인자 없이 한 번 돌린다.' if left
                      else '전부 지워져 있다.'))
        return 1 if left else 0

    Image.fromarray(a).save(MAP, 'JPEG', quality=QUALITY, optimize=True)
    print(f'\n{MAP} ({os.path.getsize(MAP) // 1024}KB)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
