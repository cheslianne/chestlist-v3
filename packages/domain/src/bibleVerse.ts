/**
 * Pure daily Bible Verse of the Day selector (World English Bible — Public Domain).
 * Deterministic per YYYY-MM-DD calendar date with zero I/O so it always loads instantly offline & online.
 */

export interface DailyBibleVerse {
  reference: string;
  text: string;
  theme: string;
}

export const DAILY_BIBLE_VERSES: readonly DailyBibleVerse[] = [
  {
    reference: 'Proverbs 3:5–6',
    text: 'Trust in Yahweh with all your heart, and don’t lean on your own understanding. In all your ways acknowledge him, and he will make your paths straight.',
    theme: 'Trust & Guidance',
  },
  {
    reference: 'Philippians 4:6–7',
    text: 'In nothing be anxious, but in everything, by prayer and petition with thanksgiving, let your requests be made known to God. And the peace of God, which surpasses all understanding, will guard your hearts and your thoughts in Christ Jesus.',
    theme: 'Peace',
  },
  {
    reference: 'Jeremiah 29:11',
    text: 'For I know the thoughts that I think toward you, says Yahweh, thoughts of peace, and not of evil, to give you hope and a future.',
    theme: 'Hope',
  },
  {
    reference: 'Psalm 46:10',
    text: 'Be still, and know that I am God.',
    theme: 'Stillness',
  },
  {
    reference: 'Isaiah 41:10',
    text: 'Don’t you be afraid, for I am with you. Don’t be dismayed, for I am your God. I will strengthen you. Yes, I will help you.',
    theme: 'Strength',
  },
  {
    reference: 'Matthew 11:28',
    text: 'Come to me, all you who labor and are heavily burdened, and I will give you rest.',
    theme: 'Rest',
  },
  {
    reference: 'Psalm 118:24',
    text: 'This is the day that Yahweh has made. We will rejoice and be glad in it!',
    theme: 'Gratitude',
  },
  {
    reference: 'Joshua 1:9',
    text: 'Be strong and courageous. Don’t be afraid. Don’t be dismayed, for Yahweh your God is with you wherever you go.',
    theme: 'Courage',
  },
  {
    reference: 'Lamentations 3:22–23',
    text: 'It is because of Yahweh’s loving kindnesses that we are not consumed, because his mercies don’t fail. They are new every morning. Great is your faithfulness.',
    theme: 'New Mornings',
  },
  {
    reference: 'Philippians 4:13',
    text: 'I can do all things through Christ, who strengthens me.',
    theme: 'Perseverance',
  },
  {
    reference: 'Romans 8:28',
    text: 'We know that all things work together for good for those who love God, for those who are called according to his purpose.',
    theme: 'Purpose',
  },
  {
    reference: 'Psalm 23:1–3',
    text: 'Yahweh is my shepherd; I shall lack nothing. He makes me lie down in green pastures. He leads me beside still waters. He restores my soul.',
    theme: 'Restoration',
  },
  {
    reference: 'Proverbs 16:3',
    text: 'Commit your deeds to Yahweh, and your plans shall succeed.',
    theme: 'Daily Work',
  },
  {
    reference: 'Isaiah 40:31',
    text: 'But those who wait for Yahweh will renew their strength. They will mount up with wings like eagles. They will run, and not be weary. They will walk, and not faint.',
    theme: 'Renewal',
  },
  {
    reference: '1 Peter 5:7',
    text: 'Casting all your worries on him, because he cares for you.',
    theme: 'Comfort',
  },
  {
    reference: 'Psalm 37:4',
    text: 'Also delight yourself in Yahweh, and he will give you the desires of your heart.',
    theme: 'Joy',
  },
  {
    reference: 'Ecclesiastes 3:11',
    text: 'He has made everything beautiful in its time.',
    theme: 'Timing',
  },
  {
    reference: '2 Timothy 1:7',
    text: 'For God didn’t give us a spirit of fear, but of power, love, and self-control.',
    theme: 'Clarity',
  },
  {
    reference: 'Psalm 121:1–2',
    text: 'I will lift up my eyes to the hills. Where does my help come from? My help comes from Yahweh, who made heaven and earth.',
    theme: 'Help',
  },
  {
    reference: 'Colossians 3:23',
    text: 'Whatever you do, work heartily, as for the Lord, and not for men.',
    theme: 'Excellence',
  },
  {
    reference: 'Matthew 6:34',
    text: 'Therefore don’t be anxious for tomorrow, for tomorrow will be anxious for itself. Each day’s own evil is sufficient.',
    theme: 'One Day at a Time',
  },
  {
    reference: 'Psalm 27:1',
    text: 'Yahweh is my light and my salvation. Whom shall I fear? Yahweh is the strength of my life. Of whom shall I be afraid?',
    theme: 'Confidence',
  },
  {
    reference: '1 Thessalonians 5:16–18',
    text: 'Always rejoice. Pray without ceasing. In everything give thanks, for this is the will of God in Christ Jesus toward you.',
    theme: 'Thankfulness',
  },
  {
    reference: 'Proverbs 4:23',
    text: 'Keep your heart with all diligence, for out of it is the wellspring of life.',
    theme: 'Heart Care',
  },
  {
    reference: 'Isaiah 26:3',
    text: 'You will keep whoever’s mind is steadfast in perfect peace, because he trusts in you.',
    theme: 'Calm Mind',
  },
  {
    reference: 'Psalm 34:8',
    text: 'Oh taste and see that Yahweh is good. Blessed is the man who takes refuge in him.',
    theme: 'Goodness',
  },
  {
    reference: 'James 1:5',
    text: 'But if any of you lacks wisdom, let him ask of God, who gives to all liberally and without reproach, and it will be given to him.',
    theme: 'Wisdom',
  },
  {
    reference: 'Galatians 6:9',
    text: 'Let’s not be weary in doing good, for we will reap in due season if we don’t give up.',
    theme: 'Steadiness',
  },
  {
    reference: 'Psalm 139:14',
    text: 'I will give thanks to you, for I am fearfully and wonderfully made. Your works are wonderful. My soul knows that very well.',
    theme: 'Worth',
  },
  {
    reference: 'John 14:27',
    text: 'Peace I leave with you. My peace I give to you; not as the world gives, I give to you. Don’t let your heart be troubled, neither let it be fearful.',
    theme: 'Deep Peace',
  },
  {
    reference: 'Romans 15:13',
    text: 'Now may the God of hope fill you with all joy and peace in believing, that you may abound in hope, in the power of the Holy Spirit.',
    theme: 'Abounding Hope',
  },
  {
    reference: 'Psalm 90:17',
    text: 'Let the favor of the Lord our God be on us. Establish the work of our hands for us. Yes, establish the work of our hands.',
    theme: 'Blessing',
  },
];

/** Steps through the list in a fixed shuffled order; 7 shares no factor with the list length. */
const VERSE_STEP = 7;

/**
 * Returns a deterministic Bible Verse of the Day for any `YYYY-MM-DD` date, plus an optional
 * `offset` when the user taps "Next verse". Consecutive days walk through every verse before
 * any repeats (the old date-string hash only reached about a third of the list).
 */
export function getBibleVerseForDate(dateStr: string, offset = 0): DailyBibleVerse {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayNumber = Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
  const len = DAILY_BIBLE_VERSES.length;
  const step = gcd(VERSE_STEP, len) === 1 ? VERSE_STEP : 1;
  const idx = ((((dayNumber + offset) * step) % len) + len) % len;
  return DAILY_BIBLE_VERSES[idx];
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}
