import type { ImageSourcePropType } from 'react-native';

export type ContactCard = {
  id: number | string;
  name: string;
  company: string | null;
  // A calendar day in YYYY-MM-DD format, independent of when the card was photographed.
  lastMetOn: string;
  thumbnail?: ImageSourcePropType;
};

export const sampleCards: readonly ContactCard[] = [
  {
    id: 1,
    name: '岸 結衣',
    company: '水辺商会',
    lastMetOn: '2026-11-25',
    thumbnail: require('../assets/cards/mizube.png'),
  },
  {
    id: 2,
    name: '青井 葵',
    company: '青葉製作所',
    lastMetOn: '2026-11-28',
    thumbnail: require('../assets/cards/aoba.png'),
  },
  {
    id: 3,
    name: '森 直人',
    company: '灯台デザイン',
    lastMetOn: '2026-11-26',
  },
];
