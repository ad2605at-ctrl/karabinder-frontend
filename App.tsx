import { useState } from 'react';
import { FlatList, Image, Modal, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { RegistrationScreen } from './src/RegistrationScreen';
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
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const closeRegistration = () => setRegistrationOpen(false);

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
          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setRegistrationOpen(true)}
              style={({ pressed }) => [styles.registerButton, pressed && styles.registerPressed]}
            >
              <Text style={styles.registerLabel}>＋ 登録</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
      <Modal
        visible={registrationOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={closeRegistration}
      >
        <SafeAreaProvider>
          <RegistrationScreen onDone={closeRegistration} />
        </SafeAreaProvider>
      </Modal>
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
