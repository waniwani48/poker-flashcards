// premise-drill: PD.ui.guide。読むタブ＝「使い方」7項目＋「コラム」12本の一覧と、1本だけの詳細。
//   html(ctx) -> string  純粋（document を使わない）。ctx.guideOpen が記事 id なら詳細、null なら一覧
//   render(root, ctx)    流し込み＋結線（記事を開く＝ctx.guideOpenItem、一覧へ＝ctx.go('guide')、
//                        「暗記から」＝ctx.memoStart、「最初の1問へ」＝ctx.next）
//   講座ノート（PD.notes。合言葉で開く）は一覧の最上段。解錠済みなら記事一覧、未解錠なら合言葉のカード。
//     詳細は同じ画面で開く（本文は .pd-notes-body）。前へ／次へはノートの並びの中だけで動く
//   既読は localStorage 'pd_read_v1'（{ v:1, read:{ id: ISO日時 } }）。開いた記事を app が markRead する
// 他の UI モジュールは参照しない。記事名・著者名・ソルバー数値は書かない。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};
PD.ui = PD.ui || {};

PD.ui.guide = (function () {
  'use strict';

  var KEY = 'pd_read_v1';
  var GROUP_LABEL = { howto: '使い方', column: 'コラム' };

  function esc(s) {
    return (PD.util && typeof PD.util.esc === 'function') ? PD.util.esc(s) : String(s == null ? '' : s);
  }
  function p(text) { return '<p class="pd-guide-lead">' + text + '</p>'; }
  function ol(items) {
    return '<ol class="pd-guide-list">' + items.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>';
  }
  function ul(items) {
    return '<ul class="pd-guide-list">' + items.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ul>';
  }

  // ---------------------------------------------------------------- 既読の記録

  var mem = {};

  function lsGet() {
    try {
      var s = root.localStorage;
      if (s && typeof s.getItem === 'function') return s.getItem(KEY);
    } catch (e) { /* 触れない環境はメモリへ */ }
    return Object.prototype.hasOwnProperty.call(mem, KEY) ? mem[KEY] : null;
  }
  function lsSet(text) {
    try {
      var s = root.localStorage;
      if (s && typeof s.setItem === 'function') { s.setItem(KEY, text); return true; }
    } catch (e) { return false; }
    mem[KEY] = text;
    return true;
  }
  function lsRemove() {
    try {
      var s = root.localStorage;
      if (s && typeof s.removeItem === 'function') s.removeItem(KEY);
    } catch (e) { /* 無視 */ }
    delete mem[KEY];
  }

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

  function normalizeRead(obj) {
    var rec = { v: 1, read: {} };
    if (isObj(obj) && isObj(obj.read)) {
      Object.keys(obj.read).forEach(function (k) {
        if (typeof obj.read[k] === 'string') rec.read[k] = obj.read[k];
      });
    }
    return rec;
  }

  function loadRead() {
    var raw = lsGet();
    if (raw === null) return normalizeRead(null);
    try { return normalizeRead(JSON.parse(raw)); } catch (e) { return normalizeRead(null); }
  }

  /** 既読にする（初回の日時を残す）。記事 id 以外は無視 */
  function markRead(id) {
    if (!canOpen(id)) return false;
    var rec = loadRead();
    if (!rec.read[id]) rec.read[id] = new Date().toISOString();
    return lsSet(JSON.stringify(rec));
  }

  function exportState() { return loadRead(); }

  /** バックアップの取り込み：既読の和集合（日時は早い方） */
  function importState(obj) {
    if (!isObj(obj)) return { ok: false };
    var inc = normalizeRead(obj);
    var cur = loadRead();
    Object.keys(inc.read).forEach(function (k) {
      if (!cur.read[k] || inc.read[k] < cur.read[k]) cur.read[k] = inc.read[k];
    });
    return { ok: lsSet(JSON.stringify(cur)) };
  }

  // ---------------------------------------------------------------- 記事（一覧の並び＝前へ／次への並び）

  var ARTICLES = [
    // ---- 使い方 ----
    { id: 'order', group: 'howto', title: '毎日の順番', summary: '練習タブの主ボタンに沿って、暗記 → 見積もり → フォールド判断 → じっくり。', isNew: false, body: function () {
      return (
        '<h2 class="pd-guide-lead-title">「このハンドは強い？」をやめて、<br>「自分のレンジの何番目？」で決める練習</h2>' +
        p('相手のベットに直面したとき、答えを見る前に、5つの欄を<strong>上から順に</strong>埋めます。' +
          '欄を全部埋めるまで、コールとフォールドは押せません。答え（GTO Wizard の数字）は、自分で見て入力します。' +
          '外したときは、「どう外したか」を5つの外し方の型から選びます。同じ型が2回出ると、次から欄が1つ増えます。') +
        ol([
          '練習タブの大きなボタンが、今日まだ終わっていない最初のメニューを始めます。順番は<strong>暗記 → 見積もり → フォールド判断 → じっくり</strong>です。',
          '<strong>朝（通勤・スマホ）</strong>：「暗記」です。期日が来た分だけ、思い出して答え、答えを見て、○× を自分で押します（ボードの問題とタップ式の問題は、自動で判定されます）。2〜10分です。',
          '<strong>すきま時間</strong>：「見積もり」です。ランダムなボードで、内訳を当てます。10問で約1分です。',
          '<strong>すきま時間</strong>：「フォールド判断」です。ソルバーで解いたボードで、このハンドをフォールド・コール・レイズのどれにするかを答えます。解いたデータがある端末だけ出ます。10問で約2分です。',
          '<strong>夜</strong>：「じっくり」です。前提票を1〜2スポット解きます（時間は無制限）。10〜15分です。',
          '<strong>日曜</strong>：弱点タブを開きます。暗くなったマスと、増えた欄を見るだけで十分です。'
        ])
      );
    } },
    { id: 'daily', group: 'howto', title: '毎日できること', summary: '暗記・見積もり・じっくりの上限と目安。連続日数の数え方。', isNew: false, body: function () {
      return ul([
        '<strong>暗記</strong>：期日が来た札をすべてと、新規はデッキごとに1日4枚までです。タップ式のレンジ内訳だけは、同じ問いのまとまりごとに、10枚を超える手前までです（1問3秒ほど）。ボード問題は毎日3枚です。目安は 2〜10分です。',
        '<strong>見積もり</strong>：ランダムなボードで、自レンジの内訳（ペア以上・ドロー・Aハイ…）を4択でタップします。1問5秒、10問です。主ボタンは、前回選んだシチュエーションですぐ始まります。選び直したいときは、メニューの「見積もり」から開きます。',
        '<strong>じっくり（前提票）</strong>：何問でもできます。1問目は日替わりの<strong>「今日のボード」</strong>です（その日は誰が開いても同じボード）。目安は1〜2スポット、10〜15分です。',
        '<strong>連続日数</strong>：画面右上の「連続 N 日」です。上のどれか1つをやれば続きます（見積もりは10問終えたとき）。忙しい日は、暗記だけで十分です。'
      ]);
    } },
    { id: 'fold', group: 'howto', title: 'フォールド判断：解いたボードで練習する', summary: 'ソルバーで解いたボードで、フォールド・コール・レイズのどれかを答えます。', isNew: false, body: function () {
      var solvedNote = (PD.solved && typeof PD.solved.note === 'function') ? PD.solved.note('bb_call_btn') : '';
      return (
        p('ソルバーで実際に解いたボードを使って、相手のベットに<strong>このハンドをフォールド・コール・レイズのどれにするか</strong>を答える練習です。' +
          'ときどき、フォールドする量や、区分ごとのフォールドの割合を当てる問題も混ざります（10問）。') +
        ul([
          '<strong>答えは、ソルバーで解いた解です</strong>。アプリの目安の並びで決めた答えではありません。答え合わせでは、区分ごとの表と、13×13のレンジ表で、そのボードの全体を見られます。',
          '場面は最初の画面で選べます。BTN 対 BB のシングルレイズドポットは、いつでも選べます。',
          '講座ノートを開けていると、BB vs UTG・HJ・CO・SB の場面と、3ベットポット（BTN が BB の 3ベットにコール）も選べます。3ベットポットのレンジは、ハンドごとの頻度で作っています。',
          '<strong>前提があります</strong>。場面ごとの前提は、開始画面と答え合わせに出ます。たとえばシングルレイズドポットは、次のとおりです。' + (solvedNote ? esc(solvedNote) : ''),
          '<strong>混ざるハンドは出しません</strong>。フォールドするかどうかが入り混じるハンドや、コールとレイズが入り混じるハンドは、答えを1つに決められないので、出題していません。レンジ表では「混ざる」と表示します。',
          'GTO Wizard と照合しました。<strong>フォールドするかどうか</strong>は、BTN 対 BB は3枚、BB 対 UTG・HJ・CO・SB は各2枚、3ベットポットは3枚のボードで、ハンドの種類ごとに比べました。はっきりした種類は、すべて一致しています。',
          '<strong>コールかレイズか</strong>は、BTN 対 BB の3枚のボード（K72 レインボー・T86 ツートーン・987 ツートーン、ベットは 33% と 75%）で比べました。コールが正解になる92種類は、すべて Wizard でもコールが最多です。レイズが正解になる6種類は、5種類が Wizard でもレイズが最多で、1種類（987 ツートーンで 75% ベットを受けた 99）は Wizard ではコールのほうが多くなりました。レイズの答えは、コールの答えほど固くありません。ほかの場面のコールかレイズかは、まだ照合していません。',
          '内訳の見積もりと<strong>交互にやる</strong>と効きます。内訳で「降りる原資がどれだけあるか」をつかみ、フォールド判断で「自分のハンドはどちら側か」を確かめる、という順です。'
        ])
      );
    } },
    { id: 'bet', group: 'howto', title: 'ベット判断：打つ側の席で練習する', summary: '打つ側の席で、ベットかチェックかを答えます。', isNew: false, body: function () {
      var betNote = (PD.solved && typeof PD.solved.note === 'function') ? PD.solved.note('bb_call_btn') : '';
      return (
        p('ソルバーで実際に解いたボードを使って、打つ側（BTN）の席で<strong>このハンドをベットするか、チェックするか</strong>を答える練習です。' +
          '10問です。ベットの割合を当てる問題は出しません。') +
        ul([
          '<strong>何を練習するか</strong>：自分のハンドが、ベットする側かチェックする側かを、ボードごとに見分けることです。区分ごとの表と13×13のレンジ表で、そのボードの全体も見られます。',
          '<strong>答えは、ソルバーで解いた解です</strong>。アプリの目安の並びで決めた答えではありません。ベットとチェックが入り混じるハンドは、答えを1つに決められないので、判断の問題には出しません。',
          '<strong>降ろせるハンドの見方</strong>：相手がフォールドするハンドのうち、いま自分に勝っているものが少ないなら、打っても得が小さくなります。降ろしたいのは、自分より強いハンドです。',
          '場面は最初の画面で選べます。BTN 対 BB のシングルレイズドポットは、いつでも選べます。',
          '講座ノートを開けていると、BB vs UTG・CO・SB の場面も選べます。',
          '<strong>割合を当てる問題は出しません</strong>。この解はベットサイズが 33% と 75% の2種類だけで、GTO Wizard（4種類）とはベットの割合が 10pt ほどずれるためです。ハンドごとの「ベットかチェックか」は、はっきりしたハンドで一致することを確かめています。',
          '<strong>出す場面を絞っています</strong>。HJ のオープンと 3ベットポットは、GTO Wizard と向きが逆のハンドが見つかったので、ベット判断には出していません。出題するのは、ベットかチェックかが 95% 以上はっきりしているハンドだけです。',
          '<strong>前提があります</strong>。場面ごとの前提は、開始画面と答え合わせに出ます。' + (betNote ? 'たとえばシングルレイズドポットは、次のとおりです。' + esc(betNote) : '')
        ])
      );
    } },
    { id: 'sheet', group: 'howto', title: '前提票の5欄', summary: 'この順番が、考える順番。', isNew: false, body: function () {
      return ol([
        '<strong>サイズ → 必要フォールド%</strong>：相手のベット額から、自レンジの何%を降りてよいかを出します。',
        '<strong>自レンジの3バケツ</strong>：トラッシュ（Qハイ以下）、ハイカード、ペア以上が、何%ずつかを出します。',
        '<strong>トラッシュの中でドローを持つハンド</strong>：弱く見えて、守る側に移るハンドです（ガット・オープンエンド・バックドア）。これでエアー（ペアもドローも無いハンド）が縮みます。',
        '<strong>フォールドするハンドを挙げる</strong>：まず、エアーを全部降ろして足りるかを数えます。そのうえで、実際に降ろすハンドをハンド名で挙げます。解では、バックドアのあるエアーが残り、バックドアの無い弱い Aハイ・Kハイ が降りることがあります。',
        '<strong>自分のハンドはどこか</strong>：2枚で見ます（キッカーにドローが付くか）。そのうえで、フォールドするハンドの中・境界・上のどこにあるかと、コールかフォールドかを決めます。'
      ]);
    } },
    { id: 'judge', group: 'howto', title: '答え合わせ', summary: 'アプリ判定の土台は、設定のレンジ表。', isNew: false, body: function () {
      return ul([
        '確定すると、「アプリ判定」が①〜⑤の ○× と正解の値を出します。土台は<strong>設定の「BB の守りレンジ表」</strong>（13×13）です。①〜③と④のエアーの量は、レンジ表からの計算です。④のハンド名と⑤は、自分のソルバーで解いたボードの答えで採点します。じっくり1問は解いたボードから出題され、新しい問題のベットサイズは 33% です（50% の解はまだ無いため）。',
        'レンジ表が空だと、判定は出ません。最初に一度、Wizard で BB が応答する場面を見ながら埋めてください。マスをタップするたびに、フォールド、コール、3ベット、混合の順に切り替わります。',
        'Wizard は<strong>任意の検算</strong>です。開くなら先にログインしておき、見た数字を「Wizard で見た数字を入れる」に入れてください。⑤の採点は、そちらを優先します。'
      ]);
    } },
    { id: 'types', group: 'howto', title: '自己採点と外し方の型', summary: '過程が9点、答えが1点。外したときは、外し方の型を1つ選びます。', isNew: false, body: function () {
      return ul([
        '採点は、過程が9点、答えが1点です。<strong>ドロー付きのトラッシュを守ると言えたか</strong>が、最大の配点です。',
        '外したときは、外し方の型を1つ選びます。<strong>レンジ状態</strong>（居ないハンドを数えた）、<strong>定石忘れ</strong>（暗記値を外した）、<strong>決まり違い</strong>（条件の違う決まりを使った）、<strong>強さ順</strong>（役の強さで並べた）、<strong>中庸</strong>（極端が正解なのに、真ん中に寄せた）の5つです。',
        '同じ型が同じボードの種類で2回出ると、次回から、その型を直すための欄が前提票に増えます。増えた欄は消えません。'
      ]);
    } },
    { id: 'map', group: 'howto', title: '弱点マップの見方', summary: '行はボードの種類、列は5つの外し方の型です。数字は出ません。', isNew: false, body: function () {
      return ul([
        '行は、出題済みのボードの種類です。列は、5つの外し方の型です。',
        '同じ外し方が続くとマスが暗くなり、続けて正解すると明るくなります。「＋」は、前提票に欄が追加された印です。続けて4回正解すると、暗さが消えます。',
        '数字は出ません。「どこが暗くて、どこが明るくなってきたか」だけ見てください。'
      ]);
    } },
    { id: 'goals', group: 'howto', title: '最初の2週間の目標', summary: '10スポットで外し方の型が分かり、20スポットで概算が出ます。', isNew: false, body: function () {
      return ul([
        '10スポット：自分の外し方の型が、1〜2個分かります。',
        '20スポット：ボードを見た瞬間に、3バケツ%の概算が出ます。',
        'やらないことは、記事を読み返して解くこと、マップの色を気にすること、正解したかで一喜一憂することです。'
      ]);
    } },

    // ---- コラム：新しい5本（上） ----
    { id: 'c-three', group: 'column', title: '考える順番は3段：土台 → 自分のハンド → ズレ', summary: '「相手を読む」は3段目。1段目と2段目が即答できて、はじめて使える。', isNew: true, body: function () {
      return ul([
        '強い人の考え方を並べると、言い方は違っても同じ順番になっている。',
        '<strong>1. 土台</strong>：レンジ全体で、どのサイズを、どの頻度で打つか（受ける側なら、どれだけ降りてよいか）。',
        '<strong>2. 自分のハンド</strong>：そのレンジの中で、このハンドは上か下か。',
        '<strong>3. ズレ</strong>：相手やプールが理論からどちらにずれているかを、根拠つきで足す。',
        '「理論と違う＝間違い」ではない。大事なのは「どの方向に、何を根拠に」ずらすかを言えること。',
        '3だけをやるのは、読みではなく当て推量になる。1と2に時間がかかると、3まで頭が回らない。だから1と2は、考えるものではなく<strong>即答するもの</strong>にしておく。',
        'このアプリの対応：暗記＝1の数字（必要なフォールド量、レンジの形）。見積もり＝2の感覚（このボードで何がどれだけ残るか）。じっくり＝1と2を通しで。3はこのアプリでは扱わない。'
      ]);
    } },
    { id: 'c-fund', group: 'column', title: '降りる原資は、ボードのつながりで決まる', summary: '「30% 降りる」をどの札で払うか。答えはボードを見た瞬間にほぼ決まっている。', isNew: true, body: function () {
      return ul([
        '自分のレンジを5つに分ける：<strong>残り</strong>（Q以下でペアもドローも無い）、<strong>Kハイ</strong>、<strong>Aハイ</strong>、<strong>ドロー</strong>、<strong>ペア以上</strong>。おおよそ弱い順だが、実際にフォールドする順番は、この通りにはならない（下の解を参照）。',
        '降りる原資（ペアもドローも無いハンド）＝ 100 − ペア以上 − ドロー。',
        '<strong>ペア以上はだいたい 40%</strong>。ポケット 13 に、ボードのカード1枚ごとのペア率（A は 18、K〜9 は 14、8〜5 は 8、4以下は 4）を足す。K72 なら 13＋14＋8＋4＝39。',
        '<strong>ドローは2つの足し算</strong>。フラッシュドローは2トーンで約 11（レインボーは 0）。ストレートドローは、つながりが無ければ 0、2枚が近ければ約 7、3枚つながると約 26。',
        'だから原資は、<strong>K72 で約 62、T72 で約 54、T86 で約 30、987 の2トーンで約 12</strong>。つながるほど消える。',
        'ソルバーで解いた結果（BTN の 33% ベットに、BB は全体の約 30〜38% をフォールドする）：<strong>K72</strong> は、残りの 70% と Aハイ の 20% をフォールドする。残りを全部降りるのではなく、バックドアつきのスーテッドは続け、バックドアなしの弱い Aハイ（A5o など）を降りる。<strong>T86</strong> は、残りと Kハイ のほぼ全部、Aハイ の約3分の2に加えて、弱いペアも約1割降りる。<strong>987 の2トーン</strong>は、ハイカードを全部降りても足りず、ドローの約4分の1とペアの約6分の1を降りる。',
        '内訳の数字は、BB が BTN のオープンにコールしたレンジを、このアプリのレンジ表から数えたもの（±2 程度の目安）。フォールドの数字は、手元のソルバーで解いたもので、フォールド判断の練習と同じデータ。',
        '見積もりの練習は、この感覚を付けるためにある。'
      ]);
    } },
    { id: 'c-shape', group: 'column', title: 'レンジの形は3つ：広い・凝縮・ポラー', summary: '同じボードでも、誰のレンジかで「降りる札」の量がまるで違う。', isNew: true, body: function () {
      return ul([
        '<strong>広い</strong>（シングルレイズドポットでコールした側）：ほぼ半分が「残り」。降りる札に困らない。',
        '<strong>凝縮</strong>（3ベットにコールした側）：「残り」が半分以下に減り、ポケットが倍になる。安いハンドでフォールドを払いにくい。4ベットにコールした側は、3ベットしたときの形とほぼ同じになる。',
        '<strong>ポラー</strong>（3ベットした側）：Aハイ が厚く、その中にバリューとブラフが同居する。「残り」はブラフの枠。',
        '形を決めているのは<strong>入場料</strong>。安く入れた場面ほど「残り」が残り、高い入場料を払った場面ほど凝縮する。大事なのはサイズそのものより、スタックに対する比率。',
        'オープンした側も同じ見方ができる。UTG のオープンレンジは、つながったボードでは「残り」がほぼ 0 になる。BB のコールレンジとは別物。',
        '凝縮したレンジでは、必要なフォールド量の目安が当てにならなくなる。ボードが刺されば、ほとんど降りない。外れれば、まとめて降りる。間が無い。',
        'だから3ベット以降で先に見るのは「このボードは、凝縮した側のどこに刺さるか」。'
      ]);
    } },
    { id: 'c-bluff', group: 'column', title: 'ブラフの量は、それまでに積んだサイズで決まる', summary: 'リバーで迷ったら、相手がそこまでにどう打ってきたかを見る。', isNew: true, body: function () {
      return ul([
        '均衡では、リバーのベットに含まれるブラフの割合はサイズで決まる：ベットがポットの s 倍なら s ÷（1＋2s）。33% で 20%、50% で 25%、75% で 30%、ポットで 33%。',
        '現実のプレイヤーは、ここからずれる。よく出てくる傾向は2つ。',
        '<strong>フロップから大きく打ち続けるラインは、ブラフが足りなくなりやすい</strong>。人はエクイティのあるハンドでしかブラフを続けないので、大きいサイズを重ねるほど、エアーが先に尽きる。',
        '<strong>フロップが小さく、途中にチェックが入るラインは、ブラフが多くなりやすい</strong>（ディレイCベット、ベット・チェック・ベットなど）。小さいポットは、気軽に手を出されやすい。',
        'もう1つ：<strong>均衡に無いサイズ</strong>を使う相手は、ハンドの強さどおりに打っていることが多い。',
        'これは3段目（ズレ）の話で、プールによって違う。向きを覚えておき、自分の環境のデータで確かめる。'
      ]);
    } },
    { id: 'c-shift', group: 'column', title: 'ズレを足すときの決まり', summary: '相手の癖を突くときに、やりすぎないための3つの決まり。', isNew: true, body: function () {
      return ul([
        '<strong>仮定するズレは1か所だけ</strong>。「相手はここで少し降りすぎる」という小さな仮定1つで、こちらの戦略は大きく動く。仮定を2つ3つ重ねると、もう検算できない。',
        '<strong>次のストリートへの波及を考える</strong>。フロップで相手がたくさん降りるなら、ターンに残っている相手のレンジは強い。フロップで得をした分、ターンは慎重に。',
        '<strong>動かしてよいのは、境界のハンドだけ</strong>。「相手は3ベットが少ない」は、もともとコールとフォールドが半々のハンドを降りる理由にはなる。はっきりコールのハンドを降りる理由にはならない。',
        'おまけ：リバーの小さいベット（ブロックベット）には、降りすぎる人が多く、レイズする人は少ない。薄いバリューがあるなら、自分から小さく打つ回数を増やしてよい。'
      ]);
    } },

    // ---- コラム：既存7本 ----
    { id: 'c-anchor', group: 'column', title: 'アンカーの話（なぜ1セットで足りて、どこで壊れるか）', summary: '13・18・23・46 だけ覚える。ポットが育つと、なぜ壊れるか。', isNew: false, body: function () {
      return (
            '<p class="pd-guide-lead">②で使うアンカーは丸暗記しなくていい。覚えるのは <strong>13</strong> ひとつと「形」だけ：' +
            '<strong>13（ポケット）→＋5→18（Kハイ）→＋5→23（Aハイ）→てっぺんの倍＝46（トラッシュ）</strong>。' +
            'トラッシュがほぼ半分なのは、BB のコールレンジが「降りるには惜しい Q 以下のスーテッド」だらけだから。</p>' +
            '<p class="pd-guide-lead"><strong>なぜ相手のポジションで変わらないのか。</strong>' +
            'どの対面でも丸ごとコールに残る帯（ポケット 22〜99・A スーテッド・K スーテッド）が同じで、' +
            '増減するのは「低スーテッドとオフスートの下限」という1本の線だけ。全バケツがほぼ比例して伸び縮みするので、割合は動かない。' +
            'しかも現実の 6max は狭いポジションほど小さく開く（UTG 2.0bb）ので、「狭いから狭く守る」と「安いから広く守る」が打ち消し合う。' +
            '唯一の例外が vs SB：99・TT が3ベットに抜けて、ポケットだけ 13→9 に落ちる。</p>' +
            '<p class="pd-guide-lead"><strong>ただし、ポットが育つと壊れる</strong>（同じツリーの実測概算）：</p>' +
            ul([
              'SRP の BB コール：ポケット13／Aハイ23／Kハイ18／トラッシュ <strong>46</strong>',
              '3ベットポットの BTN コール側（凝縮）：ポケット<strong>26</strong>／Aハイ33／Kハイ22／トラッシュ <strong>19</strong> ＝「半分ゴミ」→「8割実弾」',
              '3ベットポットの BB 3ベット側（ポラー）：Aハイ<strong>38</strong>（AK・AQ＋A5s/A4s）／トラッシュ 26 はブラフ枠',
              '4ベットポットの BB コール側：ポケット<strong>17</strong>／Aハイ<strong>32</strong>（AK・AQs・A5s はジャムに抜ける）／Kハイ18／スーテッドコネクターなどが32残る。3ベットしたときの形（19／38／17／26）とほぼ同じ'
            ]) +
            '<p class="pd-guide-lead">含意：ポットが育つほどポケットが倍増しトラッシュが減る（46→19）＝<strong>「安いハンドでフォールドを払う」余地が小さくなる</strong>。' +
            'だからキャップ側は、暗記値どおりでなく多めに降りる（暗記カードの「4ベットポットはオーバーフォールド」の正体）。' +
            'アンカーは<strong>ポットタイプごとに1セット</strong>。このドリルは SRP だけなので、今は 13/18/23/46 だけで戦える。</p>'
      );
    } },
    { id: 'c-rank', group: 'column', title: '役じゃなくレンジ内順位（⑤の正体）', summary: '役名ではなく、自レンジの弱い方から数えた位置で決める。', isNew: false, body: function () {
      return (
            '<p class="pd-guide-lead">「トップペアだからコール」「A ハイだからフォールド」——役名で決めた瞬間に⑤は外れる。' +
            '判定の正体は<strong>「自レンジの弱い方から数えて何%地点に居るか」対「必要フォールド%」</strong>の比較だけで、役名は出てこない。' +
            '必要フォールド% が 30 なら、下位 30% に入っていればトップペアだろうが降りるし、上位 70% に入っていれば A ハイだろうが守る。</p>' +
            '<p class="pd-guide-lead">役名が信用できないのは、<strong>レンジ内の順位がストリートごとに入れ替わる</strong>から。2つの動きがある：</p>' +
            ul([
              '<strong>再序列化</strong>：K75 でコールした大量の Ax は、ターンの A でトップペアに昇格する。すると旧トップペアの Kx が相対的に降格して、KJ ですらフォールド側へ落ちる。',
              '<strong>シフト</strong>：前のストリートで弱かったハンドがボードで強化されると、レンジの下限ごと上がる。QJ4-9s ではトップペアがフォールドなのに、K75-Td ではトップペアがコールなのはこれ。「同じ役」でも住んでいるレンジが違う。'
            ]) +
            '<p class="pd-guide-lead">⑤の2枚チェック（BDFD・BDSD・ガット）が境界で効くのも同じ理屈。' +
            '境界付近は役がほぼ同じハンドの渋滞だから、<strong>2枚目に付いたおまけが順位を1〜2段動かして、コールとフォールドを分ける</strong>。' +
            'だから「A ハイで終わらせない。2枚で見る」。</p>'
      );
    } },
    { id: 'c-link', group: 'column', title: '弱く見えて繋がるハンド（③の正体）', summary: 'ドローを守ると、降ろされる負担が弱いハイへ波及する。', isNew: false, body: function () {
      return (
            '<p class="pd-guide-lead">③は前提票でいちばん配点が重い（4点）。理由は、ここが<strong>「降ろされるハンドの総量」を決める分かれ目</strong>だから。</p>' +
            '<p class="pd-guide-lead">678 のようなコネクテッドなボードでは、9T・54・ガット持ちが「エアーに見えて実は OESD／ストレート」で守る側に回る。' +
            'すると<strong>エアー（ペアもドローも無いハンド）が縮む</strong>。フォールドは縮んだエアーからしか払えないので、' +
            'エアーが必要フォールド% に届かず、<strong>フォールドの負担がドロー無しの弱ハイカードへ波及する</strong>。' +
            '「ドローを守る」と「弱ハイカードが余計に降ろされる」はセットで起きる、ここが肝。</p>' +
            '<p class="pd-guide-lead">見落としやすいのが2つ：</p>' +
            ul([
              '<strong>バックドア</strong>：ドライな K75r ですら、BDFD・BDSD 持ちのトラッシュがレンジの 25〜30% を占める（実測）。1枚ドローが無い＝移る量 0 ではない。',
              '<strong>フラッシュドロー</strong>：(a) のランク選択はストレートドロー専用。2トーンのボードなら (a) が「無し」でも FD で移る量は 10% 前後入る。'
            ]) +
            '<p class="pd-guide-lead">手順はいつも同じ：②のトラッシュから③で移る分を引いた残りが④のエアー。' +
            'この引き算を飛ばして「弱い順＝役の弱い順」で数え始めると、外し方の型でいう「強さ順」になる。</p>'
      );
    } },
    { id: 'c-eq', group: 'column', title: 'EQ（エクイティ）差とオーバーフォールドの地図（①の上級編）', summary: '暗記値より多めに降りてよいスポットと、戻るスポット。', isNew: false, body: function () {
      return (
            '<p class="pd-guide-lead">①の暗記値（33%→30 など）は出発点で、<strong>自レンジが相手レンジよりエクイティで劣るほど、暗記値を超えて降りてよい</strong>（オーバーフォールド）。' +
            'どこで超えて、どこで暗記値に戻るのか。地図はこうなっている。</p>' +
            '<p class="pd-guide-lead"><strong>超えるスポット（多めに降りる）：</strong></p>' +
            ul([
              '<strong>4ベットポット</strong>：コールレンジがキャップされて脆い（上位のほとんどはジャムに抜けている）。A ハイのボードでは 10% の Cベットにすら半分降りる実測がある。',
              '<strong>vs UTG のフロップ</strong>：レンジ差が最大の対面。',
              '<strong>ポラーなハンドが抜けた後のキャップドレンジ</strong>：強いハンドを前のアクションで出し切った残り。',
              '<strong>ワイドに守ったポット（リンプ等）</strong>：母数が弱い。'
            ]) +
            '<p class="pd-guide-lead"><strong>暗記値どおりに戻るスポット：</strong>BTN vs BB のようにレンジ差が小さい対面。' +
            'そしてもう1つが見落としがち——<strong>トラッシュが落ちた後のターン</strong>。' +
            'フロップで BB がオーバーフォールドすると（弱ペア・裸の下ヒットがピュアフォールド）、ターンに持ち込まれたレンジは強く狭く、EQ はほぼ拮抗する（KT53 で BB52:UTG48 の実測）。' +
            '<strong>EQ差はトラッシュが落ちるストリートで消費される</strong>。「プリフロップで劣っていたからターンもまだ劣位」は誤りで、参照は常に「その時点のレンジ EQ」。</p>'
      );
    } },
    { id: 'c-alpha', group: 'column', title: '計算上の α 25 と暗記値 30 の差はどこから来るか', summary: '計算上の α 25% と暗記値 30% の 5pt は何か。', isNew: false, body: function () {
      return (
            '<p class="pd-guide-lead">33% ベットの計算上の α（ベット÷(ベット＋ポット)）は 25%。なのに暗記値は 30。この 5pt は何か。</p>' +
            '<p class="pd-guide-lead">計算上の α は「相手のブラフを 0EV にする最低ライン」で、<strong>自分のハンドがポットを取り切れる前提</strong>の数字。' +
            '現実の BB は3つの重りを背負っている（ここは実測値への私の因果の読み）：</p>' +
            ul([
              '<strong>実現エクイティ</strong>：OOP の弱いハンドは、持っているエクイティを最後まで実現できない。紙の上で 30% あるハンドが実際には 25% 分しか取れないなら、守る価値のラインは上がる。',
              '<strong>レンジ EQ の劣位</strong>：BB のコールレンジ vs オープンレンジは基本劣位。境界のハンドは以降のストリートでも不利な判断を迫られ続ける。',
              '<strong>以降のベットに晒される</strong>：フロップを守ってもターン・リバーの弾が待っている。境界のハンドのコールは「1回分の価格」では済まない。'
            ]) +
            '<p class="pd-guide-lead">だから実践値は「計算上の α より少し多めに降りる」側に寄る。33%→30、50%→40、75%→50、125%→60。' +
            '逆に言うと、<strong>この 5〜10pt の上乗せは既にレンジ劣位の分を織り込んでいる</strong>ので、普通の SRP でさらに感覚で上乗せすると降りすぎになる。' +
            '追加で盛るのは上のコラムのオーバーフォールドスポットだけでいい。</p>'
      );
    } },
    { id: 'c-board', group: 'column', title: 'ボード7分類の話（なぜこの分け方か）', summary: '7分類は、BB のレンジがどう当たるかの分類。', isNew: false, body: function () {
      return (
            '<p class="pd-guide-lead">弱点マップの行になっている7分類（ドライ・ハイ／ブロードウェイSD／ミドル／ロー／ペア／モノトーン／トリップス）は、' +
            '見た目の分類ではなく<strong>「BB のレンジがどう当たるか」の分類</strong>になっている。</p>' +
            ul([
              '<strong>ドライ・ハイ（K72r 等）</strong>：BB のハイカード枠（A23・K18）の片方がペア化し、残りは当たらない。相手（BTN）はほぼ全レンジでベットできる（K72r・Q72r はピュアなレンジベットの実測）。',
              '<strong>A ハイだけ例外</strong>：BB は A ハイボードでハイカード枠がほぼ消える（Ax がペア化、Kx だけ残る）。一方 BTN も「BB が Ax をあまり持たない」ことを知っていて、マージナルを打つ価値が薄く、A72r はチェック約48%。「ハイ＝レンジベット」は K・Q ハイ限定。',
              '<strong>ミドル（T・9 ハイ）</strong>：ハイカード枠 41 がフルに残る＝BB のレンジが刺さりやすく、しかも T・9 はスーテッドコネクター帯でペア化も厚い（ランク密度 17〜22）。BTN のベット頻度が落ちる。',
              '<strong>ロー（8 以下）</strong>：同じくハイカード枠は残るが、ペア化は薄い。トラッシュの中のドロー（③）が最大になるボードの種類。',
              '<strong>ペア／モノ／トリップス</strong>：役の底が変わる（ペアの価値が落ちる／フラッシュが完成している）ので、序列のルールごと別物。だから別の行。'
            ]) +
            '<p class="pd-guide-lead">判別の軸は1つ：<strong>「相手に継続帯があり、自分のマージナルに打つ価値があるか」</strong>。' +
            'ボードの種類ごとに②③の形がパターン化してくるので、同じ種類を2〜3回やると「見た瞬間に3バケツの概算が出る」状態に近づく。</p>'
      );
    } },
    { id: 'c-types', group: 'column', title: '外し方の5つの型（自分がどう外すかを知る）', summary: '弱点マップの列は「どう壊れたか」。見分け方の順番。', isNew: false, body: function () {
      return (
            '<p class="pd-guide-lead">弱点マップの列は「どの知識が無いか」ではなく<strong>「どういう壊れ方をしたか」</strong>の分類。見分けの順番ごと覚えるといい。</p>' +
            ul([
              '<strong>レンジ状態</strong>：自レンジに居ないハンドを数えた（3ベットに回った上位、プリフロップで降りた下位）。④で挙げたハンド名に AA や 72o が混ざる、%でなく「多い・少ない」の形容詞で済ませるのが兆候。',
              '<strong>定石忘れ</strong>：暗記値そのものを思い出せていない。①が暗記値から大きく外れる、①を最後に埋める、が兆候。直すには「暗記」を使う。',
              '<strong>決まり違い</strong>：決まりは知っているが、条件の違う決まりを使った。50% に 33% の値で処理する、レインボーでフラッシュの決まりを使う、など。「条件→決まり」を1行で言えるかで確かめる。',
              '<strong>強さ順</strong>：役の強さで並べた。④がランク順の単調な並び、⑤の2枚チェック無視が兆候。上のコラム「レンジ内順位」が対策になる。',
              '<strong>中庸</strong>：正解が極端（ピュアフォールド／ピュアコール）なのに真ん中に寄せた。確信度 40〜60% が続くのが兆候。先に「極端な側はどちらか」を書いてから、量を調整する。'
            ]) +
            '<p class="pd-guide-lead">同じ型×同じボードの種類が2回出ると前提票に欄が増えるのは、この分類を「次の1問の手順」に変える仕掛け。' +
            '外し方の型の自己申告の精度が上がるほど、マップと追加欄が正しく効く。迷ったら「どの欄で最初に手が止まったか」が型のヒントになる。</p>'
      );
    } }
  ];

  // ---------------------------------------------------------------- 検索

  function hasId(id) {
    for (var i = 0; i < ARTICLES.length; i++) if (ARTICLES[i].id === id) return true;
    return false;
  }
  function indexOfId(id) {
    for (var i = 0; i < ARTICLES.length; i++) if (ARTICLES[i].id === id) return i;
    return -1;
  }
  function firstId() { return ARTICLES[0].id; }

  // ---------------------------------------------------------------- 講座ノート（PD.notes）

  function notesApi() {
    var n = PD.notes;
    return (n && typeof n.available === 'function' && n.available()) ? n : null;
  }
  function notesUnlocked() {
    var n = notesApi();
    return !!(n && typeof n.isUnlocked === 'function' && n.isUnlocked());
  }
  function noteList() {
    return notesUnlocked() ? (PD.notes.list() || []) : [];
  }
  function hasNote(id) {
    if (!id || !notesUnlocked()) return false;
    var l = noteList();
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return true;
    return false;
  }
  /** 記事（使い方・コラム）か、解錠済みのノートの id か */
  function canOpen(id) { return hasId(id) || hasNote(id); }

  function notesHtml(read) {
    var n = notesApi();
    if (!n) return '';
    var count = typeof n.count === 'function' ? n.count() : 0;
    if (!notesUnlocked()) {
      return '<section class="pd-guide-group pd-notes-group" data-group="notes" aria-labelledby="pd-guide-h-notes">' +
        '<h2 id="pd-guide-h-notes" class="pd-guide-group-title">講座ノート</h2>' +
        '<div class="pd-card pd-notes-lock">' +
          '<p class="pd-notes-lock-title">講座ノート（' + esc(count) + '本）</p>' +
          '<p class="pd-small pd-mute pd-notes-lock-sub">合言葉を入れると読めます</p>' +
          '<div class="pd-notes-form">' +
            '<input type="text" class="pd-input pd-notes-pass" aria-label="合言葉" placeholder="合言葉" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" inputmode="text">' +
            '<button type="button" class="pd-btn pd-btn-primary pd-notes-open" data-act="notes-unlock">開く</button>' +
          '</div>' +
          '<p class="pd-notes-msg pd-small" role="alert" aria-live="polite"></p>' +
        '</div>' +
      '</section>';
    }
    var items = noteList().map(function (a) {
      return itemHtml({ id: a.id, title: a.title, summary: a.summary, isNew: false }, read);
    }).join('');
    return '<section class="pd-guide-group pd-notes-group" data-group="notes" aria-labelledby="pd-guide-h-notes">' +
      '<h2 id="pd-guide-h-notes" class="pd-guide-group-title">講座ノート</h2>' +
      '<ul class="pd-guide-items">' + items + '</ul>' +
      '<button type="button" class="pd-btn pd-btn-ghost pd-notes-forget" data-act="notes-lock">この端末の鍵を消す</button>' +
    '</section>';
  }

  // ---------------------------------------------------------------- 一覧

  function itemHtml(a, read) {
    var unread = !read[a.id];
    return '<li><button type="button" class="pd-guide-item" data-act="guide-open" data-id="' + esc(a.id) + '"' + (unread ? ' data-unread="1"' : '') + '>' +
      '<span class="pd-guide-item-main">' +
        '<span class="pd-guide-item-title">' + esc(a.title) + '</span>' +
        '<span class="pd-guide-item-sum pd-small pd-mute">' + esc(a.summary) + '</span>' +
      '</span>' +
      '<span class="pd-guide-item-flags">' +
        (a.isNew ? '<span class="pd-guide-new">新着</span>' : '') +
        (unread ? '<span class="pd-guide-dot" role="img" aria-label="未読"></span>' : '') +
      '</span>' +
    '</button></li>';
  }

  function groupHtml(group, read) {
    var items = ARTICLES.filter(function (a) { return a.group === group; });
    return '<section class="pd-guide-group" data-group="' + group + '" aria-labelledby="pd-guide-h-' + group + '">' +
      '<h2 id="pd-guide-h-' + group + '" class="pd-guide-group-title">' + GROUP_LABEL[group] + '</h2>' +
      '<ul class="pd-guide-items">' + items.map(function (a) { return itemHtml(a, read); }).join('') + '</ul>' +
    '</section>';
  }

  function listHtml() {
    var read = loadRead().read;
    return '<div class="pd-guide pd-guide-list-view">' +
      '<h1 class="pd-guide-title">読む</h1>' +
      notesHtml(read) +
      groupHtml('howto', read) +
      groupHtml('column', read) +
    '</div>';
  }

  // ---------------------------------------------------------------- 詳細

  function detailHtml(ctx, id) {
    var i = indexOfId(id);
    var a = ARTICLES[i];
    var prev = i > 0 ? ARTICLES[i - 1] : null;
    var next = i < ARTICLES.length - 1 ? ARTICLES[i + 1] : null;
    var pager =
      '<nav class="pd-guide-pager" aria-label="前後の記事">' +
        (prev ? '<button type="button" class="pd-btn pd-btn-ghost pd-guide-prev" data-act="guide-open" data-id="' + esc(prev.id) + '"><span class="pd-guide-pager-dir">← 前へ</span><span class="pd-guide-pager-title">' + esc(prev.title) + '</span></button>' : '<span></span>') +
        (next ? '<button type="button" class="pd-btn pd-btn-ghost pd-guide-next" data-act="guide-open" data-id="' + esc(next.id) + '"><span class="pd-guide-pager-dir">次へ →</span><span class="pd-guide-pager-title">' + esc(next.title) + '</span></button>' : '<span></span>') +
      '</nav>';
    var first = !!(ctx && ctx.guideFirst);
    var actions = first
      ? '<div class="pd-guide-actions">' +
          '<button type="button" class="pd-btn pd-btn-primary pd-btn-block" data-act="guide-memo">暗記から始める</button>' +
          '<button type="button" class="pd-btn pd-btn-ghost pd-btn-block" data-act="guide-drill">最初の1問へ</button>' +
        '</div>'
      : '';
    return '<article class="pd-guide pd-guide-detail" data-id="' + esc(a.id) + '">' +
      '<button type="button" class="pd-btn pd-btn-ghost pd-guide-back" data-act="guide-back">← 一覧</button>' +
      '<p class="pd-guide-eyebrow pd-mono">' + esc(GROUP_LABEL[a.group]) + '</p>' +
      '<h1 class="pd-guide-title">' + esc(a.title) + '</h1>' +
      '<div class="pd-guide-body">' + a.body() + '</div>' +
      actions +
      pager +
    '</article>';
  }

  function noteDetailHtml(id) {
    var l = noteList();
    var i = -1;
    for (var k = 0; k < l.length; k++) if (l[k].id === id) { i = k; break; }
    var a = PD.notes.get(id);
    var prev = i > 0 ? l[i - 1] : null;
    var next = i < l.length - 1 ? l[i + 1] : null;
    var pager =
      '<nav class="pd-guide-pager" aria-label="前後のノート">' +
        (prev ? '<button type="button" class="pd-btn pd-btn-ghost pd-guide-prev" data-act="guide-open" data-id="' + esc(prev.id) + '"><span class="pd-guide-pager-dir">← 前へ</span><span class="pd-guide-pager-title">' + esc(prev.title) + '</span></button>' : '<span></span>') +
        (next ? '<button type="button" class="pd-btn pd-btn-ghost pd-guide-next" data-act="guide-open" data-id="' + esc(next.id) + '"><span class="pd-guide-pager-dir">次へ →</span><span class="pd-guide-pager-title">' + esc(next.title) + '</span></button>' : '<span></span>') +
      '</nav>';
    return '<article class="pd-guide pd-guide-detail pd-notes-detail" data-id="' + esc(id) + '">' +
      '<button type="button" class="pd-btn pd-btn-ghost pd-guide-back" data-act="guide-back">← 一覧</button>' +
      '<p class="pd-guide-eyebrow pd-mono">講座ノート</p>' +
      '<h1 class="pd-guide-title">' + esc(a.title) + '</h1>' +
      '<div class="pd-notes-body">' + a.html + '</div>' +
      pager +
    '</article>';
  }

  function html(ctx) {
    var id = ctx && ctx.guideOpen;
    if (id && hasId(id)) return detailHtml(ctx, id);
    if (id && hasNote(id)) return noteDetailHtml(id);
    return listHtml();
  }

  /** 合言葉の欄から開く。入力値は保存しない（保存は PD.notes 側） */
  function tryUnlock(rootEl, ctx) {
    var n = notesApi();
    if (!n || typeof rootEl.querySelector !== 'function') return;
    var input = rootEl.querySelector('.pd-notes-pass');
    var btn = rootEl.querySelector('.pd-notes-open');
    var msg = rootEl.querySelector('.pd-notes-msg');
    if (!input) return;
    var pass = String(input.value || '');
    function busy(on) {
      input.disabled = on;
      if (btn) btn.disabled = on;
    }
    if (!pass.trim()) { if (msg) msg.textContent = '合言葉を入れてください。'; return; }
    busy(true);
    if (msg) msg.textContent = '開いています…';
    return Promise.resolve().then(function () { return n.unlock(pass); }).catch(function () { return false; }).then(function (ok) {
      if (ok) {
        // 追加レンジも同じ鍵で開く（失敗しても解錠は有効）
        var rx = PD.rangesX;
        var q = (rx && typeof rx.restore === 'function') ? Promise.resolve().then(function () { return rx.restore(); }).catch(function () { return false; }) : Promise.resolve(false);
        return q.then(function () {
          // 暗号化された解の場面（BB vs UTG・HJ・CO・SB）も開く（失敗しても解錠は有効）
          var sv = PD.solved;
          return (sv && typeof sv.loadEnc === 'function') ? Promise.resolve().then(function () { return sv.loadEnc(); }).catch(function () { return false; }) : false;
        }).then(function () {
          // 偏りカードも同じ鍵で開く（失敗しても解錠は有効）
          var bx = PD.biasX;
          return (bx && typeof bx.restore === 'function') ? Promise.resolve().then(function () { return bx.restore(); }).catch(function () { return false; }) : false;
        }).then(function () {
          if (typeof ctx.go === 'function') ctx.go('guide');
          return true;
        });
      }
      busy(false);
      if (msg) msg.textContent = '合言葉が違います。もう一度入れてください。';
      return false;
    });
  }

  function render(rootEl, ctx) {
    if (!rootEl) return;
    ctx = ctx || {};
    rootEl.innerHTML = html(ctx);
    if (typeof rootEl.addEventListener !== 'function') return;
    rootEl.addEventListener('keydown', function (ev) {
      var t = ev && ev.target;
      if (!ev || ev.key !== 'Enter' || !t || typeof t.closest !== 'function') return;
      if (!t.closest('.pd-notes-pass')) return;
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      tryUnlock(rootEl, ctx);
    });
    rootEl.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      if (!t || typeof t.closest !== 'function') return;
      var a = t.closest('[data-act]');
      if (!a) return;
      var act = a.getAttribute('data-act');
      if (act === 'guide-open') {
        if (typeof ctx.guideOpenItem === 'function') ctx.guideOpenItem(a.getAttribute('data-id'));
      } else if (act === 'notes-unlock') {
        tryUnlock(rootEl, ctx);
      } else if (act === 'notes-lock') {
        if (PD.notes && typeof PD.notes.lock === 'function') PD.notes.lock();
        if (PD.rangesX && typeof PD.rangesX.unload === 'function') PD.rangesX.unload();
        if (PD.solved && typeof PD.solved.unloadEnc === 'function') PD.solved.unloadEnc();
        if (PD.biasX && typeof PD.biasX.unload === 'function') PD.biasX.unload();
        if (typeof ctx.go === 'function') ctx.go('guide');
      } else if (act === 'guide-back') {
        if (typeof ctx.go === 'function') ctx.go('guide');
      } else if (act === 'guide-memo' || act === 'guide-drill') {
        if (typeof ctx.guideSeen === 'function') ctx.guideSeen();
        if (act === 'guide-memo' && typeof ctx.memoStart === 'function') ctx.memoStart();
        else if (act === 'guide-drill' && typeof ctx.next === 'function') ctx.next();
      }
    });
  }

  return {
    KEY: KEY,
    ARTICLES: ARTICLES,
    html: html,
    render: render,
    hasId: hasId,
    canOpen: canOpen,
    tryUnlock: tryUnlock,
    firstId: firstId,
    loadRead: loadRead,
    markRead: markRead,
    clearRead: lsRemove,
    exportState: exportState,
    importState: importState
  };
})();

if (typeof module !== 'undefined') module.exports = PD.ui.guide;
