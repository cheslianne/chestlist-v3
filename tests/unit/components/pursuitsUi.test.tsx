import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LibraryView } from '@/views/library/LibraryView';
import { LearningView } from '@/views/learning/LearningView';
import { BucketListView } from '@/views/bucket-list/BucketListView';

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

describe('Library, Learning and Bucket list pages render (ADR-064)', () => {
  it('Library shows its title, the year tiles and the add form', () => {
    const html = wrap(<LibraryView />);
    expect(html).toContain('<h1');
    expect(html).toContain('Library');
    expect(html).toContain('Pages this year');
    expect(html).toContain('aria-label="Add a book"');
  });

  it('Learning shows its title and the cards or table switch', () => {
    const html = wrap(<LearningView />);
    expect(html).toContain('Learning');
    expect(html).toContain('aria-label="Show courses as"');
    expect(html).toContain('Add a course');
  });

  it('Bucket list shows its title, the add form and the category filter', () => {
    const html = wrap(<BucketListView savingsGoals={[]} />);
    expect(html).toContain('Bucket list');
    expect(html).toContain('aria-label="Add to your bucket list"');
    expect(html).toContain('aria-label="Show category"');
  });
});
