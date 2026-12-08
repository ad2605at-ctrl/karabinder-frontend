import { useEffect, useState } from 'react';
import { FlatList, Image, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { RegistrationScreen } from './src/RegistrationScreen';
import { CardDetailScreen } from './src/CardDetailScreen';
import { sampleCards, type ContactCard } from './src/sampleCards';
import { deleteCard, loadRecords, savedMediaUri, updateParticipants, type SavedRecord } from './src/records';
import { collectPeople } from './src/people';

function savedCard(record: SavedRecord): ContactCard {
  return {
    id: record.id, name: record.cardInfo?.name.trim() || '氏名未登録',
    company: record.cardInfo?.company.trim() || null, lastMetOn: record.lastMetOn,
    email: record.cardInfo?.email, phone: record.cardInfo?.phone, jobTitle: record.cardInfo?.job_title,
    thumbnail: record.photo ? { uri: savedMediaUri(record, record.photo) } : undefined,
    isDraft: record.status === 'draft',
    note: record.note,
    record,
  };
}

function CardRow({ card, onPress }: { card: ContactCard; onPress: () => void }) {
  const day = card.lastMetOn.replace(/-/g, '/');
  const company = card.company ?? '会社名未登録';
  return (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${card.name}、${company}、最後に会った日 ${day}`}
      accessibilityHint="名刺の詳細を開きます"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.details}>
        {card.isDraft && <Text style={styles.date}>下書き</Text>}
        <Text style={styles.date}>{day}</Text>
        <Text style={styles.name}>{card.name}</Text>
        <Text style={styles.company}>{company}</Text>
      </View>
      {card.thumbnail && (
        <Image accessible={false} source={card.thumbnail} resizeMode="contain" style={styles.thumbnail} />
      )}
    </Pressable>
  );
}

export default function App() {
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [activeDraft, setActiveDraft] = useState<SavedRecord | undefined>();
  const [selectedCard, setSelectedCard] = useState<ContactCard | null>(null);
  const [records, setRecords] = useState<SavedRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  async function reloadRecords() {
    setLoading(true);
    setLoadError('');
    try {
      const result = await loadRecords();
      setRecords(result.records);
      if (result.unreadable) setLoadError('一部の記録を読み込めませんでした。');
    } catch {
      setLoadError('記録を読み込めませんでした。もう一度お試しください。');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void reloadRecords(); }, []);
  const people = collectPeople(records);
  const personCards = people.map(person => ({
    ...savedCard(person.primaryRecord), id: person.id, lastMetOn: person.records[0].lastMetOn,
    history: person.records.map(record => ({
      ...savedCard(!record.cardDeleted && (record.personId ?? record.id) === person.id ? record : person.primaryRecord),
      id:record.id, record, lastMetOn:record.lastMetOn, note:record.note,
      participantNames:[record.personId ?? record.id,...record.participantIds ?? []].flatMap(id => {
        const participant = people.find(person => person.id === id);
        return participant ? [participant.info.name || '氏名未登録'] : [];
      }),
    })),
  }));
  const cardsByLastMeeting = [...personCards, ...records.filter(record => record.status === 'draft').map(savedCard), ...sampleCards]
    .sort((a, b) => b.lastMetOn.localeCompare(a.lastMetOn));
  const closeRegistration = (record?: SavedRecord) => {
    if (record) {
      setRecords(current => [record, ...current.filter(item => item.id !== record.id)]);
      setNotice(record.status === 'draft' ? '下書きを保存しました' : '保存しました');
    }
    setRegistrationOpen(false);
    setActiveDraft(undefined);
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.page}>
          <Text accessibilityRole="header" style={styles.title}>名刺一覧</Text>
          {loading && <Text>読み込み中…</Text>}
          {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
          {loadError !== '' && (
            <View>
              <Text accessibilityRole="alert">{loadError}</Text>
              <Pressable accessibilityRole="button" disabled={loading} onPress={reloadRecords} style={styles.retry}>
                <Text>再読み込み</Text>
              </Pressable>
            </View>
          )}
          <FlatList
            data={cardsByLastMeeting}
            keyExtractor={(card) => String(card.id)}
            renderItem={({ item }) => <CardRow card={item} onPress={() => {
              if (item.isDraft) {
                setActiveDraft(records.find(record => record.id === item.id));
                setRegistrationOpen(true);
              } else {
                setSelectedCard(item);
              }
            }} />}
            ListEmptyComponent={<Text style={styles.empty}>登録された名刺はまだありません</Text>}
          />
          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              disabled={loading}
              onPress={() => { setNotice(''); setRegistrationOpen(true); }}
              style={({ pressed }) => [styles.registerButton, pressed && styles.registerPressed]}
            >
              <Text style={styles.registerLabel}>＋ 登録</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
      {registrationOpen && <RegistrationScreen draft={activeDraft} people={people} onDone={closeRegistration} />}
      {selectedCard && (
        <CardDetailScreen key={selectedCard.id}
          card={cardsByLastMeeting.find(card => card.id === selectedCard.id) ?? selectedCard}
          onDelete={async id => {
            await deleteCard(id);
            const result = await loadRecords();
            setRecords(result.records);
            setLoadError(result.unreadable ? '一部の記録を読み込めませんでした。' : '');
            setSelectedCard(null);
            setNotice('名刺を削除しました');
          }}
          people={people} onUpdateParticipants={async (id, ids) => {
            const updated = await updateParticipants(id,ids);
            setRecords(current => current.map(record => record.id === id ? updated : record));
          }} onBack={() => setSelectedCard(null)} />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  retry: { minHeight: 44, justifyContent: 'center' },
  screen: {
    flex: 1,
    backgroundColor: '#f8f7f1',
  },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: 20,
  },
  title: {
    marginTop: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderColor: '#a8b7ac',
    fontSize: 30,
    fontWeight: '700',
    color: '#172f28',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#bdc8be',
  },
  rowPressed: { backgroundColor: '#e1e9e2' },
  details: {
    flex: 1,
    gap: 4,
  },
  date: {
    fontSize: 14,
    color: '#4f655a',
    fontVariant: ['tabular-nums'],
  },
  name: {
    fontSize: 21,
    fontWeight: '600',
    color: '#172f28',
  },
  company: {
    fontSize: 16,
    color: '#364d41',
  },
  thumbnail: {
    width: 88,
    aspectRatio: 8 / 5,
    borderRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#bdc8be',
  },
  empty: {
    marginTop: 36,
    textAlign: 'center',
    fontSize: 16,
    color: '#4f655a',
  },
  footer: {
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#bdc8be',
  },
  registerButton: {
    minHeight: 48,
    minWidth: 136,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    borderRadius: 24,
    backgroundColor: '#205c4a',
  },
  registerPressed: {
    backgroundColor: '#174737',
  },
  registerLabel: {
    fontSize: 18,
    fontWeight: '600',
    color: '#ffffff',
  },
});
