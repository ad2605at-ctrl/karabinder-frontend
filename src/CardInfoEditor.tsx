import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { isCardInfo, type CardInfo, type CardReader } from './cardInfo';

const fields: { key: keyof CardInfo; label: string }[] = [
  { key: 'name', label: '氏名' }, { key: 'company', label: '会社名' },
  { key: 'job_title', label: '役職' }, { key: 'email', label: 'メールアドレス' },
  { key: 'phone', label: '電話番号' },
];

export function CardInfoEditor({ value, onChange, photoUri, readCard, disabled, onBusy, children }: {
  value: CardInfo; onChange: (value: CardInfo) => void; photoUri: string | null;
  readCard?: CardReader; disabled: boolean; onBusy: (busy: boolean) => void;
  children?: ReactNode;
}) {
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); }, []);
  async function read() {
    if (disabled || request.current || !photoUri) return;
    if (!readCard) {
      setMessage('自動読み取りは準備中です。写真を見ながら名刺情報を入力してください。');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setReading(true);
    onBusy(true);
    setMessage('');
    try {
      const result = await readCard(photoUri, controller.signal);
      if (!isCardInfo(result)) throw new Error('Invalid OCR response');
      if (!controller.signal.aborted) onChange(result);
    } catch {
      if (!controller.signal.aborted) setMessage('読み取れませんでした。手入力で補完できます。');
    } finally {
      if (!controller.signal.aborted) {
        setReading(false);
        onBusy(false);
        request.current = null;
      }
    }
  }
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {photoUri && <Image source={{ uri: photoUri }} resizeMode="contain" style={styles.photo} accessibilityLabel="確認する名刺" />}
      <Pressable accessibilityRole="button" disabled={disabled || reading || !photoUri} onPress={read} style={styles.button}>
        <Text>{reading ? '読み取り中…' : '写真から読み取る'}</Text>
      </Pressable>
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      {fields.map(({ key, label }) => (
        <View key={key} style={styles.field}>
          <Text>{label}</Text>
          <TextInput accessibilityLabel={label} value={value[key]}
            editable={!disabled && !reading} onChangeText={text => onChange({ ...value, [key]: text })}
            autoCapitalize={key === 'email' ? 'none' : 'sentences'}
            keyboardType={key === 'email' ? 'email-address' : key === 'phone' ? 'phone-pad' : 'default'}
            style={styles.input} />
        </View>
      ))}
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 12, gap: 12 },
  photo: { width: '100%', height: 160, backgroundColor: '#e2e8e0' },
  field: { gap: 6 },
  input: { minHeight: 48, fontSize: 17, padding: 10, borderWidth: 1, borderColor: '#87988c', borderRadius: 8 },
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e2e8e0', borderRadius: 8 },
});
