import React, { useState } from 'react';
import { Download, Smartphone, Monitor, CheckCircle2, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
  showAlwaysInSettings?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  showAlwaysInSettings = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    if (!showAlwaysInSettings) return null;
    return (
      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>التطبيق مثبت ويعمل في الوضع المستقل</span>
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-800 dark:bg-amber-600 text-white hover:bg-amber-900 dark:hover:bg-amber-500 transition-colors font-medium whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'تثبيت' : 'تثبيت التطبيق على الجهاز'}</span>
      </button>
    );
  }

  if (!isIOS && !showAlwaysInSettings) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuideModal(true)}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors font-medium whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Smartphone className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400 shrink-0" />
        <span>{isIOS ? 'تثبيت على iPhone / iPad' : 'دليل التثبيت على الهاتف والكمبيوتر'}</span>
      </button>

      {showGuideModal && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                تثبيت تطبيق المساعد القانوني اليمني
              </h3>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="إغلاق"
                className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                  <span>على الآيفون والآيباد (Safari):</span>
                </p>
                <p>1. اضغط على زر المشاركة (Share) في شريط المتصفح.</p>
                <p>2. اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</p>
                <p>3. اضغط «إضافة» ليظهر كتطبيق مستقل على هاتفك.</p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Monitor className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                  <span>على أندرويد والكمبيوتر (Chrome / Edge):</span>
                </p>
                <p>1. اضغط على أيقونة التثبيت في شريط العنوان أو قائمة المتصفح (⋮).</p>
                <p>2. اختر «تثبيت المساعد القانوني اليمني» (Install App).</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full py-2.5 rounded-lg bg-slate-900 dark:bg-amber-700 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-amber-600"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
};
