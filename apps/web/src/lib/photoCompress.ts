/**
 * Client-side EXIF-stripping WebP Photo Compressor (ADR-017, SECURITY.md §5).
 * Re-encoding through HTML5 <canvas> automatically strips 100% of EXIF GPS & camera tags
 * before a single byte is uploaded to Chestlist's private Storage bucket.
 */

import { MAX_MEMORY_PHOTO_BYTES, MAX_RAW_UPLOAD_BYTES } from '@chestlist/domain/bookshelf';

export interface CompressedMemoryPhoto {
  fullBlob: Blob;
  thumbBlob: Blob;
  fullDataUrl: string;
  thumbDataUrl: string;
  width: number;
  height: number;
  byteSize: number;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read compressed image data.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode that image file. Try a JPEG, PNG, or WebP photo.'));
    };
    img.src = url;
  });
}

function renderResizedWebp(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  quality: number
): Promise<{ blob: Blob; width: number; height: number }> {
  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('Your browser could not initialize image compression.'));
  }

  // Clean draw onto blank canvas strips all EXIF GPS, camera model & timestamp metadata
  ctx.drawImage(source, 0, 0, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not compress image to WebP format.'));
          return;
        }
        resolve({ blob, width, height });
      },
      'image/webp',
      quality
    );
  });
}

/**
 * Compresses any supported photo File into an EXIF-stripped WebP full image (<= 500 KB, max 1440px)
 * and a fast-loading 320px WebP thumbnail.
 */
export async function compressMemoryPhotoFile(file: File): Promise<CompressedMemoryPhoto> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select an image file (JPEG, PNG, or WebP).');
  }
  if (file.size > MAX_RAW_UPLOAD_BYTES) {
    throw new Error('Original photo is larger than 8 MB. Please pick a smaller image.');
  }

  let source: CanvasImageSource;
  let srcWidth: number;
  let srcHeight: number;
  let bitmapToClose: ImageBitmap | null = null;

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    bitmapToClose = bitmap;
    source = bitmap;
    srcWidth = bitmap.width;
    srcHeight = bitmap.height;
  } else {
    const img = await loadImageElement(file);
    source = img;
    srcWidth = img.naturalWidth || img.width;
    srcHeight = img.naturalHeight || img.height;
  }

  try {
    // Adaptive quality & dimension loop guarantees <= 500 KB stored WebP cap
    const attempts: Array<{ maxDim: number; quality: number }> = [
      { maxDim: 1440, quality: 0.84 },
      { maxDim: 1440, quality: 0.72 },
      { maxDim: 1200, quality: 0.62 },
      { maxDim: 960, quality: 0.52 },
    ];

    let fullResult: { blob: Blob; width: number; height: number } | null = null;
    for (const attempt of attempts) {
      const candidate = await renderResizedWebp(
        source,
        srcWidth,
        srcHeight,
        attempt.maxDim,
        attempt.quality
      );
      fullResult = candidate;
      if (candidate.blob.size <= MAX_MEMORY_PHOTO_BYTES) {
        break;
      }
    }

    if (!fullResult || fullResult.blob.size > MAX_MEMORY_PHOTO_BYTES) {
      throw new Error('Photo could not be compressed under 500 KB. Try cropping it slightly.');
    }

    const thumbResult = await renderResizedWebp(source, srcWidth, srcHeight, 320, 0.76);

    const [fullDataUrl, thumbDataUrl] = await Promise.all([
      blobToDataUrl(fullResult.blob),
      blobToDataUrl(thumbResult.blob),
    ]);

    return {
      fullBlob: fullResult.blob,
      thumbBlob: thumbResult.blob,
      fullDataUrl,
      thumbDataUrl,
      width: fullResult.width,
      height: fullResult.height,
      byteSize: fullResult.blob.size,
    };
  } finally {
    bitmapToClose?.close();
  }
}
