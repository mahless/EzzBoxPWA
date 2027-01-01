import React, { useState, useEffect, useMemo } from 'react';
import { Button, Card, Select } from '../components/UI';
import { useLanguage } from '../context/LanguageContext';
import { useGlobalModal } from '../context/GlobalModalContext';
import { apiService } from '../services/apiService';
import { CheckCircle2, XCircle, ArrowRight, LayoutList } from 'lucide-react';
import { useBackButton } from '../hooks/useBackButton';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { getCairoCurrentMonth, getCairoCurrentYear } from '../utils/dateUtils';
import { prefetchComprehensiveReport } from '../utils/comprehensiveReportCache';
import { ComprehensiveReport } from './ComprehensiveReport';

interface ReportsPageProps {
  onBack: () => void;
}

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export const ReportsPage = ({ onBack }: ReportsPageProps) => {
  const { t } = useLanguage();
  const { currentUser } = useAuth();
  const { users, dataVersion } = useData();
  const { showError } = useGlobalModal();

  const isLeader = currentUser?.role === 'leader';
  const collectors = useMemo(() => users.filter((u) => u.role === 'collector'), [users]);

  const currentYear = getCairoCurrentYear();
  const years = useMemo(
    () => Array.from({ length: 6 }, (_, i) => currentYear - 1 + i),
    [currentYear]
  );

  const [month, setMonth] = useState<number>(getCairoCurrentMonth());
  const [year, setYear] = useState<number>(currentYear);
  const [selectedCollector, setSelectedCollector] = useState<string>(
    isLeader ? '' : currentUser?.id || ''
  );

  const [loading, setLoading] = useState(false);
  const [reportData, setReportData] = useState<{ paid: any[]; notPaid: any[] } | null>(null);
  const [showComprehensive, setShowComprehensive] = useState(false);

  useEffect(() => {
    if (isLeader && !selectedCollector && collectors.length > 0) {
      setSelectedCollector(collectors[0].id);
    } else if (!isLeader && currentUser?.id && selectedCollector !== currentUser.id) {
      setSelectedCollector(currentUser.id);
    }
  }, [isLeader, collectors, selectedCollector, currentUser?.id]);

  // Preload comprehensive report silently so it opens instantaneously when tapped
  useEffect(() => {
    if (!currentUser?.id) return;
    const userKey = `${currentUser.id}:${currentUser.role}`;
    prefetchComprehensiveReport(userKey, dataVersion);
  }, [currentUser?.id, currentUser?.role, dataVersion]);

  useBackButton(() => {
    if (document.querySelector('[role="alertdialog"]')) return false;
    if (showComprehensive) {
      setShowComprehensive(false);
      return true;
    }
    onBack();
    return true;
  }, [onBack, showComprehensive]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLeader && !selectedCollector) {
      showError('يرجى اختيار محصل أولاً.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiService.getReport(month, year, selectedCollector);
      if (res?.status === 'success' && res.data) {
        setReportData(res.data);
      } else {
        showError(res?.message || 'تعذر إنشاء التقرير.');
      }
    } catch (err: any) {
      showError(err?.message || 'تعذر الاتصال بالخادم.');
    } finally {
      setLoading(false);
    }
  };

  if (showComprehensive) {
    return <ComprehensiveReport onBack={() => setShowComprehensive(false)} />;
  }

  return (
    <div className="fixed inset-0 z-[500] bg-[#F4F6F9] flex flex-col">
      <header
        className="shrink-0 bg-white border-b border-[#E5E9F0] z-10"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-5xl mx-auto w-full min-h-[64px] px-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('back')}
            className="w-12 h-12 -ms-1 rounded-xl border border-[#E5E9F0] bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-slate-700 cursor-pointer"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
          <h2 className="text-lg font-extrabold text-slate-900">{t('reports')}</h2>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto scroll-container">
        <div className="max-w-5xl mx-auto w-full p-4 pb-[calc(80px+env(safe-area-inset-bottom))] flex flex-col gap-4 animate-[fadeIn_0.2s_ease-out]">
          <Card>
            <form onSubmit={handleGenerate} className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label={t('month')}
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  options={ARABIC_MONTHS.map((name, idx) => ({
                    value: String(idx + 1),
                    label: `${idx + 1} - ${name}`,
                  }))}
                />
                <Select
                  label={t('year')}
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  options={years.map((y) => ({ value: String(y), label: String(y) }))}
                />
              </div>

              {isLeader && (
                <Select
                  label={t('collector')}
                  value={selectedCollector}
                  onChange={(e) => setSelectedCollector(e.target.value)}
                  options={
                    collectors.length > 0
                      ? collectors.map((c) => ({ value: c.id, label: c.name }))
                      : [{ value: '', label: 'لا يوجد محصلين' }]
                  }
                />
              )}

              <Button type="submit" fullWidth loading={loading}>
                {t('generateReport')}
              </Button>

              <button
                type="button"
                onClick={() => setShowComprehensive(true)}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-xl border border-dashed border-[#1D4ED8]/40 bg-blue-50/60 hover:bg-blue-50 text-[#1D4ED8] font-bold text-sm transition-colors cursor-pointer"
              >
                <LayoutList className="w-4 h-4" />
                <span>تقرير شامل وتصدير Excel</span>
              </button>
            </form>
          </Card>

          {reportData && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-[fadeIn_0.2s_ease-out]">
              <Card className="border-emerald-200 bg-emerald-50/30">
                <h4 className="font-extrabold text-[#047857] flex items-center gap-2 mb-3 text-sm tabular-nums">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {t('paidCustomers')} ({reportData.paid.length})
                  </span>
                </h4>
                {reportData.paid.length > 0 ? (
                  <ul className="divide-y divide-emerald-100 max-h-72 overflow-y-auto no-scrollbar">
                    {reportData.paid.map((c: any) => {
                      const collectorsList = Array.isArray(c.collectedBy) ? c.collectedBy.filter(Boolean) : [];
                      const showAttribution =
                        collectorsList.length > 0 && (c.collectedByOther || collectorsList.length > 1);
                      return (
                        <li key={c.id} className="py-2 flex flex-col gap-0.5 min-w-0">
                          <span className="text-sm font-semibold text-slate-800 truncate">{c.name}</span>
                          {showAttribution && (
                            <span className="text-[11px] font-bold text-[#047857]">
                              بواسطة: {collectorsList.join('، ')}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500 py-3">{t('noPaidCustomers')}</p>
                )}
              </Card>

              <Card className="border-red-200 bg-red-50/30">
                <h4 className="font-extrabold text-[#DC2626] flex items-center gap-2 mb-3 text-sm tabular-nums">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {t('unpaidCustomers')} ({reportData.notPaid.length})
                  </span>
                </h4>
                {reportData.notPaid.length > 0 ? (
                  <ul className="divide-y divide-red-100 max-h-72 overflow-y-auto no-scrollbar">
                    {reportData.notPaid.map((c: any) => (
                      <li key={c.id} className="py-2 text-sm font-semibold text-slate-800 truncate">
                        {c.name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500 py-3">{t('allCustomersPaid')}</p>
                )}
              </Card>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
