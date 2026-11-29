import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import axiosInstance from '../services/axiosInstance';

const ForgotPassword = () => {
    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm();

    const [mounted, setMounted] = useState(false);
    const [emailSent, setEmailSent] = useState(false);
    const [submittedEmail, setSubmittedEmail] = useState('');
    const [cooldown, setCooldown] = useState(0);
    const [resending, setResending] = useState(false);

    // Smooth entry animation on mount
    useEffect(() => {
        const frameId = requestAnimationFrame(() => setMounted(true));
        return () => cancelAnimationFrame(frameId);
    }, []);

    // 60-second resend cooldown timer (spam & rate-limit protection)
    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setInterval(() => {
            setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => clearInterval(timer);
    }, [cooldown]);

    const sendResetRequest = async (rawEmail) => {
        const cleanEmail = String(rawEmail || '').trim().toLowerCase();
        const response = await axiosInstance.post('/forgot-password', {
            email: cleanEmail,
        });
        return { cleanEmail, message: response.data?.message };
    };

    const onSubmit = async (data) => {
        try {
            const { cleanEmail, message } = await sendResetRequest(data.email);
            setSubmittedEmail(cleanEmail);
            setEmailSent(true);
            setCooldown(60);
            toast.success(message || 'Recovery link dispatched to your inbox.');
        } catch (error) {
            const errorMsg =
                error.response?.data?.message ||
                'Unable to process request right now. Please try again.';
            toast.error(errorMsg);
        }
    };

    const handleResend = async () => {
        if (cooldown > 0 || resending || !submittedEmail) return;
        setResending(true);
        try {
            const { message } = await sendResetRequest(submittedEmail);
            setCooldown(60);
            toast.success(message || 'A fresh recovery link has been sent.');
        } catch (error) {
            const errorMsg =
                error.response?.data?.message ||
                'Please wait a few minutes before requesting again.';
            toast.error(errorMsg);
        } finally {
            setResending(false);
        }
    };

    return (
        <div className="min-h-screen relative flex items-center justify-center p-4 overflow-hidden group">
            <Toaster
                position="top-center"
                toastOptions={{
                    style: {
                        background: '#121212',
                        color: '#D4AF37',
                        border: '1px solid rgba(212,175,55,0.3)',
                        fontWeight: 'bold',
                        boxShadow: '0 10px 30px rgba(212,175,55,0.2)',
                    },
                }}
            />

            {/* FULL SCREEN HD ANIMATED RESIN BACKGROUND */}
            <div className="absolute inset-0 z-0 overflow-hidden bg-black">
                <img
                    src="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=100&w=2560&auto=format&fit=crop"
                    alt="Luxury HD Resin Art"
                    className="w-full h-full object-cover scale-110 opacity-85 contrast-125 saturate-[1.2] transition-all duration-[15000ms] ease-out group-hover:scale-125 group-hover:rotate-1 animate-[pulse_8s_ease-in-out_infinite]"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-[#050505]/75 via-[#050505]/30 to-[#050505]/85" />
                <div className="absolute inset-0 bg-[#D4AF37]/10 mix-blend-overlay pointer-events-none animate-pulse" />
            </div>

            {/* 3D FLOATING GLASS CARD WITH SMOOTH ENTRY ANIMATION */}
            <div
                className={`relative z-10 w-full max-w-md bg-[#0a0a0a]/65 backdrop-blur-2xl rounded-2xl shadow-[0_10px_40px_rgba(0,0,0,0.85)] border border-white/10 hover:border-[#D4AF37]/50 hover:shadow-[0_20px_80px_rgba(212,175,55,0.28)] transition-all duration-700 ease-out transform-gpu p-8 sm:p-10 ${
                    mounted
                        ? 'opacity-100 translate-y-0 scale-100'
                        : 'opacity-0 translate-y-8 scale-95'
                }`}
            >
                {/* AMBIENT GOLD BACK GLOW */}
                <div className="absolute -inset-1 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] rounded-2xl blur-xl opacity-0 hover:opacity-20 transition-opacity duration-700 pointer-events-none -z-10" />

                {/* MINI STEP INDICATOR */}
                <div className="flex items-center justify-center gap-2 mb-7">
                    <span
                        className={`h-1.5 rounded-full transition-all duration-500 ${
                            !emailSent ? 'w-8 bg-[#D4AF37] shadow-[0_0_10px_#D4AF37]' : 'w-3 bg-[#D4AF37]/40'
                        }`}
                    />
                    <span
                        className={`h-1.5 rounded-full transition-all duration-500 ${
                            emailSent ? 'w-8 bg-[#D4AF37] shadow-[0_0_10px_#D4AF37]' : 'w-3 bg-white/15'
                        }`}
                    />
                    <span className="h-1.5 w-3 rounded-full bg-white/15" />
                </div>

                {!emailSent ? (
                    /* ================= VIEW 1: REQUEST RESET LINK ================= */
                    <div className="relative z-20">
                        {/* GOLDEN KEY EMBLEM */}
                        <div className="flex justify-center mb-5">
                            <div className="relative">
                                <div className="absolute inset-0 rounded-full bg-[#D4AF37]/30 blur-md animate-pulse" />
                                <div className="relative w-14 h-14 rounded-full bg-[#050505]/90 border border-[#D4AF37]/50 flex items-center justify-center shadow-[0_0_25px_rgba(212,175,55,0.25)]">
                                    <svg
                                        className="w-6 h-6 text-[#FCF6BA]"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={1.8}
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="M15 7a4 4 0 11-7.75 1.38L3 12.63V16h3.37l1.13-1.13V13h2v-1.63l1.12-1.12A4 4 0 0115 7z"
                                        />
                                        <circle cx="15" cy="7" r="1" fill="currentColor" />
                                    </svg>
                                </div>
                            </div>
                        </div>

                        <div className="text-center mb-8 space-y-2.5">
                            <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.4em] drop-shadow-md">
                                Vault Recovery
                            </p>
                            <h2 className="text-3xl sm:text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight pb-1 drop-shadow-[0_5px_15px_rgba(212,175,55,0.4)]">
                                Restore Your Key
                            </h2>
                            <p className="text-xs text-gray-300 font-medium leading-relaxed">
                                Enter your registered email. We will send a secure 15-minute reset link.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
                            <div className="group/input relative">
                                <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-300 mb-2 group-focus-within/input:text-[#D4AF37] transition-colors">
                                    Registered Email
                                </label>
                                <input
                                    type="email"
                                    autoComplete="email"
                                    className={`w-full px-4 py-3.5 bg-[#050505]/80 border ${
                                        errors.email ? 'border-red-500/80' : 'border-white/10'
                                    } rounded-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#D4AF37] focus:border-[#D4AF37] hover:border-white/30 transition-all shadow-inner text-sm font-bold`}
                                    placeholder="you@example.com"
                                    {...register('email', {
                                        required: 'Email address is required',
                                        pattern: {
                                            value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                                            message: 'Please enter a valid email address',
                                        },
                                    })}
                                />
                                {errors.email && (
                                    <p className="text-red-400 text-[10px] mt-1.5 font-bold uppercase tracking-wide">
                                        {errors.email.message}
                                    </p>
                                )}
                            </div>

                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="w-full relative overflow-hidden group/btn flex items-center justify-center gap-2 py-4 px-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest rounded-sm focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-500 shadow-[0_0_20px_rgba(212,175,55,0.4)] hover:shadow-[0_0_40px_rgba(212,175,55,0.8)] cursor-pointer transform-gpu hover:scale-[1.03]"
                            >
                                <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/40 to-transparent -translate-x-full group-hover/btn:translate-x-full transition-transform duration-1000" />
                                {isSubmitting && (
                                    <span className="relative z-10 w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                                )}
                                <span className="relative z-10">
                                    {isSubmitting ? 'Dispatching Link...' : 'Send Recovery Link'}
                                </span>
                            </button>
                        </form>
                    </div>
                ) : (
                    /* ================= VIEW 2: EMAIL DISPATCHED CONFIRMATION ================= */
                    <div className="relative z-20 text-center space-y-6">
                        <div className="flex justify-center">
                            <div className="relative">
                                <div className="absolute inset-0 rounded-full bg-[#D4AF37]/35 blur-lg animate-pulse" />
                                <div className="relative w-16 h-16 rounded-full bg-gradient-to-br from-[#BF953F]/20 to-[#050505] border border-[#D4AF37] flex items-center justify-center shadow-[0_0_30px_rgba(212,175,55,0.35)]">
                                    <svg
                                        className="w-8 h-8 text-[#FCF6BA]"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={2}
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                                        />
                                    </svg>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.4em]">
                                Link Dispatched
                            </p>
                            <h2 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728]">
                                Check Your Inbox
                            </h2>
                            <p className="text-xs text-gray-300 leading-relaxed">
                                If an account exists for{' '}
                                <span className="text-[#FCF6BA] font-bold break-all">{submittedEmail}</span>, a
                                one-time reset link has been sent.
                            </p>
                        </div>

                        <div className="bg-[#050505]/70 border border-[#D4AF37]/25 rounded-lg p-4 text-left space-y-1.5">
                            <p className="text-[11px] text-gray-300 flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
                                Link expires automatically in <strong className="text-[#FCF6BA]">15 minutes</strong>.
                            </p>
                            <p className="text-[11px] text-gray-400 flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-gray-500" />
                                Check Spam or Promotions folder if not seen within 1 minute.
                            </p>
                        </div>

                        <div className="space-y-3 pt-1">
                            <button
                                type="button"
                                onClick={handleResend}
                                disabled={cooldown > 0 || resending}
                                className="w-full py-3.5 px-4 bg-[#050505]/80 border border-[#D4AF37]/40 hover:border-[#D4AF37] text-[#FCF6BA] text-xs font-black uppercase tracking-widest rounded-sm transition-all duration-300 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                            >
                                {resending
                                    ? 'Resending...'
                                    : cooldown > 0
                                    ? `Resend Available in ${cooldown}s`
                                    : 'Resend Recovery Link'}
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setEmailSent(false);
                                    setCooldown(0);
                                }}
                                className="text-[11px] text-gray-400 hover:text-[#D4AF37] font-bold uppercase tracking-widest transition-colors cursor-pointer"
                            >
                                Use a different email
                            </button>
                        </div>
                    </div>
                )}

                {/* BACK TO LOGIN FOOTER */}
                <div className="mt-8 text-center border-t border-white/10 pt-6 relative z-20">
                    <Link
                        to="/login"
                        className="inline-flex items-center gap-2 text-xs text-gray-300 hover:text-[#FCF6BA] font-bold tracking-wider transition-colors group/back"
                    >
                        <span className="transition-transform duration-300 group-hover/back:-translate-x-1 text-[#D4AF37]">
                            &larr;
                        </span>
                        Back to <span className="text-[#D4AF37] font-black">Vault Login</span>
                    </Link>
                </div>
            </div>
        </div>
    );
};

export default ForgotPassword;