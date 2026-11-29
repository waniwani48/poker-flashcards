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
  // source.kind='cells'：PD.rangeData[key].cells を状態→重みで読む（key が bb_vs_btn_25 のときは設定画面の上書きを優先）。
  // source.kind='grid'：PD.rangeData[key].grid（169文字）を文字→重みで読む。id は記録のキーなので変えない。
  situations: [
    { id: 'bb_call_btn', label: 'BB が BTN のオープンにコール', short: 'BB コール', role: 'defend', group: 'defend', source: { kind: 'cells', key: 'bb_vs_btn_25', weights: { call: 1, mix: 0.5 } } },
    { id: 'bb_3bet_btn', label: 'BB が BTN に 3ベット', short: 'BB 3ベット', role: 'attack', group: 'attack', source: { kind: 'cells', key: 'bb_vs_btn_25', weights: { '3bet': 1, mix: 0.5 } } },
    { id: 'utg_open', label: 'UTG がオープン（BB がコール）', short: 'UTG オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'utg_open_20', weights: { R: 1, M: 0.5 } } },
    { id: 'hj_open', label: 'HJ がオープン（BB がコール）', short: 'HJ オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'hj_open_20', weights: { R: 1, M: 0.5 } } },
    { id: 'co_open', label: 'CO がオープン（BB がコール）', short: 'CO オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'co_open_23', weights: { R: 1, M: 0.5 } } },
    { id: 'btn_open', label: 'BTN がオープン（BB がコール）', short: 'BTN オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'btn_open_25', weights: { R: 1, M: 0.5 } } },
    { id: 'sb_open', label: 'SB がオープン（BB がコール）', short: 'SB オープン', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'sb_open_30', weights: { R: 1, M: 0.5 } } }
  ]
};

if (typeof module !== 'undefined') module.exports = PD.rangeData;
