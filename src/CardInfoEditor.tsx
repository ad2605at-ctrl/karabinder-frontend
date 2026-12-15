import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { isCardInfo, normalizeIndustry, type CardInfo, type CardReader } from './cardInfo';
import { IndustryChoices } from './IndustryChoices';

const fields: { key: keyof CardInfo; label: string }[] = [
  { key: 'name', label: '氏名' }, { key: 'company', label: '会社名' },
  { key: 'department', label: '部署' },
  { key: 'job_title', label: '役職' }, { key: 'email', label: 'メールアドレス' },
  { key: 'phone', label: '電話番号' },
];

export function CardInfoEditor({ value, onChange, photoUri, readCard, disabled, onBusy, candidateCount, children }: {
  value: CardInfo; onChange: (value: CardInfo) => void; photoUri: string | null;
  readCard: CardReader; disabled: boolean; onBusy: (busy: boolean) => void;
  candidateCount: number; children: ReactNode;
}) {
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState(false);
  const [industryOpen, setIndustryOpen] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);
  async function read() {
    if (disabled || request.current || !photoUri) return;
    const controller = new AbortController();
    request.current = controller;
    setReading(true);
    onBusy(true);
    setMessage('');
    try {
      const result = await readCard(photoUri, controller.signal);
      if (!isCardInfo(result)) throw new Error('Invalid OCR response');
      if (controller.signal.aborted) return;
      const updated = { ...value };
      for (const { key } of fields) {
        const field = result[key]?.trim();
        if (field && !value[key]?.trim()) updated[key] = field;
      }
      onChange(updated);
      setMessage('読み取りが完了しました。写真と見比べて、空欄や誤りを修正してください。');
    } catch {
      if (!controller.signal.aborted) setMessage('読み取れませんでした。手入力で補完できます。');
    } finally {
      if (request.current === controller) {
        setReading(false);
        onBusy(false);
        request.current = null;
      }
    }
  }
  function cancel() {
    request.current?.abort();
    setMessage('読み取りを中止しました。手入力で続けられます。');
  }
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {photoUri && <Image source={{ uri: photoUri }} resizeMode="contain" style={styles.photo} accessibilityLabel="確認する名刺" />}
      {photoUri && <>
        <Text>読み取り時に写真をサーバーに保存し、空欄を自動入力します。読み直す項目は先に消してください。</Text>
        <Pressable accessibilityRole="button" disabled={disabled} onPress={reading ? cancel : read} style={styles.button}>
          <Text>{reading ? '読み取り中… 中止する' : '写真から読み取る'}</Text>
        </Pressable>
      </>}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      {candidateCount > 0 && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          同じ人物の候補が{candidateCount}件あります。入力欄の下で登録先を選んでください。
        </Text>
      )}
      {fields.map(({ key, label }) => (
        <View key={key} style={styles.field}>
          <Text>{label}</Text>
          <TextInput accessibilityLabel={label} value={value[key] ?? ''}
            maxLength={key === 'phone' ? 50 : 255}
            editable={!disabled && !reading} onChangeText={text => onChange({ ...value, [key]: text })}
            autoCapitalize={key === 'email' ? 'none' : 'sentences'}
            keyboardType={key === 'email' ? 'email-address' : key === 'phone' ? 'phone-pad' : 'default'}
            style={styles.input} />
        </View>
      ))}
      <Text>業界</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: industryOpen }}
        disabled={disabled || reading} onPress={() => setIndustryOpen(open => !open)} style={styles.industry}>
        <Text style={styles.industryName}>{normalizeIndustry(value.industry) || '未設定'}</Text>
        <Text style={styles.notice}>{industryOpen ? '閉じる' : '業界を選択'}</Text>
      </Pressable>
      {industryOpen && <IndustryChoices value={value.industry ?? ''} disabled={disabled || reading}
        onChange={industry => onChange({ ...value, industry })} />}
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 12, gap: 12 },
  photo: { width: '100%', height: 160, backgroundColor: '#e2e8e0' },
  field: { gap: 6 },
  industry: { flexDirection: 'row', minHeight: 48, alignItems: 'center', gap: 12 },
  industryName: { flex: 1, fontSize: 17, color: '#172f28' },
  notice: { color: '#205c4a', fontWeight: '600' },
  input: { minHeight: 48, fontSize: 17, padding: 10, borderWidth: 1, borderColor: '#87988c', borderRadius: 8 },
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e2e8e0', borderRadius: 8 },
});
