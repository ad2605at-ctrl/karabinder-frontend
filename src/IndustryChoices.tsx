import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { normalizeIndustry } from './cardInfo';

// API は自由記述。候補以外の業界名もそのまま表示・編集できるようにする。
const choices = ['', '製造', 'IT・通信', '建設', '卸売・小売', '金融・保険', '不動産',
  '運輸・物流', '医療・福祉', '教育', 'サービス', '官公庁'];

export function IndustryChoices({ value, onChange, disabled }: {
  value: string; onChange: (value: string) => void; disabled: boolean;
}) {
  return (
    <View style={styles.container}>
      <View style={styles.choices}>
        {choices.map(choice => {
          const checked = normalizeIndustry(value) === choice;
          return (
            <Pressable key={choice} accessibilityRole="radio" accessibilityState={{ checked, disabled }}
              disabled={disabled} onPress={() => onChange(choice)} style={[styles.option, checked && styles.active]}>
              <Text style={[styles.label, checked && styles.activeLabel]}>{choice || '未設定'}</Text>
            </Pressable>
          );
        })}
      </View>
      <TextInput accessibilityLabel="業界名" placeholder="候補にない業界を入力" placeholderTextColor="#4f655a"
        maxLength={100} value={value} onChangeText={onChange} editable={!disabled}
        returnKeyType="done" style={styles.input} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 14,
    borderWidth: 1, borderColor: '#85988a', borderRadius: 22,
  },
  active: { backgroundColor: '#205c4a', borderColor: '#205c4a' },
  label: { color: '#205c4a', fontSize: 16 },
  activeLabel: { color: '#fff', fontWeight: '600' },
  input: {
    minHeight: 48, fontSize: 17, padding: 10, borderWidth: 1, borderColor: '#87988c',
    borderRadius: 8, backgroundColor: '#fff', color: '#172f28',
  },
});
