import { Transaction } from '../types';

export interface TxDisplayMeta {
  label: string;
  sign: '+' | '-' | '±' | '';
  tone: 'success' | 'danger' | 'primary' | 'warning' | 'neutral';
  hidden?: boolean;
}

const TX_META_MAP: Record<string, TxDisplayMeta> = {
  collection: { label: 'تحصيل', sign: '-', tone: 'success' },
  handover: { label: 'توريد نقدية', sign: '+', tone: 'primary' },
  expense: { label: 'مصروفات', sign: '-', tone: 'danger' },
  add_cash: { label: 'إيداع نقدي', sign: '+', tone: 'success' },
  surplus: { label: 'فائض/إكرامية سداد', sign: '+', tone: 'warning' },
  new_customer: { label: 'قرض جديد', sign: '+', tone: 'primary' },
  topup: { label: 'زيادة دين', sign: '+', tone: 'warning' },
  full_settlement: { label: 'تسوية كلية', sign: '-', tone: 'warning' },
  adjustment: { label: 'تعديل مديونية', sign: '±', tone: 'danger' },
  dead_income: { label: 'وارد حالات الوفاة', sign: '+', tone: 'success' },
  dead_expense: { label: 'منصرف حالات الوفاة', sign: '-', tone: 'danger' },
  update_name: { label: 'تعديل اسم عميل', sign: '', tone: 'neutral' },
  delete_customer: { label: 'حذف عميل', sign: '', tone: 'neutral', hidden: true },
  sys_error: { label: 'خطأ نظام', sign: '', tone: 'neutral', hidden: true },
};

export function getTxDisplayMeta(type: Transaction['type'] | string): TxDisplayMeta {
  return (
    TX_META_MAP[type] || {
      label: 'عملية مالية',
      sign: '',
      tone: 'neutral',
    }
  );
}

export function isHiddenTx(type: Transaction['type'] | string): boolean {
  return Boolean(TX_META_MAP[type]?.hidden);
}

export function getTxToneTextClass(tone: TxDisplayMeta['tone']): string {
  switch (tone) {
    case 'success':
      return 'text-[#047857]';
    case 'danger':
      return 'text-[#DC2626]';
    case 'primary':
      return 'text-[#1D4ED8]';
    case 'warning':
      return 'text-[#B45309]';
    default:
      return 'text-slate-700';
  }
}

export function getTxToneBgClass(tone: TxDisplayMeta['tone']): string {
  switch (tone) {
    case 'success':
      return 'bg-emerald-50 text-[#047857] border-emerald-200/70';
    case 'danger':
      return 'bg-red-50 text-[#DC2626] border-red-200/70';
    case 'primary':
      return 'bg-blue-50 text-[#1D4ED8] border-blue-200/70';
    case 'warning':
      return 'bg-amber-50 text-[#B45309] border-amber-200/70';
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200/70';
  }
}

export function getTxDotClass(tone: TxDisplayMeta['tone']): string {
  switch (tone) {
    case 'success':
      return 'bg-[#047857]';
    case 'danger':
      return 'bg-[#DC2626]';
    case 'primary':
      return 'bg-[#1D4ED8]';
    case 'warning':
      return 'bg-[#B45309]';
    default:
      return 'bg-slate-400';
  }
}
