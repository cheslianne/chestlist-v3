/**
 * Daily affirmations (ADR-045). First-person, present-tense manifestation lines in Ches's
 * style ("I am blessed today. I always get what I want."). One per date, the same all day,
 * stepping through the whole list before any repeat. Zero I/O.
 */

export type AffirmationTheme =
  'blessed' | 'abundance' | 'money' | 'study' | 'body' | 'selfLove' | 'faith' | 'calm' | 'people';

export interface DailyAffirmation {
  text: string;
  theme: AffirmationTheme;
}

const list = (theme: AffirmationTheme, lines: string[]): DailyAffirmation[] =>
  lines.map((text) => ({ text, theme }));

export const DAILY_AFFIRMATIONS: readonly DailyAffirmation[] = [
  ...list('blessed', [
    'I am blessed today, and I always get what I want.',
    'I am grateful for today, and today is grateful for me.',
    'Good things find me easily, and I welcome them.',
    'I am lucky, I am loved, and I am right on time.',
    'My life is full of small miracles, and I notice every one.',
    'Blessings come to me in ways I never expected.',
    'I wake up to a day that is already working in my favor.',
    'Everything I need is already on its way to me.',
    'I am exactly where I am meant to be today.',
    'Today I count my blessings before I count my worries.',
    'The universe keeps saying yes to me.',
    'I attract kindness, help and good timing.',
    'I am a magnet for good news.',
    'Today is a gift, and I open it with joy.',
  ]),
  ...list('abundance', [
    'I always get what I want when I stay calm and trust my steps.',
    'What is meant for me can never miss me.',
    'Doors open for me without force.',
    'I receive good things without guilt.',
    'I deserve every good thing that is coming to me.',
    'My dreams are not too big; my timing is perfect.',
    'Opportunities find me because I am ready for them.',
    'I say yes to growth, and growth says yes to me.',
    'Everything I touch today turns out well.',
    'I am becoming the woman I prayed to be.',
    'I live in overflow, not in lack.',
    'The life I want is already being built, one day at a time.',
    'I am allowed to want more, and I am allowed to have it.',
  ]),
  ...list('money', [
    'Money flows to me easily and stays with me wisely.',
    'I spend with intention and save with joy.',
    'I am good with money, and money is good to me.',
    'Every peso I save is a gift to my future self.',
    'I pay my debts with ease, and I am becoming debt-free.',
    'My emergency fund grows steadily, and I feel safe.',
    'I always have enough, and enough keeps growing.',
    'I make smart money choices without stress.',
    'Abundance is normal for me.',
    'I am building wealth, slowly and surely.',
    'I can say no to cravings and yes to my goals.',
    'My budget is a plan for my freedom, not a cage.',
    'Unexpected money finds its way to me.',
  ]),
  ...list('study', [
    'I learn quickly and remember what matters.',
    'I am graduating on time, and I am proud of my journey.',
    'I finish what I start, one task at a time.',
    'My mind is clear, focused and ready to learn.',
    'I am capable of hard things, and I do them well.',
    'My work is valuable, and people notice it.',
    'I am prepared, and preparation makes me calm.',
    'Every assignment I finish brings me closer to my dream.',
    'I am a fast learner and a deep thinker.',
    'Success follows my effort, and my effort is enough.',
    'My future career is bright and already waiting for me.',
    'I show up for my goals even on slow days.',
    'I trust my skills, and my skills keep growing.',
  ]),
  ...list('body', [
    'My body is healthy, strong and full of energy.',
    'I drink my water and thank my body for carrying me.',
    'I rest without guilt, and I wake up renewed.',
    'I move my body because I love it, not because I hate it.',
    'Every healthy choice I make today counts.',
    'My sleep is deep, and my mornings are gentle.',
    'I feed my body with care and kindness.',
    'I am getting healthier every single day.',
    'My energy is mine to protect.',
    'I listen to my body, and my body thanks me.',
    'I glow from the inside out.',
    'I am patient with my body, and it rewards my patience.',
  ]),
  ...list('selfLove', [
    'I am enough exactly as I am today.',
    'I am proud of how far I have come.',
    'I speak to myself the way I would speak to someone I love.',
    'I am worthy of love, rest and good things.',
    'My feelings are valid, and I hold them gently.',
    'I choose contentment, and contentment chooses me.',
    'I do not need to rush; my life is not a race.',
    'I am my own safe place.',
    'I forgive myself for yesterday and begin again today.',
    'I am beautiful, and I carry myself with confidence.',
    'I do not settle for less than I deserve.',
    'I am emotionally strong and gently independent.',
    'I celebrate my small wins today.',
    'I am becoming softer and stronger at the same time.',
  ]),
  ...list('faith', [
    'God is guiding my steps, so I walk without fear.',
    'I am held, protected and provided for.',
    'My prayers are heard, and my answers are on the way.',
    'Grace covers my mistakes and lights my path.',
    'I trust God’s timing more than my own plans.',
    'I am blessed to be a blessing to others.',
    'Peace lives in my heart today.',
    'I walk in faith, not in worry.',
    'Everything works together for my good.',
    'I am chosen, cherished and never alone.',
    'My faith is bigger than my fears today.',
  ]),
  ...list('calm', [
    'I breathe in calm and breathe out worry.',
    'I handle today one gentle step at a time.',
    'I let go of what I cannot control.',
    'Peace is my priority, and I protect it.',
    'I am calm, clear and in control of my choices.',
    'I do not have to do everything today to be doing well.',
    'Slow progress is still progress, and I honor it.',
    'I trust the process, even when it is quiet.',
    'I choose peace over perfection.',
    'Hard days pass, and I always come out stronger.',
    'I give myself permission to pause.',
    'My mind is quiet, and my heart is steady.',
  ]),
  ...list('people', [
    'I am surrounded by people who love and support me.',
    'I give love freely, and love returns to me.',
    'My family is blessed, and I am a blessing to them.',
    'I attract friends who are kind, honest and good for me.',
    'I make my parents proud, and I am proud of myself.',
    'I let the right people in and the wrong people go gently.',
    'My kindness makes someone’s day better today.',
    'I am easy to love because I love myself first.',
    'I keep my heart open and my boundaries clear.',
    'Today I reach out to someone I love.',
  ]),
];

const STEP = 37;

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * The affirmation for a date (YYYY-MM-DD). Consecutive days step through the list so the
 * whole list is used before any line repeats; `offset` picks the next one ("New one").
 */
export function getAffirmationForDate(dateStr: string, offset = 0): DailyAffirmation {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayNumber = Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
  const len = DAILY_AFFIRMATIONS.length;
  const step = gcd(STEP, len) === 1 ? STEP : 1;
  const idx = ((((dayNumber + offset) * step) % len) + len) % len;
  return DAILY_AFFIRMATIONS[idx];
}

/** The saved note wins; otherwise the automatic affirmation for that date. */
export function resolveDailyAffirmation(
  saved: string | null | undefined,
  dateStr: string
): { text: string; isAuto: boolean } {
  const own = (saved ?? '').trim();
  return own
    ? { text: own, isAuto: false }
    : { text: getAffirmationForDate(dateStr).text, isAuto: true };
}

/** The next automatic affirmation after `current`, for the "New one" button. */
export function nextAffirmation(dateStr: string, current: string): string {
  for (let i = 1; i <= DAILY_AFFIRMATIONS.length; i += 1) {
    const candidate = getAffirmationForDate(dateStr, i).text;
    if (candidate !== current) return candidate;
  }
  return current;
}

/** The automatic affirmation changes at 7:00 AM Manila time, not at midnight. */
export const AFFIRMATION_RESET_HOUR = 7;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

function manilaParts(nowMs: number): { date: string; hour: number } {
  const d = new Date(nowMs + MANILA_OFFSET_MS);
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}

/**
 * Which day's automatic affirmation to show. Before 7 AM on the real current day, yesterday's
 * line stays up; any other planning date uses its own line.
 */
export function affirmationDayFor(selectedDate: string, nowMs: number): string {
  const { date, hour } = manilaParts(nowMs);
  if (selectedDate !== date || hour >= AFFIRMATION_RESET_HOUR) return selectedDate;
  const prev = new Date(`${selectedDate}T00:00:00Z`);
  prev.setUTCDate(prev.getUTCDate() - 1);
  return prev.toISOString().slice(0, 10);
}

/** Milliseconds until the next 7:00 AM Manila reset (for refreshing an open page). */
export function msUntilAffirmationReset(nowMs: number): number {
  const local = nowMs + MANILA_OFFSET_MS;
  const day = 24 * 60 * 60 * 1000;
  const sinceMidnight = ((local % day) + day) % day;
  const reset = AFFIRMATION_RESET_HOUR * 60 * 60 * 1000;
  return sinceMidnight < reset ? reset - sinceMidnight : day - sinceMidnight + reset;
}
