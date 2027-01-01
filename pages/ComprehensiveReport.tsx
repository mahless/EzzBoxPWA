import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useGlobalModal } from '../context/GlobalModalContext';
import { useBackButton } from '../hooks/useBackButton';
import {
  AlertTriangle,
  ArrowRight,
  FileBarChart2,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  buildXlsxBytes,
  ExcelSummaryRow,
  uint8ArrayToBase64,
} from '../utils/excelExport';
import {
  ComprehensiveFundSummary,
  ComprehensiveReportCustomer,
  fetchComprehensiveReportShared,
  getCachedComprehensiveReport,
} from '../utils/comprehensiveReportCache';
import {
  formatCairoDate,
  formatCairoShortDate,
  getCairoFileDateStamp,
  parseCairoDateInput,
} from '../utils/dateUtils';
import { formatMoney, ceilMoney } from '../utils/moneyUtils';

interface ComprehensiveReportProps {
  onBack: () => void;
}

const isNativeCapacitor = (): boolean => {
  try {
    const cap = (window as any)?.Capacitor;
    return typeof cap?.isNativePlatform === 'function' && Boolean(cap.isNativePlatform());
  } catch {
    return false;
  }
};

export const ComprehensiveReport = ({ onBack }: ComprehensiveReportProps) => {
  const { customers, users, systemState, dataVersion } = useData();
  const { currentUser } = useAuth();
  const { showError } = useGlobalModal();
  const isLeader = currentUser?.role === 'leader';
  const userKey = currentUser?.id ? `${currentUser.id}:${currentUser.role}` : '';

  // Initialize synchronously from version-verified cache when already prefetched (0ms open)
  const initialCached = userKey ? getCachedComprehensiveReport(userKey, dataVersion) : null;

  const [loading, setLoading] = useState(!initialCached);
  const [exporting, setExporting] = useState(false);
  const [serverRows, setServerRows] = useState<ComprehensiveReportCustomer[] | null>(
    initialCached ? initialCached.customers : null
  );
  const [serverSummary, setServerSummary] = useState<ComprehensiveFundSummary | null>(
    initialCached ? initialCached.fundSummary : null
  );
  const [generatedAt, setGeneratedAt] = useState<string>(
    initialCached ? initialCached.generatedAt : ''
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [usingLocalFallback, setUsingLocalFallback] = useState(false);

  useBackButton(() => {
    if (document.querySelector('[role="alertdialog"]')) return false;
    onBack();
    return true;
  }, [onBack]);

  const fetchReport = useCallback(
    async (force = false) => {
      if (!force) {
        const hit = getCachedComprehensiveReport(userKey, dataVersion);
        if (hit) {
          setServerRows(hit.customers);
          setServerSummary(hit.fundSummary);
          setGeneratedAt(hit.generatedAt);
          setLoadError(null);
          setUsingLocalFallback(false);
          setLoading(false);
          return;
        }
      }

      setLoading(true);
      setLoadError(null);
      setUsingLocalFallback(false);

      const result = await fetchComprehensiveReportShared(userKey, dataVersion, force);
      if (result.ok && result.payload) {
        setServerRows(result.payload.customers);
        setServerSummary(result.payload.fundSummary);
        setGeneratedAt(result.payload.generatedAt);
        setLoadError(null);
        setUsingLocalFallback(false);
      } else {
        setLoadError(result.message || 'تعذر تحميل التقرير الشامل كاملًا من الخادم.');
      }
      setLoading(false);
    },
    [userKey, dataVersion]
  );

  useEffect(() => {
    fetchReport(false);
  }, [fetchReport]);

  const isDataReady = !loading && (serverRows !== null || usingLocalFallback);

  const sortedCustomers: ComprehensiveReportCustomer[] = useMemo(() => {
    if (!isDataReady) return [];
    const base: ComprehensiveReportCustomer[] =
      serverRows !== null
        ? serverRows
        : customers.map((c) => ({
            ...c,
            prevPaymentAmount: 0,
            prevPaymentDate: '',
          }));

    return [...base].sort((a, b) => {
      const aDate = a.lastPaymentDate ? parseCairoDateInput(a.lastPaymentDate).getTime() : 0;
      const bDate = b.lastPaymentDate ? parseCairoDateInput(b.lastPaymentDate).getTime() : 0;
      return (Number.isFinite(bDate) ? bDate : 0) - (Number.isFinite(aDate) ? aDate : 0);
    });
  }, [isDataReady, serverRows, customers]);

  const totalRemaining = useMemo(
    () => sortedCustomers.reduce((acc, c) => acc + ceilMoney(c.totalDebt > 0 ? c.totalDebt : 0), 0),
    [sortedCustomers]
  );

  const fundSummary: ComprehensiveFundSummary | null = useMemo(() => {
    if (!isLeader || !isDataReady) return null;
    if (serverRows !== null && serverSummary) return serverSummary;

    const collectorsWalletTotal = users
      .filter((u) => u.role === 'collector')
      .reduce((acc, u) => acc + ceilMoney(u.walletBalance || 0), 0);
    const cashBalance = ceilMoney(systemState.cashBalance || 0);
    const deadBalance = ceilMoney(systemState.deadBalance || 0);
    return {
      cashBalance,
      deadBalance,
      collectorsWalletTotal,
      totalRemaining,
      totalFundValue: ceilMoney(cashBalance + totalRemaining),
    };
  }, [
    isLeader,
    isDataReady,
    serverRows,
    serverSummary,
    users,
    systemState.cashBalance,
    systemState.deadBalance,
    totalRemaining,
  ]);

  const formattedGeneratedAt = useMemo(
    () => formatCairoDate(generatedAt || new Date().toISOString()),
    [generatedAt]
  );

  const handleUseLocalFallback = () => {
    setUsingLocalFallback(true);
    setGeneratedAt(new Date().toISOString());
    setLoadError(null);
  };

  const handleExportExcel = async () => {
    if (!isDataReady || sortedCustomers.length === 0) return;
    setExporting(true);
    try {
      const maxNameLen = sortedCustomers.reduce(
        (max, c) => Math.max(max, (c.name || '').length),
        12
      );

      const columns = [
        { header: 'اسم العميل', width: Math.min(42, maxNameLen + 6), styleIndex: 0 },
        { header: 'آخر قسط دفعه', width: 16, styleIndex: 2 },
        { header: 'تاريخ آخر قسط', width: 20, styleIndex: 0 },
        { header: 'القسط قبل الأخير', width: 16, styleIndex: 2 },
        { header: 'تاريخ القسط قبل الأخير', width: 22, styleIndex: 0 },
        { header: 'المبلغ المتبقي حالياً', width: 20, styleIndex: 3 },
      ];

      const rows = sortedCustomers.map((c) => [
        c.name || '',
        c.lastPaymentAmount > 0 ? ceilMoney(c.lastPaymentAmount) : '',
        formatCairoShortDate(c.lastPaymentDate),
        c.prevPaymentAmount > 0 ? ceilMoney(c.prevPaymentAmount) : '',
        c.prevPaymentDate ? formatCairoShortDate(c.prevPaymentDate) : '-',
        c.totalDebt > 0 ? ceilMoney(c.totalDebt) : 0,
      ]);

      const summaryRows: ExcelSummaryRow[] = [
        { label: 'ملخص حالة الصندوق وقت التقرير', value: '', isHeader: true },
        { label: 'إجمالي المتبقي في السوق', value: totalRemaining, tone: 'danger' },
      ];

      if (isLeader && fundSummary) {
        summaryRows.push(
          { label: 'كاش الصندوق الحالي', value: fundSummary.cashBalance, tone: 'success' },
          {
            label: 'إجمالي قيمة الصندوق (الكاش + ديون السوق)',
            value: fundSummary.totalFundValue,
            tone: 'primary',
          },
          {
            label: 'عُهد المحصلين (غير المورّدة)',
            value: fundSummary.collectorsWalletTotal,
            tone: 'warning',
          },
          {
            label: 'رصيد حالات الوفاة (مضمّن في الكاش)',
            value: fundSummary.deadBalance,
            tone: 'default',
          }
        );
      }

      summaryRows.push({
        label: 'تاريخ ووقت إصدار التقرير',
        value: formattedGeneratedAt,
        tone: 'muted',
      });

      const xlsxBytes = buildXlsxBytes(
        'التقرير الشامل',
        columns,
        rows,
        {
          label: `الإجمالي (${sortedCustomers.length} عميل)`,
          sumColumnIndex: 5,
          sumValue: totalRemaining,
        },
        summaryRows
      );

      const fileName = `التقرير_الشامل_${getCairoFileDateStamp()}.xlsx`;

      if (isNativeCapacitor()) {
        const base64Data = uint8ArrayToBase64(xlsxBytes);
        await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
        });
        const fileUri = await Filesystem.getUri({
          path: fileName,
          directory: Directory.Cache,
        });
        await Share.share({
          title: 'التقرير الشامل لحالة الصندوق',
          url: fileUri.uri,
          dialogTitle: 'حفظ / مشاركة ملف الإكسيل',
        });
      } else {
        const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        const copy = new Uint8Array(xlsxBytes.byteLength);
        copy.set(xlsxBytes);
        const blob = new Blob([copy.buffer], { type: mimeType });

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
    } catch (err) {
      console.error('Excel export failed:', err);
      showError('حدث خطأ أثناء تصدير ملف الإكسيل');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[600] bg-[#F4F6F9] flex flex-col">
      <header
        className="shrink-0 bg-white border-b border-[#E5E9F0] z-20"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-5xl mx-auto w-full px-4 py-3 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="رجوع"
              className="w-12 h-12 -ms-1 rounded-xl border border-[#E5E9F0] bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <FileBarChart2 className="hidden sm:block w-5 h-5 text-[#1D4ED8] shrink-0" />
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-900 truncate">التقرير الشامل</h2>
                <p className="text-xs text-slate-500 font-medium tabular-nums truncate">
                  {loading
                    ? 'جاري التحميل...'
                    : isDataReady
                    ? `${sortedCustomers.length} عميل`
                    : 'بانتظار البيانات الكاملة'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => fetchReport(true)}
              disabled={loading}
              aria-label="تحديث التقرير"
              className="w-12 h-12 rounded-xl border border-[#E5E9F0] bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-slate-600 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting || !isDataReady || sortedCustomers.length === 0}
              className="min-h-[48px] flex items-center gap-1.5 px-3.5 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-xs font-bold transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              <span>{exporting ? 'جاري التصدير...' : 'Excel'}</span>
            </button>
          </div>

          {isDataReady && (
            <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#1D4ED8]">
                {isLeader && fundSummary ? 'إجمالي قيمة الصندوق' : 'إجمالي المتبقي'}
              </span>
              <span className="text-base font-extrabold text-[#1D4ED8] tabular-nums">
                {formatMoney(isLeader && fundSummary ? fundSummary.totalFundValue : totalRemaining)}
              </span>
            </div>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto scroll-container">
        <div className="max-w-5xl mx-auto w-full px-4 py-4 pb-[calc(60px+env(safe-area-inset-bottom))] flex flex-col gap-4">
          {loading ? (
            <div
              role="status"
              aria-live="polite"
              className="bg-white rounded-2xl border border-[#E5E9F0] flex flex-col items-center justify-center text-center px-6 py-24 gap-4"
            >
              <Loader2 className="w-10 h-10 text-[#1D4ED8] animate-spin" />
              <div className="space-y-1.5">
                <p className="text-base font-extrabold text-slate-900">
                  جاري تحميل التقرير الشامل كاملًا...
                </p>
                <p className="text-xs font-medium text-slate-500 leading-relaxed max-w-xs mx-auto">
                  يتم تجهيز آخر دفعتين لجميع العملاء وحالة الصندوق بدقة، يرجى الانتظار وعدم الإغلاق.
                </p>
              </div>
            </div>
          ) : !isDataReady && loadError ? (
            <div
              role="alert"
              className="bg-white rounded-2xl border border-amber-200 flex flex-col items-center justify-center text-center px-6 py-16 gap-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-[#B45309]">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-sm">
                <h3 className="text-base font-extrabold text-slate-900">
                  تعذر جلب التقرير الكامل
                </h3>
                <p className="text-xs font-medium text-slate-600 leading-relaxed">{loadError}</p>
              </div>
              <div className="w-full max-w-xs flex flex-col gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => fetchReport(true)}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-blue-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>إعادة المحاولة</span>
                </button>
                <button
                  type="button"
                  onClick={handleUseLocalFallback}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#F4F6F9] hover:bg-slate-200/70 border border-[#E5E9F0] text-slate-700 text-xs font-bold cursor-pointer"
                >
                  عرض نسخة سريعة من البيانات المحلية
                </button>
              </div>
            </div>
          ) : (
            <>
              {usingLocalFallback && (
                <div className="bg-amber-50 border border-amber-200 text-[#B45309] rounded-2xl p-3 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2 text-xs font-bold leading-relaxed min-w-0">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      يُعرض التقرير من البيانات المحلية مؤقتاً (بدون القسط قبل الأخير). أعد المحاولة لجلب البيانات الكاملة من الخادم.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchReport(true)}
                    className="min-h-[48px] px-3 rounded-xl bg-white border border-amber-200 text-xs font-bold shrink-0 cursor-pointer"
                  >
                    إعادة
                  </button>
                </div>
              )}

              {sortedCustomers.length === 0 ? (
                <div className="bg-white rounded-2xl border border-[#E5E9F0] flex flex-col items-center justify-center py-20 text-slate-400">
                  <FileBarChart2 className="w-12 h-12 mb-3 opacity-30" />
                  <p className="text-sm font-bold">لا يوجد عملاء</p>
                </div>
              ) : (
                <>
                  {/* Horizontally scrollable 6-column table with sticky customer name column */}
                  <div className="bg-white rounded-2xl border border-[#E5E9F0] overflow-hidden">
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-[#E5E9F0] flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500">
                        اسحب الجدول أفقياً لعرض جميع الأعمدة (6 أعمدة)
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] border-collapse text-right">
                        <thead>
                          <tr className="bg-[#F4F6F9] border-b border-[#E5E9F0]">
                            <th className="sticky right-0 z-10 bg-[#F4F6F9] px-3 py-3 text-xs font-bold text-slate-700 border-l border-[#E5E9F0] whitespace-nowrap">
                              اسم العميل
                            </th>
                            <th className="px-3 py-3 text-xs font-bold text-slate-600 text-center whitespace-nowrap">
                              آخر قسط
                            </th>
                            <th className="px-3 py-3 text-xs font-bold text-slate-600 text-center whitespace-nowrap">
                              تاريخه
                            </th>
                            <th className="px-3 py-3 text-xs font-bold text-slate-600 text-center whitespace-nowrap">
                              قبل الأخير
                            </th>
                            <th className="px-3 py-3 text-xs font-bold text-slate-600 text-center whitespace-nowrap">
                              تاريخه
                            </th>
                            <th className="px-3 py-3 text-xs font-bold text-slate-600 text-center whitespace-nowrap">
                              المتبقي
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E9F0]">
                          {sortedCustomers.map((customer) => (
                            <tr key={customer.id} className="hover:bg-slate-50/70">
                              <td className="sticky right-0 z-10 bg-white px-3 py-3 text-sm font-bold text-slate-900 border-l border-[#E5E9F0] max-w-[138px] sm:max-w-[200px] truncate">
                                {customer.name}
                              </td>
                              <td className="px-3 py-3 text-xs font-semibold text-slate-700 text-center tabular-nums whitespace-nowrap">
                                {customer.lastPaymentAmount > 0
                                  ? formatMoney(customer.lastPaymentAmount)
                                  : '-'}
                              </td>
                              <td className="px-3 py-3 text-[11px] font-medium text-slate-500 text-center whitespace-nowrap">
                                {formatCairoShortDate(customer.lastPaymentDate)}
                              </td>
                              <td className="px-3 py-3 text-xs font-semibold text-slate-700 text-center tabular-nums whitespace-nowrap">
                                {customer.prevPaymentAmount > 0
                                  ? formatMoney(customer.prevPaymentAmount)
                                  : '-'}
                              </td>
                              <td className="px-3 py-3 text-[11px] font-medium text-slate-500 text-center whitespace-nowrap">
                                {customer.prevPaymentDate
                                  ? formatCairoShortDate(customer.prevPaymentDate)
                                  : '-'}
                              </td>
                              <td
                                className={`px-3 py-3 text-xs font-extrabold text-center tabular-nums whitespace-nowrap ${
                                  customer.totalDebt > 0 ? 'text-[#DC2626]' : 'text-slate-400'
                                }`}
                              >
                                {customer.totalDebt > 0 ? formatMoney(customer.totalDebt) : '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Fund Snapshot Summary Card */}
                  <section className="bg-white rounded-2xl border border-[#E5E9F0] overflow-hidden">
                    <div className="bg-blue-50 border-b border-blue-100 px-4 py-3">
                      <h3 className="text-sm font-extrabold text-[#1D4ED8]">
                        ملخص حالة الصندوق وقت التقرير
                      </h3>
                    </div>
                    <div className="divide-y divide-[#E5E9F0]">
                      <SummaryRow
                        label="إجمالي المتبقي في السوق"
                        value={formatMoney(totalRemaining)}
                        tone="danger"
                      />
                      {isLeader && fundSummary && (
                        <>
                          <SummaryRow
                            label="كاش الصندوق الحالي"
                            value={formatMoney(fundSummary.cashBalance)}
                            tone="success"
                          />
                          <SummaryRow
                            label="إجمالي قيمة الصندوق (الكاش + ديون السوق)"
                            value={formatMoney(fundSummary.totalFundValue)}
                            tone="primary"
                            highlight
                          />
                          <SummaryRow
                            label="عُهد المحصلين (غير المورّدة)"
                            value={formatMoney(fundSummary.collectorsWalletTotal)}
                            tone="warning"
                          />
                          <SummaryRow
                            label="رصيد حالات الوفاة (مضمّن في الكاش)"
                            value={formatMoney(fundSummary.deadBalance)}
                            tone="default"
                          />
                        </>
                      )}
                      <div className="px-4 py-3 flex items-center justify-between gap-3 bg-slate-50/80">
                        <span className="text-xs font-bold text-slate-500">
                          تاريخ ووقت إصدار التقرير
                        </span>
                        <span className="text-xs font-bold text-slate-700 tabular-nums" dir="rtl">
                          {formattedGeneratedAt}
                        </span>
                      </div>
                    </div>
                  </section>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const SummaryRow = ({
  label,
  value,
  tone = 'default',
  highlight = false,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'primary' | 'success' | 'danger' | 'warning';
  highlight?: boolean;
}) => {
  const toneClass = {
    default: 'text-slate-900',
    primary: 'text-[#1D4ED8]',
    success: 'text-[#047857]',
    danger: 'text-[#DC2626]',
    warning: 'text-[#B45309]',
  }[tone];

  return (
    <div
      className={`px-4 py-3 flex items-center justify-between gap-3 ${
        highlight ? 'bg-blue-50/50' : ''
      }`}
    >
      <span className="text-xs font-bold text-slate-700">{label}</span>
      <span className={`text-sm font-extrabold tabular-nums whitespace-nowrap ${toneClass}`}>
        {value}
      </span>
    </div>
  );
};
