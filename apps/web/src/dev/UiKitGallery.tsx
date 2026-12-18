import * as React from 'react';
import {
  AnimatedBarChart,
  ClayIcon,
  CLAY_ICON_NAMES,
  HalfGauge,
  SegmentRing,
  TactileCheckButton,
  TactilePaper,
  TactileReceipt,
  TactileShelf,
  TactileSticky,
  type BarDatum,
} from '../components/ui';

const FOOD = 'var(--c-primary)';
const SCHOOL = 'var(--c-water)';
const OTHER = 'var(--c-sticky-border)';

const WEEK: BarDatum[] = [
  { label: 'M', segments: [{ key: 'f', value: 180, color: FOOD }, { key: 's', value: 40, color: SCHOOL }] },
  { label: 'T', segments: [{ key: 'f', value: 120, color: FOOD }] },
  {
    label: 'W',
    longLabel: 'Wednesday',
    segments: [
      { key: 'f', value: 212, color: FOOD },
      { key: 's', value: 280.5, color: SCHOOL },
      { key: 'o', value: 60, color: OTHER },
    ],
  },
  { label: 'Th', segments: [{ key: 'f', value: 95, color: FOOD }] },
  { label: 'F', segments: [{ key: 'f', value: 310, color: FOOD }, { key: 'o', value: 40, color: OTHER }] },
  { label: 'Sa', segments: [], empty: true },
  { label: 'Su', segments: [], empty: true },
];

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="chest-card p-5">
    <h2 className="mb-4 text-[15px]">{title}</h2>
    {children}
  </section>
);

export const UiKitGallery: React.FC = () => {
  const [sel, setSel] = React.useState<number | null>(2);
  const [done, setDone] = React.useState([true, false]);
  const peso = (v: number) => `₱${v.toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;

  return (
    <main className="mx-auto grid max-w-5xl gap-4 p-4 md:grid-cols-2">
      <Section title="Daily spending">
        <AnimatedBarChart
          label="Spending this week"
          data={WEEK}
          format={peso}
          maxLabel="₱600"
          max={600}
          selectedIndex={sel}
          onSelect={setSel}
          legend={[
            { key: 'f', label: 'Food', color: 'var(--c-primary-ink)', total: '₱212' },
            { key: 's', label: 'School', color: 'var(--c-water-btn)', total: '₱280.50' },
            { key: 'o', label: 'Other', color: 'var(--c-sticky-muted)', total: '₱60' },
          ]}
        />
      </Section>

      <Section title="Steps">
        <HalfGauge value={9538} max={8000} label="9,538 steps of an 8,000 goal">
          <p className="text-[34px] font-extrabold leading-none tabular">9,538</p>
          <p className="text-[12px] text-[var(--c-muted)]">steps · goal 8,000</p>
        </HalfGauge>
      </Section>

      <Section title="Habits today">
        <SegmentRing
          label="Habits today"
          segments={[
            { key: 'w', label: 'Water', progress: 0.75, color: 'var(--c-water)', icon: <ClayIcon name="drop" size={22} /> },
            { key: 'r', label: 'Reading', progress: 1, color: 'var(--c-primary)', icon: <ClayIcon name="book" size={22} /> },
            { key: 'm', label: 'Move', progress: 0.4, color: 'var(--c-secondary)', icon: <ClayIcon name="dumbbell" size={22} tone="secondary" /> },
            { key: 's', label: 'Sleep', progress: 0.9, color: 'var(--c-sticky-border)', icon: <ClayIcon name="moon" size={22} /> },
            { key: 'j', label: 'Journal', progress: 0, color: 'var(--c-alert)', icon: <ClayIcon name="pencil" size={22} /> },
          ]}
        >
          <p className="text-[34px] font-extrabold leading-none tabular">3/5</p>
          <p className="text-[12px] text-[var(--c-muted)]">done today</p>
        </SegmentRing>
      </Section>

      <Section title="Check buttons">
        {['Do one thing that makes me happy', 'Check off one item from my list'].map((t, i) => (
          <div key={t} className="mb-3 flex items-center gap-3 rounded-[18px] bg-[var(--c-card-pure)] p-3 sk-elevated">
            <ClayIcon name={i ? 'note' : 'heart'} size={36} />
            <p className="flex-1 text-[14px] font-bold">{t}</p>
            <TactileCheckButton
              checked={done[i]}
              onCheckedChange={(v) => setDone((d) => d.map((x, j) => (j === i ? v : x)))}
              label={`Mark ${t} done`}
            />
          </div>
        ))}
      </Section>

      <Section title="Paper, receipt, sticky">
        <div className="grid grid-cols-2 gap-4">
          <TactilePaper variant="margin" stacked className="h-40 p-3 pl-12 font-hand text-[18px] leading-[28px]">
            Dear diary, today was calm.
          </TactilePaper>
          <TactileReceipt className="text-[12px]">
            <p className="text-center font-bold">THIS WEEK</p>
            <p className="mt-2 flex justify-between gap-3 tabular"><span>Hashbrown</span><span>₱25.00</span></p>
            <p className="flex justify-between gap-3 tabular"><span>Lucky Me</span><span>₱34.00</span></p>
          </TactileReceipt>
          <TactileSticky tilt={-2} pinned className="font-hand text-[18px]">Buy bond paper</TactileSticky>
          <div className="sk-cork h-24 rounded-[14px]" />
        </div>
      </Section>

      <Section title="Clay icons">
        <div className="grid grid-cols-6 gap-3">
          {CLAY_ICON_NAMES.map((n, i) => (
            <div key={n} className="flex flex-col items-center gap-1">
              <ClayIcon name={n} size={40} tone={(['primary', 'secondary', 'water', 'rose'] as const)[i % 4]} />
              <span className="text-[10px] text-[var(--c-muted)]">{n}</span>
            </div>
          ))}
        </div>
        <TactileShelf className="mt-4" />
      </Section>
    </main>
  );
};
