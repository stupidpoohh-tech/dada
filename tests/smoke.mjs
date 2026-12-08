/* DADA TOWN 회귀 테스트
 *
 * 여기 있는 항목은 전부 **실제로 한 번씩 깨졌던 것**이다. 추상적인 커버리지가
 * 아니라 "또 이럴까 봐" 남기는 목록이니, 새 버그를 잡으면 여기에 한 줄 더한다.
 *
 *   python3 -m http.server 8000 &
 *   npm test
 */
import { chromium } from 'playwright';
import { serve } from '../tools/serve.mjs';

const BASE = process.env.BASE || 'http://localhost:8000';
/* **서버가 없으면 여기서 띄운다.** 컨테이너가 쉬다 깨면 배경 서버가 먼저 사라지는데,
   그러면 화면에는 ERR_CONNECTION_REFUSED만 떠서 고친 것이 깨진 줄 알고 헤맨다.
   우리가 띄운 것만 마지막에 내린다 — 따로 띄워 둔 서버는 건드리지 않는다. */
const server = await serve(BASE);
const CHROME = process.env.CHROME || '/opt/pw-browsers/chromium';

let pass = 0, fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}${detail ? '  → ' + detail : ''}`); }
};
/* **바꾼 곳만 돌릴 수 있다.** 139개를 다 돌리면 72초다 — 한 줄 고칠 때마다
   그걸 물리면 고치는 시간보다 기다리는 시간이 길어진다. 이름 조각을 인자로
   주면 그 절만 돈다 (여러 개 주면 그중 하나라도 걸리는 절).

     node tests/smoke.mjs                 전부
     node tests/smoke.mjs 확성기          「마당의 확성기」만
     node tests/smoke.mjs 한마디 까마귀    둘 다

   푸시 전에는 인자 없이 한 번 돌린다 — 부분만 돌고 넘어가면 남의 절을
   깨뜨린 것을 못 본다. */
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const want = (t) => !only.length || only.some((o) => t.includes(o));
let skipped = 0;
const head = (t) => {
  if (!want(t)) { skipped++; return false; }
  console.log(`\n── ${t} ${'─'.repeat(Math.max(0, 46 - t.length))}`);
  return true;
};

const browser = await chromium.launch({ executablePath: CHROME }).catch(() =>
  chromium.launch());   // 로컬에 브라우저가 따로 깔려 있으면 그것을 쓴다

const errors = [];
const listen = (p) => {
  p.on('pageerror', (e) => errors.push(String(e.message)));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return p;
};
/* **검사 페이지는 전부 안내를 꺼 두고 연다.**
   안내(onboarding.js)는 **올 때마다** 화면 전체에 덮개를 깔고 시작한다. 그대로 두면
   마을을 누르는 검사 서른몇 개가 전부 그 덮개를 누르게 되고, 화면에는 아무 일도
   안 일어나 「지도가 죽었다」로만 보인다. 안내 자체는 아래 「안내」 절들이
   first()로 끄지 않은 페이지를 따로 열어 검사한다. */
const watch = async (p) => {
  listen(p);
  await p.addInitScript(() => {
    try { localStorage.setItem('dada.introOff', '1'); } catch (e) { /* 시크릿 창 */ }
  });
  return p;
};
/** 걸음새를 잰다 — **보폭이 몸폭의 몇 배인가.**
 *
 *  이것이 이 안내에서 제일 잘 깨지는 값이다. 다원이 가는 거리는 화면마다 두 배
 *  넘게 다른데(폰 200px · 1440px 데스크톱 600px), 걷는 시간과 걸음 박자를 못 박아
 *  두면 넓은 화면에서 한 주기에 몸폭의 두세 배씩 나아간다 — 걷는 게 아니라
 *  「슝 날아가면서 통통거리는」 것이 된다(2026-08-25에 다원님이 잡았다).
 *
 *  그래서 **시간(초)이 아니라 이 비율을 못 박는다.** 화면 크기가 바뀌어도,
 *  나중에 SPEED·STRIDE를 손봐도, 이 비율만 지켜지면 걷는 것으로 보인다.
 *  출발점은 나중에 물어서는 못 재므로 `__onbFrom`(붙는 순간의 오른쪽 끝)을 쓴다. */
const gait = (p) => p.evaluate(() => {
  const c = document.querySelector('.onb-char');
  const b = c.getBoundingClientRect();
  const dur = parseFloat(getComputedStyle(c).transitionDuration);
  const pace = parseFloat(c.style.getPropertyValue('--onb-step')) / 1000;
  const dist = (b.left + b.width / 2) - (window.__onbFrom - b.width / 2);
  return { dur, pace, w: b.width, dist, stride: (dist / dur) * pace / b.width,
           perSec: 2 / pace, steps: dur / pace * 2 };
});

/** 안내를 끄지 않은 페이지 — 안내를 실제로 보는 유일한 통로다.
 *
 *  **다원이 어디서 출발했는지는 나중에 물어서는 못 안다.** 걸어 들어오는 데
 *  1.5초인데, waitForSelector가 돌아오는 데만 그 절반이 간다 — 그때 재면
 *  이미 화면 안이라 「밖에서 들어왔다」를 검사할 수가 없다. 그래서 붙는 순간을
 *  MutationObserver로 잡아 `__onbFrom`에 적어 둔다(관찰자 콜백은 그 일감이
 *  끝난 뒤·다음 프레임 전에 돌아서, 출발값이 그대로 남아 있다). */
const first = async (opts = { viewport: { width: 1280, height: 900 } }) => {
  const p = listen(await browser.newPage(opts));
  await p.addInitScript(() => {
    window.__onbFrom = null;
    window.__onbWalk = null;
    new MutationObserver(() => {
      const c = document.querySelector('.onb-char');
      if (!c || window.__onbFrom !== null) return;
      window.__onbFrom = c.getBoundingClientRect().right;
      // 걸음이 무엇으로 걸리는지도 같이 적는다 — 이것도 나중에 물어서는 못 잰다
      const st = c.querySelector('.onb-step');
      window.__onbWalk = st ? getComputedStyle(st).animationName : null;
    }).observe(document, { childList: true, subtree: true });
  });
  return p;
};
const desktop = () => browser.newPage({ viewport: { width: 1280, height: 900 } }).then(watch);
/** 마을을 연다.
 *
 *  **예전에는 날아다니는 쪽지를 첫 길목에 세워 두고 시작했다.** 지도에서 가장 높이
 *  떠 있어 지나가는 자리의 클릭을 받는 물건이라, 그대로 두면 「건물을 누른다」 검사가
 *  쪽지가 마침 그 위를 지나느냐에 따라 흔들렸다. **쪽지를 걷으면서(2026-10)
 *  그 일이 사라졌다** — 지금 돌아다니는 문은 물고기뿐이고, 그것은 강물 위만
 *  오가므로 건물 위를 지나지 않는다. */
const town = async (p, url = BASE) => {
  await p.goto(url, { waitUntil: 'networkidle' });
};
const phone = () => browser.newPage({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
}).then(watch);

/* ── 1. 책 뷰어 ────────────────────────────────────────────
   아트북과 세모집 카탈로그가 뷰어 한 벌을 나눠 쓴다. 폴더·쪽수·해시·비율이
   권마다 갈아끼워지지 않으면 다른 책의 값이 새어 나온다. */
if (head('책 뷰어')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(600);

  await p.click('.spot[data-district="museum"]');
  await p.waitForSelector('#bookOverlay:not([hidden])', { timeout: 4000 });
  await p.waitForTimeout(700);
  ok(await p.textContent('#bkTotal') === '11', '아트북 11쪽');
  ok(await p.locator('#bkStrip .thumb').count() === 11, '썸네일 11개');

  await p.click('#bkNext'); await p.waitForTimeout(900);
  ok(await p.evaluate(() => location.hash) === '#art-2', '넘기면 해시가 따라간다');
  ok(await p.evaluate(() => { const i = document.getElementById('bkImg');
    return i.complete && i.naturalWidth > 0; }), '페이지 이미지가 실제로 뜬다');

  // 세모집으로 갈아타기 — 이전 책 값이 남으면 여기서 걸린다.
  // 세모집에 항목이 둘이지만 건물은 소개서를 바로 연다 (안내서는 우편함이 연다)
  await p.keyboard.press('Escape'); await p.waitForTimeout(700);
  await p.click('.spot[data-district="house"]');
  await p.waitForSelector('#bookOverlay:not([hidden])', { timeout: 4000 });
  await p.waitForTimeout(800);
  const sw = await p.evaluate(() => ({
    title: document.getElementById('bkTitle').textContent,
    total: document.getElementById('bkTotal').textContent,
    thumbs: document.querySelectorAll('#bkStrip .thumb').length,
    src: document.getElementById('bkImg').src,
    full: document.getElementById('bookOverlay').classList.contains('full'),
    flat: document.getElementById('bk').classList.contains('flat'),
  }));
  ok(sw.total === '6' && sw.thumbs === 6, '카탈로그로 갈아타면 쪽수·썸네일이 바뀐다', JSON.stringify(sw));
  ok(sw.src.includes('/house/'), '이미지 폴더도 바뀐다', sw.src);
  ok(sw.full, '세로 책은 화면 전체를 쓴다 (.full)');
  ok(sw.flat, '카탈로그는 브로슈어로 그린다 (.flat)');

  // 아트북으로 되돌아가면 가로 설정이 복구돼야 한다
  await p.evaluate(() => { location.hash = '#art-3'; }); await p.waitForTimeout(900);
  const back = await p.evaluate(() => ({
    total: document.getElementById('bkTotal').textContent,
    full: document.getElementById('bookOverlay').classList.contains('full'),
    flat: document.getElementById('bk').classList.contains('flat'),
  }));
  ok(back.total === '11' && !back.full && !back.flat, '아트북으로 돌아오면 설정이 복구된다', JSON.stringify(back));

  await p.keyboard.press('Escape'); await p.waitForTimeout(700);
  await town(p, BASE + '#nope'); await p.waitForTimeout(500);
  ok(await p.locator('#bookOverlay').getAttribute('hidden') !== null, '등록 안 된 해시는 무시한다');
  await p.close();
}

/* ── 2. 목록 카드의 책 해시 ────────────────────────────────
   깨진 적 있음: books 등록이 renderModalList()보다 늦어 카드가 '#'만 물었다. */
if (head('목록 카드')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(500);
  await p.click('#openList'); await p.waitForTimeout(400);
  const hrefs = await p.evaluate(() =>
    [...document.querySelectorAll('#modalBody .card')].map((a) => a.getAttribute('href')));
  ok(!hrefs.includes('#'), '책 카드가 빈 해시를 물지 않는다', hrefs.filter((h) => h === '#').length + '개가 빈 해시');
  ok(hrefs.some((h) => h === '#art') && hrefs.some((h) => h === '#house'), '두 책 모두 해시를 갖는다');
  await p.close();
}

/* ── 3. "나" 캐릭터 판정 영역 ──────────────────────────────
   깨진 적 있음: 버튼 자체가 folk-idle로 흔들려 누를 자리도 같이 움직였다.
   폰에서 21x25px에 세로로 7.5px씩 뛰니 조금만 빗나가도 안 눌렸다. */
if (head('캐릭터 판정 영역')) {
  const p = await phone();
  await town(p);
  await p.waitForTimeout(900);

  const drift = await p.evaluate(async () => {
    const b = document.querySelector('.me-spot');
    const xs = [], ys = [];
    for (let i = 0; i < 24; i++) {
      const r = b.getBoundingClientRect(); xs.push(r.left); ys.push(r.top);
      await new Promise((r2) => requestAnimationFrame(r2));
    }
    return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  });
  ok(drift < 0.5, '버튼 상자는 흔들리지 않는다 (그림만 움직인다)', drift.toFixed(2) + 'px 흔들림');

  const hit = await p.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('.me-spot'), '::after');
    return [parseFloat(cs.width), parseFloat(cs.height)];
  });
  ok(hit[0] >= 44 && hit[1] >= 44, `판정 영역이 터치 기준 44px 이상 (${hit[0]}x${hit[1]})`);

  const box = await p.locator('.me-spot').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  for (const [dx, dy, label] of [[-24, 0, '왼쪽으로'], [24, 0, '오른쪽으로'], [0, -26, '위로'], [0, 26, '아래로']]) {
    await p.evaluate(() => { const w = document.getElementById('panelWrap'); if (w) w.hidden = true; });
    await p.mouse.click(cx + dx, cy + dy);
    await p.waitForTimeout(250);
    const opened = await p.evaluate(() =>
      document.querySelector('.me-spot').getAttribute('aria-expanded') === 'true');
    ok(opened, `중심에서 ${label} 빗나가도 열린다`);
    if (opened) { await p.click('.panel-close').catch(() => {}); await p.waitForTimeout(200); }
  }

  /* **지도 위의 문끼리 판정이 겹치면 안 된다.** 넓힌 판정(::after 44px)은 그림보다
     크므로, 작은 것 둘이 가까이 서면 손가락이 어느 쪽으로 갈지 알 수 없다 —
     세모집 마당에서 확성기를 오른쪽으로 옮긴 뒤 우편함과 24px이 겹쳐, 우편함을
     누르려는데 노래가 나왔다. 지금은 우편함이 길 왼편에 있다.
     한때 쪽지(.note-spot)를 뺐었다 — 마을 위를 도느라 무엇과도 잠깐씩 겹쳐서다.
     쪽지를 걷은 뒤로는 뺄 것이 없다(물고기는 강물 위만 오간다). */
  const clash = await p.evaluate(() => {
    const rect = (n) => {
      const r = n.getBoundingClientRect();
      const cs = getComputedStyle(n, '::after');
      const w = Math.max(r.width, parseFloat(cs.width) || 0);
      const h = Math.max(r.height, parseFloat(cs.height) || 0);
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return { n, l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2 };
    };
    const doors = [...document.querySelectorAll('.mbox-spot, .horn-spot, .crow-spot, .me-spot, .fish-spot')]
      .map(rect);
    const out = [];
    for (let i = 0; i < doors.length; i++) {
      for (let j = i + 1; j < doors.length; j++) {
        const a = doors[i], c = doors[j];
        const ox = Math.min(a.r, c.r) - Math.max(a.l, c.l);
        const oy = Math.min(a.b, c.b) - Math.max(a.t, c.t);
        if (ox <= 0 || oy <= 0) continue;
        // 얼마나 겹치느냐로 본다. 모서리가 조금 물리는 것과 **판정의 한쪽이
        // 통째로 남의 것에 들어가 있는 것**은 다른 일이다. 작은 쪽의 4분의 1을
        // 넘게 먹으면 손가락이 어디로 갈지 알 수 없다 (옛 우편함×확성기가 38%였다)
        const area = ox * oy;
        const small = Math.min((a.r - a.l) * (a.b - a.t), (c.r - c.l) * (c.b - c.t));
        out.push({
          pair: `${a.n.className.split(' ')[0]}×${c.n.className.split(' ')[0]}`,
          share: area / small,
          detail: `${Math.round(ox)}x${Math.round(oy)}px (${Math.round(area / small * 100)}%)`,
        });
      }
    }
    return out;
  });
  const bad = clash.filter((c) => c.share > 0.25);
  ok(bad.length === 0, '지도 위의 문끼리 판정이 서로를 먹지 않는다',
    bad.map((c) => c.pair + ' ' + c.detail).join(', '));
  // 봐주고 넘어간 것은 숨기지 말고 적어 둔다 — 다음에 늘어나면 눈에 띄어야 한다
  if (clash.length) console.log('     · 모서리만 물린 것: '
    + clash.filter((c) => c.share <= 0.25).map((c) => c.pair + ' ' + c.detail).join(', '));
  await p.close();
}

/* ── 4. 마을 박자 ──────────────────────────────────────────
   깨진 적 있음 ①: 호버·뾰옹이 물러나면 그 요소만 idle이 0부터 다시 시작했다.
   깨진 적 있음 ②: 터치에서 :hover가 눌린 채 남아 그 건물만 얼어붙었다. */
if (head('마을 박자')) {
  const beat = (p) => p.evaluate(() => {
    const a = document.getAnimations().filter((x) =>
      ['bldg-idle', 'folk-idle', 'me-idle', 'mbox-idle'].includes(x.animationName));
    const st = a.map((x) => x.startTime).filter((v) => v != null).map(Number);
    return {
      n: a.length,
      spread: st.length ? Math.round(Math.max(...st) - Math.min(...st)) : -1,
      frozen: a.filter((x) => x.playState !== 'running').length,
    };
  });

  const d = await desktop();
  await town(d);
  await d.waitForTimeout(900);
  ok((await beat(d)).spread === 0, '처음부터 한 박자');

  /* **건물이 새로 들어와도 숨은 쉬어야 한다.** 도서관이 들어오던 날(2026-10-19)
     확인한 것인데, 이건 눈으로만 보이고 화면이 깨지지도 않아서 한 채만 가만히
     서 있어도 알아차릴 길이 없다. `services.json`에서 건물 있는 구역을 세어
     그만큼 `bldg-idle`이 도는지 본다 */
  const pops = await d.evaluate(async () => {
    const data = await fetch('/services.json').then((r) => r.json());
    const want = data.districts.filter((x) => x.building).map((x) => x.id);
    const off = want.filter((id) => {
      const pop = document.querySelector(`.spot[data-district="${id}"] .pop`);
      if (!pop) return true;
      const cs = getComputedStyle(pop);
      return cs.animationName !== 'bldg-idle' || cs.animationDuration !== '2.4s';
    });
    return { want: want.length, off };
  });
  ok(pops.want >= 7 && pops.off.length === 0,
    `건물마다 같은 숨(bldg-idle 2.4s)을 쉰다 (${pops.want}채)`, pops.off.join(', '));

  await d.click('.spot[data-district="library"]'); await d.waitForTimeout(700);
  await d.click('.panel-close'); await d.mouse.move(5, 5); await d.waitForTimeout(500);
  let b = await beat(d);
  ok(b.spread === 0, '팝오버를 열었다 닫아도 박자가 유지된다', b.spread + 'ms 어긋남');

  await d.hover('.spot[data-district="school"]'); await d.waitForTimeout(400);
  await d.mouse.move(5, 5); await d.waitForTimeout(500);
  b = await beat(d);
  ok(b.spread === 0, '호버가 풀려도 박자가 유지된다', b.spread + 'ms 어긋남');
  await d.close();

  const m = await phone();
  await town(m);
  await m.waitForTimeout(900);
  for (const id of ['library', 'school', 'company']) {
    await m.tap(`.spot[data-district="${id}"]`); await m.waitForTimeout(400);
    await m.tap('.panel-close'); await m.waitForTimeout(500);
  }
  b = await beat(m);
  ok(b.spread === 0, '터치로 여러 번 여닫아도 박자가 유지된다', b.spread + 'ms 어긋남');
  ok(b.frozen === 0, '터치 뒤에 얼어붙은 건물이 없다 (sticky :hover)', b.frozen + '개 멈춤');
  await m.close();
}

/* ── 5. 안내 문구 ──────────────────────────────────────────
   깨진 적 있음: 한 번 무언가를 열면 gone이 붙은 채 영영 돌아오지 않았다.
   대비도 한 번 깨졌다 — 눈에 띄게 하려다 1.64:1까지 떨어뜨렸다. */
if (head('안내 문구')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(600);
  const shown = () => p.evaluate(() => !document.getElementById('hint').classList.contains('gone'));

  ok(await shown(), '처음에 보인다');
  for (const [open, close, label] of [
    [() => p.click('.spot[data-district="library"]'), () => p.click('.panel-close'), '구역 팝오버'],
    [() => p.click('.spot[data-district="house"]'), () => p.keyboard.press('Escape'), '카탈로그'],
    [() => p.click('#openList'), () => p.click('#closeList'), '목록 모달'],
    [() => p.click('.me-spot'), () => p.click('.panel-close'), '캐릭터'],
  ]) {
    await open(); await p.waitForTimeout(800);
    ok(!(await shown()), `${label} — 열면 숨는다`);
    await close(); await p.waitForTimeout(800);
    ok(await shown(), `${label} — 닫으면 다시 나온다`);
  }

  // 흐리게 깜빡이면 안 읽힌다. 숨쉬기 최저점에서도 WCAG AA(4.5:1)를 지켜야 한다.
  const contrast = await p.evaluate(() => {
    const h = getComputedStyle(document.getElementById('hint'));
    const rgb = h.color.match(/[\d.]+/g).map(Number);
    const min = 0.92;                                   // hint-breathe 최저 투명도
    const mixed = rgb.slice(0, 3).map((v) => v * min + 255 * (1 - min));
    const lum = (c) => {
      const s = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
    };
    return (1.05) / (lum(mixed) + 0.05);
  });
  ok(contrast >= 4.5, `안내 문구 대비가 AA를 넘는다 (${contrast.toFixed(2)}:1)`);
  await p.close();
}

/* ── 6. 책이 건물에서 날아온다 ─────────────────────────────
   깨진 적 있음 ①: 닫을 때 쓴 변형이 fill로 남아 다음에 잴 때 출발점이 어긋났다.
   깨진 적 있음 ②: 큰 페이지를 처음 그리느라 프레임이 멈춰 비행 구간이 먹혔다. */
if (head('책이 건물에서 날아온다')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(900);

  const fly = async (district) => {
    const src = await p.locator(`.spot[data-district="${district}"]`).boundingBox();
    await p.click(`.spot[data-district="${district}"]`);
    const path = await p.evaluate(async () => {
      const bk = document.getElementById('bk'); const o = []; const t0 = performance.now();
      while (performance.now() - t0 < 620) {
        const r = bk.getBoundingClientRect();
        o.push({ t: performance.now() - t0, cx: r.left + r.width / 2, cy: r.top + r.height / 2 });
        await new Promise((x) => requestAnimationFrame(x));
      }
      return o;
    });
    await p.keyboard.press('Escape'); await p.waitForTimeout(750);
    return { src, path };
  };

  // 세모집은 항목이 둘이 되면서 팝오버가 먼저 뜬다. 이 검사는 「건물에서 바로
  // 날아오르는가」를 보는 것이므로 아직 direct로 바로 열리는 미술관으로 잰다.
  await fly('museum');                      // 첫 열기로 그림을 데운다
  const { src, path } = await fly('museum');
  const start = path[0], end = path[path.length - 1];
  const off = Math.hypot(start.cx - (src.x + src.width / 2), start.cy - (src.y + src.height / 2));
  ok(off < 60, `건물 중심에서 출발한다 (${off.toFixed(0)}px 차이)`);

  // 원래 버그는 큰 페이지를 처음 그리느라 130ms 통째로 멈춘 것이었다.
  // 느린 기계에서 한두 프레임 튀는 것까지 잡으면 실없이 빨개지므로 그 크기로 가른다.
  const worst = path.reduce((m, f, i) => i ? Math.max(m, f.t - path[i - 1].t) : m, 0);
  ok(worst < 80, '비행 중 프레임이 통째로 멈추지 않는다', `가장 긴 공백 ${worst.toFixed(0)}ms`);

  const dist = Math.hypot(end.cx - start.cx, end.cy - start.cy);
  const mid = path.reduce((a, c) => Math.abs(c.t - 160) < Math.abs(a.t - 160) ? c : a);
  const midProg = Math.hypot(mid.cx - start.cx, mid.cy - start.cy) / dist;
  ok(midProg > 0.2 && midProg < 0.85,
    `중간(160ms)에 실제로 이동 중이다 (${Math.round(midProg * 100)}%)`);

  const settled = await p.evaluate(() => {
    const t = getComputedStyle(document.getElementById('bk')).transform;
    return t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)';
  });
  ok(settled, '닫은 뒤 변형이 남지 않는다');

  // 우편함 — 구역과 별개의 문. 건물은 소개서를 열고 우편함은 게임 안내서를 연다.
  // 링크 상자는 가만히 있어야 한다 (그림만 뛴다 — "나" 캐릭터와 같은 규칙).
  const mba = p.locator('.mbox-spot');
  ok(await mba.count() === 1, '우편함이 자기 문(링크)을 가진다');
  ok(await mba.getAttribute('href') === '/game/', '우편함이 게임 안내서로 간다');

  const drift = await p.evaluate(async () => {
    const a = document.querySelector('.mbox-spot');
    const xs = [], ys = [];
    for (let i = 0; i < 24; i++) {
      const r = a.getBoundingClientRect(); xs.push(r.left); ys.push(r.top);
      await new Promise((r2) => requestAnimationFrame(r2));
    }
    return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  });
  ok(drift < 0.5, '우편함 링크 상자는 흔들리지 않는다', drift.toFixed(2) + 'px');

  const hitBox = await p.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('.mbox-spot'), '::after');
    return [parseFloat(cs.width), parseFloat(cs.height)];
  });
  ok(hitBox[0] >= 44 && hitBox[1] >= 44,
    `우편함 판정이 터치 기준 44px 이상 (${hitBox[0].toFixed(0)}x${hitBox[1].toFixed(0)})`);

  // 누르면 겉장이 날아오르고 /game/ 표지에서 이어진다
  await p.click('.mbox-spot');
  await p.waitForURL('**/game/?from=town', { timeout: 4000 });
  await p.waitForTimeout(700);
  const atCover = await p.evaluate(() =>
    document.getElementById('deck').scrollTop === 0);
  ok(atCover, '우편함으로 열면 표지에서 시작한다 (?from=town)');
  await p.close();
}

/* ── 7. 데이터와 화면이 어긋나지 않는가 ────────────────────
   services.json만 고치면 지도·목록·칩이 함께 바뀌어야 한다. */
/* **장부(ITEMS.md)가 조용히 따로 논다.** 수록 항목을 손으로 옮겨 적는 표인데,
   services.json만 고치고 거기를 잊으면 어디에도 표시가 안 난다 — 실제로 여덟 항목이
   빠지고 도서관으로 옮겨 간 셋이 두 군데에 적힌 채로 몇 주를 갔다(2026-10-20에 알았다).
   그 표를 보고 「이건 아직 안 올렸네」 하고 판단하게 되므로 틀린 장부는 없는 것보다 나쁘다. */
if (head('수록 항목 장부 (ITEMS.md)')) {
  const p = await desktop();
  await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  const data = await p.evaluate(() => fetch('/services.json').then((r) => r.json()));
  /* `.assetsignore`에 `*.md`가 있어 **배포에는 안 올라가는 파일**이다. 여기서는
     저장소 루트를 그대로 내주는 로컬 서버라서 읽힌다 */
  const all = await p.evaluate(() => fetch('/ITEMS.md').then((r) => r.text()));
  /* **「수록 완료」 절만 본다.** 아래쪽 「폐기」와 「앞으로」 표도 생김새가 같아서,
     파일 전체를 훑으면 폐기한 후보들이 전부 「장부에 없는 것」으로 걸린다 */
  const from = all.indexOf('## 수록 완료 (');
  const to = all.indexOf('\n## ', from + 1);
  const md = all.slice(from, to < 0 ? undefined : to);
  /* 표의 첫 칸만 본다 — 「| 이름 | 🖥 |」 꼴. 둘레의 기획 글은 건드리지 않는다 */
  const rows = [...md.matchAll(/^\| (.+?) \| [🖥📄🎬🔗]/gm)].map((m) => m[1].trim());
  const names = data.items.map((i) => i.name);
  const missing = names.filter((n) => !rows.includes(n));
  const extra = rows.filter((n) => !names.includes(n));
  ok(missing.length === 0, '마을에 있는 것이 장부에 다 적혀 있다', missing.join(', '));
  ok(extra.length === 0, '장부에 없는 것이 적혀 있지 않다', extra.join(', '));
  /* 같은 것이 두 구역에 적히면 「옮겼는데 옛 자리를 안 지운 것」이다 */
  const dup = rows.filter((n, i) => rows.indexOf(n) !== i);
  ok(dup.length === 0, '같은 항목이 두 번 적혀 있지 않다', dup.join(', '));
  const head20 = md.match(/^## 수록 완료 \((\d+)\)/);
  ok(head20 && Number(head20[1]) === names.length,
    `표제의 개수가 맞다 (${head20 && head20[1]} / ${names.length})`);
  await p.close();
}

/* **구역 패널은 최근에 만든 것부터 선다.** 예전에는 services.json에 적힌 순서를
   그대로 썼는데, 그러면 새 항목을 배열 어디에 끼워 넣느냐에 따라 순서가 갈린다 —
   회사 구역이 26.09 · 26.08 · 26.10 · 26.07로 섰다(2026-11-04에 다원님이 잡았다).
   화면이 깨지는 것이 아니라 **그냥 뒤죽박죽으로 보이는** 종류라, 올릴 때마다 눈으로
   확인하지 않으면 모른다. 목록·검색 모달은 원래부터 날짜로 세운다 — 셋을 같이 본다. */
/* **갈 곳이 둘 이상인 카드**(`links`). 같은 일인데 결과물이 여럿인 것이 있다
   (낭만백수달 협업 — 릴스 두 편). 따로 두 항목으로 올리면 목록에 같은 이름이 두 번
   서고, 하나만 걸면 나머지가 어디에도 안 남는다.

   **여기서 조용히 깨지는 것은 마크업이다.** 갈 곳이 둘인데 겉이 링크면 어디로
   가는지 알 수 없고, 링크 안에 링크를 넣으면 브라우저가 제멋대로 풀어 놓는다 —
   화면에는 멀쩡해 보이고 스크린리더에서만 어긋난다. */
/* **지웠던 나무가 되살아나는 길이 하나 있다.** 사이트가 쓰는 지도
   (`assets/map/town-web.jpg`)는 `cut_sprites.py`가 원본을 줄여 만드는 **생성물**인데,
   그 원본은 `.gitignore`에 있어 저장소에 없다. 그래서 지도를 다시 만드는 순간
   `tools/patch_map.py`로 지웠던 것이 통째로 돌아온다 — 그러면 운동기구가 나무를
   깔고 선 그림이 되는데, 찍어 보지 않으면 모른다. */
if (head('지운 나무가 돌아오지 않는다')) {
  const p = await desktop();
  await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  const seen = await p.evaluate(async () => {
    const im = new Image();
    im.src = '/assets/map/town-web.jpg';
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    c.getContext('2d').drawImage(im, 0, 0);
    // patch_map.py의 ERASE와 같은 칸 (1792x1434 기준)
    const box = [414, 1064, 514, 1176];
    const sx = c.width / 1792, sy = c.height / 1434;
    const x0 = Math.round(box[0] * sx), y0 = Math.round(box[1] * sy);
    const w = Math.round((box[2] - box[0]) * sx), h = Math.round((box[3] - box[1]) * sy);
    const d = c.getContext('2d').getImageData(x0, y0, w, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const canopy = g > 70 && g < 165 && g - r > 20 && g - b > 25;
      const trunk = r > 90 && r < 190 && r - b > 35 && g - b > 10 && r - g > 15;
      if (canopy || trunk) n++;
    }
    return { n, total: w * h, size: [c.width, c.height] };
  });
  ok(seen.size[0] === 1792, '지도 크기가 그대로다 (바뀌었으면 ERASE 좌표를 다시 잰다)',
    seen.size.join('x'));
  ok(seen.n / seen.total < 0.02,
    `운동기구 자리가 비어 있다 (나무 픽셀 ${seen.n}/${seen.total})`);
  await p.close();
}

if (head('갈 곳이 둘인 카드')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(500);
  const data = await p.evaluate(() => fetch('/services.json').then((r) => r.json()));
  const multi = data.items.filter((i) => (i.links || []).filter((l) => l && l.url).length > 1);
  ok(multi.length >= 1, '갈 곳이 둘 이상인 항목이 있다 (아래 검사의 전제)',
    multi.map((i) => i.name).join(', '));

  for (const it of multi) {
    /* **`url`은 비우지 않는다.** 목록·사이트맵·검색이 전부 그것을 보고 움직여서,
       비우면 이 항목이 「준비 중」으로 읽힌다 */
    ok(it.url === it.links[0].url,
      `${it.name} — url이 첫 번째 주소와 같다`, `${it.url} / ${it.links[0].url}`);
  }

  const it = multi[0];
  await p.click(`.spot[data-district="${it.district}"]`);
  await p.waitForTimeout(400);
  const seen = await p.evaluate((name) => {
    const box = [...document.querySelectorAll('#panel .card')]
      .find((n) => n.querySelector('.card-name')?.textContent.startsWith(name));
    if (!box) return null;
    return {
      tag: box.tagName,
      inner: box.querySelectorAll('a').length,
      nums: [...box.querySelectorAll('.card-num')].map((a) => [a.textContent, a.getAttribute('href'), a.target]),
      go: !!box.querySelector('.card-go'),
    };
  }, it.name);
  ok(seen && seen.tag === 'DIV', '카드 자체는 링크가 아니다 (갈 곳이 둘이다)',
    JSON.stringify(seen && seen.tag));
  ok(seen && seen.nums.length === it.links.length, `번호 단추가 ${it.links.length}개 선다`,
    JSON.stringify(seen && seen.nums.map((n) => n[0])));
  ok(seen && seen.nums.every(([, href], i) => href === it.links[i].url),
    '번호마다 제 주소로 간다', JSON.stringify(seen && seen.nums.map((n) => n[1])));
  ok(seen && seen.nums.every(([, , t]) => t === '_blank'),
    '남의 집이라 새 탭으로 연다');
  /* 링크 안의 링크는 안 되는 마크업이다 — 단추 말고 다른 링크가 있으면 안 된다 */
  ok(seen && seen.inner === seen.nums.length, '카드 안에 번호 단추 말고 다른 링크가 없다',
    `${seen && seen.inner} / ${seen && seen.nums.length}`);
  ok(seen && !seen.go, '화살표는 걷는다 (갈 곳이 하나일 때의 표시다)');

  /* `/list.html`에도 둘 다 적힌다 — 제목은 첫 번째로 가므로, 안 적으면
     두 번째 결과물이 크롤러에게는 통째로 없는 것이 된다 */
  await p.goto(BASE + '/list.html', { waitUntil: 'load' });
  const listed = await p.evaluate((url) =>
    [...document.querySelectorAll('a')].filter((a) => a.getAttribute('href') === url).length,
    it.links[1].url);
  ok(listed >= 1, '목록에도 두 번째 주소가 있다', String(listed));
  await p.close();
}

if (head('만든 시기 순서')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(500);
  const data = await p.evaluate(() => fetch('/services.json').then((r) => r.json()));
  const held = new Set([data.fish].flatMap((m) => m?.bundle?.items || []).map((e) => e.id));

  for (const d of data.districts) {
    const n = data.items.filter((i) => i.district === d.id && !held.has(i.id)).length;
    if (n < 2) continue;
    /* 패널이 안 열리는 문은 건너뛴다 — 바로 책을 펼치는 구역(`direct`)과
       프로필이 뜨는 「나」(`character`)다. 여기는 세울 카드가 없다 */
    if (d.direct || d.character) continue;
    await p.click(`.spot[data-district="${d.id}"]`);
    await p.waitForTimeout(350);
    const dates = await p.$$eval('#panel .cards .card .card-date', (ns) =>
      ns.map((x) => x.textContent.trim()));
    const down = dates.every((v, i) => i === 0 || v <= dates[i - 1]);
    ok(dates.length === n && down,
      `${d.name} — 최근 것부터 선다`, dates.join(' → '));
    await p.click('.panel-close');
    await p.waitForTimeout(200);
  }

  await p.click('#openList'); await p.waitForTimeout(400);
  const listed = await p.$$eval('#modalBody .card .card-date', (ns) =>
    ns.map((x) => x.textContent.trim()));
  ok(listed.length > 5 && listed.every((v, i) => i === 0 || v <= listed[i - 1]),
    '목록 모달도 최근 것부터 선다', listed.slice(0, 6).join(' → '));
  await p.close();
}

if (head('데이터 단일 소스')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(600);
  const data = await p.evaluate(() => fetch('services.json').then((r) => r.json()));
  await p.click('#openList'); await p.waitForTimeout(400);
  const shown = await p.evaluate(() => document.querySelectorAll('#modalBody .card').length);
  ok(shown === data.items.length, `목록 개수가 데이터와 같다 (${shown} / ${data.items.length})`);
  const chip = await p.evaluate(() => document.querySelector('#chips .chip')?.textContent.trim());
  ok(chip === `전체 ${data.items.length}`, `전체 칩 개수가 맞다 (${chip})`);

  /* 묶음을 든 문(지금은 물고기 하나)이 이미 들고 있는 항목은 구역 패널에도 안 뜬다
     — app.js의 byDistrict 필터와 같은 규칙이다 */
  const held = new Set([data.fish]
    .flatMap((m) => m?.bundle?.items || []).map((e) => e.id));
  for (const d of data.districts) {
    const n = data.items.filter((i) => i.district === d.id && !held.has(i.id)).length;
    const label = await p.getAttribute(`button[data-district="${d.id}"]`, 'aria-label');
    const direct = d.direct && data.items.find((i) => i.id === d.direct);
    // "나"는 작업물이 0개여도 프로필이 항상 뜬다 — "준비 중"이 아니다 (app.js와 같은 규칙)
    const want = direct ? `${d.name} — ${direct.name}`
      : n ? `${d.name} — 작업물 ${n}개`
      : d.character ? d.name
      : `${d.name} — 준비 중`;
    if (label !== want) ok(false, `${d.name} 구역 라벨`, `${label} ≠ ${want}`);
  }
  ok(true, '구역 라벨이 전부 데이터와 맞다');

  /* **딸린 문서(집게)는 항목마다 붙는다.** 강물의 물고기 절은 「자연」 묶음 하나만
     보므로, 다른 구역 항목에 단 문서는 거기서 안 걸린다 — 주소를 손으로 적는
     자리라 오타 하나면 죽은 링크가 되고, 카드는 멀쩡히 보이고 누른 사람만 404를
     본다. 목록 모달에는 항목이 전부 서므로 여기서 한꺼번에 본다. */
  const withFile = data.items.filter((i) => i.file && i.file.url);
  const clips = await p.evaluate(() => [...document.querySelectorAll('#modalBody .card-file')]
    .map((f) => ({ href: f.getAttribute('href'), target: f.target, inside: !!f.closest('a.card') })));
  ok(clips.length === withFile.length,
    `딸린 문서가 있는 항목마다 집게가 선다 (${clips.length} / ${withFile.length})`);
  ok(clips.every((c) => !c.inside && c.target === '_blank'),
    '집게는 카드 밖에 있고 새 탭으로 연다');
  for (const i of withFile.filter((x) => x.file.url.startsWith('/'))) {
    const res = await p.request.get(BASE + i.file.url);
    ok(res.ok(), `${i.name}에 딸린 문서가 실제로 있다`, `${res.status()} ${i.file.url}`);
  }

  // 만든 순서 — 속도가 이 사이트의 주장 중 하나라 날짜가 빠지면 주장이 무너진다
  const undated = data.items.filter((i) => !/^\d{4}-\d{2}$/.test(i.date || ''));
  ok(undated.length === 0, '모든 항목에 만든 시기(YYYY-MM)가 있다',
    undated.map((i) => i.id).join(', ') + ' 빠짐');

  const dates = await p.evaluate(() =>
    [...document.querySelectorAll('#modalBody .card-date')].map((n) => n.textContent));
  ok(dates.length === data.items.length, `날짜가 전부 나온다 (${dates.length} / ${data.items.length})`);
  ok(dates.every((d, n) => n === 0 || dates[n - 1] >= d), '최근 것부터 차례로 놓인다');

  const months = await p.evaluate(() =>
    [...document.querySelectorAll('#modalBody .group-title')].length);
  ok(months === new Set(data.items.map((i) => i.date)).size, `달 묶음 수가 맞다 (${months})`);

  // 보기 전환 토글은 없앴다 — 목록은 언제나 만든 순서다
  const toggles = await p.evaluate(() => document.querySelectorAll('.view-btn, #views').length);
  ok(toggles === 0, '보기 전환 토글이 없다');

  /* 추천 픽 — **`featured` 숫자가 곧 순서다**(1이 맨 위). 예전에는 `items` 배열
     순서를 따랐는데, 그 배열은 구역별로 묶여 있어 무엇을 먼저 보여줄지와 아무
     상관이 없었다. 데이터에서 기대값을 만들어 견주므로 다음에 순서를 바꿔도
     이 검사는 그대로 산다. */
  await p.click('#closeList'); await p.waitForTimeout(300);
  await p.click('#picksBtn'); await p.waitForTimeout(300);
  const want = data.items.filter((i) => i.featured)
    .sort((a, b) => (+a.featured || 0) - (+b.featured || 0)).map((i) => i.name);
  const got = await p.evaluate(() =>
    [...document.querySelectorAll('#picksBody .card-name')].map((n) => n.firstChild.textContent));
  ok(got.length === want.length && got.every((n, i) => n === want[i]),
    `추천 픽이 featured 숫자 순서대로 뜬다 (${got.length}개)`, got.join(' · '));
  await p.close();
}

/* ── 8. /list 정적 페이지 ──────────────────────────────────
   마을은 JS로 그려져 크롤러에게는 빈 페이지다. 이 페이지가 유일하게
   기계가 읽는 통로이므로, services.json과 어긋나면 바로 잡아야 한다.
   손으로 고칠 수 있는 파일이 아니라 `python3 tools/build_list.py`의 산출물이다. */
if (head('/list 정적 페이지')) {
  const p = await desktop();
  const res = await p.goto(BASE + '/list.html', { waitUntil: 'load' });
  ok(res && res.ok(), 'list.html이 열린다');

  const data = await p.evaluate(() => fetch('/services.json').then((r) => r.json()));

  // JS 없이도 읽혀야 의미가 있다 — 소스 HTML 자체를 본다
  const src = await res.text();
  /* 줄바꿈이 든 설명은 `<br>`로 나뉘어 박히므로 줄 단위로 견준다 (지금은 쓰는 항목이 없다).
     **설명이 아예 없을 수도 있다** — 이름만 있고 아직 한 줄을 못 받은 「준비 중」이 그렇다 */
  const missing = data.items.filter((i) =>
    !src.includes(i.name)
    || (i.description || '').split('\n').some((line) => !src.includes(line)));
  ok(missing.length === 0, '모든 항목의 이름과 설명이 HTML에 박혀 있다',
    missing.map((i) => i.id).join(', ') + ' 빠짐 → tools/build_list.py를 다시 돌리세요');

  ok(src.includes(data.profile.name) && src.includes(data.profile.email),
    '약력과 연락처도 HTML에 있다');

  // 모달의 「지어진 순서」와 같은 것을 크롤러·스크린리더도 읽을 수 있어야 한다
  // 끝 표시는 약력 섹션이다. 「나」 구역에도 항목이 생겨 g-me가 둘이 될 뻔했으므로
  // 약력 쪽 id를 g-profile로 갈라 뒀다 (build_list.py)
  const timeline = src.slice(src.indexOf('id="g-time"'), src.indexOf('id="g-profile"'));
  const noTime = data.items.filter((i) => !timeline.includes(i.name));
  ok(src.includes('id="g-time"') && noTime.length === 0,
    '만든 순서 섹션에 항목이 전부 있다', noTime.map((i) => i.id).join(', ') + ' 빠짐');

  const heads = await p.evaluate(() =>
    [...document.querySelectorAll('.doc-item h3')].length);
  ok(heads === data.items.length + 1, `항목 수가 맞다 (${heads - 1} / ${data.items.length})`);

  // 링크가 전부 살아 있는가
  const dead = await p.evaluate(() =>
    [...document.querySelectorAll('.doc-item h3 a')]
      .map((a) => a.getAttribute('href'))
      .filter((h) => !h || h === '#' || h === '/'));
  ok(dead.length === 0, '죽은 링크가 없다', dead.join(', '));

  /* **이 페이지에서 마을로 돌아오는 길.** 반대쪽(마을 → 이 페이지) 링크는
     걷어냈다(2026-09-23) — 목록 모달이 같은 것을 이미 보여주므로 기능이 겹쳤다.
     그래서 이 페이지는 이제 **사람이 눌러 오는 곳이 아니라 크롤러가 읽는 곳**이다
     (sitemap이 가리킨다 — 아래 「크롤러 시점」 절). 대신 여기 온 사람이 마을로
     못 돌아가면 막다른 길이 되므로, 돌아가는 길은 반드시 있어야 한다. */
  const back = await p.evaluate(() =>
    [...document.querySelectorAll('a')].filter((a) => a.getAttribute('href') === '/').length);
  ok(back >= 1, '이 페이지에서 마을로 돌아가는 길이 있다', String(back));
  await p.close();
}

/* ── 9. 크롤러가 보는 것 ───────────────────────────────────
   JS를 끈 상태가 곧 검색엔진이 보는 화면이다. */
if (head('크롤러 시점')) {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const p = await ctx.newPage();
  await p.goto(BASE + '/list.html', { waitUntil: 'load' });
  const text = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
  ok(text.length > 800, `JS 없이도 본문이 충분하다 (${text.length}자)`);
  /* **이름을 손으로 적어 두지 않는다.** 예전에는 두 항목을 적어 뒀는데, 그중
     하나를 마을에서 내리는 순간 이 검사가 터졌다 — 깨진 것은 생성물이 아니라
     검사였다. services.json에서 골라 와 **지금 있는 것**으로 본다 */
  const names = await p.evaluate(() => fetch('/services.json').then((r) => r.json())
    .then((d) => d.items.filter((i) => i.url).map((i) => i.name)));
  const missing = names.filter((n) => !text.includes(n));
  ok(names.length >= 10 && missing.length === 0,
    `JS 없이 항목 이름이 전부 보인다 (${names.length}개)`, missing.join(', '));

  const r = await p.goto(BASE + '/robots.txt', { waitUntil: 'load' });
  ok(r && r.ok() && (await r.text()).includes('Sitemap:'), 'robots.txt가 sitemap을 가리킨다');
  const s = await p.goto(BASE + '/sitemap.xml', { waitUntil: 'load' });
  const xml = s ? await s.text() : '';
  ok(s && s.ok() && xml.includes('/list.html'), 'sitemap에 list.html이 있다');
  await ctx.close();
}

/* ── 10. 게임 안내서 (/game/) ──────────────────────────────
   깨진 적 있음 ①: 간지 카드를 position: sticky로 두고 그것을 그대로 스냅 대상으로
   삼았더니, 붙어 있는 동안 스냅 위치가 스크롤을 따라 움직여 mandatory 스냅이
   엉뚱한 면으로 끌어당겼다. 챕터 1을 눌렀는데 목차로 가는 식이었다.
   깨진 적 있음 ②: 46면을 한 줄로 이어 두고 챕터 이동을 smooth 스크롤로 했더니
   사이의 스무 장이 전부 지나가느라 화면이 파바박 튀었다. 지금은 챕터마다 따로
   놓인 카드 뭉치라, 한 번에 한 뭉치만 화면에 올라간다. */
if (head('게임 안내서')) {
  const p = await desktop();
  await p.goto(BASE + '/game/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(900);

  const data = await p.evaluate(() => fetch('data.json').then((r) => r.json()));
  const gates = data.chapters.filter((c) => c.gate).length;

  // 목차에서 시작한다 — 첫 화면은 37편의 리스트가 아니라 챕터를 고르는 화면이다
  ok(await p.locator('.toc-hit').count() === 5, '목차 히트 영역이 다섯이다');

  // 첫 화면에 출처 한 줄. 판권면에만 두면 끝까지 온 사람만 보므로 목차에도 얹는다.
  // 다만 목차 히트 영역 위에 겹치므로 클릭을 먹으면 안 된다.
  const srcline = await p.evaluate(() => {
    const n = document.querySelector('.toc-source');
    return n && { text: n.textContent, pe: getComputedStyle(n).pointerEvents };
  });
  ok(!!srcline && srcline.text.includes('Steam'),
    '목차에 출처 한 줄이 얹혀 있다', JSON.stringify(srcline));
  ok(!!srcline && srcline.pe === 'none', '출처 줄이 목차 클릭을 먹지 않는다');

  // 42는 다섯 번째 챕터가 아니다 — 순번을 다시 매기지 않았는지 본다
  const labels = await p.evaluate(() =>
    [...document.querySelectorAll('.chip')].map((b) => b.firstChild.textContent.trim()));
  ok(labels.join(',') === '1,2,3,4,42', `챕터 번호가 1·2·3·4·42다 (${labels.join(',')})`);

  // 4와 42 사이 간격이 다른 간격의 3배를 넘는가 — 이 페이지의 시그니처다
  const gap = await p.evaluate(() => {
    const chips = [...document.querySelectorAll('.chip')].map((b) => b.getBoundingClientRect());
    return { wide: Math.round(chips[4].left - chips[3].right),
             norm: Math.round(Math.min(chips[1].left - chips[0].right,
                                       chips[2].left - chips[1].right)) };
  });
  ok(gap.wide >= gap.norm * 3, `4와 42 사이가 넉넉히 벌어져 있다 (${gap.wide}px vs ${gap.norm}px)`);

  // 목차 히트 영역이 원본 이미지의 글자 행과 맞는가 (실측 28.5/40.8/53.4/65.6/80.0%)
  const rows = await p.evaluate(() => {
    const img = document.querySelector('.toc-frame img').getBoundingClientRect();
    return [...document.querySelectorAll('.toc-hit')].map((h) => {
      const r = h.getBoundingClientRect();
      return (r.top + r.height / 2 - img.top) / img.height * 100;
    });
  });
  const wantRows = [28.5, 40.8, 53.4, 65.6, 80.0];
  const worst = Math.max(...rows.map((v, i) => Math.abs(v - wantRows[i])));
  ok(worst < 1.5, `목차 히트 영역이 글자 행에 맞는다 (최대 ${worst.toFixed(1)}%p 어긋남)`);

  // 챕터마다 따로 놓인 뭉치다. 누르면 그 뭉치만 올라오고 간지가 첫 장이다.
  let total = 2;                                    // 표지·목차
  for (const ch of data.chapters) {
    await p.click(`.chip[data-chapter="${ch.id}"]`);
    await p.waitForTimeout(450);
    const st = await p.evaluate(() => ({
      cards: document.querySelectorAll('.card').length,
      first: document.querySelector('.card').className,
      top: Math.round(document.getElementById('deck').scrollTop),
      cur: document.querySelector('.chip[aria-current="true"]')?.dataset.chapter,
      bgs: document.querySelectorAll('.chapter-bg').length,
    }));
    const want = 1 + ch.pages.length + (ch.gate ? 1 : 0);
    if (st.cards !== want || st.top !== 0 || st.cur !== ch.id
        || !st.first.includes('card--divider') || st.bgs !== 1) {
      ok(false, `챕터 ${ch.label} 뭉치가 홀로 올라온다`, JSON.stringify(st) + ` want=${want}`);
      break;
    }
    total += st.cards;
  }
  ok(true, '챕터마다 그 뭉치만 올라오고 간지에서 시작한다');
  ok(total + 2 === 50, `모든 뭉치를 합치면 46면 + 문 4장 = 50장 (${total + 2})`);

  // 문은 1·2·3·4 뒤에만. 42 뒤에는 붙이지 않는다
  ok(await p.locator('.card--gate').count() === 0, '챕터 42 뒤에는 문이 없다');
  await p.click('.chip[data-chapter="ch1"]'); await p.waitForTimeout(400);
  ok(await p.locator('.card--gate').count() === 1, `문이 챕터마다 하나씩 (총 ${gates}개)`);

  // 판권면 — 46면을 건드리지 않고 새로 놓는 한 장이다. 인용 서른몇 개의 출처가
  // 여기 한 줄로 모인다. 이 카드에 dataset.page가 붙으면 47면이 되어 버린다.
  // 맺음말 뭉치는 챕터 바에 없다 — 끝까지 온 사람만 만나는 자리라 해시로 들어간다.
  // 쿼리를 하나 붙여야 같은 문서 안의 해시 이동이 아니라 실제로 다시 열린다
  await p.goto(BASE + '/game/?end#outro', { waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  const colo = await p.evaluate(() => {
    const c = document.querySelector('.card--colophon');
    return c && {
      cards: document.querySelectorAll('.card').length,
      pages: document.querySelectorAll('.card[data-page]').length,
      last: document.querySelector('.card:last-child').className,
      page: c.dataset.page || '',
      text: c.textContent,
    };
  });
  ok(!!colo && colo.cards === 3 && colo.pages === 2 && colo.last.includes('colophon'),
    '맺음말 뒤에 판권면 한 장이 더 있다', JSON.stringify(colo));
  ok(!!colo && !colo.page, '판권면은 원본 면이 아니다 (data-page 없음)');
  ok(!!colo && colo.text.includes('Steam 상점 페이지의 공개 리뷰'),
    '인용 출처가 한 줄로 밝혀져 있다');
  // 표지의 2026.07.08과 마을 카드의 25.02가 여기서 나란히 만난다 — 둘 다 사실이다
  ok(!!colo && colo.text.includes('Ver.3')
     && colo.text.includes('2025.02') && colo.text.includes('2026.07.08'),
    '판본과 두 날짜가 한 줄에 나란히 선다', colo && colo.text.replace(/\s+/g, ' '));

  await p.goto(BASE + '/game/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(600);
  await p.click('.chip[data-chapter="ch1"]'); await p.waitForTimeout(400);

  // 간지는 스냅 대상이되 스티키가 아니어야 한다
  const pos = await p.evaluate(() => ({
    divider: getComputedStyle(document.querySelector('.card--divider')).position,
    bg: getComputedStyle(document.querySelector('.chapter-bg')).position,
  }));
  ok(pos.divider !== 'sticky' && pos.bg === 'sticky',
    '붙는 것과 걸리는 것이 갈려 있다', JSON.stringify(pos));

  // 문을 누르면 다음 뭉치로 넘어간다
  await p.evaluate(() => {
    const d = document.getElementById('deck');
    d.style.scrollBehavior = 'auto';
    d.scrollTop = d.scrollHeight;
  });
  await p.waitForTimeout(300);
  await p.click('.card--gate');
  await p.waitForTimeout(450);
  ok(await p.evaluate(() =>
    document.querySelector('.chip[aria-current="true"]')?.dataset.chapter) === 'ch2',
    '문을 누르면 다음 챕터 뭉치로 넘어간다');
  await p.close();
}

/* **한 화면에 한 면이 통째로 들어가야 한다.** 이 안내서는 46면짜리 슬라이드를
   한 장씩 넘겨 보는 것이라, 아래가 잘리면 날짜 · 로고 · 마지막 줄이 그냥 사라진다.

   한 번 놓친 자리다. 카드는 `display: grid`인데 **행 크기를 안 적으면 행이 `auto`**라
   그림만큼 커지고, 그러면 그림의 `max-height: 100%`가 제 높이를 자기 기준으로
   재는 꼴이 되어 아무것도 제한하지 못한다. 좁은 화면에서는 `max-width`가 먼저
   걸려 티가 안 났고, **1600px 넘는 데스크톱과 가로로 돌린 폰에서만** 잘려 나갔다
   (2026-08-23에 다원님이 발견). 개발하며 쓰는 1440px에서는 멀쩡해 보인다.

   그래서 **여러 폭에서 재야 한다.** 한 벌만 보면 이 종류는 영영 안 잡힌다. */
if (head('게임 안내서 — 한 면이 통째로 들어간다')) {
  /* 16:9 원본이 잘리기 시작하는 언저리를 고루 짚는다. 마지막 둘은 가로로 돌린 폰 */
  const SIZES = [[1280, 800], [1440, 950], [1600, 900], [1920, 950], [1920, 1080],
    [2560, 1400], [844, 390], [390, 844]];
  for (const [w, h] of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const p = await ctx.newPage();
    await p.goto(BASE + '/game/', { waitUntil: 'networkidle' });
    await p.waitForTimeout(400);
    const over = await p.evaluate(() => {
      document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; });
      const bad = [];
      document.querySelectorAll('.card').forEach((c, i) => {
        const img = c.querySelector('img');
        if (!img) return;
        const ch = c.getBoundingClientRect().height;
        const ih = img.getBoundingClientRect().height;
        /* 카드에는 넘길 때 기우는 transform이 걸려 있어 1px 남짓은 늘 어긋난다 */
        if (ih - ch > 2) bad.push(`${i}면 ${Math.round(ih - ch)}px`);
      });
      return bad;
    });
    ok(over.length === 0, `${w}×${h}에서 면이 안 잘린다`, over.join(', '));
    await ctx.close();
  }
}

/* **미리보기 그림은 화면에 안 보이는 것이라 깨져도 티가 안 난다.**
   경로 하나가 틀리면 카톡·슬랙에 붙여 넣었을 때 그림이 통째로 안 뜨는데,
   사이트를 아무리 열어 봐도 멀쩡해 보인다. 그래서 검사가 대신 본다.

   무게도 함께 본다 — og:image는 **남의 서버가 대신 받아 가는 그림**이라
   무거우면 미리보기가 늦게 뜨거나 아예 안 뜬다. */
if (head('미리보기 그림')) {
  const p = await desktop();
  const PAGES = ['/', '/list.html', '/game/', '/case/playgrown.html'];
  for (const path of PAGES) {
    await p.goto(BASE + path, { waitUntil: 'domcontentloaded' });
    const og = await p.evaluate(() => {
      const g = (prop) => document.querySelector(`meta[property="${prop}"]`)?.content || '';
      return { img: g('og:image'), w: g('og:image:width'), h: g('og:image:height') };
    });
    ok(/^https:\/\//.test(og.img), `${path} — og:image가 절대 주소다`, og.img);

    /* 주소는 배포 도메인이지만 파일은 저장소에 있다. 경로만 떼어 여기서 받아 본다 */
    const rel = og.img.replace(/^https?:\/\/[^/]+/, '');
    const res = await p.request.get(BASE + rel);
    ok(res.ok(), `${path} — 그 그림이 실제로 있다`, `${rel} → ${res.status()}`);

    const kb = Math.round((await res.body()).length / 1024);
    /* 1MB를 넘으면 미리보기를 만드는 쪽이 포기하기도 한다 */
    ok(kb < 1024, `${path} — 미리보기 그림이 1MB 아래다 (${kb}KB)`);

    /* 크기를 적어 뒀으면 실제와 맞아야 한다 — 틀리면 카드 비율이 어긋난다 */
    if (og.w && og.h) {
      const real = await p.evaluate((u) => new Promise((res) => {
        const i = new Image();
        i.onload = () => res(`${i.naturalWidth}x${i.naturalHeight}`);
        i.onerror = () => res('안 뜸');
        i.src = u;
      }), BASE + rel);
      ok(real === `${og.w}x${og.h}`,
        `${path} — 적어 둔 크기가 실제와 같다`, `적음 ${og.w}x${og.h} / 실제 ${real}`);
    }
  }
  await p.close();
}

/* **같은 것의 이름이 두 군데 적힌다.** 묶음(`fish.bundle`)에도 `items`에도 이름이
   있는데, 화면에 나오는 것은 **주소가 있으면 `items` 쪽**이다. 그래서 묶음 쪽
   이름이 낡아도 **화면에는 티가 안 난다** — 조용히 틀린 데이터로 남는다.
   실제로 「캘린더」를 「캘린더X」로 고칠 때 한쪽만 고칠 뻔했다 (2026-08-24).
   그때 걸린 것은 쪽지 묶음이었는데, 쪽지를 걷은 뒤로도 규칙은 그대로다 —
   묶음을 든 문은 또 생긴다. */
if (head('이름이 두 군데 — 어긋나지 않는다')) {
  const p = await desktop();
  await p.goto(BASE + '/', { waitUntil: 'networkidle' });
  const data = await p.evaluate(() => fetch('/services.json').then((r) => r.json()));
  const off = (data.fish?.bundle?.items || [])
    .map((e) => ({ e, it: data.items.find((i) => i.id === e.id) }))
    .filter(({ e, it }) => it && e.name && it.name !== e.name)
    .map(({ e, it }) => `${e.id}: 묶음「${e.name}」 items「${it.name}」`);
  ok(off.length === 0, '묶음과 items의 이름이 같다', off.join(' / '));
  await p.close();
}

/* **아직 주소가 없는 것도 목록에는 선다** (2026-08-24). 캘린더와 트래커는 그때
   쪽지 묶음에만 있어서 「만든 것 전부」를 보여주는 자리에서 통째로 빠져 있었다.
   다만 **누를 수 있으면 안 된다** — 없는 곳으로 가는 링크를 두지 않는 것이
   이 저장소의 규칙이고, 목록·모달·구역 패널은 그동안 `href="#"`를 물려
   눌리기는 하는데 맨 위로만 튀는 카드를 만들고 있었다. */
if (head('준비 중인 것도 목록에 선다')) {
  const p = await desktop();
  await p.goto(BASE + '/list.html', { waitUntil: 'load' });
  const data = await p.evaluate(() => fetch('/services.json').then((r) => r.json()));
  const soon = data.items.filter((i) => i.status === 'soon');
  /* **지금 준비 중인 것이 없을 수도 있다** — 주소가 다 오면 0이 된다(2026-09-01에
     트래커가 마지막으로 왔다). 그때 이 절을 통째로 지우면 다음에 주소 없는 것을
     올릴 때 카드가 깨진 줄도 모른다. 그래서 **아래에서 가짜 항목을 하나 끼워
     넣어** 그리는 코드는 늘 검사하고, 여기 정적 목록 쪽은 진짜가 있을 때만 본다. */
  if (!soon.length) console.log('  · 지금은 준비 중인 항목이 없다 — 정적 목록 쪽은 건너뛴다');

  /* JS 없이 읽는 사람에게도 보여야 하므로 소스 HTML을 본다 */
  const src = await p.content();
  const gone = soon.filter((i) => !src.includes(i.name));
  ok(gone.length === 0, '준비 중인 것도 정적 목록에 이름이 박혀 있다', gone.map((i) => i.id).join(', '));

  /* **이름을 부분 문자열로 찾지 않는다** — 「캘린더」는 「잔고캘린더」에도 들어 있고
     「클리어 위크」의 설명에도 나온다. 표제가 `아이콘 이름`으로 시작하는 것만 고른다 */
  const heads = soon.map((i) => `${i.icon} ${i.name}`);
  const found = await p.evaluate((hs) => [...document.querySelectorAll('.doc-item')]
    .filter((n) => hs.some((h) => n.querySelector('h3').textContent.trim().startsWith(h)))
    .map((n) => ({ head: n.querySelector('h3').textContent.trim().split('\n')[0],
                   link: !!n.querySelector('h3 a'),
                   soon: !!n.querySelector('.badge.soon') })), heads);
  ok(found.length === soon.length,
    `정적 목록에 준비 중인 것이 다 있다 (${found.length} / ${soon.length})`);
  /* 링크가 되면 안 된다 — href()는 갈 곳이 없을 때 `/`를 내므로 마을로 튕긴다 */
  ok(found.every((f) => !f.link), '준비 중인 것은 링크가 아니다',
    found.filter((f) => f.link).map((f) => f.head).join(', '));
  ok(found.every((f) => f.soon), '준비 중이라는 표가 붙어 있다',
    found.filter((f) => !f.soon).map((f) => f.head).join(', '));

  /* 「만든 순서」 절도 같은 규칙이다. 여기를 빼먹어서 `href="/"`가 새 탭에
     마을을 여는 죽은 링크로 한 번 나갔다 — 주소가 `/`라 「링크가 살아 있는가」
     검사에는 안 걸렸다 */
  const timeLinks = await p.evaluate((names) => [...document.querySelectorAll('.doc-list li')]
    .filter((n) => names.some((nm) => n.textContent.includes(nm)) && n.querySelector('a'))
    .map((n) => n.textContent.trim()), soon.map((i) => `${i.icon} ${i.name}`));
  ok(timeLinks.length === 0, '만든 순서 절에서도 링크가 아니다', timeLinks.join(', '));

  /* 지도 쪽 모달에서도 같아야 한다 — 같은 데이터를 그리는 다른 코드라 따로 본다.
     **가짜 항목을 하나 끼워 넣는다.** 진짜 데이터에 기대면 주소가 다 온 날
     이 검사가 아무것도 안 보게 되고, 다음에 주소 없는 것을 올릴 때 깨진 줄 모른다. */
  const FAKE = '검사용 준비 중 항목';
  await p.route('**/services.json*', async (route) => {
    const r = await route.fetch();
    const d = JSON.parse(await r.text());
    d.items.push({ id: 'test-soon', name: FAKE, district: 'school', type: 'app',
                   description: '주소가 아직 없는 것', date: '2026-01', icon: '🧪',
                   status: 'soon' });
    return route.fulfill({ response: r, body: JSON.stringify(d) });
  });
  await p.goto(BASE + '/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(600);
  await p.click('#openList');
  await p.waitForTimeout(400);
  const names = [...soon.map((i) => i.name), FAKE];
  const modal = await p.evaluate((ns) => {
    /* 카드 이름은 첫 텍스트 노드가 이름이고 그 뒤에 표가 붙는다 — 그것만 견준다 */
    const hit = [...document.querySelectorAll('#modalBody .card')].filter((c) =>
      ns.includes((c.querySelector('.card-name')?.firstChild?.textContent || '').trim()));
    return { n: hit.length, links: hit.filter((c) => c.tagName === 'A').length,
             badges: hit.filter((c) => c.querySelector('.badge.soon')).length };
  }, names);
  ok(modal.n === names.length, `모달 목록에도 다 있다 (${modal.n} / ${names.length})`);
  /* **없는 곳으로 가는 링크를 만들지 않는다** — 한때 `href="#"`를 물려, 눌리기는
     하는데 맨 위로만 튀는 카드가 됐다 */
  ok(modal.links === 0, '모달에서도 누를 수 없다', String(modal.links));
  ok(modal.badges === names.length, '모달에서도 준비 중이라는 표가 붙는다',
    `${modal.badges} / ${names.length}`);
  await p.close();
}

/* 학교 팝오버와 목록의 차례는 `items` 배열이 그대로 정한다 — 정렬하지 않는다.
   맨 위에 무엇을 둘지는 쓰는 사람이 고르는 것이라, 그 뜻이 데이터에 남아 있는지 본다 */
if (head('학교는 매일 AI 한장이 먼저다')) {
  const p = await desktop();
  await p.goto(BASE + '/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(600);
  const data = await p.evaluate(() => fetch('/services.json').then((r) => r.json()));
  const school = data.items.filter((i) => i.district === 'school');
  ok(school[0] && school[0].id === 'everyday-ai',
    '데이터에서 학교의 첫 항목이다', school.map((i) => i.id).join(', '));

  await p.click('.spot[data-district="school"]');
  await p.waitForTimeout(400);
  const names = await p.evaluate(() =>
    [...document.querySelectorAll('#panel .card-name')].map((n) => n.firstChild.textContent.trim()));
  ok(names[0] === '매일 AI 한장', '팝오버에서도 맨 위에 선다', names.join(', '));
  await p.close();
}

/* ── 11. 카페 앞 까마귀 Croww ─────────────────────────────
   **물건마다 문이 하나씩**이다 — 카페 건물을 누르면 항목이 다 나오고, 카페 앞에 선
   까마귀를 누르면 PlayGrown 기록만 열린다. 문이 갈려도 어수선하지 않은 이유는
   까마귀가 그 기록의 등장인물이기 때문이다(18일 안에 나온 것 중 하나가 이 까마귀다).

   기록이 올라가기 전에는 갈 곳이 없어서 「읽던 칼럼을 그 자리에서 펴 보이는 버튼」이
   그 자리를 대신했다. 2026-08-21에 문서를 열면서 그것은 걷었다 — 없는 곳을 가리키는
   링크도, 갈 곳이 생겼는데 그 자리에서 펴 보이는 임시 문도 두지 않는다.

   이 마을에는 프레임 애니메이션이 없어서 퍼덕임과 갸웃만 그림 세 장을 번갈아 쓰는데,
   두 장이 겹쳐 보이거나 마을과 박자가 어긋나면 그 자리만 딴 세상이 된다. */
if (head('카페 앞 까마귀')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(900);

  const crow = p.locator('.crow-spot');
  ok(await crow.count() === 1, '카페 앞에 까마귀가 한 마리 있다');

  const door = await p.evaluate(() => {
    const n = document.querySelector('.crow-spot');
    return { tag: n.tagName, href: n.getAttribute('href'),
             label: n.getAttribute('aria-label') || '',
             pe: getComputedStyle(n).pointerEvents,
             cur: getComputedStyle(n).cursor };
  });
  ok(door.tag === 'A' && door.href === '/case/playgrown.html'
     && door.pe === 'auto' && door.cur === 'pointer',
    '까마귀가 제 기록으로 가는 문이다', JSON.stringify(door));
  ok(/Croww/.test(door.label) && /PlayGrown/.test(door.label),
    '어디로 가는 문인지 이름에 적혀 있다', door.label);
  /* 임시로 세워 뒀던 칼럼은 걷었다. 남아 있으면 같은 것을 두 군데서 읽게 된다 */
  ok(await p.evaluate(() => !document.querySelector('.crow-spot[aria-expanded]')),
    '그 자리에서 펴 보이던 임시 문은 걷었다');

  await crow.click();
  await p.waitForLoadState('domcontentloaded');
  ok(new URL(p.url()).pathname === '/case/playgrown.html',
    '누르면 기록이 열린다', p.url());
  await p.goBack();
  await p.waitForTimeout(700);

  // 한 번에 한 장만 보여야 한다 — 두 장이 함께 뜨면 날개가 유령처럼 겹친다
  const frames = await p.evaluate(() => {
    const read = (t) => {
      document.getAnimations()
        .filter((a) => a.animationName && a.animationName.startsWith('crow'))
        .forEach((a) => { a.pause(); a.currentTime = 2400 * t; });
      return ['.crow-rest', '.crow-flap', '.crow-tilt']
        .map((s) => +getComputedStyle(document.querySelector(s)).opacity);
    };
    return { rest: read(0.1), flap: read(0.46), tilt: read(0.83) };
  });
  ok(String(frames.rest) === '1,0,0' && String(frames.flap) === '0,1,0'
     && String(frames.tilt) === '0,0,1',
    '세 장이 한 번에 한 장씩만 보인다 (가만히 · 퍼덕 · 갸웃)', JSON.stringify(frames));

  // 세 장이 같은 캔버스여야 갈아 끼울 때 새가 튀지 않는다
  const sizes = await p.evaluate(() => ['.crow-rest', '.crow-flap', '.crow-tilt']
    .map((s) => { const i = document.querySelector(s);
      return i.naturalWidth + 'x' + i.naturalHeight; }));
  ok(new Set(sizes).size === 1, '세 장이 같은 크기 캔버스다', sizes.join(' / '));

  // 눌렀던 자리에 커서가 남아 있으면 다시 불러온 뒤에도 그 밑에 새 까마귀가 놓여
  // :hover가 그대로 맞는다 — 퍼덕임(crow-hop)이 걸려 아래 박자 검사가 헛돈다
  await p.mouse.move(0, 0);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(900);

  // 마을이 타고 있는 박자에 함께 물려 있는가 (건물·사람들·우편함과 같은 startTime)
  const beat = await p.evaluate(() => {
    const g = (n) => document.getAnimations().filter((a) => a.animationName === n);
    const t = (n) => g(n).map((a) => (a.startTime == null ? null : Math.round(+a.startTime)));
    return { crow: t('crow-idle'), frame: t('crow-frame-flap'), folk: t('folk-idle')[0],
             dur: g('crow-idle').map((a) => a.effect.getTiming().duration) };
  });
  ok(beat.crow[0] === beat.folk && beat.frame[0] === beat.folk,
    '까마귀가 마을과 같은 박자에 물려 있다', JSON.stringify(beat));
  ok(beat.dur[0] === 2400, '2.4초 한 박자다', String(beat.dur[0]));
  await p.close();
}

/* ── 강물의 물고기 ──────────────────────────────────────
   다리 위쪽 물길을 오르내리다 이따금 솟구치는 **문**이다(「자연」 묶음을 연다).
   여기서 지켜야 할 것이 넷이다.

   ① **늘 보여야 한다.** 문이라서다 — 누를 것이 한 순간에만 있으면 누를 수가 없다.
   ② **헤엄치는 동안 늘 물 위여야 한다.** 오가는 길이 물길을 벗어나면 뭍에서
      헤엄치는 꼴이 된다. 눈으로는 한쪽 끝에 갔을 때만 보여서 놓치기 쉽다.
   ③ **제자리에서 흔들기만 하면 안 된다.** 그렇게 뒀더니 「낚싯줄에 걸려 대롱거리는
      것」으로 보였다 — 헤엄은 몸짓이 아니라 이동이다.
   ④ **버튼이 물고기를 따라가야 한다.** 헤엄쳐 다니는 것이라 상자를 못 박을 수 없다
      (쪽지와 같은 규칙). 그림만 가고 판정이 남으면 누를 수가 없다.

   물인지는 파랑이 빨강보다 한참 큰가로 본다 — 강은 (80,168,242)이고 다리 밑 그늘도
   (40,100,173)이라 넉넉히 걸리는 반면, 잔디·둑돌·도로는 오히려 빨강이 크다. */
if (head('강물의 물고기')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(600);
  const data = await p.evaluate(() => fetch('services.json').then((r) => r.json()));
  const bun = data.fish.bundle;

  ok(await p.locator('.fish-spot').count() === 1, '강에 물고기가 하나 있다');
  ok(await p.getAttribute('.fish-spot', 'aria-label') === `${data.fish.name} — ${bun.title}`,
    '무엇을 여는 문인지 이름에 적혀 있다');

  /* **곧장 나가는 링크가 아니라 묶음을 여는 문이다**(쪽지와 같은 결).
     까마귀처럼 한 곳으로 곧장 보내면 물고기가 그 한 항목의 아이콘이 되어 버린다 */
  await p.click('.fish-spot');
  await p.waitForTimeout(400);
  const panel = await p.evaluate(() => {
    const n = document.getElementById('panel');
    return { hidden: document.getElementById('panelWrap').hidden,
             title: n.querySelector('.panel-title')?.textContent.trim(),
             cards: [...n.querySelectorAll('.card-name')]
               .map((c) => c.firstChild.textContent.trim()) };
  });
  ok(!panel.hidden, '누르면 묶음이 열린다 (곧장 마을 밖으로 나가지 않는다)');
  ok(panel.title === `${data.fish.icon} ${bun.title}`, '묶음 이름이 데이터와 같다', panel.title);
  const want = bun.items.map((e) => (data.items.find((i) => i.id === e.id) || e).name);
  ok(panel.cards.length === want.length && want.every((n) => panel.cards.includes(n)),
    `묶음에 든 것이 다 선다 (${panel.cards.join(' · ')})`);
  ok(await p.getAttribute('.fish-spot', 'aria-expanded') === 'true', '열렸다고 말해 준다');

  /* ── 카드에 딸린 참고문서(집게) ──────────────────────
     카드 오른쪽 위 모서리에 얹은 파일 링크다. 여기서 볼 것이 셋 —
     ① **카드 안에 들어 있으면 안 된다.** 카드가 이미 링크 하나라 그 안에 또 링크를
        넣으면 안 되는 마크업이 된다(브라우저가 제멋대로 풀고 스크린리더는 두 번 읽는다).
     ② **주소가 살아 있어야 한다.** 손으로 적는 자리라 오타 하나면 죽은 링크가 되는데,
        카드는 멀쩡히 보이고 누른 사람만 404를 본다.
     ③ **새 탭으로 열려야 한다.** 같은 탭이면 브라우저 PDF 뷰어가 마을을 덮고
        열려 있던 묶음이 닫힌다. */
  const clip = await p.evaluate(() => [...document.querySelectorAll('#panel .card-file')]
    .map((f) => ({ href: f.getAttribute('href'), target: f.target,
                   inside: !!f.closest('a.card'), label: f.getAttribute('aria-label'),
                   w: Math.round(f.getBoundingClientRect().width) })));
  const withFile = data.items.filter((i) => i.file && bun.items.some((e) => e.id === i.id));
  ok(clip.length === withFile.length, `딸린 문서가 있는 카드에 집게가 선다 (${clip.length})`);
  ok(clip.every((c) => !c.inside), '집게는 카드 안이 아니라 형제다 (링크 안에 링크를 넣지 않는다)');
  ok(clip.every((c) => c.target === '_blank'), '집게는 새 탭으로 연다',
    clip.map((c) => c.target).join(','));
  ok(clip.every((c) => c.label && c.w >= 24), '무엇을 여는 집게인지 읽어 준다',
    clip.map((c) => `${c.label} ${c.w}px`).join(' · '));
  for (const c of clip.filter((x) => (x.href || '').startsWith('/'))) {
    const res = await p.request.get(BASE + c.href);
    ok(res.ok(), `딸린 문서가 실제로 있다 (${c.href})`, String(res.status()));
  }
  /* 집게를 눌러도 카드가 열리면 안 된다 — 둘은 서로 다른 문이다 */
  if (clip.length) {
    const here = p.url();
    const [tab] = await Promise.all([
      p.waitForEvent('popup', { timeout: 4000 }).catch(() => null),
      p.click('#panel .card-file'),
    ]);
    await p.waitForTimeout(300);
    ok(p.url() === here, '집게를 눌러도 보던 마을은 그대로다');
    if (tab) { ok(tab.url().includes('.pdf'), '집게가 그 문서를 연다', tab.url()); await tab.close(); }
  }

  await p.click('.panel-close').catch(() => {}); await p.waitForTimeout(300);

  /* 같은 항목이 구역 패널에도 뜨면 중복이다 — 쪽지 묶음과 같은 규칙 */
  for (const id of new Set(data.items.filter((i) => bun.items.some((e) => e.id === i.id))
                                     .map((i) => i.district))) {
    await p.click(`.spot[data-district="${id}"]`); await p.waitForTimeout(350);
    const dup = await p.evaluate((ns) => [...document.querySelectorAll('#panel .card-name')]
      .filter((c) => ns.includes(c.firstChild.textContent.trim())).length, want);
    ok(dup === 0, `${id} 구역 패널에는 다시 안 뜬다 (문이 이미 들고 있다)`, String(dup));
    await p.click('.panel-close'); await p.waitForTimeout(250);
  }

  const how = await p.evaluate(async () => {
    const map = document.getElementById('mapImg');
    await map.decode();
    const c = document.createElement('canvas');
    c.width = map.naturalWidth; c.height = map.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(map, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    const water = (fx, fy) => {
      const x = Math.min(c.width - 1, Math.max(0, Math.round(fx * c.width)));
      const y = Math.min(c.height - 1, Math.max(0, Math.round(fy * c.height)));
      const i = (y * c.width + x) * 4;
      return px[i + 2] - px[i] >= 60 && px[i + 2] >= 120;
    };

    const spot = document.querySelector('.fish-spot');
    const fig = spot.querySelector('.fish-figure');
    const bodyEl = spot.querySelector('.fish-body');
    const frames = [...spot.querySelectorAll('.fish-body img')];
    await Promise.all(frames.map((f) => f.decode()));
    const anims = () => document.getAnimations()
      .filter((a) => (a.animationName || '').startsWith('fish-'));
    const dur = anims().find((a) => a.animationName === 'fish-move')
      .effect.getTiming().duration;
    document.getAnimations().forEach((a) => { try { a.pause(); a.currentTime = 0; } catch (_) {} });
    // 꼬리질은 0에 세워 둔다 — 기울면 상자가 커져 물 검사가 헐거워진다
    const seek = (t) => anims().forEach((a) => {
      a.currentTime = a.animationName === 'fish-sway' ? 0 : dur * t;
    });

    const N = 40;
    const sc = document.createElement('canvas');
    sc.width = sc.height = N;
    const sg = sc.getContext('2d', { willReadFrequently: true });
    sg.drawImage(frames.find((f) => f.className === 'fish-swim'), 0, 0, N, N);
    const alpha = sg.getImageData(0, 0, N, N).data;
    const mr = document.getElementById('map').getBoundingClientRect();

    let blank = 0, doubled = 0, dry = 0, body = 0, outside = 0;
    let lift = 0, liftPose = '', swimW = 0, leapW = 0;
    const xs = [], ys = [];
    for (let k = 0; k < 100; k++) {
      seek(k / 100);
      const on = frames.filter((f) => +getComputedStyle(f).opacity > 0.5);
      if (!on.length) blank++;
      if (on.length > 1) doubled++;

      const sr = spot.getBoundingClientRect();
      const fr = bodyEl.getBoundingClientRect();
      xs.push(sr.left); ys.push(sr.top);

      // 물고기가 제 판정 밖으로 새지 않는가 (::after까지 친다)
      const cs = getComputedStyle(spot, '::after');
      const hw = Math.max(sr.width, parseFloat(cs.width) || 0);
      const hh = Math.max(sr.height, parseFloat(cs.height) || 0);
      const cx = sr.left + sr.width / 2, cy = sr.bottom;
      if (fr.left < cx - hw / 2 - 1 || fr.right > cx + hw / 2 + 1
          || fr.bottom > cy + hh / 2 + 1) outside++;

      const up = sr.bottom - fr.bottom;          // 물낯 위로 뜬 높이
      if (up > lift) { lift = up; liftPose = on.map((f) => f.className).join('+'); }

      /* **물에 있을 때만** 물 검사를 한다 — 솟은 동안은 공중이라 뭍 위여도 맞다.
         자세 이름이 아니라 실제로 떠 있는 높이로 가른다(자세가 갈리는 한 조각에서
         이름과 높이가 어긋날 수 있다) */
      if (up <= 0.5 && on.some((f) => f.className === 'fish-swim')) {
        swimW = Math.max(swimW, fr.width);
        // 헤엄치는 동안은 온몸이 물 위여야 한다
        for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
          if (alpha[(v * N + u) * 4 + 3] <= 40) continue;
          // 하류로 갈 때는 그림이 뒤집히므로(fish-move) 뒤집은 쪽도 같이 본다
          for (const uu of [u, N - 1 - u]) {
            body++;
            const x = (fr.x + (uu + 0.5) / N * fr.width - mr.x) / mr.width;
            const y = (fr.y + (v + 0.5) / N * fr.height - mr.y) / mr.height;
            if (!water(x, y)) dry++;
          }
        }
      } else {
        leapW = Math.max(leapW, fr.width);
      }
    }
    seek(0);

    /* 꼬리질의 방향이 한 박자에 몇 번 바뀌나 — 한 번 기우뚱하는 것과 꼬리를
       치는 것을 가르는 수다 */
    const sway = document.getAnimations().find((a) => a.animationName === 'fish-sway');
    const angles = [];
    for (let k = 0; k <= 48; k++) {
      sway.currentTime = sway.effect.getTiming().duration * k / 48;
      const m2 = new DOMMatrixReadOnly(getComputedStyle(bodyEl).transform);
      angles.push(Math.atan2(m2.b, m2.a));
    }
    sway.currentTime = 0;
    let turns = 0;
    for (let k = 2; k < angles.length; k++) {
      const d1 = Math.sign(angles[k] - angles[k - 1]);
      const d0 = Math.sign(angles[k - 1] - angles[k - 2]);
      if (d1 && d0 && d1 !== d0) turns++;
    }

    const hit = getComputedStyle(spot, '::after');
    return { blank, doubled, dry, body, outside, lift, liftPose, turns,
      swimW, leapW, sizeUp: leapW / (swimW || 1),
      travel: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
      boxH: spot.getBoundingClientRect().height,
      hit: [parseFloat(hit.width), parseFloat(hit.height)],
      sway: sway.effect.getTiming().duration,
      beat: (() => {
        const k = document.getAnimations().find((a) => a.animationName === 'folk-idle');
        return k && Math.round(+sway.startTime) === Math.round(+k.startTime);
      })() };
  });

  ok(how.blank === 0, '한 바퀴 내내 보인다 — 문이 사라지는 순간이 없다', `${how.blank}/100 조각이 빈칸`);
  ok(how.doubled === 0, '자세는 늘 한 장뿐이다 (두 장이 겹쳐 보이지 않는다)', String(how.doubled));
  ok(how.dry === 0, '헤엄치는 동안 늘 물 위다 (오가는 두 끝까지)', `${how.dry}/${how.body}점이 뭍`);
  /* 제자리에서 흔들기만 하면 「낚싯줄에 걸린 것」으로 보인다 — 헤엄은 이동이다 */
  /* **제 몸길이보다 멀리 간다**를 기준으로 삼는다. 「제자리에서 흔드는 것」과
     「헤엄쳐 다니는 것」을 가르는 선이 거기다 — 화면 크기에 따라 px은 달라져도
     제 몸을 기준으로 재면 뜻이 유지된다 */
  ok(how.travel > how.swimW, '물길을 오르내린다 (제자리에서 흔들지 않는다)',
    `${Math.round(how.travel)}px 이동 (몸길이 ${Math.round(how.swimW)}px)`);
  ok(how.lift > 4, '뛰어오른다 — 물낯 위로 솟는다', how.lift.toFixed(1) + 'px');
  ok(!how.liftPose.includes('fish-swim'), '꼭대기에서는 헤엄 자세가 아니다', how.liftPose);
  /* **헤엄칠 때는 몸을 줄인다.** 솟을 때만 제 크기다 — 뛰어오르는 것이 이 문에서
     유일하게 큰 사건이라서다(2026-09에 다원님이 「대롱대롱 걸려 있다」고 잡았다) */
  ok(how.sizeUp > 1.2, '솟을 때가 헤엄칠 때보다 크다', how.sizeUp.toFixed(2) + '배');
  /* 그림만 가고 판정이 남으면 누를 수가 없다 — 버튼이 물고기를 따라가야 한다 */
  ok(how.outside === 0, '물고기가 늘 제 판정 안에 있다 (버튼이 따라간다)', `${how.outside}조각이 밖`);
  ok(how.hit[0] >= 44 && how.hit[1] >= 44, `판정 영역이 터치 기준 44px 이상 (${how.hit[0]}x${how.hit[1]})`);
  ok(how.sway === 2400 && how.beat, '꼬리질은 마을과 같은 2.4초 한 박자다',
    `${how.sway}ms · 박자 ${how.beat}`);
  ok(how.turns >= 4, '한 박자에 꼬리를 네 번 이상 친다 (떠 있는 게 아니라 헤엄친다)',
    `${how.turns}번`);

  /* **손을 대면 멈춘다.** 헤엄쳐 다니는 것을 눌러야 하므로 이게 없으면 조준이 안 된다
     (쪽지와 같은 이유) */
  await p.hover('.fish-spot'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.fish-spot')).animationPlayState)
     === 'paused', '손을 대면 멈춘다 (움직이는 것을 눌러야 하므로)');
  await p.close();
}

/* ── 12. 세모집 마당의 확성기 ────────────────────────────
   집 테마송이 나오는 자리다. `speaker.song`이 있으면 진짜 버튼이라 눌리고,
   세모집 옆에 서 있으면서도 세모집 클릭을 가로채면 안 된다. */
if (head('마당의 확성기')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(700);

  ok(await p.locator('.horn-spot').count() === 1, '세모집 마당에 확성기가 하나 있다');

  const how = await p.evaluate(() => {
    const n = document.querySelector('.horn-spot');
    const a = document.getAnimations().find((x) => x.animationName === 'horn-idle');
    const folk = document.getAnimations().find((x) => x.animationName === 'folk-idle');
    return {
      live: n.classList.contains('horn-live'),
      pe: getComputedStyle(n).pointerEvents,
      dur: a && a.effect.getTiming().duration,
      beat: a && folk && Math.round(+a.startTime) === Math.round(+folk.startTime),
    };
  });
  ok(how.live && how.pe === 'auto', '노래가 있으니 진짜 문이다', JSON.stringify(how));
  ok(how.dur === 2400 && how.beat, '재생 전에는 마을과 같은 2.4초 한 박자에 물려 있다');

  // 한 박자에 **두 번** 내지른다 — 우편함(좌우 인사)·캐릭터(폴짝)와 겹치지 않는 걸음
  const shove = await p.evaluate(() => {
    const el = document.querySelector('.horn-fig');
    const a = document.getAnimations().find((x) => x.animationName === 'horn-idle');
    const at = (t) => { a.pause(); a.currentTime = t;
      return new DOMMatrix(getComputedStyle(el).transform).e; };
    return [0, 0.17, 0.28, 0.37, 0.6].map((f) => Math.round(at(2400 * f)));
  });
  ok(shove[0] === 0 && shove[1] > 1 && shove[2] === 0 && shove[3] > 1 && shove[4] === 0,
    `한 박자에 두 번 앞으로 내지른다 (${shove.join(' ')})`);

  // 확성기가 옆에 있어도 세모집은 눌려야 한다
  await p.click('.spot[data-district="house"]');
  await p.waitForSelector('#bookOverlay:not([hidden])', { timeout: 4000 });
  ok(true, '확성기가 세모집 클릭을 가로채지 않는다');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);

  // 누르면 재생되고 가사 팝업이 뜬다
  await p.click('.horn-spot');
  await p.waitForTimeout(700);
  const panel = await p.evaluate(() => ({
    title: document.querySelector('.panel-title')?.textContent || '',
    audioSrc: document.querySelector('.song-audio')?.getAttribute('src') || '',
    paused: document.querySelector('.song-audio')?.paused,
    sections: document.querySelectorAll('.song-section').length,
    lines: document.querySelectorAll('.song-line').length,
    playingClass: document.querySelector('.horn-spot').classList.contains('horn-playing'),
    expanded: document.querySelector('.horn-spot').getAttribute('aria-expanded'),
  }));
  ok(panel.title.includes('집이 어떻게 세모') && panel.audioSrc.includes('house-theme.mp3'),
    '누르면 노래 패널이 열린다', JSON.stringify(panel));
  ok(panel.paused === false, '누른 손 안에서 바로 재생된다');
  ok(panel.sections === 7 && panel.lines === 24, '가사가 절 단위로 전부 실렸다', JSON.stringify(panel));
  ok(panel.playingClass && panel.expanded === 'true', '재생 중에는 확성기가 더 크게 운다');

  // 재생 중에는 idle이 아니라 별도의 격한 걸음(horn-shout)으로 갈아탄다
  const shoutName = await p.evaluate(() => {
    const fig = document.querySelector('.horn-fig');
    return document.getAnimations().find((a) => a.effect && a.effect.target === fig)?.animationName;
  });
  ok(shoutName === 'horn-shout', `재생 중 걸음이 갈린다 (${shoutName})`);

  /* 깨진 적 있음: 확성기를 마당(지도 오른쪽 끝)으로 옮기자 패널이 오른쪽에 **17px**
     모자란다는 이유로 376px을 건너뛰어 왼쪽에 떨어졌고, 카페를 통째로 덮었다.
     모자란 양과 건너뛰는 거리가 비례하지 않는 게 문제였다 — 오른쪽 절반에 있는 것은
     오른쪽에 붙인다. 가운데 구역(회사·카페)이 가려지면 안 된다. */
  const hides = await p.evaluate(() => {
    const pr = document.getElementById('panel').getBoundingClientRect();
    const out = {};
    document.querySelectorAll('.spot').forEach((s) => {
      const r = s.getBoundingClientRect();
      const ox = Math.max(0, Math.min(r.right, pr.right) - Math.max(r.left, pr.left));
      const oy = Math.max(0, Math.min(r.bottom, pr.bottom) - Math.max(r.top, pr.top));
      out[s.dataset.district] = Math.round(ox * oy / (r.width * r.height) * 100);
    });
    return out;
  });
  ok(hides.cafe === 0 && hides.company === 0 && hides.school === 0,
    '노래 패널이 지도를 건너뛰어 가운데 구역을 덮지 않는다', JSON.stringify(hides));

  /* **패널이 확성기 자신을 덮으면 안 된다.** 소리를 내고 있는 물건이 반쯤 잘려
     보이고, 방금 누른 자리가 손 밑에서 사라져 다시 눌러 닫을 수도 없다.
     확성기를 마당 오른쪽으로 옮기면서 실제로 그렇게 됐다 (그전에도 3px 차이로
     겨우 비껴 있었을 뿐이다) — placePanel이 창 끝까지 밀고 그래도 모자라면
     패널을 조금 좁혀서 비켜 준다. */
  const onDoor = await p.evaluate(() => {
    const pr = document.getElementById('panel').getBoundingClientRect();
    const h = document.querySelector('.horn-spot').getBoundingClientRect();
    return { 겹침: Math.round(Math.max(0, h.right - pr.left)), 패널폭: Math.round(pr.width) };
  });
  ok(onDoor.겹침 === 0, '패널이 확성기 자신을 덮지 않는다', JSON.stringify(onDoor));
  ok(onDoor.패널폭 >= 280, '비켜 주느라 패널이 못 읽을 만큼 좁아지지 않는다',
    String(onDoor.패널폭));

  // 다시 누르면(토글) 닫히고 멈춘다
  await p.click('.horn-spot');
  await p.waitForTimeout(300);
  const closed = await p.evaluate(() => ({
    hidden: document.getElementById('panelWrap').hidden,
    paused: document.querySelector('.song-audio')?.paused,
    playingClass: document.querySelector('.horn-spot').classList.contains('horn-playing'),
  }));
  ok(closed.hidden && closed.paused && !closed.playingClass,
    '다시 누르면 닫히고 노래도 멈춘다', JSON.stringify(closed));

  // 노래를 들으며 다른 구역을 열어도 조용히 멈춘다
  await p.click('.horn-spot');
  await p.waitForTimeout(600);
  await p.click('.spot[data-district="library"]');
  await p.waitForTimeout(400);
  // 다른 패널을 열면 panel.textContent가 통째로 갈리므로 <audio>가 아예 없어진다 —
  // 없어졌다는 것 자체가 「멈췄다」는 가장 강한 증거다. stopSong()이 먼저 안 불렀다면
  // 이 요소가 사라지는 순간에도 어딘가에서 계속 소리가 났을 것이다.
  /* **표제를 손으로 적어 두지 않는다.** 은행이 도서관이 되던 날(2026-10-19)
     이 검사가 터졌다 — 깨진 것은 마을이 아니라 검사였다. 구역 이름은
     services.json이 들고 있으므로 거기서 가져와 견준다 */
  const switched = await p.evaluate(async () => {
    const d = await fetch('/services.json').then((r) => r.json());
    const lib = d.districts.find((x) => x.id === 'library');
    return {
      audioGone: !document.querySelector('.song-audio'),
      title: document.querySelector('.panel-title')?.textContent,
      want: `${lib.icon} ${lib.name}`,
    };
  });
  ok(switched.audioGone && switched.title === switched.want,
    '노래를 듣다 다른 구역을 눌러도 조용히 멈추고 그 구역이 열린다', JSON.stringify(switched));
  await p.close();
}

/* ── 14. 캐시가 어긋나도 지도가 깨지지 않는다 ─────────────
   깨진 적 있음: services.json만 예전 것이 캐시에 남은 채 새 app.js를 만났다.
   프레임 역할 이름이 CSS와 어긋나 세 장이 한꺼번에 뜨고, 그중 사라진 파일 하나가
   404가 나면서 **카페 앞에 브라우저의 물음표 상자가 그대로 섰다.** */
if (head('캐시 어긋남')) {
  const p = await desktop();

  // 데이터는 캐시를 반드시 다시 확인해야 한다 — 코드와 짝이 맞아야 하는 파일이다
  // 브라우저가 실제로 보내는 값은 `max-age=0`이다 (fetch의 cache: 'no-cache'가 그렇게 나간다).
  // 어느 쪽이든 「쓰기 전에 물어본다」는 뜻이고, 그게 없으면 예전 데이터가 조용히 쓰인다.
  const asked = [];
  p.on('request', async (r) => {
    if (/services\.json/.test(r.url())) asked.push((await r.allHeaders())['cache-control'] || '');
  });
  await town(p);
  await p.waitForTimeout(900);
  ok(asked.length === 1 && /no-cache|max-age=0/.test(asked[0]),
    'services.json은 캐시를 다시 확인하고 쓴다', JSON.stringify(asked));

  // 애니메이션이 안 붙어도 겹쳐 보이지 않는다 (기본값이 「첫 장만」이어야 한다)
  const stacked = await p.evaluate(() => {
    document.querySelectorAll('.crow-figure img')
      .forEach((i) => { i.style.animation = 'none'; });
    return [...document.querySelectorAll('.crow-figure img')]
      .map((i) => +getComputedStyle(i).opacity);
  });
  ok(stacked[0] === 1 && stacked.slice(1).every((o) => o === 0),
    '애니메이션이 없어도 프레임은 한 장만 보인다', JSON.stringify(stacked));
  await p.close();
}
if (want('캐시 어긋남')) {
  // 그림 하나가 사라져도 지도에 물음표를 그리지 않는다.
  // 일부러 끊는 것이라 이 페이지는 콘솔 오류 수집에서 뺀다 (watch를 안 건다)
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await p.route('**/assets/sprites/cut/crow-side.png', (r) => r.abort());
  await town(p);
  await p.waitForTimeout(900);
  const left = await p.evaluate(() =>
    [...document.querySelectorAll('.crow-figure img')].map((i) => i.className));
  ok(!left.includes('crow-rest') && left.length === 2,
    '못 불러온 스프라이트는 스스로 사라진다', JSON.stringify(left));
  await p.close();
}

/* ── 15. 제작자에게 한마디 ────────────────────────────────
   서버(worker.js) 쪽은 tests/worker.mjs가 따로 본다. 여기서는 **화면이 서버의
   대답을 정직하게 옮기는지**만 본다 — 특히 실패했을 때 성공한 척하지 않는지.
   조용히 고맙다고 하면 방문자는 남겼다고 믿고 나는 못 받는다.

   배치도 함께 지킨다. 푸터에 남는 것은 이름 옆의 👋 하나뿐이고, 적는 칸은 창
   안에 있다 — 나가는 길에 자리를 먹지 않는 것이 요점이라, 푸터에 폼이 다시
   펼쳐지면 여기서 잡힌다. */
if (head('제작자에게 한마디')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(500);

  const foot = await p.evaluate(() => ({
    hi: !!document.getElementById('sayHi'),
    // 푸터에 남는 것은 손짓 하나뿐 — 적는 칸은 창 안에 있어야 한다
    fieldsInFooter: document.querySelectorAll('.site-footer textarea, .site-footer input').length,
    winHidden: document.getElementById('sayModal').hidden,
  }));
  ok(foot.hi && foot.fieldsInFooter === 0, '푸터에는 👋 하나만 있다', JSON.stringify(foot));
  ok(foot.winHidden, '창은 처음부터 열려 있지 않다');

  await p.click('#sayHi');
  await p.waitForTimeout(300);
  const opened = await p.evaluate(() => ({
    shown: !document.getElementById('sayModal').hidden,
    // 창을 열면 곧장 적는 칸이다 — 거쳐야 할 버튼을 앞에 두지 않는다
    text: !!document.getElementById('sayText'),
    fields: [...document.querySelectorAll('#sayForm textarea, #sayForm input[type="text"]')]
      .filter((n) => n.id !== 'sayHp').map((n) => n.id).join(','),
    locked: getComputedStyle(document.body).overflow,
  }));
  ok(opened.shown && opened.text, '👋를 누르면 창이 열리고 곧장 적는 칸이다',
    JSON.stringify(opened));
  ok(opened.fields === 'sayText,sayName,sayReply', '한마디·이름·답장받을곳 세 칸이다',
    opened.fields);
  ok(opened.locked === 'hidden', '창이 열린 동안 뒤가 스크롤되지 않는다', opened.locked);

  /* **글자가 16px보다 작은 칸은 두지 않는다.** iOS 사파리는 그런 칸에 커서가
     들어가면 읽히도록 화면을 통째로 확대한다. 목록의 검색칸까지 함께 지킨다. */
  const small = await p.evaluate(() => [...document.querySelectorAll('input[type="text"], input[type="search"], textarea')]
    .filter((n) => parseFloat(getComputedStyle(n).fontSize) < 16)
    .map((n) => n.id + ':' + getComputedStyle(n).fontSize));
  ok(small.length === 0, '적는 칸의 글자가 16px 아래로 내려가지 않는다 (iOS 확대 방지)',
    small.join(', '));

  // 봇 칸은 사람 눈에 보이면 안 된다 (보이면 사람이 채우고 그 글은 버려진다)
  const hp = await p.evaluate(() => {
    const r = document.getElementById('sayHp').getBoundingClientRect();
    return r.right > 0 && r.left < innerWidth;
  });
  ok(!hp, '봇만 보는 칸은 화면 밖에 있다');

  // Esc로 닫히고, 닫으면 눌렀던 👋로 포커스가 돌아온다
  await p.keyboard.press('Escape');
  await p.waitForTimeout(250);
  const closed = await p.evaluate(() => ({
    hidden: document.getElementById('sayModal').hidden,
    focus: document.activeElement.id,
    unlocked: getComputedStyle(document.body).overflow,
  }));
  ok(closed.hidden && closed.focus === 'sayHi', 'Esc로 닫히고 👋로 돌아온다',
    JSON.stringify(closed));
  ok(closed.unlocked !== 'hidden', '닫으면 스크롤이 풀린다', closed.unlocked);

  await p.click('#sayHi');
  await p.waitForTimeout(250);

  // 빈 채로 누르면 서버까지 가지 않는다
  let calls = 0;
  await p.route('**/api/word', async (route) => { calls++; await route.abort(); });
  await p.click('#sayBtn');
  await p.waitForTimeout(250);
  ok(calls === 0 && /적어/.test(await p.textContent('#sayNote')),
    '빈 채로 누르면 보내지 않고 적어 달라고 한다', await p.textContent('#sayNote'));

  /* **실패를 성공처럼 보이게 하지 않는다.** KV가 아직 안 붙었을 때 서버가 내주는
     503을 그대로 흉내 내고, 화면이 그 말을 옮기는지 본다. */
  await p.unroute('**/api/word');
  await p.route('**/api/word', (route) => route.fulfill({
    status: 503, contentType: 'application/json',
    body: JSON.stringify({ ok: false, error: 'not_configured', message: '아직 받을 준비가 안 됐어요.' }),
  }));
  await p.fill('#sayText', '마을 잘 봤어요');
  await p.click('#sayBtn');
  await p.waitForTimeout(400);
  const failed = await p.evaluate(() => ({
    note: document.getElementById('sayNote').textContent,
    bad: document.getElementById('sayNote').classList.contains('say-bad'),
    kept: !!document.getElementById('sayForm'),
    typed: document.getElementById('sayText').value,
    btnBack: !document.getElementById('sayBtn').disabled,
  }));
  ok(/준비가 안 됐/.test(failed.note) && failed.bad,
    '못 받았으면 서버가 준 말을 그대로 띄운다', JSON.stringify(failed));
  ok(failed.kept && failed.typed === '마을 잘 봤어요' && failed.btnBack,
    '실패하면 적은 것과 버튼이 그대로 남는다', JSON.stringify(failed));

  // 다시 눌러 성공하면 폼을 치우고 고맙다고만 한다
  await p.unroute('**/api/word');
  let sent = null;
  await p.route('**/api/word', async (route) => {
    sent = JSON.parse(route.request().postData() || '{}');
    await route.fulfill({ status: 200, contentType: 'application/json',
                          body: JSON.stringify({ ok: true }) });
  });
  await p.fill('#sayName', '다원');
  await p.fill('#sayReply', 'a@b.c');
  await p.click('#sayBtn');
  await p.waitForTimeout(400);
  const done = await p.evaluate(() => ({
    good: document.getElementById('sayNote').classList.contains('say-good'),
    gone: document.getElementById('sayForm').hidden,
    stillOpen: !document.getElementById('sayModal').hidden,
  }));
  ok(sent && sent.text === '마을 잘 봤어요' && sent.name === '다원' && sent.reply === 'a@b.c',
    '적은 것이 그대로 서버로 간다', JSON.stringify(sent));
  ok(done.good && done.gone && done.stillOpen,
    '남기면 폼이 사라지고 고맙다는 말만 남는다', JSON.stringify(done));

  /* **다시 열면 또 남길 수 있어야 한다.** 남긴 직후와 다시 연 때는 다른 순간인데,
     예전에는 폼을 `remove()`로 뽑아 버려서 그 세션에서는 새로고침 전까지 두 번
     다시 남길 수 없었다 — 고맙다는 말만 있는 빈 창이 떴다(2026-09-01). */
  await p.click('#sayClose'); await p.waitForTimeout(250);
  await p.click('#sayHi'); await p.waitForTimeout(350);
  const again = await p.evaluate(() => ({
    form: !document.getElementById('sayForm').hidden,
    text: document.getElementById('sayText').value,
    name: document.getElementById('sayName').value,
    reply: document.getElementById('sayReply').value,
    btn: document.getElementById('sayBtn').disabled,
    note: document.getElementById('sayNote').textContent,
  }));
  ok(again.form && !again.btn, '다시 열면 폼이 돌아오고 보내기도 다시 눌린다',
    JSON.stringify(again));
  ok(again.text === '' && again.note === '', '적었던 글과 지난 인사말은 비어 있다');
  /* 같은 사람이 다시 남기는 것이 보통이다 — 매번 다시 적게 하면 그만큼 안 남긴다 */
  ok(again.name === '다원' && again.reply === 'a@b.c',
    '이름과 답장받을 곳은 남아 있다', JSON.stringify(again));

  /* 두 번째도 실제로 서버까지 간다 — 폼만 돌아오고 안 보내지면 더 나쁘다 */
  sent = null;
  await p.fill('#sayText', '두 번째 한마디');
  await p.click('#sayBtn'); await p.waitForTimeout(400);
  ok(sent && sent.text === '두 번째 한마디', '두 번째도 그대로 서버로 간다',
    JSON.stringify(sent));

  // 바깥을 눌러도 닫힌다 (목록 모달과 같은 규칙)
  await p.mouse.click(5, 5);
  await p.waitForTimeout(250);
  ok(await p.evaluate(() => document.getElementById('sayModal').hidden),
    '바깥을 누르면 닫힌다');

  /* 위에서 **일부러** 503을 흉내 냈으므로 브라우저가 "Failed to load resource"를
     콘솔에 한 줄 남긴다. 마지막의 「콘솔 오류 없음」은 그대로 엄격하게 두고,
     내가 만든 이 한 줄만 걷어낸다 — 여기서 안 걷으면 검사를 통째로 느슨하게
     만들어야 하고, 그러면 진짜 404가 섞여 들어와도 모른다. */
  for (let i = errors.length - 1; i >= 0; i--) {
    if (/api\/word/.test(errors[i]) || /status of 503/.test(errors[i])) errors.splice(i, 1);
  }
  await p.close();
}

/* ── 16. 방문 통계 ────────────────────────────────────────
   ga.js는 HOSTS에 적은 도메인에서만 켜진다. 이 가드가 풀리면 여기 검사들이
   매번 바깥 스크립트를 받으러 나가느라 `networkidle`에 기대는 다른 검사들이
   남의 서버 사정에 흔들리고, 내가 고치면서 여닫은 것이 통계에 섞인다.
   마을은 URL이 바뀌지 않으므로 무엇을 봤는지는 커스텀 이벤트로만 남는다 —
   그래서 세 페이지 전부에 붙어 있는지, 부르는 자리가 실제로 부르는지 본다.

   **여기 검사의 절반은 「한 번만 세는가」다.** 통계는 틀려도 화면에 아무 표시가
   안 난다 — 문 하나가 두 줄을 남겨도 몇 달 뒤 보고서에서 숫자가 커 보일 뿐이라,
   깨진 줄을 알아차릴 길이 검사밖에 없다. */
if (head('방문 통계')) {
  const p = await desktop();
  const sent = [];
  await town(p);
  await p.waitForTimeout(600);

  ok(await p.locator('script[src="/ga.js"]').count() === 1, '마을에 ga.js가 붙어 있다');
  ok(await p.evaluate(() => typeof window.dadaTrack) === 'function',
    'localhost에서도 자리는 있다 (부르는 쪽에 조건문을 두지 않는다)');
  ok(await p.evaluate(() => [...document.scripts]
       .some((s) => s.src.includes('googletagmanager'))) === false,
    'localhost에서는 GA를 부르지 않는다');
  ok(await p.evaluate(() => [...document.scripts]
       .some((s) => s.src.includes('cloudflareinsights'))) === false,
    'localhost에서는 Cloudflare 비콘도 부르지 않는다');
  // 측정 ID가 비면 통계가 통째로 멎는데 화면에는 아무 표시도 안 난다
  const gaSrc = await p.evaluate(() => fetch('/ga.js').then((r) => r.text()));
  ok(/var ID = 'G-[A-Z0-9]+'/.test(gaSrc), 'ga.js가 측정 ID를 들고 있다');

  // 부르는 자리가 실제로 부르는지 — 함수를 갈아 끼우고 눌러 본다
  await p.evaluate(() => { window.dadaTrack = (n, q) => window.__ga.push([n, q]); });
  await p.evaluate(() => { window.__ga = []; });
  await p.click('.spot[data-district="school"]'); await p.waitForTimeout(400);
  await p.click('#openList'); await p.waitForTimeout(300);
  await p.click('#closeList'); await p.waitForTimeout(200);
  await p.click('.mbox-spot'); await p.waitForTimeout(300);
  sent.push(...await p.evaluate(() => window.__ga));
  const names = sent.map(([n]) => n);
  ok(names.includes('district_open') && names.includes('list_open'),
    '구역·목록이 각자 신호를 보낸다', names.join(','));
  const dis = sent.find(([n]) => n === 'district_open');
  const nSchool = await p.evaluate(() => fetch('services.json').then((r) => r.json())
    .then((d) => d.items.filter((i) => i.district === 'school').length));
  ok(dis && dis[1].district === 'school' && dis[1].items === nSchool,
    '무엇을 열었는지가 함께 간다', `${JSON.stringify(dis)} / 학교 ${nSchool}개`);

  /* 우편함(안내서)은 **항목 하나를 여는 문**이다. 제 이름으로만 세면 안내서를
     본 것이 프로젝트 열람 수에서 빠진다 — 문마다 이름이 다르면 못 더한다 */
  const mb = sent.find(([n, q]) => n === 'item_click' && q.from === 'mailbox');
  ok(!!mb && mb[1].item === 'game-guide',
    '우편함도 item_click으로 센다 (from=mailbox)', JSON.stringify(mb));
  ok(names.filter((n) => n === 'mailbox_open').length === 0,
    '우편함 전용 이름은 더 안 쓴다 (한 동작이 두 줄을 남기지 않는다)');
  await p.close();
}

/* 프로젝트 열람은 **item_click 하나로 센다.** 여는 길이 넷인데(지도 문 · 목록 카드 ·
   바로 펼치는 책 · 투어) 어느 하나라도 다른 이름을 쓰면 「몇 개를 봤나」를 물을 수가
   없고, 두 줄을 남기면 봤다고 한 수가 부풀려진다. 길마다 **딱 한 줄**인지 본다. */
if (want('방문 통계')) {
  const p = await desktop();
  await town(p);
  const grab = () => p.evaluate(() => {
    const g = window.__ga; window.__ga = []; return g;
  });
  await p.evaluate(() => { window.__ga = []; window.dadaTrack = (n, q) => window.__ga.push([n, q]); });

  // ① 바로 책을 펼치는 구역 문(박물관) — 카드를 거치지 않는 길
  await p.click('.spot[data-district="museum"]'); await p.waitForTimeout(500);
  let g = await grab();
  let clicks = g.filter(([n]) => n === 'item_click');
  ok(clicks.length === 1 && clicks[0][1].item === 'art-portfolio' && clicks[0][1].from === 'map',
    '바로 펼치는 책도 열람 한 줄을 남긴다', JSON.stringify(g));
  ok(g.some(([n]) => n === 'book_open'),
    'book_open은 그 다음 칸이다 (열람과 더하지 않는다)', g.map(([n]) => n).join(','));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await grab();

  // ② 목록 카드 — 새 탭으로 나가는 항목이라 눌러도 이 페이지는 남는다
  await p.click('#openList'); await p.waitForTimeout(400);
  await p.evaluate(() => {
    const a = document.querySelector('#modal .card[href]');
    a.removeAttribute('href');          // 진짜로 새 탭을 열 것까지는 없다
    a.click();
  });
  await p.waitForTimeout(300);
  g = await grab();
  clicks = g.filter(([n]) => n === 'item_click');
  ok(clicks.length === 1 && clicks[0][1].from === 'list',
    '목록 카드도 열람 한 줄이다 (어디서 왔는지는 from이 말한다)', JSON.stringify(g));

  /* ③ 첨부파일을 든 항목은 card()가 상자를 돌려준다. 투어가 그것을 못 열면
        tour_open만 남고 item_click이 안 남아 통계에 구멍이 난다 */
  const withFile = await p.evaluate(() => fetch('services.json').then((r) => r.json())
    .then((d) => (d.items.find((i) => i.file) || {}).id || ''));
  ok(!!withFile, '첨부파일을 든 항목이 있다 (아래 검사의 전제)', withFile);
  await p.evaluate((id) => { window.__ga = []; window.dadaTown.open(id, 'tour'); }, withFile);
  await p.waitForTimeout(300);
  g = await grab();
  clicks = g.filter(([n]) => n === 'item_click');
  ok(clicks.length === 1 && clicks[0][1].item === withFile && clicks[0][1].from === 'tour',
    '첨부파일을 든 항목도 투어가 열고 한 줄을 남긴다', JSON.stringify(g));

  /* ④ 클립(첨부파일)은 프로젝트를 연 것이 아니다 — id에 `-file`이 붙어
        열람 수와 갈린다. 붙여 두지 않으면 문서 열람이 프로젝트 열람으로 샌다 */
  await p.evaluate(() => { window.__ga = []; });
  await p.evaluate(() => {
    const f = document.querySelector('#modal .card-file');
    f.removeAttribute('href');
    f.click();
  });
  await p.waitForTimeout(200);
  g = await grab();
  ok(g.length === 1 && g[0][1].from === 'card-file' && /-file$/.test(g[0][1].item),
    '클립은 프로젝트 열람과 갈리는 id로 간다', JSON.stringify(g));

  // 검색칸에 남의 연락처가 들어와도 글자는 안 나간다
  await p.fill('#search', 'someone@example.com');
  await p.waitForTimeout(1500);
  g = await grab();
  const se = g.find(([n]) => n === 'list_search');
  ok(!!se && se[1].search_term === '(가려둠)',
    '검색어가 메일 주소면 가린 채로 센다', JSON.stringify(se));
  await p.fill('#search', '지도');
  await p.waitForTimeout(1500);
  g = await grab();
  const se2 = g.find(([n]) => n === 'list_search');
  ok(!!se2 && se2[1].search_term === '지도',
    '보통 검색어는 그대로 간다 (셀 수 없게 만들지 않는다)', JSON.stringify(se2));
  await p.close();
}

/* 나가는 길 — **표지판 하나에 한 줄**, 배웅에서 고른 것은 `bye_choice` 하나.
   예전에는 표지판이 `sign_click`과 `bye_open` 둘을 남겼고, 배웅에서 고른 것이
   `intro_choice`(첫 안내에서 고른 것)에까지 섞여 들어갔다. */
if (want('방문 통계')) {
  const p = await desktop();
  await town(p);
  await p.evaluate(() => { window.__ga = []; window.dadaTrack = (n, q) => window.__ga.push([n, q]); });
  await p.click('.sign-spot'); await p.waitForTimeout(2600);
  let g = await p.evaluate(() => window.__ga);
  ok(g.filter(([n]) => n === 'bye_open').length === 1,
    '표지판은 배웅 한 줄만 남긴다', g.map(([n]) => n).join(','));
  ok(g.filter(([n]) => n === 'sign_click').length === 0,
    '표지판 자체를 따로 세지 않는다 (같은 동작이다)');

  // 마지막 줄까지 넘긴 뒤 「그냥 둘러볼게요」를 고른다
  await p.evaluate(() => { window.__ga = []; });
  for (let i = 0; i < 6; i++) {
    const next = await p.$('.onb-act .onb-btn.go');
    const skip = await p.$('.onb-skip');
    if (skip) { await skip.click(); break; }
    if (!next) break;
    await next.click(); await p.waitForTimeout(250);
  }
  await p.waitForTimeout(600);
  g = await p.evaluate(() => window.__ga);
  const chose = g.filter(([n]) => n === 'bye_choice');
  ok(chose.length === 1 && chose[0][1].choice === 'none',
    '배웅에서 고른 것은 한 줄이다', JSON.stringify(g));
  ok(g.filter(([n]) => n === 'intro_choice').length === 0,
    '나가는 길이 첫 안내의 선택에 섞이지 않는다', JSON.stringify(g));
  await p.close();
}

/* 내 방문을 가르는 표(`?dada=dev`)와 `?gadebug`. **이 장치가 조용히 실패하는
   방식은 하나뿐이다** — 켠 줄 알았는데 안 켜져 있는 것. 그래서 켜지는지,
   다음에 평범하게 열어도 남아 있는지, 끌 수 있는지를 본다. */
if (want('방문 통계')) {
  const p = await desktop();
  const flag = () => p.evaluate(() => window.dadaGA);
  await town(p);
  ok((await flag()).internal === false, '보통 방문에는 표가 없다');

  await town(p, BASE + '/?dada=dev');
  ok((await flag()).internal === true, '?dada=dev가 표를 남긴다');
  await town(p);
  ok((await flag()).internal === true, '다음에 평범하게 열어도 표가 남아 있다');

  await town(p, BASE + '/?gadebug');
  const d = await flag();
  ok(d.debug === true && d.internal === true,
    '?gadebug로 들어온 방문은 내 방문으로 친다 (리허설이 성과에 얹히지 않게)',
    JSON.stringify(d));

  await town(p, BASE + '/?dada=off');
  ok((await flag()).internal === false, '?dada=off가 표를 걷는다');
  await town(p);
  ok((await flag()).internal === false, '걷은 뒤에는 되살아나지 않는다');
  await p.close();
}

if (want('방문 통계')) {
  const p = await desktop();
  await p.goto(BASE + '/game/', { waitUntil: 'networkidle' });
  ok(await p.locator('script[src="/ga.js"]').count() === 1, '안내서에도 ga.js가 붙어 있다');
  await p.evaluate(() => { window.__ga = []; window.dadaTrack = (n, q) => window.__ga.push([n, q]); });
  await p.click('.chip[data-chapter="ch3"]'); await p.waitForTimeout(400);
  const g = await p.evaluate(() => window.__ga);
  ok(g.some(([n, q]) => n === 'guide_chapter' && q.chapter === 'ch3'),
    '안내서는 어느 챕터를 골랐는지 보낸다', JSON.stringify(g));
  await p.goto(BASE + '/list.html', { waitUntil: 'domcontentloaded' });
  ok(await p.locator('script[src="/ga.js"]').count() === 1,
    '/list.html에도 붙어 있다 (build_list.py 템플릿)');
  await p.close();
}

/* ── PlayGrown 케이스 스터디 ──────────────────────────────
   절마다 형식이 다른 문서라 깨지는 방식도 절마다 다르다. 여기 있는 것은
   전부 짓는 동안 실제로 한 번씩 겪은 것들이다.

   **이 페이지에서는 locator로 누르거나 굴리지 않는다.** 절이 스크롤로 굴러가는
   애니메이션을 달고 있어서, playwright가 「요소가 멈출 때까지」 기다리면 영영
   안 멈춘다 — 굴릴 때마다 조금씩 움직이기 때문이다. 실제로 프로세스가 안 끝났다.
   그래서 누르는 것은 evaluate 안에서 element.click()으로 한다. */
const CASE = '/case/playgrown.html';
if (head('케이스 스터디 — 뼈대')) {
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  ok(await p.locator('main.case section.room').count() === 8, '절이 여덟 있다');
  ok(await p.locator('.room .room-title').count() === 8,
    '절마다 표제가 같은 자리에 있다');
  /* 점은 표제를 가리키고 지켜보는 것은 절이다. 앵커가 없는 곳을 가리키면
     눌러도 아무 데도 안 가는데, 화면에는 티가 안 난다 */
  const dots = await p.$$eval('.case-dots a', (as) => as.map((a) => a.hash.slice(1)));
  ok(dots.length === 9, '목차가 아홉이다 (표지 + 절 여덟)', String(dots.length));
  const lost = await p.evaluate((ids) => ids.filter((i) => !document.getElementById(i)), dots);
  ok(lost.length === 0, '점이 가리키는 표제가 전부 실제로 있다', lost.join(', '));

  /* 받은 그대로 건 보드 셋(칼럼 · 포지셔닝 · 브랜드). 오려 붙이던 것을 걷었다 */
  ok(await p.locator('.board img').count() === 3, '보드 셋이 통째로 걸려 있다');
  /* **글이 그림 안으로 들어갔으므로 alt가 유일한 통로다.** 한 줄짜리 이름표만
     붙여 두면 눈으로 안 보는 사람에게는 그 절이 통째로 없는 것이 된다 */
  const alts = await p.$$eval('.board img', (is) => is.map((i) => i.alt.length));
  ok(alts.every((n) => n > 120), 'alt에 내용이 옮겨 적혀 있다', alts.join(', '));

  /* **그림이 실제로 뜨는지는 눈으로 못 본다.** 경로 하나만 틀려도 자리는 그대로
     남고 그림만 안 오는데, 스크린샷에서는 그것이 「원래 흰 칸」과 구별되지 않는다 */
  await p.evaluate(() => {
    document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; });
  });
  await p.waitForTimeout(900);
  const dead = await p.evaluate(() => [...document.images]
    .filter((i) => i.getAttribute('src') && !i.naturalWidth)
    .map((i) => i.getAttribute('src')));
  ok(dead.length === 0, '그림이 전부 실제로 뜬다', dead.join(', '));

  /* 「눌러서 크게」는 걷었다 — 두 손가락으로 벌리면 그만이라 같은 일을 하는
     단추가 하나 더 있을 이유가 없었다. 다시 들어오지 않게 여기서 막아 둔다 */
  ok(await p.locator('dialog.lightbox, .zoom-link').count() === 0,
    '「눌러서 크게」는 없다 (두 손가락으로 벌린다)');
  ok(await p.evaluate(() => [...document.querySelectorAll('.board img')]
    .every((i) => !i.closest('a'))), '보드 그림은 링크로 감싸지 않는다');
  await p.close();
}

/* **한 번 사고가 난 자리라 시험으로 못 박는다.** 2026-08-22에 표지를 정리하면서
   사실 표를 걷었는데 「파일럿 1회」가 같이 지워졌다. 그러면 읽는 사람은 여덟째
   화면에서 「파일럿」이 나올 때까지 **계속 운영한 가게인 줄 알고** 읽고, 마지막 절의
   「접었다」가 실패담이 된다. 문서 전체의 뜻이 뒤집히는데 화면에는 티가 안 난다.

   역할도 같다 — 이 사이트는 링크드인을 대신하므로 「이 사람이 무엇을 하는 사람인가」가
   없으면 잘 만든 룩북이지 케이스 스터디가 아니다. 둘 다 지우기 쉬운 한 줄이라
   여기서 지킨다. */
if (head('케이스 스터디 — 표지가 말하는 것')) {
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });

  const cover = (await p.locator('.vw-cover').innerText()).replace(/\s+/g, ' ');
  ok(/파일럿/.test(cover), '표지에 「파일럿」이 있다 — 상시 운영이 아니었다', cover);
  ok(/1회/.test(cover), '표지에 「1회」가 있다 — 하루였다', cover);
  ok(/2025\.07\.18/.test(cover), '표지에 연 날짜가 있다', cover);

  const role = await p.locator('.case-role').innerText();
  for (const job of ['기획', '브랜딩', '공간', '마케팅', '현장 운영'])
    ok(role.includes(job), `표지의 맡은 일에 「${job}」이 있다`, role);

  /* 접은 이유. PLAN.md §5가 이 문서에서 가장 값나가는 자리로 꼽은 두세 문장이고,
     이것이 없으면 「왜 지금은 안 하지?」를 독자가 가장 나쁜 쪽으로 짐작한다 */
  const pilot = (await p.locator('.room--dim2').innerText()).replace(/\s+/g, ' ');
  ok(/체험 동선/.test(pilot), '파일럿 절에 접은 이유가 적혀 있다', pilot);
  ok(/확장하지 않/.test(pilot), '그래서 무엇을 정했는지까지 적혀 있다', pilot);
  await p.close();
}

if (head('케이스 스터디 — 넘기는 화면')) {
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  ok(await p.locator('body.viewer').count() === 1, 'JS가 켜지면 넘기는 화면이 된다');
  ok(await p.locator('.vw-panel').count() === 9, '화면이 아홉이다 (표지 + 절 여덟)');
  ok(await p.locator('.vw-pager button').count() === 9, '점도 아홉이다');

  const go = (n) => p.evaluate((i) => {
    document.querySelectorAll('.vw-pager button')[i].click();
  }, n).then(() => p.waitForTimeout(600));

  await go(4);
  ok(await p.evaluate(() => location.hash) === '#r-brand',
    '넘기면 주소에 어느 화면인지가 남는다', await p.evaluate(() => location.hash));
  ok((await p.textContent('.vw-live')).includes('9개 화면 중 5'),
    '몇 번째 화면인지 스크린리더에 알린다', await p.textContent('.vw-live'));
  /* **지금 화면 말고는 훑기에서 빠져 있어야 한다.** 안 그러면 탭을 누를 때마다
     화면 밖 링크로 초점이 날아가 화면이 제멋대로 옆으로 밀린다 */
  ok(await p.evaluate(() => [...document.querySelectorAll('.vw-panel')].filter((x) => !x.inert).length) === 1,
    '지금 화면 말고는 훑기에서 빠져 있다');

  await p.goBack(); await p.waitForTimeout(600);
  ok((await p.textContent('.vw-count')).startsWith('1 /'),
    '뒤로 가기가 마을이 아니라 앞 화면으로 온다', await p.textContent('.vw-count'));

  /* 화면보다 긴 절을 가운데 두면 위쪽이 굴려도 안 닿는 데로 밀려난다.
     브랜드 보드가 그래서 표제가 통째로 사라진 적이 있다 */
  await go(4);
  const top = await p.evaluate(() => Math.round(
    document.querySelectorAll('.vw-panel')[4].querySelector('.room-no').getBoundingClientRect().top));
  ok(top > 0 && top < 200, '넘치는 화면은 위에서 시작한다', `top=${top}`);
  await p.close();
}

if (head('케이스 스터디 — 일력')) {
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  ok(await p.locator('.days .day').count() === 18, '낱장이 열여덟 장이다');
  /* **여섯 칸 세 줄로 못 박았다.** 폭에 따라 칸 수가 늘고 줄던 때는 폰에서
     아홉 줄로 늘어져 한 화면에 안 들어왔다 */
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.days'))
    .gridTemplateColumns.split(' ').length) === 6, '여섯 칸이다');
  /* 열일곱 장은 준비고 마지막 한 장이 그날이다. 이 표시가 빠지면 일력이
     그냥 할 일 목록이 된다 */
  ok(await p.locator('.days .day:last-child.day--pilot').count() === 1,
    '마지막 장만 파일럿으로 표시된다');
  const dates = await p.$$eval('.days time', (ts) => ts.map((t) => t.dateTime));
  ok(dates[0] === '2025-07-01' && dates[17] === '2025-07-18' && dates.length === 18,
    '7월 1일부터 18일까지 하루도 안 빠진다', `${dates[0]} … ${dates[dates.length - 1]}`);
  await p.close();
}

if (head('케이스 스터디 — 영상')) {
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  /* **누르기 전에는 유튜브에 아무것도 요청하지 않는다.** 썸네일을 깔면 페이지를
     열기만 해도 그쪽에 요청이 나간다 (§4 「영상을 넣을 때 지킬 것」) */
  ok(await p.locator('iframe').count() === 0, '누르기 전에는 유튜브 틀이 없다');
  ok(await p.evaluate(() => ![...document.querySelectorAll('[src], [href]')]
    .some((e) => /ytimg|youtube\.com\/embed/.test(e.getAttribute('src') || ''))),
    '누르기 전에는 유튜브 썸네일도 안 받아온다');
  ok(await p.locator('.film-card').count() === 2, '재생 카드가 둘이다 (홍보 · 파일럿)');

  /* **재생 카드가 있는 화면으로 먼저 간다.** 다른 화면의 카드는 `inert`라
     초점도 안 가고 눌러도 그 화면에서 일어난 일이 아니다 — 실제 사용자도
     보이는 화면의 카드만 누른다 */
  await p.evaluate(() => document.querySelectorAll('.vw-pager button')[5].click());
  await p.waitForTimeout(600);
  const src = await p.evaluate(() => {
    document.querySelector('.vw-panel:not([inert]) .film-card').click();   // locator로 누르면 안 된다
    const f = document.querySelector('iframe.film-frame');
    return f && f.src;
  });
  ok(!!src && src.includes('youtube-nocookie.com/embed/'),
    '누르면 그때 youtube-nocookie로 바꿔 끼운다', String(src));
  /* 누르던 것이 사라지면 초점이 문서 맨 위로 떨어진다 — 키보드로 누른 사람이
     탭 순서를 처음부터 다시 탄다 */
  ok(await p.evaluate(() => document.activeElement?.classList.contains('film-frame')),
    '틀을 끼우면 초점도 거기로 간다');

  /* **떠난 화면의 영상은 걷는다.** 안 걷으면 넘어간 뒤에도 소리가 나는데
     그 화면은 inert라 멈출 단추에 손이 닿지 않는다 */
  await p.evaluate(() => document.querySelectorAll('.vw-pager button')[0].click());
  await p.waitForTimeout(600);
  ok(await p.locator('iframe.film-frame').count() === 0, '화면을 떠나면 영상이 걷힌다');
  ok(await p.locator('.film-card[data-yt]').count() === 2, '카드가 도로 서 있다');
  await p.close();
}

if (head('케이스 스터디 — 읽던 자리')) {
  /* 창 크기가 바뀌었다고 읽던 자리가 맨 위로 튀면 안 된다 — 긴 화면(일력·브랜드)
     에서는 읽던 데를 잃는다는 뜻이다 */
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  await p.evaluate(() => document.querySelectorAll('.vw-pager button')[4].click());
  await p.waitForTimeout(600);
  const moved = await p.evaluate(() => {
    const el = document.querySelectorAll('.vw-panel')[4];
    el.scrollTop = 60;
    return el.scrollTop;
  });
  await p.setViewportSize({ width: 1180, height: 820 });
  await p.waitForTimeout(500);
  const kept = await p.evaluate(() => document.querySelectorAll('.vw-panel')[4].scrollTop);
  ok(moved > 0 && kept === moved, '창 크기가 바뀌어도 읽던 자리가 그대로다', `${moved} → ${kept}`);
  await p.close();
}

if (head('케이스 스터디 — 조감도')) {
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  const pins = await p.$$eval('.plan-pin', (els) => els.map((e) => ({
    x: parseFloat(e.style.getPropertyValue('--x')),
    y: parseFloat(e.style.getPropertyValue('--y')),
  })));
  ok(pins.length === 5 && pins.length === await p.locator('.zones li').count(),
    '핀과 존 목록의 개수가 같다', `핀 ${pins.length}`);
  /* 좌표는 눈대중이 아니라 원본에서 잰다. 한 번은 눈금을 그림이 아니라 창에
     맞춰 얹는 바람에 세로가 1.27배 어긋나 조감도 아래쪽이 잘려 나갔다 */
  const out = pins.filter((q) => !(q.x > 2 && q.x < 98 && q.y > 2 && q.y < 98));
  ok(out.length === 0, '핀이 조감도 밖으로 안 나간다', JSON.stringify(out));

  /* 지도 위 핀은 눈으로 보여주는 것뿐이라 스크린리더에서 감춰야 한다.
     진짜 내용은 <ol>에 있다 — 크롤러도 스크린리더도 SVG나 핀은 못 읽는다 */
  ok(await p.locator('.plan-pin[aria-hidden="true"]').count() === 5,
    '핀은 스크린리더에서 감춰져 있다');
  await p.close();
}

if (head('케이스 스터디 — 폰')) {
  const p = await phone();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  /* 390px에서는 조감도 이름표가 안 읽힌다. 이름은 바로 아래 목록에 그대로 있으므로
     지도 위에는 번호만 남긴다 (§6이 겪은 문제를 여기서도 겪는다) */
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.plan-pin span')).display === 'none'),
    '폰에서는 지도 위 이름표를 떼고 번호만 남긴다');
  /* 받은 그대로 건 보드 셋은 **화면 안에 담겨야 한다.** 넘기는 화면이라 그림이
     화면보다 크면 절마다 굴려야 해서 넘기는 맛이 사라진다 */
  const over = await p.evaluate(() => [...document.querySelectorAll('.board img')]
    .filter((i) => i.getBoundingClientRect().height > innerHeight).length);
  ok(over === 0, '보드가 화면 밖으로 안 넘친다', `넘친 것 ${over}`);
  await p.close();
}

if (head('케이스 스터디 — 노트는 정적')) {
  /* 앞의 일곱 절이 잔뜩 차려진 뒤 **마지막에 꾸밈이 전부 사라지는 대비**가
     이 절의 정서다. 연출로 만들 것을 구조로 만들었으므로, 등장 연출이 걸리는
     .stage를 이 절에는 두지 않는다 — 나중에 무심코 감싸면 그 대비가 사라진다 */
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  ok(await p.locator('.room--last .stage').count() === 0,
    '노트 절에는 등장 연출이 안 걸린다');
  ok(await p.evaluate(() => {
    const f = getComputedStyle(document.querySelector('.note')).fontFamily;
    return /mono/i.test(f);
  }), '노트는 고정폭이다');
  /* 영화 끝나고 나오는 그 한 줄. 교훈에 붙어 버리면 넷째 교훈으로 읽힌다 */
  ok((await p.textContent('.sting')).includes('다시 돌아온다'),
    '마지막에 쿠키 문구가 있다');
  ok(await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.sting')).marginTop) >= 40),
    '쿠키 문구는 교훈에서 멀찍이 떨어져 있다');
  await p.close();
}

if (head('케이스 스터디 — 마지막에서 나간다')) {
  /* **끝에 닿았는데 아무 일도 안 일어나면 「여기서 뭘 해야 하나」가 남는다.**
     한 번 더 미는 동작이 문서를 닫고 마을로 데려간다 */
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  await p.evaluate(() => document.querySelectorAll('.vw-pager button')[8].click());
  await p.waitForTimeout(600);
  ok((await p.textContent('.vw-count')).startsWith('9 /'), '마지막 화면이다');
  ok(!await p.evaluate(() => document.querySelector('.vw-arrow--next').disabled),
    '마지막에서도 오른쪽 단추는 살아 있다');
  ok(await p.evaluate(() => document.querySelector('.vw-arrow--next').classList.contains('vw-arrow--out')),
    '「다음」이 아니라 「나가기」로 보인다');
  /* **이동을 evaluate 안에서 일으키면 그 실행 맥락이 사라지면서 깨질 수 있다.**
     기다리는 쪽을 먼저 걸어 두고 누른다 (CLAUDE.md가 경고한 그 흔들림) */
  await p.waitForTimeout(500);   // 마지막 화면에 잠깐 머물러야 문이 열린다
  await Promise.all([
    p.waitForURL((u) => new URL(u).pathname === '/', { timeout: 8000 }),
    p.evaluate(() => document.querySelector('.vw-arrow--next').click()).catch(() => {}),
  ]);
  ok(new URL(p.url()).pathname === '/', '한 번 더 넘기면 마을로 돌아간다', p.url());
  await p.close();
}

if (head('케이스 스터디 — 실수로 안 나가진다')) {
  /* 마지막을 지나치는 것은 문 밖으로 나가는 일이라 실수로 되면 안 된다 */
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  /* **누르고 있는 것은 한 장으로 친다.** 자동 반복을 그대로 받았더니 1초도 안 되어
     아홉 장을 지나 마을까지 나갔다 */
  await p.evaluate(() => {
    for (let n = 0; n < 14; n++) {
      dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: n > 0 }));
    }
  });
  await p.waitForTimeout(500);
  ok(new URL(p.url()).pathname === CASE, '화살표를 눌러도 문서 밖으로 안 나간다', p.url());
  ok((await p.textContent('.vw-count')).startsWith('2 /'),
    '자동 반복은 한 장으로 친다', await p.textContent('.vw-count'));

  /* 마지막에 닿자마자 미는 것도 안 통한다 — 잠깐 머물러야 문이 열린다 */
  await p.evaluate(() => document.querySelectorAll('.vw-pager button')[8].click());
  await p.evaluate(() => document.querySelector('.vw-arrow--next').click());
  await p.waitForTimeout(400);
  ok(new URL(p.url()).pathname === CASE,
    '마지막에 닿자마자 밀면 안 나간다', p.url());

  /* 첫 화면의 왼쪽도 같은 문이라 같은 빗장이 걸려 있어야 한다 */
  await p.evaluate(() => document.querySelectorAll('.vw-pager button')[0].click());
  await p.evaluate(() => document.querySelector('.vw-arrow--prev').click());
  await p.waitForTimeout(400);
  ok(new URL(p.url()).pathname === CASE,
    '첫 화면에 닿자마자 밀어도 안 나간다', p.url());
  await p.close();
}

/* **아홉 장은 양쪽으로 열린 복도다** (2026-08-24). 마지막에서 한 번 더 밀면
   마을로 나가는 것은 처음부터 그랬는데, 첫 화면의 왼쪽만 흐리게 죽어 있어서
   되돌아 나가려면 왼쪽 위 고리를 따로 찾아야 했다. 이제 어느 끝으로 밀어도 나온다.

   손가락 방향이 헷갈리기 쉬워 여기 적어 둔다 — **첫 화면에서 나가는 것은
   「오른쪽으로 끄는」 동작**이다(화면이 오른쪽으로 밀리며 왼쪽 것이 나오는 방향).
   화살표로는 왼쪽(←), 키보드로는 ArrowLeft다. */
if (head('케이스 스터디 — 양 끝이 다 문이다')) {
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'networkidle' });
  await p.waitForTimeout(600);

  const look = () => p.evaluate(() => {
    const a = document.querySelector('.vw-arrow--prev');
    const z = document.querySelector('.vw-arrow--next');
    return { at: document.querySelector('.vw-count').textContent.trim(),
      prev: { off: a.disabled, out: a.classList.contains('vw-arrow--out'),
              label: a.getAttribute('aria-label') },
      next: { off: z.disabled, out: z.classList.contains('vw-arrow--out'),
              label: z.getAttribute('aria-label') } };
  });

  let s = await look();
  ok(!s.prev.off && s.prev.out && s.prev.label === '문서를 닫고 마을로',
    '첫 화면의 왼쪽은 살아 있고 밖으로 난 문으로 보인다', JSON.stringify(s.prev));
  ok(!s.next.out && s.next.label === '다음 화면',
    '같은 화면에서 오른쪽은 평범한 다음 화면이다', JSON.stringify(s.next));

  /* 가운데 화면에서는 양쪽 다 평범해야 한다 — 아무 데서나 나가지면 그것대로 사고다 */
  await p.evaluate(() => document.querySelectorAll('.vw-pager button')[4].click());
  await p.waitForTimeout(300);
  s = await look();
  ok(!s.prev.out && !s.next.out && s.prev.label === '이전 화면',
    '가운데 화면에서는 양쪽 다 그냥 화살표다', JSON.stringify(s));

  /* 잠깐 머문 뒤 왼쪽으로 밀면 마을로 나간다 */
  await p.evaluate(() => document.querySelectorAll('.vw-pager button')[0].click());
  await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('.vw-arrow--prev').click());
  await p.waitForTimeout(600);
  ok(new URL(p.url()).pathname === '/', '첫 화면에서 왼쪽으로 밀면 마을로 나간다', p.url());
  await p.close();
}

if (head('케이스 스터디 — JS 없이')) {
  /* 이 문서를 뷰어가 아니라 스크롤 페이지로 정한 이유가 「검색엔진과 스크린리더가
     읽는다」였다. JS를 끈 채로도 본문이 다 있어야 그 이유가 지켜진다 */
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(BASE + CASE, { waitUntil: 'domcontentloaded' });
  const text = await p.locator('main.case').innerText();
  /* **절마다 그 절에만 있는 말로 고른다.** 「파일럿」처럼 표지에도 있는 낱말을
     쓰면 절 하나가 통째로 빠져도 시험이 통과한다 */
  const marks = ['어른이 놀 곳이', '비어 있던 가운데', '18일의 기록', 'Playgrown의 모습',
    '인스타 홍보 영상', '아트존', '체험 동선', '행정가'];
  const missing = marks.filter((t) => !text.includes(t));
  ok(missing.length === 0, 'JS 없이도 여덟 절의 본문이 읽힌다', missing.join(', '));
  ok(await p.locator('.film-card[href*="youtube"]').count() === 2,
    'JS 없으면 재생 카드는 그냥 유튜브로 가는 링크다');
  /* **넘기는 쪽을 골랐어도 못 넘기는 상황에서 통째로 안 읽히면 안 된다.**
     `.viewer`를 붙이는 것은 JS라, JS가 없으면 아홉 화면이 위에서 아래로
     이어진 한 장으로 남는다 */
  ok(await p.locator('body.viewer').count() === 0, 'JS 없으면 넘기는 화면이 안 켜진다');
  ok(await p.locator('.vw-pager').count() === 0, 'JS 없으면 넘기는 단추도 없다');
  ok(await p.locator('.board img').count() === 3, 'JS 없이도 보드 셋이 다 보인다');
  await ctx.close();
}

if (head('케이스 스터디 — 문 셋이 같이 열린다')) {
  /* **셋은 늘 같이 간다** — noindex · sitemap 등록 · 마을의 문. 짓는 동안에는 셋 다
     닫혀 있었고(2026-08-21에 셋 다 열었다), 다시 닫을 일이 생겨도 셋이 같이 닫혀야
     한다. 하나만 어긋나면 반쪽짜리가 검색에 남거나, 마을에 없는 곳을 가리키는 문이
     생긴다. 어느 쪽으로 가든 어긋나는 것만 잡는다 */
  const p = await desktop();
  await p.goto(BASE + CASE, { waitUntil: 'domcontentloaded' });
  const hidden = await p.locator('meta[name="robots"][content~="noindex"]').count() === 1;
  const map = await p.evaluate((u) => fetch(u).then((r) => r.text()), BASE + '/sitemap.xml');
  const listed = map.includes('/case/playgrown.html');
  ok(hidden !== listed, 'noindex와 sitemap 등록이 서로 어긋나지 않는다',
    `noindex=${hidden} sitemap=${listed}`);
  ok(!hidden, '지금은 열려 있다 (색인된다)');
  const svc = await p.evaluate((u) => fetch(u).then((r) => r.json()), BASE + '/services.json');
  const door = JSON.stringify(svc).includes('/case/playgrown.html');
  ok(hidden !== door, '마을의 문도 같이 열리고 같이 닫힌다',
    `noindex=${hidden} services=${door}`);
  await p.close();
}

/* ── 첫 방문 안내 · 투어가이드 ─────────────────────────────
   마을 위에 잠깐 얹히는 겹이다. 여기서 지키는 것은 셋이다.
   ① **지도는 처음부터 보인다** — 안내가 마을을 가리는 인트로 화면이 되면 안 된다.
   ② **다원은 뷰포트 바깥에서 걸어 들어온다** — 이 연출이 이 안내의 핵심이라
      그냥 나타나는 것으로 바뀌면 안 된다(폰에서도 그렇다).
   ③ **안내가 끝나면 마을이 원래대로다** — 덮개도 그늘도 남지 않는다. */
if (head('첫 방문 안내')) {
  const p = await first();
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });

  // 지도가 처음부터 보인다 (안내가 마을을 덮는 별도 화면이 아니다)
  const mapSeen = await p.evaluate(() => {
    const r = document.getElementById('map').getBoundingClientRect();
    return r.width > 300 && r.height > 200 && getComputedStyle(document.getElementById('map')).visibility === 'visible';
  });
  ok(mapSeen, '안내가 떠 있어도 지도가 그대로 보인다');

  // 출발점이 화면 **바깥**이다. 조금 걸쳐 있으면 「밖에서 들어온다」가 아니다
  const startX = await p.evaluate(() => window.__onbFrom);
  ok(startX !== null && startX <= 0, '다원이 뷰포트 왼쪽 바깥에서 출발한다', `right=${startX}`);

  await p.waitForSelector('.onb-bubble', { timeout: 4000 });
  const inX = await p.evaluate(() => {
    const c = document.querySelector('.onb-char');
    const r = c.getBoundingClientRect();
    const m = document.getElementById('map').getBoundingClientRect();
    return { left: r.left, mapLeft: m.left, mapRight: m.right,
             dur: getComputedStyle(c).transitionDuration.split(',')[0].trim() };
  });
  ok(inX.left > inX.mapLeft && inX.left < inX.mapRight, '걸어 들어와 마을 안(전경)에 선다',
    `left=${Math.round(inX.left)} map=${Math.round(inX.mapLeft)}~${Math.round(inX.mapRight)}`);
  /* **뒤뚱거림이 없으면 걷는 게 아니라 미끄러지는 것이다.** 실제로 한 번
     그렇게 만들어 「계속 슝 나와」를 들었다(2026-08-25). 걸음이 걸려 있는지는
     붙는 순간에 적어 둔다 — 나중에 물으면 이미 끝나 있다. */
  ok(await p.evaluate(() => window.__onbWalk) === 'onb-step', '걸으면서 뒤뚱거린다');
  const pc = await gait(p);
  ok(pc.stride > .5 && pc.stride < .8, '보폭이 몸폭의 0.6배쯤이다 (걷는 것으로 보인다)',
    `${pc.stride.toFixed(2)}배 — ${Math.round(pc.dist)}px를 ${pc.dur}초에, 걸음 ${pc.pace}초`);
  ok(pc.dur >= 1.5 && pc.dur <= 2.2, '가는 시간은 1.5~2.2초 안이다', `${pc.dur}초`);
  /* **초당 몇 번 발을 놓는가.** 「두두두두 둔탁하다」가 여기서 잡힌다(2026-08-25).
     한때 데스크톱에서 초당 9.3번씩 들썩였다 — 걷는 게 아니라 떠는 것으로 보인다.
     폰이 5.9번이고 그게 좋다고 한 값이라, 어느 화면에서나 그 언저리여야 한다. */
  ok(pc.perSec > 4.5 && pc.perSec < 7.5, '초당 발을 6번쯤 놓는다 (떠는 게 아니라 걷는다)',
    `${pc.perSec.toFixed(1)}번 · 걸음 ${pc.pace}초 · 모두 ${pc.steps.toFixed(0)}발`);

  /* **도착했다고 목석이 되지 않는다.** 예전에는 착지 동작이 마지막 프레임을
     붙들고 끝이라, 말풍선이 세 번 넘어가는 동안 내내 얼어 있었다. */
  await p.waitForTimeout(700);
  const breath = await p.evaluate(() =>
    getComputedStyle(document.querySelector('.onb-step')).animationName);
  ok(breath === 'onb-idle', '도착한 뒤에는 선 채로 숨쉰다', breath);

  // 대사 셋 — 자동으로 넘어가지 않고, 누르는 만큼만 간다
  const lineNow = () => p.evaluate(() => document.querySelector('.onb-line').textContent);
  ok(await lineNow() === '안녕하세요! 다원하는 다원이에요.', '첫 대사');
  await p.waitForTimeout(900);
  ok(await lineNow() === '안녕하세요! 다원하는 다원이에요.', '가만두면 저절로 넘어가지 않는다');

  await p.click('.onb-btn.go');
  /* 말이 바뀌면 한 번 끄덕인다. **숨쉬기와 다른 껍질**에 걸어서 둘이 겹쳐 돈다 —
     한 요소에 둘을 걸면 나중 것이 앞 것을 지워 숨쉬기가 끊긴다. */
  const nod = await p.evaluate(() => {
    const a = document.getAnimations().find((x) => x.animationName === 'onb-beat');
    return { at: a ? Number(a.currentTime) : null,
             breath: getComputedStyle(document.querySelector('.onb-step')).animationName };
  });
  ok(nod.at !== null && nod.at < 260, '말이 바뀌면 한 번 끄덕인다 (처음부터 다시 돈다)',
    `currentTime=${nod.at}`);
  ok(nod.breath === 'onb-idle', '끄덕이는 동안에도 숨쉬기가 안 끊긴다', nod.breath);

  await p.waitForTimeout(200);
  ok(await lineNow() === '저는 기획하고, 설계하고, 직접 만드는 사람이에요.', '둘째 대사');
  await p.click('.onb-btn.go'); await p.waitForTimeout(200);
  ok(await lineNow() === '여기는 제가 만든 것들이 사는 Dada Town이에요.', '셋째 대사');

  /* **마지막 줄에는 단추가 하나뿐이다.** 세 줄을 다 읽은 사람에게 「건너뛸래요?」는
     이미 늦은 말이라(건너뛸 것이 안 남았다) 그 자리에서는 뺐다. */
  const endBtns = await p.evaluate(() =>
    [...document.querySelectorAll('.onb-act button')].map((n) => n.textContent));
  ok(endBtns.length === 1 && endBtns[0] === '반가워!', '마지막 줄은 「반가워!」 하나뿐',
    endBtns.join(' / '));

  await p.click('.onb-btn.go'); await p.waitForTimeout(250);
  const choice = await p.evaluate(() => ({
    lines: [...document.querySelectorAll('.onb-line')].map((n) => n.textContent),
    btns: [...document.querySelectorAll('.onb-act .onb-btn')].map((n) => n.textContent),
  }));
  ok(choice.lines.join(' ') === '천천히 마을을 구경해도 좋고, 대표 프로젝트부터 빠르게 볼 수도 있어요.',
    '갈림길 문구', choice.lines.join(' / '));
  ok(choice.btns.length === 2 && choice.btns[0] === '탐험하기' && choice.btns[1] === '투어가이드 받을래요',
    '버튼 둘', choice.btns.join(' / '));

  /* **두 버튼의 위계는 같다.** 한쪽만 진하게 칠하면 고른 게 아니라 떠밀린 게 된다.
     재기 전에 마우스를 치운다 — 방금 「다음」을 누른 자리에 그대로 얹혀 있으면
     그 자리에 새로 뜬 「탐험하기」만 hover 상태라 색이 달라 보인다 */
  await p.mouse.move(4, 4); await p.waitForTimeout(120);
  const same = await p.evaluate(() => {
    const [a, b] = document.querySelectorAll('.onb-act .onb-btn');
    const g = (n) => getComputedStyle(n);
    return g(a).backgroundColor === g(b).backgroundColor && g(a).color === g(b).color
        && g(a).borderTopWidth === g(b).borderTopWidth;
  });
  ok(same, '두 선택지의 생김새가 같다 (추천을 앞세우지 않는다)');
  await p.close();
}

if (head('첫 방문 안내 — 탐험하기')) {
  const p = await first();
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  for (let i = 0; i < 3; i++) { await p.click('.onb-btn.go'); await p.waitForTimeout(180); }

  /* **다원은 제자리로 걸어 돌아간다.** 마중 나온 이야기를 마중 나온 자리에서
     끝내면 「사라졌다」로 읽힌다. 목적지는 좌표로 적혀 있지 않고 `.me-spot`을
     실제로 재서 쓰므로, 다원님이 `character` 좌표를 옮겨도 여기가 따라간다. */
  const from = await p.evaluate(() => {
    const c = document.querySelector('.onb-char').getBoundingClientRect();
    const m = document.querySelector('.me-spot').getBoundingClientRect();
    const f = document.querySelector('.onb-front'), k = document.querySelector('.onb-back');
    const box = (n) => JSON.stringify(n.getBoundingClientRect());
    return { x: c.left + c.width / 2, w: c.width,
             mx: m.left + m.width / 2, mw: m.width,
             faceFront: +getComputedStyle(f).opacity === 1 && +getComputedStyle(k).opacity === 0,
             stacked: box(f) === box(k) };
  });
  ok(from.w > from.mw * 2, '돌아가기 전 다원은 지도 위 "나"보다 훨씬 크다',
    `${Math.round(from.w)}px vs ${Math.round(from.mw)}px`);
  /* 앞모습·뒷모습은 **같은 상자에 포개져** 있다. 어긋나면 돌아설 때 키가 튀거나
     발이 어긋난다 — tools/cut_me_back.py가 같은 캔버스·같은 밑변으로 떠낸다. */
  ok(from.faceFront, '돌아서기 전에는 앞모습이다');
  ok(from.stacked, '앞모습과 뒷모습이 같은 상자에 포개져 있다');

  await p.click('.onb-act .onb-btn:first-child');     // 탐험하기
  await p.waitForTimeout(600);
  const mid = await p.evaluate(() => {
    const c = document.querySelector('.onb-char');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const f = c.querySelector('.onb-front'), k = c.querySelector('.onb-back');
    return { x: r.left + r.width / 2, w: r.width, cls: c.className,
             step: getComputedStyle(c.querySelector('.onb-step')).animationName,
             back: +getComputedStyle(k).opacity === 1 && +getComputedStyle(f).opacity === 0 };
  });
  ok(mid !== null, '고르자마자 사라지지 않고 걸어간다');
  ok(mid && mid.step === 'onb-step', '돌아갈 때도 뒤뚱거린다 (들어올 때와 같은 걸음)',
    mid && mid.step);
  ok(mid && mid.back, '돌아서서 간다 (뒷모습으로 크로스페이드)');
  ok(mid && mid.x > from.x && mid.x <= from.mx + 2, '제자리 쪽으로 간다',
    mid && `${Math.round(from.x)} → ${Math.round(mid.x)} → ${Math.round(from.mx)}`);
  ok(mid && mid.w < from.w && mid.w >= from.mw - 2, '멀어지듯 작아진다',
    mid && `${Math.round(from.w)} → ${Math.round(mid.w)} → ${Math.round(from.mw)}`);

  await p.waitForTimeout(1400);
  const left = await p.evaluate(() => {
    const m = document.querySelector('.me-spot');
    return {
      scrim: !!document.querySelector('.onb-scrim'),
      char: !!document.querySelector('.onb-char'),
      cls: document.body.className,
      me: getComputedStyle(m).visibility, op: +getComputedStyle(m).opacity,
    };
  });
  ok(!left.scrim && !left.char, '안내가 흔적 없이 걷힌다');
  ok(left.cls.indexOf('dada-onboarding') === -1, 'body 표시도 걷힌다', left.cls);
  ok(left.me === 'visible' && left.op === 1, '도착한 자리에서 지도 위 "나"로 겹쳐 바뀐다',
    `${left.me} / opacity ${left.op}`);

  // 마을이 원래대로 — 건물을 누르면 원래 열리던 것이 열린다
  await p.click('.spot[data-district="museum"]');
  await p.waitForSelector('#bookOverlay:not([hidden])', { timeout: 4000 });
  ok(await p.textContent('#bkTotal') === '11', '기존 지도 조작이 그대로다 (아트북 11쪽)');
  await p.close();
}

if (head('투어가이드')) {
  const p = await first();
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  for (let i = 0; i < 3; i++) { await p.click('.onb-btn.go'); await p.waitForTimeout(180); }
  const url0 = p.url();
  await p.click('.onb-act .onb-btn:nth-child(2)');    // 투어가이드 받을래요
  /* **투어는 제자리로 걸어 돌아가지 않는다.** 「탐험하기」는 1.2초 걸어가는 것이
     닫는 말이 되지만, 투어는 지도가 곧바로 필요하다 — 그만큼 붙들면 안 된다. */
  await p.waitForTimeout(620);
  ok(await p.locator('.onb-char').count() === 0, '투어를 고르면 다원이 짧게 물러난다');
  await p.waitForSelector('.onb-tour', { timeout: 4000 });
  await p.waitForTimeout(400);

  ok(p.url() === url0, '페이지가 바뀌지 않는다 (같은 지도 위다)');
  ok(await p.locator('.onb-dim').count() === 4 && await p.locator('.onb-ring').count() === 1,
    '지도에 그늘이 깔리고 한 곳만 밝다');

  /* **화면 전체가 어두워지지 않는다.** 그늘은 지도 안에만 있어야 한다 —
     `.map`의 overflow가 잘라 주는지 실제 좌표로 확인한다 */
  const inside = await p.evaluate(() => {
    const m = document.getElementById('map').getBoundingClientRect();
    return [...document.querySelectorAll('.onb-dim')].every((d) => {
      const r = d.getBoundingClientRect();
      return r.left >= m.left - 1 && r.right <= m.right + 1 && r.top >= m.top - 1 && r.bottom <= m.bottom + 1;
    });
  });
  ok(inside, '그늘이 지도 밖으로 새지 않는다');

  const doors = ['[data-district="company"]', '.crow-spot', '[data-district="cafe"]'];
  const names = ['사업팀 운영보드', 'PlayGrown 케이스 스터디', '아니그래서'];
  for (let i = 0; i < 3; i++) {
    ok(await p.textContent('.onb-count') === `${i + 1} / 3`, `${i + 1} / 3 표시`);
    ok(await p.textContent('.onb-tour-name') === names[i], `${i + 1}번은 ${names[i]}`);
    // 밝힌 자리가 정말 그 문 위인가 — 테두리 한가운데가 문의 판정 영역 안에 든다
    const on = await p.evaluate((sel) => {
      const r = document.querySelector('.onb-ring').getBoundingClientRect();
      const d = document.querySelector(sel).getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return cx >= d.left && cx <= d.right && cy >= d.top && cy <= d.bottom;
    }, doors[i]);
    ok(on, `${i + 1}번 하이라이트가 그 문 위에 앉는다`);
    if (i < 2) { await p.click('.onb-tour-act .onb-btn:last-child'); await p.waitForTimeout(400); }
  }

  // 되돌아갈 수 있다
  await p.click('.onb-tour-act .onb-btn:first-child'); await p.waitForTimeout(400);
  ok(await p.textContent('.onb-count') === '2 / 3', '이전으로 돌아온다');
  const back = await p.evaluate(() =>
    document.querySelector('.onb-tour-act .onb-btn').disabled);
  ok(back === false, '2번에서는 이전이 살아 있다');
  await p.click('.onb-tour-act .onb-btn:first-child'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.querySelector('.onb-tour-act .onb-btn').disabled),
    '1번에서는 이전이 꺼져 있다');

  // 셋을 다 안 봐도 언제든 나간다
  await p.click('.onb-tour-close'); await p.waitForTimeout(300);
  const clean = await p.evaluate(() => ({
    dim: document.querySelectorAll('.onb-dim').length,
    ring: document.querySelectorAll('.onb-ring').length,
    card: document.querySelectorAll('.onb-tour').length,
    cls: document.body.className,
  }));
  ok(clean.dim === 0 && clean.ring === 0 && clean.card === 0, '투어를 걷으면 그늘도 테두리도 남지 않는다');
  ok(clean.cls.indexOf('dada-touring') === -1, 'body 표시도 걷힌다', clean.cls);

  await p.click('.spot[data-district="museum"]');
  await p.waitForSelector('#bookOverlay:not([hidden])', { timeout: 4000 });
  ok(true, '투어 뒤에도 마을이 그대로다');
  await p.close();
}

/* 「열어보기」는 **구역이 아니라 그 항목을 연다.** 예전에는 지도 위 문을 대신
   눌렀는데(door.click()), 회사 건물은 구역 패널을 여는 문이라 「사업팀 운영보드」를
   누른 사람에게 회사 목록이 떴다(2026-08-25). 그리고 **투어를 끝내지 않는다** —
   새 탭으로 열리는 것이라, 보고 돌아오면 투어가 그 자리에 있어야 한다. */
if (head('투어가이드 — 열어보기')) {
  const p = await first();
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  for (let i = 0; i < 3; i++) { await p.click('.onb-btn.go'); await p.waitForTimeout(180); }
  await p.click('.onb-act .onb-btn:nth-child(2)');
  await p.waitForSelector('.onb-tour', { timeout: 4000 });
  await p.waitForTimeout(400);

  const data = await p.evaluate(() => fetch('services.json').then((r) => r.json()));
  const want = data.items.find((i) => i.id === 'sindorang-demo');

  /* 바깥 주소는 **가로채서 대신 답한다.** 검사가 남의 서버에 기대면 안 된다 —
     그쪽이 죽거나 여기 망이 막히면(이 컨테이너가 그렇다) 새 탭이 오류 화면이 되고,
     그러면 「어디로 가려 했는가」를 물어볼 수가 없다. */
  await p.context().route(want.url.replace(/\/[^/]*$/, '/**'),
    (r) => r.fulfill({ contentType: 'text/html', body: '<title>demo</title>' }));

  // 1번(사업팀 운영보드)은 바깥 앱이라 새 탭으로 열린다
  const [tab] = await Promise.all([
    p.context().waitForEvent('page', { timeout: 5000 }).catch(() => null),
    p.click('.onb-tour-act .onb-btn.go'),
  ]);
  ok(tab !== null, '새 탭이 열린다');
  ok(tab && tab.url() === want.url, '그 항목의 주소로 곧장 간다 (구역 패널이 아니라)',
    tab && `${tab.url()}\n        기대: ${want.url}`);
  if (tab) await tab.close();

  await p.waitForTimeout(400);
  const after = await p.evaluate(() => ({
    dim: document.querySelectorAll('.onb-dim').length,
    card: document.querySelectorAll('.onb-tour').length,
    count: document.querySelector('.onb-count')?.textContent || '',
    panel: !document.getElementById('panelWrap').hidden,
  }));
  ok(!after.panel, '회사 구역 패널이 뜨지 않는다');
  ok(after.dim === 4 && after.card === 1 && after.count === '1 / 3',
    '보고 돌아오면 투어가 그 자리에 그대로 있다',
    `그늘 ${after.dim} · 카드 ${after.card} · ${after.count}`);

  /* 반대로 **이 페이지를 떠나는 것**은 투어가 살아 있을 자리가 없다.
     2번(PlayGrown)은 같은 탭에서 케이스 스터디로 넘어간다. */
  await p.click('.onb-tour-act .onb-btn:last-child'); await p.waitForTimeout(400);
  ok(await p.textContent('.onb-count') === '2 / 3', '2번으로 넘어간다');
  await Promise.all([
    p.waitForURL('**/case/playgrown.html', { timeout: 6000 }),
    p.click('.onb-tour-act .onb-btn.go'),
  ]);
  // 케이스 스터디는 열리면서 스스로 해시(#r-cover)를 붙인다 — 경로만 본다
  ok(p.url().includes('/case/playgrown.html'), '같은 탭으로 여는 것은 그 문서로 간다', p.url());
  ok(await p.locator('.onb-tour').count() === 0, '떠나고 나면 투어는 남지 않는다');
  await p.close();
}

/* **케이스 스터디를 보고 돌아오면 투어가 이어진다.**
   셋 중 PlayGrown만 같은 탭으로 간다. 거기서 다 보든 뒤로가기를 하든 「돌아가기」를
   누르든 전부 `/`로 오는데, 그때 투어가 없고 다원이 처음부터 다시 인사했다
   (2026-08-25). 방금 인사를 듣고 투어를 고른 사람에게 다시 인사하면 안내가 아니라
   벽이 된다. */
if (head('투어가이드 — 보고 돌아오면 잇는다')) {
  const p = await first();
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  for (let i = 0; i < 3; i++) { await p.click('.onb-btn.go'); await p.waitForTimeout(180); }
  await p.click('.onb-act .onb-btn:nth-child(2)');
  await p.waitForSelector('.onb-tour', { timeout: 4000 });
  await p.waitForTimeout(400);
  await p.click('.onb-tour-act .onb-btn:last-child'); await p.waitForTimeout(400);
  ok(await p.textContent('.onb-count') === '2 / 3', '2번(PlayGrown)까지 왔다');

  await Promise.all([
    p.waitForURL('**/case/playgrown.html*', { timeout: 6000 }),
    p.click('.onb-tour-act .onb-btn.go'),
  ]);
  ok(await p.evaluate(() => sessionStorage.getItem('dada.tourAt')) === '1',
    '떠나면서 몇 번째였는지 적어 둔다');

  /* **케이스 스터디에서 마을로 나오는 문이 셋이다.** 왼쪽 위 「← 마을 지도로
     돌아가기」(`.doc-back`, `<a href="/">`), 양 끝에서 한 번 더 미는 화살표
     (`location.href='/'`), 그리고 브라우저 뒤로가기. **셋 다 같아야 한다** —
     하나만 이어지고 다른 하나는 안 이어진다는 말을 들었다(2026-08-25).
     여기서는 셋을 다 지나간다. */
  await p.click('.doc-back a');
  await p.waitForSelector('.onb-tour', { timeout: 5000 });
  ok(await p.textContent('.onb-count') === '2 / 3',
    '「마을 지도로 돌아가기」로 나와도 이어진다');
  ok(await p.locator('.onb-char').count() === 0, '그때도 다시 인사하지 않는다');

  // 다시 들어갔다가, 이번에는 화살표로 (표지에서 왼쪽으로 한 번 더 밀면 마을이다)
  await Promise.all([
    p.waitForURL('**/case/playgrown.html*', { timeout: 6000 }),
    p.click('.onb-tour-act .onb-btn.go'),
  ]);
  await p.waitForTimeout(700);                 // 화살표는 400ms 머문 뒤에야 문이 된다
  await p.evaluate(() => { location.href = '/'; });
  await p.waitForSelector('.onb-tour', { timeout: 5000 });
  ok(await p.textContent('.onb-count') === '2 / 3', '화살표로 나와도 이어진다');

  // 마지막으로 뒤로가기 — 페이지가 통째로 되살아나도(bfcache) 같아야 한다
  await Promise.all([
    p.waitForURL('**/case/playgrown.html*', { timeout: 6000 }),
    p.click('.onb-tour-act .onb-btn.go'),
  ]);
  await p.goBack({ waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-tour', { timeout: 5000 });
  const back = await p.evaluate(() => ({
    count: document.querySelector('.onb-count')?.textContent || '',
    greet: !!document.querySelector('.onb-char') || !!document.querySelector('.onb-scrim'),
    dim: document.querySelectorAll('.onb-dim').length,
    left: sessionStorage.getItem('dada.tourAt'),
  }));
  ok(back.count === '2 / 3', '돌아오면 그 자리에서 이어진다', back.count);
  ok(!back.greet, '다시 인사하지 않는다 (다원도 덮개도 없다)');
  ok(back.dim === 4, '그늘도 다시 깔린다');
  ok(back.left === null, '이어붙인 자리는 지운다 (한 번만 잇는다)', String(back.left));

  // 그다음에 새로 들어오면 다시 인사한다 — 투어가 되살아나면 안 된다
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });
  ok(await p.locator('.onb-tour').count() === 0, '다음에 들어올 때는 투어가 되살아나지 않는다');
  await p.close();
}

if (head('안내는 올 때마다')) {
  const p = await first();
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });
  ok(await p.evaluate(() => localStorage.getItem('dada.introOff')) === null,
    '안내가 떴다고 아무것도 적지 않는다');

  /* **새로고침하면 다시 나온다**(2026-08-25). 예전에는 첫 방문에만 뜨고 다녀갔다고
     적었는데 다원님이 뒤집었다 — 이 절이 그 결정을 붙들고 있는 자리다. */
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });
  ok(true, '새로고침해도 다시 나온다');

  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });
  ok(true, '다시 들어와도 나온다');

  /* 먼저 올라간 판을 본 브라우저에는 `dada.onboarded`가 '1'로 남아 있다. 그 칸을
     그대로 끄는 스위치로 재활용했다면 **그 사람들에게는 영영 안 떴을 것이다** —
     다원님 폰이 그중 하나다. 뜻이 달라졌으니 칸도 새로 팠다는 것을 여기서 붙든다. */
  await p.evaluate(() => localStorage.setItem('dada.onboarded', '1'));
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });
  ok(true, '예전 방문 표시(dada.onboarded)가 남아 있어도 나온다');

  // 끄는 문은 남아 있다 — 「다시 보지 않기」를 붙이기로 하면 이 한 칸이다
  await p.evaluate(() => localStorage.setItem('dada.introOff', '1'));
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  ok(await p.locator('.onb-char').count() === 0, 'dada.introOff로 끌 수 있다');
  ok(await p.locator('.onb-scrim').count() === 0, '덮개도 없다');

  // 꺼 두어도 ?intro는 언제나 뜬다
  await p.goto(BASE + '/?intro', { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });
  ok(true, '?intro는 꺼 두어도 뜬다');
  await p.evaluate(() => localStorage.removeItem('dada.introOff'));

  /* 공유받은 책 링크로 온 사람 앞을 막지 않는다 — 그 사람은 볼 것을 정하고 왔다 */
  await p.goto(BASE + '/#art', { waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  ok(await p.locator('.onb-char').count() === 0, '해시로 곧장 온 사람에게는 안내가 안 뜬다');
  await p.close();
}

/* 움직임을 줄여 달라고 한 사람에게도 **들어오는 것은 남는다.**
   한때 여기서 전부 껐다(0.01초 순간이동). 그랬더니 다원이 뿅 나타나고 말풍선도
   뿅 떠서 **안내가 통째로 사라진 것처럼** 보였다 — 다원님 폰에서 실제로 그랬고
   (2026-08-25), 그 폰이 왜 이 길로 들어왔는지도 알아둘 값이 있다: iOS는 이 값을
   「동작 줄이기」뿐 아니라 **저전력 모드에서도** 켠다. 드문 예외가 아니다.
   줄이는 것은 들썩임(위아래 반동·착지)이고, 가로 이동과 페이드는 남긴다. */
if (head('안내 — 움직임 줄이기')) {
  const p = await first({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });

  ok(await p.evaluate(() => window.__onbFrom) <= 0, '여기서도 화면 밖에서 출발한다');
  ok(await p.evaluate(() => window.__onbWalk) === 'onb-step-soft',
    '여기서도 뒤뚱거리되 몸짓만 얕다 (8% → 4%)');
  /* **걸음새는 도착한 뒤에 잰다.** 걷는 중에 재면 그때까지 온 만큼만 거리로 잡혀
     보폭이 실제보다 작게 나온다(0.16배로 나와 한 번 헛짚었다). */
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  await p.waitForTimeout(200);

  /* **가는 시간은 줄이지 않는다.** 한때 1.5초를 0.9초로 줄였는데 거리는 그대로라
     속도만 1.7배가 됐다 — 「덜 움직이는 것」이 아니라 더 빨리 지나가는 것이 됐고,
     넓은 화면에서는 줄이기를 켠 쪽이 도리어 제일 심하게 「슝」 했다. */
  const rm = await gait(p);
  ok(rm.stride > .5 && rm.stride < .8, '보폭이 평상시와 같은 비율이다 (여기가 더 빠르면 안 된다)',
    `${rm.stride.toFixed(2)}배 — ${Math.round(rm.dist)}px를 ${rm.dur}초에`);

  const put = await p.evaluate(() => {
    const r = document.querySelector('.onb-char').getBoundingClientRect();
    const m = document.getElementById('map').getBoundingClientRect();
    return { left: r.left, mapLeft: m.left, bubble: !!document.querySelector('.onb-bubble') };
  });
  ok(put.left > put.mapLeft, '걸어 들어와 제자리에 선다', `left=${Math.round(put.left)}`);
  ok(put.bubble, '대사는 그대로 나온다');
  ok(await p.textContent('.onb-line') === '안녕하세요! 다원하는 다원이에요.', '첫 대사도 그대로');

  /* 말풍선은 **흐려지며** 든다 — 자리 이동 없는 페이드는 걷지 않는다.
     `animation: none`으로 두면 뽀용도 페이드도 없어 「뿅」 뜬다 */
  const fade = await p.evaluate(() =>
    getComputedStyle(document.querySelector('.onb-bubble')).animationName);
  ok(fade === 'onb-fade', '말풍선은 흐려지며 든다 (뽀용만 걷는다)', fade);
  /* 숨쉬기는 남긴다 — 지도 위의 "나"가 이미 그보다 크게 숨쉬고 있고, styles.css는
     줄이기 사용자에게도 그것을 안 끈다. 안내만 혼자 얼면 그게 도리어 어긋난다.
     **투어보다 먼저 본다** — 투어를 시작하면 다원은 걸어 나가고 없다. */
  const still = await p.evaluate(() =>
    getComputedStyle(document.querySelector('.onb-step')).animationName);
  ok(still === 'onb-idle', '도착한 뒤에는 여기서도 숨쉰다 (마을이 이미 숨쉰다)', still);

  /* 끝없이 되풀이되며 시선을 끄는 것 — 이것만 세운다. 하는 일이 강조뿐이라
     가만히 있는 테두리로도 그 일은 된다 */
  for (let i = 0; i < 3; i++) { await p.click('.onb-btn.go'); await p.waitForTimeout(160); }
  await p.click('.onb-act .onb-btn:nth-child(2)');
  await p.waitForSelector('.onb-ring', { timeout: 4000 });
  ok(await p.evaluate(() =>
    getComputedStyle(document.querySelector('.onb-ring')).animationName) === 'none',
    '투어 테두리는 숨쉬지 않는다 (되풀이되며 시선을 끄는 것이라)');
  await p.close();
}

if (head('안내 — 폰')) {
  const p = await first({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-char', { timeout: 4000 });
  const out = await p.evaluate(() => window.__onbFrom);
  ok(out !== null && out <= 0, '폰에서도 화면 밖에서 출발한다', `right=${out}`);

  await p.waitForSelector('.onb-bubble', { timeout: 4000 });
  await p.waitForTimeout(200);
  const m = await p.evaluate(() => {
    const b = document.querySelector('.onb-bubble').getBoundingClientRect();
    const c = document.querySelector('.onb-char').getBoundingClientRect();
    const btn = document.querySelector('.onb-btn').getBoundingClientRect();
    return { b: { l: b.left, r: b.right, h: b.height }, cw: c.width, btnH: btn.height,
             vw: innerWidth, vh: innerHeight };
  });
  /* **폰 값은 손대지 않는다.** 다원님이 「모바일 모션이 훨씬 좋다」고 한 그 값이
     기준이라, 거리에서 시간·박자를 뽑는 식(SPEED·STRIDE)도 여기에 넣으면 1.5초·
     0.34초가 그대로 나오도록 골랐다. 여기가 흔들리면 기준 자체가 옮겨진 것이다. */
  const ph = await gait(p);
  ok(ph.dur === 1.5, '폰에서는 여전히 1.5초에 걸어 들어온다', `${ph.dur}초`);
  ok(Math.abs(ph.pace - 0.34) < 0.01, '폰에서는 여전히 0.34초 박자로 걷는다', `${ph.pace}초`);
  ok(ph.stride > .5 && ph.stride < .8, '보폭도 데스크톱과 같은 비율이다',
    `${ph.stride.toFixed(2)}배`);
  ok(Math.abs(ph.perSec - 5.9) < 0.4, '폰은 초당 5.9번 — 이 값이 기준이다',
    `${ph.perSec.toFixed(1)}번`);

  ok(m.b.l >= 6 && m.b.r <= m.vw - 6, '말풍선이 화면 폭 안에 여백을 두고 든다',
    `${Math.round(m.b.l)}~${Math.round(m.b.r)} / ${m.vw}`);
  ok(m.cw < 100, '다원이 폰에서는 작아진다', `${Math.round(m.cw)}px`);
  ok(m.btnH >= 44, '버튼이 터치 크기를 넘긴다', `${Math.round(m.btnH)}px`);
  ok((m.b.h + m.cw * 558 / 423) < m.vh * 0.62, '다원+말풍선이 화면 대부분을 덮지 않는다');

  // 투어 카드는 폰에서 아래 시트로 올라온다 (추천 픽 패널과 같은 방식)
  for (let i = 0; i < 3; i++) { await p.click('.onb-btn.go'); await p.waitForTimeout(180); }
  await p.click('.onb-act .onb-btn:nth-child(2)');
  await p.waitForSelector('.onb-tour', { timeout: 4000 });
  await p.waitForTimeout(400);
  const sheet = await p.evaluate(() => {
    const r = document.querySelector('.onb-tour').getBoundingClientRect();
    return { l: r.left, r: r.right, bottom: r.bottom, vw: innerWidth, vh: innerHeight };
  });
  ok(sheet.l >= 8 && sheet.r <= sheet.vw - 8 && sheet.bottom > sheet.vh - 40,
    '투어 카드가 화면 아래 시트로 붙는다');
  await p.close();
}

if (head('안내 — 키보드')) {
  const p = await first();
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.activeElement.className.indexOf('onb-btn') >= 0),
    '말풍선이 뜨면 포커스가 「다음」에 간다');
  await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  ok(await p.textContent('.onb-line') === '저는 기획하고, 설계하고, 직접 만드는 사람이에요.',
    '엔터로 대사가 넘어간다');

  // 포커스가 뒤의 지도로 새지 않는다 (덮개가 막고 있어 눌리지도 않는 곳이다)
  for (let i = 0; i < 6; i++) await p.keyboard.press('Tab');
  ok(await p.evaluate(() => !!document.querySelector('.onb-bubble').contains(document.activeElement)),
    '탭이 말풍선 안에서만 돈다');

  /* **건너뛰어도 제자리로 걸어 돌아간다**(2026-08-25). 한때 짧은 페이드로
     끝냈는데, 그러면 안내를 건너뛴 사람만 다원이 뿅 사라지는 것을 본다 —
     건너뛰는 것은 인사를 그만 듣겠다는 뜻이지 인사한 사람이 없던 일이 되라는
     뜻이 아니다. 그래서 걸어가는 시간만큼 더 기다린다. */
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  ok(await p.locator('.onb-char').count() === 1 && await p.locator('.onb-scrim').count() === 0,
    'Esc로 안내를 건너뛰면 말풍선만 걷히고 다원은 걸어간다');
  await p.waitForTimeout(2200);
  ok(await p.locator('.onb-char').count() === 0, '걸어가고 나면 안내가 흔적 없이 걷힌다');
  await p.close();
}

/* ── 남긴 말을 읽는 화면 (/inbox.html) ─────────────────────
   **받아 두기만 하면 아무도 모른다.** 예전에는 남긴 말을 보려면 Cloudflare 대시보드를
   열거나 `/api/word?key=…`의 날 JSON을 읽어야 했다 — 보러 갈 생각을 해야만 보이니
   답할 수 있었던 말을 몇 주 뒤에 읽는다. 이 화면은 열쇠를 한 번만 받아 기억하고,
   안 읽은 것을 세어 준다. */
if (head('남긴 말 — 읽는 화면')) {
  const p = await desktop();
  const seen = [];
  /* **시각은 여기서 한 번만 정한다.** 부를 때마다 새로 만들면 다시 열 때 글이
     늘 방금 온 것이 되어, 「본 것은 본 것으로 친다」를 확인할 수가 없다 */
  const body = JSON.stringify({
    ok: true,
    hello: 12,
    words: [
      { at: new Date(Date.now() - 3e5).toISOString(), name: '지나가던 사람',
        text: '마을 예뻐요\n또 올게요', reply: 'a@b.co', from: 'Seoul, KR' },
      { at: '2026-08-01T00:00:00.000Z', name: '', text: '<b>태그</b>가 글자로 남나' },
    ],
  });
  /* 서버를 부르지 않고 화면만 본다 — KV도 열쇠도 없는 검사 환경이라 */
  await p.route('**/api/word?*', (route) => {
    seen.push(new URL(route.request().url()).searchParams.get('key'));
    route.fulfill({ status: 200, contentType: 'application/json', body });
  });
  /* 발자국은 아래 절에서 따로 본다. 여기서는 404만 안 나면 된다 —
     안 세워 두면 「콘솔 오류 없음」이 이 절 때문에 깨진다 */
  await p.route('**/api/hits?*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"ok":false}' }));
  await p.goto(BASE + '/inbox.html', { waitUntil: 'load' });
  await p.waitForTimeout(300);

  /* 검색엔진에 올릴 화면이 아니다 */
  ok(await p.$eval('meta[name="robots"]', (n) => n.content).then((c) => c.includes('noindex')),
    '검색엔진에 올리지 않는다');
  ok(await p.locator('.ib-card').count() === 0, '열쇠 없이는 아무것도 안 보인다');

  await p.fill('#ibKey', 'secret');
  await p.click('#ibKeyForm button[type=submit]');
  await p.waitForTimeout(400);

  ok(seen[0] === 'secret', '넣은 열쇠로 물어본다', String(seen[0]));
  ok(!p.url().includes('secret'), '열쇠가 주소에 남지 않는다', p.url());
  ok(await p.locator('.ib-card').count() === 2, '남긴 말이 카드로 선다');
  ok((await p.textContent('.ib-card .ib-name')) === '지나가던 사람', '이름이 보인다');
  ok((await p.textContent('.ib-card .ib-when')) === '5분 전', '언제 남겼는지 사람 말로 보인다',
    await p.textContent('.ib-card .ib-when'));
  /* 답장받을 곳은 누를 수 있어야 한다 — 옮겨 적게 하면 그만큼 안 하게 된다 */
  ok(await p.$eval('.ib-reply a', (a) => a.getAttribute('href')) === 'mailto:a@b.co',
    '메일 주소를 남겼으면 눌러서 메일 앱이 열린다');

  /* **남이 쓴 글이다.** innerHTML로 넣으면 그 사람이 이 화면에 코드를 심을 수 있다 */
  const raw = await p.evaluate(() =>
    [...document.querySelectorAll('.ib-text')].map((n) => ({ t: n.textContent, h: n.innerHTML })));
  ok(raw[1].t.includes('<b>태그</b>') && !raw[1].h.includes('<b>'),
    '남이 쓴 글은 글자로만 들어간다 (태그로 살아나지 않는다)', raw[1].h);

  /* 안 읽은 것이 몇 개인지 — 이 화면에 오는 이유가 그것이다 */
  ok(!await p.evaluate(() => document.getElementById('ibNew').hidden)
    && (await p.textContent('#ibNew')) === '새 글 2', '안 읽은 개수가 뜬다',
    await p.textContent('#ibNew'));
  ok(await p.locator('.ib-card.new').count() === 2, '안 읽은 것은 띠로 표시된다');
  ok((await p.textContent('#ibWave')).includes('12'), '손 인사 수도 같이 보인다');
  /* 발자국을 못 받아도 글은 그대로 보인다 — 한쪽이 늦다고 다른 쪽을 막지 않는다 */
  ok(await p.evaluate(() => document.getElementById('ibFoot').hidden),
    '발자국이 안 오면 그 칸만 접힌다');

  /* 열쇠를 기억한다 — 올 때마다 넣게 하면 안 오게 된다.
     그리고 본 것은 본 것으로 친다 — 아니면 「새 글」이라는 말이 뜻을 잃는다 */
  await p.reload({ waitUntil: 'load' });
  await p.waitForTimeout(400);
  ok(seen.length === 2 && seen[1] === 'secret', '다시 열면 기억해 둔 열쇠로 알아서 연다');
  ok(await p.evaluate(() => document.getElementById('ibNew').hidden),
    '한 번 본 것은 새 글로 세지 않는다');

  await p.click('#ibForget');
  await p.waitForTimeout(200);
  ok(await p.locator('.ib-card').count() === 0, '「잊기」를 누르면 화면이 비워진다');
  await p.reload({ waitUntil: 'load' });
  await p.waitForTimeout(400);
  ok(seen.length === 2, '잊은 뒤에는 다시 열지 않는다', String(seen.length));

  /* 열쇠가 틀리면 틀렸다고 말한다 — 빈 화면만 두면 서버가 죽은 줄 안다 */
  await p.unroute('**/api/word?*');
  await p.route('**/api/word?*', (route) => route.fulfill({
    status: 403, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'forbidden' }),
  }));
  await p.fill('#ibKey', 'wrong');
  await p.click('#ibKeyForm button[type=submit]');
  await p.waitForTimeout(300);
  ok((await p.textContent('#ibMsg')).includes('맞지 않'), '열쇠가 틀리면 그렇다고 말한다',
    await p.textContent('#ibMsg'));

  /* 방금 **일부러** 403을 흉내 냈으므로 브라우저가 "Failed to load resource"를
     한 줄 남긴다. 마지막의 「콘솔 오류 없음」은 엄격하게 두고 내가 만든 것만 걷는다 */
  for (let i = errors.length - 1; i >= 0; i--) {
    if (/api\/word/.test(errors[i]) || /status of 403/.test(errors[i])) errors.splice(i, 1);
  }
  await p.close();
}

/* ── 발자국 (/inbox.html 아래칸) ───────────────────────────
   GA는 남의 화면에 로그인해야 보이고 하루쯤 지나야 자리를 잡는다. 이쪽은 내
   Worker에 바로 쌓여 여기서 곧바로 보인다.

   **여기 검사는 전부 「숫자가 거짓말을 하는가」다.** 깔때기가 아래로 갈수록
   넓어지거나, 0인 것이 0으로 안 보이거나, 기간을 바꿔도 같은 숫자가 서 있거나 —
   전부 화면에는 아무 표시가 안 나고 몇 달 뒤 「생각보다 잘 되네」로만 보인다. */
if (head('발자국 — 읽는 화면')) {
  const p = await desktop();
  const asked = [];
  const day = (back, o) => ({
    day: new Date(Date.now() - back * 86400000).toISOString().slice(0, 10), ...o,
  });
  /* 오늘은 많이, 닷새 전에 조금. 기간 탭이 실제로 창을 좁히는지 보려면
     **창 밖에 둘 것이 있어야** 한다 */
  const hits = {
    ok: true,
    days: [
      day(0, { visit: 9, people: 6, view: 3, say: 2, sent: 1, list: 4, tour: 1,
               ref: { '-': 4, 'google.com': 2 } }),
      day(1, {}), day(2, {}), day(3, {}), day(4, {}),
      day(5, { visit: 5, people: 5, view: 1, ref: { 'dada-learn.pages.dev': 5 } }),
      ...Array.from({ length: 24 }, (_, i) => day(6 + i, {})),
    ],
    recent: [{ at: new Date(Date.now() - 6e5).toISOString(), from: 'google.com' },
             { at: new Date(Date.now() - 9e5).toISOString(), from: '-' }],
  };
  await p.route('**/api/word?*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, words: [], hello: 3,
      days: [{ day: hits.days[0].day, n: 2 }, { day: hits.days[5].day, n: 1 }] }),
  }));
  await p.route('**/api/hits?*', (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('key'));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hits) });
  });

  await p.goto(BASE + '/inbox.html', { waitUntil: 'load' });
  await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.getElementById('ibFoot').hidden),
    '열쇠 없이는 발자국도 안 보인다');

  await p.fill('#ibKey', 'secret');
  await p.click('#ibKeyForm button[type=submit]');
  await p.waitForTimeout(500);
  ok(asked[0] === 'secret', '같은 열쇠로 발자국도 물어본다', String(asked[0]));
  ok(!await p.evaluate(() => document.getElementById('ibFoot').hidden), '발자국 칸이 열린다');

  const tiles = () => p.$$eval('#ibTiles .ib-tile', (ns) =>
    ns.map((n) => [n.querySelector('b').textContent, n.querySelector('span').textContent]));
  const funnel = () => p.$$eval('#ibFunnel .ib-step', (ns) => ns.map((n) => ({
    label: n.querySelector('.ib-step-top span').textContent,
    n: n.querySelector('.ib-step-top b').textContent,
    rate: (n.querySelector('.ib-step-top i') || {}).textContent || '',
    bar: !!n.querySelector('.ib-bar > span'),
  })));

  // 기본은 7일 — 닷새 전 것까지 들어온다
  let t = await tiles();
  ok(t[0][0] === '11' && t[0][1] === '다녀간 사람', '7일이면 닷새 전 것까지 더한다', JSON.stringify(t));
  ok(t[1][0] === '14' && t[1][1] === '방문 횟수', '방문 횟수는 따로 센다', JSON.stringify(t));
  ok(t[2][0] === '3', '손 인사도 기간에 맞춰 더한다', JSON.stringify(t));

  let f = await funnel();
  ok(f.length === 4 && f[0].label === '마을에 들어옴' && f[0].n === '11번',
    '깔때기 맨 윗칸은 방문 횟수가 아니라 사람이다', JSON.stringify(f[0]));
  /* Cloudflare가 안 켜져 있으면 윗줄도 발자국 숫자로 서고, **그렇다고 적는다** */
  ok((await p.textContent('#ibSrcTop')).includes('발자국'),
    'Cloudflare가 없으면 윗줄 출처가 발자국이라고 적힌다', await p.textContent('#ibSrcTop'));
  ok(await p.evaluate(() => document.getElementById('ibExtra').hidden),
    'Cloudflare만 아는 칸은 접혀 있다');
  /* **아래로 갈수록 넓어지면 어딘가 틀린 것이다.** 세션 단위와 쪽 단위를
     한 막대에 겹치면 실제로 그렇게 된다 */
  const nums = f.map((x) => Number(x.n.replace('번', '')));
  ok(nums.every((v, i) => i === 0 || v <= nums[i - 1]),
    '깔때기가 아래로 갈수록 좁아진다', nums.join(' → '));
  ok(f[1].rate === '앞 칸의 36%', '앞 칸의 몇 %인지 글자로 적는다', f[1].rate);

  // 오늘만 — 창이 실제로 좁아지는지
  await p.click('#ibTabs button[data-days="1"]');
  await p.waitForTimeout(200);
  t = await tiles();
  ok(t[0][0] === '6' && t[1][0] === '9', '「오늘」은 오늘 것만 센다', JSON.stringify(t));
  ok(asked.length === 1, '탭을 바꿔도 서버에 다시 묻지 않는다', String(asked.length));

  /* 0인 칸에 띠가 1px이라도 남으면 「조금은 있다」로 보인다 */
  await p.click('#ibTabs button[data-days="30"]');
  await p.waitForTimeout(200);
  const ref = await p.$$eval('#ibRef .ib-step', (ns) => ns.map((n) => [
    n.querySelector('.ib-step-top span').textContent,
    Number(n.querySelector('.ib-step-top b').textContent.replace('번', '')),
  ]));
  ok(ref.map((r) => r[0]).join() === 'dada-learn.pages.dev,바로 들어옴,google.com'
     && ref.every((r, i) => i === 0 || r[1] <= ref[i - 1][1]),
    '들어온 곳이 많은 순으로 선다 (빈 referrer는 「바로 들어옴」)', JSON.stringify(ref));

  const log = await p.$$eval('#ibRecent div', (ns) => ns.map((n) => n.textContent));
  ok(log.length === 2 && log[1].includes('바로 들어옴'),
    '최근 방문이 줄로 선다 (어디서 왔는지 모르면 「바로 들어옴」)', JSON.stringify(log));

  /* **이 화면은 숫자의 단위를 말해 줘야 한다.** 「사람」이 실은 브라우저 세션인
     것을 안 적어 두면, 몇 달 뒤 내가 그 숫자를 사람 수로 읽는다 */
  const note = await p.textContent('#ibFootNote');
  ok(note.includes('세션') && note.includes('dada=dev'),
    '무엇을 센 숫자인지 화면에 적혀 있다', note);

  // 기간 선택이 기억된다 — 올 때마다 다시 고르게 하면 안 보게 된다
  await p.reload({ waitUntil: 'load' });
  await p.waitForTimeout(500);
  ok(await p.$eval('#ibTabs button[data-days="30"]', (b) => b.getAttribute('aria-pressed')) === 'true',
    '고른 기간이 다음에도 그대로다');

  await p.click('#ibForget');
  await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.getElementById('ibFoot').hidden),
    '「잊기」를 누르면 발자국도 같이 접힌다');
  await p.close();

  /* **폰에서 가로로 밀리면 안 된다.** 이 화면은 `margin: 0 auto`를 쓰는데
     styles.css가 마을을 위해 `body`를 세로 flex로 두어서, 폭을 안 못 박으면
     상자가 내용만큼만 좁아지는 대신 화면보다 넓어진다 — 넓은 화면에서는
     멀쩡해 보이고 폰에서만 드러난다 (실제로 그 상태로 있었다) */
  const m = await phone();
  await m.route('**/api/word?*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, hello: 3, words: [], days: [] }) }));
  await m.route('**/api/hits?*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(hits) }));
  await m.goto(BASE + '/inbox.html', { waitUntil: 'load' });
  await m.fill('#ibKey', 'secret');
  await m.click('#ibKeyForm button[type=submit]');
  await m.waitForTimeout(500);
  const over = await m.evaluate(() => [document.body.scrollWidth, document.documentElement.clientWidth]);
  ok(over[0] <= over[1], '폰에서 가로로 밀리지 않는다', over.join(' / '));
  await m.close();
}

/* ── 두 출처를 섞는다 ──────────────────────────────────
   같은 방문을 Cloudflare 비콘과 마을의 발자국이 따로 센다. 둘은 세는 기준도
   차단기에 걸리는 비율도 달라서 **더하거나 서로 나누면 안 된다.** 그래서 칸마다
   어디서 온 숫자인지 적고, 깔때기는 한쪽(발자국)만으로 세운다 —
   윗칸만 Cloudflare 것으로 바꿔 놓으면 비율이 조용히 거짓이 된다. */
if (want('발자국 — 읽는 화면')) {
  const p = await desktop();
  const d = (back, o) => ({
    day: new Date(Date.now() - back * 86400000).toISOString().slice(0, 10), ...o });
  const body = {
    ok: true,
    days: [d(0, { visit: 9, people: 6, view: 3, say: 2, sent: 1, list: 4, tour: 1,
                  ref: { '-': 4, 'google.com': 2 } }),
           ...Array.from({ length: 29 }, (_, i) => d(i + 1, {}))],
    recent: [{ at: new Date().toISOString(), from: 'google.com' }],
    cf: { ok: true,
      days: [{ day: d(0, {}).day, views: 31, visits: 20 }],
      ref: { 'google.com': 12, '-': 8 },
      country: { 'South Korea': 18, Japan: 2 },
      device: { mobile: 14, desktop: 6 } },
  };
  await p.route('**/api/word?*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, words: [], hello: 3, days: [] }) }));
  await p.route('**/api/hits?*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
  await p.goto(BASE + '/inbox.html', { waitUntil: 'load' });
  await p.fill('#ibKey', 'secret');
  await p.click('#ibKeyForm button[type=submit]');
  await p.waitForTimeout(500);
  await p.click('#ibTabs button[data-days="7"]');
  await p.waitForTimeout(200);

  const tiles = await p.$$eval('#ibTiles .ib-tile', (ns) => ns.map((n) =>
    [n.querySelector('b').textContent, n.querySelector('span').textContent]));
  ok(tiles[0][0] === '20' && tiles[1][0] === '31',
    '윗줄은 Cloudflare 숫자로 선다 (차단기에 덜 걸리는 쪽)', JSON.stringify(tiles));
  ok((await p.textContent('#ibSrcTop')).includes('Cloudflare'),
    '그렇다고 바로 아래 줄에 적혀 있다', await p.textContent('#ibSrcTop'));

  /* **깔때기는 한쪽만으로 세운다.** 윗칸만 Cloudflare(20)로 바꾸면 그 아래
     발자국 숫자(3·2·1)와의 비율이 통째로 거짓이 된다 */
  const top = await p.$eval('#ibFunnel .ib-step:first-child', (n) => [
    n.querySelector('.ib-step-top span').textContent,
    n.querySelector('.ib-step-top b').textContent]);
  ok(top[1] === '6번', '깔때기 맨 윗칸은 발자국 숫자 그대로다', JSON.stringify(top));
  ok(top[0] !== tiles[0][1],
    '윗줄 타일과 이름이 달라야 한다 (숫자가 다른데 같은 말이면 하나가 틀린 것처럼 보인다)',
    `${top[0]} / ${tiles[0][1]}`);

  const ref = await p.$$eval('#ibRef .ib-step', (ns) => ns.map((n) => [
    n.querySelector('.ib-step-top span').textContent,
    n.querySelector('.ib-step-top b').textContent]));
  ok(ref[0][0] === 'google.com' && ref[0][1] === '12번',
    '「어디서 들어왔나」도 Cloudflare 것을 쓴다', JSON.stringify(ref));
  ok(ref.some((r) => r[0] === '바로 들어옴'),
    '빈 referrer는 발자국과 같은 말로 선다', JSON.stringify(ref));

  ok(!await p.evaluate(() => document.getElementById('ibExtra').hidden),
    'Cloudflare만 아는 칸이 열린다');
  /* 안쪽 절의 표제가 규칙을 못 받아 혼자 커져 있었다 — 눈에만 보이는 종류라
     고쳐 놓고도 다음에 또 밟는다 */
  const sizes = await p.$$eval('#ibFoot h2', (ns) => [...new Set(ns.map((n) =>
    getComputedStyle(n).fontSize))]);
  ok(sizes.length === 1, '표제 크기가 다 같다', sizes.join(', '));
  const extra = await p.$$eval('#ibCountry .ib-step, #ibDevice .ib-step', (ns) =>
    ns.map((n) => n.querySelector('.ib-step-top span').textContent));
  ok(extra.includes('South Korea') && extra.includes('mobile'),
    '나라와 기기가 선다', JSON.stringify(extra));

  const note = await p.textContent('#ibFootNote');
  ok(note.includes('두 군데') && note.includes('더하거나'),
    '두 출처를 섞어 쓰면 안 된다고 화면에 적혀 있다', note);

  /* Cloudflare가 거절했을 때 — **왜 안 됐는지가 화면에 올라와야** 고칠 데를 안다 */
  await p.unroute('**/api/hits?*');
  await p.route('**/api/hits?*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ...body, cf: { ok: false, error: 'unknown field countryName' } }) }));
  await p.reload({ waitUntil: 'load' });
  await p.waitForTimeout(600);
  const why = await p.textContent('#ibSrcTop');
  ok(why.includes('발자국') && why.includes('countryName'),
    'Cloudflare가 거절하면 그 말이 화면에 뜬다', why);
  const t2 = await p.$eval('#ibTiles .ib-tile b', (n) => n.textContent);
  ok(t2 === '6', '그래도 발자국 숫자로 화면이 선다', t2);
  await p.close();
}

/* 발자국은 **배포된 도메인에서만** 남는다. 이 가드가 풀리면 내가 고치며 백 번
   여닫은 것이 방문자 수가 되고, 검사가 돌 때마다 /api/hit이 404로 쌓인다. */
if (want('발자국 — 읽는 화면')) {
  const p = await desktop();
  const beats = [];
  p.on('request', (r) => { if (r.url().includes('/api/hit')) beats.push(r.url()); });
  await town(p);
  await p.click('.spot[data-district="school"]'); await p.waitForTimeout(400);
  await p.click('#openList'); await p.waitForTimeout(300);
  ok(beats.length === 0, 'localhost에서는 발자국을 한 줄도 안 보낸다', beats.join(','));
  await p.close();

  /* `?gadebug`면 보내는 대신 콘솔에 찍는다 — 어느 자리에서 무엇이 나가는지
     로컬에서 그대로 보려는 것이다. 여기서 깔때기 규칙도 함께 본다 */
  const q = await desktop();
  const lines = [];
  q.on('console', (m) => { if (m.text().startsWith('[foot:off]')) lines.push(m.text()); });
  await town(q, BASE + '/?gadebug');
  await q.waitForTimeout(400);
  const got = () => lines.map((l) => JSON.parse(l.slice(l.indexOf('{'))));
  ok(got().length === 1 && got()[0].steps[0] === 'visit' && got()[0].fresh === true,
    '열면 방문 한 줄, 이 세션의 첫 방문이다', JSON.stringify(got()));

  await q.click('#openList'); await q.waitForTimeout(300);
  await q.click('#closeList'); await q.waitForTimeout(200);
  await q.click('#openList'); await q.waitForTimeout(300);
  ok(got().filter((x) => x.steps.includes('list')).length === 1,
    '같은 칸은 한 세션에 한 번만 간다 (두 번 열어도 한 줄)', JSON.stringify(got()));

  lines.length = 0;
  await town(q, BASE + '/?gadebug');     // 같은 세션에서 쪽을 다시 열었다
  await q.waitForTimeout(400);
  const again = got();
  ok(again.length === 1 && again[0].steps[0] === 'visit' && again[0].fresh === false,
    '쪽을 다시 열면 방문은 늘되 사람은 안 는다', JSON.stringify(again));
  await q.close();
}

/* ── 마을 나가는 길의 표지판 ───────────────────────────────
   다리 왼쪽, 마을 밖으로 난 길목에 선다. 누르면 다원이 제자리에서 총총 뛰어나와
   배웅하고, 남기고 싶은 말이 있는지 묻는다. 셋 중 하나를 고를 수 있다 —
   손 인사(숫자 하나) · 짧은 메시지(글) · 연락하기(메일). 하는 일이 다 다르다. */
if (head('표지판 — 배웅')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(400);

  const data = await p.evaluate(() => fetch('services.json').then((r) => r.json()));
  ok(!!data.sign && !!data.sign.sprite, '표지판이 데이터에 있다');
  ok(await p.locator('.sign-spot.sign-live').count() === 1, '지도에 표지판이 눌리는 문으로 선다');

  /* **좌표는 데이터가 정한다.** 화면에 박아 두면 다원님이 옮길 수 없다 */
  const put = await p.evaluate(() => {
    const m = document.getElementById('map').getBoundingClientRect();
    const g = document.querySelector('.sign-spot').getBoundingClientRect();
    return { x: (g.left + g.width / 2 - m.left) / m.width * 100,
             y: (g.bottom - m.top) / m.height * 100,
             w: g.width / m.width * 100 };
  });
  ok(Math.abs(put.x - data.sign.at[0]) < 1 && Math.abs(put.y - data.sign.at[1]) < 1,
    '적어 둔 자리에 선다', `${put.x.toFixed(1)}, ${put.y.toFixed(1)}`);
  ok(Math.abs(put.w - data.sign.w) < 1, '적어 둔 크기다', put.w.toFixed(1));
  /* 밑변으로 앉힌다 — `top` + `translateY(-100%)`는 iOS에서 마을을 흘러내리게 한다 */
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.sign-spot')).bottom) !== 'auto',
    '밑변으로 앉는다 (top으로 매달지 않는다)');

  /* 눌러서 배웅. **다원은 지도 위 제자리에서 나온다** — 들어올 때의 반대다 */
  const from = await p.evaluate(() => {
    const s = document.querySelector('.me-spot').getBoundingClientRect();
    return { x: s.left + s.width / 2, w: s.width };
  });
  await p.click('.sign-spot');
  await p.waitForTimeout(500);
  const mid = await p.evaluate(() => {
    const c = document.querySelector('.onb-char');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, w: r.width,
             step: getComputedStyle(c.querySelector('.onb-step')).animationName };
  });
  ok(mid !== null, '표지판을 누르면 다원이 나온다');
  ok(mid && mid.step === 'onb-step', '뛰어온다 (걸음이 걸려 있다)', mid && mid.step);
  ok(mid && mid.w > from.w, '제자리에서 나오며 커진다',
    mid && `${Math.round(from.w)} → ${Math.round(mid.w)}`);

  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  await p.waitForTimeout(400);
  ok(await p.textContent('.onb-line') === '와줘서 고마워요.', '첫 마디');
  /* **표지판을 가리지 않는다** — 눌러서 부른 것이 가려지면 무엇에 대한 대답인지
     알 수 없다. 그래서 배웅 때는 인사할 때보다 오른쪽에 선다 */
  const clear = await p.evaluate(() => {
    const c = document.querySelector('.onb-char').getBoundingClientRect();
    const g = document.querySelector('.sign-spot').getBoundingClientRect();
    return c.left > g.right - 4;
  });
  ok(clear, '표지판을 덮지 않고 옆에 선다');

  await p.click('.onb-btn.go'); await p.waitForTimeout(350);
  ok(await p.textContent('.onb-line') === '혹시 저에게 남기고 싶은 말이 있나요?', '둘째 마디');
  const btns = await p.$$eval('.onb-act .onb-btn', (n) => n.map((x) => x.textContent));
  ok(btns.join(' / ') === '인사 남기기 👋 / 짧은 메시지 남기기 / 연락하기',
    '남길 말을 셋 중에 고른다', btns.join(' / '));
  ok(await p.$eval('.onb-act a.onb-btn', (a) => a.getAttribute('href'))
    === 'mailto:' + data.profile.email, '연락하기는 메일로 간다');

  /* **셋 다 안 고르고 나갈 길이 있어야 한다.** 고르는 차례에는 아무 데나 눌러도
     안 넘어가게 해 두었으므로(덮개의 quiet), 이것이 없으면 폰에서는 갇힌다 */
  ok(await p.locator('.onb-act .onb-skip').count() === 1, '그냥 닫을 길이 있다');
  await p.click('.onb-act .onb-skip');
  await p.waitForTimeout(1800);
  ok(await p.locator('.onb-bubble').count() === 0, '그냥 둘러볼게요를 누르면 닫힌다');
  await p.close();
}

/* **배웅이 끝나면 마을이 도로 눌려야 한다.**
   한때 `bye()`와 `greeter()`가 덮개를 하나씩 만들어 둘이 됐고, 끝날 때 뒤엣것만
   치워졌다. 남은 덮개는 화면 전체를 덮는 투명한 판이라 **마을이 통째로 안 눌렸다** —
   아무것도 안 보이는데 아무것도 안 되는, 제일 알아채기 어려운 고장이었다. */
if (head('표지판 — 배웅이 끝나면 마을이 도로 눌린다')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(400);

  await p.click('.sign-spot');
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  await p.waitForTimeout(300);
  ok(await p.locator('.onb-scrim').count() === 1, '덮개는 하나만 선다 (둘이 되면 하나가 미아가 된다)',
    String(await p.locator('.onb-scrim').count()));

  await p.click('.onb-btn.go'); await p.waitForTimeout(350);      // 둘째 마디
  await p.click('.onb-act .onb-skip'); await p.waitForTimeout(1900);

  ok(await p.locator('.onb-scrim').count() === 0, '끝나면 덮개가 하나도 안 남는다',
    String(await p.locator('.onb-scrim').count()));
  /* 화면 한가운데에 무엇이 있나 — 안내 것이 남아 있으면 그것이 다 받아먹는다 */
  const top = await p.evaluate(() => {
    const n = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return n ? (n.className || n.tagName) : '';
  });
  ok(!String(top).includes('onb'), '화면 한가운데를 마을이 도로 받는다', String(top));

  /* 말이 아니라 실제로 눌러 본다 — 배웅 전과 똑같이 열려야 한다 */
  await p.click('#openList'); await p.waitForTimeout(500);
  ok(await p.locator('#modal:not([hidden])').count() === 1, '목록이 도로 열린다');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.click('.sign-spot'); await p.waitForTimeout(600);
  ok(await p.locator('.onb-char').count() === 1, '표지판도 다시 눌린다 (한 번 쓰고 죽지 않는다)');
  await p.close();
}

if (head('표지판 — 손 인사')) {
  const p = await desktop();
  /* 서버는 가로채서 대신 답한다 — 검사가 진짜 KV에 인사를 쌓으면 안 된다 */
  let sent = 0;
  await p.route('**/api/wave', (r) => {
    sent++;
    return r.fulfill({ contentType: 'application/json', body: '{"ok":true,"count":42}' });
  });
  await town(p);
  await p.waitForTimeout(400);
  await p.click('.sign-spot');
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  await p.waitForTimeout(400);
  await p.click('.onb-btn.go'); await p.waitForTimeout(350);
  await p.click('.onb-btn.go');            // 인사 남기기 👋
  await p.waitForTimeout(250);

  /* **글이 아니라 숫자다.** 남길 말이 없는 사람도 다녀갔다는 말은 하고 싶을 수 있고,
     그 말에 폼을 세우면 아무도 안 한다 */
  ok(await p.locator('.onb-wave').count() > 0, '손이 떠오른다');
  const up = await p.evaluate(() => {
    const w = document.querySelector('.onb-wave');
    const btn = [...document.querySelectorAll('.onb-btn')].find((b) => b.textContent.includes('인사'));
    return { name: getComputedStyle(w).animationName, fixed: getComputedStyle(w).position };
  });
  ok(up.name === 'onb-wave-up' && up.fixed === 'fixed', '위로 떠오르는 몸짓이다', JSON.stringify(up));
  ok(sent === 1, '서버에 한 번 셌다고 알린다', `${sent}번`);
  ok((await p.textContent('.onb-line')).includes('인사 받았어요'), '받았다고 말해 준다',
    await p.textContent('.onb-line'));

  /* 떠오른 손은 스스로 사라진다 — 안 걷으면 화면에 쌓인다 */
  await p.waitForTimeout(2200);
  ok(await p.locator('.onb-wave').count() === 0, '떠오른 손은 스스로 걷힌다');

  /* **인사만 남기고 나면 마을이 도로 눌려야 한다.** 여기는 무엇을 고르라고 묻는
     자리가 아니라 받았다고 알리는 자리인데, 나가는 문이 「닫기」 하나뿐이라
     그것을 못 찾으면 마을 전체가 죽었다 — 덮개는 투명해서 무엇이 막는지도
     안 보이고, 폰에는 Esc도 없다(2026-08-27, 쓰는 사람이 겪었다).
     이제 가만히 둬도 스스로 걷힌다 — 위에서 이미 2.2초를 기다렸다. */
  await p.waitForTimeout(600);
  const after = await p.evaluate(() => {
    const m = document.getElementById('map').getBoundingClientRect();
    const at = document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2);
    return { scrims: document.querySelectorAll('.onb-scrim').length,
             at: at ? (at.className || at.tagName) : null };
  });
  ok(after.scrims === 0, '가만히 둬도 덮개가 스스로 걷힌다', `덮개 ${after.scrims}장`);
  ok(!/onb-/.test(after.at || ''), '화면 한가운데를 마을이 도로 받는다', after.at);
  await p.click('.spot[data-district="school"]', { timeout: 3000 });
  await p.waitForTimeout(300);
  ok(await p.locator('.pop').count() > 0, '인사를 남긴 뒤에도 구역이 눌린다');
  await p.close();
}

/* **인사한 뒤에는 아무 데나 눌러도 닫힌다.** 스스로 걷히기를 기다리지 않고
   화면을 눌러 빠져나오는 길도 있어야 한다 — 그게 사람이 먼저 하는 일이다.
   다만 **고르는 차례는 그대로 잠겨 있다**(거기서는 골라야 한다). */
if (head('표지판 — 인사 뒤에는 아무 데나 눌러도 닫힌다')) {
  const p = await desktop();
  await p.route('**/api/wave', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{"ok":true,"count":1}' }));
  await town(p);
  await p.waitForTimeout(400);
  await p.click('.sign-spot');
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  await p.waitForTimeout(400);
  await p.click('.onb-btn.go'); await p.waitForTimeout(350);

  /* 고르는 차례 — 덮개를 눌러도 안 닫힌다 */
  await p.evaluate(() => document.querySelector('.onb-scrim').click());
  await p.waitForTimeout(300);
  ok(await p.locator('.onb-scrim').count() === 1,
    '고르는 차례에는 아무 데나 눌러도 안 닫힌다 (셋 중 하나를 골라야 한다)');

  await p.click('.onb-btn.go');            // 인사 남기기 👋
  await p.waitForTimeout(400);
  ok(await p.locator('.onb-scrim').count() === 1, '인사 직후에는 아직 덮개가 있다');
  await p.evaluate(() => document.querySelector('.onb-scrim').click());
  await p.waitForTimeout(400);
  ok(await p.locator('.onb-scrim').count() === 0,
    '인사한 뒤에는 아무 데나 누르면 닫힌다 (스스로 걷히기를 기다리지 않아도 된다)');
  await p.close();
}

if (head('표지판 — 짧은 메시지')) {
  const p = await desktop();
  await town(p);
  await p.waitForTimeout(400);
  await p.click('.sign-spot');
  await p.waitForSelector('.onb-bubble', { timeout: 5000 });
  await p.waitForTimeout(400);
  await p.click('.onb-btn.go'); await p.waitForTimeout(350);
  await p.evaluate(() => {
    [...document.querySelectorAll('.onb-btn')].find((b) => b.textContent.includes('짧은')).click();
  });
  await p.waitForTimeout(400);
  /* **창을 먼저 연다.** 다원이 걸어 돌아가는 것을 기다렸다 열면 누른 사람은
     그동안 아무 일도 안 일어난 줄 안다 */
  ok(!await p.evaluate(() => document.getElementById('sayModal').hidden),
    '「제작자에게 한마디」 창이 곧바로 열린다');
  ok(await p.locator('#sayForm textarea').count() === 1, '이미 있는 그 창이다 (새로 만들지 않는다)');
  await p.close();
}

/* ── 마무리 ─────────────────────────────────────────────── */
if (head('JS 오류')) {
  ok(errors.length === 0, '콘솔 오류 없음', errors.slice(0, 3).join(' / '));
}

await browser.close();
if (server) server.kill();
// 부분만 돌았으면 그렇다고 말한다 — 「통과」라는 말이 전부를 뜻하지 않게
console.log(`\n${fail ? '❌' : '✅'}  통과 ${pass} · 실패 ${fail}`
  + (skipped ? `  (${skipped}개 절 건너뜀 — 푸시 전에는 인자 없이 한 번 돌릴 것)` : '') + '\n');
process.exit(fail ? 1 : 0);
