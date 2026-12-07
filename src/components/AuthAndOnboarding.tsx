import React, { useEffect, useRef, useState } from 'react';
import { Scale, ShieldCheck, Building2, KeyRound, ArrowLeft } from 'lucide-react';
import { browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth, googleProvider, setGoogleCalendarAccessToken } from '../lib/firebase.ts';
import {
  acceptFirmInvite,
  createLawFirm,
  sha256Hex,
} from '../services/firmService.ts';
import type { FirmInvite, UserProfile } from '../types/legal.ts';
import { ROLE_LABELS_AR } from '../types/legal.ts';
import { AppearanceControls } from './AppearanceControls.tsx';

function formatAuthErrorAr(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('popup-blocked')) {
    return 'تم حظر نافذة تسجيل الدخول المنبثقة من المتصفح. يرجى السماح بالنوافذ المنبثقة لهذا الموقع والمحاولة مجدداً.';
  }
  if (raw.includes('popup-closed-by-user') || raw.includes('cancelled-popup-request')) {
    return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام المصادقة. يرجى المحاولة مرة أخرى.';
  }
  if (raw.includes('web-storage-unsupported')) {
    return 'المتصفح يمنع تخزين الجلسات داخل الإطار الحالي. يرجى تفعيل ملفات تعريف الارتباط أو فتح التطبيق في نافذة مستقلة.';
  }
  if (raw.includes('Pending promise was never set') || raw.includes('internal-error')) {
    return 'حدث تعارض مؤقت أثناء فتح نافذة المصادقة. يرجى الضغط على زر الدخول مرة أخرى.';
  }
  if (raw.includes('unauthorized-domain')) {
    return 'هذا النطاق غير مضاف في قائمة النطاقات المصرح بها في إعدادات Firebase Authentication.';
  }
  return `تعذر تسجيل الدخول: ${raw}`;
}

interface SignInScreenProps {
  externalError?: string;
  onError: (msg: string) => void;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({ externalError = '', onError }) => {
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState('');
  const inFlightRef = useRef(false);

  useEffect(() => {
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const msg =
        event.reason instanceof Error ? event.reason.message : String(event.reason ?? '');
      if (msg.includes('Pending promise was never set')) {
        event.preventDefault();
        inFlightRef.current = false;
        setLoading(false);
        if (!auth.currentUser) {
          const friendly = formatAuthErrorAr(event.reason);
          setLocalError(friendly);
          onError(friendly);
        }
      }
    };
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => window.removeEventListener('unhandledrejection', handleUnhandledRejection);
  }, [onError]);

  const handleGoogleSignIn = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setLocalError('');
    onError('');
    try {
      const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      if (cred?.accessToken) {
        setGoogleCalendarAccessToken(cred.accessToken);
      }
    } catch (err) {
      const msg = formatAuthErrorAr(err);
      setLocalError(msg);
      onError(msg);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const displayError = localError || externalError;

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-900 dark:text-slate-100 transition-colors"
    >
      <div className="max-w-4xl w-full flex justify-end mb-3">
        <AppearanceControls />
      </div>
      <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="p-8 md:p-10 flex flex-col justify-between bg-slate-900 dark:bg-slate-950 text-white border-b md:border-b-0 md:border-l border-slate-800">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Scale className="w-7 h-7 text-amber-400" />
              <span className="text-lg font-bold tracking-tight">المساعد القانوني اليمني</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold leading-snug text-balance">
              منصة العمل القانوني الذكية للمحامين ومكاتب المحاماة في الجمهورية اليمنية
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              إدارة معزولة وآمنة للمكاتب والموكلين والقضايا، مكتبة تشريعات يمنية موثقة، محرك بحث
              قانوني مدعوم بالذكاء الاصطناعي متعدد الوكلاء، ومحرر عرائض ومذكرات مع مزامنة هجينة.
            </p>
          </div>
          <div className="pt-8 border-t border-slate-800 space-y-2 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <span>عزل كامل لبيانات كل مكتب محاماة وصلاحيات دقيقة للأدوار</span>
            </div>
            <p className="text-slate-400">
              كافة المخرجات الذكية تظل مسودات استرشادية ولا تُعتمد إلا بقرار المحامي وتوقيعه.
            </p>
          </div>
        </div>

        <div className="p-8 md:p-10 flex flex-col justify-center space-y-6">
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">تسجيل الدخول إلى المنصة</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              استخدم حساب Google الموثق للدخول إلى مكتبك أو تأسيس مكتب محاماة جديد.
            </p>
          </div>

          {displayError && (
            <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg leading-relaxed">
              {displayError}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full py-3 px-4 bg-slate-900 hover:bg-slate-800 dark:bg-amber-700 dark:hover:bg-amber-600 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-3 whitespace-nowrap"
          >
            <span>{loading ? 'جارٍ التحقق من الحساب...' : 'الدخول عبر حساب Google'}</span>
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <p>الحماية المطبقة: تحقق من البريد الإلكتروني · عزل المكاتب · سجل تدقيق أمني · MFA اختياري</p>
          </div>
        </div>
      </div>
    </div>
  );
};

interface FirmOnboardingProps {
  uid: string;
  email: string;
  displayName: string;
  pendingInvites: FirmInvite[];
  onFirmReady: (firmId: string) => void;
  onSignOut: () => void;
}

export const FirmOnboarding: React.FC<FirmOnboardingProps> = ({
  uid,
  email,
  displayName,
  pendingInvites,
  onFirmReady,
  onSignOut,
}) => {
  const [mode, setMode] = useState<'create' | 'join'>(
    pendingInvites.length > 0 ? 'join' : 'create'
  );
  const [firmName, setFirmName] = useState('');
  const [city, setCity] = useState('صنعاء');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [inviteCode, setInviteCode] = useState(pendingInvites[0]?.inviteCode ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleCreateFirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (firmName.trim().length < 2 || city.trim().length < 2) {
      setError('يرجى إدخال اسم مكتب محاماة والمدينة (حرفين على الأقل لكل حقل).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const firm = await createLawFirm({
        ownerUid: uid,
        ownerEmail: email,
        ownerName: displayName,
        firmName,
        city,
        licenseNumber,
        phone,
        address,
      });
      onFirmReady(firm.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء المكتب.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinInvite = async (codeToUse: string) => {
    if (!codeToUse.trim()) {
      setError('يرجى إدخال رمز الدعوة.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const firmId = await acceptFirmInvite({
        inviteCode: codeToUse.trim(),
        uid,
        email,
        displayName,
      });
      onFirmReady(firmId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قبول الدعوة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 py-10 px-4 text-slate-900 dark:text-slate-100 transition-colors">
      <div className="max-w-2xl mx-auto flex justify-end mb-3">
        <AppearanceControls />
      </div>
      <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">تهيئة مساحة العمل القانونية</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              مرحباً {displayName} · {email}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            تسجيل الخروج
          </button>
        </div>

        <div className="flex items-center gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setMode('create')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors flex items-center gap-2 whitespace-nowrap ${
              mode === 'create'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>تأسيس مكتب محاماة جديد</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('join')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors flex items-center gap-2 whitespace-nowrap ${
              mode === 'join'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            <span>الانضمام بدعوة مكتب</span>
          </button>
        </div>

        {error && (
          <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
            {error}
          </div>
        )}

        {mode === 'create' ? (
          <form onSubmit={handleCreateFirm} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  اسم مكتب المحاماة *
                </label>
                <input
                  type="text"
                  required
                  value={firmName}
                  onChange={(e) => setFirmName(e.target.value)}
                  placeholder="مثال: مكتب العدالة للمحاماة والاستشارات"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">المدينة / المحافظة *</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="صنعاء / عدن / تعز / حضرموت..."
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">رقم القيد النقابي</label>
                <input
                  type="text"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="اختياري"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">رقم الهاتف</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="77xxxxxxx"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">العنوان</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="الشارع، المبنى، الدور..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 text-sm font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60 transition-colors"
            >
              {busy ? 'جارٍ تأسيس المكتب...' : 'تأسيس المكتب والدخول بصلاحية مالك المكتب'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {pendingInvites.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">دعوات معلقة لحسابك:</p>
                {pendingInvites.map((inv) => (
                  <div
                    key={inv.inviteCode}
                    className="flex items-center justify-between p-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800/70"
                  >
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{inv.firmName}</p>
                      <p className="text-slate-600 dark:text-slate-400">
                        الدور المقترح: {ROLE_LABELS_AR[inv.role]} · الرمز:{' '}
                        <span className="font-mono-num">{inv.inviteCode}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleJoinInvite(inv.inviteCode)}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
                    >
                      قبول وانضمام
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 pt-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                أو أدخل رمز الدعوة يدوياً:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="INV_XXXXXXXX"
                  className="flex-1 px-3 py-2 text-sm font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleJoinInvite(inviteCode)}
                  className="px-4 py-2 text-sm font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 whitespace-nowrap"
                >
                  انضمام للمكتب
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface MfaGateProps {
  profile: UserProfile;
  onVerified: () => void;
  onSignOut: () => void;
}

export const MfaGate: React.FC<MfaGateProps> = ({ profile, onVerified, onSignOut }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const hashed = await sha256Hex(`${profile.uid}:${pin.trim()}`);
    if (hashed === profile.mfaPinHash) {
      onVerified();
    } else {
      setError('رمز التحقق الثنائي (MFA) غير صحيح.');
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-900 dark:text-slate-100 transition-colors">
      <div className="max-w-md w-full flex justify-end mb-3">
        <AppearanceControls />
      </div>
      <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-amber-800 dark:text-amber-400" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">التحقق الثنائي لحماية المكتب (MFA)</h1>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          تم تفعيل رمز الحماية الثنائي لحساب ({profile.email}). أدخل رمز PIN الخاص بك للمتابعة.
        </p>
        {error && (
          <div className="p-2.5 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
            {error}
          </div>
        )}
        <form onSubmit={handleCheck} className="space-y-4">
          <input
            type="password"
            inputMode="numeric"
            required
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="أدخل رمز PIN المكون من 4 إلى 8 أرقام"
            className="w-full px-3 py-2 text-sm font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
          />
          <div className="flex items-center justify-between gap-3">
            <button
              type="submit"
              className="flex-1 py-2.5 px-4 text-sm font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
            >
              تأكيد الدخول
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="py-2.5 px-4 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              خروج
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
