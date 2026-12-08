const assert = require('node:assert/strict');
const { test } = require('node:test');
const { searchCards } = require('../src/cardSearch.ts');

// List input is already sorted by last meeting date.
const cards = [
  { name: '青井 葵', company: '青葉製作所' },
  { name: '森 直人', company: '灯台デザイン' },
  { name: '岸 結衣', company: null },
];

test('partial names and companies match as the query changes', () => {
  assert.deepEqual(searchCards(cards, '青井'), [cards[0]]);
  assert.deepEqual(searchCards(cards, '灯台'), [cards[1]]);
  assert.deepEqual(searchCards(cards, '該当なし'), []);
  assert.deepEqual(searchCards(cards, '岸'), [cards[2]]);
  assert.deepEqual(searchCards(cards, ''), cards);
  assert.deepEqual(searchCards([], '青井'), []);
});

test('matches in either field keep their original order', () => {
  const newer = { name: '青井 葵', company: null };
  const older = { name: '森 直人', company: '青井商事' };
  assert.deepEqual(searchCards([newer, cards[2], older], '青井'), [newer, older]);
});
