// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Book } from '@chestlist/domain/pursuits';
import { AddBookForm } from '@/views/library/AddBookForm';

const { searchBooks } = vi.hoisted(() => ({ searchBooks: vi.fn() }));
vi.mock('@/services/pursuits', async (original) => ({ ...(await original<object>()), searchBooks }));

const dune = { key: '/works/OL1W', title: 'Dune', author: 'Frank Herbert', year: 1965, totalPages: 604, coverId: 7, hardcoverId: 3, coverUrl: null, genres: ['sci_fi'] };
const show = (onAdd = vi.fn(async () => true), books: Book[] = []) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AddBookForm books={books} onAdd={onAdd} />
    </QueryClientProvider>
  );
  return { onAdd, title: screen.getByRole<HTMLInputElement>('combobox', { name: 'Title' }) };
};
afterEach(() => {
  cleanup();
  searchBooks.mockReset();
});

describe('Add a book (ADR-065)', () => {
  it('fills everything in from a picked result, by keyboard', async () => {
    searchBooks.mockResolvedValue([dune]);
    const { onAdd, title } = show();
    fireEvent.change(title, { target: { value: 'dun' } });
    await screen.findByRole('option', { name: /Dune/ });
    fireEvent.keyDown(title, { key: 'ArrowDown' });
    fireEvent.keyDown(title, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Add book' }));
    expect(onAdd).toHaveBeenCalledWith({
      title: 'Dune', author: 'Frank Herbert', totalPages: 604, status: 'reading', genres: ['sci_fi'], coverId: 7, workKey: '/works/OL1W', hardcoverId: 3, coverUrl: null,
    });
    await waitFor(() => expect(title.value).toBe(''));
  });

  it('still adds by hand when the search is down, and keeps the text if saving fails', async () => {
    searchBooks.mockRejectedValue(new Error('Book search is not available right now. You can still type the book in.'));
    const { onAdd, title } = show(vi.fn(async () => false));
    fireEvent.change(title, { target: { value: 'My Wattpad find' } });
    await screen.findByText(/You can still type the book in/);
    fireEvent.click(screen.getByRole('button', { name: 'Add book' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add book' })).toHaveProperty('disabled', false));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(title.value).toBe('My Wattpad find');
  });

  it('says when the book is already on a shelf', async () => {
    searchBooks.mockResolvedValue([dune]);
    const { title } = show(undefined, [{ title: 'Dune', author: 'Frank Herbert', status: 'want' } as Book]);
    fireEvent.change(title, { target: { value: 'dune' } });
    fireEvent.click(await screen.findByRole('option', { name: /On your Want to read shelf/ }));
    expect(screen.getByText('This is already on your Want to read shelf.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add it again' })).toBeTruthy();
  });
});
