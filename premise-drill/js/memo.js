// premise-drill: PD.memo（M1）。暗記レーン（SRS）の純粋モジュール＋自前ストレージ。
// 契約は SPEC-memo.md §5「js/memo.js — PD.memo」。cards／wizard は任意依存（node では require）。
// ソルバー数値・記事名・著者名・出典サイトの URL はコード／コメント／UI 文字列に書かない。
// 暗記値（ALPHA_MEMO／EQGAP_MEMO）はこのファイルの1箇所のみに置く。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

var memoCardsDep = PD.cards || (typeof require === 'function' ? require('./cards') : null);
var memoWizardDep = PD.wizard || (typeof require === 'function' ? require('./wizard') : null);
if (!PD.handmap && typeof require === 'function') { try { require('./handmap'); } catch (e) { /* handmap が無くても hands 以外は動く */ } }

PD.memo = (function (cardsDep, wizardDep) {
  'use strict';

  // ---------------------------------------------------------------- 定数

  var KEY = 'pd_memo_v1';

  /** 暗記値（本人の暗記表）。サイズ% → fold% の目安。置き場はここ1箇所 */
  var ALPHA_MEMO = { 33: 30, 50: 40, 75: 50, 125: 60 };

  /** EQ差の暗記値。key → 'more'（αより多めに降りる）｜'alpha'（α通りに戻る） */
  var EQGAP_MEMO = { '4bp': 'more', 'utg': 'more', 'capped': 'more', 'wide': 'more', 'btn': 'alpha', 'turn': 'alpha' };

  /** reveal 用の短い言い換え（自作要約。記事の言い回しは使わない） */
  var EQGAP_LABELS = {
    '4bp': '4ベットポット',
    'utg': 'UTG に対するフロップ',
    'capped': 'ポラーなハンドが抜けた後のキャップドレンジ',
    'wide': 'ワイド・リンプポット',
    'btn': 'BTN vs BB などレンジ差が小さい対面',
    'turn': 'トラッシュが落ちた後のターン'
  };

  var MEMO_INTERVALS = [1, 2, 4, 8, 16];
  var NEW_PER_DAY = 4;
  /** デッキごとの新規上限の上書き（タップ式は1問3秒ほどなので10枚。ただし grp 単位で、超える手前で止める） */
  var NEW_PER_DAY_BY = { pick: 10, hands: 10 };
  /** タップ式（grp まるごと・日10枚まで・grp の昇順で出す）のデッキ。addDeck で足したデッキもここに入る */
  var GRP_DECKS = { pick: true, hands: true };
  /** 今日の分で先頭に置くデッキ → 残りの順（addDeck／removeDeck で増減する。この配列を直接持ち回らず、毎回読む） */
  var DECK_ORDER = ['pick', 'hands', 'alpha', 'anchor', 'eqgap', 'pf'];
  var BOARD_PER_DAY = 3;

  var FALLBACK_BOARDS = ['Ks7d5c', 'QsJd9c', 'Ts9h6c', '8h7d4c', 'Ah9h6c'];

  /** ボードの種類（PD.cards.classifyBoard の cls）の表示名。選択肢の並び順も兼ねる */
  var CLS_ORDER = ['dry_high', 'bw_sd', 'mid', 'low', 'paired', 'mono', 'trips'];
  var CLS_LABELS = {
    dry_high: 'ドライ・ハイ', bw_sd: 'ブロードウェイSD', mid: 'ミドル', low: 'ロー',
    paired: 'ペア', mono: 'モノトーン', trips: 'トリップス'
  };

  var ALPHA_HINT = 'α（アルファ）は、相手のベットサイズから決まる「自レンジの何%まで降りてよいか」の基準です。' +
    '計算で出る α は、ベット÷(ベット＋ポット)です（33%ベットなら25%）。ここで暗記するのは、それより少し多めに降りる実際の値です。';
  var EQGAP_HINT = 'EQ（エクイティ）差は、自レンジが相手のレンジよりエクイティで劣るほど、暗記値を超えて降りてよい（オーバーフォールド）という考え方です。' +
    'レンジの差が小さい対面では、暗記値どおりです。';
  var BOARD_HINT = '②は、「このランクのカードを1枚持っていれば、ボード3枚と合わせて4枚のストレートドロー（OESD（オープンエンド）かガット）になる」ランクです。' +
    '完成するカードではありません。例：QJ9 なら T（OESD）、K と 8（ガット）。無ければ「無し」と答えます。';

  /** 3バケツ・アンカー（2026-10-23 実測＝wizard-data.md）。数値列カードの正解。置き場はここ1箇所 */
  var ANCHOR_MEMO = {
    anchor_base: [13, 23, 18, 46],
    anchor_except: [9, 15],
    anchor_defend: [32, 26, 36],
    anchor_hit: [18, 14, 8, 4],
    anchor_fd: [11, 20, 9],
    anchor_sd2: [0, 7, 26],
    anchor_hi2: [22, 15],
    anchor_air2: [62, 54, 30, 12],
    anchor_3bp_bet2: [19, 38, 17, 26],
    anchor_3bp_call2: [26, 33, 22, 19],
    anchor_4bp_call2: [17, 32, 18, 32]
  };
  /** 数字ごとの許容幅（この表にあるカードだけ ±n まで正解。ほかは完全一致）。v42 で正解を数え直したので3枚だけ */
  var ANCHOR_TOL = { anchor_sd2: 2, anchor_hi2: 2, anchor_air2: 2, anchor_3bp_bet2: 2, anchor_3bp_call2: 2, anchor_4bp_call2: 2 };
  /** reveal で出す「覚え方」（自作。答えを含むので問いの下には出さない） */
  var ANCHOR_NOTES = {
    anchor_base: 'ポケット13は、「13種類のポケット」と同じ数です。Aハイ＋Kハイで約4割、残りが約半分です。',
    anchor_hit: 'ペア以上は、ポケット13に3枚ぶんを足して出します。K72 なら 13＋14＋8＋4＝39 です。多いのは A と K〜9 で、8 から下は半分ずつ減ります（14→8→4）。',
    anchor_fd: 'スーテッドはレンジの約54%です。4スートで割ると13、ボードに消されて11になります。レインボーは0です。2トーンの11のうち、コンボドローは約2です。',
    anchor_sd2: '0・7・26 です。3枚つながるボードでは、これとは別に「ペア＋ドロー」が約13あります。',
    anchor_hi2: 'アンカーの 23／18 に近い 22／15 です（ペアやドローに回るぶんだけ減ります）。そのランクがボードに出たら 0 です。',
    anchor_air2: '100 から、ペア以上（約40）とドローを引いた値です。つながるほど降りる原資が減ります（62→54→30→12）。ソルバーで解くと、T86 の 33% ベットには、残りと Kハイ のほぼ全部、Aハイ の約3分の2、弱いペアの一部までフォールドします。',
    anchor_3bp_bet2: 'Aハイ38には、バリュー（AK・AQ・AJs）とブラフ（A5s・A4s と、オフスートの一部）の両方が入ります。残り26はブラフの枠です。',
    anchor_3bp_call2: '残りが 46→19 に減り、ポケットが 13→26 と倍になります。安いハンドではフォールドの負担を払いにくい形です。残り19は、QJs・JTs などのスーテッドのコネクターです。',
    anchor_4bp_call2: '3ベットしたときの形（19／38／17／26）とほぼ同じで、Aハイ が少し減り、残りが少し増えます。AK・AQs・A5s・A4s と KK〜JJ はジャムに回って抜けます。残り32は、3ベットに混ぜたスーテッドコネクターです。'
  };
  var ANCHOR_STEPS = [
    '①ペア以上は、ポケット13に、ボード1枚ごとのペア率を足した合計です（A は18、K〜9 は14、8〜5 は8、4以下は4）。',
    '②ドローは、フラッシュドロー（2トーンで11）とストレートドロー（つながりで 0／7／26）の合計です。',
    '③ハイカードは、A・K がボードに無ければ、ドローなしで 22／15 です。ボードに出たランクは 0 です。',
    '④残りは、100−①−②−③で出します（直接は数えません）。'
  ];
  var ANCHOR_HINT = 'アンカーは、BB のコールレンジの基準になる内訳です。どの対面でもほぼ同じ1セットで、位置によって動くのは守る総量のほうです。';

  // ---- pick（タップ式）：1問1数字。opts は4つ、a は opts の1つ ----
  var PICK_SITS = ['BB が BTN のオープンにコール', 'BB が BTN に 3ベット', 'BTN が BB の 3ベットにコール', 'BB が BTN の 4ベットにコール'];
  var PICK_SIT_NOTES = [
    '広い形です（13／23／18／46）。ほぼ半分が残りです。',
    'ポラーの形です（19／38／17／26）。Aハイ38には、バリュー（AK・AQ・AJs）とブラフ（A5s・A4s と、オフスートの一部）の両方が入り、残り26はブラフの枠です。',
    '凝縮した形です（26／33／22／19）。残りが 46→19 に減って、ポケットが倍になります。安いハンドではフォールドの負担を払いにくくなります。',
    '17／32／18／32 の形です。3ベットしたときの形（19／38／17／26）とほぼ同じで、Aハイ が少し減り、残りが少し増えます。KK〜JJ・AK・AQs・A5s はジャムに回ります。表に出ているのは主なハンドで、このほかに、低い頻度で 3ベットしたハンドが少しずつ残ります。'
  ];
  /** v42 で BB 3ベット以降の正解が変わったので、id の末尾に c を付けて学習記録を新規に戻した（call は正解が同じなのでそのまま） */
  var PICK_SIT_IDS = ['call', 'bet3c', 'call3c', 'call4c'];
  /** バケツのカードが表に映す場面とアクション（PICK_SITS の順）。PD.rangeData.nodes の id */
  var PICK_SIT_MAPS = [
    { node: 'bb_vs_open', action: 'call' },
    { node: 'bb_vs_open', action: 'raise' },
    { node: 'btn_vs_3bet', action: 'call' },
    { node: 'bb_vs_4bet', action: 'call' }
  ];
  /** grp 1〜4：同じバケツを4シチュエーションで比べる。vals は [BBコール, BB 3bet, BTN 3betコール, BB 4betコール] */
  var PICK_BUCKETS = [
    { id: 'pocket', q: 'ポケットは自レンジの何%？', vals: [13, 19, 26, 17], optsBySit: [[6, 13, 19, 26], [13, 19, 26, 33], [13, 19, 26, 33], [10, 17, 24, 31]] },
    { id: 'ace', q: 'Aハイは自レンジの何%？', vals: [23, 38, 33, 32], optsBySit: [[15, 23, 31, 38], [23, 30, 38, 46], [18, 25, 33, 40], [17, 24, 32, 40]] },
    { id: 'king', q: 'Kハイは自レンジの何%？', vals: [18, 17, 22, 18], optsBySit: [[6, 12, 18, 25], [5, 11, 17, 24], [10, 16, 22, 30], [6, 12, 18, 25]] },
    { id: 'rest', q: '残り（Q以下）は自レンジの何%？', vals: [46, 26, 19, 32], optsBySit: [[26, 36, 46, 56], [12, 19, 26, 36], [5, 12, 19, 26], [12, 22, 32, 46]] }
  ];
  /** grp 5〜9：すべて「BB が BTN のオープンにコール」。[id, 問い, 正解] */
  var PICK_CALL_GROUPS = [
    { grp: 5, opts: [4, 8, 14, 18], note: 'ペア以上は、ポケット13に3枚ぶんを足して出します。K72 なら 13＋14＋8＋4＝39 です。', rows: [
      ['hit_a', 'ボードに A が1枚。ペアになるのは自レンジの何%？', 18],
      ['hit_k9', 'ボードに K〜9 のどれかが1枚。ペアになるのは？', 14],
      ['hit_85', 'ボードに 8〜5 のどれかが1枚。ペアになるのは？', 8],
      ['hit_4', 'ボードに 4 以下が1枚。ペアになるのは？', 4]
    ] },
    { grp: 6, rows: [
      ['fd_two', '2トーンのフロップ。フラッシュドローは自レンジの何%？', 11, [5, 11, 20, 30], 'スーテッド54%を4スートで割ると13、ボードに消されて11になります。'],
      ['fd_mono1', 'モノトーンのフロップ。1枚フラッシュドローは？', 20, [5, 11, 20, 30], 'オフスートとポケットの片方が同じスートのとき。約2割です。'],
      ['fd_made', 'モノトーンのフロップ。完成フラッシュは？', 9, [3, 9, 20, 30], 'ボードが3枚を消すため、2トーンのフラッシュドロー（11）より少し少なくなります。']
    ] },
    { grp: 7, opts: [0, 7, 26, 45], note: 'つながりで決まります。0・7・26 です。', rows: [
      ['sd_k72', 'K72。ストレートドローは自レンジの何%？', 0],
      ['sd_t72b', 'T72。ストレートドローは？', 7],
      ['sd_t86b', 'T86。ストレートドローは？', 26]
    ] },
    { grp: 8, note: 'アンカーの 23／18 に近い 22／15 です（ペアやドローに回るぶんだけ減ります）。そのランクがボードに出たら 0 です。', rows: [
      ['hi_ab', 'ペアもドローも無い Aハイ は自レンジの何%？', 22, [5, 12, 22, 32]],
      ['hi_k', 'ペアもドローも無い Kハイ は？', 15, [5, 15, 25, 35]]
    ] },
    { grp: 9, opts: [12, 30, 54, 62], note: '100 から、ペア以上（約40）とドローを引いた値です。つながるほど降りる原資が減ります（62→54→30→12）。', rows: [
      ['air_k72b', 'K72 レインボー。降りる原資は自レンジの何%？', 62],
      ['air_t72b', 'T72 レインボー。降りる原資は？', 54],
      ['air_t86', 'T86 レインボー。降りる原資は？', 30],
      ['air_987b', '987 2トーン。降りる原資は？', 12]
    ] }
  ];

  function buildPickCards() {
    var out = [];
    PICK_BUCKETS.forEach(function (b, bi) {
      PICK_SITS.forEach(function (sit, si) {
        var sitId = PICK_SIT_IDS[si];
        out.push({
          id: 'pick_' + b.id + '_' + sitId, deck: 'pick', kind: 'pick', grp: bi + 1,
          sitId: sitId, sit: sit, q: b.q, opts: b.optsBySit[si].slice(), a: b.vals[si], note: PICK_SIT_NOTES[si],
          map: { node: PICK_SIT_MAPS[si].node, action: PICK_SIT_MAPS[si].action, bucket: b.id }
        });
      });
    });
    PICK_CALL_GROUPS.forEach(function (g) {
      g.rows.forEach(function (r) {
        out.push({
          id: 'pick_' + r[0], deck: 'pick', kind: 'pick', grp: g.grp,
          sitId: PICK_SIT_IDS[0], sit: PICK_SITS[0], q: r[1], opts: (r[3] || g.opts).slice(), a: r[2], note: r[4] || g.note
        });
      });
    });
    return out;
  }

  /** deck hands：「このハンドはどうする？」。grp 10・11・12 の順に新規が出る */
  var HANDS_GROUPS = [
    { grp: 10, node: 'bb_vs_4bet', hands: ['AA', 'QQ', 'TT', 'AKo', 'AQs', 'A5s', 'AJs', 'AQo', '76s', 'KQo'], conf: 'one',
      note: 'ジャムは KK〜JJ・AK・AQs と A5s・A4s です。AA・TT・AQo は、コールとジャムを混ぜます。コールで残るのは、AJs とスーテッドコネクターが中心です。' },
    { grp: 11, node: 'btn_vs_3bet', hands: ['AA', 'JJ', 'TT', '99', '55', 'AKo', 'AQo', 'AJs', 'KQs', 'KJo'], conf: 'one',
      note: '4ベットは JJ 以上と AK です。TT・AQ・KQo・AJo は、コールと 4ベットを混ぜます。コールは 99〜66 と、スーテッドのブロードウェイが中心です。' },
    { grp: 12, node: 'bb_vs_open', hands: ['TT', 'AQs', 'KQs', '99', 'KQo', 'JTs', '77', 'K9s', 'K2s', 'A6o'], conf: 'two',
      note: '3ベットは、TT 以上・AQs 以上・AKo・KQs が、どちらのソルバーでもほぼ毎回です。AJs・AQo・A5s や 88 は、ソルバーによってコールと 3ベットの混ざり方が変わるので、ここでは聞きません。' }
  ];

  function buildHandsCards(groups, extra) {
    var out = [];
    var hm = PD.handmap;
    if (!hm) return out;
    (groups || HANDS_GROUPS).forEach(function (g) {
      var node = hm.nodeById(g.node);
      if (!node) return;
      g.hands.forEach(function (h) {
        var card = {
          id: 'pick_hand_' + g.node + '_' + h, deck: 'hands', kind: 'pick', grp: g.grp,
          sit: node.label, q: h + ' はどうする？', hand: h, node: g.node, conf: g.conf,
          opts: ['フォールド', 'コール', node.raiseLabel, '混合'],
          a: hm.actionLabel(g.node, hm.stateOf(g.node, h)), note: g.note
        };
        if (extra) card.extra = true;
        out.push(card);
      });
    });
    return out;
  }

  var DECKS = [
    { id: 'pick', label: 'レンジ内訳（タップ）' },
    { id: 'hands', label: '残るハンド（タップ）' },
    { id: 'alpha', label: '必要フォールド%（α）' },
    { id: 'anchor', label: 'レンジ内訳（まとめて・テスト）' },
    { id: 'eqgap', label: 'EQ差' },
    { id: 'pf', label: 'プリフロップの境界' },
    { id: 'board', label: 'ボード' }
  ];

  /** 固定カード（alpha 4／eqgap 2／pf 8）。問いは自作要約。記事名・著者名は書かない */
  var CARDS = [
    { id: 'alpha_33', deck: 'alpha', kind: 'number', q: '相手が 33% ポットを打ってきた。自レンジの何%まで降りてよい？（暗記値）', hint: ALPHA_HINT },
    { id: 'alpha_50', deck: 'alpha', kind: 'number', q: '相手が 50% ポットを打ってきた。自レンジの何%まで降りてよい？（暗記値）', hint: ALPHA_HINT },
    { id: 'alpha_75', deck: 'alpha', kind: 'number', q: '相手が 75% ポットを打ってきた。自レンジの何%まで降りてよい？（暗記値）', hint: ALPHA_HINT },
    { id: 'alpha_125', deck: 'alpha', kind: 'number', q: '相手が 125% ポットを打ってきた。自レンジの何%まで降りてよい？（暗記値）', hint: ALPHA_HINT },

    { id: 'anchor_base', deck: 'anchor', kind: 'text', q: 'BB コールレンジのアンカー：ポケット／Aハイ／Kハイ／残り（Q以下）は何%？（4つを順に入力。例：10 20 10 60）', hint: ANCHOR_HINT },
    { id: 'anchor_except', deck: 'anchor', kind: 'text', q: 'アンカーの例外：vs SB のポケット%／vs UTG・CO のポケット%は？（2つ順に）', hint: '99・TT が 3ベットに回る対面では、ポケットが減ります。狭いオープンに対しては、逆に少し増えます。' },
    { id: 'anchor_defend', deck: 'anchor', kind: 'text', q: '守る総量：vs UTG 2.0bb／vs BTN 2.5bb／vs SB 3.0bb で自レンジの何%を守る？（3つ順に）', hint: '位置よりオープンサイズが効きます。2.0bb には、BTN の 2.5bb より広く守ります。' },
    { id: 'anchor_steps', deck: 'anchor', kind: 'lines', q: 'アンカー法の手順を4行で（①ペア以上／②ドロー／③ハイカード／④残り の出し方）', hint: ANCHOR_HINT },
    { id: 'anchor_hit', deck: 'anchor', kind: 'text', q: 'ボードのカード1枚ごとに、BB コールレンジの何%がペアになる？ A／K〜9／8〜5／4以下 の順に4つ', hint: 'そのランクを含むハンドの割合から、ボードに1枚見えているぶん（4分の1）を引いた値です。' },
    { id: 'anchor_fd', deck: 'anchor', kind: 'text', q: 'フラッシュ系は自レンジの何%？ 2トーンのフラッシュドロー／モノトーンの1枚フラッシュドロー／モノトーンの完成フラッシュ の順に3つ', hint: 'スーテッドがレンジの何割かを思い出して、4スートで割ります。ボードのカードが少し消します。' },
    { id: 'anchor_sd2', deck: 'anchor', kind: 'text', q: 'ストレートドロー（OESD＋ガットショット、ペアなし）は自レンジの何%？ つながり無し（K72）／2枚が近い（T72）／3枚つながる（T86）の順に3つ（±2 まで正解）', hint: 'フラッシュドローと違い、ボードのつながりだけで決まります。' },
    { id: 'anchor_hi2', deck: 'anchor', kind: 'text', q: 'ペアもドローも無い Aハイ／Kハイ は自レンジの何%？（そのランクがボードに無いドライなボード。2つ順に。±2 まで正解）', hint: 'アンカーの Aハイ・Kハイ より少し小さい値です。' },
    { id: 'anchor_air2', deck: 'anchor', kind: 'text', q: '降りる原資（ペアもドローも無いハンド）は自レンジの何%？ K72 レインボー／T72 レインボー／T86 レインボー／987 2トーン の順に4つ（±2 まで正解）', hint: '100 から、ペア以上とドローを引いた残りです。' },
    { id: 'anchor_3bp_bet2', deck: 'anchor', kind: 'text', q: '3ベットポット：3ベットした側（BB vs BTN）のアンカーは？ ポケット／Aハイ／Kハイ／残り を順に4つ（±2 まで正解）', hint: 'ポラーの形です。バリューとブラフの両方が入るバケツがどれかを考えます。' },
    { id: 'anchor_3bp_call2', deck: 'anchor', kind: 'text', q: '3ベットポット：3ベットにコールした側（BTN）のアンカーは？ ポケット／Aハイ／Kハイ／残り を順に4つ（±2 まで正解）', hint: '凝縮した形です。安いハンドでは3ベットにコールできません。' },
    { id: 'anchor_4bp_call2', deck: 'anchor', kind: 'text', q: '4ベットポット：4ベットにコールした側（BB、13→27bb）のアンカーは？ ポケット／Aハイ／Kハイ／残り を順に4つ（±2 まで正解）', hint: '強い Aハイ と KK〜JJ はジャムに回って抜けます。3ベットに混ぜたハンドのうち、どれがコールで残るかを考えます。' },

    { id: 'eqgap_more', deck: 'eqgap', kind: 'lines', q: '暗記値より多く降りる（オーバーフォールドする）スポットを、すべて挙げてください（1行に1項目）。', hint: EQGAP_HINT },
    { id: 'eqgap_alpha', deck: 'eqgap', kind: 'lines', q: '暗記値どおりでよい（オーバーフォールドしない）のはどんなときか、すべて挙げてください（1行に1項目）。', hint: EQGAP_HINT },

    { id: 'pf_As', deck: 'pf', kind: 'text', q: 'BB が BTN 2.5bb オープンにコールする境界：スーテッド A の底は？' },
    { id: 'pf_Ks', deck: 'pf', kind: 'text', q: 'BB が BTN 2.5bb オープンにコールする境界：スーテッド K の底は？' },
    { id: 'pf_Qs', deck: 'pf', kind: 'text', q: 'BB が BTN 2.5bb オープンにコールする境界：スーテッド Q の底は？' },
    { id: 'pf_JTs', deck: 'pf', kind: 'text', q: 'BB が BTN 2.5bb オープンにコールする境界：スーテッド・コネクテッドの底は？' },
    { id: 'pf_off', deck: 'pf', kind: 'text', q: 'BB が BTN 2.5bb オープンにコールする境界：オフスートの底（K／Q／J）は？' },
    { id: 'pf_pocket', deck: 'pf', kind: 'text', q: 'BB が BTN 2.5bb オープンにコールする境界：ポケットの底は？' },
    { id: 'pf_3bet_value', deck: 'pf', kind: 'text', q: 'BB が BTN 2.5bb オープンに 3ベットする境界：バリューの下限は？' },
    { id: 'pf_3bet_bluff', deck: 'pf', kind: 'text', q: 'BB が BTN 2.5bb オープンに 3ベットする境界：ブラフに使う形は？' }
  ];

  buildPickCards().forEach(function (c) { CARDS.push(c); });
  buildHandsCards().forEach(function (c) { CARDS.push(c); });

  var CARD_BY_ID = {};
  CARDS.forEach(function (c) { CARD_BY_ID[c.id] = c; });

  var GAP_DECK_MAP = { baseline: 'alpha', range_state: 'pf', rule: 'eqgap' };

  var CLS_VALID = { dry_high: 1, bw_sd: 1, mid: 1, low: 1, paired: 1, mono: 1, trips: 1 };
  var CLS_ALIASES = {
    'ドライ': 'dry_high', 'ドライ・ハイ': 'dry_high', 'dry': 'dry_high',
    'bw': 'bw_sd', 'ブロードウェイ': 'bw_sd',
    'ミドル': 'mid',
    'ロー': 'low',
    'ペア': 'paired', 'ペアード': 'paired',
    'モノ': 'mono', 'モノトーン': 'mono',
    'トリップス': 'trips'
  };

  // ---------------------------------------------------------------- 小道具

  function clone(o) {
    if (o === undefined || o === null) return o;
    try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; }
  }

  function pad2(n) {
    n = String(n);
    return n.length < 2 ? '0' + n : n;
  }

  /** ローカル日付 'YYYY-MM-DD'（setNote で新規カードを作る際の既定値にのみ使う） */
  function todayLocal() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /** 'YYYY-MM-DD' に n 日足す（UTC 計算で DST の影響を避ける。gaps.js と同じ方式） */
  function addDays(ymd, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return ymd;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]) + (Number(n) || 0) * 86400000;
    var d = new Date(t);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function uniq(arr) {
    var seen = {};
    var out = [];
    (arr || []).forEach(function (x) {
      var k = String(x);
      if (!seen[k]) { seen[k] = true; out.push(x); }
    });
    return out;
  }

  function setsEqual(a, b) {
    var ua = uniq(a);
    var ub = uniq(b);
    if (ua.length !== ub.length) return false;
    for (var i = 0; i < ua.length; i++) {
      if (ub.indexOf(ua[i]) < 0) return false;
    }
    return true;
  }

  function newCardRecord(due) {
    return { box: 0, due: due, reps: 0, lapses: 0, lastAt: null, note: '' };
  }

  // ---------------------------------------------------------------- ストレージ（自前。try/catch、無ければメモリ）

  var mem = {};

  function hasLocalStorage() {
    try {
      var s = root.localStorage;
      return !!(s && typeof s.getItem === 'function' && typeof s.setItem === 'function');
    } catch (e) {
      return false;
    }
  }

  function getRaw(key) {
    try {
      if (hasLocalStorage()) {
        var v = root.localStorage.getItem(key);
        return v === null || v === undefined ? undefined : v;
      }
    } catch (e) { /* 読めない環境はメモリへ */ }
    return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : undefined;
  }

  function setRaw(key, val) {
    try {
      if (hasLocalStorage()) {
        root.localStorage.setItem(key, val);
        return;
      }
    } catch (e) { /* 書けない環境はメモリへ */ }
    mem[key] = val;
  }

  // ---------------------------------------------------------------- state

  function defaultState() {
    return {
      version: 1,
      cards: {},
      daily: { date: null, done: 0, ok: 0, ng: 0, boardOk: 0, boardN: 0, finished: false },
      decks: { pick: true, hands: true, alpha: true, anchor: false, eqgap: true, pf: true, board: true },
      migr: { v26: true }
    };
  }

  function sanitizeDaily(d) {
    if (!d || typeof d !== 'object') return defaultState().daily;
    return {
      date: typeof d.date === 'string' ? d.date : null,
      done: Number(d.done) || 0,
      ok: Number(d.ok) || 0,
      ng: Number(d.ng) || 0,
      boardOk: Number(d.boardOk) || 0,
      boardN: Number(d.boardN) || 0,
      finished: !!d.finished
    };
  }

  function sanitizeDecks(d) {
    var base = defaultState().decks;
    if (!d || typeof d !== 'object') return base;
    var out = {
      pick: d.pick !== false,
      hands: d.hands !== false,
      alpha: d.alpha !== false,
      anchor: d.anchor === true,
      eqgap: d.eqgap !== false,
      pf: d.pf !== false,
      board: d.board !== false
    };
    // あとから足すデッキ（今は外れていても、有効・無効の選びは残す。無ければ既定の ON）
    Object.keys(d).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(out, k) && typeof d[k] === 'boolean') out[k] = d[k];
    });
    return out;
  }

  function loadState() {
    var raw = getRaw(KEY);
    var parsed;
    try { parsed = raw ? JSON.parse(raw) : null; } catch (e) { parsed = null; }
    var base = defaultState();
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return base;
    base.cards = (parsed.cards && typeof parsed.cards === 'object') ? parsed.cards : {};
    base.daily = sanitizeDaily(parsed.daily);
    base.decks = sanitizeDecks(parsed.decks);
    if (!(parsed.migr && parsed.migr.v26 === true)) {
      // v26 の1回だけの移行：まとめてタイプ式の anchor を OFF、タップ式の pick を ON にして印を付ける
      base.decks.anchor = false;
      base.decks.pick = true;
      saveState(base);
    }
    return base;
  }

  function saveState(s) {
    var text;
    try { text = JSON.stringify(s); } catch (e) { return; }
    setRaw(KEY, text);
  }

  function exportState() {
    return loadState();
  }

  /** version 検査・cards をマージ（note は上書きしない：既存 note が非空なら保持） */
  function importState(obj) {
    if (!obj || typeof obj !== 'object') return { ok: false, msg: 'データの形式が違います。書き出したデータをそのまま入れてください。' };
    if (obj.version !== 1) return { ok: false, msg: 'バージョンが合いません。同じバージョンで書き出したデータを入れてください。' };
    var cur = loadState();
    var incoming = (obj.cards && typeof obj.cards === 'object') ? obj.cards : {};
    var merged = cur.cards || {};
    for (var id in incoming) {
      if (!Object.prototype.hasOwnProperty.call(incoming, id)) continue;
      var inc = incoming[id] || {};
      var exist = merged[id];
      var keepNote = (exist && typeof exist.note === 'string' && exist.note !== '')
        ? exist.note
        : (typeof inc.note === 'string' ? inc.note : '');
      merged[id] = {
        box: Number(inc.box) || 0,
        due: typeof inc.due === 'string' ? inc.due : (exist ? exist.due : todayLocal()),
        reps: Number(inc.reps) || 0,
        lapses: Number(inc.lapses) || 0,
        lastAt: (typeof inc.lastAt === 'string' || inc.lastAt === null) ? inc.lastAt : (exist ? exist.lastAt : null),
        note: keepNote
      };
    }
    cur.cards = merged;
    if (obj.decks && typeof obj.decks === 'object') {
      cur.decks = sanitizeDecks(obj.decks);
      if (!(obj.migr && obj.migr.v26 === true)) { cur.decks.anchor = false; cur.decks.pick = true; }
    }
    cur.migr = { v26: true };
    saveState(cur);
    return { ok: true, msg: '取り込みました。' };
  }

  function ensureDaily(state, today) {
    if (!state.daily || state.daily.date !== today) {
      state.daily = { date: today, done: 0, ok: 0, ng: 0, boardOk: 0, boardN: 0, finished: false };
    }
    return state.daily;
  }

  // ---------------------------------------------------------------- あとからデッキを足し引きする口

  function indexOfDeck(id) {
    for (var i = 0; i < DECKS.length; i++) if (DECKS[i].id === id) return i;
    return -1;
  }

  /**
   * デッキとカードを足す（暗号化して同梱する偏りカード用）。カードは kind:'pick'・deck:deck.id・extra:true で登録し、
   * id が既にあれば足さない。タップ式と同じ「grp まるごと・1日10枚まで」。足したカードの数を返す。
   * 並びは、デッキ一覧では「ボード」の前、今日の出題では最後。有効・無効は保存データの decks に任せる（無ければ ON）
   */
  function addDeck(deck, cards) {
    if (!deck || typeof deck !== 'object' || !deck.id || !Array.isArray(cards)) return 0;
    var id = String(deck.id);
    if (indexOfDeck(id) < 0) {
      var at = indexOfDeck('board');
      var entry = { id: id, label: String(deck.label || id), extra: true };
      if (at < 0) DECKS.push(entry); else DECKS.splice(at, 0, entry);
    } else if (!DECKS[indexOfDeck(id)].extra) {
      return 0; // 同梱のデッキは上書きしない
    }
    if (DECK_ORDER.indexOf(id) < 0) DECK_ORDER.push(id);
    NEW_PER_DAY_BY[id] = 10;
    GRP_DECKS[id] = true;
    var added = 0;
    cards.forEach(function (c) {
      if (!c || !c.id || Object.prototype.hasOwnProperty.call(CARD_BY_ID, c.id)) return;
      var card = clone(c);
      card.kind = 'pick';
      card.deck = id;
      card.extra = true;
      CARDS.push(card);
      CARD_BY_ID[card.id] = card;
      added++;
    });
    return added;
  }

  /**
   * 暗号化して同梱する「残るハンド」の追加グループ（handGroups）からカードを足す。deck は 'hands' のまま、extra:true で登録。
   * 場面（PD.rangeData.nodes）が無いグループ・id が既にあるカードは足さない。足した枚数を返す
   */
  function addHandGroups(groups) {
    if (!Array.isArray(groups)) return 0;
    var added = 0;
    buildHandsCards(groups.filter(function (g) {
      return g && typeof g.node === 'string' && Array.isArray(g.hands) && typeof g.grp === 'number';
    }), true).forEach(function (c) {
      if (Object.prototype.hasOwnProperty.call(CARD_BY_ID, c.id)) return;
      CARDS.push(c);
      CARD_BY_ID[c.id] = c;
      added++;
    });
    return added;
  }

  /** addHandGroups で足したカードだけを外す。学習記録（保存データ）には触らない */
  function removeHandGroups() {
    var n = 0;
    for (var i = CARDS.length - 1; i >= 0; i--) {
      if (CARDS[i].deck === 'hands' && CARDS[i].extra) { delete CARD_BY_ID[CARDS[i].id]; CARDS.splice(i, 1); n++; }
    }
    return n;
  }

  /** addDeck で足したデッキとそのカードだけを外す。学習記録（保存データ）には触らない。同梱のデッキは外せない */
  function removeDeck(id) {
    var at = indexOfDeck(id);
    if (at < 0 || !DECKS[at].extra) return false;
    DECKS.splice(at, 1);
    var o = DECK_ORDER.indexOf(id);
    if (o >= 0) DECK_ORDER.splice(o, 1);
    delete NEW_PER_DAY_BY[id];
    delete GRP_DECKS[id];
    for (var i = CARDS.length - 1; i >= 0; i--) {
      if (CARDS[i].deck === id && CARDS[i].extra) { delete CARD_BY_ID[CARDS[i].id]; CARDS.splice(i, 1); }
    }
    return true;
  }

  // ---------------------------------------------------------------- 出題（todaySet）

  function pickBoards(n, rngFn) {
    var out = [];
    if (cardsDep && typeof cardsDep.randomBoard === 'function' && typeof cardsDep.fmt === 'function') {
      for (var i = 0; i < n; i++) {
        out.push(cardsDep.fmt(cardsDep.randomBoard(rngFn)));
      }
      return out;
    }
    var pool = FALLBACK_BOARDS.slice();
    for (var j = 0; j < n && pool.length; j++) {
      var idx = Math.floor(rngFn() * pool.length);
      if (idx < 0) idx = 0;
      if (idx >= pool.length) idx = pool.length - 1;
      out.push(pool[idx]);
      pool.splice(idx, 1);
    }
    return out;
  }

  function boardQuestion(boardStr) {
    return boardStr + '：① ボードの種類は？ ② ハンドに1枚あればストレートドロー（4枚）が付くランクは？';
  }

  /** 純粋な α（%）。size はポットに対するベット%。33 → 25 */
  function pureAlpha(size) {
    var s = Number(size);
    if (!isFinite(s) || s <= 0) return null;
    return Math.round(s / (100 + s) * 100);
  }

  function newPerDay(deckId) {
    return NEW_PER_DAY_BY[deckId] || NEW_PER_DAY;
  }

  /** anchor は既定 OFF（明示的に true のときだけ ON）。他は false でなければ ON */
  function deckOn(decksOn, deckId) {
    return deckId === 'anchor' ? decksOn.anchor === true : decksOn[deckId] !== false;
  }

  /**
   * pick の新規：grp 単位で足していき、合計が limit を超える手前で止める（最初の grp だけで超えるならその grp は全部）。
   * 同じ問いをシチュエーション違いで比べるカードが、日をまたいで分かれないようにする。
   */
  function takeNewByGrp(neu, limit) {
    var groups = [];
    var idxOf = {};
    neu.forEach(function (c, i) {
      var k = c.grp ? 'g' + c.grp : 'i' + i;
      if (!(k in idxOf)) { idxOf[k] = groups.length; groups.push([]); }
      groups[idxOf[k]].push(c);
    });
    var out = [];
    for (var i = 0; i < groups.length; i++) {
      if (out.length + groups[i].length > limit) {
        if (out.length === 0) out = out.concat(groups[i]);
        break;
      }
      out = out.concat(groups[i]);
    }
    return out;
  }

  function limitNew(deckId, neu) {
    return GRP_DECKS[deckId] ? takeNewByGrp(neu, newPerDay(deckId)) : neu.slice(0, newPerDay(deckId));
  }

  /** grp の昇順、同じ grp 内は定義順（CARDS 上の位置） */
  function sortByGrp(cards) {
    return cards.map(function (c, i) { return { c: c, i: i }; })
      .sort(function (x, y) { return ((x.c.grp || 0) - (y.c.grp || 0)) || (x.i - y.i); })
      .map(function (x) { return x.c; });
  }

  /** pick → alpha → anchor → eqgap → pf の順＋ board を BOARD_PER_DAY 件。新規は deck ごと NEW_PER_DAY まで */
  function todaySet(state, today, rng) {
    var s = state || defaultState();
    var decksOn = s.decks || {};
    var rngFn = typeof rng === 'function' ? rng : Math.random;
    var out = [];

    DECK_ORDER.forEach(function (deckId) {
      if (!deckOn(decksOn, deckId)) return;
      var due = [];
      var neu = [];
      CARDS.forEach(function (c) {
        if (c.deck !== deckId) return;
        var rec = s.cards && s.cards[c.id];
        if (!rec) { neu.push(c); }
        else if (rec.due <= today) { due.push(c); }
      });
      neu = limitNew(deckId, neu);
      var picked = due.concat(neu);
      if (GRP_DECKS[deckId]) picked = sortByGrp(picked);
      picked.forEach(function (c) {
        out.push({ card: c, kind: c.kind });
      });
    });

    if (decksOn.board !== false) {
      var boards = pickBoards(BOARD_PER_DAY, rngFn);
      boards.forEach(function (boardStr, i) {
        var card = {
          id: 'board_' + String(today || '').replace(/-/g, '') + '_' + i,
          deck: 'board',
          kind: 'board',
          q: boardQuestion(boardStr),
          hint: BOARD_HINT
        };
        out.push({ card: card, kind: 'board', boardSpot: { board: boardStr } });
      });
    }

    return out;
  }

  // ---------------------------------------------------------------- 採点・SRS

  function grade(state, cardId, ok, today) {
    var s = clone(state) || defaultState();
    if (!s.cards) s.cards = {};
    var rec = s.cards[cardId];
    if (!rec) { rec = newCardRecord(today); s.cards[cardId] = rec; }
    rec.reps = (Number(rec.reps) || 0) + 1;
    if (ok) {
      rec.box = Math.min(4, (Number(rec.box) || 0) + 1);
      rec.due = addDays(today, MEMO_INTERVALS[rec.box]);
    } else {
      rec.box = 0;
      rec.lapses = (Number(rec.lapses) || 0) + 1;
      rec.due = addDays(today, 1);
    }
    rec.lastAt = new Date().toISOString();

    ensureDaily(s, today);
    s.daily.done += 1;
    if (ok) s.daily.ok += 1; else s.daily.ng += 1;
    return s;
  }

  /** 「わからない」：翌日 due・box 0。lapses と当日の ok／ng／done は増やさない */
  function gradeUnknown(state, cardId, today) {
    var s = clone(state) || defaultState();
    if (!s.cards) s.cards = {};
    var rec = s.cards[cardId];
    if (!rec) { rec = newCardRecord(today); s.cards[cardId] = rec; }
    rec.reps = (Number(rec.reps) || 0) + 1;
    rec.box = 0;
    rec.due = addDays(today, 1);
    rec.lastAt = new Date().toISOString();
    ensureDaily(s, today);
    return s;
  }

  function gradeBoard(state, ok, today) {
    var s = clone(state) || defaultState();
    ensureDaily(s, today);
    s.daily.boardN += 1;
    if (ok) s.daily.boardOk += 1;
    return s;
  }

  function setNote(state, cardId, note) {
    var s = clone(state) || defaultState();
    if (!s.cards) s.cards = {};
    var rec = s.cards[cardId];
    if (!rec) { rec = newCardRecord(todayLocal()); s.cards[cardId] = rec; }
    rec.note = typeof note === 'string' ? note : '';
    return s;
  }

  /** onGap：対応 deck の全カードを due=明日に（既存の due がそれ以前ならそのまま） */
  function onGap(state, gap, today) {
    var s = clone(state) || defaultState();
    var deckId = GAP_DECK_MAP[gap];
    if (!deckId) return s;
    if (!s.cards) s.cards = {};
    var tomorrow = addDays(today, 1);
    CARDS.forEach(function (c) {
      if (c.deck !== deckId) return;
      var rec = s.cards[c.id];
      if (!rec) return; // 未学習（due=今日相当）は変更しない
      if (rec.due && rec.due <= tomorrow) return; // 既にそれ以前に due ならそのまま
      rec.due = tomorrow;
    });
    return s;
  }

  function dueCount(state, today) {
    var s = state || defaultState();
    var decksOn = s.decks || {};
    var due = 0;
    var newAvail = 0;
    DECK_ORDER.forEach(function (deckId) {
      if (!deckOn(decksOn, deckId)) return;
      var neuCards = [];
      CARDS.forEach(function (c) {
        if (c.deck !== deckId) return;
        var rec = s.cards && s.cards[c.id];
        if (!rec) { neuCards.push(c); }
        else if (rec.due <= today) { due++; }
      });
      newAvail += limitNew(deckId, neuCards).length;
    });
    var boardOn = decksOn.board !== false;
    var boardDoneToday = (s.daily && s.daily.date === today) ? (Number(s.daily.boardN) || 0) : 0;
    var boardLeft = boardOn ? Math.max(0, BOARD_PER_DAY - boardDoneToday) : 0;
    return { due: due, newAvail: newAvail, boardLeft: boardLeft };
  }

  function finishDay(state, today) {
    var s = clone(state) || defaultState();
    ensureDaily(s, today);
    s.daily.finished = true;
    return s;
  }

  // ---------------------------------------------------------------- 補助照合

  /** 数値列カード（anchor_*）の照合：入力から数を順に拾って完全一致 */
  function checkAnchor(cardId, text) {
    var expect = ANCHOR_MEMO[cardId];
    if (!expect) return null;
    var nums = String(text === null || text === undefined ? '' : text).match(/\d+/g) || [];
    if (nums.length !== expect.length) return { ok: false, expect: expect.slice(), got: nums.map(Number) };
    var ok = true;
    var tol = ANCHOR_TOL[cardId] || 0;
    for (var i = 0; i < expect.length; i++) if (Math.abs(Number(nums[i]) - expect[i]) > tol) ok = false;
    return { ok: ok, expect: expect.slice(), got: nums.map(Number) };
  }

  function anchorSteps() { return ANCHOR_STEPS.slice(); }

  /** reveal 用の覚え方。無ければ '' */
  function anchorNote(cardId) { return ANCHOR_NOTES[cardId] || ''; }

  function checkAlpha(cardId, value) {
    var m = /^alpha_(\d+)$/.exec(String(cardId || ''));
    if (!m) return false;
    var expect = ALPHA_MEMO[Number(m[1])];
    if (expect === undefined) return false;
    return Number(value) === expect;
  }

  function eqgapAnswer(cardId) {
    var target = cardId === 'eqgap_alpha' ? 'alpha' : 'more';
    var out = [];
    for (var k in EQGAP_MEMO) {
      if (!Object.prototype.hasOwnProperty.call(EQGAP_MEMO, k)) continue;
      if (EQGAP_MEMO[k] === target) out.push(EQGAP_LABELS[k] || k);
    }
    return out;
  }

  function normalizeClsText(text) {
    var raw = String(text === null || text === undefined ? '' : text).trim();
    var lower = raw.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(CLS_VALID, lower)) return lower;
    if (Object.prototype.hasOwnProperty.call(CLS_ALIASES, raw)) return CLS_ALIASES[raw];
    if (Object.prototype.hasOwnProperty.call(CLS_ALIASES, lower)) return CLS_ALIASES[lower];
    return lower;
  }

  function parseRanksText(text) {
    var t = String(text === null || text === undefined ? '' : text).trim();
    if (t === '' || t === '無し' || t === 'なし') return [];
    var parts = /\s/.test(t) ? t.split(/\s+/) : t.split('');
    var seen = {};
    var out = [];
    parts.forEach(function (p) {
      var ch = String(p).trim().toUpperCase();
      if (!ch) return;
      if (!seen[ch]) { seen[ch] = true; out.push(ch); }
    });
    return out;
  }

  /** checkBoard：clsText は別名表、ranksText は 'KT8'/'K T 8'/'無し'/'なし'/'' を集合に。cards はモック注入可 */
  function checkBoard(board, clsText, ranksText, cardsApi) {
    var api = cardsApi || cardsDep;
    if (!api || typeof api.classifyBoard !== 'function' || typeof api.drawRanks !== 'function') {
      return { clsOk: false, ranksOk: false, expect: { cls: '', ranks: [] } };
    }
    var clsInfo = api.classifyBoard(board) || {};
    var expectCls = clsInfo.cls || '';
    var dr = api.drawRanks(board) || {};
    var expectRanks = uniq((dr.gut || []).concat(dr.oesd || []));

    var gotCls = normalizeClsText(clsText);
    var clsOk = !!expectCls && gotCls === expectCls;

    var gotRanks = parseRanksText(ranksText);
    var ranksOk = setsEqual(gotRanks, expectRanks);

    return { clsOk: clsOk, ranksOk: ranksOk, expect: { cls: expectCls, ranks: expectRanks } };
  }

  function wizardPfUrl() {
    var base = wizardDep && wizardDep.BASE;
    var url = base ? (base + '&preflop_actions=F-F-F-R2.5-F&history_spot=5') : null;
    return {
      url: url,
      verified: false,
      note: 'Wizard を開いて、BTN が 2.5bb でオープンした後の BB の場面を選んでください。'
    };
  }

  return {
    KEY: KEY,
    ALPHA_MEMO: ALPHA_MEMO,
    ANCHOR_MEMO: ANCHOR_MEMO,
    checkAnchor: checkAnchor,
    anchorSteps: anchorSteps,
    anchorNote: anchorNote,
    CLS_ORDER: CLS_ORDER,
    CLS_LABELS: CLS_LABELS,
    pureAlpha: pureAlpha,
    EQGAP_MEMO: EQGAP_MEMO,
    MEMO_INTERVALS: MEMO_INTERVALS,
    NEW_PER_DAY: NEW_PER_DAY,
    NEW_PER_DAY_BY: NEW_PER_DAY_BY,
    BOARD_PER_DAY: BOARD_PER_DAY,
    FALLBACK_BOARDS: FALLBACK_BOARDS,
    DECKS: DECKS,
    CARDS: CARDS,
    CARD_BY_ID: CARD_BY_ID,
    addDeck: addDeck,
    removeDeck: removeDeck,
    addHandGroups: addHandGroups,
    removeHandGroups: removeHandGroups,

    loadState: loadState,
    saveState: saveState,
    importState: importState,
    exportState: exportState,
    defaultState: defaultState,
    todaySet: todaySet,
    grade: grade,
    gradeUnknown: gradeUnknown,
    gradeBoard: gradeBoard,
    setNote: setNote,
    checkAlpha: checkAlpha,
    eqgapAnswer: eqgapAnswer,
    checkBoard: checkBoard,
    onGap: onGap,
    dueCount: dueCount,
    wizardPfUrl: wizardPfUrl,
    finishDay: finishDay
  };
})(memoCardsDep, memoWizardDep);

if (typeof module !== 'undefined') module.exports = PD.memo;
