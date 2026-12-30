import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import axiosInstance, { clearAccessToken } from '../services/axiosInstance';

const TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/i;
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/;

const getUtf8ByteLength = (str = '') => new TextEncoder().encode(str).length;

const getPasswordChecks = (pwd = '') => ({
    minLength: pwd.length >= 8,
    hasUpper: /[A-Z]/.test(pwd),
    hasLower: /[a-z]/.test(pwd),
    hasNumber: /\d/.test(pwd),
    hasSpecial: /[^A-Za-z0-9]/.test(pwd),
});

const EyeIcon = ({ visible }) =>
    visible ? (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
            />
        </svg>
    ) : (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
            />
        </svg>
    );

const ResetPassword = () => {
    const { token } = useParams();
    const navigate = useNavigate();
    const cleanToken = String(token || '').trim();

    const {
        register,
        handleSubmit,
        control,
        formState: { errors, isSubmitting },
    } = useForm({
        mode: 'onTouched',
        defaultValues: {
            password: '',
            confirmPassword: '',
        },
    });

    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [resetSuccess, setResetSuccess] = useState(false);
    const [invalidatedToken, setInvalidatedToken] = useState(null);
    const [redirectSeconds, setRedirectSeconds] = useState(3);
    const [honeypot, setHoneypot] = useState('');

    // React Compiler compatible live field watchers
    const passwordValue = useWatch({ control, name: 'password' }) || '';
    const confirmPasswordValue = useWatch({ control, name: 'confirmPassword' }) || '';

    const tokenInvalid = !TOKEN_HEX_REGEX.test(cleanToken) || invalidatedToken === cleanToken;

    const passwordChecks = getPasswordChecks(passwordValue);
    const passedCount = Object.values(passwordChecks).filter(Boolean).length;
    const strengthMeta =
        passedCount <= 2
            ? { label: 'Weak', barClass: 'bg-red-500', textClass: 'text-red-600' }
            : passedCount <= 4
            ? { label: 'Good', barClass: 'bg-amber-500', textClass: 'text-amber-700' }
            : { label: 'Strong', barClass: 'bg-emerald-600', textClass: 'text-emerald-700' };

    const passwordsMatch =
        Boolean(passwordValue) &&
        Boolean(confirmPasswordValue) &&
        passwordValue === confirmPasswordValue;

    // Auto-redirect countdown after successful password reset
    useEffect(() => {
        if (!resetSuccess) return undefined;
        if (redirectSeconds <= 0) {
            navigate('/login', { replace: true });
            return undefined;
        }
        const timer = setTimeout(() => {
            setRedirectSeconds((prev) => prev - 1);
        }, 1000);
        return () => clearTimeout(timer);
    }, [resetSuccess, redirectSeconds, navigate]);

    const onSubmit = async (data) => {
        if (resetSuccess || tokenInvalid) return;

        // Silent bot honeypot trap (backend ko nahi bheja jata)
        if (honeypot.trim() !== '') {
            toast.error('Unable to reset password. Please refresh and try again.');
            return;
        }

        try {
            const response = await axiosInstance.post(`/reset-password/${cleanToken}`, {
                password: data.password,
                confirmPassword: data.confirmPassword,
            });

            clearAccessToken();
            setResetSuccess(true);
            toast.success(response.data?.message || 'Password updated! Redirecting to sign in...');
        } catch (error) {
            const status = error?.response?.status;
            const serverMsg = error?.response?.data?.message;

            if (status === 400 && /expired|invalid/i.test(serverMsg || '')) {
                setInvalidatedToken(cleanToken);
            }

            const errorMsg =
                status === 429
                    ? serverMsg || 'Too many reset attempts. Please try again after 15 minutes.'
                    : serverMsg || 'Unable to reset password right now. Please try again.';
            toast.error(errorMsg);
        }
    };

    const handleFormSubmit = (e) => {
        handleSubmit(onSubmit)(e);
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

                {/* MINI 3-STEP INDICATOR (STEP 3 ACTIVE) */}
                <div className="flex items-center justify-center gap-2 mb-6">
                    <span className="h-1.5 w-3 rounded-full bg-[#1B4B9C]/35" />
                    <span className="h-1.5 w-3 rounded-full bg-[#1B4B9C]/35" />
                    <span
                        className={`h-1.5 w-8 rounded-full transition-all duration-300 ${
                            resetSuccess
                                ? 'bg-emerald-600'
                                : tokenInvalid
                                ? 'bg-red-500'
                                : 'bg-[#1B4B9C]'
                        }`}
                    />
                </div>

                {resetSuccess ? (
                    /* ================= VIEW 1: PASSWORD RESET SUCCESS ================= */
                    <div className="text-center space-y-5">
                        <div className="flex justify-center">
                            <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shadow-sm">
                                <svg
                                    className="w-7 h-7 text-emerald-600"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2.2}
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200">
                                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-700">
                                    Security Updated
                                </span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
                                Password Updated
                            </h1>
                            <p className="text-xs font-medium text-[#462E25]/70 leading-relaxed">
                                Your password has been changed and all old sessions have been signed out.
                                Redirecting to sign in in{' '}
                                <span className="text-[#1B4B9C] font-black">{redirectSeconds}s</span>...
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => navigate('/login', { replace: true })}
                            className="btn-sheen relative overflow-hidden w-full py-3 px-6 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.5)] hover:-translate-y-0.5 transition-all duration-300 cursor-pointer"
                        >
                            Sign In Now
                        </button>
                    </div>
                ) : tokenInvalid ? (
                    /* ================= VIEW 2: EXPIRED OR INVALID LINK ================= */
                    <div className="text-center space-y-5">
                        <div className="flex justify-center">
                            <div className="w-14 h-14 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center shadow-sm">
                                <svg
                                    className="w-7 h-7 text-red-600"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                >
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                                    />
                                </svg>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-50 border border-red-200">
                                <span className="w-2 h-2 rounded-full bg-red-600" />
                                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-red-700">
                                    Link Expired
                                </span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
                                Link No Longer Valid
                            </h1>
                            <p className="text-xs font-medium text-[#462E25]/70 leading-relaxed">
                                This password reset link has expired or has already been used. Request a
                                fresh link to continue safely.
                            </p>
                        </div>

                        <Link
                            to="/forgot-password"
                            className="btn-sheen relative overflow-hidden block w-full py-3 px-6 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.5)] hover:-translate-y-0.5 transition-all duration-300"
                        >
                            Request New Link
                        </Link>
                    </div>
                ) : (
                    /* ================= VIEW 3: SET NEW PASSWORD FORM ================= */
                    <div>
                        <div className="text-center mb-6 space-y-1.5">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20">
                                <span className="w-2 h-2 rounded-full bg-[#1B4B9C]" />
                                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                                    Final Step
                                </span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
                                Set New Password
                            </h1>
                            <p className="text-xs font-medium text-[#462E25]/65">
                                Create a strong new password to secure your LuxeResin Art account.
                            </p>
                        </div>

                        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
                            {/* Accessible Zero-Overflow Honeypot Field */}
                            <div aria-hidden="true" className="sr-only">
                                <label htmlFor="reset_company_website">Company Website</label>
                                <input
                                    id="reset_company_website"
                                    name="company_website"
                                    type="text"
                                    tabIndex={-1}
                                    autoComplete="off"
                                    value={honeypot}
                                    onChange={(e) => setHoneypot(e.target.value)}
                                />
                            </div>

                            {/* NEW PASSWORD */}
                            <div>
                                <label
                                    htmlFor="reset-password"
                                    className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-1.5"
                                >
                                    New Password
                                </label>
                                <div className="relative">
                                    <input
                                        id="reset-password"
                                        type={showPassword ? 'text' : 'password'}
                                        autoComplete="new-password"
                                        maxLength={64}
                                        placeholder="Create a strong password"
                                        className={`w-full pl-4 pr-11 py-2.5 bg-[#F4F8FD] border ${
                                            errors.password
                                                ? 'border-red-500 focus:ring-red-500/20'
                                                : 'border-[#2B5CA8]/20 focus:border-[#2B5CA8] focus:ring-[#356EC4]/25'
                                        } rounded-2xl text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:outline-none focus:ring-2 transition-all text-sm font-semibold`}
                                        {...register('password', {
                                            required: 'New password is required',
                                            minLength: {
                                                value: 8,
                                                message: 'Minimum 8 characters required',
                                            },
                                            maxLength: {
                                                value: 64,
                                                message: 'Maximum 64 characters allowed',
                                            },
                                            pattern: {
                                                value: PASSWORD_REGEX,
                                                message:
                                                    'Must include uppercase, lowercase, number & special character',
                                            },
                                            validate: (val) =>
                                                getUtf8ByteLength(val) <= 72 ||
                                                'Password is too long (maximum 72 bytes allowed)',
                                        })}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((prev) => !prev)}
                                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-[#462E25]/60 hover:text-[#1B4B9C] cursor-pointer transition-colors"
                                    >
                                        <EyeIcon visible={showPassword} />
                                    </button>
                                </div>

                                {/* LIVE 5-POINT PASSWORD STRENGTH CHECKLIST */}
                                {passwordValue.length > 0 && (
                                    <div className="mt-2 p-2.5 rounded-xl bg-[#F4F8FD] border border-[#2B5CA8]/15 space-y-1.5">
                                        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
                                            <span className="text-[#462E25]/65">Password Strength</span>
                                            <span className={strengthMeta.textClass}>
                                                {strengthMeta.label} ({passedCount}/5)
                                            </span>
                                        </div>
                                        <div className="w-full h-1.5 rounded-full bg-[#DCE9FA] overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all duration-300 ${strengthMeta.barClass}`}
                                                style={{ width: `${(passedCount / 5) * 100}%` }}
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-bold">
                                            <span
                                                className={
                                                    passwordChecks.minLength
                                                        ? 'text-emerald-700'
                                                        : 'text-[#462E25]/50'
                                                }
                                            >
                                                {passwordChecks.minLength ? '✓' : '•'} 8+ characters
                                            </span>
                                            <span
                                                className={
                                                    passwordChecks.hasUpper
                                                        ? 'text-emerald-700'
                                                        : 'text-[#462E25]/50'
                                                }
                                            >
                                                {passwordChecks.hasUpper ? '✓' : '•'} Uppercase (A–Z)
                                            </span>
                                            <span
                                                className={
                                                    passwordChecks.hasLower
                                                        ? 'text-emerald-700'
                                                        : 'text-[#462E25]/50'
                                                }
                                            >
                                                {passwordChecks.hasLower ? '✓' : '•'} Lowercase (a–z)
                                            </span>
                                            <span
                                                className={
                                                    passwordChecks.hasNumber
                                                        ? 'text-emerald-700'
                                                        : 'text-[#462E25]/50'
                                                }
                                            >
                                                {passwordChecks.hasNumber ? '✓' : '•'} Number (0–9)
                                            </span>
                                            <span
                                                className={`col-span-2 ${
                                                    passwordChecks.hasSpecial
                                                        ? 'text-emerald-700'
                                                        : 'text-[#462E25]/50'
                                                }`}
                                            >
                                                {passwordChecks.hasSpecial ? '✓' : '•'} Special character
                                                (!@#$%^&*)
                                            </span>
                                        </div>
                                    </div>
                                )}

                                {errors.password && (
                                    <p className="text-red-600 text-[11px] mt-1 font-bold">
                                        {errors.password.message}
                                    </p>
                                )}
                            </div>

                            {/* CONFIRM PASSWORD */}
                            <div>
                                <label
                                    htmlFor="reset-confirm-password"
                                    className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-1.5"
                                >
                                    Confirm Password
                                </label>
                                <div className="relative">
                                    <input
                                        id="reset-confirm-password"
                                        type={showConfirmPassword ? 'text' : 'password'}
                                        autoComplete="new-password"
                                        maxLength={64}
                                        placeholder="Re-enter your new password"
                                        className={`w-full pl-4 pr-11 py-2.5 bg-[#F4F8FD] border ${
                                            errors.confirmPassword
                                                ? 'border-red-500 focus:ring-red-500/20'
                                                : passwordsMatch
                                                ? 'border-emerald-500 focus:border-emerald-600 focus:ring-emerald-500/20'
                                                : 'border-[#2B5CA8]/20 focus:border-[#2B5CA8] focus:ring-[#356EC4]/25'
                                        } rounded-2xl text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:outline-none focus:ring-2 transition-all text-sm font-semibold`}
                                        {...register('confirmPassword', {
                                            required: 'Please confirm your new password',
                                            validate: (val, formValues) =>
                                                val === formValues.password || 'Passwords do not match',
                                        })}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                                        aria-label={
                                            showConfirmPassword
                                                ? 'Hide confirm password'
                                                : 'Show confirm password'
                                        }
                                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-[#462E25]/60 hover:text-[#1B4B9C] cursor-pointer transition-colors"
                                    >
                                        <EyeIcon visible={showConfirmPassword} />
                                    </button>
                                </div>

                                {passwordsMatch && !errors.confirmPassword && (
                                    <p className="text-emerald-700 text-[11px] mt-1 font-bold">
                                        ✓ Passwords match
                                    </p>
                                )}
                                {errors.confirmPassword && (
                                    <p className="text-red-600 text-[11px] mt-1 font-bold">
                                        {errors.confirmPassword.message}
                                    </p>
                                )}
                            </div>

                            {/* SUBMIT CTA */}
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="btn-sheen relative overflow-hidden w-full flex items-center justify-center gap-2 py-3 px-6 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.5)] hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer mt-1"
                            >
                                {isSubmitting && (
                                    <span className="w-4 h-4 border-2 border-[#F7ECE6]/35 border-t-[#F7ECE6] rounded-full animate-spin" />
                                )}
                                <span>{isSubmitting ? 'Updating Password...' : 'Update Password'}</span>
                            </button>
                        </form>
                    </div>
                )}

                {/* BACK TO LOGIN LINK */}
                {!resetSuccess && (
                    <div className="mt-6 text-center border-t border-[#462E25]/10 pt-4">
                        <Link
                            to="/login"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#462E25]/70 hover:text-[#1B4B9C] transition-colors group"
                        >
                            <span className="transition-transform duration-300 group-hover:-translate-x-1 text-[#1B4B9C]">
                                &larr;
                            </span>
                            Return to <span className="text-[#1B4B9C] font-black">Sign In</span>
                        </Link>
                    </div>
                )}
            </div>
        </section>
    );
};

export default ResetPassword;