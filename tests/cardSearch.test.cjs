const assert = require('node:assert/strict');
const { test } = require('node:test');
const { searchCards } = require('../src/cardSearch.ts');
const { collectPeople, findCandidates, participantIndex, serverMove, serverTarget } = require('../src/people.ts');

test('legacy participants follow a server move and a subsequent change on another device', () => {
  const old = {id:'old',personId:'old',serverCardId:7,serverPersonId:101,lastMetOn:'2026-11-30'};
  const local = {id:'local',personId:'old',lastMetOn:'2026-12-01'};
  const moved = {id:'server-8',serverCardId:8,serverPersonId:101,lastMetOn:'2026-12-02'};
  const links = new Map([[moved.id,{personId:'old',previousId:'person-201',serverManaged:true,participantAliases:['person-201']}]]);
  const people = collectPeople([old,local,moved],links);
  assert.equal(people.length,1);
  assert.equal(serverTarget(people[0]).personId,101);
  assert.equal(serverMove(moved,people[0]),null);
  assert.equal(serverMove(local,people[0]),undefined);
  const separate = collectPeople([old,local,{...moved,serverPersonId:303}],links);
  assert.equal(separate.length,2);
  assert.equal(serverMove(old,separate[0]),undefined);
  const aliases = participantIndex(separate,links);
  assert.equal(aliases.get('person-201'),'person-303');
  assert.equal(aliases.get('person-101'),'old');
});

test('proposed #66 responses keep card IDs stable before, during and after grouping', () => {
  const card = (id,person) => ({id:'server-'+id,serverCardId:id,serverPersonId:person,
    name:'見本 太郎',company:id===7?'見本商事':'見本物流',lastMetOn:'2026-12-12'});
  const first = card(7,101);
  const second = card(12,102);
  const separate = collectPeople([first,second]);
  assert.deepEqual(separate.map(p=>p.id),['person-101','person-102']);
  const together = collectPeople([first,card(12,101)]);
  assert.equal(together.length,1);
  assert.deepEqual(together[0].cards.map(c=>c.id),['server-12','server-7']);
  assert.deepEqual(collectPeople([first,card(12,103)]).map(p=>p.id),['person-101','person-103']);
  assert.equal(collectPeople([card(101,undefined),first]).length,2);
});

test('server cards remain searchable after grouping and sample cards and drafts are never candidates', () => {
  const old = {id: 'server-7', name: '山田太郎', company: '以前の会社', lastMetOn: '2026-11-30'};
  const current = {...old, id: 'new', personId: 'server-7', company: '新しい会社', lastMetOn: '2026-12-15'};
  const people = collectPeople([old, current, {...old, id: 'draft', isDraft: true}, {...old, id: 1, isSample: true}]);
  assert.equal(people.length, 1);
  assert.deepEqual(people[0].cards, [current, old]);
  assert.equal(findCandidates({name: '山田　太郎', email: ''}, people).length, 1);
  assert.equal(findCandidates({name: ' ', email: ''}, people).length, 0);
  const row = {...current, history: people[0].cards};
  assert.deepEqual(searchCards([row], '以前の会社'), [row]);
});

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
