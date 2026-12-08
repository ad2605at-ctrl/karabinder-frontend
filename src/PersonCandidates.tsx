import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CardInfo } from './cardInfo';
import { findCandidates, type Person } from './people';

export function PersonCandidates({ info, people, selectedId, onSelect, disabled }: {
  info: CardInfo; people: Person[]; selectedId?: string;
  onSelect: (id: string | undefined) => void; disabled: boolean;
}) {
  const candidates = findCandidates(info, people);
  // Keep the explicit selection visible even after the new card's information changes.
  const selected = people.find(person => person.id === selectedId);
  if (selected && !candidates.some(person => person.id === selected.id)) candidates.unshift(selected);
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.heading}>同じ人物の候補</Text>
      {!candidates.length && <Text>氏名・メールアドレスが一致する候補はありません。</Text>}
      {candidates.map(person => (
        <View key={person.id} style={styles.candidate}>
          <Text>{person.info.name || '氏名未登録'}　{person.info.company || '会社名未登録'}</Text>
          {!!person.info.email && <Text>{person.info.email}</Text>}
          <Pressable accessibilityRole="radio" accessibilityState={{checked:selectedId === person.id}}
            disabled={disabled} onPress={() => onSelect(person.id)} style={styles.button}>
            <Text>{selectedId === person.id ? '追加先に選択済み' : 'この人物に追加'}</Text>
          </Pressable>
        </View>
      ))}
      <Pressable accessibilityRole="radio" accessibilityState={{checked:!selectedId}} disabled={disabled}
        onPress={() => onSelect(undefined)} style={styles.button}>
        <Text>{selectedId ? '別人として登録' : '別人として登録（選択中）'}</Text>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  section: { gap: 12, paddingVertical: 16 },
  heading: { fontSize: 19, fontWeight: '600', color: '#172f28' },
  candidate: { gap: 6, padding: 12, borderWidth: 1, borderColor: '#bdc8be', borderRadius: 8 },
  button: { minHeight: 44, justifyContent: 'center', padding: 10, backgroundColor: '#e2e8e0', borderRadius: 8 },
});
