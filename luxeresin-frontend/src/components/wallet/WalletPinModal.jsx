import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import axiosInstance from "../../services/axiosInstance"; // Apne exact axiosInstance path se match karein

// Reusable 6-Box Masked Numeric Input (Apple Pay / CRED Style)
const SixDigitBoxes = ({ value, onChange, masked = true, disabled = false, autoFocus = false }) => {
    const inputsRef = useRef([]);

    useEffect(() => {
        if (autoFocus && inputsRef.current[0]) {
            inputsRef.current[0].focus();
        }
    }, [autoFocus]);

    const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

    const handleChange = (index, rawVal) => {
        const clean = rawVal.replace(/\D/g, '');
        if (!clean) {
            const next = digits.map((d, idx) => (idx === index ? '' : d)).join('');
            onChange(next);
            return;
        }

        // Paste ya fast multi-digit entry handle karo
        if (clean.length > 1) {
            const pasted = clean.slice(0, 6);
            onChange(pasted);
            const focusIdx = Math.min(pasted.length, 5);
            inputsRef.current[focusIdx]?.focus();
            return;
        }

        const nextArr = [...digits];
        nextArr[index] = clean[0];
        onChange(nextArr.join(''));

        if (index < 5) {
            inputsRef.current[index + 1]?.focus();
        }
    };

    const handleKeyDown = (index, e) => {
        if (e.key === 'Backspace' && !digits[index] && index > 0) {
            inputsRef.current[index - 1]?.focus();
        }
    };

    return (
        <div className="flex items-center justify-center gap-2 sm:gap-2.5">
            {digits.map((digit, idx) => (
                <input
                    key={idx}
                    ref={(el) => (inputsRef.current[idx] = el)}
                    type={masked ? 'password' : 'text'}
                    inputMode="numeric"
                    autoComplete="new-password"
                    data-lpignore="true"
                    maxLength={6}
                    disabled={disabled}
                    value={digit}
                    onChange={(e) => handleChange(idx, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(idx, e)}
                    className="w-10 h-12 sm:w-11 sm:h-13 text-center text-lg font-black tracking-widest bg-[#080808] border border-[#D4AF37]/35 focus:border-[#FCF6BA] focus:ring-1 focus:ring-[#D4AF37]/50 text-[#FCF6BA] rounded-md outline-none transition-all disabled:opacity-40"
                />
            ))}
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
const WalletPinModal = ({
    isOpen,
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

    // Wipe ALL sensitive PIN/OTP values whenever modal opens, closes, or switches mode
    const wipeSensitiveState = () => {
        setCurrentPin('');
        setNewPin('');
        setConfirmPin('');
        setPayPin('');
        setOtp('');
        setOtpSent(false);
    };

    useEffect(() => {
        if (isOpen) {
            setActiveMode(mode);
            wipeSensitiveState();
        } else {
            wipeSensitiveState();
        }
        return () => wipeSensitiveState();
    }, [isOpen, mode]);

    // 60-second resend OTP countdown
    useEffect(() => {
        if (cooldown <= 0) return undefined;
        const timer = setInterval(() => {
            setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [cooldown]);

    if (!isOpen) return null;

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
            setLoading(false);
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
            if (typeof onPinUpdated === 'function') onPinUpdated();
            onClose();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to save wallet PIN.');
            setCurrentPin('');
            setNewPin('');
            setConfirmPin('');
        } finally {
            setLoading(false);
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
            setOtpSent(true);
            setCooldown(60);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not send reset OTP.');
        } finally {
            setLoading(false);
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
            if (typeof onPinUpdated === 'function') onPinUpdated();
            if (mode === 'PAY') {
                // Reset ke baad user seedha payment PIN dal sake
                setActiveMode('PAY');
            } else {
                onClose();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'OTP verification failed.');
            setOtp('');
        } finally {
            setLoading(false);
            submitLockRef.current = false;
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
            <div className="relative w-full max-w-md bg-gradient-to-b from-[#14120c] via-[#0b0b0b] to-[#050505] border border-[#D4AF37]/40 rounded-xl p-6 shadow-[0_0_50px_rgba(212,175,55,0.18)]">
                {/* Close Button */}
                <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                        wipeSensitiveState();
                        onClose();
                    }}
                    className="absolute top-4 right-4 text-gray-400 hover:text-[#FCF6BA] text-sm font-bold px-2 py-1 cursor-pointer disabled:opacity-40"
                    aria-label="Close PIN modal"
                >
                    ✕
                </button>

                {/* Header */}
                <div className="text-center space-y-1.5 mb-6">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[10px] font-black uppercase tracking-[0.22em] text-[#FCF6BA]">
                        <span>✦</span> LuxeResin Pay Security
                    </div>

                    <h3 className="text-lg font-black tracking-wide text-white pt-1">
                        {activeMode === 'PAY' && (title || 'Authorize Instant Payment')}
                        {activeMode === 'SETUP' && 'Create Your 6-Digit Vault PIN'}
                        {activeMode === 'CHANGE' && 'Update LuxeResin Pay PIN'}
                        {activeMode === 'FORGOT' && 'Reset PIN via Email OTP'}
                    </h3>

                    {activeMode === 'PAY' && amountInRupees !== null && (
                        <p className="text-2xl font-black bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] bg-clip-text text-transparent">
                            ₹{Number(amountInRupees).toLocaleString('en-IN')}
                        </p>
                    )}

                    <p className="text-xs text-gray-400">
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
                        />

                        <div className="flex items-center justify-between text-[11px] pt-1">
                            <span className="text-gray-500">256-bit ACID Protected</span>
                            <button
                                type="button"
                                onClick={() => {
                                    wipeSensitiveState();
                                    setActiveMode('FORGOT');
                                }}
                                className="text-[#D4AF37] hover:text-[#FCF6BA] font-semibold cursor-pointer"
                            >
                                Forgot PIN?
                            </button>
                        </div>

                        <button
                            type="submit"
                            disabled={loading || payPin.length !== 6}
                            className="w-full py-3 rounded-md bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-[0.2em] hover:brightness-110 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
                                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 text-center">
                                    Current 6-Digit PIN
                                </label>
                                <SixDigitBoxes
                                    value={currentPin}
                                    onChange={setCurrentPin}
                                    masked
                                    disabled={loading}
                                    autoFocus
                                />
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="block text-[10px] font-black uppercase tracking-widest text-[#D4AF37] text-center">
                                New 6-Digit PIN
                            </label>
                            <SixDigitBoxes
                                value={newPin}
                                onChange={setNewPin}
                                masked
                                disabled={loading}
                                autoFocus={activeMode === 'SETUP'}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 text-center">
                                Confirm New PIN
                            </label>
                            <SixDigitBoxes
                                value={confirmPin}
                                onChange={setConfirmPin}
                                masked
                                disabled={loading}
                            />
                        </div>

                        {activeMode === 'CHANGE' && (
                            <div className="text-right">
                                <button
                                    type="button"
                                    onClick={() => {
                                        wipeSensitiveState();
                                        setActiveMode('FORGOT');
                                    }}
                                    className="text-[11px] text-[#D4AF37] hover:text-[#FCF6BA] font-semibold cursor-pointer"
                                >
                                    Forgot current PIN? Reset via Email OTP
                                </button>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading || newPin.length !== 6 || confirmPin.length !== 6}
                            className="w-full py-3 rounded-md bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-[0.2em] hover:brightness-110 transition-all cursor-pointer disabled:opacity-40"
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
                                <div className="bg-[#0a0a0a] border border-white/10 rounded-lg p-3.5 text-xs text-gray-300 leading-relaxed">
                                    We will send a single-use 6-digit verification code to your
                                    registered email. Your code expires in 10 minutes.
                                </div>
                                <button
                                    type="button"
                                    disabled={loading || cooldown > 0}
                                    onClick={handleSendResetOtp}
                                    className="w-full py-3 rounded-md bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-[0.2em] cursor-pointer disabled:opacity-40"
                                >
                                    {loading ? 'Sending OTP...' : 'Send Reset OTP to Email'}
                                </button>
                            </div>
                        ) : (
                            <form onSubmit={handleResetWithOtp} className="space-y-4">
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-[#FCF6BA] text-center">
                                        6-Digit Email OTP
                                    </label>
                                    <SixDigitBoxes
                                        value={otp}
                                        onChange={setOtp}
                                        masked={false}
                                        disabled={loading}
                                        autoFocus
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-[#D4AF37] text-center">
                                        New 6-Digit PIN
                                    </label>
                                    <SixDigitBoxes
                                        value={newPin}
                                        onChange={setNewPin}
                                        masked
                                        disabled={loading}
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 text-center">
                                        Confirm New PIN
                                    </label>
                                    <SixDigitBoxes
                                        value={confirmPin}
                                        onChange={setConfirmPin}
                                        masked
                                        disabled={loading}
                                    />
                                </div>

                                <div className="flex items-center justify-between text-[11px]">
                                    <button
                                        type="button"
                                        disabled={cooldown > 0 || loading}
                                        onClick={handleSendResetOtp}
                                        className="text-[#D4AF37] hover:text-[#FCF6BA] disabled:text-gray-600 cursor-pointer"
                                    >
                                        {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}
                                    </button>
                                    {mode === 'PAY' && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                wipeSensitiveState();
                                                setActiveMode('PAY');
                                            }}
                                            className="text-gray-400 hover:text-white cursor-pointer"
                                        >
                                            Back to Pay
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
                                    className="w-full py-3 rounded-md bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-[0.2em] cursor-pointer disabled:opacity-40"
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

export default WalletPinModal;