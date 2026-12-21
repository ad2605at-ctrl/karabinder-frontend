import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { contactFields, fillFromOcr, isCardInfo, normalizeIndustry, type CardInfo, type CardReader } from './cardInfo';
import { colors, Icon } from './Design';
import { IndustryChoices } from './IndustryChoices';

export function ContactFields({ value, onChange, disabled }: {
  value: CardInfo; onChange: (value: CardInfo) => void; disabled: boolean;
}) {
  return <>{contactFields.map(({ key, label }) => (
    <View key={key} style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value[key] ?? ''}
        maxLength={key === 'phone' ? 50 : 255}
        editable={!disabled} onChangeText={text => onChange({ ...value, [key]: text })}
        autoCapitalize={key === 'email' ? 'none' : 'sentences'}
        keyboardType={key === 'email' ? 'email-address' : key === 'phone' ? 'phone-pad' : 'default'}
        style={styles.input} />
    </View>
  ))}</>;
}

export function CardInfoEditor({ value, onChange, photoUri, readCard, disabled, onBusy, preview, candidateCount, children }: {
  value: CardInfo; onChange: (value: CardInfo) => void; photoUri: string | null;
  readCard: CardReader; disabled: boolean; onBusy: (busy: boolean) => void;
  preview?: boolean; candidateCount: number; children: ReactNode;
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
      onChange(fillFromOcr(value, result));
      setMessage('読み取りが完了しました。写真と見比べて、空欄や誤りを修正してください。');
    } catch {
      if (!controller.signal.aborted) setMessage('読み取れませんでした。「写真から読み取る」で再確認・再試行できます。手入力も可能です。');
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
      {photoUri && <>
        <Image source={{ uri: photoUri }} resizeMode="contain" style={[styles.photo, preview && { height: 255 }]}
          accessibilityLabel={preview ? '撮影した名刺' : '確認する名刺'} />
        <View style={styles.panel}>
          {preview && <Text style={styles.title}>名刺の文字を読み取る</Text>}
          <Text style={styles.hint}>読み取り時に写真をサーバーに保存し、空欄を自動入力します。読み直す項目は先に消してください。</Text>
          <Pressable accessibilityRole="button" disabled={disabled} onPress={reading ? cancel : read} style={styles.button}>
            <Icon name="scan" /><Text style={styles.notice}>{reading ? '読み取り中… 中止する' : '写真から読み取る'}</Text>
          </Pressable>
        </View>
      </>}
      {!preview && <>
        {!!message && <Text accessibilityRole="alert">{message}</Text>}
        {candidateCount > 0 && (
          <Text accessibilityLiveRegion="polite" style={styles.notice}>
            同じ人物の候補が{candidateCount}件あります。入力欄の下で登録先を選んでください。
          </Text>
        )}
        <ContactFields value={value} onChange={onChange} disabled={disabled || reading} />
        <Text>業界</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: industryOpen }}
          disabled={disabled || reading} onPress={() => setIndustryOpen(open => !open)} style={styles.industry}>
          <Text style={styles.industryName}>{normalizeIndustry(value.industry) || '未設定'}</Text>
          <Text style={styles.notice}>{industryOpen ? '閉じる' : '業界を選択'}</Text>
        </Pressable>
        {industryOpen && <IndustryChoices value={value.industry ?? ''} disabled={disabled || reading}
          onChange={industry => onChange({ ...value, industry })} />}
        {children}
      </>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 20 },
  title: { fontWeight: '700', fontSize: 17, color: colors.ink },
  panel: { padding: 14, gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line, borderRadius: 16 },
  label: { color: colors.dim, fontSize: 14, fontWeight: '600' },
  hint: { color: colors.dim, fontSize: 14, lineHeight: 21 },
  photo: { width: '100%', height: 160, backgroundColor: '#dce7e1', borderRadius: 16 },
  field: { gap: 6 },
  industry: { flexDirection: 'row', minHeight: 48, alignItems: 'center', gap: 12 },
  industryName: { flex: 1, fontSize: 17, color: '#172f28' },
  notice: { color: '#205c4a', fontWeight: '600' },
  input: { minHeight: 48, fontSize: 17, padding: 10, borderWidth: 1, color: colors.ink, backgroundColor: '#fff', borderColor: '#b6cac0', borderRadius: 11 },
  button: { flexDirection: 'row', gap: 8, minHeight: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.mint, borderRadius: 12 },
});
