import { FlatList, Image, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { sampleCards, type ContactCard } from './src/sampleCards';

const cardsByLastMeeting = [...sampleCards].sort((a, b) => b.lastMetOn.localeCompare(a.lastMetOn));

function CardRow({ card }: { card: ContactCard }) {
  const day = card.lastMetOn.replace(/-/g, '/');
  const company = card.company ?? '会社名未登録';
  return (
    <View
      accessible
      accessibilityLabel={`${card.name}、${company}、最後に会った日 ${day}`}
      style={styles.row}
    >
      <View style={styles.details}>
        <Text style={styles.date}>{day}</Text>
        <Text style={styles.name}>{card.name}</Text>
        <Text style={styles.company}>{company}</Text>
      </View>
      {card.thumbnail && (
        <Image accessible={false} source={card.thumbnail} resizeMode="contain" style={styles.thumbnail} />
      )}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.page}>
          <Text accessibilityRole="header" style={styles.title}>名刺一覧</Text>
          <FlatList
            data={cardsByLastMeeting}
            keyExtractor={(card) => String(card.id)}
            renderItem={({ item }) => <CardRow card={item} />}
            ListEmptyComponent={<Text style={styles.empty}>登録された名刺はまだありません</Text>}
          />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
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
});
