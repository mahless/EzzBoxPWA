import React, { useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { useGlobalModal } from '../context/GlobalModalContext';
import { useBackButton } from '../hooks/useBackButton';
import { ArrowRight, FileBarChart2, FileSpreadsheet, Loader2 } from 'lucide-react';
import { Customer } from '../types';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { buildXlsxBytes, uint8ArrayToBase64 } from '../utils/excelExport';
import {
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
  const { customers } = useData();
  const { showError } = useGlobalModal();
  const [exporting, setExporting] = useState(false);

  useBackButton(() => {
    onBack();
    return true;
  }, [onBack]);

  const sortedCustomers: Customer[] = useMemo(() => {
    return [...customers].sort((a, b) => {
      const aDate = a.lastPaymentDate ? parseCairoDateInput(a.lastPaymentDate).getTime() : 0;
      const bDate = b.lastPaymentDate ? parseCairoDateInput(b.lastPaymentDate).getTime() : 0;
      return (Number.isFinite(bDate) ? bDate : 0) - (Number.isFinite(aDate) ? aDate : 0);
    });
  }, [customers]);

  const totalRemaining = useMemo(
    () => customers.reduce((acc, c) => acc + ceilMoney(c.totalDebt || 0), 0),
    [customers]
  );

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const maxNameLen = sortedCustomers.reduce(
        (max, c) => Math.max(max, (c.name || '').length),
        12
      );

      const columns = [
        { header: 'اسم العميل', width: Math.min(45, maxNameLen + 6), styleIndex: 0 },
        { header: 'آخر قسط دفعه', width: 18, styleIndex: 2 },
        { header: 'تاريخ آخر قسط', width: 22, styleIndex: 0 },
        { header: 'المبلغ المتبقي حالياً', width: 22, styleIndex: 3 },
      ];

      const rows = sortedCustomers.map((c) => [
        c.name || '',
        c.lastPaymentAmount > 0 ? ceilMoney(c.lastPaymentAmount) : '',
        formatCairoShortDate(c.lastPaymentDate),
        c.totalDebt > 0 ? ceilMoney(c.totalDebt) : 0,
      ]);

      const xlsxBytes = buildXlsxBytes('التقرير الشامل', columns, rows, {
        label: `الإجمالي (${customers.length} عميل)`,
        sumColumnIndex: 3,
        sumValue: totalRemaining,
      });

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
          title: 'التقرير الشامل لعملاء الصندوق',
          url: fileUri.uri,
          dialogTitle: 'حفظ / مشاركة ملف الإكسيل',
        });
      } else {
        const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        const copy = new Uint8Array(xlsxBytes.byteLength);
        copy.set(xlsxBytes);
        const blob = new Blob([copy.buffer], { type: mimeType });

        // Try native browser download directly (most reliable across desktop & mobile PWAs)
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
        className="shrink-0 bg-white border-b border-[#E5E9F0] z-10"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-5xl mx-auto w-full px-4 py-3 flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="رجوع"
              className="w-12 h-12 -ms-1 rounded-xl border border-[#E5E9F0] bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <FileBarChart2 className="w-5 h-5 text-[#1D4ED8] shrink-0" />
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-900 truncate">التقرير الشامل</h2>
                <p className="text-xs text-slate-500 font-medium tabular-nums">
                  {customers.length} عميل
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting || customers.length === 0}
              className="min-h-[44px] flex items-center gap-1.5 px-3.5 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-xs font-bold transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              <span>{exporting ? 'جاري التصدير...' : 'تصدير Excel'}</span>
            </button>
          </div>

          <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-2.5 flex items-center justify-between">
            <span className="text-xs font-bold text-[#1D4ED8]">إجمالي المتبقي</span>
            <span className="text-base font-extrabold text-[#1D4ED8] tabular-nums">
              {formatMoney(totalRemaining)}
            </span>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto scroll-container">
        <div className="max-w-5xl mx-auto w-full px-4 py-4 pb-[calc(60px+env(safe-area-inset-bottom))]">
          {customers.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E5E9F0] flex flex-col items-center justify-center py-20 text-slate-400">
              <FileBarChart2 className="w-12 h-12 mb-3 opacity-30" />
              <p className="text-sm font-bold">لا يوجد عملاء</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-[#E5E9F0] overflow-hidden">
              <div className="bg-[#F4F6F9] border-b border-[#E5E9F0] grid grid-cols-[1fr_72px_96px_84px] gap-2 px-3.5 py-3">
                <span className="text-xs font-bold text-slate-600">اسم العميل</span>
                <span className="text-xs font-bold text-slate-600 text-center">آخر قسط</span>
                <span className="text-xs font-bold text-slate-600 text-center">التاريخ</span>
                <span className="text-xs font-bold text-slate-600 text-center">المتبقي</span>
              </div>

              <div className="divide-y divide-[#E5E9F0]">
                {sortedCustomers.map((customer) => (
                  <div
                    key={customer.id}
                    className="grid grid-cols-[1fr_72px_96px_84px] gap-2 px-3.5 py-3 items-center"
                  >
                    <span className="text-sm font-bold truncate text-slate-900">
                      {customer.name}
                    </span>
                    <span className="text-xs font-semibold text-slate-600 text-center tabular-nums">
                      {customer.lastPaymentAmount > 0 ? formatMoney(customer.lastPaymentAmount) : '-'}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500 text-center leading-tight">
                      {formatCairoShortDate(customer.lastPaymentDate)}
                    </span>
                    <span
                      className={`text-xs font-extrabold text-center tabular-nums ${
                        customer.totalDebt > 0 ? 'text-[#DC2626]' : 'text-slate-400'
                      }`}
                    >
                      {customer.totalDebt > 0 ? formatMoney(customer.totalDebt) : '-'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
