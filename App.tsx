import { useEffect, useState } from 'react';
import { FlatList, Image, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { RegistrationScreen } from './src/RegistrationScreen';
import { CardDetailScreen } from './src/CardDetailScreen';
import { sampleCards, type ContactCard } from './src/sampleCards';
import { searchCards } from './src/cardSearch';
import { loadRecords, recordFileUri, type SavedRecord } from './src/records';

function savedCard(record: SavedRecord): ContactCard {
  return {
    id: record.id, name: '氏名未登録', company: null, lastMetOn: record.lastMetOn,
    thumbnail: record.photo ? { uri: recordFileUri(record.id, record.photo) } : undefined,
    note: record.note,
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
  const [query, setQuery] = useState('');
  const [registrationOpen, setRegistrationOpen] = useState(false);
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
  const cardsByLastMeeting = [...records.map(savedCard), ...sampleCards]
    .sort((a, b) => b.lastMetOn.localeCompare(a.lastMetOn));
  const closeRegistration = (record?: SavedRecord) => {
    if (record) {
      setRecords(current => [record, ...current.filter(item => item.id !== record.id)]);
      setNotice('保存しました');
    }
    setRegistrationOpen(false);
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.page}>
          <Text accessibilityRole="header" style={styles.title}>名刺一覧</Text>
          <TextInput
            accessibilityLabel="氏名・会社名で検索"
            placeholder="氏名・会社名で検索"
            placeholderTextColor="#4f655a"
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            style={styles.search}
          />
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
            data={searchCards(cardsByLastMeeting, query)}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(card) => String(card.id)}
            renderItem={({ item }) => <CardRow card={item} onPress={() => setSelectedCard(item)} />}
            ListEmptyComponent={loading ? undefined : (
              <Text accessibilityLiveRegion="polite" style={styles.empty}>
                {cardsByLastMeeting.length ? '一致する名刺がありません' : '登録された名刺はまだありません'}
              </Text>
            )}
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
      {registrationOpen && <RegistrationScreen onDone={closeRegistration} />}
      {selectedCard && (
        <CardDetailScreen key={selectedCard.id} card={selectedCard} onBack={() => setSelectedCard(null)} />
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
  search: {
    minHeight: 48, marginVertical: 12, paddingHorizontal: 14,
    borderWidth: 1, borderColor: '#85988a', borderRadius: 8,
    backgroundColor: '#ffffff', color: '#172f28', fontSize: 16,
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
