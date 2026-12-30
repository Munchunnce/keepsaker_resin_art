import { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import axiosInstance from '../../services/axiosInstance';

const WEAK_PINS = new Set([
    '000000', '111111', '222222', '333333', '444444',
    '555555', '666666', '777777', '888888', '999999',
    '123456', '654321', '012345', '543210', '987654',
    '121212', '112233', '111222', '123123', '000111',
]);

const isWeakPin = (pin) =>
    WEAK_PINS.has(pin) ||
    /^(\d)\1{5}$/.test(pin) ||
    '0123456789'.includes(pin) ||
    '9876543210'.includes(pin);

// Reusable 6-Box Masked Numeric Input (Apple Pay / CRED Style — Autofill & Backspace Hardened)
const SixDigitBoxes = ({
    value = '',
    onChange,
    masked = true,
    disabled = false,
    autoFocus = false,
    labelPrefix = 'PIN'
}) => {
    const inputsRef = useRef([]);

    useEffect(() => {
        if (autoFocus && inputsRef.current[0]) {
            inputsRef.current[0].focus();
        }
    }, [autoFocus]);

    const safeValue = typeof value === 'string' ? value.replace(/\D/g, '').slice(0, 6) : '';
    const digits = Array.from({ length: 6 }, (_, i) => safeValue[i] || '');

    const handleFocus = (index) => {
        // Cursor kabhi bhi empty gap ke aage na jaye — hamesha next valid slot par land kare
        if (index > safeValue.length) {
            const targetIdx = Math.min(safeValue.length, 5);
            inputsRef.current[targetIdx]?.focus();
        }
    };

    const handleChange = (index, rawVal) => {
        const clean = rawVal.replace(/\D/g, '');
        if (!clean) {
            const next = digits.map((d, idx) => (idx === index ? '' : d)).join('');
            onChange(next);
            return;
        }

        // Full 6-digit autofill ya paste
        if (clean.length >= 6) {
            const pasted = clean.slice(0, 6);
            onChange(pasted);
            inputsRef.current[5]?.focus();
            return;
        }

        // Multi-digit partial autofill / drag-drop (2-5 digits)
        if (clean.length > 1) {
            const nextArr = [...digits];
            let cursor = index;
            for (const ch of clean) {
                if (cursor > 5) break;
                nextArr[cursor] = ch;
                cursor += 1;
            }
            const nextStr = nextArr.join('').slice(0, 6);
            onChange(nextStr);
            inputsRef.current[Math.min(nextStr.length, 5)]?.focus();
            return;
        }

        // Single digit typed
        const nextArr = [...digits];
        nextArr[index] = clean;
        const nextStr = nextArr.join('').slice(0, 6);
        onChange(nextStr);

        if (index < 5) {
            inputsRef.current[index + 1]?.focus();
        }
    };

    const handlePaste = (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
        if (!pasted) return;
        onChange(pasted);
        const focusIdx = Math.min(pasted.length, 5);
        inputsRef.current[focusIdx]?.focus();
    };

    const handleKeyDown = (index, e) => {
        if (e.key === 'Backspace') {
            if (!digits[index] && index > 0) {
                e.preventDefault();
                const nextArr = [...digits];
                nextArr[index - 1] = '';
                onChange(nextArr.join(''));
                inputsRef.current[index - 1]?.focus();
            }
        } else if (e.key === 'ArrowLeft' && index > 0) {
            inputsRef.current[index - 1]?.focus();
        } else if (e.key === 'ArrowRight' && index < Math.min(safeValue.length, 5)) {
            inputsRef.current[index + 1]?.focus();
        }
    };

    return (
        <div className="flex items-center justify-center gap-2 sm:gap-2.5">
            {digits.map((digit, idx) => {
                const isFilled = Boolean(digit);
                return (
                    <input
                        key={idx}
                        ref={(el) => {
                            inputsRef.current[idx] = el;
                        }}
                        type={masked ? 'password' : 'text'}
                        inputMode="numeric"
                        autoComplete={masked ? 'new-password' : 'one-time-code'}
                        autoCorrect="off"
                        spellCheck={false}
                        data-lpignore="true"
                        aria-label={`${labelPrefix} digit ${idx + 1} of 6`}
                        maxLength={6}
                        disabled={disabled}
                        value={digit}
                        onFocus={() => handleFocus(idx)}
                        onPaste={handlePaste}
                        onChange={(e) => handleChange(idx, e.target.value)}
                        onKeyDown={(e) => handleKeyDown(idx, e)}
                        className={`w-10 h-12 sm:w-11 sm:h-[52px] text-center text-lg font-black tracking-widest rounded-xl border outline-none transition-all duration-200 disabled:opacity-45 ${
                            isFilled
                                ? 'bg-[#FFFDFB] border-[#2B5CA8] text-[#1B4B9C] shadow-[0_8px_18px_-8px_rgba(27,75,156,0.38)]'
                                : 'bg-[#F4F8FD] border-[#462E25]/18 text-[#462E25]'
                        } focus:bg-[#FFFDFB] focus:border-[#1B4B9C] focus:ring-2 focus:ring-[#356EC4]/25`}
                    />
                );
            })}
        </div>
    );
};

/**
 * mode:
 * - 'PAY'    -> Checkout / Bespoke payment ke liye 6-digit PIN collect karta hai aur onConfirmPin(pin) call karta hai
 * - 'SETUP'  -> First-time 6-digit PIN set karne ke liye
 * - 'CHANGE' -> Purane PIN se naya PIN badalne ke liye
 * - 'FORGOT' -> Email OTP se PIN reset karne ke liye
 */
const WalletPinModalContent = ({
    onClose,
    mode = 'PAY',
    amountInRupees = null,
    title = '',
    subtitle = '',
    onConfirmPin,
    onPinUpdated
}) => {
    const [activeMode, setActiveMode] = useState(mode);
    const [currentPin, setCurrentPin] = useState('');
    const [newPin, setNewPin] = useState('');
    const [confirmPin, setConfirmPin] = useState('');
    const [payPin, setPayPin] = useState('');

    // Forgot PIN OTP States
    const [otpSent, setOtpSent] = useState(false);
    const [otp, setOtp] = useState('');
    const [cooldown, setCooldown] = useState(0);

    const [loading, setLoading] = useState(false);
    const submitLockRef = useRef(false);
    const isMountedRef = useRef(true);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const wipeSensitiveState = useCallback(() => {
        setCurrentPin('');
        setNewPin('');
        setConfirmPin('');
        setPayPin('');
        setOtp('');
        setOtpSent(false);
    }, []);

    const handleSafeClose = useCallback(() => {
        if (submitLockRef.current || loading) return;
        wipeSensitiveState();
        if (typeof onClose === 'function') onClose();
    }, [loading, onClose, wipeSensitiveState]);

    // Body scroll lock while PIN modal is open
    useEffect(() => {
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, []);

    // Escape key close (processing chalte waqt locked)
    useEffect(() => {
        const handleEsc = (e) => {
            if (e.key === 'Escape') {
                handleSafeClose();
            }
        };
        document.addEventListener('keydown', handleEsc);
        return () => document.removeEventListener('keydown', handleEsc);
    }, [handleSafeClose]);

    // 60-second resend OTP countdown
    useEffect(() => {
        if (cooldown <= 0) return undefined;
        const timer = setInterval(() => {
            setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [cooldown]);

    // 1. PAY AUTHORIZATION HANDLER
    const handleAuthorizePayment = async (e) => {
        e.preventDefault();
        if (submitLockRef.current) return;

        if (!/^[0-9]{6}$/.test(payPin)) {
            return toast.error('Please enter your 6-digit LuxeResin Pay PIN.');
        }

        submitLockRef.current = true;
        setLoading(true);
        const pinSnapshot = payPin;
        setPayPin(''); // Turant UI state clear karo

        try {
            if (typeof onConfirmPin === 'function') {
                await onConfirmPin(pinSnapshot);
            }
        } finally {
            if (isMountedRef.current) setLoading(false);
            submitLockRef.current = false;
        }
    };

    // 2. SETUP OR CHANGE PIN HANDLER
    const handleSavePin = async (e) => {
        e.preventDefault();
        if (submitLockRef.current) return;

        if (activeMode === 'CHANGE' && !/^[0-9]{6}$/.test(currentPin)) {
            return toast.error('Enter your current 6-digit PIN.');
        }
        if (!/^[0-9]{6}$/.test(newPin)) {
            return toast.error('New PIN must be exactly 6 digits.');
        }
        if (activeMode === 'CHANGE' && currentPin === newPin) {
            return toast.error('New PIN must be different from your current PIN.');
        }
        if (isWeakPin(newPin)) {
            return toast.error('Choose a stronger 6-digit PIN (avoid 123456 or repeated digits).');
        }
        if (newPin !== confirmPin) {
            return toast.error('New PIN and Confirm PIN do not match.');
        }

        submitLockRef.current = true;
        setLoading(true);

        try {
            const payload = { newPin };
            if (activeMode === 'CHANGE') {
                payload.currentPin = currentPin;
            }

            const res = await axiosInstance.post('/wallet/pin', payload);
            toast.success(res.data?.message || '6-digit LuxeResin Pay PIN saved!');
            wipeSensitiveState();

            // Close first, then invoke onPinUpdated so Checkout's SETUP -> PAY transition never gets closed by race
            if (typeof onClose === 'function') onClose();
            if (typeof onPinUpdated === 'function') onPinUpdated();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to save wallet PIN.');
            if (isMountedRef.current) {
                setCurrentPin('');
                setNewPin('');
                setConfirmPin('');
            }
        } finally {
            if (isMountedRef.current) setLoading(false);
            submitLockRef.current = false;
        }
    };

    // 3. FORGOT PIN — SEND EMAIL OTP
    const handleSendResetOtp = async () => {
        if (submitLockRef.current || cooldown > 0) return;

        submitLockRef.current = true;
        setLoading(true);

        try {
            const res = await axiosInstance.post('/wallet/pin/forgot-otp');
            toast.success(res.data?.message || '6-digit OTP sent to your registered email.');
            if (isMountedRef.current) {
                setOtpSent(true);
                setCooldown(60);
            }
        } catch (err) {
            const msg = err.response?.data?.message || 'Could not send reset OTP.';
            toast.error(msg);

            // Backend cooldown seconds ko UI timer ke saath sync karo
            const waitMatch = String(msg).match(/wait\s+(\d+)\s+second/i);
            if (waitMatch && isMountedRef.current) {
                const serverWait = Number(waitMatch[1]);
                if (Number.isFinite(serverWait) && serverWait > 0) {
                    setCooldown(Math.min(120, serverWait));
                }
            }
        } finally {
            if (isMountedRef.current) setLoading(false);
            submitLockRef.current = false;
        }
    };

    // 4. FORGOT PIN — VERIFY OTP & RESET
    const handleResetWithOtp = async (e) => {
        e.preventDefault();
        if (submitLockRef.current) return;

        if (!/^[0-9]{6}$/.test(otp)) {
            return toast.error('Enter the 6-digit OTP sent to your email.');
        }
        if (!/^[0-9]{6}$/.test(newPin)) {
            return toast.error('New PIN must be exactly 6 digits.');
        }
        if (isWeakPin(newPin)) {
            return toast.error('Choose a stronger 6-digit PIN (avoid 123456 or repeated digits).');
        }
        if (newPin !== confirmPin) {
            return toast.error('New PIN and Confirm PIN do not match.');
        }

        submitLockRef.current = true;
        setLoading(true);

        try {
            const res = await axiosInstance.post('/wallet/pin/reset', {
                otp,
                newPin
            });
            toast.success(res.data?.message || 'Wallet PIN reset successfully!');
            wipeSensitiveState();

            if (mode === 'PAY') {
                if (typeof onPinUpdated === 'function') {
                    await onPinUpdated();
                }
                if (isMountedRef.current) setActiveMode('PAY');
            } else {
                if (typeof onClose === 'function') onClose();
                if (typeof onPinUpdated === 'function') onPinUpdated();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'OTP verification failed.');
            if (isMountedRef.current) setOtp('');
        } finally {
            if (isMountedRef.current) setLoading(false);
            submitLockRef.current = false;
        }
    };

    const parsedAmount = Number(amountInRupees);
    const hasValidAmount =
        amountInRupees !== null &&
        amountInRupees !== undefined &&
        amountInRupees !== '' &&
        Number.isFinite(parsedAmount) &&
        parsedAmount > 0;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-pin-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2752]/75 backdrop-blur-md p-4 overflow-y-auto"
        >
            <style>{`
                @keyframes pinModalPop {
                    0% { opacity: 0; transform: translate3d(0, 14px, 0) scale(0.96); }
                    100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
                }
                @keyframes pinBtnSheen {
                    0% { transform: translateX(-140%) skewX(-20deg); }
                    100% { transform: translateX(240%) skewX(-20deg); }
                }
                .animate-pin-modal {
                    animation: pinModalPop 260ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
                }
                .pin-btn-sheen::after {
                    content: "";
                    position: absolute;
                    inset: 0;
                    width: 45%;
                    background: linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent);
                    transform: translateX(-140%) skewX(-20deg);
                }
                .pin-btn-sheen:hover::after {
                    animation: pinBtnSheen 0.85s ease-out;
                }
            `}</style>

            <div className="animate-pin-modal relative w-full max-w-md bg-[#FFFDFB] border border-white rounded-[28px] p-6 sm:p-7 text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.68)] overflow-hidden my-auto">
                {/* Top Unified Sky-to-Espresso Accent Bar */}
                <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                {/* Close Button */}
                <button
                    type="button"
                    disabled={loading}
                    onClick={handleSafeClose}
                    className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#E5EFFA] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] flex items-center justify-center text-xs font-black transition-colors cursor-pointer disabled:opacity-40"
                    aria-label="Close PIN modal"
                >
                    ✕
                </button>

                {/* Header */}
                <div className="text-center space-y-2 mb-6 pt-1">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20 text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                        <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#356EC4]" />
                        </span>
                        LuxeResin Pay Security
                    </div>

                    <h3
                        id="wallet-pin-modal-title"
                        className="text-xl font-black tracking-tight text-[#462E25] pt-0.5"
                    >
                        {activeMode === 'PAY' && (title || 'Authorize Instant Payment')}
                        {activeMode === 'SETUP' && 'Create Your 6-Digit Vault PIN'}
                        {activeMode === 'CHANGE' && 'Update LuxeResin Pay PIN'}
                        {activeMode === 'FORGOT' && 'Reset PIN via Email OTP'}
                    </h3>

                    {activeMode === 'PAY' && hasValidAmount && (
                        <div className="inline-block px-5 py-2 rounded-2xl bg-[#F4F8FD] border border-[#2B5CA8]/20 mt-1">
                            <p className="text-2xl font-black text-[#462E25] tracking-tight">
                                ₹{parsedAmount.toLocaleString('en-IN')}
                            </p>
                        </div>
                    )}

                    <p className="text-xs font-medium text-[#462E25]/70 leading-relaxed max-w-xs mx-auto">
                        {subtitle ||
                            (activeMode === 'PAY'
                                ? 'Enter your encrypted 6-digit PIN to complete this transaction.'
                                : activeMode === 'FORGOT'
                                ? 'Verify ownership with a one-time code sent to your registered email.'
                                : 'Protected with 12-round bcrypt hashing & 5-attempt auto-lock.')}
                    </p>
                </div>

                {/* MODE 1: PAY AUTHORIZATION */}
                {activeMode === 'PAY' && (
                    <form onSubmit={handleAuthorizePayment} className="space-y-5">
                        <SixDigitBoxes
                            value={payPin}
                            onChange={setPayPin}
                            masked
                            disabled={loading}
                            autoFocus
                            labelPrefix="Wallet PIN"
                        />

                        <div className="flex items-center justify-between text-[11px] pt-1 px-1">
                            <span className="font-bold text-[#462E25]/55 flex items-center gap-1.5">
                                <span className="text-[#2B5CA8]">🔒</span> 256-bit ACID Protected
                            </span>
                            <button
                                type="button"
                                disabled={loading}
                                onClick={() => {
                                    wipeSensitiveState();
                                    setActiveMode('FORGOT');
                                }}
                                className="text-[#2B5CA8] hover:text-[#462E25] font-extrabold transition-colors cursor-pointer disabled:opacity-40"
                            >
                                Forgot PIN?
                            </button>
                        </div>

                        <button
                            type="submit"
                            disabled={loading || payPin.length !== 6}
                            className="pin-btn-sheen relative overflow-hidden w-full py-3.5 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-45 disabled:hover:translate-y-0 disabled:cursor-not-allowed"
                        >
                            {loading ? 'Authorizing Vault...' : 'Confirm & Pay Instantly'}
                        </button>
                    </form>
                )}

                {/* MODE 2: SETUP OR CHANGE PIN */}
                {(activeMode === 'SETUP' || activeMode === 'CHANGE') && (
                    <form onSubmit={handleSavePin} className="space-y-4">
                        {activeMode === 'CHANGE' && (
                            <div className="space-y-1.5">
                                <label className="block text-[10px] font-black uppercase tracking-widest text-[#462E25]/70 text-center">
                                    Current 6-Digit PIN
                                </label>
                                <SixDigitBoxes
                                    value={currentPin}
                                    onChange={setCurrentPin}
                                    masked
                                    disabled={loading}
                                    autoFocus
                                    labelPrefix="Current PIN"
                                />
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="block text-[10px] font-black uppercase tracking-widest text-[#2B5CA8] text-center">
                                New 6-Digit PIN
                            </label>
                            <SixDigitBoxes
                                value={newPin}
                                onChange={setNewPin}
                                masked
                                disabled={loading}
                                autoFocus={activeMode === 'SETUP'}
                                labelPrefix="New PIN"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label className="block text-[10px] font-black uppercase tracking-widest text-[#462E25]/70 text-center">
                                Confirm New PIN
                            </label>
                            <SixDigitBoxes
                                value={confirmPin}
                                onChange={setConfirmPin}
                                masked
                                disabled={loading}
                                labelPrefix="Confirm PIN"
                            />
                        </div>

                        {activeMode === 'CHANGE' && (
                            <div className="text-right">
                                <button
                                    type="button"
                                    disabled={loading}
                                    onClick={() => {
                                        wipeSensitiveState();
                                        setActiveMode('FORGOT');
                                    }}
                                    className="text-[11px] text-[#2B5CA8] hover:text-[#462E25] font-extrabold transition-colors cursor-pointer disabled:opacity-40"
                                >
                                    Forgot current PIN? Reset via Email OTP
                                </button>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={
                                loading ||
                                (activeMode === 'CHANGE' && currentPin.length !== 6) ||
                                newPin.length !== 6 ||
                                confirmPin.length !== 6
                            }
                            className="pin-btn-sheen relative overflow-hidden w-full py-3.5 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-45 disabled:hover:translate-y-0 disabled:cursor-not-allowed"
                        >
                            {loading ? 'Securing Vault...' : 'Save 6-Digit PIN'}
                        </button>
                    </form>
                )}

                {/* MODE 3: FORGOT PIN (EMAIL OTP) */}
                {activeMode === 'FORGOT' && (
                    <div className="space-y-4">
                        {!otpSent ? (
                            <div className="space-y-4">
                                <div className="bg-[#F4F8FD] border border-[#2B5CA8]/20 rounded-2xl p-4 text-xs font-medium text-[#462E25]/80 leading-relaxed text-center">
                                    We will send a single-use 6-digit verification code to your
                                    registered email. Your code expires in 10 minutes.
                                </div>
                                <button
                                    type="button"
                                    disabled={loading || cooldown > 0}
                                    onClick={handleSendResetOtp}
                                    className="pin-btn-sheen relative overflow-hidden w-full py-3.5 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-45 disabled:hover:translate-y-0 disabled:cursor-not-allowed"
                                >
                                    {loading
                                        ? 'Sending OTP...'
                                        : cooldown > 0
                                        ? `Wait ${cooldown}s to Request OTP`
                                        : 'Send Reset OTP to Email'}
                                </button>

                                {(mode === 'PAY' || mode === 'CHANGE') && (
                                    <div className="text-center">
                                        <button
                                            type="button"
                                            disabled={loading}
                                            onClick={() => {
                                                wipeSensitiveState();
                                                setActiveMode(mode);
                                            }}
                                            className="text-[11px] text-[#462E25]/70 hover:text-[#462E25] font-bold transition-colors cursor-pointer disabled:opacity-40"
                                        >
                                            {mode === 'PAY' ? '← Back to Pay' : '← Back to Change PIN'}
                                        </button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <form onSubmit={handleResetWithOtp} className="space-y-4">
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-[#1B4B9C] text-center">
                                        6-Digit Email OTP
                                    </label>
                                    <SixDigitBoxes
                                        value={otp}
                                        onChange={setOtp}
                                        masked={false}
                                        disabled={loading}
                                        autoFocus
                                        labelPrefix="Email OTP"
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-[#2B5CA8] text-center">
                                        New 6-Digit PIN
                                    </label>
                                    <SixDigitBoxes
                                        value={newPin}
                                        onChange={setNewPin}
                                        masked
                                        disabled={loading}
                                        labelPrefix="New PIN"
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-[#462E25]/70 text-center">
                                        Confirm New PIN
                                    </label>
                                    <SixDigitBoxes
                                        value={confirmPin}
                                        onChange={setConfirmPin}
                                        masked
                                        disabled={loading}
                                        labelPrefix="Confirm PIN"
                                    />
                                </div>

                                <div className="flex items-center justify-between text-[11px] px-1">
                                    <button
                                        type="button"
                                        disabled={cooldown > 0 || loading}
                                        onClick={handleSendResetOtp}
                                        className="text-[#2B5CA8] hover:text-[#462E25] font-extrabold disabled:text-[#462E25]/40 transition-colors cursor-pointer"
                                    >
                                        {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}
                                    </button>
                                    {(mode === 'PAY' || mode === 'CHANGE') && (
                                        <button
                                            type="button"
                                            disabled={loading}
                                            onClick={() => {
                                                wipeSensitiveState();
                                                setActiveMode(mode);
                                            }}
                                            className="text-[#462E25]/70 hover:text-[#462E25] font-bold transition-colors cursor-pointer disabled:opacity-40"
                                        >
                                            {mode === 'PAY' ? '← Back to Pay' : '← Back'}
                                        </button>
                                    )}
                                </div>

                                <button
                                    type="submit"
                                    disabled={
                                        loading ||
                                        otp.length !== 6 ||
                                        newPin.length !== 6 ||
                                        confirmPin.length !== 6
                                    }
                                    className="pin-btn-sheen relative overflow-hidden w-full py-3.5 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-45 disabled:hover:translate-y-0 disabled:cursor-not-allowed"
                                >
                                    {loading ? 'Verifying & Resetting...' : 'Verify OTP & Reset PIN'}
                                </button>
                            </form>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

const WalletPinModal = (props) => {
    if (!props.isOpen) return null;
    return <WalletPinModalContent key={props.mode} {...props} />;
};

export default WalletPinModal;