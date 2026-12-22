import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpDown, ChevronDown, ExternalLink, LayoutGrid, Plus, Table as TableIcon } from 'lucide-react';
import {
  ConfirmDeleteButton,
  StitchButton,
  StitchProgressTrack,
  TactileCheckButton,
} from '../../components/ui';
import {
  COURSE_STATUSES,
  COURSE_STATUS_LABEL,
  courseProgress,
  nextModule,
  type Course,
  type CourseStatus,
} from '@chestlist/domain/pursuits';
import {
  addCourse,
  addModule,
  deleteCourse,
  deleteModule,
  fetchCourses,
  logStudy,
  setModuleDone,
  updateCourse,
} from '../../services/pursuits';
import { springSoft } from '../../lib/motion';
import { cn } from '../../lib/cn';

const COURSES_KEY = ['learning-courses'] as const;
const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);

type SortKey = 'title' | 'status' | 'progress' | 'platform' | 'target' | 'week';

/**
 * Learning (ADR-064), its own space in the sidebar: courses with modules to tick, minutes studied per day,
 * shown as cards or as a sortable table.
 */
export const LearningView: React.FC<{ showToast?: (message: string) => void }> = ({ showToast }) => {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: COURSES_KEY, queryFn: fetchCourses });
  const refresh = () => qc.invalidateQueries({ queryKey: COURSES_KEY });
  const [layout, setLayout] = useState<'cards' | 'table'>('cards');
  const courses = q.data ?? [];
  const weekMinutes = courses.reduce((s, c) => s + c.minutesThisWeek, 0);

  const run = async (fn: () => Promise<unknown>, fail: string) => {
    try {
      await fn();
      await refresh();
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : fail);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[26px] leading-tight sm:text-[34px] text-[var(--c-tertiary)]">Learning</h1>
          <p className="text-[13px] font-semibold text-[var(--c-muted)]">
            {courses.length
              ? `${mins(weekMinutes)} studied in the last 7 days across ${courses.length} course${courses.length === 1 ? '' : 's'}.`
              : 'Track the courses you take, one module at a time.'}
          </p>
        </div>
        <div role="group" aria-label="Show courses as" className="inline-flex rounded-full bg-[var(--c-soft)] p-1">
          {(
            [
              ['cards', 'Cards', LayoutGrid],
              ['table', 'Table', TableIcon],
            ] as const
          ).map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              aria-pressed={layout === v}
              onClick={() => setLayout(v)}
              className={cn(
                'inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-extrabold cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
                layout === v ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)]' : 'text-[var(--c-tertiary)]'
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </header>

      <AddCourseForm onAdd={(draft) => run(() => addCourse(draft), 'Could not add the course.')} />

      {q.isLoading ? (
        <p className="text-[13px] font-semibold text-[var(--c-muted)]">Loading your courses…</p>
      ) : courses.length === 0 ? null : layout === 'table' ? (
        <CourseTable courses={courses} />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          <AnimatePresence initial={false}>
            {courses.map((c) => (
              <motion.li key={c.id} layout transition={springSoft} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <CourseCard
                  course={c}
                  onStatus={(status) => run(() => updateCourse(c.id, { status }), 'Could not update the course.')}
                  onModule={(id, done) => run(() => setModuleDone(id, done), 'Could not update the module.')}
                  onAddModule={(title) => run(() => addModule(c.id, title), 'Could not add the module.')}
                  onDeleteModule={(id) => run(() => deleteModule(id), 'Could not remove the module.')}
                  onLog={(m) =>
                    run(async () => {
                      await logStudy(c.id, m);
                      showToast?.(`Logged ${mins(m)} for ${c.title}.`);
                    }, 'Could not log your study time.')
                  }
                  onDelete={() => run(() => deleteCourse(c.id), 'Could not remove the course.')}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
};

const CourseCard: React.FC<{
  course: Course;
  onStatus: (s: CourseStatus) => Promise<void>;
  onModule: (id: string, done: boolean) => Promise<void>;
  onAddModule: (title: string) => Promise<void>;
  onDeleteModule: (id: string) => Promise<void>;
  onLog: (minutes: number) => Promise<void>;
  onDelete: () => Promise<void>;
}> = ({ course, onStatus, onModule, onAddModule, onDeleteModule, onLog, onDelete }) => {
  const [open, setOpen] = useState(false);
  const [newModule, setNewModule] = useState('');
  const p = courseProgress(course);
  const next = nextModule(course);
  return (
    <article className="sk-card space-y-3 rounded-[24px] border bg-[var(--c-card)] p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-display text-[19px] leading-tight text-[var(--c-tertiary)]">{course.title}</h3>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            {[course.platform, course.targetDate ? `finish by ${course.targetDate}` : null].filter(Boolean).join(' · ') || 'No platform set'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {course.url && (
            <a
              href={course.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${course.title}`}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--c-muted)] hover:bg-[var(--c-soft)] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
          <ConfirmDeleteButton itemLabel={`course: ${course.title}`} onConfirm={() => void onDelete()} />
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex justify-between text-[12px] font-extrabold tabular-numbers">
          <span className="text-[var(--c-muted)]">
            {p.total ? `${p.done} of ${p.total} modules` : 'No modules yet'}
          </span>
          <span className="text-[var(--c-secondary-ink)]">{p.percent}%</span>
        </div>
        <StitchProgressTrack value={p.percent} tone={p.percent === 100 ? 'secondary' : 'primary'} label={`${course.title} progress`} />
      </div>

      {next && (
        <p className="text-[13px] font-semibold text-[var(--c-tertiary)]">
          <span className="text-[var(--c-muted)]">Next: </span>
          {next.title}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] font-bold text-[var(--c-muted)]">
          Studied today?
        </span>
        {[15, 30, 60].map((m) => (
          <StitchButton key={m} variant="outlined" size="sm" onClick={() => void onLog(m)}>
            +{mins(m)}
          </StitchButton>
        ))}
        <span className="ml-auto text-[12px] font-bold tabular-numbers text-[var(--c-muted)]">
          {mins(course.minutesThisWeek)} this week
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--c-border)] pt-3">
        <select
          value={course.status}
          onChange={(e) => void onStatus(e.target.value as CourseStatus)}
          aria-label={`Status of ${course.title}`}
          className="chest-input px-2 py-1 text-[12px] font-bold"
        >
          {COURSE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {COURSE_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-[12px] font-extrabold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
        >
          Modules
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <ul className="space-y-1">
              {[...course.modules]
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((m) => (
                  <li key={m.id} className="flex min-h-11 items-center gap-2">
                    <TactileCheckButton
                      size="sm"
                      checked={m.done}
                      onCheckedChange={(next) => void onModule(m.id, next)}
                      label={`${m.done ? 'Not done' : 'Done'}: ${m.title}`}
                    />
                    <span className={cn('flex-1 text-[13px] font-bold', m.done ? 'text-[var(--c-muted)] line-through' : 'text-[var(--c-tertiary)]')}>
                      {m.title}
                    </span>
                    <ConfirmDeleteButton itemLabel={`module: ${m.title}`} onConfirm={() => void onDeleteModule(m.id)} />
                  </li>
                ))}
            </ul>
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const t = newModule.trim();
                if (!t) return;
                void onAddModule(t).then(() => setNewModule(''));
              }}
            >
              <input
                value={newModule}
                onChange={(e) => setNewModule(e.target.value)}
                maxLength={140}
                autoComplete="off"
                placeholder="Add a module"
                aria-label={`Add a module to ${course.title}`}
                className="chest-input min-w-0 flex-1 px-3 py-2 text-[13px]"
              />
              <StitchButton type="submit" size="sm" disabled={!newModule.trim()}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add</span>
              </StitchButton>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
};

/** GitHub-Projects-style table: one row per course, sortable by any column. */
const CourseTable: React.FC<{ courses: Course[] }> = ({ courses }) => {
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'progress', asc: false });
  const value = (c: Course, k: SortKey): string | number => {
    switch (k) {
      case 'title':
        return c.title.toLowerCase();
      case 'status':
        return COURSE_STATUSES.indexOf(c.status);
      case 'progress':
        return courseProgress(c).percent;
      case 'platform':
        return (c.platform ?? '').toLowerCase();
      case 'target':
        return c.targetDate ?? '9999';
      case 'week':
        return c.minutesThisWeek;
    }
  };
  const rows = [...courses].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    const cmp = x < y ? -1 : x > y ? 1 : 0;
    return sort.asc ? cmp : -cmp;
  });
  const cols: { key: SortKey; label: string }[] = [
    { key: 'title', label: 'Course' },
    { key: 'status', label: 'Status' },
    { key: 'progress', label: 'Progress' },
    { key: 'platform', label: 'Platform' },
    { key: 'target', label: 'Finish by' },
    { key: 'week', label: 'This week' },
  ];
  return (
    <div className="sk-card overflow-x-auto rounded-[24px] border bg-[var(--c-card)]">
      <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
        <caption className="sr-only">Your courses</caption>
        <thead>
          <tr className="border-b border-[var(--c-border)]">
            {cols.map((col) => (
              <th
                key={col.key}
                scope="col"
                aria-sort={sort.key === col.key ? (sort.asc ? 'ascending' : 'descending') : 'none'}
                className="px-4 py-3 font-extrabold text-[var(--c-muted)]"
              >
                <button
                  type="button"
                  onClick={() => setSort((s) => ({ key: col.key, asc: s.key === col.key ? !s.asc : true }))}
                  className="inline-flex items-center gap-1 cursor-pointer rounded-[6px] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
                >
                  {col.label}
                  <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </th>
            ))}
            <th scope="col" className="px-4 py-3 font-extrabold text-[var(--c-muted)]">
              Next module
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const p = courseProgress(c);
            return (
              <tr key={c.id} className="border-b border-[var(--c-border)] last:border-0">
                <th scope="row" className="px-4 py-3 font-bold text-[var(--c-tertiary)]">
                  {c.title}
                </th>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-[var(--c-soft)] px-2 py-0.5 text-[12px] font-extrabold text-[var(--c-tertiary)]">
                    {COURSE_STATUS_LABEL[c.status]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <StitchProgressTrack value={p.percent} tone="secondary" label={`${c.title} progress`} className="w-24" />
                    <span className="tabular-numbers font-bold text-[var(--c-muted)]">{p.percent}%</span>
                  </div>
                </td>
                <td className="px-4 py-3 text-[var(--c-tertiary)]">{c.platform ?? ''}</td>
                <td className="px-4 py-3 tabular-numbers text-[var(--c-tertiary)]">{c.targetDate ?? ''}</td>
                <td className="px-4 py-3 tabular-numbers text-[var(--c-tertiary)]">{mins(c.minutesThisWeek)}</td>
                <td className="px-4 py-3 text-[var(--c-tertiary)]">{nextModule(c)?.title ?? (p.total ? 'All done' : '')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

const AddCourseForm: React.FC<{
  onAdd: (draft: {
    title: string;
    platform: string | null;
    url: string | null;
    status: CourseStatus;
    targetDate: string | null;
    modules: string[];
  }) => Promise<void>;
}> = ({ onAdd }) => {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState('');
  const [url, setUrl] = useState('');
  const [target, setTarget] = useState('');
  const [modules, setModules] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <StitchButton onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span>Add a course</span>
      </StitchButton>
    );
  }
  return (
    <form
      aria-label="Add a course"
      className="sk-card grid gap-3 rounded-[24px] border bg-[var(--c-card)] p-5 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const t = title.trim();
        if (!t || busy) return;
        setBusy(true);
        void onAdd({
          title: t,
          platform: platform.trim() || null,
          url: url.trim() || null,
          status: 'in_progress',
          targetDate: target || null,
          modules: modules
            .split('\n')
            .map((m) => m.trim())
            .filter(Boolean)
            .slice(0, 100),
        })
          .then(() => {
            setTitle('');
            setPlatform('');
            setUrl('');
            setTarget('');
            setModules('');
            setOpen(false);
          })
          .finally(() => setBusy(false));
      }}
    >
      <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
        Course name
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} autoComplete="off" className="chest-input px-3 py-2 text-[14px]" />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
        Platform (optional)
        <input value={platform} onChange={(e) => setPlatform(e.target.value)} maxLength={60} autoComplete="off" placeholder="Coursera, YouTube, school" className="chest-input px-3 py-2 text-[14px]" />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
        Link (optional)
        <input value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} inputMode="url" autoComplete="off" placeholder="https://" className="chest-input px-3 py-2 text-[14px]" />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
        Finish by (optional)
        <input type="date" value={target} onChange={(e) => setTarget(e.target.value)} className="chest-input px-3 py-2 text-[14px]" />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)] sm:col-span-2">
        Modules, one per line (optional)
        <textarea value={modules} onChange={(e) => setModules(e.target.value)} rows={4} className="chest-input px-3 py-2 text-[14px]" />
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <StitchButton type="submit" disabled={busy || !title.trim()}>
          Add course
        </StitchButton>
        <StitchButton type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </StitchButton>
      </div>
    </form>
  );
};
