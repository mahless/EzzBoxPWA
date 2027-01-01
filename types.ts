export type Role = 'leader' | 'collector';
export type CustomerStatus = 'pending' | 'done' | 'settled';

export interface User {
  id: string;
  password?: string; // Optional for security in state, never persisted
  role: Role;
  name: string;
  walletBalance?: number;
  monthlyCollected?: number;
}

export interface Customer {
  id: string;
  name: string;
  totalDebt: number;
  originalAmount: number;
  collectorIds: string[];
  status: CustomerStatus;
  lastPaymentAmount: number;
  lastPaymentDate?: string;
}

export type TransactionType =
  | 'collection'
  | 'handover'
  | 'expense'
  | 'new_customer'
  | 'topup'
  | 'full_settlement'
  | 'adjustment'
  | 'add_cash'
  | 'surplus'
  | 'dead_income'
  | 'dead_expense'
  | 'update_name'
  | 'delete_customer'
  | 'sys_error';

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  date: string;
  userId: string;
  customerId?: string;
  description?: string;
  meta?: {
    originalAmount?: number;
    interestRate?: number;
    profit?: number;
    expectedTxId?: string;
  };
}

export interface SystemState {
  cashBalance: number;
  marketDebt: number;
  deadBalance?: number;
  deadSpent?: number;
  managerName?: string;
}

export interface DeadCase {
  id: string;
  name: string;
  totalDispensed: number;
  status: 'active' | 'inactive';
  createdAt: string;
}

export interface CollectorStats {
  id: string;
  name: string;
  readyToHandover: number;
  monthlyCollected: number;
}