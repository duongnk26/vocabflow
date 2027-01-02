export const MAX_PHOTOS_PER_ASSIGNMENT = 3;
export const MAX_INPUT_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB raw input guard
export const PHOTO_MAX_DIMENSION = 1280;
export const PHOTO_THUMB_MAX_DIMENSION = 320;
export const PHOTO_QUALITY = 0.76;
export const PHOTO_THUMB_QUALITY = 0.7;

export interface CompressedPhotoResult {
  blob: Blob;
  thumbnailBlob: Blob;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export function formatFileSizeVi(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function createLocalPhotoProofId(
  assignmentId: string,
  nowMs: number = Date.now()
): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `ph_${assignmentId}_${nowMs}_${rand}`;
}

export function computeScaledDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDimension: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxDimension) {
    return { width: safeW, height: safeH };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale))
  };
}

function canvasToBlobWithFallback(
  canvas: HTMLCanvasElement,
  preferredType: string,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const tryJpegFallback = () => {
      canvas.toBlob(
        (jpgBlob) => {
          if (jpgBlob) resolve(jpgBlob);
          else reject(new Error('Không thể nén ảnh trên trình duyệt này.'));
        },
        'image/jpeg',
        Math.min(0.88, quality + 0.02)
      );
    };

    try {
      canvas.toBlob(
        (blob) => {
          if (blob && blob.type === preferredType) {
            resolve(blob);
          } else {
            tryJpegFallback();
          }
        },
        preferredType,
        quality
      );
    } catch {
      tryJpegFallback();
    }
  });
}

async function decodeImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close()
      };
    } catch {
      // Fall through to HTMLImageElement fallback (older Safari / HEIC quirks)
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url)
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không thể đọc file ảnh này. Vui lòng thử ảnh JPG/PNG khác.'));
    };
    img.src = url;
  });
}

function drawToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

/**
 * Compress a user-selected/captured photo client-side (WebP with JPEG fallback for Safari)
 * plus a compact 320px thumbnail for snappy list rendering.
 */
export async function compressPhotoFile(
  file: File,
  options?: {
    maxDimension?: number;
    thumbMaxDimension?: number;
    quality?: number;
  }
): Promise<CompressedPhotoResult> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Vui lòng chọn tệp hình ảnh hợp lệ.');
  }
  if (file.size > MAX_INPUT_IMAGE_BYTES) {
    throw new Error('Ảnh quá lớn (> 20 MB). Vui lòng chọn ảnh nhẹ hơn.');
  }

  const maxDim = options?.maxDimension ?? PHOTO_MAX_DIMENSION;
  const thumbMaxDim = options?.thumbMaxDimension ?? PHOTO_THUMB_MAX_DIMENSION;
  const quality = options?.quality ?? PHOTO_QUALITY;

  const decoded = await decodeImageSource(file);
  try {
    const mainDims = computeScaledDimensions(decoded.width, decoded.height, maxDim);
    const thumbDims = computeScaledDimensions(decoded.width, decoded.height, thumbMaxDim);

    const mainCanvas = drawToCanvas(decoded.source, mainDims.width, mainDims.height);
    const thumbCanvas = drawToCanvas(decoded.source, thumbDims.width, thumbDims.height);

    const [blob, thumbnailBlob] = await Promise.all([
      canvasToBlobWithFallback(mainCanvas, 'image/webp', quality),
      canvasToBlobWithFallback(thumbCanvas, 'image/webp', PHOTO_THUMB_QUALITY)
    ]);

    return {
      blob,
      thumbnailBlob,
      mimeType: blob.type || 'image/jpeg',
      width: mainDims.width,
      height: mainDims.height,
      sizeBytes: blob.size
    };
  } finally {
    decoded.cleanup();
  }
}
