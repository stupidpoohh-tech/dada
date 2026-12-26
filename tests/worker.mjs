/* worker.js 검사 — 「제작자에게 한마디」를 받는 서버.
 *
 * 브라우저 검사(smoke.mjs)와 달리 여기는 **모듈을 그대로 불러 fetch()를 부른다.**
 * wrangler를 깔지 않아도 되고, KV도 Map 하나로 흉내 낼 수 있다.
 *
 *   node tests/worker.mjs
 */
import worker, { TownStats } from '../worker.js';

let pass = 0, fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}${detail ? '  → ' + detail : ''}`); }
};
const head = (t) => console.log(`\n── ${t} ${'─'.repeat(Math.max(0, 46 - t.length))}`);

/** KV 흉내. put/get/list만 쓴다. expirationTtl은 받아만 두고 무시한다 */
const fakeKV = () => {
  const m = new Map();
  return {
    _m: m,
    async put(k, v) { m.set(k, v); },
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async list({ prefix = '', limit = 1000 } = {}) {
      const keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit);
      return { keys: keys.map((name) => ({ name })) };
    },
  };
};

const post = (body, headers = {}) => new Request('https://x/api/word', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
const call = (req, env) => worker.fetch(req, env);

/* ── 1. 남긴 말이 실제로 쌓이는가 ─────────────────────── */
head('한마디 남기기');
{
  const env = { WORDS: fakeKV() };
  const res = await call(post({ text: '마을 예뻐요', name: '지나가던 사람' }), env);
  const out = await res.json();
  ok(res.status === 200 && out.ok === true, '남기면 200 · ok', JSON.stringify(out));

  const keys = [...env.WORDS._m.keys()].filter((k) => k.startsWith('w:'));
  ok(keys.length === 1, '한 줄이 KV에 쌓인다', String(keys.length));
  const saved = JSON.parse(env.WORDS._m.get(keys[0]));
  ok(saved.text === '마을 예뻐요' && saved.name === '지나가던 사람',
    '적은 그대로 담긴다', JSON.stringify(saved));
  ok(/^\d{4}-\d{2}-\d{2}T/.test(saved.at), '남긴 시각이 함께 담긴다', saved.at);
}

/* ── 2. 최신순으로 나오는가 ────────────────────────────
   KV의 list는 키 사전순이다. 시각을 그대로 키에 넣으면 오래된 것부터 나와
   나중에 뒤집어야 하므로, 키를 「역순 시각」으로 만들어 두었다. */
head('최신순 정렬');
{
  const env = { WORDS: fakeKV(), ADMIN_KEY: 'zzz' };
  await call(post({ text: '첫째' }), env);
  await new Promise((r) => setTimeout(r, 5));
  await call(post({ text: '둘째' }), env);
  await new Promise((r) => setTimeout(r, 5));
  await call(post({ text: '셋째' }), env);

  const res = await call(new Request('https://x/api/word?key=zzz'), env);
  const out = await res.json();
  ok(out.ok && out.count === 3, '세 줄이 다 나온다', JSON.stringify(out.count));
  ok(out.words.map((w) => w.text).join(',') === '셋째,둘째,첫째',
    '최근에 남긴 것이 맨 위다', out.words.map((w) => w.text).join(','));
}

/* ── 3. 읽기는 열쇠가 있어야 한다 ────────────────────── */
head('읽기 잠금');
{
  const env = { WORDS: fakeKV(), ADMIN_KEY: 'secret' };
  await call(post({ text: '비밀' }), env);

  ok((await call(new Request('https://x/api/word'), env)).status === 403,
    '열쇠 없이는 못 읽는다');
  ok((await call(new Request('https://x/api/word?key=틀림'), env)).status === 403,
    '틀린 열쇠로도 못 읽는다');
  ok((await call(new Request('https://x/api/word?key=secret'), env)).status === 200,
    '맞는 열쇠로는 읽힌다');

  // **설정 안 된 자물쇠는 열린 자물쇠다.** 시크릿을 안 넣었으면 아무에게도 안 준다
  const noKey = { WORDS: fakeKV() };
  const res = await call(new Request('https://x/api/word?key='), noKey);
  ok(res.status === 503, 'ADMIN_KEY가 없으면 읽기가 아예 막힌다', String(res.status));
}

/* ── 4. 빈 말·긴 말 ────────────────────────────────────
   길다고 통째로 버리지 않는다 — 길게 쓴 사람의 글을 버리는 것보다 자르는 게 낫다 */
head('빈 말 · 긴 말');
{
  const env = { WORDS: fakeKV(), ADMIN_KEY: 'k' };
  ok((await call(post({ text: '   ' }), env)).status === 400, '빈 말은 거절한다');

  await call(post({ text: '가'.repeat(3000), name: '나'.repeat(200) }), env);
  const res = await call(new Request('https://x/api/word?key=k'), env);
  const w = (await res.json()).words[0];
  ok(w.text.length === 1000, '긴 말은 1000자에서 자른다', String(w.text.length));
  ok(w.name.length === 40, '긴 이름은 40자에서 자른다', String(w.name.length));
}

/* ── 5. 봇이 채우는 칸 ─────────────────────────────────
   거절하면 봇이 다른 방법을 찾는다. 받은 척하고 버린다 */
head('봇 걸러내기');
{
  const env = { WORDS: fakeKV() };
  const res = await call(post({ text: '광고입니다', hp: 'http://spam' }), env);
  ok(res.status === 200 && (await res.json()).ok === true, '봇에게는 받은 척한다');
  ok([...env.WORDS._m.keys()].filter((k) => k.startsWith('w:')).length === 0,
    '실제로는 쌓이지 않는다');
}

/* ── 6. 도배 막기 ──────────────────────────────────────
   같은 IP에서 1분에 세 번까지. 네 번째는 429 */
head('도배 막기');
{
  const env = { WORDS: fakeKV() };
  const ip = { 'cf-connecting-ip': '1.2.3.4' };
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await call(post({ text: '또' + i }, ip), env)).status);
  ok(codes.slice(0, 3).every((c) => c === 200), '세 번까지는 받는다', codes.join(','));
  ok(codes.slice(3).every((c) => c === 429), '네 번째부터 막는다', codes.join(','));

  // 다른 사람은 막히지 않는다 — IP별로 따로 센다
  const other = (await call(post({ text: '남' }, { 'cf-connecting-ip': '5.6.7.8' }), env)).status;
  ok(other === 200, '다른 IP는 그대로 받는다', String(other));
}

/* ── 7. KV가 아직 안 붙었을 때 ─────────────────────────
   **조용히 성공한 척하면 안 된다.** 방문자는 남겼다고 믿고 나는 못 받는다 */
head('KV가 없을 때');
{
  const res = await call(post({ text: '안녕' }), {});
  const out = await res.json();
  ok(res.status === 503 && out.ok === false, '받을 수 없으면 그렇다고 말한다', String(res.status));
  ok(typeof out.message === 'string' && out.message.length > 0,
    '방문자에게 보여 줄 말이 함께 온다', out.message);
}

/* ── 8. 마을은 그대로 정적이다 ─────────────────────────
   /api/word 말고는 손대지 않고 에셋으로 넘긴다. 여기가 새면 지도가 안 뜬다 */
head('나머지는 에셋으로');
{
  let asked = null;
  const env = { ASSETS: { fetch: (req) => { asked = req.url; return new Response('map'); } } };
  for (const path of ['/', '/list.html', '/app.js', '/assets/map/town-web.jpg', '/game/']) {
    asked = null;
    const res = await call(new Request('https://x' + path), env);
    if (!(asked === 'https://x' + path && res.status === 200)) {
      ok(false, `${path}가 에셋으로 넘어간다`, String(asked));
    }
  }
  ok(true, '지도·목록·그림·안내서가 전부 에셋으로 넘어간다');

  const noWave = await call(new Request('https://x/api/wave', { method: 'GET' }), env);
  ok(noWave.status === 405, '/api/wave는 POST만 받는다', String(noWave.status));

  const bad = await call(new Request('https://x/api/word', { method: 'DELETE' }), env);
  ok(bad.status === 405, '/api/word는 POST·GET만 받는다', String(bad.status));
}

/* ── 손 인사 ────────────────────────────────────────────────
   글이 아니라 숫자다. 남길 말이 없는 사람도 「다녀갔다」는 말은 하고 싶을 수
   있고, 그 말에 폼을 세우면 아무도 안 한다. */
head('손 인사');
{
  const env = { WORDS: fakeKV(), ADMIN_KEY: 'secret' };
  const wave = (ip) => call(new Request('https://x/api/wave', {
    method: 'POST', headers: ip ? { 'cf-connecting-ip': ip } : {},
  }), env);

  const a = await (await wave('1.1.1.1')).json();
  ok(a.ok === true && a.count === 1, '한 번 누르면 하나가 센다', JSON.stringify(a));
  const b = await (await wave('2.2.2.2')).json();
  ok(b.count === 2, '다른 사람이 누르면 그날 수가 는다', String(b.count));

  /* 날짜별로 센다 — 통짜 하나면 같은 순간에 둘이 누를 때 하나가 덮여 사라진다 */
  const today = new Date().toISOString().slice(0, 10);
  ok((await env.WORDS.get('v:' + today)) === '2', `날짜별로 쌓인다 (v:${today})`);

  /* 도배는 글과 같은 빗장으로 막는다 — 누르고 있으면 하루치가 순식간에 는다 */
  await wave('3.3.3.3'); await wave('3.3.3.3'); await wave('3.3.3.3');
  const over = await wave('3.3.3.3');
  ok(over.status === 429, '한 사람이 1분에 세 번까지다', String(over.status));

  /* 글과 숫자를 따로 보러 다니게 하지 않는다 */
  const desk = await (await call(new Request('https://x/api/word?key=secret'), env)).json();
  ok(desk.hello === 5 && Array.isArray(desk.days) && desk.days[0].day === today,
    '관리자 화면에서 글과 함께 인사 수도 준다', JSON.stringify({ hello: desk.hello, days: desk.days }));

  const none = await call(new Request('https://x/api/wave', { method: 'POST' }), { });
  ok(none.status === 503, 'KV가 없으면 조용히 삼키지 않고 503으로 말한다', String(none.status));
}


/* ── 알림 ─────────────────────────────────────────────
   받아 두기만 하면 아무도 모른다. 글이 들어오는 그 순간 알림을 하나 쏜다.
   **알림이 실패해도 방문자에게는 성공**이어야 한다 — 남긴 말은 이미 들어갔고,
   내 알림함이 막힌 것은 그 사람 잘못이 아니다. */
head('알림');
{
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url, init }); return new Response('ok'); };
  try {
    const env = { WORDS: fakeKV(), NOTIFY_URL: 'https://hook.example/abc' };
    const held = [];
    const ctx = { waitUntil: (p) => held.push(p) };

    await worker.fetch(post({ text: '잘 봤어요', name: '지나가던 사람', reply: 'a@b.co' }), env, ctx);
    await Promise.all(held);
    ok(sent.length === 1 && sent[0].url === 'https://hook.example/abc',
      '글이 들어오면 알림을 쏜다', JSON.stringify(sent.map((s) => s.url)));

    const body = JSON.parse(sent[0].init.body);
    /* Discord는 content를, Slack은 text를 읽는다 — 둘 다 담아 어느 쪽이든 그대로 받게 한다 */
    ok(body.content === body.text && body.content.includes('잘 봤어요'),
      'Discord(content)와 Slack(text)이 고치지 않고 받는다', JSON.stringify(body));
    ok(body.content.includes('지나가던 사람') && body.content.includes('a@b.co'),
      '누가 · 무엇을 · 어디로 답할지가 알림에 담긴다');

    /* 알림을 뒤로 미룬다 — 남긴 사람을 웹훅이 느린 만큼 기다리게 하지 않는다 */
    ok(held.length === 1, '알림은 waitUntil로 뒤에서 보낸다', String(held.length));

    /* ── 메일 (Resend) ──
       제목이 「새 메시지가 도착했습니다」면 열어 봐야만 알 수 있어서 아무 일도
       안 한다. 본문 첫 줄을 제목으로 올려 열지 않고도 무슨 말인지 알게 한다 */
    sent.length = 0;
    const mailEnv = { WORDS: fakeKV(), RESEND_KEY: 're_x', NOTIFY_EMAIL: 'me@dada.town' };
    const held3 = [];
    await worker.fetch(post({ text: '협업 문의드려요', name: '나라', reply: 'nara@ex.com' }),
      mailEnv, { waitUntil: (p) => held3.push(p) });
    await Promise.all(held3);
    ok(sent.length === 1 && sent[0].url === 'https://api.resend.com/emails',
      '메일 열쇠가 있으면 Resend로 보낸다', JSON.stringify(sent.map((s) => s.url)));

    const mail = JSON.parse(sent[0].init.body);
    ok(sent[0].init.headers.authorization === 'Bearer re_x', '열쇠를 헤더로 보낸다');
    ok(mail.to[0] === 'me@dada.town' && mail.subject.includes('나라')
      && mail.subject.includes('협업 문의드려요'),
      '제목만 봐도 누가 무슨 말을 했는지 안다', mail.subject);
    /* **답장받을 메일을 적었으면 그대로 「답장」이 되게 한다** — 주소를 손으로
       옮겨 적는 그 한 단계가 답장을 하느냐 마느냐를 가른다 */
    ok(mail.reply_to === 'nara@ex.com', '적어 준 메일이 답장받을 곳이 된다', mail.reply_to);
    ok(mail.text.includes('inbox.html'), '전부 보러 가는 길도 넣는다');

    /* 메일이 아닌 것(전화번호 등)을 적었으면 reply_to에 넣지 않는다 —
       엉뚱한 값이 들어가면 메일이 통째로 거절된다 */
    sent.length = 0;
    const held4 = [];
    await worker.fetch(post({ text: '전화 주세요', reply: '010-1234-5678' }), mailEnv,
      { waitUntil: (p) => held4.push(p) });
    await Promise.all(held4);
    ok(!('reply_to' in JSON.parse(sent[0].init.body)),
      '메일이 아닌 답장처는 reply_to에 넣지 않는다 (메일이 통째로 거절된다)');

    /* 둘 다 넣어 뒀으면 둘 다 나간다 */
    sent.length = 0;
    const both = { WORDS: fakeKV(), RESEND_KEY: 're_x', NOTIFY_EMAIL: 'me@dada.town',
                   NOTIFY_URL: 'https://hook.example/abc' };
    const held5 = [];
    await worker.fetch(post({ text: '둘 다' }), both, { waitUntil: (p) => held5.push(p) });
    await Promise.all(held5);
    ok(sent.length === 2, '메일과 웹훅을 둘 다 넣어 뒀으면 둘 다 간다',
      String(sent.length));

    /* 아무것도 안 넣어 뒀으면 아무 일도 없다. 알림은 있으면 좋은 것이지,
       없다고 말이 안 들어오는 것이 아니다 */
    sent.length = 0;
    const bare = { WORDS: fakeKV() };
    const res = await worker.fetch(post({ text: '조용히' }), bare, { waitUntil: () => {} });
    ok(res.status === 200 && sent.length === 0,
      '알림을 안 넣어 뒀으면 아무 데도 안 쏜다 (말은 그대로 받는다)');

    /* 열쇠만 있고 받을 주소가 없으면 보내지 않는다 — 반쪽 설정으로 500을 내지 않게 */
    sent.length = 0;
    await worker.fetch(post({ text: '반쪽' }), { WORDS: fakeKV(), RESEND_KEY: 're_x' },
      { waitUntil: () => {} });
    ok(sent.length === 0, '받을 주소가 없으면 메일을 안 보낸다');

    /* 알림 길이 죽어 있어도 남긴 사람에게는 성공이다 */
    globalThis.fetch = async () => { throw new Error('down'); };
    const env2 = { WORDS: fakeKV(), NOTIFY_URL: 'https://hook.example/dead',
                   RESEND_KEY: 're_x', NOTIFY_EMAIL: 'me@dada.town' };
    const held2 = [];
    const r2 = await worker.fetch(post({ text: '그래도 남는다' }), env2,
      { waitUntil: (p) => held2.push(p) });
    await Promise.all(held2);
    const stored = [...env2.WORDS._m.keys()].filter((k) => k.startsWith('w:'));
    ok(r2.status === 200 && stored.length === 1,
      '알림함이 막혀 있어도 남긴 말은 들어가고 방문자는 성공을 본다');
  } finally {
    globalThis.fetch = realFetch;
  }
}

/* ── 설정이 들어갔나 ───────────────────────────────────
   시크릿은 코드가 아니라 대시보드 설정이라 배포로 따라오지 않는다. 붙었는지
   확인할 길이 없으면 「넣었는데 왜 안 되지」로 한참 헤맨다. **값은 한 글자도
   내주지 않고 들어갔는지만** 말하므로 열쇠 없이 열어도 된다. */
head('설정 확인');
{
  const bare = await (await call(new Request('https://x/api/health'), {})).json();
  ok(bare.ok === true && bare.kv === false && bare.adminKey === false,
    '아무것도 없으면 전부 아니오다', JSON.stringify(bare));
  ok(bare.notify.mail === false && bare.notify.hook === false, '알림도 아니오다');

  const full = await (await call(new Request('https://x/api/health'), {
    WORDS: fakeKV(), ADMIN_KEY: 'secret',
    RESEND_KEY: 're_KEYVALUE', NOTIFY_EMAIL: 'me@dada.town', NOTIFY_URL: 'https://ex/URLVALUE',
  })).json();
  ok(full.kv && full.adminKey && full.notify.mail && full.notify.hook,
    '넣어 둔 것은 예로 나온다', JSON.stringify(full));

  /* **값은 절대 나가지 않는다.** 여기서 새면 열쇠 없이 여는 주소가 곧 열쇠가 된다 */
  const raw = JSON.stringify(full);
  /* 넣어 둔 값들을 **칸 이름과 겹치지 않는 글자**로 두고 그것이 새는지만 본다 —
     `hook` 같은 말로 찾으면 칸 이름에 걸려서 늘 실패한다 */
  ok(!raw.includes('secret') && !raw.includes('KEYVALUE')
     && !raw.includes('me@dada.town') && !raw.includes('URLVALUE'),
    '무엇이 들어 있는지는 한 글자도 내주지 않는다', raw);

  /* 메일은 열쇠와 받을 주소가 **둘 다** 있어야 나간다 — 반쪽이면 아니오다 */
  const half = await (await call(new Request('https://x/api/health'), { RESEND_KEY: 're_x' })).json();
  ok(half.notify.mail === false, '메일은 반쪽 설정이면 아니오다');

  const bad = await call(new Request('https://x/api/health', { method: 'POST' }), {});
  ok(bad.status === 405, '읽기만 되는 주소다', String(bad.status));
}

/* ── 발자국 ────────────────────────────────────────────
   `/inbox`의 숫자가 거짓말을 해도 화면에는 아무 표시가 안 난다. 깔때기가 아래로
   갈수록 넓어지거나, 내가 들여다본 것이 방문자로 잡히거나 — 몇 달 뒤 숫자를 보고
   「생각보다 잘 되네」로만 보인다. 그래서 여기서 지킨다. */
function testStats() {
  const rows = new Map();
  let alarm = null;
  const obj = new TownStats({ storage: {
    getAlarm: async () => alarm, setAlarm: async ms => { alarm = ms; },
    kv: {
      get: k => structuredClone(rows.get(k)),
      put: (k, v) => rows.set(k, structuredClone(v)),
      delete: k => rows.delete(k),
      list: () => [...rows].reverse(),
    },
  } });
  return { rows, obj, TOWN_STATS: { idFromName: s => s,
    get: () => ({ fetch: (url, init) => obj.fetch(new Request(url, init)) }) } };
}

head('동시 방문');
{
  const env = { ...testStats(), WORDS: fakeKV() };
  await Promise.all(Array.from({ length: 1000 }, (_, i) => call(new Request('https://x/api/hit', {
    method: 'POST', headers: { 'cf-connecting-ip': String(i) },
    body: JSON.stringify({ steps: ['visit'], fresh: true }),
  }), env)));
  const row = [...env.rows.values()][0];
  ok(row.counts.visit === 1000 && row.recent.length === 20 && !env.WORDS._m.size,
    '동시 방문 1,000건, 최근 20건, Workers KV 쓰기 0건');
  row.updated = 0;
  await env.obj.alarm();
  ok(!env.rows.size, '보존 기간이 지난 통계를 지운다');
}

head('발자국 — 담기');
{
  const env = { ...testStats(), WORDS: fakeKV() };
  const beat = (body, ip = '1.1.1.1') => call(new Request('https://x/api/hit', {
    method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify(body),
  }), env);

  const r = await beat({ steps: ['visit'], fresh: true, from: 'google.com' });
  ok(r.status === 200 && (await r.json()).ok === true, '한 걸음을 받는다');

  const day = [...env.rows.keys()][0];
  ok(day.startsWith('h:'), '일별 통계');
  let d = env.rows.get(day).counts;
  ok(d.visit === 1 && d.people === 1, '방문과 사람을 따로 센다', JSON.stringify(d));
  ok(d.ref && d.ref['google.com'] === 1, '들어온 곳도 같이 센다', JSON.stringify(d.ref));

  /* 같은 세션이 쪽을 하나 더 열었다 — 방문은 늘고 사람은 그대로여야 한다.
     둘을 같이 묶으면 「방문 횟수」가 늘 「다녀간 사람」과 같은 수가 된다 */
  await beat({ steps: ['visit'], fresh: false });
  d = env.rows.get(day).counts;
  ok(d.visit === 2 && d.people === 1, '이어서 연 쪽은 사람 수를 안 늘린다', JSON.stringify(d));
  ok(Object.keys(d.ref).length === 1, '들어온 곳도 세션에 한 번만 센다', JSON.stringify(d.ref));

  await beat({ steps: ['view', 'say'] });
  d = env.rows.get(day).counts;
  ok(d.view === 1 && d.say === 1, '여러 칸을 한 번에 받는다', JSON.stringify(d));

  /* 모르는 이름을 세어 주면 아무나 하루치 덩이에 쓰레기 칸을 늘릴 수 있다 */
  const junk = await beat({ steps: ['drop table', 'view'] });
  d = env.rows.get(day).counts;
  ok(junk.status === 200 && d.view === 2 && !('drop table' in d),
    '모르는 칸은 버리고 아는 것만 센다', JSON.stringify(d));
  const none = await beat({ steps: ['nope'] });
  ok(none.status === 400, '아는 칸이 하나도 없으면 400', String(none.status));

  await beat({ steps: ['visit'], fresh: true, from: 'http://evil/x:y' }, '2.2.2.2');
  ok(env.rows.get(day).recent[0].from === '-', '잘못된 호스트는 저장하지 않는다');
  ok(!JSON.stringify([...env.rows]).includes('1.1.1.1'), 'IP는 저장하지 않는다');
  ok(env.WORDS._m.size === 0, '방문 통계는 Workers KV를 쓰지 않는다');
  const nokv = await call(new Request('https://x/api/hit', { method: 'POST', body: '{}' }), {});
  ok(nokv.status === 503, '통계 바인딩이 없으면 503이다', String(nokv.status));
  const meth = await call(new Request('https://x/api/hit'), env);
  ok(meth.status === 405, '읽기로는 못 부른다', String(meth.status));
}

head('발자국 — 빗장');
{
  const env = { ...testStats(), WORDS: fakeKV() };
  const beat = (ip) => call(new Request('https://x/api/hit', {
    method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify({ steps: ['visit'] }),
  }), env);
  let last;
  for (let i = 0; i < 12; i++) last = await beat('9.9.9.9');
  ok(last.status === 429, '한 주소가 1분에 열 번을 넘기면 막는다', String(last.status));

  /* **빗장은 하는 일마다 따로다.** 글과 한 빗장을 나눠 쓰면, 마을을 둘러본 사람이
     정작 한마디를 남기려 할 때 막힌다 */
  const word = await call(new Request('https://x/api/word', {
    method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' },
    body: JSON.stringify({ text: '막히면 안 된다' }),
  }), env);
  ok(word.status === 200, '발자국이 막혀도 한마디는 들어간다', String(word.status));
}

head('발자국 — 읽기');
{
  const env = { ...testStats(), WORDS: fakeKV(), ADMIN_KEY: 'zzz' };
  await call(new Request('https://x/api/hit', {
    method: 'POST', headers: { 'cf-connecting-ip': '3.3.3.3' },
    body: JSON.stringify({ steps: ['visit', 'view'], fresh: true, from: 'dada-town.com' }),
  }), env);

  const open = await call(new Request('https://x/api/hits'), env);
  ok(open.status === 403, '열쇠 없이는 아무것도 안 준다', String(open.status));

  const res = await call(new Request('https://x/api/hits?key=zzz&days=3'), env);
  const out = await res.json();
  ok(out.ok === true && out.days.length === 3, '달라는 날수만큼 준다', String(out.days?.length));
  ok(out.days[0].visit === 1 && out.days[0].view === 1, '오늘 것이 맨 앞이다', JSON.stringify(out.days[0]));
  ok(out.days[1].visit === undefined, '아무 일도 없던 날은 빈 칸이다', JSON.stringify(out.days[1]));

  const one = out.recent[0];
  ok(out.recent.length === 1 && one.from === 'dada-town.com' && /^\d{4}-\d{2}-\d{2}T/.test(one.at),
    '최근 방문 시각과 호스트를 읽는다', JSON.stringify(one));

  /* 90일을 넘겨 부르면 그만큼 읽는다 — 한도를 안 두면 주소 하나로 KV를 긁어낼 수 있다 */
  await env.WORDS.put('h:' + out.days[0].day, JSON.stringify({ visit: 5, ref: { 'dada-town.com': 2 } }));
  const big = await (await call(new Request('https://x/api/hits?key=zzz&days=9999'), env)).json();
  ok(big.days[0].visit === 6 && big.days[0].ref['dada-town.com'] === 3, '전환일의 기존 통계도 합산한다');
  ok(big.days.length === 90, '아무리 크게 불러도 90일에서 멈춘다', String(big.days.length));

  const noKey = await call(new Request('https://x/api/hits?key=zzz'), { WORDS: fakeKV() });
  ok((await noKey.json()).error === 'no_admin_key',
    '서버에 열쇠가 없으면 읽기가 통째로 막힌다 (설정 안 된 자물쇠는 열린 자물쇠다)');
}

/* ── Cloudflare Web Analytics 섞기 ─────────────────────
   같은 방문을 두 군데서 센다. **이쪽이 안 된다고 발자국까지 막으면 안 된다** —
   토큰이 없거나 느리거나 스키마가 달라도 화면은 그대로 서야 하고, 대신 왜 안 됐는지는
   그대로 올라와야 한다(그 말이 없으면 「숫자가 안 뜬다」만 남아 고칠 데를 못 찾는다). */
head('Cloudflare 섞기');
{
  const base = { WORDS: fakeKV(), ADMIN_KEY: 'zzz' };
  const ask = (env) => call(new Request('https://x/api/hits?key=zzz&days=7'), env).then((r) => r.json());

  const off = await ask(base);
  ok(off.ok === true && off.cf.ok === false && off.cf.error === 'not_configured',
    '안 넣어 뒀으면 발자국만으로 선다', JSON.stringify(off.cf));

  /* GraphQL은 거절해도 200으로 답한다 — 칸 이름이 하나 달라도 여기로 온다 */
  const real = globalThis.fetch;
  const cfEnv = { ...base, CF_API_TOKEN: 't', CF_ACCOUNT_ID: 'a', CF_SITE_TAG: 's' };
  let sent = null;
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), init };
    return new Response(JSON.stringify({ errors: [{ message: 'unknown field countryName' }] }),
      { headers: { 'content-type': 'application/json' } });
  };
  const bad = await ask(cfEnv);
  ok(bad.ok === true && bad.cf.ok === false && bad.cf.error.includes('countryName'),
    'GraphQL이 거절하면 그 말을 그대로 올려 보낸다', JSON.stringify(bad.cf));
  ok(bad.days.length === 7, '그래도 발자국은 그대로 나온다', String(bad.days.length));

  /* **사이트를 안 집으면 계정의 다른 사이트 방문까지 한 숫자로 섞여 나온다** */
  ok(sent.init.body.includes('"site":"s"') && sent.init.body.includes('siteTag:$site'),
    '사이트 태그를 반드시 함께 묻는다', sent.init.body.slice(0, 80));
  ok(sent.init.headers.authorization === 'Bearer t', '토큰은 헤더로만 간다');

  globalThis.fetch = async () => new Response(JSON.stringify({ data: { viewer: { accounts: [{
    byDay: [
      { count: 9, sum: { visits: 6 }, dimensions: { date: '2026-10-07' } },
      { count: 4, sum: { visits: 3 }, dimensions: { date: '2026-10-06' } },
    ],
    byRef: [{ sum: { visits: 5 }, dimensions: { refererHost: 'google.com' } },
            { sum: { visits: 4 }, dimensions: { refererHost: '' } }],
    byCountry: [{ sum: { visits: 8 }, dimensions: { countryName: 'South Korea' } }],
    byDevice: [{ sum: { visits: 7 }, dimensions: { deviceType: 'mobile' } }],
  }] } } }), { headers: { 'content-type': 'application/json' } });
  const good = await ask(cfEnv);
  ok(good.cf.ok === true && good.cf.days.length === 2
     && good.cf.days[0].views === 9 && good.cf.days[0].visits === 6,
    '쪽을 연 수와 들어온 수를 갈라 준다', JSON.stringify(good.cf.days[0]));
  ok(good.cf.ref['google.com'] === 5 && good.cf.ref['-'] === 4,
    '빈 referrer는 발자국과 같은 자리(-)에 선다', JSON.stringify(good.cf.ref));
  ok(good.cf.country['South Korea'] === 8 && good.cf.device.mobile === 7,
    '나라와 기기도 함께 온다', JSON.stringify([good.cf.country, good.cf.device]));

  /* **더해서 주지 않는다.** 한 숫자로 합치면 화면에서 출처를 가를 수가 없다 */
  ok(Array.isArray(good.days) && good.days[0].visit === undefined,
    '발자국과 Cloudflare를 섞어서 주지 않는다 (섞는 자리는 화면이다)');

  globalThis.fetch = async () => { throw new Error('timeout'); };
  const dead = await ask(cfEnv);
  ok(dead.ok === true && dead.cf.error === 'unreachable',
    '못 닿아도 화면은 선다', JSON.stringify(dead.cf));

  globalThis.fetch = real;

  const h = await (await call(new Request('https://x/api/health'), cfEnv)).json();
  ok(h.cf === true, '설정 확인이 Cloudflare 쪽도 말해 준다');
  ok(!JSON.stringify(h).includes('"t"') && !JSON.stringify(h).includes('Bearer'),
    '그래도 값은 한 글자도 안 나간다', JSON.stringify(h));
  const half = await (await call(new Request('https://x/api/health'),
    { ...base, CF_API_TOKEN: 't' })).json();
  ok(half.cf === false, '셋 중 하나만 넣으면 아니오다 (조용히 안 켜지는 것을 막는다)');
}

console.log(`\n${fail ? '❌' : '✅'}  통과 ${pass} · 실패 ${fail}`);
process.exit(fail ? 1 : 0);
