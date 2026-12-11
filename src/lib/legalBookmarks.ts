import { useEffect, useState, useCallback, useMemo } from 'react';
import type { LegalBookmark, LegislationType } from '../types/legal.ts';

export const LEGAL_BOOKMARKS_STORAGE_PREFIX = 'yla_legal_bookmarks_';
export const LEGAL_BOOKMARKS_EVENT = 'yla-legal-bookmarks-updated';

export const DEFAULT_INITIAL_BOOKMARKS: LegalBookmark[] = [
  {
    id: 'ye-civil-procedures-40-2002_art_279',
    lawId: 'ye-civil-procedures-40-2002',
    lawTitle: 'قانون المرافعات والتنفيذ المدني',
    lawNumber: '40',
    year: 2002,
    legislationType: 'law',
    articleNumber: '279',
    chapter: 'طرق الطعن في الأحكام — الاستئناف',
    text: 'ميعاد الطعن بالاستئناف في الأحكام الابتدائية ستون يوماً تبدأ من تاريخ استلام صورة الحكم أو من تاريخ إعلان المحكوم عليه وفقاً لأحكام القانون، مع مراعاة الحالات الخاصة التي يحدد القانون لها مدداً أقصر في المسائل المستعجلة والتنفيذ.',
    source: 'الجريدة الرسمية للجمهورية اليمنية — القانون رقم (40) لسنة 2002م',
    lastUpdatedDate: '2010-01-01',
    verificationStatus: 'verified',
    note: 'ميعاد استئناف الأحكام المدنية والتجارية (60 يوماً)',
    bookmarkedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ye-civil-code-14-2002_art_211',
    lawId: 'ye-civil-code-14-2002',
    lawTitle: 'القانون المدني اليمني',
    lawNumber: '14',
    year: 2002,
    legislationType: 'law',
    articleNumber: '211',
    chapter: 'آثار العقد',
    text: 'العقد شريعة المتعاقدين، فلا يجوز نقضه ولا تعديله إلا باتفاق الطرفين أو للأسباب التي يقررها القانون، ويجب تنفيذ العقد طبقاً لما اشتمل عليه وبما يقتضيه حسن النية وشرف التعامل.',
    source: 'الجريدة الرسمية للجمهورية اليمنية — القانون رقم (14) لسنة 2002م',
    lastUpdatedDate: '2002-04-15',
    verificationStatus: 'verified',
    note: 'العقد شريعة المتعاقدين وحسن النية في المعاملات',
    bookmarkedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ye-civil-code-14-2002_art_304',
    lawId: 'ye-civil-code-14-2002',
    lawTitle: 'القانون المدني اليمني',
    lawNumber: '14',
    year: 2002,
    legislationType: 'law',
    articleNumber: '304',
    chapter: 'المسؤولية التقصيرية',
    text: 'كل فعل أو ترك غير مشروع، أياً كان نوعه، يسبب ضرراً للغير عمداً أو خطأً، يلزم من ارتكبه بتعويض الضرر ما لم يكن قد وقع بدفاع شرعي أو قوة قاهرة.',
    source: 'الجريدة الرسمية للجمهورية اليمنية — القانون رقم (14) لسنة 2002م',
    lastUpdatedDate: '2002-04-15',
    verificationStatus: 'verified',
    note: 'أركان المسؤولية التقصيرية والتعويض عن الفعل الضار',
    bookmarkedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function resolveBookmarkStorageKey(firmId?: string): string {
  const cleanId = (firmId || '').trim();
  return cleanId ? `${LEGAL_BOOKMARKS_STORAGE_PREFIX}${cleanId}` : `${LEGAL_BOOKMARKS_STORAGE_PREFIX}global`;
}

export function buildBookmarkId(lawId: string, articleNumber: string): string {
  const safeLaw = String(lawId || 'law').trim().toLowerCase().replace(/[^a-z0-9_-]/gi, '_');
  const safeArt = String(articleNumber || '0').trim().toLowerCase().replace(/[^a-z0-9_-]/gi, '_');
  return `${safeLaw}_art_${safeArt}`;
}

export function loadLegalBookmarks(firmId?: string): LegalBookmark[] {
  if (typeof window === 'undefined') {
    return [...DEFAULT_INITIAL_BOOKMARKS];
  }
  try {
    const key = resolveBookmarkStorageKey(firmId);
    const raw = localStorage.getItem(key);
    if (!raw) {
      // First run for this workspace: seed with default bookmarks
      localStorage.setItem(key, JSON.stringify(DEFAULT_INITIAL_BOOKMARKS));
      return [...DEFAULT_INITIAL_BOOKMARKS];
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed as LegalBookmark[];
    }
  } catch (err) {
    console.warn('Failed to parse legal bookmarks from localStorage:', err);
  }
  return [...DEFAULT_INITIAL_BOOKMARKS];
}

export function saveLegalBookmarks(bookmarks: LegalBookmark[], firmId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const key = resolveBookmarkStorageKey(firmId);
    localStorage.setItem(key, JSON.stringify(bookmarks));
    window.dispatchEvent(
      new CustomEvent(LEGAL_BOOKMARKS_EVENT, {
        detail: { firmId, count: bookmarks.length },
      })
    );
  } catch (err) {
    console.warn('Failed to save legal bookmarks to localStorage:', err);
  }
}

export interface LegalBookmarkInput {
  lawId: string;
  lawTitle: string;
  lawNumber: string;
  year: number;
  legislationType: LegislationType;
  articleNumber: string;
  chapter?: string;
  text: string;
  source: string;
  lastUpdatedDate: string;
  verificationStatus: 'verified' | 'needs_review';
  note?: string;
}

export function addLegalBookmark(
  input: LegalBookmarkInput,
  firmId?: string
): LegalBookmark {
  const current = loadLegalBookmarks(firmId);
  const id = buildBookmarkId(input.lawId, input.articleNumber);
  const existingIdx = current.findIndex((b) => b.id === id);

  const bookmark: LegalBookmark = {
    id,
    lawId: input.lawId,
    lawTitle: input.lawTitle,
    lawNumber: input.lawNumber,
    year: input.year,
    legislationType: input.legislationType,
    articleNumber: input.articleNumber,
    chapter: input.chapter,
    text: input.text,
    source: input.source,
    lastUpdatedDate: input.lastUpdatedDate,
    verificationStatus: input.verificationStatus,
    note: input.note !== undefined ? input.note.trim() : (existingIdx >= 0 ? current[existingIdx].note : undefined),
    bookmarkedAt: existingIdx >= 0 ? current[existingIdx].bookmarkedAt : new Date().toISOString(),
  };

  let next: LegalBookmark[];
  if (existingIdx >= 0) {
    next = [...current];
    next[existingIdx] = bookmark;
  } else {
    next = [bookmark, ...current];
  }

  saveLegalBookmarks(next, firmId);
  return bookmark;
}

export function removeLegalBookmark(bookmarkId: string, firmId?: string): void {
  const current = loadLegalBookmarks(firmId);
  const filtered = current.filter((b) => b.id !== bookmarkId);
  if (filtered.length !== current.length) {
    saveLegalBookmarks(filtered, firmId);
  }
}

export function isLegalBookmarked(
  lawId: string,
  articleNumber: string,
  firmId?: string
): boolean {
  const current = loadLegalBookmarks(firmId);
  const targetId = buildBookmarkId(lawId, articleNumber);
  return current.some((b) => b.id === targetId);
}

export function toggleLegalBookmark(
  input: LegalBookmarkInput,
  firmId?: string
): { added: boolean; bookmark: LegalBookmark | null } {
  const id = buildBookmarkId(input.lawId, input.articleNumber);
  const current = loadLegalBookmarks(firmId);
  const exists = current.some((b) => b.id === id);

  if (exists) {
    removeLegalBookmark(id, firmId);
    return { added: false, bookmark: null };
  } else {
    const bm = addLegalBookmark(input, firmId);
    return { added: true, bookmark: bm };
  }
}

export function updateLegalBookmarkNote(
  bookmarkId: string,
  note: string,
  firmId?: string
): void {
  const current = loadLegalBookmarks(firmId);
  const next = current.map((b) => (b.id === bookmarkId ? { ...b, note: note.trim() } : b));
  saveLegalBookmarks(next, firmId);
}

export function useLegalBookmarks(firmId?: string) {
  const [bookmarks, setBookmarks] = useState<LegalBookmark[]>(() => loadLegalBookmarks(firmId));

  const refresh = useCallback(() => {
    setBookmarks(loadLegalBookmarks(firmId));
  }, [firmId]);

  useEffect(() => {
    refresh();
    const handleCustom = (ev: Event) => {
      const customEv = ev as CustomEvent<{ firmId?: string }>;
      if (!customEv.detail?.firmId || customEv.detail.firmId === firmId) {
        refresh();
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === resolveBookmarkStorageKey(firmId)) {
        refresh();
      }
    };

    window.addEventListener(LEGAL_BOOKMARKS_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LEGAL_BOOKMARKS_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, [firmId, refresh]);

  const isBookmarked = useCallback(
    (lawId: string, articleNumber: string) => {
      const id = buildBookmarkId(lawId, articleNumber);
      return bookmarks.some((b) => b.id === id);
    },
    [bookmarks]
  );

  const toggleBookmark = useCallback(
    (input: LegalBookmarkInput) => {
      const res = toggleLegalBookmark(input, firmId);
      refresh();
      return res.added;
    },
    [firmId, refresh]
  );

  const addBookmark = useCallback(
    (input: LegalBookmarkInput) => {
      const bm = addLegalBookmark(input, firmId);
      refresh();
      return bm;
    },
    [firmId, refresh]
  );

  const removeBookmark = useCallback(
    (bookmarkId: string) => {
      removeLegalBookmark(bookmarkId, firmId);
      refresh();
    },
    [firmId, refresh]
  );

  const updateNote = useCallback(
    (bookmarkId: string, note: string) => {
      updateLegalBookmarkNote(bookmarkId, note, firmId);
      refresh();
    },
    [firmId, refresh]
  );

  return useMemo(
    () => ({
      bookmarks,
      count: bookmarks.length,
      isBookmarked,
      toggleBookmark,
      addBookmark,
      removeBookmark,
      updateBookmarkNote: updateNote,
      refreshBookmarks: refresh,
    }),
    [bookmarks, isBookmarked, toggleBookmark, addBookmark, removeBookmark, updateNote, refresh]
  );
}
