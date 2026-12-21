import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Path, Svg } from 'react-native-svg';

export const colors = {
  hero: '#104e40', green: '#105944', ink: '#142f28', dim: '#536b62',
  line: '#dfe8e3', mint: '#e7f3ed', paper: '#f4f7f5',
};

const paths = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  filter: 'M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M18 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 1 1 16 0',
  draft: 'M20 13v6q0 2-2 2H5q-2 0-2-2V6q0-2 2-2h7M9 15l1-4L19 2l3 3-9 9z',
  inbox: 'M2 13l4-9h12l4 9h-7l-2 3h-2l-2-3H2v5q0 2 2 2h16q2 0 2-2v-5',
  sync: 'M4 10a8 8 0 0 1 14-3l2 2m0-5v5h-5M20 14a8 8 0 0 1-14 3l-2-2m0 5v-5h5',
  sort: 'M4 6h13M4 12h9M4 18h5m9-8v10m-3-3 3 3 3-3',
  card: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2zM10 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0M5 16q3-5 6 0M14 10h5m-5 4h3',
  check: 'M20 12v6q0 2-2 2H6q-2 0-2-2V6q0-2 2-2h9M9 11l3 3 9-9',
  plus: 'M12 4v16M4 12h16',
  team: 'M12 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M2 20v-1a6.5 5 0 0 1 13 0v1M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5Q22 16 22 20',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  date: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2zM3 10h18M8 3v4m8-4v4',
  next: 'M9 5l7 7-7 7',
  back: 'M15 5l-7 7 7 7',
  camera: 'M4 7h3l2-3h6l2 3h3q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0m-7 7v3',
  scan: 'M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4m4-6h10M7 14h7',
  export: 'M12 15V3m-4 4 4-4 4 4M4 13v6q0 2 2 2h12q2 0 2-2v-6',
  close: 'M6 6l12 12M6 18 18 6',
};

export function Icon({ name, size = 20, color = colors.green }: {
  name: keyof typeof paths; size?: number; color?: string;
}) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
    <Path d={paths[name]} fill="none" stroke={color} strokeWidth={name === 'more' ? 3.6 : 1.8}
      strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}

export function CardOutlines() {
  return <>
    <View pointerEvents="none" style={styles.outline} />
    <View pointerEvents="none" style={[styles.outline, { top: -38, right: -40 }]} />
  </>;
}

export function ScreenTabs<T extends string>({ tabs, value, select, disabled, segmented }: {
  tabs: readonly (readonly [T, string])[]; value: T; select: (id: T) => void;
  disabled: boolean; segmented?: boolean;
}) {
  return <View accessibilityRole="tablist" style={[styles.tabs, segmented && styles.segmented]}>
    {tabs.map(([id, label]) => {
      const active = value === id;
      return <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: active, disabled }}
        disabled={disabled} onPress={() => { if (!active) select(id); }}
        style={[styles.tab, active && (segmented ? styles.filled : styles.underline)]}>
        <Text style={[styles.label, active && { color: segmented ? '#fff' : colors.green }]}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  outline: { position: 'absolute', top: -55, right: -29, width: 172, height: 112, transform: [{ rotate: '-29deg' }],
    borderRadius: 16, borderColor: '#ffffff1c', borderWidth: 1 },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderColor: colors.line },
  segmented: { padding: 4, borderRadius: 14, backgroundColor: '#e5ece8', borderBottomWidth: 0, marginVertical: 12 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 6 },
  label: { fontSize: 14, fontWeight: '600', color: colors.dim, textAlign: 'center' },
  filled: { backgroundColor: colors.green, borderRadius: 10 },
  underline: { borderBottomWidth: 3, borderColor: colors.green, paddingBottom: 3 },
});
