import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Person } from './people';

export function ParticipantPicker({ people, selected, primaryId, primaryName, onChange, disabled = false }: {
  people: Person[]; selected: string[]; primaryId?: string; primaryName?: string;
  onChange: (ids: string[]) => void; disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const keyword = query.trim().toLowerCase();
  const options = people.filter(person => person.id !== primaryId &&
    person.cards.some(card => card.name || card.email || card.company || card.thumbnail));
  const matches = options.filter(person => person.cards.some(card =>
    [card.name, card.company, card.email].some(value => value?.toLowerCase().includes(keyword))));
  const missing = selected.filter(id => !options.some(person => person.id === id));
  function toggle(id: string) {
    onChange(selected.includes(id) ? selected.filter(other => other !== id) : [...selected, id]);
  }
  return (
    <View style={styles.list}>
      <Text accessibilityRole="header" style={styles.title}>会話の参加者</Text>
      {!!primaryName && <Text>名刺の本人　{primaryName}（固定）</Text>}
      <Text>登録済みの人をタップして追加・解除できます。選択中 {selected.length}人</Text>
      {options.length > 4 && <TextInput accessibilityLabel="参加者を検索" placeholder="氏名・会社名・メールで検索"
        style={styles.search} editable={!disabled} value={query} onChangeText={setQuery} />}
      {!options.length && <Text>追加できる人物はまだいません。名刺を登録した後、詳細画面から追加できます。</Text>}
      {!!options.length && !matches.length && <Text>一致する参加者はいません。</Text>}
      {missing.map(id => (
        <Pressable key={id} accessibilityRole="button" disabled={disabled} onPress={() => toggle(id)} style={styles.option}>
          <Text>取得できない参加者を解除</Text>
        </Pressable>
      ))}
      {matches.map(person => {
        const checked = selected.includes(person.id);
        const info = person.cards[0];
        return <Pressable key={person.id} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
          disabled={disabled} onPress={() => toggle(person.id)} style={[styles.option, checked && styles.checked]}>
          <Text style={styles.name}>{checked ? '✓ ' : '＋ '}{info.name || '氏名未登録'}</Text>
          <Text>{info.company || '会社名未登録'}　{info.email}</Text>
        </Pressable>;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  title: { fontSize: 19, fontWeight: '600', color: '#172f28' },
  search: { minHeight: 44, borderWidth: 1, borderRadius: 8, borderColor: '#87988c', paddingHorizontal: 10 },
  option: { minHeight: 60, padding: 12, borderWidth: 1, borderRadius: 8, borderColor: '#87988c', gap: 6 },
  checked: { backgroundColor: '#e1e9e2' },
  name: { fontSize: 17, color: '#172f28' },
});
