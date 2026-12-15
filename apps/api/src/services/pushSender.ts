/**
 * Web push (ADR-039). The VAPID keys are created on first use and kept AES-256-GCM
 * encrypted in app_secrets, so no notification secret lives in env vars or chat.
 */

import webpush from 'web-push';

import type { ServerConfig } from '../config.ts';
import { decryptText, encryptText } from './crypto.ts';
import type { PushSubscriptionJson, ReminderStore } from './reminderStore.ts';

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export type PushResult = 'ok' | 'gone' | 'error';

export interface PushSender {
  publicKey(): Promise<string>;
  send(sub: PushSubscriptionJson, payload: PushPayload): Promise<PushResult>;
}

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

export function createWebPushSender(store: ReminderStore, config: ServerConfig): PushSender {
  let cached: Promise<VapidKeys> | null = null;
  const keys = () => {
    cached ??= (async () => {
      const stored = await store.getSecret('vapid_keys');
      const raw =
        stored ??
        (await store.putSecretIfMissing(
          'vapid_keys',
          encryptText(JSON.stringify(webpush.generateVAPIDKeys()), config.diaryEncryptionKey)
        ));
      return JSON.parse(decryptText(raw, config.diaryEncryptionKey)) as VapidKeys;
    })().catch((err) => {
      cached = null;
      throw err;
    });
    return cached;
  };
  const subject = /^https:\/\//.test(config.appUrl)
    ? config.appUrl
    : 'https://chestlist.onrender.com';

  return {
    async publicKey() {
      return (await keys()).publicKey;
    },
    async send(sub, payload) {
      const k = await keys();
      try {
        await webpush.sendNotification(sub, JSON.stringify(payload), {
          vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey },
          TTL: 60 * 60, // a reminder older than an hour is no longer useful
          urgency: 'normal',
        });
        return 'ok';
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        return status === 404 || status === 410 ? 'gone' : 'error';
      }
    },
  };
}
