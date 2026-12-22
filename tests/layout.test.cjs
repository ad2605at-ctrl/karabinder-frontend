// 画面の広さに応じた一覧のレイアウト（src/layout.ts）。
// 境目の値を押さえる。表示そのものはブラウザで確認する。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/layout.ts'), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const layout = {};
// react-native は使わない関数だけを試すので、空で差し替える
new Function('exports', 'require', js)(layout, () => ({}));
const { columnsFor, pageWidthFor, TWO_COLUMNS, THREE_COLUMNS } = layout;

test('スマホの幅では 1 カラムのまま', () => {
  for (const width of [320, 390, 430, 768, 999]) {
    assert.equal(columnsFor(width), 1, String(width));
    assert.equal(pageWidthFor(width), 640, String(width));
  }
});

test('境目のちょうどの値で切り替わる', () => {
  assert.equal(columnsFor(TWO_COLUMNS - 1), 1);
  assert.equal(columnsFor(TWO_COLUMNS), 2);
  assert.equal(columnsFor(THREE_COLUMNS - 1), 2);
  assert.equal(columnsFor(THREE_COLUMNS), 3);
});

test('PC の幅では、カラムの数だけ本文も広がる', () => {
  assert.equal(columnsFor(1280), 2);
  assert.equal(pageWidthFor(1280), 880);
  assert.equal(columnsFor(1440), 3);
  assert.equal(pageWidthFor(1440), 1320);
});

test('本文の幅は、画面からはみ出さない', () => {
  // 3 カラムの境目ちょうど（1400）では 1320 が画面を超えないこと
  for (const width of [1000, 1100, 1400, 1401, 1920]) {
    assert.ok(pageWidthFor(width) <= width - 80, `${width}: ${pageWidthFor(width)}`);
  }
});
