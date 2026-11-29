// premise-drill: PD.rangeData（Phase D）。同梱する初期レンジ。データだけ（ロジックは js/range.js）。
// 形は SPEC-judge.md §1.1：{ v: 1, cells: { [hand]: 'call'|'3bet'|'mix'|'fold' }, updatedAt, source }。
// cells に無い手は 'fold'。手の書式は 'AKs' / 'AKo' / 'AA'。
// 初期値＝BB が BTN 2.5bb オープンに直面した応答（6max 100bb）を 2026-10-16 に 4 状態へ量子化して起こしたもの。
// 量子化：fold が 50% 以上 → fold／3bet と call が共に 25% 以上 → mix／残りは多い方。頻度の数値は持たない。
// 設定画面で上書きでき、上書きは localStorage（pd_range_v1）に入る。この初期値は参照用。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

PD.rangeData = {
  bb_vs_btn_25: {
    v: 1,
    cells: {
    'AA': '3bet', 'AKs': '3bet', 'AKo': '3bet', 'AQs': '3bet', 'AQo': '3bet', 'AJs': '3bet', 'AJo': 'call', 'ATs': 'call', 'ATo': 'mix', 'A9s': 'call', 'A9o': 'call', 'A8s': 'call', 'A8o': 'mix', 'A7s': 'call', 'A7o': 'mix', 'A6s': 'call', 'A5s': '3bet', 'A5o': 'mix', 'A4s': 'mix', 'A3s': 'call', 'A2s': 'call',
    'KK': '3bet', 'KQs': '3bet', 'KQo': 'mix', 'KJs': 'call', 'KJo': 'mix', 'KTs': 'mix', 'KTo': 'mix', 'K9s': 'call', 'K9o': 'mix', 'K8s': 'call', 'K7s': 'call', 'K6s': 'call', 'K5s': 'call', 'K4s': 'call', 'K3s': 'call', 'K2s': 'call',
    'QQ': '3bet', 'QJs': 'call', 'QJo': 'mix', 'QTs': 'call', 'QTo': 'mix', 'Q9s': 'call', 'Q8s': 'call', 'Q7s': 'call', 'Q6s': 'call', 'Q5s': 'call', 'Q4s': 'mix', 'Q3s': 'mix', 'Q2s': 'mix',
    'JJ': '3bet', 'JTs': 'mix', 'JTo': 'mix', 'J9s': 'call', 'J9o': 'call', 'J8s': 'call', 'J7s': 'mix', 'J6s': 'mix', 'J5s': 'mix', 'J4s': 'mix',
    'TT': '3bet', 'T9s': 'mix', 'T9o': 'call', 'T8s': 'call', 'T7s': 'call', 'T6s': 'mix',
    '99': 'mix', '98s': 'mix', '97s': 'call', '96s': 'call',
    '88': 'call', '87s': 'call', '86s': 'call', '85s': 'call',
    '77': 'call', '76s': 'mix', '75s': 'call', '74s': 'call',
    '66': 'call', '65s': 'mix', '64s': 'call',
    '55': 'call', '54s': 'mix', '53s': 'call', '52s': 'call',
    '44': 'call', '43s': 'call',
    '33': 'call',
    '22': 'call'
    },
    updatedAt: '2026-10-16',
    source: '2026-10-16 起こし（4状態・頻度なし）。3ベット 12／コール 49／混合 28／フォールド 80 セル'
  },
  // BTN の RFI（2.5bb）。grid は 169 文字：行＝1枚目のランク A→2、列＝2枚目のランク A→2。
  // 対角＝ポケット、行<列（右上）＝スーテッド、行>列（左下）＝オフスート。R=オープン(1)／M=混合(0.5)／F=フォールド(0)。
  btn_open_25: {
    v: 1,
    grid: 'RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRFFFRRRRRRRRRFFFFRRRRRRRRRFFFFRMFMRRRRRFFFFRMFFFFFRRRFFFRFFFFFFFRRFFFRFFFFFFFFRRFFRFFFFFFFFFRFFRFFFFFFFFFFRFRFFFFFFFFFFFR',
    source: 'Own アプリの RFI 表（BTN 2.5bb）を転記'
  },
  utg_open_20: {
    v: 1,
    grid: 'RRRRRRRRRRRRMRRRRRRRMMMFFFRRRRRRFFFFFFFRMMRRMFFFFFFFRFFFRRFFFFFFFRFFFFRMFFFFFFFFFFFFRFFFFFFFFFFFFFRFFFFFFFFFFFFFMFFFFFFFFFFFFFMFFFFFFFFFFFFFMFFFFFFFFFFFFFMFFFFFFFFFFFFFM',
    source: 'Own アプリの RFI 表（UTG 2.0bb）を転記'
  },
  hj_open_20: {
    v: 1,
    grid: 'RRRRRRRRRRRRRRRRRRRRRRMFFFRRRRRRMFFFFFFRRRRRRMFFFFFFRRMMRRMFFFFFFRFFFFRMFFFFFFFFFFFFRFFFFFFFFFFFFFRFFFFFFFFFFFFFMFFFFFFFFFFFFFMFFFFFFFFFFFFFMFFFFFFFFFFFFFMFFFFFFFFFFFFFM',
    source: 'Own アプリの RFI 表（HJ 2.0bb）を転記'
  },
  co_open_23: {
    v: 1,
    grid: 'RRRRRRRRRRRRRRRRRRRRRRRRRMRRRRRRRRRRFFFRRRRRRRRFFFFFRRRRRRRFFFFFFRFFFFRRRFFFFFRFFFFFRRFFFFFFFFFFFFRRFFFFFFFFFFFFRRFFFRFFFFFFFFRRFFFFFFFFFFFFRFFFFFFFFFFFFFRFFFFFFFFFFFFFR',
    source: 'Own アプリの RFI 表（CO 2.3bb）を転記'
  },
  sb_open_30: {
    v: 1,
    grid: 'RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRFRRRRRRRRRRFFFRRRRRRRRRRFFFRRRMRRRRRRFFFRRFFFFRRRRRFFRRFFFFFRRRRFFRFFFFFFFFRRRFRFFFFFFFFFRRFRFFFFFFFFFFRMRFFFFFFFFFFFR',
    source: 'Own アプリの RFI 表（SB 3.0bb）を転記。リンプとの混合を 0.5 で概算'
  },
  // シチュエーション登録簿。1件足せば見積もりの開始画面・出題・記録にそのまま出る。
  // ---- 3ベット・4ベットの場面（暗記の「残るハンド」用。4 状態：'call'|'raise'|'mix'|'fold'。cells に無いハンドは 'fold'）----
  // 2026-11-04 に同じ量子化で起こしたもの（fold が 50% 以上 → fold／raise と call が共に 25% 以上 → mix／残りは多い方）。頻度の数値は持たない。
  // その場面にたどり着くハンドだけが対象。たどり着く重みは PD.rangeData.nodes の reach で別に掛ける。
  btn_vs_bb3bet_13: {
    v: 1,
    cells: {
    'AA': 'raise', 'KK': 'raise', 'QQ': 'raise', 'JJ': 'raise', 'AKs': 'raise', 'AKo': 'raise',
    'TT': 'mix', 'AQs': 'mix', 'A8s': 'mix', 'A7s': 'mix', 'K9s': 'mix', 'AQo': 'mix', 'KQo': 'mix', 'AJo': 'mix',
    '99': 'call', '88': 'call', '77': 'call', '66': 'call', 'AJs': 'call', 'ATs': 'call', 'A9s': 'call', 'A5s': 'call',
    'KQs': 'call', 'KJs': 'call', 'KTs': 'call', 'K6s': 'call', 'QJs': 'call', 'QTs': 'call', 'JTs': 'call'
    },
    updatedAt: '2026-11-04',
    source: 'BTN 2.5bb オープン → BB 3ベット 13bb に BTN が応答（4状態・頻度なし）。レイズ 6／コール 15／混合 8 セル'
  },
  bb_vs_btn4bet_27: {
    v: 1,
    cells: {
    'KK': 'raise', 'QQ': 'raise', 'JJ': 'raise', 'AKs': 'raise', 'AQs': 'raise', 'A5s': 'raise', 'A4s': 'raise', 'AKo': 'raise',
    'AA': 'mix', 'TT': 'mix', '99': 'mix', 'KQs': 'mix', 'AQo': 'mix',
    '88': 'call', '77': 'call', '66': 'call', '55': 'call', 'AJs': 'call', 'ATs': 'call', 'A3s': 'call', 'A2s': 'call',
    'KJs': 'call', 'KTs': 'call', 'K7s': 'call', 'K6s': 'call', 'K5s': 'call', 'K4s': 'call', 'JTs': 'call', 'J9s': 'call',
    'T9s': 'call', 'T8s': 'call', '98s': 'call', '97s': 'call', '87s': 'call', '86s': 'call', '76s': 'call', '75s': 'call', '65s': 'call', '54s': 'call'
    },
    updatedAt: '2026-11-04',
    source: 'BB 3ベット 13bb → BTN 4ベット 27bb に BB が応答（4状態・頻度なし）。レイズ（ジャム）8／コール 26／混合 5 セル。BB が 3ベットに回す頻度の低いハンドも載っているので、必ず reach を掛けて使う'
  },

  // ---- 場面の登録簿（暗記の「残るハンド」用）----
  // states＝その場面での応答（cells。bb_vs_btn_25 の '3bet' は 'raise' と同じ意味）。
  // reach＝その場面にたどり着く重み。null は全ハンド 1。grid は文字→重み、cells は状態→重み。
  // raiseLabel＝この場面でのレイズの呼び名。
  nodes: [
    { id: 'bb_vs_open', label: 'BTN のオープンに BB で直面', states: 'bb_vs_btn_25', reach: null, raiseLabel: '3ベット', check: { raise: 13.9, call: 25.8, fold: 60.3, tol: 3.5 } },
    { id: 'btn_vs_3bet', label: 'BB の 3ベットに BTN で直面', states: 'btn_vs_bb3bet_13', reach: { kind: 'grid', key: 'btn_open_25', weights: { R: 1, M: 0.5 } }, raiseLabel: '4ベット', check: { raise: 14.6, call: 17.1, fold: 68.3, tol: 4.5 } /* 丸めで続ける側が約3.7pt 欠ける（50%未満の続行がフォールド扱い）。許容だけ広げ、データは触らない */ },
    { id: 'bb_vs_4bet', label: 'BTN の 4ベットに BB で直面', states: 'bb_vs_btn4bet_27', reach: { kind: 'cells', key: 'bb_vs_btn_25', weights: { '3bet': 1, mix: 0.5 } }, raiseLabel: 'ジャム', check: { raise: 31.4, call: 20.1, fold: 48.5, tol: 3.5 } }
  ],

  // source.kind='cells'：PD.rangeData[key].cells を状態→重みで読む（key が bb_vs_btn_25 のときは設定画面の上書きを優先）。
  // source.kind='grid'：PD.rangeData[key].grid（169文字）を文字→重みで読む。id は記録のキーなので変えない。
  situations: [
    { id: 'bb_call_btn', label: 'BB が BTN のオープンにコール', short: 'BB コール vs BTN', role: 'defend', group: 'defend', source: { kind: 'cells', key: 'bb_vs_btn_25', weights: { call: 1, mix: 0.5 } }, check: { pct: 25.8, tol: 4.0 } },
    { id: 'btn_call_3bet', label: 'BTN が BB の 3ベットにコール', short: 'BTN コール vs BB 3ベット', role: 'defend', group: 'defend', source: { kind: 'cells', key: 'btn_vs_bb3bet_13', weights: { call: 1, mix: 0.5 } }, check: { pct: 7.2, tol: 1.5 } },
    { id: 'bb_3bet_btn', label: 'BB が BTN に 3ベット', short: 'BB 3ベット vs BTN', role: 'attack', group: 'attack', source: { kind: 'cells', key: 'bb_vs_btn_25', weights: { '3bet': 1, mix: 0.5 } }, check: { pct: 13.9, tol: 4.0 } },
    { id: 'utg_open', label: 'UTG がオープン（BB がコール）', short: 'UTG オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'utg_open_20', weights: { R: 1, M: 0.5 } }, check: { pct: 17.6, tol: 4.0 } },
    { id: 'hj_open', label: 'HJ がオープン（BB がコール）', short: 'HJ オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'hj_open_20', weights: { R: 1, M: 0.5 } }, check: { pct: 21.6, tol: 4.0 } },
    { id: 'co_open', label: 'CO がオープン（BB がコール）', short: 'CO オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'co_open_23', weights: { R: 1, M: 0.5 } }, check: { pct: 28.9, tol: 4.0 } },
    { id: 'btn_open', label: 'BTN がオープン（BB がコール）', short: 'BTN オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'btn_open_25', weights: { R: 1, M: 0.5 } }, check: { pct: 42.0, tol: 4.0 } },
    { id: 'sb_open', label: 'SB がオープン（BB がコール）', short: 'SB オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'sb_open_30', weights: { R: 1, M: 0.5 } }, check: { pct: 48.6, tol: 4.0 } }
  ]
};

if (typeof module !== 'undefined') module.exports = PD.rangeData;
