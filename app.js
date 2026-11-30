// =============================================================
// 介護福祉士 合格ノート - アプリ本体
// 画面の切り替え・クイズの進行・学習記録の保存などを担当します。
// =============================================================
(function () {
  'use strict';

  // ---------- 科目とパートの定義 ----------
  // part: 第38回からのパート合格制度での区分（A:60問 / B:45問 / C:20問）
  const SUBJECTS = [
    { id: 'songen',   name: '人間の尊厳と自立',             short: '尊厳と自立',   part: 'A' },
    { id: 'ningen',   name: '人間関係とコミュニケーション', short: '人間関係',     part: 'A' },
    { id: 'shakai',   name: '社会の理解',                   short: '社会の理解',   part: 'A' },
    { id: 'kihon',    name: '介護の基本',                   short: '介護の基本',   part: 'A' },
    { id: 'comm',     name: 'コミュニケーション技術',       short: 'コミュ技術',   part: 'A' },
    { id: 'seikatsu', name: '生活支援技術',                 short: '生活支援',     part: 'A' },
    { id: 'kokoro',   name: 'こころとからだのしくみ',       short: 'こころとからだ', part: 'B' },
    { id: 'hattatsu', name: '発達と老化の理解',             short: '発達と老化',   part: 'B' },
    { id: 'ninchi',   name: '認知症の理解',                 short: '認知症',       part: 'B' },
    { id: 'shogai',   name: '障害の理解',                   short: '障害',         part: 'B' },
    { id: 'iryo',     name: '医療的ケア',                   short: '医療的ケア',   part: 'B' },
    { id: 'katei',    name: '介護過程',                     short: '介護過程',     part: 'C' },
    { id: 'sogo',     name: '総合問題',                     short: '総合問題',     part: 'C' }
  ];
  // line: 第38回試験のパート合格基準点（参考値。毎年変わります）
  const PARTS = {
    A: { name: 'Aパート', total: 60, line: 32.23 },
    B: { name: 'Bパート', total: 45, line: 20.43 },
    C: { name: 'Cパート', total: 20, line: 11.33 }
  };
  // 「忘れかけた頃に再出題」の間隔（日）。正解するたびに箱が1つ進み、間違えると0に戻る
  const INTERVALS = [1, 1, 3, 7, 14, 30];
  // 本番は125問を220分 → 1問あたり約105秒
  const SEC_PER_Q = 105;

  const TERMS = window.KAIGO_TERMS || [];
  const QUESTIONS = (window.KAIGO_QUESTIONS || []).concat(window.KAIGO_QUESTIONS_MORE || [], window.KAIGO_QUESTIONS_LAW || []);
  const subjById = {};
  SUBJECTS.forEach(function (s) { subjById[s.id] = s; });

  // ---------- 学習記録の保存（スマホのブラウザ内に保存） ----------
  const KEY = 'kaigo-study-v1';
  function defaultState() {
    // look: 吹き出しで調べた記録 / kako: 過去問の解答途中・採点の記録
    return { q: {}, t: {}, fav: [], streak: { last: null, count: 0 }, examDate: '', mocks: [], log: {}, rate: 1, look: {}, kako: {} };
  }
  // 古い形式の記録を今の形式に直す（旧・用語集 g1 → 単語帳 id 201）
  function migrate(st) {
    if (Array.isArray(st.gsave)) {
      st.gsave.forEach(function (uid) {
        const id = 200 + Number(String(uid).slice(1));
        if (st.fav.indexOf(id) < 0) st.fav.push(id);
      });
      delete st.gsave;
    }
    Object.keys(st.look).forEach(function (uid) {
      if (uid[0] !== 'g') return;
      const nu = 't' + (200 + Number(uid.slice(1))), a = st.look[uid], b = st.look[nu];
      st.look[nu] = b ? { n: a.n + b.n, last: a.last > b.last ? a.last : b.last } : a;
      delete st.look[uid];
    });
    // 旧・解答用紙方式の途中データ（ans: 1〜5）→ 本番形式の途中データ（picks: 0〜4）
    Object.keys(st.kako).forEach(function (id) {
      const d = st.kako[id] && st.kako[id].draft;
      if (d && d.ans && !d.mode) {
        const picks = {};
        Object.keys(d.ans).forEach(function (n) { picks[n] = d.ans[n] - 1; });
        st.kako[id].draft = { mode: 'kakoE', label: d.label + '（本番形式）', nums: d.nums, picks: picks, idx: 0, timeLeft: null };
      }
    });
    return st;
  }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? migrate(Object.assign(defaultState(), JSON.parse(raw))) : defaultState();
    } catch (e) { return defaultState(); }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toast('記録を保存できませんでした'); }
  }
  let S = load();

  // ---------- 日付の道具 ----------
  function ymd(d) {
    const z = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }
  function today() { return ymd(new Date()); }
  function parse(str) { const p = str.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(str, n) { const d = parse(str); d.setDate(d.getDate() + n); return ymd(d); }
  function diffDays(a, b) { // b − a（日数）
    const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
  }
  function fmtDate(str) { const d = parse(str); return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + '日月火水木金土'[d.getDay()] + '）'; }

  // ---------- 小さな道具 ----------
  function h(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  // 検索用：全角半角・カタカナひらがな・大文字小文字の違いをなくす
  function norm(s) {
    return String(s).normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0x60);
    });
  }
  function pct(n) { return Math.round(n) + '%'; }
  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2000);
  }
  const main = document.getElementById('main');
  function render(html) { hidePop(); main.innerHTML = html; window.scrollTo(0, 0); }
  function fmtShort(str) { const d = parse(str); return (d.getMonth() + 1) + '/' + d.getDate(); }

  // =============================================================
  // 💬 吹き出し用の辞書（単語帳の用語から作る）
  // =============================================================
  // 単語帳の見出しから、文章中で探す短い言葉を作る
  // 例）「ADL（Activities of Daily Living：日常生活動作）」→「ADL」「日常生活動作」
  //     「健側・患側」→「健側」「患側」
  function termKeys(x) {
    if (x.keys) return x.keys.slice();
    const m = x.term.match(/^(.*?)（(.*)）$/);
    const keys = (m ? m[1] : x.term).split('・');
    if (m) keys.push(m[2].indexOf('：') >= 0 ? m[2].split('：').pop() : m[2]);
    return keys;
  }
  const ENTRIES = TERMS.map(function (x) {
    return { uid: 't' + x.id, id: x.id, title: x.term, read: x.read || '', mean: x.mean, s: x.s, keys: termKeys(x) };
  });
  const ENT = {}, KEYMAP = {};
  ENTRIES.forEach(function (e) {
    ENT[e.uid] = e;
    e.keys = e.keys.map(function (k) { return k.trim(); }).filter(function (k) { return k.length >= 2; });
    e.keys.forEach(function (k) { if (!KEYMAP[k]) KEYMAP[k] = e.uid; });
    e.sortKey = norm(e.read || e.title);
  });
  // 長い言葉から先に探す（「被保険者」の中の「保険者」に誤って反応しないように）
  const KEY_RE = (function () {
    const ks = Object.keys(KEYMAP).sort(function (a, b) { return b.length - a.length; });
    if (!ks.length) return null;
    return new RegExp(ks.map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|'), 'g');
  })();
  // 文章中の専門用語に点線の下線を付ける（同じ用語は1つの文章につき最初の1回だけ）
  function linkify(text, selfUid) {
    text = String(text == null ? '' : text);
    if (!KEY_RE) return h(text);
    const used = {};
    let out = '', last = 0, m;
    KEY_RE.lastIndex = 0;
    while ((m = KEY_RE.exec(text))) {
      const uid = KEYMAP[m[0]];
      out += h(text.slice(last, m.index));
      if (uid !== selfUid && !used[uid]) {
        used[uid] = true;
        out += '<span class="gl" data-g="' + uid + '">' + h(m[0]) + '</span>';
      } else out += h(m[0]);
      last = m.index + m[0].length;
    }
    return out + h(text.slice(last));
  }
  // 吹き出しの☆は単語帳の☆お気に入りと共通
  function isSaved(uid) { return S.fav.indexOf(+uid.slice(1)) >= 0; }
  function toggleSaved(uid) {
    const id = +uid.slice(1), i = S.fav.indexOf(id);
    if (i >= 0) S.fav.splice(i, 1); else S.fav.push(id);
    save();
  }

  // ---------- 吹き出しの表示 ----------
  const pop = document.getElementById('pop');
  let popAnchor = null;
  function hidePop() {
    pop.style.display = 'none';
    if (popAnchor) popAnchor.classList.remove('on');
    popAnchor = null;
  }
  function showPop(anchor) {
    const e = ENT[anchor.dataset.g];
    if (!e) return;
    const r = anchor.getBoundingClientRect(); // 中身を書き換える前に位置を測る
    // 調べた記録を残す
    const lk = S.look[e.uid] || { n: 0, last: null };
    lk.n++; lk.last = today();
    S.look[e.uid] = lk; save();

    if (popAnchor) popAnchor.classList.remove('on');
    popAnchor = anchor; anchor.classList.add('on');
    const inSession = session && !session.finished;
    pop.innerHTML =
      '<button class="p-close" aria-label="閉じる" onclick="App.hidePop()">✕</button>' +
      '<div class="p-title">' + h(e.title) + '</div>' +
      (e.read ? '<div class="p-read">' + h(e.read) + '</div>' : '') +
      '<div class="p-mean">' + linkify(e.mean, e.uid) + '</div>' +
      '<div class="p-actions">' +
        '<button class="btn small secondary" onclick="App.speakEntry(\'' + e.uid + '\')">🔊 読み上げ</button>' +
        '<button class="btn small secondary" id="pop-save" onclick="App.popSave(\'' + e.uid + '\')">' + (isSaved(e.uid) ? '★ 保存済み' : '☆ 保存') + '</button>' +
        (inSession ? '' : '<button class="btn small ghost" onclick="App.openTerm(' + e.id + ')">単語帳で見る</button>') +
      '</div>';
    const vw = document.documentElement.clientWidth;
    const w = Math.min(340, vw - 16);
    pop.style.width = w + 'px';
    pop.style.display = 'block';
    const ph = pop.offsetHeight;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8));
    // 下に入りきらなければ上に出す（下のタブに隠れないように）
    const below = r.bottom + 10 + ph <= window.innerHeight - 70 || r.top - 10 - ph < 8;
    pop.className = 'pop ' + (below ? 'below' : 'above');
    pop.style.left = (left + window.scrollX) + 'px';
    pop.style.top = ((below ? r.bottom + 10 : r.top - 10 - ph) + window.scrollY) + 'px';
    pop.style.setProperty('--ax', Math.max(14, Math.min(w - 14, r.left + r.width / 2 - left)) + 'px');
  }

  // ---------- 読み上げ（スマホ標準の音声合成を使用・無料） ----------
  function speak(text) {
    if (!('speechSynthesis' in window)) { toast('この端末は読み上げに対応していません'); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    u.rate = S.rate || 1;
    const v = speechSynthesis.getVoices().find(function (v) { return v.lang && v.lang.indexOf('ja') === 0; });
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }

  // ---------- 学習記録の計算 ----------
  function markStudied() {
    const t = today(), st = S.streak;
    if (st.last === t) return;
    st.count = (st.last && diffDays(st.last, t) === 1) ? st.count + 1 : 1;
    st.last = t;
  }
  function currentStreak() {
    const st = S.streak;
    if (!st.last) return 0;
    return diffDays(st.last, today()) <= 1 ? st.count : 0;
  }
  function recordAnswer(qid, ok) {
    const t = today();
    const r = S.q[qid] || { c: 0, w: 0, box: 0, due: null, last: null, lastOk: null };
    if (ok) { r.c++; r.box = Math.min(r.box + 1, INTERVALS.length - 1); }
    else { r.w++; r.box = 0; }
    r.due = addDays(t, INTERVALS[r.box]);
    r.last = t; r.lastOk = ok;
    S.q[qid] = r;
    S.log[t] = (S.log[t] || 0) + 1;
    markStudied();
    save();
  }
  // 復習すべき問題：前回まちがえた問題 ＋ 再出題日が来た問題
  function reviewList() {
    const t = today();
    return ALLQ.filter(function (q) {
      const r = S.q[q.id];
      return r && (r.lastOk === false || r.due <= t);
    }).sort(function (a, b) {
      const ra = S.q[a.id], rb = S.q[b.id];
      if (ra.lastOk !== rb.lastOk) return ra.lastOk === false ? -1 : 1;
      return ra.due < rb.due ? -1 : 1;
    });
  }
  // 定着度：各問題の「箱」の進み具合（3回連続正解で100%）の平均
  function mastery(qs) {
    if (!qs.length) return 0;
    let sum = 0;
    qs.forEach(function (q) { const r = S.q[q.id]; if (r) sum += Math.min(r.box, 3) / 3; });
    return sum / qs.length * 100;
  }
  function accuracy(qs) {
    let c = 0, w = 0;
    qs.forEach(function (q) { const r = S.q[q.id]; if (r) { c += r.c; w += r.w; } });
    return c + w ? c / (c + w) * 100 : null;
  }
  function qsOfSubj(sid) { return QUESTIONS.filter(function (q) { return q.s === sid; }); }
  function qsOfPart(p) { return QUESTIONS.filter(function (q) { return subjById[q.s].part === p; }); }
  function termCounts(list) {
    const c = { 2: 0, 1: 0, 0: 0, n: 0 };
    list.forEach(function (x) { const st = S.t[x.id]; if (st === undefined) c.n++; else c[st]++; });
    return c;
  }

  // ---------- レーダーチャート（クモの巣グラフ）を描く ----------
  function radarSVG(values, labels) {
    const cx = 180, cy = 170, R = 105, n = values.length;
    function pt(i, r) {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    }
    let g = '';
    [25, 50, 75, 100].forEach(function (lv) {
      const pts = [];
      for (let i = 0; i < n; i++) pts.push(pt(i, R * lv / 100).join(','));
      g += '<polygon points="' + pts.join(' ') + '" style="fill:none;stroke:var(--line);stroke-width:1"/>';
    });
    for (let i = 0; i < n; i++) {
      const p = pt(i, R);
      g += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0] + '" y2="' + p[1] + '" style="stroke:var(--line);stroke-width:1"/>';
      const lp = pt(i, R + 18);
      const anchor = Math.abs(lp[0] - cx) < 8 ? 'middle' : (lp[0] > cx ? 'start' : 'end');
      g += '<text x="' + lp[0] + '" y="' + (lp[1] + 4) + '" text-anchor="' + anchor + '" style="font-size:11px;fill:var(--sub)">' + h(labels[i]) + '</text>';
    }
    const vp = values.map(function (v, i) { return pt(i, R * Math.max(v, 2) / 100).join(','); });
    g += '<polygon points="' + vp.join(' ') + '" style="fill:var(--primary);fill-opacity:.25;stroke:var(--primary);stroke-width:2"/>';
    values.forEach(function (v, i) {
      const p = pt(i, R * Math.max(v, 2) / 100);
      g += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3" style="fill:var(--primary)"/>';
    });
    return '<svg viewBox="0 0 360 340" role="img" aria-label="科目別の定着度">' + g + '</svg>';
  }

  // =============================================================
  // 画面の切り替え
  // =============================================================
  let tab = 'home';
  const TITLES = { home: '合格ノート', terms: '単語帳', quiz: '問題', stats: '成績' };
  function setTab(t) {
    if (session && !session.finished) {
      // 過去問は途中の状態を保存するので確認なしで移動できる
      if (session.kakoId) persistKako();
      else if (!confirm('問題を解いている途中です。中断しますか？')) return;
      endSession();
    }
    if (t !== 'quiz' || tab === 'quiz') { quizSetup = null; session = null; }
    if (t !== 'terms' || tab === 'terms') fc = null;
    tab = t;
    document.querySelectorAll('.tabbar button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === t);
    });
    document.getElementById('page-title').textContent = TITLES[t];
    view();
  }
  function view() {
    if (tab === 'home') viewHome();
    else if (tab === 'terms') viewTerms();
    else if (tab === 'quiz') viewQuiz();
    else viewStats();
  }

  // =============================================================
  // 🏠 ホーム
  // =============================================================
  let editingExam = false;
  function viewHome() {
    const t = today();
    let cd;
    if (S.examDate && !editingExam) {
      const d = diffDays(t, S.examDate);
      cd = '<div class="muted">試験日 ' + fmtDate(S.examDate) + '</div>' +
        (d > 0 ? '<div class="big-num">あと ' + d + '<small>日</small></div>'
          : d === 0 ? '<div class="big-num">いよいよ今日！</div>'
          : '<div>試験日を過ぎました。おつかれさまでした！</div>') +
        '<button class="btn small ghost" style="margin-top:8px" onclick="App.editExam()">試験日を変更</button>';
    } else {
      cd = '<div class="muted" style="margin-bottom:8px">試験日を登録すると、残り日数を表示します<br>（第39回は2027年1月31日（日）の予定です）</div>' +
        '<div class="row"><input type="date" id="exam-date" class="search" value="' + h(S.examDate || '2027-01-31') + '">' +
        '<button class="btn" style="flex:none;width:auto" onclick="App.setExam()">登録</button></div>';
    }
    const rv = reviewList().length;
    const tc = termCounts(TERMS);
    const values = SUBJECTS.map(function (s) { return mastery(qsOfSubj(s.id)); });
    // 今日のひとこと用語（日付ごとに入れ替わる）
    const seed = t.split('-').join('') % Math.max(TERMS.length, 1);
    const tod = TERMS[seed];

    render(
      '<div class="card center">' + cd + '</div>' +
      '<div class="row">' +
        '<div class="card stat-box"><div class="big-num">' + currentStreak() + '<small>日</small></div><div class="label">🔥 連続学習</div></div>' +
        '<div class="card stat-box"><div class="big-num">' + (S.log[t] || 0) + '<small>問</small></div><div class="label">今日解いた問題</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<h2>📌 今日の復習</h2>' +
        (rv ? '<p style="margin:0 0 10px">復習したい問題が <b>' + rv + '問</b> あります。忘れないうちに解いておきましょう。</p>' +
              '<button class="btn" onclick="App.startReview()">復習をはじめる</button>'
            : '<p class="muted" style="margin:0 0 10px">今日の復習はありません。新しい問題に挑戦しましょう！</p>' +
              '<button class="btn secondary" onclick="App.goQuiz()">問題を解く</button>') +
      '</div>' +
      '<div class="card">' +
        '<h2>🕸️ 科目別の定着度</h2>' +
        '<div class="muted">同じ問題に続けて正解するほど外側に広がります（3回連続正解で100%）</div>' +
        '<div class="radar-wrap">' + radarSVG(values, SUBJECTS.map(function (s) { return s.short; })) + '</div>' +
        '<div class="muted center">単語：覚えた <b style="color:var(--green)">' + tc[2] + '</b> / ' + TERMS.length + '語</div>' +
      '</div>' +
      (tod ? '<div class="card"><h2>💡 今日のひとこと用語</h2>' +
        '<div style="font-weight:700">' + h(tod.term) + '</div>' +
        '<details style="margin-top:6px"><summary class="muted" style="cursor:pointer">意味を見る</summary><p style="margin:6px 0 0">' + linkify(tod.mean, 't' + tod.id) + '</p></details>' +
      '</div>' : '')
    );
  }

  // =============================================================
  // 📖 単語帳
  // =============================================================
  const tf = { q: '', subj: 'all', mode: 'all' };
  const openTerms = new Set();
  let fc = null; // めくるカードの進行状況
  const TERM_BY_ID = {};
  TERMS.forEach(function (x) { TERM_BY_ID[x.id] = x; });

  // 読みの1文字目から「あ行・か行…」を決める
  function kanaRow(key) {
    const c = key.charCodeAt(0);
    if (!(c >= 0x3041 && c <= 0x3096)) return '英字・その他';
    const heads = [[0x3041, 'あ'], [0x304B, 'か'], [0x3055, 'さ'], [0x305F, 'た'], [0x306A, 'な'],
      [0x306F, 'は'], [0x307E, 'ま'], [0x3083, 'や'], [0x3089, 'ら'], [0x308E, 'わ']];
    let row = 'あ';
    heads.forEach(function (hd) { if (c >= hd[0]) row = hd[1]; });
    return row + '行';
  }
  function filteredTerms() {
    const q = norm(tf.q.trim());
    const list = ENTRIES.filter(function (e) {
      if (tf.subj !== 'all' && e.s !== tf.subj) return false;
      if (tf.mode === 'fav' && S.fav.indexOf(e.id) < 0) return false;
      if (tf.mode === 'weak' && S.t[e.id] === 2) return false;
      if (tf.mode === 'looked' && !S.look[e.uid]) return false;
      if (q && norm(e.title + ' ' + e.read + ' ' + e.keys.join(' ') + ' ' + e.mean).indexOf(q) < 0) return false;
      return true;
    });
    if (tf.mode === 'looked') {
      // よく調べている順（＝覚えにくい用語が上に来る）
      list.sort(function (a, b) {
        const la = S.look[a.uid], lb = S.look[b.uid];
        return lb.n - la.n || (lb.last > la.last ? 1 : lb.last < la.last ? -1 : 0);
      });
    } else {
      list.sort(function (a, b) { return a.sortKey.localeCompare(b.sortKey, 'ja'); });
    }
    return list.map(function (e) { return TERM_BY_ID[e.id]; });
  }

  function viewTerms() {
    if (fc) return viewFlash();
    const chips = [{ id: 'all', short: 'すべて' }].concat(SUBJECTS.filter(function (s) {
      return TERMS.some(function (x) { return x.s === s.id; });
    })).map(function (s) {
      return '<button class="chip ' + (tf.subj === s.id ? 'on' : '') + '" onclick="App.termSubj(\'' + s.id + '\')">' + h(s.short) + '</button>';
    }).join('');
    const nl = Object.keys(S.look).filter(function (u) { return ENT[u]; }).length;
    const seg = [['all', 'すべて'], ['fav', '☆'], ['weak', '未習得'], ['looked', '🔍調べた ' + nl]].map(function (m) {
      return '<button class="' + (tf.mode === m[0] ? 'on' : '') + '" onclick="App.termMode(\'' + m[0] + '\')">' + m[1] + '</button>';
    }).join('');
    render(
      '<input class="search" type="search" placeholder="🔍 用語や意味で検索（例：褥瘡、じょくそう）" value="' + h(tf.q) + '" oninput="App.termSearch(this.value)">' +
      '<div class="chips">' + chips + '</div>' +
      '<div class="seg" style="margin:8px 0 8px">' + seg + '</div>' +
      '<div class="muted" style="margin-bottom:10px">問題文や解説の<span style="text-decoration:underline dotted var(--primary);text-decoration-thickness:2px;text-underline-offset:3px">点線の言葉</span>をタップすると意味が出て、「🔍調べた」に記録されます。</div>' +
      '<button class="btn secondary" style="margin-bottom:12px" onclick="App.startFlash()">🃏 この一覧をカードで覚える</button>' +
      '<div id="term-list"></div>'
    );
    renderTermList();
  }
  function termItemHTML(x) {
    const st = S.t[x.id];
    const fav = S.fav.indexOf(x.id) >= 0;
    const lk = S.look['t' + x.id];
    const lv = [[0, 'まだ'], [1, 'うろ覚え'], [2, '覚えた']].map(function (l) {
      return '<button class="lv' + l[0] + ' ' + (st === l[0] ? 'on' : '') + '" onclick="App.setTermLevel(' + x.id + ',' + l[0] + ')">' + l[1] + '</button>';
    }).join('');
    return '<div class="term-item ' + (st === undefined ? '' : 'st' + st) + ' ' + (openTerms.has(x.id) ? 'open' : '') + '" id="term-' + x.id + '">' +
      '<div class="term-head" onclick="App.toggleTerm(' + x.id + ')">' +
        '<div class="name">' + h(x.term) + (x.read ? '<span class="read">' + h(x.read) + '</span>' : '') + '</div>' +
        (lk ? '<span class="look-badge">🔍' + lk.n + '回</span>' : '') +
        '<button class="star ' + (fav ? 'on' : '') + '" aria-label="お気に入り" onclick="event.stopPropagation();App.toggleFav(' + x.id + ')">★</button>' +
      '</div>' +
      '<div class="term-body">' +
        '<span class="subj-tag">' + h(subjById[x.s].name) + '</span>' +
        '<p style="margin:8px 0 0">' + linkify(x.mean, 't' + x.id) + '</p>' +
        (lk ? '<div class="muted" style="margin-top:6px">🔍 ' + lk.n + '回調べた・最後は' + fmtShort(lk.last) + '</div>' : '') +
        '<div style="display:flex;gap:8px;align-items:center;margin-top:10px">' +
          '<div class="level-btns" style="flex:1;margin:0">' + lv + '</div>' +
          '<button class="icon-btn" aria-label="読み上げ" onclick="App.speakTerm(' + x.id + ')">🔊</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }
  function renderTermList() {
    const el = document.getElementById('term-list');
    if (!el) return;
    const list = filteredTerms();
    if (!list.length) {
      el.innerHTML = '<div class="card center muted">' +
        (tf.mode === 'looked' && !tf.q && tf.subj === 'all' ? 'まだ調べた用語はありません。<br>問題文や解説の点線の言葉をタップしてみましょう。' : '見つかりませんでした') + '</div>';
      return;
    }
    let html = '<div class="muted" style="margin-bottom:6px">' + list.length + '語' + (tf.mode === 'looked' ? '（よく調べた順）' : '') + '</div>', row = null;
    list.forEach(function (x) {
      if (tf.mode !== 'looked') {
        const r = kanaRow(ENT['t' + x.id].sortKey);
        if (r !== row) { row = r; html += '<div class="kana-head">' + r + '</div>'; }
      }
      html += termItemHTML(x);
    });
    el.innerHTML = html;
  }
  function refreshTermItem(id) {
    const el = document.getElementById('term-' + id);
    const x = TERM_BY_ID[id];
    if (el && x) el.outerHTML = termItemHTML(x);
  }

  // ---- めくるカード ----
  function viewFlash() {
    if (fc.idx >= fc.ids.length) {
      const c = { 0: 0, 1: 0, 2: 0 };
      fc.rated.forEach(function (lv) { c[lv]++; });
      return render(
        '<div class="card center"><div style="font-size:40px">🎉</div><h2>' + fc.ids.length + '枚おわりました！</h2>' +
        '<div class="legend" style="justify-content:center;font-size:14px">' +
          '<span><i style="background:var(--green)"></i>覚えた ' + c[2] + '</span>' +
          '<span><i style="background:var(--yellow)"></i>うろ覚え ' + c[1] + '</span>' +
          '<span><i style="background:var(--red)"></i>まだ ' + c[0] + '</span></div></div>' +
        '<button class="btn" onclick="App.startFlash(true)">「まだ」「うろ覚え」だけもう一度</button>' +
        '<button class="btn ghost" onclick="App.endFlash()">単語帳に戻る</button>'
      );
    }
    const x = TERMS.find(function (t) { return t.id === fc.ids[fc.idx]; });
    const st = S.t[x.id];
    render(
      '<div class="q-meta"><span>' + (fc.idx + 1) + ' / ' + fc.ids.length + '枚</span>' +
        '<button class="btn small ghost" onclick="App.endFlash()">やめる</button></div>' +
      '<div class="progress"><div style="width:' + (fc.idx / fc.ids.length * 100) + '%"></div></div>' +
      '<div class="flash" id="flash" onclick="App.flip()"><div class="flash-inner">' +
        '<div class="flash-face"><span class="subj-tag">' + h(subjById[x.s].name) + '</span>' +
          '<div class="t" style="margin-top:12px">' + h(x.term) + '</div>' +
          (x.read ? '<div class="muted">' + h(x.read) + '</div>' : '') +
          '<div class="hint">タップで意味を表示</div></div>' +
        '<div class="flash-face back"><div style="font-weight:800;margin-bottom:8px">' + h(x.term) + '</div><div>' + linkify(x.mean, 't' + x.id) + '</div></div>' +
      '</div></div>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
        '<div class="level-btns" style="flex:1;margin:0">' +
          '<button class="lv0 ' + (st === 0 ? 'on' : '') + '" onclick="App.flashRate(0)">まだ</button>' +
          '<button class="lv1 ' + (st === 1 ? 'on' : '') + '" onclick="App.flashRate(1)">うろ覚え</button>' +
          '<button class="lv2 ' + (st === 2 ? 'on' : '') + '" onclick="App.flashRate(2)">覚えた</button>' +
        '</div>' +
        '<button class="icon-btn" aria-label="読み上げ" onclick="App.speakTerm(' + x.id + ')">🔊</button>' +
      '</div>'
    );
  }

  // =============================================================
  // ✏️ 問題
  // =============================================================
  let quizSetup = null; // 出題前の設定
  let session = null;   // 解いている最中の状態
  let timerId = null;
  const MODE_LABEL = { basic: '基礎問題', applied: '応用問題', review: '苦手復習', mock: '模擬試験', retry: 'やり直し', kakoP: '過去問', kakoE: '過去問（本番形式）', law: '法改正・新制度' };
  // 答え合わせを最後にまとめて行うモード
  function isExamMode(m) { return m === 'mock' || m === 'kakoE'; }
  // 問題文の表示用：過去問は読み仮名 ｛ ｝ を小さく、改行もそのまま表示
  function qHTML(q, text, link) {
    let s = link ? linkify(text) : h(text);
    if (q.lv === 'kako') s = s.replace(/｛([^｝]*)｝/g, '<span class="furi">（$1）</span>').replace(/\n/g, '<br>');
    return s;
  }
  function plain(text) { return String(text).replace(/｛[^｝]*｝/g, ''); } // 読み上げ用に読み仮名を除く
  // 正解かどうか（過去問には正答が2つある問題もある：q.alts）
  function isCorrect(q, v) {
    if (v === null || v === undefined) return false;
    return q.alts ? q.alts.indexOf(v) >= 0 : v === q.a;
  }
  // 「正解：」の表示（過去問は番号つき、複数正答はすべて表示）
  function correctLabel(q) {
    const list = q.alts || [q.a];
    return list.map(function (v) {
      return (q.lv === 'kako' ? (v + 1) + '　' : '') + qHTML(q, answerLabel(q, v), false);
    }).join('<br>') + (q.alts ? '<div class="muted" style="font-size:12px">※この問題は公式に複数の正答が認められています</div>' : '');
  }

  function viewQuiz() {
    if (session) return session.finished ? viewResult() : viewQuestion();
    if (quizSetup) return quizSetup.mode === 'kako' ? viewKakoList() : viewSetup();
    const nb = QUESTIONS.filter(function (q) { return q.lv === 'basic'; }).length;
    const na = QUESTIONS.filter(function (q) { return q.lv === 'applied'; }).length;
    const rv = reviewList().length;
    render(
      '<div class="menu-grid">' +
        '<button class="menu-item" onclick="App.openSetup(\'basic\')"><span class="emoji">🌱</span><span class="title">基礎問題</span><span class="desc">〇×・用語の確認（' + nb + '問）</span></button>' +
        '<button class="menu-item" onclick="App.openSetup(\'applied\')"><span class="emoji">🌳</span><span class="title">応用問題</span><span class="desc">本番形式の5択・事例（' + na + '問）</span></button>' +
        '<button class="menu-item" onclick="App.startReview()"><span class="emoji">🔁</span><span class="title">苦手復習 ' + (rv ? '<span class="badge">' + rv + '</span>' : '') + '</span><span class="desc">まちがえた問題・再出題日が来た問題</span></button>' +
        '<button class="menu-item" onclick="App.openSetup(\'mock\')"><span class="emoji">⏱️</span><span class="title">模擬試験</span><span class="desc">時間を計ってパート別に判定</span></button>' +
        '<button class="menu-item" style="grid-column:1/-1" onclick="App.openSetup(\'kako\')"><span class="emoji">📝</span><span class="title">過去問</span><span class="desc">本物の国家試験をアプリで解く（第38回〜第36回 各125問）</span></button>' +
        '<button class="menu-item" style="grid-column:1/-1" onclick="App.openSetup(\'law\')"><span class="emoji">📰</span><span class="title">法改正・新制度</span><span class="desc">最近の法改正や新しい制度の問題（' + QUESTIONS.filter(function (q) { return q.law; }).length + '問・2026年6月時点）</span></button>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><h2>💡 使い方のコツ</h2>' +
        '<div class="muted">まちがえた問題は翌日、正解した問題も1日後→3日後→7日後…と、忘れかけた頃に「苦手復習」へ自動で戻ってきます。毎日少しずつ復習を片付けるのが合格への近道です。</div></div>'
    );
  }

  function viewSetup() {
    const m = quizSetup.mode;
    if (m === 'mock') {
      const pool = QUESTIONS.filter(function (q) { return q.type === 'choice'; });
      const counts = [20, 40].filter(function (n) { return n < pool.length; }).concat(['all']);
      const n = quizSetup.n === 'all' ? pool.length : Math.min(quizSetup.n, pool.length);
      return render(
        '<div class="card"><h2>⏱️ 模擬試験</h2>' +
          '<p class="muted" style="margin-top:0">本番と同じ5択問題を、本番と同じペース（1問あたり約1分45秒）の制限時間で解きます。答え合わせは最後にまとめて行い、A・B・Cパートごとに合格ラインに届いたかを判定します。</p>' +
          '<label class="field">問題数<div class="seg">' + counts.map(function (c) {
            return '<button class="' + (quizSetup.n === c ? 'on' : '') + '" onclick="App.setupSet(\'n\',' + (c === 'all' ? '\'all\'' : c) + ')">' + (c === 'all' ? '全部（' + pool.length + '）' : c + '問') + '</button>';
          }).join('') + '</div></label>' +
          '<p style="margin:0 0 12px">制限時間：<b>' + Math.ceil(n * SEC_PER_Q / 60) + '分</b></p>' +
          '<button class="btn" onclick="App.startQuiz()">はじめる</button>' +
          '<button class="btn ghost" onclick="App.backMenu()">もどる</button>' +
        '</div>'
      );
    }
    const pool = QUESTIONS.filter(function (q) { return m === 'law' ? q.law : q.lv === m; });
    const opts = '<option value="all">すべての科目（' + pool.length + '問）</option>' + SUBJECTS.map(function (s) {
      const c = pool.filter(function (q) { return q.s === s.id; }).length;
      return c ? '<option value="' + s.id + '" ' + (quizSetup.subj === s.id ? 'selected' : '') + '>' + h(s.name) + '（' + c + '問）</option>' : '';
    }).join('');
    render(
      '<div class="card"><h2>' + (m === 'basic' ? '🌱 基礎問題' : m === 'law' ? '📰 法改正・新制度' : '🌳 応用問題') + '</h2>' +
        '<label class="field">科目<select class="sel" onchange="App.setupSet(\'subj\',this.value)">' + opts + '</select></label>' +
        '<label class="field">問題数<div class="seg">' + [5, 10, 20, 'all'].map(function (c) {
          return '<button class="' + (quizSetup.n === c ? 'on' : '') + '" onclick="App.setupSet(\'n\',' + (c === 'all' ? '\'all\'' : c) + ')">' + (c === 'all' ? '全部' : c + '問') + '</button>';
        }).join('') + '</div></label>' +
        '<button class="btn" onclick="App.startQuiz()">はじめる</button>' +
        '<button class="btn ghost" onclick="App.backMenu()">もどる</button>' +
      '</div>'
    );
  }

  // opts: { kakoId: 過去問の回, label: 表示名, resume: 途中保存の内容 }
  function makeSession(mode, qs, opts) {
    opts = opts || {};
    endSession();
    const d = opts.resume;
    session = {
      mode: mode, kakoId: opts.kakoId || null, label: opts.label || MODE_LABEL[mode],
      items: qs.map(function (q) {
        const idx = q.type === 'choice' ? q.c.map(function (_, i) { return i; }) : null;
        // 過去問は番号が正答と対応しているので、選択肢を並べ替えない
        const it = { q: q, order: idx ? (q.lv === 'kako' ? idx : shuffle(idx)) : null, picked: null, ok: null };
        if (d && q.kako && d.picks[q.kako.n] !== undefined) {
          it.picked = d.picks[q.kako.n];
          if (!isExamMode(mode)) it.ok = isCorrect(q, it.picked);
        }
        return it;
      }),
      idx: d ? Math.min(d.idx || 0, qs.length - 1) : 0, finished: false, startedAt: Date.now(),
      timeLeft: !isExamMode(mode) ? null
        : (d && d.timeLeft != null) ? d.timeLeft
        : (mode === 'kakoE' && qs.length === 125) ? 220 * 60 : qs.length * SEC_PER_Q
    };
    if (isExamMode(mode)) {
      timerId = setInterval(function () {
        session.timeLeft--;
        const el = document.getElementById('timer');
        if (el) { el.textContent = fmtTime(session.timeLeft); el.classList.toggle('warn', session.timeLeft < 60); }
        if (session.kakoId && session.timeLeft % 15 === 0) persistKako();
        if (session.timeLeft <= 0) { toast('時間になりました'); finishSession(); }
      }, 1000);
    }
    quizSetup = null;
    tab = 'quiz';
    viewQuiz();
  }
  function endSession() { if (timerId) { clearInterval(timerId); timerId = null; } if (window.speechSynthesis) speechSynthesis.cancel(); }
  function fmtTime(sec) { sec = Math.max(sec, 0); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }

  function viewQuestion() {
    const ss = session, it = ss.items[ss.idx], q = it.q, n = ss.items.length;
    const mock = isExamMode(ss.mode);
    const answered = it.picked !== null;
    const showResult = answered && !mock;
    let body;
    if (q.type === 'tf') {
      body = '<div class="tf-row">' + [[true, '〇'], [false, '×']].map(function (o) {
        let cls = '';
        if (showResult) { if (o[0] === q.a) cls = 'correct'; else if (it.picked === o[0]) cls = 'wrong'; }
        else if (mock && it.picked === o[0]) cls = 'picked';
        return '<button class="choice ' + cls + '" ' + (showResult ? 'disabled' : '') + ' onclick="App.pick(' + o[0] + ')">' + o[1] + '</button>';
      }).join('') + '</div>';
    } else {
      body = it.order.map(function (orig, i) {
        let cls = '';
        if (showResult) { if (isCorrect(q, orig)) cls = 'correct'; else if (it.picked === orig) cls = 'wrong'; }
        else if (mock && it.picked === orig) cls = 'picked';
        return '<button class="choice ' + cls + '" ' + (showResult ? 'disabled' : '') + ' onclick="App.pick(' + orig + ')"><span class="num">' + (i + 1) + '</span><span>' + qHTML(q, q.c[orig], false) + '</span></button>';
      }).join('');
    }
    let after = '';
    if (showResult) {
      after = '<div class="feedback ' + (it.ok ? 'ok' : 'ng') + '">' +
        '<div class="head">' + (it.ok ? '⭕ 正解！' : '❌ 不正解') + '</div>' +
        (it.ok ? '' : '<div style="margin-bottom:6px"><b>正解：</b>' + correctLabel(q) + '</div>') +
        (q.ex
          ? (q.lv === 'kako' ? '<div class="muted" style="font-size:12px">解説（このアプリ独自のもので、試験センターとは関係ありません）</div>' : '') +
            '<div>' + linkify(q.ex) + '</div>' +
            '<button class="btn small secondary" style="margin-top:8px" onclick="App.speakEx()">🔊 解説を読み上げ</button>'
          : '<div class="muted">この問題の解説は準備中です。</div>') +
      '</div>' +
      '<button class="btn" onclick="App.next()">' + (ss.idx < n - 1 ? '次の問題へ' : '結果を見る') + '</button>';
    } else if (mock) {
      after = '<div class="row" style="margin-top:4px">' +
        '<button class="btn ghost" ' + (ss.idx === 0 ? 'disabled' : '') + ' onclick="App.prev()">← 前へ</button>' +
        (ss.idx < n - 1 ? '<button class="btn ghost" onclick="App.next()">次へ →</button>' : '<button class="btn" onclick="App.finish()">採点する</button>') +
      '</div>' +
      (ss.idx < n - 1 ? '<button class="btn small ghost" style="margin-top:12px" onclick="App.finish()">ここで終了して採点する</button>' : '');
    }
    const answeredCount = ss.items.filter(function (x) { return x.picked !== null; }).length;
    render(
      '<div class="q-meta"><span>' + h(ss.label) + '　' + (ss.idx + 1) + ' / ' + n + '問</span>' +
        '<span>' +
          (mock ? '残り <span id="timer" class="timer">' + fmtTime(ss.timeLeft) + '</span> ' : '') +
          (!mock || ss.kakoId ? '<button class="btn small ghost" onclick="App.quit()">' + (ss.kakoId ? '中断' : 'やめる') + '</button>' : '') +
        '</span>' +
      '</div>' +
      '<div class="progress"><div style="width:' + ((mock ? answeredCount : ss.idx + (answered ? 1 : 0)) / n * 100) + '%"></div></div>' +
      '<div class="card">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
          '<span class="subj-tag">' + (q.kako ? '問題' + q.kako.n + '・' : '') + h(subjById[q.s].name) + (q.type === 'tf' ? '・〇×' : '') + '</span>' +
          (q.law ? '<span class="law-tag">📰 ' + h(q.law) + '</span>' : '') +
          '<span style="flex:1"></span>' +
          '<button class="icon-btn" aria-label="問題を読み上げ" onclick="App.speakQ()">🔊</button>' +
        '</div>' +
        (q.caseObj ? '<details class="case" open><summary>' + h(q.caseObj.title || '事例') + '</summary><div>' + qHTML(q, q.caseObj.text, true) + '</div></details>' : '') +
        '<div class="q-text">' + qHTML(q, q.q, true) + '</div>' +
        (q.fig ? '<a class="src" style="display:block" href="' + h(KAKO_URL) + '" target="_blank" rel="noopener">📄 この問題には図があります（公式PDFでも確認できます）</a>' : '') +
        body +
        (q.note ? '<div class="src">' + qHTML(q, q.note, false) + '</div>' : '') +
        (q.src ? '<div class="src">' + h(q.src) + '</div>' : '') +
        after +
      '</div>'
    );
  }
  function answerLabel(q, v) {
    if (v === null || v === undefined) return '未回答';
    return q.type === 'tf' ? (v ? '〇（正しい）' : '×（誤り）') : q.c[v];
  }

  function finishSession() {
    const ss = session;
    if (!ss || ss.finished) return;
    endSession();
    ss.finished = true;
    ss.elapsed = Math.round((Date.now() - ss.startedAt) / 1000);
    if (ss.mode === 'mock') {
      // 模擬試験は最後にまとめて記録（未回答は不正解扱い）
      const parts = { A: [0, 0], B: [0, 0], C: [0, 0] };
      ss.items.forEach(function (it) {
        it.ok = it.picked !== null && isCorrect(it.q, it.picked);
        recordAnswer(it.q.id, it.ok);
        const p = subjById[it.q.s].part;
        parts[p][1]++; if (it.ok) parts[p][0]++;
      });
      ss.parts = parts;
      const c = ss.items.filter(function (it) { return it.ok; }).length;
      S.mocks.unshift({ date: today(), n: ss.items.length, c: c, parts: parts });
      S.mocks = S.mocks.slice(0, 20);
      save();
    }
    if (ss.kakoId) {
      if (ss.mode === 'kakoE') {
        // 本番形式は最後にまとめて記録（未回答は不正解扱い）
        ss.items.forEach(function (it) {
          it.ok = it.picked !== null && isCorrect(it.q, it.picked);
          if (it.picked !== null) recordAnswer(it.q.id, it.ok);
        });
      } else {
        ss.items.forEach(function (it) { if (it.ok === null) it.ok = false; });
      }
      ss.grade = gradeKako(ss);
      const rec = kakoRec(ss.kakoId);
      rec.history.unshift({ date: today(), label: ss.label, c: ss.grade.c, n: ss.grade.n, pass: ss.grade.pass });
      rec.history = rec.history.slice(0, 20);
      rec.draft = null;
      save();
    }
    viewQuiz();
  }

  function partJudge(p, c, n) {
    if (!n) return '<span class="muted">—</span>';
    return c / n >= PARTS[p].line / PARTS[p].total ? '<span class="pass">到達</span>' : '<span class="fail">あと一歩</span>';
  }

  function viewResult() {
    const ss = session, n = ss.items.length;
    const c = ss.items.filter(function (it) { return it.ok; }).length;
    const rate = n ? c / n * 100 : 0;
    const msg = rate >= 80 ? 'すばらしい！この調子です 🌸' : rate >= 60 ? '合格ラインの6割を超えています 👍' : 'まちがえた問題は「苦手復習」に入りました。復習でぐんと伸びます 💪';
    let mockHTML = '';
    if (ss.mode === 'mock') {
      const rows = ['A', 'B', 'C'].map(function (p) {
        const pc = ss.parts[p];
        return '<tr><td>' + PARTS[p].name + '</td><td>' + pc[0] + ' / ' + pc[1] + '</td><td>' + (pc[1] ? pct(pc[0] / pc[1] * 100) : '—') + '</td><td>' + partJudge(p, pc[0], pc[1]) + '</td></tr>';
      }).join('');
      mockHTML = '<div class="card"><h2>パート別の結果</h2>' +
        '<table class="simple"><tr><th>パート</th><th>正解</th><th>正答率</th><th>目安</th></tr>' + rows + '</table>' +
        '<p style="margin:10px 0 0">総合：' + (rate >= 60 ? '<span class="pass">合格ライン（約6割）に到達</span>' : '<span class="fail">合格ライン（約6割）まであと少し</span>') + '</p>' +
        '<p class="muted" style="margin:6px 0 0">かかった時間：' + fmtTime(ss.elapsed) + '<br>※判定は、総得点の約6割と、第38回のパート合格基準点（A：32.23/60点、B：20.43/45点、C：11.33/20点）の割合を目安にした参考値です。実際の基準点は毎年変わります。</p></div>';
    }
    if (ss.grade) mockHTML = kakoResultHTML(ss.grade);
    const wrong = ss.items.filter(function (it) { return !it.ok; });
    const wrongHTML = wrong.length ? '<div class="card"><h2>まちがえた問題（' + wrong.length + '問）</h2>' + wrong.map(function (it) {
      const q = it.q, num = function (v) { return q.lv === 'kako' && v !== null ? (v + 1) + '　' : ''; };
      return '<details class="review-item"><summary style="cursor:pointer">' + (q.kako ? '<b>問題' + q.kako.n + '</b>　' : '') + qHTML(q, q.q, true) + '</summary>' +
        '<div style="margin-top:6px"><b>あなたの答え：</b>' + num(it.picked) + qHTML(q, answerLabel(q, it.picked), false) + '<br><b>正解：</b>' + correctLabel(q) + '</div>' +
        (q.ex ? '<div class="muted" style="margin-top:4px">' + linkify(q.ex) + '</div>' : '') + '</details>';
    }).join('') + '</div>' : '';
    render(
      '<div class="card center"><div class="muted">' + h(ss.label) + 'の結果</div>' +
        '<div class="big-num" style="font-size:44px">' + c + '<small>/ ' + n + '問</small></div>' +
        '<div style="font-weight:700">正答率 ' + pct(rate) + '</div><p style="margin:6px 0 0">' + msg + '</p></div>' +
      mockHTML + wrongHTML +
      (wrong.length ? '<button class="btn" onclick="App.retryWrong()">まちがえた問題だけもう一度</button>' : '') +
      (ss.kakoId ? '<button class="btn ghost" onclick="App.kakoMenu()">過去問メニューに戻る</button>' : '') +
      '<button class="btn ghost" onclick="App.backMenu()">問題メニューに戻る</button>' +
      (ss.kakoId ? '<p class="src">出典：' + h(examName(ss.grade.ex)) + '介護福祉士国家試験（公益財団法人 社会福祉振興・試験センター）／正答：' + h(ss.grade.ex.source) + '</p>' : '')
    );
  }

  // =============================================================
  // 📝 過去問（アプリ内で解く）
  // 問題文は試験センターの公開データを文言を変えずに収録。正答は厚生労働省の発表資料。
  // =============================================================
  const KAKO = window.KAIGO_KAKOMON || [];
  const GROUPS = window.KAIGO_GROUPS || [];
  const KAKO_URL = window.KAIGO_KAKOMON_URL || '';
  const KAKO_EX = window.KAIGO_KAKOMON_EX || {}; // アプリ独自の解説（試験センターとは無関係）
  const KQ_BY_ID = {};
  const kakoSel = {}; // 過去問メニューで選んでいる範囲（回ごと）

  function kakoById(id) { return KAKO.find(function (e) { return e.id === id; }); }
  function subjOfNo(ex, n) {
    const sec = ex.sections.find(function (s) { return n >= s.from && n <= s.to; });
    return sec ? sec.s : null;
  }
  function examName(ex) { return ex.title.replace(/（.*/, ''); }
  function kakoRec(id) { return S.kako[id] || (S.kako[id] = { draft: null, history: [] }); }

  // 過去問を、基礎・応用問題と同じ形の「問題」に変換しておく
  KAKO.forEach(function (ex) {
    ex.ans = ex.answers.replace(/\s/g, '').split('').map(Number);
    const caseById = {};
    (ex.cases || []).forEach(function (c) { caseById[c.id] = c; });
    ex.kq = (ex.qs || []).map(function (q) {
      const id = 'k' + ex.id + '-' + q.n;
      const o = {
        id: id, s: subjOfNo(ex, q.n), lv: 'kako', type: 'choice', q: q.t, c: q.c, a: ex.ans[q.n - 1] - 1,
        ex: KAKO_EX[id] || '', kako: { exam: ex.id, n: q.n }, caseObj: q.case ? caseById[q.case] : null, fig: !!q.fig, note: q.note || '',
        alts: ex.multi && ex.multi[q.n] ? ex.multi[q.n].map(function (x) { return x - 1; }) : null,
        src: '出典：' + examName(ex) + '介護福祉士国家試験 問題' + q.n + '（公益財団法人 社会福祉振興・試験センター）'
      };
      KQ_BY_ID[id] = o;
      return o;
    });
  });
  // 苦手復習などで使う「すべての問題」（オリジナル問題＋過去問）
  const ALLQ = QUESTIONS.concat.apply(QUESTIONS, KAKO.map(function (ex) { return ex.kq; }));

  // 途中の状態を保存（あとで「続きから」再開できるように）
  function persistKako() {
    const ss = session;
    if (!ss || ss.finished || !ss.kakoId) return;
    const picks = {};
    ss.items.forEach(function (it) { if (it.picked !== null) picks[it.q.kako.n] = it.picked; });
    kakoRec(ss.kakoId).draft = {
      mode: ss.mode, label: ss.label, nums: ss.items.map(function (it) { return it.q.kako.n; }),
      picks: picks, idx: ss.idx, timeLeft: ss.timeLeft
    };
    save();
  }
  function startKakoSession(id, mode, nums, label) {
    const qs = nums.map(function (n) { return KQ_BY_ID['k' + id + '-' + n]; });
    makeSession(mode, qs, { kakoId: id, label: label });
    persistKako();
  }

  // 採点（その回の実際の合格基準で判定）
  function gradeKako(ss) {
    const ex = kakoById(ss.kakoId);
    const bySubj = {};
    let c = 0;
    ss.items.forEach(function (it) {
      const s = it.q.s;
      if (!bySubj[s]) bySubj[s] = [0, 0];
      bySubj[s][1]++;
      if (it.ok) { bySubj[s][0]++; c++; }
    });
    function got(s) { return bySubj[s] ? bySubj[s][0] : 0; }
    const full = ss.items.length === ex.ans.length;
    const zeroGroups = GROUPS.filter(function (g) {
      return g.some(function (s) { return bySubj[s]; }) && !g.some(function (s) { return got(s) > 0; });
    });
    let parts = null;
    if (full && ex.partLines) {
      parts = {};
      ['A', 'B', 'C'].forEach(function (p) {
        let pc = 0, pn = 0;
        SUBJECTS.forEach(function (s) { if (s.part === p && bySubj[s.id]) { pc += bySubj[s.id][0]; pn += bySubj[s.id][1]; } });
        const gok = GROUPS.filter(function (g) { return subjById[g[0]].part === p; })
          .every(function (g) { return g.some(function (s) { return got(s) > 0; }); });
        parts[p] = { c: pc, n: pn, line: ex.partLines[p], ok: pc >= ex.partLines[p] && gok };
      });
    }
    return { ex: ex, c: c, n: ss.items.length, bySubj: bySubj, full: full, zeroGroups: zeroGroups, parts: parts,
      pass: full ? (c >= ex.passLine && !zeroGroups.length) : null };
  }
  function kakoResultHTML(r) {
    const ex = r.ex;
    let judge = '';
    if (r.full) {
      judge = '<div class="card"><h2>判定</h2>' +
        '<p style="margin:0">総得点：<b>' + r.c + '点</b>（合格基準 ' + ex.passLine + '点）→ ' +
          (r.pass ? '<span class="pass">合格ライン到達 🎉</span>' : '<span class="fail">' + (r.c >= ex.passLine ? '0点の科目群があります' : 'あと' + (ex.passLine - r.c) + '点') + '</span>') + '</p>' +
        (r.zeroGroups.length ? '<p class="fail" style="margin:6px 0 0">得点が0の科目群：' + r.zeroGroups.map(function (g) {
          return g.map(function (s) { return subjById[s].name; }).join('・');
        }).join('、') + '（すべての科目群で1点以上が必要です）</p>' : '') +
        (r.parts ? '<table class="simple" style="margin-top:10px"><tr><th>パート</th><th>得点</th><th>基準点</th><th>判定</th></tr>' + ['A', 'B', 'C'].map(function (p) {
          const pt = r.parts[p];
          return '<tr><td>' + PARTS[p].name + '</td><td>' + pt.c + '/' + pt.n + '</td><td>' + pt.line + '</td><td>' + (pt.ok ? '<span class="pass">合格</span>' : '<span class="fail">不合格</span>') + '</td></tr>';
        }).join('') + '</table>' : '') +
        '<p class="src" style="margin:8px 0 0">' + h(examName(ex)) + 'の実際の合格基準で判定しています（出典：' + h(ex.source) + '）。</p>' +
      '</div>';
    }
    const subj = '<div class="card"><h2>科目別の得点</h2>' + ex.sections.filter(function (sec) { return r.bySubj[sec.s]; }).map(function (sec) {
      const b = r.bySubj[sec.s];
      return barRow(subjById[sec.s].name, b[0] / b[1] * 100, b[0] + '/' + b[1] + '問', b[0] / b[1] >= 0.6 ? 'var(--green)' : 'var(--yellow)');
    }).join('') + '</div>';
    return judge + subj;
  }

  function viewKakoList() {
    const cards = KAKO.map(function (ex) {
      const rec = S.kako[ex.id] || { draft: null, history: [] };
      const last = rec.history[0], d = rec.draft;
      const sel = kakoSel[ex.id] || 'all';
      const opts = '<option value="all">全125問（本番と同じ）</option>' + ex.sections.map(function (sec, i) {
        return '<option value="' + i + '" ' + (sel === String(i) ? 'selected' : '') + '>' + h(subjById[sec.s].name) + '（問' + sec.from + '〜' + sec.to + '）</option>';
      }).join('');
      return '<div class="card"><h2>' + h(ex.title) + '</h2>' +
        '<div class="muted" style="margin-bottom:8px">' +
          (last ? '前回：' + fmtShort(last.date) + '　' + h(last.label) + '　<b>' + last.c + '/' + last.n + '点</b>' +
            (last.pass === true ? '　<span class="pass">合格ライン到達</span>' : last.pass === false ? '　<span class="fail">あと一歩</span>' : '')
            : '合格基準：125問中 ' + ex.passLine + '点以上' + (ex.partLines ? '（パート合格制度あり）' : '')) +
        '</div>' +
        (d ? '<button class="btn" style="margin-bottom:10px" onclick="App.kakoResume(\'' + ex.id + '\')">▶ 続きから（' + h(d.label) + '・' + Object.keys(d.picks).length + '/' + d.nums.length + '問回答済み）</button>' : '') +
        '<label class="field">範囲<select class="sel" onchange="App.kakoRange(\'' + ex.id + '\',this.value)">' + opts + '</select></label>' +
        '<div class="row">' +
          '<button class="btn secondary" onclick="App.kakoGo(\'' + ex.id + '\',\'kakoP\')">1問ずつ<br><span style="font-size:12px;font-weight:400">答え合わせしながら</span></button>' +
          '<button class="btn secondary" onclick="App.kakoGo(\'' + ex.id + '\',\'kakoE\')">本番形式<br><span style="font-size:12px;font-weight:400">時間を計って最後に採点</span></button>' +
        '</div>' +
      '</div>';
    }).join('');
    render(
      '<div class="card"><h2>📝 過去問</h2>' +
        '<p class="muted" style="margin:0">実際の国家試験の問題を、アプリの中でそのまま解けます。途中でやめても続きから再開できます。間違えた問題は「苦手復習」にも入ります。</p>' +
      '</div>' + cards +
      '<p class="src">試験問題：公益財団法人 社会福祉振興・試験センター（文言は変えずに収録）／正答・合格基準：厚生労働省「介護福祉士国家試験の合格基準及び正答について」。解説はこのアプリ独自のもので、試験センターとは関係ありません。</p>' +
      '<button class="btn ghost" onclick="App.backMenu()">もどる</button>'
    );
  }

  // =============================================================
  // 📊 成績
  // =============================================================

  function barRow(label, value, sub, color) {
    return '<div class="bar-row"><div class="top"><span>' + h(label) + '</span><span><b>' + pct(value) + '</b>' + (sub ? ' <span class="muted">' + sub + '</span>' : '') + '</span></div>' +
      '<div class="bar"><div style="width:' + Math.max(value, 0) + '%;background:' + (color || 'var(--primary)') + '"></div></div></div>';
  }
  function viewStats() {
    const answered = QUESTIONS.filter(function (q) { return S.q[q.id]; }).length;
    const acc = accuracy(QUESTIONS);
    const tc = termCounts(TERMS);
    const total = TERMS.length || 1;

    const parts = ['A', 'B', 'C'].map(function (p) {
      const qs = qsOfPart(p);
      return barRow(PARTS[p].name, mastery(qs), '定着度');
    }).join('');

    const subj = SUBJECTS.map(function (s) {
      const qs = qsOfSubj(s.id);
      const a = accuracy(qs);
      return barRow(s.name, mastery(qs), '正答率 ' + (a === null ? '—' : pct(a)));
    }).join('');

    // 直近14日の学習量
    const days = [];
    for (let i = 13; i >= 0; i--) days.push(addDays(today(), -i));
    const maxv = Math.max.apply(null, days.map(function (d) { return S.log[d] || 0; }).concat([5]));
    const act = '<div style="display:flex;align-items:flex-end;gap:4px;height:90px">' + days.map(function (d) {
      const v = S.log[d] || 0;
      return '<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%">' +
        '<div style="font-size:10px;color:var(--sub)">' + (v || '') + '</div>' +
        '<div style="width:100%;border-radius:4px 4px 0 0;background:' + (v ? 'var(--primary)' : 'var(--line)') + ';height:' + Math.max(v / maxv * 70, 3) + 'px"></div>' +
        '<div style="font-size:9px;color:var(--sub)">' + parse(d).getDate() + '</div></div>';
    }).join('') + '</div>';

    const mocks = S.mocks.length ? '<table class="simple"><tr><th>日付</th><th>得点</th><th>A</th><th>B</th><th>C</th></tr>' + S.mocks.map(function (m) {
      return '<tr><td>' + fmtDate(m.date) + '</td><td>' + m.c + '/' + m.n + '</td>' + ['A', 'B', 'C'].map(function (p) {
        return '<td>' + partJudge(p, m.parts[p][0], m.parts[p][1]) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</table>' : '<div class="muted">まだ受けていません</div>';

    render(
      '<div class="row">' +
        '<div class="card stat-box"><div class="big-num">' + answered + '<small>/' + QUESTIONS.length + '</small></div><div class="label">解いた問題</div></div>' +
        '<div class="card stat-box"><div class="big-num">' + (acc === null ? '—' : Math.round(acc) + '<small>%</small>') + '</div><div class="label">正答率</div></div>' +
      '</div>' +
      '<div class="card"><h2>📖 単語の覚え具合</h2>' +
        '<div class="stack">' +
          '<div style="width:' + tc[2] / total * 100 + '%;background:var(--green)"></div>' +
          '<div style="width:' + tc[1] / total * 100 + '%;background:var(--yellow)"></div>' +
          '<div style="width:' + tc[0] / total * 100 + '%;background:var(--red)"></div>' +
        '</div>' +
        '<div class="legend"><span><i style="background:var(--green)"></i>覚えた ' + tc[2] + '</span><span><i style="background:var(--yellow)"></i>うろ覚え ' + tc[1] + '</span><span><i style="background:var(--red)"></i>まだ ' + tc[0] + '</span><span><i style="background:var(--line)"></i>未学習 ' + tc.n + '</span></div>' +
        '<div class="muted" style="margin-top:8px">💬 吹き出しで調べた用語：<b>' + Object.keys(S.look).filter(function (u) { return ENT[u]; }).length + '</b>語</div>' +
      '</div>' +
      '<div class="card"><h2>🧩 パート別の定着度</h2>' + parts + '</div>' +
      '<div class="card"><h2>📚 科目別の定着度</h2><div class="muted" style="margin-bottom:8px">バー＝定着度（3回連続正解で100%）</div>' + subj + '</div>' +
      '<div class="card"><h2>📅 直近2週間の学習量（解いた問題数）</h2>' + act + '</div>' +
      '<div class="card"><h2>⏱️ 模擬試験の記録</h2>' + mocks + '</div>' +
      '<div class="card"><h2>📝 過去問の記録</h2>' + (function () {
        const rows = [];
        KAKO.forEach(function (ex) {
          ((S.kako[ex.id] || {}).history || []).forEach(function (hst) { rows.push({ ex: ex, r: hst }); });
        });
        rows.sort(function (a, b) { return a.r.date < b.r.date ? 1 : -1; });
        if (!rows.length) return '<div class="muted">まだ解いていません</div>';
        return '<table class="simple"><tr><th>日付</th><th>回・範囲</th><th>得点</th></tr>' + rows.slice(0, 15).map(function (x) {
          return '<tr><td>' + fmtShort(x.r.date) + '</td><td>' + h(examName(x.ex)) + '<br><span class="muted">' + h(x.r.label) + '</span></td><td>' + x.r.c + '/' + x.r.n +
            (x.r.pass === true ? '<br><span class="pass">合格ライン</span>' : x.r.pass === false ? '<br><span class="fail">あと一歩</span>' : '') + '</td></tr>';
        }).join('') + '</table>';
      })() + '</div>' +
      '<div class="card"><h2>⚙️ 設定・データ</h2>' +
        '<label class="field">読み上げの速さ<div class="seg">' + [[0.8, 'ゆっくり'], [1, 'ふつう'], [1.2, 'はやい']].map(function (r) {
          return '<button class="' + (S.rate === r[0] ? 'on' : '') + '" onclick="App.setRate(' + r[0] + ')">' + r[1] + '</button>';
        }).join('') + '</div></label>' +
        '<p class="muted" style="margin:0 0 10px">学習記録はこのスマホの中だけに保存されています。機種変更やブラウザのデータ削除に備えて、ときどきバックアップしておくと安心です。</p>' +
        '<button class="btn secondary" onclick="App.exportData()">💾 バックアップを保存</button>' +
        '<button class="btn secondary" onclick="document.getElementById(\'imp\').click()">📂 バックアップから復元</button>' +
        '<input type="file" id="imp" accept="application/json,.json" style="display:none" onchange="App.importData(this)">' +
        '<button class="btn ghost" onclick="App.resetData()">学習記録をすべて消す</button>' +
      '</div>'
    );
  }

  // =============================================================
  // ボタンから呼ばれる操作
  // =============================================================
  const App = {
    // ホーム
    setExam: function () {
      const v = document.getElementById('exam-date').value;
      if (!v) { toast('日付を選んでください'); return; }
      S.examDate = v; editingExam = false; save(); viewHome();
    },
    editExam: function () { editingExam = true; viewHome(); },
    goQuiz: function () { setTab('quiz'); },

    // 単語帳
    termSearch: function (v) { tf.q = v; renderTermList(); },
    termSubj: function (s) { tf.subj = s; viewTerms(); },
    termMode: function (m) { tf.mode = m; viewTerms(); },
    toggleTerm: function (id) {
      if (openTerms.has(id)) openTerms.delete(id); else openTerms.add(id);
      const el = document.getElementById('term-' + id);
      if (el) el.classList.toggle('open');
    },
    toggleFav: function (id) {
      const i = S.fav.indexOf(id);
      if (i >= 0) S.fav.splice(i, 1); else S.fav.push(id);
      save(); refreshTermItem(id);
    },
    setTermLevel: function (id, lv) {
      S.t[id] = lv; markStudied(); save(); refreshTermItem(id);
    },
    speakTerm: function (id) {
      const x = TERMS.find(function (t) { return t.id === id; });
      if (x) speak(x.term + '。' + x.mean);
    },
    startFlash: function (onlyWeak) {
      let ids;
      if (onlyWeak && fc) ids = fc.ids.filter(function (id) { return S.t[id] !== 2; });
      else ids = filteredTerms().map(function (x) { return x.id; });
      if (!ids.length) { toast(onlyWeak ? 'すべて覚えました！' : 'カードがありません'); return; }
      fc = { ids: shuffle(ids), idx: 0, rated: [] };
      viewFlash();
    },
    flip: function () { const el = document.getElementById('flash'); if (el) el.classList.toggle('flipped'); },
    flashRate: function (lv) {
      S.t[fc.ids[fc.idx]] = lv; fc.rated.push(lv); markStudied(); save();
      fc.idx++; viewFlash();
    },
    endFlash: function () { fc = null; viewTerms(); },

    // 吹き出し
    hidePop: hidePop,
    speakEntry: function (uid) { const e = ENT[uid]; if (e) speak(e.title + '。' + e.mean); },
    popSave: function (uid) {
      toggleSaved(uid);
      const b = document.getElementById('pop-save');
      if (b) b.textContent = isSaved(uid) ? '★ 保存済み' : '☆ 保存';
      // 後ろに見えている一覧の☆も合わせて更新
      refreshTermItem(+uid.slice(1));
    },
    openTerm: function (id) {
      hidePop();
      tf.q = ''; tf.subj = 'all'; tf.mode = 'all';
      openTerms.add(id);
      fc = null;
      if (tab !== 'terms') setTab('terms'); else viewTerms();
      const el = document.getElementById('term-' + id);
      if (el) el.scrollIntoView({ block: 'center' });
    },

    // 問題
    openSetup: function (mode) { quizSetup = { mode: mode, subj: 'all', n: mode === 'mock' ? 20 : 10 }; viewQuiz(); },
    setupSet: function (k, v) { quizSetup[k] = v; viewQuiz(); },
    backMenu: function () { if (session && !session.finished) persistKako(); endSession(); session = null; quizSetup = null; viewQuiz(); },

    // 過去問
    kakoRange: function (id, v) { kakoSel[id] = v; },
    kakoGo: function (id, mode) {
      const ex = kakoById(id), rec = kakoRec(id), sel = kakoSel[id] || 'all';
      let nums = [], label;
      if (sel === 'all') { nums = ex.ans.map(function (_, i) { return i + 1; }); label = examName(ex) + '・全125問'; }
      else {
        const sec = ex.sections[+sel];
        for (let n = sec.from; n <= sec.to; n++) nums.push(n);
        label = examName(ex) + '・' + subjById[sec.s].name;
      }
      if (mode === 'kakoE') label += '（本番形式）';
      if (rec.draft && !confirm('途中の「' + rec.draft.label + '」があります。消して新しく始めますか？')) return;
      startKakoSession(id, mode, nums, label);
    },
    kakoResume: function (id) {
      const d = kakoRec(id).draft;
      if (!d) return;
      const qs = d.nums.map(function (n) { return KQ_BY_ID['k' + id + '-' + n]; });
      makeSession(d.mode, qs, { kakoId: id, label: d.label, resume: d });
    },
    kakoMenu: function () { endSession(); session = null; quizSetup = { mode: 'kako' }; viewQuiz(); },
    startQuiz: function () {
      const st = quizSetup;
      let pool;
      if (st.mode === 'mock') pool = QUESTIONS.filter(function (q) { return q.type === 'choice'; });
      else pool = QUESTIONS.filter(function (q) { return (st.mode === 'law' ? q.law : q.lv === st.mode) && (st.subj === 'all' || q.s === st.subj); });
      if (!pool.length) { toast('問題がありません'); return; }
      let qs = shuffle(pool).slice(0, st.n === 'all' ? pool.length : st.n);
      if (st.mode === 'mock') {
        // 本番と同じく科目の順番に並べる
        const order = SUBJECTS.map(function (s) { return s.id; });
        qs.sort(function (a, b) { return order.indexOf(a.s) - order.indexOf(b.s); });
      }
      makeSession(st.mode, qs);
    },
    startReview: function () {
      const list = reviewList().slice(0, 20);
      if (!list.length) { toast('今日の復習はありません'); return; }
      if (tab !== 'quiz') {
        tab = 'quiz';
        document.querySelectorAll('.tabbar button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === 'quiz'); });
        document.getElementById('page-title').textContent = TITLES.quiz;
      }
      makeSession('review', list);
    },
    retryWrong: function () {
      const ss = session;
      const qs = ss.items.filter(function (it) { return !it.ok; }).map(function (it) { return it.q; });
      if (ss.kakoId) {
        // 過去問は問題番号の順のまま、1問ずつ答え合わせで解き直す
        startKakoSession(ss.kakoId, 'kakoP', qs.map(function (q) { return q.kako.n; }), examName(kakoById(ss.kakoId)) + '・まちがえた問題');
        return;
      }
      makeSession('retry', shuffle(qs));
    },
    pick: function (v) {
      const ss = session; if (!ss || ss.finished) return;
      const it = ss.items[ss.idx];
      if (isExamMode(ss.mode)) {
        it.picked = v;
        if (ss.idx < ss.items.length - 1) ss.idx++;
        persistKako();
        viewQuestion();
        return;
      }
      if (it.picked !== null) return;
      it.picked = v;
      it.ok = isCorrect(it.q, v);
      recordAnswer(it.q.id, it.ok);
      persistKako();
      viewQuestion();
    },
    next: function () {
      const ss = session;
      if (ss.idx < ss.items.length - 1) { ss.idx++; persistKako(); viewQuestion(); }
      else finishSession();
    },
    prev: function () { if (session.idx > 0) { session.idx--; persistKako(); viewQuestion(); } },
    finish: function () {
      const left = session.items.filter(function (it) { return it.picked === null; }).length;
      if (left && !confirm('未回答が' + left + '問あります。採点しますか？')) return;
      finishSession();
    },
    quit: function () {
      if (session.kakoId) {
        // 過去問は途中の状態を保存して、過去問メニューへ
        persistKako(); endSession(); session = null; quizSetup = { mode: 'kako' };
        toast('途中から再開できます'); viewQuiz();
        return;
      }
      if (!confirm('問題をやめますか？（ここまでの答えは記録されています）')) return;
      endSession(); session = null; viewQuiz();
    },
    speakQ: function () {
      const q = session.items[session.idx].q, it = session.items[session.idx];
      let text = (q.caseObj ? q.caseObj.text + '。' : '') + q.q;
      if (q.type === 'tf') text += '。正しいか、誤りか。';
      else text += '。' + it.order.map(function (orig, i) { return (i + 1) + '、' + q.c[orig]; }).join('。');
      speak(plain(text));
    },
    speakEx: function () { speak(session.items[session.idx].q.ex); },

    // 成績・設定
    setRate: function (r) { S.rate = r; save(); viewStats(); speak('この速さで読み上げます'); },
    exportData: function () {
      const blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'kaigo-study-backup-' + today() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      toast('バックアップを保存しました');
    },
    importData: function (input) {
      const f = input.files && input.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = function () {
        try {
          const d = JSON.parse(r.result);
          if (!d || typeof d.q !== 'object') throw new Error('bad');
          if (!confirm('今の学習記録を、バックアップの内容で上書きします。よろしいですか？')) return;
          S = Object.assign(defaultState(), d); save(); toast('復元しました'); viewStats();
        } catch (e) { toast('このファイルは読み込めません'); }
        input.value = '';
      };
      r.readAsText(f);
    },
    resetData: function () {
      if (!confirm('学習記録・単語の覚え具合・お気に入り・模擬試験の記録をすべて消します。元に戻せません。よろしいですか？')) return;
      S = defaultState(); save(); toast('記録を消しました'); viewStats();
    }
  };
  window.App = App;

  // ---------- 起動 ----------
  document.querySelectorAll('.tabbar button').forEach(function (b) {
    b.addEventListener('click', function () { setTab(b.dataset.tab); });
  });
  // 点線の言葉のタップを、ほかのボタンより先に受け取る（カードがめくれる等を防ぐ）
  document.addEventListener('click', function (ev) {
    const g = ev.target.closest && ev.target.closest('.gl');
    if (g) { ev.preventDefault(); ev.stopPropagation(); showPop(g); return; }
    // 吹き出しの外をタップしたら閉じるだけにする（うっかり選択肢を選ばないように）
    if (pop.style.display === 'block' && !pop.contains(ev.target)) {
      ev.preventDefault(); ev.stopPropagation(); hidePop();
    }
  }, true);
  // 一部の端末では音声の一覧が遅れて読み込まれるため、先に呼んでおく
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  view();
})();
