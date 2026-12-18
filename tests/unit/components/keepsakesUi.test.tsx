import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NotesPinGate } from '@/components/NotesPinGate';
import { VinylRecord } from '@/components/ui/Vinyl';
import { FlipBook } from '@/views/keepsakes/FlipBook';
import { DiaryShelf } from '@/views/keepsakes/DiaryShelf';
import { MemoryFrame } from '@/views/keepsakes/MemoryFrame';

const noop = () => {};

describe('Keepsakes tactile pieces (ADR-058)', () => {
  it('PIN gate has no text field, so phones never open their own keyboard', () => {
    const html = renderToStaticMarkup(<NotesPinGate onUnlock={noop} onBackToDashboard={noop} />);
    expect(html).not.toContain('<input');
    expect(html).toContain('aria-label="PIN keypad"');
    expect(html).toContain('aria-label="Delete last digit"');
    expect(html).toContain('0 of 4 digits entered');
  });

  it('flip book lists its pages and starts on page 1', () => {
    const html = renderToStaticMarkup(
      <FlipBook
        title="December 2026"
        pages={[
          { key: 'a', label: 'Dec 16', content: <p>first</p> },
          { key: 'b', label: 'Dec 18', starred: true, content: <p>second</p> },
        ]}
      />
    );
    expect(html).toContain('aria-roledescription="photo book"');
    expect(html).toContain('Page 1 of 2');
    expect(html).toContain('first');
    expect(html).not.toContain('second');
    expect(html).toContain('Dec 18');
  });

  it('vinyl is decorative only', () => {
    const html = renderToStaticMarkup(<VinylRecord playing={false} />);
    expect(html.startsWith('<div class="relative shrink-0"')).toBe(true);
    expect(html).toContain('aria-hidden="true"');
  });

  it('diary shelf shows twelve labelled books with entry counts', () => {
    const html = renderToStaticMarkup(
      <DiaryShelf
        entries={[]}
        year={2026}
        years={[2026]}
        onYearChange={noop}
        onOpenMonth={noop}
        currentMonthKey="2026-12"
      />
    );
    expect(html.match(/class="sk-spine /g)).toHaveLength(12);
    expect(html).toContain('aria-label="December 2026, 0 entries"');
  });

  it('memory frame draws the frame that was picked', () => {
    const base = { src: '/p.webp', alt: 'x', size: 'lg' as const, dateLabel: 'Dec 18' };
    expect(renderToStaticMarkup(<MemoryFrame {...base} frameStyle="postage_stamp" />)).toContain('sk-stamp');
    expect(renderToStaticMarkup(<MemoryFrame {...base} frameStyle="instant_print" />)).toContain('sk-polaroid');
    const clean = renderToStaticMarkup(<MemoryFrame {...base} frameStyle="clean_minimal" />);
    expect(clean).not.toMatch(/sk-stamp|sk-polaroid/);
    expect(clean).toContain('data-frame="clean_minimal"');
  });
});
