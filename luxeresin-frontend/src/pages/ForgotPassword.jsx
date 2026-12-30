import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import axiosInstance from '../services/axiosInstance';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const ForgotPassword = () => {
    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm({ mode: 'onTouched' });

    const [emailSent, setEmailSent] = useState(false);
    const [submittedEmail, setSubmittedEmail] = useState('');
    const [cooldown, setCooldown] = useState(0);
    const [resending, setResending] = useState(false);
    const [honeypot, setHoneypot] = useState('');

    // 60-second resend cooldown timer (spam & rate-limit protection)
    useEffect(() => {
        if (cooldown <= 0) return undefined;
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
        // Silent bot honeypot trap (backend ko nahi bheja jata)
        if (honeypot.trim() !== '') {
            toast.error('Unable to process request. Please refresh and try again.');
            return;
        }

        try {
            const { cleanEmail, message } = await sendResetRequest(data.email);
            setSubmittedEmail(cleanEmail);
            setEmailSent(true);
            setCooldown(60);
            toast.success(message || 'Recovery link dispatched to your inbox.');
        } catch (error) {
            const status = error?.response?.status;
            const errorMsg =
                status === 429
                    ? error.response?.data?.message ||
                      'Too many password reset requests. Please try again after 15 minutes.'
                    : error.response?.data?.message ||
                      'Unable to process request right now. Please try again.';
            toast.error(errorMsg);
        }
    };

    const handleFormSubmit = (e) => {
        handleSubmit(onSubmit)(e);
    };

    const handleResend = async () => {
        if (cooldown > 0 || resending || !submittedEmail) return;
        setResending(true);
        try {
            const { message } = await sendResetRequest(submittedEmail);
            setCooldown(60);
            toast.success(message || 'A fresh recovery link has been sent.');
        } catch (error) {
            const status = error?.response?.status;
            const errorMsg =
                status === 429
                    ? error.response?.data?.message ||
                      'Too many requests. Please wait 15 minutes before trying again.'
                    : error.response?.data?.message ||
                      'Please wait a few minutes before requesting again.';
            toast.error(errorMsg);
        } finally {
            setResending(false);
        }
    };

    return (
        <section className="relative w-full min-h-[calc(100vh-5rem)] flex items-center justify-center px-4 py-8 sm:py-10 overflow-hidden bg-gradient-to-br from-[#1B4B9C] via-[#346DC3] to-[#508AD9]">
            {/* Isolated Ambient Glow Layer — Zero Layout Overflow */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-white/15 blur-3xl" />
                <div className="absolute -bottom-24 -right-20 w-80 h-80 rounded-full bg-[#0F2752]/35 blur-3xl" />
            </div>

            {/* MAIN PORCELAIN GLASS CARD */}
            <div className="relative z-10 w-full max-w-md bg-[#FFFDFB]/95 backdrop-blur-xl rounded-[28px] border border-white p-6 sm:p-8 text-[#462E25] shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.16)] overflow-hidden">
                {/* Top Sky-to-Espresso Accent Strip */}
                <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                {/* MINI 3-STEP INDICATOR */}
                <div className="flex items-center justify-center gap-2 mb-6">
                    <span
                        className={`h-1.5 rounded-full transition-all duration-300 ${
                            !emailSent ? 'w-8 bg-[#1B4B9C]' : 'w-3 bg-[#1B4B9C]/35'
                        }`}
                    />
                    <span
                        className={`h-1.5 rounded-full transition-all duration-300 ${
                            emailSent ? 'w-8 bg-[#1B4B9C]' : 'w-3 bg-[#2B5CA8]/20'
                        }`}
                    />
                    <span className="h-1.5 w-3 rounded-full bg-[#2B5CA8]/20" />
                </div>

                {!emailSent ? (
                    /* ================= VIEW 1: REQUEST RESET LINK ================= */
                    <div>
                        {/* KEY EMBLEM */}
                        <div className="flex justify-center mb-4">
                            <div className="w-13 h-13 rounded-2xl bg-[#E5EFFA] border border-[#2B5CA8]/20 flex items-center justify-center shadow-sm">
                                <svg
                                    className="w-6 h-6 text-[#1B4B9C]"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={1.9}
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

                        <div className="text-center mb-6 space-y-1.5">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20">
                                <span className="w-2 h-2 rounded-full bg-[#1B4B9C]" />
                                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                                    Account Recovery
                                </span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
                                Forgot Password?
                            </h1>
                            <p className="text-xs font-medium text-[#462E25]/65 leading-relaxed">
                                Enter your registered email. We&apos;ll send a secure one-time reset
                                link valid for 15 minutes.
                            </p>
                        </div>

                        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
                            {/* Accessible Zero-Overflow Honeypot Field */}
                            <div aria-hidden="true" className="sr-only">
                                <label htmlFor="forgot_company_website">Company Website</label>
                                <input
                                    id="forgot_company_website"
                                    name="company_website"
                                    type="text"
                                    tabIndex={-1}
                                    autoComplete="off"
                                    value={honeypot}
                                    onChange={(e) => setHoneypot(e.target.value)}
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor="forgot-email"
                                    className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-1.5"
                                >
                                    Registered Email
                                </label>
                                <input
                                    id="forgot-email"
                                    type="email"
                                    autoComplete="email"
                                    spellCheck={false}
                                    maxLength={254}
                                    placeholder="you@example.com"
                                    className={`w-full px-4 py-2.5 bg-[#F4F8FD] border ${
                                        errors.email
                                            ? 'border-red-500 focus:ring-red-500/20'
                                            : 'border-[#2B5CA8]/20 focus:border-[#2B5CA8] focus:ring-[#356EC4]/25'
                                    } rounded-2xl text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:outline-none focus:ring-2 transition-all text-sm font-semibold`}
                                    {...register('email', {
                                        required: 'Email address is required',
                                        validate: (val) => {
                                            const clean = String(val || '').trim().toLowerCase();
                                            return (
                                                EMAIL_REGEX.test(clean) ||
                                                'Please enter a valid email address'
                                            );
                                        },
                                    })}
                                />
                                {errors.email && (
                                    <p className="text-red-600 text-[11px] mt-1 font-bold">
                                        {errors.email.message}
                                    </p>
                                )}
                            </div>

                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="btn-sheen relative overflow-hidden w-full flex items-center justify-center gap-2 py-3 px-6 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.5)] hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                            >
                                {isSubmitting && (
                                    <span className="w-4 h-4 border-2 border-[#F7ECE6]/35 border-t-[#F7ECE6] rounded-full animate-spin" />
                                )}
                                <span>
                                    {isSubmitting ? 'Sending Link...' : 'Send Recovery Link'}
                                </span>
                            </button>
                        </form>
                    </div>
                ) : (
                    /* ================= VIEW 2: EMAIL DISPATCHED CONFIRMATION ================= */
                    <div className="text-center space-y-5">
                        <div className="flex justify-center">
                            <div className="w-14 h-14 rounded-2xl bg-[#E5EFFA] border border-[#2B5CA8]/25 flex items-center justify-center shadow-sm">
                                <svg
                                    className="w-7 h-7 text-[#1B4B9C]"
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

                        <div className="space-y-1.5">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200">
                                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-700">
                                    Link Dispatched
                                </span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
                                Check Your Inbox
                            </h1>
                            <p className="text-xs font-medium text-[#462E25]/70 leading-relaxed">
                                If an account exists for{' '}
                                <span className="text-[#1B4B9C] font-extrabold break-all">
                                    {submittedEmail}
                                </span>
                                , a one-time reset link has been sent.
                            </p>
                        </div>

                        <div className="bg-[#F4F8FD] border border-[#2B5CA8]/15 rounded-2xl p-4 text-left space-y-2">
                            <p className="text-xs font-medium text-[#462E25]/80 flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#1B4B9C] shrink-0" />
                                Link expires automatically in{' '}
                                <strong className="text-[#462E25]">15 minutes</strong>.
                            </p>
                            <p className="text-xs font-medium text-[#462E25]/65 flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#462E25]/40 shrink-0" />
                                Check Spam or Promotions folder if not seen within 1 minute.
                            </p>
                        </div>

                        <div className="space-y-3 pt-1">
                            <button
                                type="button"
                                onClick={handleResend}
                                disabled={cooldown > 0 || resending}
                                className="w-full py-3 px-6 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/30 hover:bg-[#E5EFFA] hover:border-[#1B4B9C] text-[#1B4B9C] text-xs font-extrabold uppercase tracking-[0.18em] transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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
                                className="text-xs font-extrabold text-[#462E25]/65 hover:text-[#1B4B9C] transition-colors cursor-pointer"
                            >
                                Use a different email
                            </button>
                        </div>
                    </div>
                )}

                {/* BACK TO LOGIN LINK */}
                <div className="mt-6 text-center border-t border-[#462E25]/10 pt-4">
                    <Link
                        to="/login"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#462E25]/70 hover:text-[#1B4B9C] transition-colors group"
                    >
                        <span className="transition-transform duration-300 group-hover:-translate-x-1 text-[#1B4B9C]">
                            &larr;
                        </span>
                        Back to <span className="text-[#1B4B9C] font-black">Sign In</span>
                    </Link>
                </div>
            </div>
        </section>
    );
};

export default ForgotPassword;