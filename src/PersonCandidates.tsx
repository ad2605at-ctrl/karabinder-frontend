import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Candidate } from './people';

export function PersonCandidates({ candidates, selectedId, newId, onSelect, disabled }: {
  candidates: Candidate[]; selectedId?: string; newId: string;
  onSelect: (id: string) => void; disabled: boolean;
}) {
  const missing = selectedId && selectedId !== newId &&
    !candidates.some(({ person }) => person.id === selectedId);
  if (!candidates.length && !missing) return null;
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.heading}>同じ人物の候補</Text>
      {missing && <Text accessibilityRole="alert">前回選んだ追加先を確認できません。下書きに戻すか、登録先を選び直してください。</Text>}
      <Text>この端末で名刺と会話をまとめる相手を選んでください。</Text>
      {candidates.map(({ person, matched }) => {
        const current = person.cards[0];
        const checked = selectedId === person.id;
        return (
          <View key={person.id} style={[styles.candidate, checked && styles.selected]}>
            <Text style={styles.name}>{current.name || '氏名未登録'}　{current.company || '会社名未登録'}</Text>
            {!!current.email && <Text>{current.email}</Text>}
            {!!current.phone && <Text>{current.phone}</Text>}
            {matched !== current && <Text>過去の名刺と一致　{[matched.name, matched.company, matched.email].filter(Boolean).join('　')}</Text>}
            <Text>名刺 {person.cards.length}件　{current.lastMetOn.replace(/-/g, '/')}</Text>
            <Pressable accessibilityRole="radio" accessibilityState={{ checked }}
              disabled={disabled} onPress={() => onSelect(person.id)} style={styles.button}>
              <Text>{checked ? '追加先に選択済み' : 'この人物に追加'}</Text>
            </Pressable>
          </View>
        );
      })}
      <Pressable accessibilityRole="radio" accessibilityState={{ checked: selectedId === newId }}
        disabled={disabled} onPress={() => onSelect(newId)} style={styles.button}>
        <Text>{selectedId === newId ? '別人として登録（選択中）' : '別人として登録'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12, paddingVertical: 16 },
  heading: { fontSize: 19, fontWeight: '600', color: '#172f28' },
  candidate: { gap: 6, padding: 12, borderWidth: 1, borderColor: '#bdc8be', borderRadius: 8 },
  selected: { borderColor: '#205c4a', backgroundColor: '#f0f6ef' },
  name: { fontSize: 17, fontWeight: '600', color: '#172f28' },
  button: { minHeight: 44, justifyContent: 'center', padding: 10, backgroundColor: '#e2e8e0', borderRadius: 8 },
});
