import * as React from 'react';
import { cn } from '../../lib/cn';

/**
 * Real 3D icons from Microsoft Fluent Emoji 3D (MIT, see /icons3d/LICENSE.txt), self-hosted
 * as 160px WebP. Used for big friendly spots: tiles, the phone dock, empty states (ADR-050).
 * Small category chips use ClayIcon instead, which follows the theme colours.
 */
export type Icon3DName =
  | 'alarm-clock'
  | 'bell'
  | 'bento-box'
  | 'books'
  | 'bubbles'
  | 'bus'
  | 'check-mark-button'
  | 'cherry-blossom'
  | 'clipboard'
  | 'coin'
  | 'credit-card'
  | 'crescent-moon'
  | 'droplet'
  | 'fire'
  | 'framed-picture'
  | 'glowing-star'
  | 'graduation-cap'
  | 'herb'
  | 'high-voltage'
  | 'hot-beverage'
  | 'house'
  | 'locked'
  | 'love-letter'
  | 'memo'
  | 'money-bag'
  | 'notebook-with-decorative-cover'
  | 'purse'
  | 'pushpin'
  | 'receipt'
  | 'running-shoe'
  | 'seedling'
  | 'shopping-cart'
  | 'smiling-face-with-smiling-eyes'
  | 'sparkles'
  | 'spiral-calendar'
  | 'sports-medal'
  | 'steaming-bowl'
  | 'sun'
  | 'teacup-without-handle'
  | 'trophy'
  | 'wrapped-gift';

export interface Icon3DProps {
  name: Icon3DName;
  size?: number;
  /** When set, the image is announced; otherwise it is decorative. */
  label?: string;
  className?: string;
}

export const Icon3D: React.FC<Icon3DProps> = ({ name, size = 40, label, className }) => (
  <img
    src={`/icons3d/${name}.webp`}
    width={size}
    height={size}
    alt={label ?? ''}
    aria-hidden={label ? undefined : true}
    loading="lazy"
    decoding="async"
    draggable={false}
    className={cn(
      'shrink-0 select-none object-contain drop-shadow-[0_3px_3px_var(--c-shadow)]',
      className
    )}
  />
);
