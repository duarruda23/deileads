// Chaves de tradução dos status de disparo/destinatário. As cores e o "pulse" continuam
// vindo de src/lib/broadcast-status.ts; aqui só o rótulo exibido, traduzido no render.
import type { DictKey } from '@/lib/i18n/dictionaries';

const BROADCAST_STATUS_KEYS: Record<string, DictKey> = {
  draft: 'broadcasts.status.draft',
  scheduled: 'broadcasts.status.scheduled',
  sending: 'broadcasts.status.sending',
  sent: 'broadcasts.status.sent',
  failed: 'broadcasts.status.failed',
};

const RECIPIENT_STATUS_KEYS: Record<string, DictKey> = {
  pending: 'broadcasts.recipientStatus.pending',
  sent: 'broadcasts.recipientStatus.sent',
  delivered: 'broadcasts.recipientStatus.delivered',
  read: 'broadcasts.recipientStatus.read',
  replied: 'broadcasts.recipientStatus.replied',
  failed: 'broadcasts.recipientStatus.failed',
};

/** Mesmo fallback de getBroadcastStatus: status desconhecido vira "draft". */
export function broadcastStatusKey(status: string): DictKey {
  return BROADCAST_STATUS_KEYS[status] ?? BROADCAST_STATUS_KEYS.draft;
}

/** Mesmo fallback de getRecipientStatus: status desconhecido vira "pending". */
export function recipientStatusKey(status: string): DictKey {
  return RECIPIENT_STATUS_KEYS[status] ?? RECIPIENT_STATUS_KEYS.pending;
}
