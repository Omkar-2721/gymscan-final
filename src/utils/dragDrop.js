import { useCallback, useState } from 'react';

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|heic|heif|avif)$/i;

/**
 * Extracts image File objects from a FileList or DataTransfer object.
 */
export function extractDroppedImageFiles(dataTransferOrList) {
  const rawList = dataTransferOrList?.files ?? dataTransferOrList;
  const files = Array.from(rawList || []).filter(
    (f) => f && (String(f.type || '').startsWith('image/') || IMAGE_EXT_RE.test(f.name || ''))
  );
  if (files.length > 0) return files;

  // Fallback to DataTransferItemList if files array is empty
  const items = Array.from(dataTransferOrList?.items || []);
  return items
    .filter((it) => it.kind === 'file' && String(it.type || '').startsWith('image/'))
    .map((it) => it.getAsFile())
    .filter(Boolean);
}

/**
 * Shared React hook for flicker-free desktop drag-and-drop image upload zones.
 */
export function useImageDropzone({ onFiles, disabled = false } = {}) {
  const [isDragOver, setIsDragOver] = useState(false);

  const onDragEnter = useCallback(
    (e) => {
      if (disabled) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setIsDragOver(true);
    },
    [disabled]
  );

  const onDragOver = useCallback(
    (e) => {
      if (disabled) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (!isDragOver) setIsDragOver(true);
    },
    [disabled, isDragOver]
  );

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsDragOver(false);
    }
  }, []);

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);
      if (disabled) return;
      const files = extractDroppedImageFiles(e.dataTransfer);
      if (files.length > 0) {
        onFiles?.(files);
      }
    },
    [disabled, onFiles]
  );

  return {
    isDragOver,
    dropProps: {
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop,
    },
  };
}
