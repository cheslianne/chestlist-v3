// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { TimeGrid, clampMove, dragMinutes } from '@/views/planner/TimeGrid';
import type { TimeBlock } from '@chestlist/domain/types';

const block = {
  id: 'b1',
  title: 'Study',
  startMinute: 9 * 60,
  endMinute: 10 * 60,
  isCompleted: false,
  color: '',
} as unknown as TimeBlock;

describe('planner block moves', () => {
  it('snaps a drag to 15-minute steps', () => {
    expect(dragMinutes(0)).toBe(0);
    expect(dragMinutes(1.1 * 14)).toBe(15);
    expect(dragMinutes(-1.1 * 31)).toBe(-30);
  });

  it('keeps a moved block inside the day and the same length', () => {
    expect(clampMove(30, 90, -60)).toEqual([0, 60]);
    expect(clampMove(23 * 60, 23 * 60 + 45, 60)).toEqual([23 * 60 + 15, 24 * 60]);
    expect(clampMove(540, 600, 15)).toEqual([555, 615]);
  });

  it('moves a block 15 minutes with the arrow keys', () => {
    const onMove = vi.fn();
    render(
      <TimeGrid
        blocks={[block]}
        googleEvents={[]}
        isToday={false}
        onEditBlock={() => {}}
        onMoveBlock={onMove}
      />
    );
    const btn = screen.getByRole('button', { name: /Edit Study/ });
    fireEvent.keyDown(btn, { key: 'ArrowDown' });
    expect(onMove).toHaveBeenCalledWith(block, 555, 615);
    fireEvent.keyDown(btn, { key: 'ArrowUp' });
    expect(onMove).toHaveBeenLastCalledWith(block, 525, 585);
  });

  it('still opens the editor on a plain click', () => {
    const onEdit = vi.fn();
    render(<TimeGrid blocks={[block]} googleEvents={[]} isToday={false} onEditBlock={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: /Edit Study/ }));
    expect(onEdit).toHaveBeenCalledWith(block);
  });
});
