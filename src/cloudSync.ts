import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { cardFields } from './cardOcr';
import { emptyCardInfo, isPendingName } from './cardInfo';
import { isCardIdList, isConversation } from './conversations';
import { saveSyncProgress, savedMediaUri, syncSource, type SavedRecord, type SyncPlan } from './records';
import { ApiError, bearer, moveServerCard, personIdOf, request, type PersonTarget, type Session } from './session';

export type SyncSelection = { guestIds: number[]; target?: PersonTarget; reselect?: boolean };
const running = new Set<string>();
const retention = 30 * 24 * 60 * 60 * 1000;

export function syncLabel(record: SavedRecord) {
  return record.sync?.complete ? '同期済み' : record.sync ? '送信失敗' : '端末に保存済み';
}

export function syncError(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 404: return '対象の名刺か会話が見つかりません。一覧を更新して確認してください。';
      case 409: return '処理中か、サーバーの内容が変わっています。しばらく待ってから再送してください。';
      case 413: return 'ファイルが大きすぎます。写真は10MB、録音は1本50MBまでです。';
      case 415: return 'このファイル形式には対応していません。';
      case 422: return '入力内容またはファイルをサーバーで確認できませんでした。';
    }
  }
  return error instanceof Error && !(error instanceof TypeError) ? error.message : '送信を確認できませんでした。';
}

function hasCard(record: SavedRecord) {
  return !!(record.serverCardId || record.photo || record.cardInfo?.name.trim() || record.cardInfo?.email.trim());
}

function checkGuests(record: SavedRecord, selection: SyncSelection) {
  if (!isCardIdList(selection.guestIds) ||
    (!selection.reselect && selection.guestIds.length !== (record.participantIds?.length ?? 0)) ||
    (record.serverCardId && selection.guestIds.includes(record.serverCardId))) {
    throw new Error('参加者の名刺を確認してください。');
  }
  if (!selection.guestIds.length && !hasCard(record) && !record.note?.trim() && !record.summary?.trim() && !record.audio.length) {
    throw new Error('会話を保存するには参加者を選択してください。');
  }
}

function planFor(record: SavedRecord, selection: SyncSelection): SyncPlan {
  checkGuests(record, selection);
  if (isPendingName(record.cardInfo?.name.trim() ?? '')) throw new Error('名刺の氏名を変更してください。');
  if (record.audio.length > 20) throw new Error('1件の会話で同期できる録音は20本までです。');
  const original = record.note?.trim() || record.summary?.trim() || record.audio.length || selection.guestIds.length;
  const ids = [...(original ? [0] : []), ...(record.conversations ?? []).map(item => item.id)];
  return {
    startedAt: Date.now(), complete: false, guestIds: selection.guestIds,
    cardKey: hasCard(record) && !record.serverCardId ? randomUUID() : undefined,
    target: record.serverCardId ? undefined : selection.target,
    photoKey: record.photo && !record.photoUploaded ? randomUUID() : undefined,
    meetings: ids.map(localId => ({ localId, key: randomUUID() })),
    audioKeys: record.audio.map(() => randomUUID()), uploaded: 0,
  };
}

function validId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

// 保存したキー・位置・宛先を変えず、確認済みの操作を飛ばす。送信結果が不明なら同じ操作を再送する。
export async function syncRecord(session: Session, id: string, selection: SyncSelection,
  progress: (label: string) => void, signal?: AbortSignal) {
  const lock = session.accountKey + '/' + id;
  if (running.has(lock)) throw new Error('この記録は送信中です。');
  running.add(lock);
  try {
    const record = await syncSource(session.accountKey, id);
    if (record.sync?.complete) return record;
    const media = (name: string) => new File(savedMediaUri(session.accountKey, record, name));
    if (record.photo && !record.photoUploaded && media(record.photo).size > 10 * 1024 * 1024) {
      throw new Error('写真は10MBまで送信できます。');
    }
    if (record.audio.some(clip => media(clip.file).size > 50 * 1024 * 1024)) {
      throw new Error('録音は1本50MBまで送信できます。');
    }
    const plan = record.sync ?? planFor(record, selection);
    if (!Number.isFinite(plan.startedAt) || Date.now() - plan.startedAt >= retention || plan.startedAt > Date.now() + 60000) {
      throw new Error('重複を防ぐため再送を停止しました。送信開始から30日以内か、端末の日付とサーバーの登録状況を確認してください。');
    }
    if (!isCardIdList(plan.guestIds) || plan.audioKeys.length !== record.audio.length ||
        !Number.isInteger(plan.uploaded) || plan.uploaded < 0 || plan.uploaded > record.audio.length) {
      throw new Error('送信履歴を確認できません。');
    }
    const save = () => saveSyncProgress(session.accountKey, record);
    if (record.sync && selection.reselect) {
      const task = plan.meetings.find(item => item.localId === 0);
      if (!plan.missingGuestId || !task || task.serverId || plan.uploaded ||
          selection.guestIds.includes(plan.missingGuestId)) {
        throw new Error('参加者の変更を確認できません。同期画面を開き直してください。');
      }
      checkGuests(record, selection);
      // 名刺の404で会話未作成と確定した操作だけを差し替える。ほかの送信履歴は維持する。
      plan.guestIds = selection.guestIds;
      plan.missingGuestId = undefined;
      task.key = randomUUID();
    } else if (plan.missingGuestId) {
      throw new Error('見つからない名刺があります。参加者を選び直してください。');
    }
    if (!record.sync || selection.reselect) {
      if (selection.reselect) record.participantIds = plan.guestIds.map(value => 'server-' + value);
      record.sync = plan;
      await save();
    }
    const headers = bearer(session.token);
    function post(path: string, key: string, data: FormData | object) {
      if (!key) throw new Error('送信キーが見つかりません。');
      const multipart = data instanceof FormData;
      return request(path, {
        method: 'POST', signal,
        headers: { ...headers, 'Idempotency-Key': key, ...(!multipart && { 'Content-Type': 'application/json' }) },
        body: multipart ? data : JSON.stringify(data),
      });
    }

    if (!record.serverCardId && plan.cardKey) {
      progress('名刺を送信中');
      const fields = cardFields(record.cardInfo ?? emptyCardInfo);
      const card = await post('/cards', plan.cardKey, {
        ...fields, name: fields.name || '氏名未登録', captured_at: record.capturedAt,
      });
      if (!validId(card?.id)) throw new Error('名刺の保存を確認できませんでした。');
      record.serverCardId = card.id;
      plan.createdPersonId = personIdOf(card);
      await save();
    }
    const cardId = record.serverCardId;
    if (cardId && plan.target) {
      progress('人物を確認中');
      const current = await request('/cards/' + cardId, { headers, signal });
      if (current.id !== cardId || !plan.createdPersonId) throw new Error('追加先の人物を確認できません。');
      if (current.person_id !== plan.target.personId) {
        if (current.person_id !== plan.createdPersonId) throw new ApiError(409);
        await moveServerCard(session, cardId, plan.createdPersonId, plan.target);
      }
      plan.target = undefined;
      await save();
    }
    if (cardId && record.photo && !record.photoUploaded && plan.photoKey) {
      progress('写真を送信中');
      // 旧版のOCR記録には送信済みフラグがない。他端末で差し替えた写真も上書きしない。
      const existing = !plan.cardKey && record.photoUploaded === undefined
        ? await request('/cards/' + cardId, { headers, signal }) : undefined;
      if (existing && existing.id !== cardId) throw new Error('名刺の保存先を確認できませんでした。');
      if (!existing?.image_url) {
        const form = new FormData();
        form.append('file', media(record.photo));
        const image = await post('/cards/' + cardId + '/image', plan.photoKey, form);
        if (image?.id !== cardId || !image.image_url) throw new Error('写真の保存を確認できませんでした。');
      }
      record.photoUploaded = true;
      await save();
    }
    for (const task of plan.meetings) {
      if (task.serverId) continue;
      progress('会話を送信中');
      const original = task.localId === 0;
      const extra = record.conversations?.find(row => row.id === task.localId);
      if (!original && !extra) throw new Error('会話が見つかりません。');
      const participants = [...(cardId ? [cardId] : []), ...(original ? plan.guestIds : [])];
      const count = original ? record.audio.length : 0;
      const saved = await post('/conversations', task.key, {
        participant_card_ids: participants, met_at: extra?.met_at ?? record.capturedAt,
        event_name: extra?.event_name ?? null, note: original ? record.note?.trim() || null : null,
        summary: (original ? record.summary : extra?.summary)?.trim() || null, recording_count: count,
      }).catch(async error => {
        // 同じ404でも、削除済み会話の再送や本人の名刺の消失では新しい会話を作らない。
        if (original && error instanceof ApiError && error.status === 404) {
          const detail = (error.data as { detail?: unknown } | undefined)?.detail;
          const missing = plan.guestIds.find(value => detail === '名刺が見つかりません (id=' + value + ')');
          if (missing && missing !== cardId) {
            plan.missingGuestId = missing;
            await save();
          }
        }
        throw error;
      });
      if (!isConversation(saved) || saved.recording_count !== count ||
          saved.participant_card_ids?.length !== participants.length ||
          !participants.every(value => saved.participant_card_ids?.includes(value))) {
        throw new Error('会話の保存先を確認できませんでした。');
      }
      task.serverId = saved.id;
      await save();
    }
    const meetingId = plan.meetings.find(task => task.localId === 0)?.serverId;
    while (plan.uploaded < record.audio.length) {
      if (!validId(meetingId)) throw new Error('録音の送信先がありません。');
      const position = plan.uploaded + 1;
      progress('録音を送信中　' + position + ' / ' + record.audio.length);
      const form = new FormData();
      form.append('position', String(position));
      form.append('file', media(record.audio[plan.uploaded].file));
      const path = '/conversations/' + meetingId + '/recordings';
      const saved = await post(path, plan.audioKeys[plan.uploaded], form);
      if (!validId(saved?.id) || saved.position !== position || saved.audio_url !== path + '/' + saved.id) {
        throw new Error('録音の保存を確認できませんでした。');
      }
      plan.uploaded = position;
      await save();
    }
    if (!cardId) record.conversationOnly = true;
    plan.complete = true;
    await save();
    return record;
  } finally {
    running.delete(lock);
  }
}
