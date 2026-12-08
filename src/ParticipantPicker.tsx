import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Person } from './people';

export function ParticipantPicker({people, selected, primaryId, onChange, disabled = false}: {
  people: Person[]; selected: string[]; primaryId?: string;
  onChange: (ids:string[]) => void; disabled?: boolean;
}) {
  const options = people.filter(person => person.id !== primaryId);
  return <View style={styles.list}>
    <Text style={styles.title}>会話の参加者</Text>
    <Text>この名刺の人物に加えて、一緒に話した登録済みの人を選んでください。</Text>
    {!options.length && <Text>追加できる人物はまだいません。名刺を登録した後、詳細画面から追加できます。</Text>}
    {options.map(person => {
      const checked = selected.includes(person.id);
      return <Pressable key={person.id} accessibilityRole="checkbox" accessibilityState={{checked,disabled}}
        disabled={disabled} onPress={() => onChange(checked ? selected.filter(id => id !== person.id) : [...selected,person.id])}
        style={[styles.option,checked && styles.checked]}>
        <Text style={styles.name}>{checked ? '✓ ' : '＋ '}{person.info.name || '氏名未登録'}</Text>
        <Text>{person.info.company || '会社名未登録'}　{person.info.email}</Text>
      </Pressable>;
    })}
  </View>;
}
const styles = StyleSheet.create({
  list:{gap:12}, title:{fontSize:19,fontWeight:'600',color:'#172f28'},
  option:{minHeight:60,padding:12,borderWidth:1,borderRadius:8,borderColor:'#87988c',gap:6},
  checked:{backgroundColor:'#e1e9e2'},name:{fontSize:17,color:'#172f28'},
});
