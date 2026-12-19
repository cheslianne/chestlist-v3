import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageUp, Maximize2 } from 'lucide-react';
import {
  Icon3D,
  StitchButton,
  StitchDialog,
  StitchDialogContent,
  StitchDialogDescription,
  StitchDialogTitle,
  TactilePushpin,
} from '../../components/ui';
import { compressMemoryPhotoFile } from '../../lib/photoCompress';
import { fetchVisionYear, uploadVisionPhoto } from '../../services/compass';
import { springSoft } from '../../lib/motion';

const visionKey = (year: number) => ['vision-year', year] as const;

/**
 * Overview vision board (ADR-051): her own corkboard photo in a wooden frame, shown whole.
 * Phones get a short strip that opens the full photo. "Change vision" uploads a new one.
 */
export const VisionBoard: React.FC<{ year: number; showToast?: (m: string) => void }> = ({
  year,
  showToast,
}) => {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const vision = useQuery({
    queryKey: visionKey(year),
    queryFn: () => fetchVisionYear(year),
    // Private links last an hour; refresh well before that.
    staleTime: 30 * 60 * 1000,
    refetchInterval: 45 * 60 * 1000,
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const c = await compressMemoryPhotoFile(file);
      return uploadVisionPhoto(year, {
        blob: c.fullBlob,
        dataUrl: c.fullDataUrl,
        width: c.width,
        height: c.height,
        byteSize: c.byteSize,
      });
    },
    onSuccess: (next) => {
      qc.setQueryData(visionKey(year), next);
      setError(null);
      showToast?.('Vision board updated.');
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Could not upload your photo. Try again.');
    },
  });

  const photo = vision.data?.boardPhotoUrl ?? null;
  const busy = upload.isPending;

  const pick = () => fileRef.current?.click();
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) upload.mutate(file);
  };

  return (
    <motion.section
      aria-labelledby="vision-heading"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={springSoft}
      className="sk-card rounded-[20px] sm:rounded-[24px] border bg-[var(--c-card)] p-2.5 sm:p-4"
    >
      <div className="mb-2 sm:mb-3 flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2.5">
          <Icon3D name="framed-picture" size={26} />
          <h2 id="vision-heading" className="text-[16px] font-extrabold text-[var(--c-tertiary)]">
            {year} vision
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {photo && (
            <StitchButton
              variant="outlined"
              size="sm"
              onClick={() => setOpen(true)}
              aria-label="Open the full vision board"
              className="sm:hidden"
            >
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            </StitchButton>
          )}
          <StitchButton
            variant="outlined"
            size="sm"
            onClick={pick}
            disabled={busy}
            className={photo ? undefined : 'hidden sm:inline-flex'}
          >
            <ImageUp className="w-4 h-4" aria-hidden="true" />
            <span>{busy ? 'Uploading…' : photo ? 'Change vision' : 'Add photo'}</span>
          </StitchButton>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onFile}
      />

      {/* Wooden frame around the cork or the photo */}
      <div
        className="relative overflow-hidden rounded-[18px] p-2.5"
        style={{
          background: 'linear-gradient(180deg, var(--sk-wood), var(--sk-wood-edge))',
          boxShadow: 'var(--sk-card-shadow)',
        }}
      >
        <div
          className="sk-cork relative flex items-center justify-center overflow-hidden rounded-[10px] min-h-[72px] sm:min-h-[140px]"
        >
          {vision.isLoading ? (
            <p role="status" className="py-12 text-[13px] font-semibold text-[var(--c-tertiary)]">
              Loading your vision board…
            </p>
          ) : photo ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="block w-full cursor-zoom-in"
              aria-label="Open the full vision board"
            >
              <motion.img
                key={photo}
                src={photo}
                alt={`My ${year} vision board`}
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5 }}
                className="mx-auto block h-[112px] w-full object-cover sm:h-auto sm:max-h-[380px] sm:object-contain"
              />
              <span className="sm:hidden absolute bottom-1.5 right-1.5 rounded-full bg-[var(--c-card-pure)]/90 px-2 py-0.5 text-[12px] font-bold text-[var(--c-tertiary)]">
                Tap to open
              </span>
            </button>
          ) : (
            <div className="flex flex-row sm:flex-col items-center gap-3 sm:gap-2 px-4 sm:px-6 py-3 sm:py-8 text-left sm:text-center w-full sm:w-auto justify-between sm:justify-center">
              <TactilePushpin className="hidden sm:block absolute left-6 top-4" />
              <TactilePushpin className="hidden sm:block absolute right-8 top-6" tone="var(--c-secondary)" />
              <span className="hidden sm:block">
                <Icon3D name="pushpin" size={44} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] sm:text-[15px] font-extrabold text-[var(--c-tertiary)]">
                  Add your vision board
                </span>
                <span className="block max-w-xs text-[12px] font-semibold text-[var(--c-tertiary)]/80">
                  <span className="sm:hidden">Only you can see it.</span>
                  <span className="hidden sm:inline">Upload a photo of your corkboard. Only you can see it.</span>
                </span>
              </span>
              <StitchButton size="sm" onClick={pick} disabled={busy} className="mt-0 sm:mt-1 shrink-0">
                {busy ? 'Uploading…' : 'Choose a photo'}
              </StitchButton>
            </div>
          )}
          {busy && photo && (
            <div
              role="status"
              className="absolute inset-0 flex items-center justify-center bg-[var(--c-card)]/70 text-[13px] font-bold text-[var(--c-tertiary)]"
            >
              Uploading…
            </div>
          )}
        </div>
      </div>

      {vision.isError && (
        <p role="alert" className="mt-2 px-1 text-[12px] font-semibold text-[var(--c-alert)]">
          Couldn&rsquo;t load your vision board.{' '}
          <button
            type="button"
            className="underline cursor-pointer"
            onClick={() => void vision.refetch()}
          >
            Try again
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 px-1 text-[12px] font-semibold text-[var(--c-alert)]">
          {error}
        </p>
      )}

      <StitchDialog open={open} onOpenChange={setOpen}>
        <StitchDialogContent className="max-w-[min(96vw,1100px)] p-3">
          <StitchDialogTitle className="sr-only">{year} vision board</StitchDialogTitle>
          <StitchDialogDescription className="sr-only">
            Your full vision board photo.
          </StitchDialogDescription>
          {photo && (
            <img
              src={photo}
              alt={`My ${year} vision board`}
              className="mx-auto max-h-[85vh] w-auto rounded-[14px] object-contain"
            />
          )}
        </StitchDialogContent>
      </StitchDialog>
    </motion.section>
  );
};
