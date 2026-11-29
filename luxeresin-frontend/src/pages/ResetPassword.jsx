import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import axiosInstance, { clearAccessToken } from '../services/axiosInstance';

const TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/i;

const getPasswordStrength = (pwd = '') => {
    let score = 0;
    if (pwd.length >= 8) score += 1;
    if (pwd.length >= 12) score += 1;
    if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1;
    if (/[0-9]/.test(pwd) || /[^A-Za-z0-9]/.test(pwd)) score += 1;

    if (!pwd) return { score: 0, label: '', barClass: 'w-0 bg-transparent', textClass: 'text-gray-400' };
    if (score <= 1) return { score, label: 'Weak', barClass: 'w-1/4 bg-red-500', textClass: 'text-red-400' };
    if (score === 2) return { score, label: 'Fair', barClass: 'w-2/4 bg-amber-400', textClass: 'text-amber-300' };
    if (score === 3) return { score, label: 'Strong', barClass: 'w-3/4 bg-[#D4AF37]', textClass: 'text-[#D4AF37]' };
    return { score, label: 'Vault Grade', barClass: 'w-full bg-emerald-400', textClass: 'text-emerald-300' };
};

const EyeIcon = ({ visible }) =>
    visible ? (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M13.875 18.825A10.05 10.05 0 0112 19c-5 0-9-4-10-7a18.8 18.8 0 013.45-4.95M9.88 9.88A3 3 0 0114.12 14.12M6.1 6.1L18 18M10.73 5.08A10.43 10.43 0 0112 5c5 0 9 4 10 7a18.9 18.9 0 01-2.16 3.19"
            />
        </svg>
    ) : (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
            />
            <circle cx="12" cy="12" r="3" />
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
        defaultValues: {
            password: '',
            confirmPassword: '',
        },
    });

    const [mounted, setMounted] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [resetSuccess, setResetSuccess] = useState(false);
    const [invalidatedToken, setInvalidatedToken] = useState(null);
    const [redirectSeconds, setRedirectSeconds] = useState(3);

    // React Compiler compatible live field watchers
    const passwordValue = useWatch({ control, name: 'password' }) || '';
    const confirmPasswordValue = useWatch({ control, name: 'confirmPassword' }) || '';

    const tokenInvalid = !TOKEN_HEX_REGEX.test(cleanToken) || invalidatedToken === cleanToken;
    const strength = getPasswordStrength(passwordValue);
    const passwordsMatch =
        Boolean(passwordValue) && Boolean(confirmPasswordValue) && passwordValue === confirmPasswordValue;

    // Smooth entry animation on mount
    useEffect(() => {
        const frameId = requestAnimationFrame(() => setMounted(true));
        return () => cancelAnimationFrame(frameId);
    }, []);

    // Auto-redirect countdown after successful password reset
    useEffect(() => {
        if (!resetSuccess) return;
        if (redirectSeconds <= 0) {
            navigate('/login', { replace: true });
            return;
        }
        const timer = setTimeout(() => {
            setRedirectSeconds((prev) => prev - 1);
        }, 1000);
        return () => clearTimeout(timer);
    }, [resetSuccess, redirectSeconds, navigate]);

    const onSubmit = async (data) => {
        try {
            const response = await axiosInstance.post(`/reset-password/${cleanToken}`, {
                password: data.password,
                confirmPassword: data.confirmPassword,
            });

            clearAccessToken();
            setResetSuccess(true);
            toast.success(response.data?.message || 'Password updated! Redirecting to login...');
        } catch (error) {
            const status = error.response?.status;
            const errorMsg =
                error.response?.data?.message || 'Unable to reset password. Please try again.';

            if (status === 400 && /expired|invalid/i.test(errorMsg)) {
                setInvalidatedToken(cleanToken);
            }
            toast.error(errorMsg);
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

            {/* 3D FLOATING GLASS CARD */}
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
                    <span className="h-1.5 w-3 rounded-full bg-[#D4AF37]/40" />
                    <span className="h-1.5 w-3 rounded-full bg-[#D4AF37]/40" />
                    <span className="h-1.5 w-8 rounded-full bg-[#D4AF37] shadow-[0_0_10px_#D4AF37]" />
                </div>

                {resetSuccess ? (
                    /* ================= VIEW 1: PASSWORD RESET SUCCESS ================= */
                    <div className="relative z-20 text-center space-y-6">
                        <div className="flex justify-center">
                            <div className="relative">
                                <div className="absolute inset-0 rounded-full bg-emerald-400/30 blur-lg animate-pulse" />
                                <div className="relative w-16 h-16 rounded-full bg-[#050505] border border-emerald-400/70 flex items-center justify-center shadow-[0_0_30px_rgba(52,211,153,0.3)]">
                                    <svg
                                        className="w-8 h-8 text-emerald-300"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={2.2}
                                    >
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                    </svg>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <p className="text-[10px] font-black text-emerald-300 uppercase tracking-[0.4em]">
                                Security Updated
                            </p>
                            <h2 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728]">
                                New Key Forged
                            </h2>
                            <p className="text-xs text-gray-300 leading-relaxed">
                                Your password has been updated and all old sessions have been signed out.
                                Redirecting to login in{' '}
                                <span className="text-[#FCF6BA] font-black">{redirectSeconds}s</span>...
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => navigate('/login', { replace: true })}
                            className="w-full relative overflow-hidden group/btn py-4 px-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest rounded-sm transition-all duration-500 shadow-[0_0_20px_rgba(212,175,55,0.4)] hover:shadow-[0_0_40px_rgba(212,175,55,0.8)] cursor-pointer transform-gpu hover:scale-[1.03]"
                        >
                            <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/40 to-transparent -translate-x-full group-hover/btn:translate-x-full transition-transform duration-1000" />
                            <span className="relative z-10">Enter The Vault Now</span>
                        </button>
                    </div>
                ) : tokenInvalid ? (
                    /* ================= VIEW 2: EXPIRED OR INVALID LINK ================= */
                    <div className="relative z-20 text-center space-y-6">
                        <div className="flex justify-center">
                            <div className="relative">
                                <div className="absolute inset-0 rounded-full bg-red-500/25 blur-lg animate-pulse" />
                                <div className="relative w-16 h-16 rounded-full bg-[#050505] border border-red-500/60 flex items-center justify-center">
                                    <svg
                                        className="w-8 h-8 text-red-400"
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
                        </div>

                        <div className="space-y-2">
                            <p className="text-[10px] font-black text-red-400 uppercase tracking-[0.4em]">
                                Link Expired
                            </p>
                            <h2 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728]">
                                Key No Longer Valid
                            </h2>
                            <p className="text-xs text-gray-300 leading-relaxed">
                                This reset link has expired or has already been used. Request a fresh link to
                                continue safely.
                            </p>
                        </div>

                        <Link
                            to="/forgot-password"
                            className="block w-full relative overflow-hidden group/btn py-4 px-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest rounded-sm transition-all duration-500 shadow-[0_0_20px_rgba(212,175,55,0.4)] hover:shadow-[0_0_40px_rgba(212,175,55,0.8)] transform-gpu hover:scale-[1.03]"
                        >
                            <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/40 to-transparent -translate-x-full group-hover/btn:translate-x-full transition-transform duration-1000" />
                            <span className="relative z-10">Request New Link</span>
                        </Link>
                    </div>
                ) : (
                    /* ================= VIEW 3: SET NEW PASSWORD FORM ================= */
                    <div className="relative z-20">
                        <div className="text-center mb-8 space-y-2.5">
                            <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.4em]">
                                Final Step
                            </p>
                            <h2 className="text-3xl sm:text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight pb-1 drop-shadow-[0_5px_15px_rgba(212,175,55,0.4)]">
                                Forge New Key
                            </h2>
                            <p className="text-xs text-gray-300 font-medium">
                                Choose a strong password with at least 8 characters.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
                            {/* NEW PASSWORD */}
                            <div className="group/input relative">
                                <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-300 mb-2 group-focus-within/input:text-[#D4AF37] transition-colors">
                                    New Password
                                </label>
                                <div className="relative">
                                    <input
                                        type={showPassword ? 'text' : 'password'}
                                        autoComplete="new-password"
                                        className={`w-full pl-4 pr-11 py-3.5 bg-[#050505]/80 border ${
                                            errors.password ? 'border-red-500/80' : 'border-white/10'
                                        } rounded-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#D4AF37] focus:border-[#D4AF37] hover:border-white/30 transition-all shadow-inner text-sm font-bold`}
                                        placeholder="Minimum 8 characters"
                                        {...register('password', {
                                            required: 'New password is required',
                                            minLength: {
                                                value: 8,
                                                message: 'Password must be at least 8 characters',
                                            },
                                            maxLength: {
                                                value: 64,
                                                message: 'Password cannot exceed 64 characters',
                                            },
                                        })}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((prev) => !prev)}
                                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#D4AF37] transition-colors cursor-pointer"
                                    >
                                        <EyeIcon visible={showPassword} />
                                    </button>
                                </div>

                                {/* LIVE STRENGTH METER */}
                                {passwordValue && (
                                    <div className="mt-2.5 space-y-1.5">
                                        <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all duration-500 ${strength.barClass}`}
                                            />
                                        </div>
                                        <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-wider">
                                            <span className="text-gray-400">Strength</span>
                                            <span className={strength.textClass}>{strength.label}</span>
                                        </div>
                                    </div>
                                )}

                                {errors.password && (
                                    <p className="text-red-400 text-[10px] mt-1.5 font-bold uppercase tracking-wide">
                                        {errors.password.message}
                                    </p>
                                )}
                            </div>

                            {/* CONFIRM PASSWORD */}
                            <div className="group/input relative">
                                <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-300 mb-2 group-focus-within/input:text-[#D4AF37] transition-colors">
                                    Confirm Password
                                </label>
                                <div className="relative">
                                    <input
                                        type={showConfirmPassword ? 'text' : 'password'}
                                        autoComplete="new-password"
                                        className={`w-full pl-4 pr-11 py-3.5 bg-[#050505]/80 border ${
                                            errors.confirmPassword
                                                ? 'border-red-500/80'
                                                : passwordsMatch
                                                ? 'border-emerald-400/70'
                                                : 'border-white/10'
                                        } rounded-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#D4AF37] focus:border-[#D4AF37] hover:border-white/30 transition-all shadow-inner text-sm font-bold`}
                                        placeholder="Re-enter new password"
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
                                            showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                                        }
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#D4AF37] transition-colors cursor-pointer"
                                    >
                                        <EyeIcon visible={showConfirmPassword} />
                                    </button>
                                </div>

                                {passwordsMatch && !errors.confirmPassword && (
                                    <p className="text-emerald-300 text-[10px] mt-1.5 font-bold uppercase tracking-wide">
                                        Keys match
                                    </p>
                                )}
                                {errors.confirmPassword && (
                                    <p className="text-red-400 text-[10px] mt-1.5 font-bold uppercase tracking-wide">
                                        {errors.confirmPassword.message}
                                    </p>
                                )}
                            </div>

                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="w-full relative overflow-hidden group/btn flex items-center justify-center gap-2 py-4 px-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest rounded-sm focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-500 shadow-[0_0_20px_rgba(212,175,55,0.4)] hover:shadow-[0_0_40px_rgba(212,175,55,0.8)] mt-4 cursor-pointer transform-gpu hover:scale-[1.03]"
                            >
                                <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/40 to-transparent -translate-x-full group-hover/btn:translate-x-full transition-transform duration-1000" />
                                {isSubmitting && (
                                    <span className="relative z-10 w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                                )}
                                <span className="relative z-10">
                                    {isSubmitting ? 'Updating Key...' : 'Update Password'}
                                </span>
                            </button>
                        </form>
                    </div>
                )}

                {/* BACK TO LOGIN FOOTER */}
                {!resetSuccess && (
                    <div className="mt-8 text-center border-t border-white/10 pt-6 relative z-20">
                        <Link
                            to="/login"
                            className="inline-flex items-center gap-2 text-xs text-gray-300 hover:text-[#FCF6BA] font-bold tracking-wider transition-colors group/back"
                        >
                            <span className="transition-transform duration-300 group-hover/back:-translate-x-1 text-[#D4AF37]">
                                &larr;
                            </span>
                            Return to <span className="text-[#D4AF37] font-black">Vault Login</span>
                        </Link>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ResetPassword;