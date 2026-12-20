import type { ImageSourcePropType } from 'react-native';
import type { Conversation } from './conversations';
import type { AudioClip, SavedRecord } from './records';

export type ContactCard = {
  id: number | string;
  name: string;
  company: string | null;
  // A calendar day in YYYY-MM-DD format, independent of when the card was photographed.
  lastMetOn: string;
  dateLabel?: string;
  thumbnail?: ImageSourcePropType;
  summary?: string | null;
  note?: string;
  isDraft?: boolean;
  history?: ContactCard[];
  record?: SavedRecord;
  shared?: boolean;
  ownerId?: string;
  participantIds?: string[];
  personId?: string;
  serverPersonId?: number;
  capturedAt?: string;
  audioClips?: AudioClip[];
  email?: string | null;
  phone?: string | null;
  jobTitle?: string;
  department?: string | null;
  industry?: string;
  tags?: string[];
  serverCardId?: number;
  localRecordId?: string;
  conversations?: Conversation[];
  lastConversationAt?: string;
  isSample?: boolean;
};

export const sampleCards: readonly ContactCard[] = [
  {
    id: 1,
    name: '岸 結衣',
    company: '水辺商会',
    lastMetOn: '2026-11-25',
    thumbnail: require('../assets/cards/mizube.png'),
    isSample: true,
    summary: '受発注情報を紙と表計算に二重入力している。入力作業を減らす方法について、次回の打ち合わせで現状を詳しく聞く。',
    email: 'kishi@example.com',
  },
  {
    id: 2,
    name: '青井 葵',
    company: '青葉製作所',
    lastMetOn: '2026-11-28',
    thumbnail: require('../assets/cards/aoba.png'),
    isSample: true,
    summary: '製造現場の日報を紙で集めており、集計に時間がかかっている。スマホで入力できる仕組みに関心があり、後日資料を共有する。',
    email: 'aoi@example.com',
    phone: '000-0000-0000',
  },
  {
    id: 3,
    name: '森 直人',
    company: '灯台デザイン',
    lastMetOn: '2026-11-26',
    isSample: true,
  },
];
