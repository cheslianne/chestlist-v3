import { describe, expect, it, vi } from 'vitest';
import {
  GoogleCalendarAuthError,
  fetchGoogleCalendarSnapshot,
  type GoogleCalendarApiClient,
} from '../../apps/api/src/services/googleCalendarApi';
import { getManilaDateString } from '@chestlist/domain/dates';

const today = getManilaDateString();
const credentials = { clientId: 'id', clientSecret: 'secret' };

/** 10 calendars; later calendars answer first, so a naive merge would come out reversed. */
function slowGoogle(onListEvents?: (calendarId: string) => void) {
  let running = 0;
  let peak = 0;
  const ids = Array.from({ length: 10 }, (_, i) => `cal-${i}`);
  const client = {
    refreshAccessToken: vi.fn(async () => 'access'),
    listCalendars: vi.fn(async () => ({
      items: ids.map((id, i) => ({ id, summary: id, primary: i === 0, backgroundColor: '#ccc' })),
    })),
    listEvents: vi.fn(async (_token: string, calendarId: string) => {
      onListEvents?.(calendarId);
      running += 1;
      peak = Math.max(peak, running);
      const index = Number(calendarId.split('-')[1]);
      await new Promise((r) => setTimeout(r, 40 - index * 3));
      running -= 1;
      return {
        items: [
          {
            id: `e-${calendarId}`,
            summary: `Event from ${calendarId}`,
            start: { dateTime: `${today}T0${index % 10}:00:00+08:00` },
            end: { dateTime: `${today}T0${index % 10}:30:00+08:00` },
          },
        ],
      };
    }),
  } as unknown as GoogleCalendarApiClient;
  return { client, ids, peak: () => peak };
}

describe('fetchGoogleCalendarSnapshot reads calendars in parallel', () => {
  it('runs at most 6 calendars at once and keeps calendar order', async () => {
    const { client, ids, peak } = slowGoogle();
    const snapshot = await fetchGoogleCalendarSnapshot({
      client,
      credentials,
      refreshToken: 'r',
      today,
    });

    expect(peak()).toBeGreaterThan(1);
    expect(peak()).toBeLessThanOrEqual(6);
    expect(snapshot.calendars.map((c) => c.name)).toEqual(ids);
    expect(snapshot.calendarName).toBe('cal-0');
    expect(snapshot.events).toHaveLength(10);
  });

  it('still stops on a sign-out error from any calendar', async () => {
    const { client } = slowGoogle((id) => {
      if (id === 'cal-7') throw new GoogleCalendarAuthError();
    });
    await expect(
      fetchGoogleCalendarSnapshot({ client, credentials, refreshToken: 'r', today })
    ).rejects.toBeInstanceOf(GoogleCalendarAuthError);
  });
});
