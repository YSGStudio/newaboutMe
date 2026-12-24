'use client';

/**
 * 기록집에 실을 결과물을 브라우저에서 이미지로 바꾼다.
 * 서명 URL은 10분이면 만료되므로 창을 열 때 한 번 받아 blob 주소로 들고 있는다.
 * 사진은 긴 변 1400px로 줄이고(PDF 용량), PDF는 첫 쪽만 그린다.
 */
import { loadPdfJs } from '@/components/starboard/attachments/pdf';
import type { BookletFile } from '@/lib/booklet';

const LONG_SIDE = 1400;
/** 한꺼번에 받지 않고 이만큼씩 받는다. */
const CONCURRENCY = 3;

function toBlobUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error('이미지 변환 실패'))), 'image/jpeg', 0.85));
}

function whiteCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

async function convert(file: BookletFile, signal: AbortSignal): Promise<string> {
  if (!file.url) throw new Error('주소 없음');
  const res = await fetch(file.url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();

  if (file.isPdf) {
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    try {
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(base.width, base.height) });
      const { canvas, context } = whiteCanvas(viewport.width, viewport.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      return await toBlobUrl(canvas);
    } finally {
      await doc.loadingTask.destroy();
    }
  }

  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const { canvas, context } = whiteCanvas(bitmap.width * scale, bitmap.height * scale);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await toBlobUrl(canvas);
  } finally {
    bitmap.close();
  }
}

/** 파일마다 끝날 때 onDone을 부른다. 실패한 파일은 url이 null이다. */
export async function loadBookletImages(
  files: BookletFile[],
  signal: AbortSignal,
  onDone: (id: string, url: string | null) => void,
): Promise<void> {
  const queue = [...files];
  const worker = async () => {
    for (let file = queue.shift(); file && !signal.aborted; file = queue.shift()) {
      let url: string | null = null;
      try {
        url = await convert(file, signal);
      } catch (error) {
        if (!signal.aborted) console.error('[booklet] 결과물을 불러오지 못함:', file.id, error);
      }
      if (signal.aborted) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      onDone(file.id, url);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}
