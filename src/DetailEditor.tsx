import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ContactFields } from './CardInfoEditor';
import { conversationDate } from './conversations';
import { contactFields, fillFromOcr, isPendingName, type CardInfo, type Edit } from './cardInfo';
import { EditConflict, Unauthorized, type CardHistory } from './session';
import type { ContactCard } from './sampleCards';

type Props = {
  ocr?: CardInfo;
  card: ContactCard; detail?: CardHistory; save: (edit: Edit) => Promise<void>;
  cancel: () => void; expired: () => void; saving: boolean; setSaving: (busy: boolean) => void;
};

export function DetailEditor({ card, detail, save, cancel, expired, saving, setSaving, ocr }: Props) {
  const [draft, setDraft] = useState<Edit | undefined>(() => ocr && detail ?
    { kind: 'card', info: fillFromOcr(detail.info, ocr, true) } : undefined);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const info = detail?.info ?? {
    name: card.name, company: card.company ?? '', department: card.department ?? '',
    job_title: card.jobTitle ?? '', email: card.email ?? '', phone: card.phone ?? '',
  };
  const title = !draft ? '編集する項目' : draft.kind === 'card' ? '名刺情報' :
    draft.kind === 'summary' ? '会話の要約' : draft.conversation ? '会話のメモ' : draft.id ? '名刺のメモ' : '自分のメモ';
  const serverTarget = card.serverCardId && (draft?.kind === 'card' || draft?.id);

  async function submit() {
    if (!draft || submitting.current) return;
    let edit = draft;
    if (draft.kind === 'card') {
      const next = { ...draft.info };
      for (const { key } of contactFields) next[key] = next[key]?.trim() ?? '';
      if (!next.name && (card.serverCardId || info.name.trim())) {
        setError('氏名を入力してください。');
        return;
      }
      if (isPendingName(next.name)) {
        setError('下書き用の氏名は使えません。');
        return;
      }
      edit = { kind: 'card', info: next };
    } else if (draft.kind === 'note' && draft.id && !draft.conversation && !draft.text.trim()) {
      setError('名刺のメモを入力してください。');
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      await save(edit);
    } catch (reason) {
      if (reason instanceof Unauthorized) expired();
      else if (reason instanceof EditConflict) {
        setError('この項目は別の場所で変更されました。入力内容を控え、キャンセルして詳細を開き直してください。');
      } else {
        setError('保存できませんでした。入力内容と接続を確認し、もう一度「保存」を押してください。');
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  function option(label: string, preview: string, edit: Edit) {
    return (
      <Pressable accessibilityRole="button" key={edit.kind + '-' + (edit.kind === 'card' ? '' : (edit.conversation ? 'meeting-' : '') + edit.id)}
        style={styles.option} onPress={() => setDraft(edit)}>
        <Text style={styles.label}>{label}</Text>
        <Text numberOfLines={2} style={styles.preview}>{preview || '未入力'}</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" disabled={saving} onPress={cancel} style={styles.action}>
          <Text style={styles.label}>キャンセル</Text>
        </Pressable>
        {draft && <Pressable accessibilityRole="button" disabled={saving} onPress={submit}
          style={[styles.action, styles.submit]}>
          <Text style={styles.submitText}>{saving ? '保存中…' : '保存'}</Text>
        </Pressable>}
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <ScrollView key={draft?.kind ?? 'menu'} keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {!!ocr && <Text style={styles.preview}>空欄と仮の氏名「氏名未登録」に候補を入れました。確認・修正して「保存」を押してください。</Text>}
        <Text style={styles.preview}>{info.name || '氏名未登録'}　{info.company}</Text>
        {!draft ? <>
          {option('名刺情報', '氏名・会社名・部署・役職・メールアドレス・電話番号', { kind: 'card', info })}
          {(detail?.conversations ?? card.conversations ?? []).map((item, index) => option(
            '会話の要約 ' + (index + 1) + '　' + conversationDate(item.met_at) + ' ' + (item.event_name ?? ''),
            item.summary ?? '', { kind: 'summary', id: item.id, text: item.summary ?? '' }))}
          {detail ? <>
            {detail.conversations.map((item, index) => item.note !== undefined && option(
              '会話のメモ ' + (index + 1) + '　' + conversationDate(item.met_at) + ' ' + (item.event_name ?? ''),
              item.note ?? '', { kind: 'note', id: item.id, text: item.note ?? '', conversation: true }))}
            {!detail.conversations.length && <Text style={styles.preview}>サーバーに編集できる会話はありません。</Text>}
            {detail.notes.map((item, index) => option('名刺のメモ ' + (index + 1), item.body,
              { kind: 'note', id: item.id, text: item.body }))}
          </> : option(card.conversations?.length ? '登録時の要約' : '会話の要約', card.summary ?? '',
            { kind: 'summary', text: card.summary ?? '' })}
          {card.localRecordId && !card.record?.sync && option('自分のメモ', card.note ?? '', { kind: 'note', text: card.note ?? '' })}
        </> : <>
          <Text style={styles.preview}>{serverTarget ? 'サーバーに保存' : 'この端末に保存'}</Text>
          {draft.kind === 'card'
            ? <ContactFields value={draft.info} disabled={saving} onChange={info => setDraft({ kind: 'card', info })} />
            : <TextInput accessibilityLabel={title} multiline textAlignVertical="top" style={styles.input}
              editable={!saving} value={draft.text} onChangeText={text => setDraft({ ...draft, text })}
              maxLength={draft.kind === 'note' && draft.id && !draft.conversation ? 10000 : undefined} />}
        </>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 },
  action: { minHeight: 48, justifyContent: 'center' },
  submit: { backgroundColor: '#205c4a', borderRadius: 24, paddingHorizontal: 24 },
  submitText: { fontSize: 17, fontWeight: '600', color: '#fff' },
  label: { fontSize: 17, fontWeight: '600', color: '#205c4a' },
  preview: { fontSize: 16, color: '#4f655a' },
  content: { gap: 12, paddingBottom: 28 },
  title: { fontSize: 24, fontWeight: '700', color: '#172f28' },
  option: { gap: 6, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#bdc8be' },
  input: { minHeight: 160, fontSize: 17, padding: 12, borderWidth: 1, borderColor: '#87988c',
    backgroundColor: '#fff', color: '#172f28', borderRadius: 8 },
  error: { color: '#96342b', fontSize: 16, paddingBottom: 12 },
});
