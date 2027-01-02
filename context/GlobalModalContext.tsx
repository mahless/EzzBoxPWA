import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';

type ModalType = 'alert' | 'confirm' | 'success' | 'error';

interface ModalOptions {
    title?: string;
    message: string;
    type?: ModalType;
    onConfirm?: () => void;
    onCancel?: () => void;
    confirmText?: string;
    cancelText?: string;
}

interface GlobalModalContextType {
    showAlert: (message: string, title?: string) => void;
    showConfirm: (message: string, onConfirm: () => void, title?: string) => void;
    showSuccess: (message: string, title?: string) => void;
    showError: (message: string, title?: string) => void;
    showSuccessToast: () => void;
    hideModal: () => void;
    modalOptions: ModalOptions | null;
    toast: string | null;
}

const GlobalModalContext = createContext<GlobalModalContextType | undefined>(undefined);

export const GlobalModalProvider = ({ children }: { children: ReactNode }) => {
    const [modalOptions, setModalOptions] = useState<ModalOptions | null>(null);
    const [toast, setToast] = useState<string | null>(null);

    const showAlert = (message: string, title?: string) => {
        setModalOptions({ message, title, type: 'alert' });
    };

    const showConfirm = (message: string, onConfirm: () => void, title?: string) => {
        setModalOptions({
            message,
            title,
            type: 'confirm',
            onConfirm: () => {
                hideModal();
                onConfirm();
            }
        });
    };

    const showSuccess = (message: string, title?: string) => {
        setModalOptions({ message, title, type: 'success' });
    };

    const showError = (message: string, title?: string) => {
        setModalOptions({ message, title, type: 'error' });
    };

    const showSuccessToast = () => {
        setToast('تم');
    };

    useEffect(() => {
        if (toast) {
            const timer = setTimeout(() => setToast(null), 2000);
            return () => clearTimeout(timer);
        }
    }, [toast]);

    const hideModal = () => {
        setModalOptions(null);
    };

    return (
        <GlobalModalContext.Provider value={{ showAlert, showConfirm, showSuccess, showError, showSuccessToast, hideModal, modalOptions, toast }}>
            {children}
            {toast && (
                <div className="fixed inset-0 z-[1050] flex items-center justify-center pointer-events-none animate-[fadeIn_0.2s_ease-out]">
                    <div className="bg-white/95 border-2 border-green-500 text-green-600 px-10 py-6 rounded-3xl shadow-2xl flex flex-col items-center gap-2 backdrop-blur-md transform scale-110">
                        <div className="rounded-full bg-green-100 p-3">
                            <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7"></path>
                            </svg>
                        </div>
                        <span className="font-black text-2xl tracking-wider">{toast}</span>
                    </div>
                </div>
            )}
        </GlobalModalContext.Provider>
    );
};

export const useGlobalModal = () => {
    const context = useContext(GlobalModalContext);
    if (!context) throw new Error('useGlobalModal must be used within GlobalModalProvider');
    return context;
};
