import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useLocation, Link, Navigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import axiosInstance, { setAccessToken } from '../services/axiosInstance';
import { verifyAuthStatus } from '../features/auth/authSlice';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Open-redirect guard: sirf safe internal paths allow honge
const getSafeRedirectPath = (rawPath) => {
    if (typeof rawPath !== 'string') return '/';
    const trimmed = rawPath.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
    if (trimmed === '/login' || trimmed === '/register') return '/';
    return trimmed;
};

const EyeIcon = ({ open }) =>
    open ? (
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
            />
        </svg>
    ) : (
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
            />
        </svg>
    );

const Login = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const dispatch = useDispatch();
    const { isAuthenticated } = useSelector((state) => state.auth || {});

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm({ mode: 'onTouched' });

    const [showPassword, setShowPassword] = useState(false);
    const [honeypot, setHoneypot] = useState('');
    const [restrictionAlert, setRestrictionAlert] = useState('');

    const safeFrom = getSafeRedirectPath(location.state?.from?.pathname);

    if (isAuthenticated) {
        return <Navigate to={safeFrom} replace />;
    }

    const onSubmit = async (data) => {
        setRestrictionAlert('');

        // Silent bot honeypot trap (backend ko nahi bheja jata)
        if (honeypot.trim() !== '') {
            toast.error('Unable to sign in right now. Please refresh and try again.');
            return;
        }

        const cleanEmail = String(data.email || '').trim().toLowerCase();

        try {
            const response = await axiosInstance.post('/login', {
                email: cleanEmail,
                password: data.password,
            });

            const token = response.data?.access_token;
            if (!token) {
                throw new Error('Authentication token missing in server response.');
            }

            setAccessToken(token);
            await dispatch(verifyAuthStatus()).unwrap();

            toast.success('Welcome back to LuxeResin Art!');
            navigate(safeFrom, { replace: true });
        } catch (error) {
            // Half-authenticated state se bachne ke liye memory token clear karo
            setAccessToken(null);

            const status = error?.response?.status;
            const code = error?.response?.data?.code;
            const serverMsg = error?.response?.data?.message;

            if (status === 403 && code === 'ACCOUNT_RESTRICTED') {
                const msg =
                    serverMsg ||
                    'Your account is currently restricted. Please contact LuxeResin Art support.';
                setRestrictionAlert(msg);
                toast.error(msg);
                return;
            }

            const errorMsg =
                status === 429
                    ? serverMsg ||
                      'Too many login attempts. Please wait a few minutes and try again.'
                    : serverMsg || 'Invalid email or password. Please try again.';
            toast.error(errorMsg);
        }
    };

    const handleFormSubmit = (e) => {
        handleSubmit(onSubmit)(e);
    };

    return (
        <section className="relative w-full min-h-[calc(100vh-5rem)] flex items-center justify-center px-4 py-8 sm:py-10 overflow-hidden bg-gradient-to-br from-[#1B4B9C] via-[#346DC3] to-[#508AD9]">
            {/* Isolated Ambient Glow Layer — Extra Scrollbar Rokne Ke Liye */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-white/15 blur-3xl" />
                <div className="absolute -bottom-24 -right-20 w-80 h-80 rounded-full bg-[#0F2752]/35 blur-3xl" />
            </div>

            {/* MAIN PORCELAIN GLASS CARD */}
            <div className="relative z-10 w-full max-w-md bg-[#FFFDFB]/95 backdrop-blur-xl rounded-[28px] border border-white p-6 sm:p-8 text-[#462E25] shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.16)] overflow-hidden">
                {/* Top Sky-to-Espresso Accent Strip */}
                <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                {/* HEADER */}
                <div className="text-center mb-6 space-y-1.5">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20">
                        <span className="w-2 h-2 rounded-full bg-[#1B4B9C]" />
                        <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                            Collector Sign In
                        </span>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
                        Welcome Back
                    </h1>
                    <p className="text-xs font-medium text-[#462E25]/65">
                        Sign in to access your orders, wishlist vault, and LuxeResin Pay.
                    </p>
                </div>

                {/* ACCOUNT RESTRICTED BANNER (403) */}
                {restrictionAlert && (
                    <div
                        role="alert"
                        className="mb-4 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold leading-relaxed"
                    >
                        {restrictionAlert}
                    </div>
                )}

                {/* FORM */}
                <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
                    {/* Accessible Zero-Overflow Honeypot Field */}
                    <div aria-hidden="true" className="sr-only">
                        <label htmlFor="login_company_website">Company Website</label>
                        <input
                            id="login_company_website"
                            name="company_website"
                            type="text"
                            tabIndex={-1}
                            autoComplete="off"
                            value={honeypot}
                            onChange={(e) => setHoneypot(e.target.value)}
                        />
                    </div>

                    {/* EMAIL ADDRESS */}
                    <div>
                        <label
                            htmlFor="login-email"
                            className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-1.5"
                        >
                            Email Address
                        </label>
                        <input
                            id="login-email"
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

                    {/* PASSWORD */}
                    <div>
                        <div className="flex items-center justify-between mb-1.5">
                            <label
                                htmlFor="login-password"
                                className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75"
                            >
                                Password
                            </label>
                            <Link
                                to="/forgot-password"
                                className="text-[11px] font-extrabold text-[#1B4B9C] hover:text-[#462E25] hover:underline transition-colors"
                            >
                                Forgot password?
                            </Link>
                        </div>
                        <div className="relative">
                            <input
                                id="login-password"
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="current-password"
                                maxLength={72}
                                placeholder="Enter your password"
                                className={`w-full pl-4 pr-11 py-2.5 bg-[#F4F8FD] border ${
                                    errors.password
                                        ? 'border-red-500 focus:ring-red-500/20'
                                        : 'border-[#2B5CA8]/20 focus:border-[#2B5CA8] focus:ring-[#356EC4]/25'
                                } rounded-2xl text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:outline-none focus:ring-2 transition-all text-sm font-semibold`}
                                {...register('password', {
                                    required: 'Password is required',
                                    maxLength: {
                                        value: 72,
                                        message: 'Password cannot exceed 72 characters',
                                    },
                                })}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword((prev) => !prev)}
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-[#462E25]/60 hover:text-[#1B4B9C] cursor-pointer transition-colors"
                            >
                                <EyeIcon open={showPassword} />
                            </button>
                        </div>
                        {errors.password && (
                            <p className="text-red-600 text-[11px] mt-1 font-bold">
                                {errors.password.message}
                            </p>
                        )}
                    </div>

                    {/* LEGAL CONSENT LINE */}
                    <p className="text-[11px] font-medium text-[#462E25]/65 text-center leading-relaxed pt-1">
                        By signing in, you agree to LuxeResin Art&apos;s{' '}
                        <Link
                            to="/terms-and-conditions"
                            className="text-[#1B4B9C] font-extrabold hover:underline"
                        >
                            Terms &amp; Conditions
                        </Link>{' '}
                        and{' '}
                        <Link
                            to="/privacy-policy"
                            className="text-[#1B4B9C] font-extrabold hover:underline"
                        >
                            Privacy Policy
                        </Link>
                        .
                    </p>

                    {/* SUBMIT CTA */}
                    <button
                        type="submit"
                        disabled={isSubmitting}
                        className="btn-sheen relative overflow-hidden w-full py-3 px-6 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.5)] hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer mt-1"
                    >
                        {isSubmitting ? 'Signing In...' : 'Sign In'}
                    </button>
                </form>

                {/* REGISTER LINK */}
                <div className="mt-6 text-center border-t border-[#462E25]/10 pt-4">
                    <p className="text-xs font-medium text-[#462E25]/70">
                        New to LuxeResin Art?{' '}
                        <Link
                            to="/register"
                            className="text-[#1B4B9C] font-black hover:text-[#462E25] hover:underline transition-colors"
                        >
                            Create an account
                        </Link>
                    </p>
                </div>
            </div>
        </section>
    );
};

export default Login;