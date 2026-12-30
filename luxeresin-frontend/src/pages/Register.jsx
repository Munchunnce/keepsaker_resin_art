import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, Link, Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import axiosInstance from '../services/axiosInstance';

const DISPOSABLE_EMAIL_DOMAINS = new Set([
    'mailinator.com',
    'tempmail.com',
    'temp-mail.org',
    'guerrillamail.com',
    'guerrillamail.net',
    '10minutemail.com',
    'yopmail.com',
    'sharklasers.com',
    'trashmail.com',
    'fakeinbox.com',
    'dispostable.com',
    'getnada.com',
    'maildrop.cc',
    'mintemail.com',
    'throwawaymail.com',
    'mohmal.com',
    'emailondeck.com',
]);

const NAME_REGEX = /^[a-zA-Z\s.'-]+$/;
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/;

const getPasswordChecks = (pwd = '') => ({
    minLength: pwd.length >= 8,
    hasUpper: /[A-Z]/.test(pwd),
    hasLower: /[a-z]/.test(pwd),
    hasNumber: /\d/.test(pwd),
    hasSpecial: /[^A-Za-z0-9]/.test(pwd),
});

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

const Register = () => {
    const navigate = useNavigate();
    const { isAuthenticated } = useSelector((state) => state.auth || {});

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm({ mode: 'onTouched' });

    const [passwordValue, setPasswordValue] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [showRepeatPassword, setShowRepeatPassword] = useState(false);
    const [acceptedTerms, setAcceptedTerms] = useState(false);
    const [termsError, setTermsError] = useState('');
    const [honeypot, setHoneypot] = useState('');
    const [isHumanReady, setIsHumanReady] = useState(false);
    const [shouldRedirect, setShouldRedirect] = useState(false);

    useEffect(() => {
        const readyTimer = setTimeout(() => {
            setIsHumanReady(true);
        }, 1500);
        return () => clearTimeout(readyTimer);
    }, []);

    useEffect(() => {
        if (!shouldRedirect) return undefined;
        const redirectTimer = setTimeout(() => {
            navigate('/login', { replace: true });
        }, 1400);
        return () => clearTimeout(redirectTimer);
    }, [shouldRedirect, navigate]);

    if (isAuthenticated) {
        return <Navigate to="/" replace />;
    }

    const passwordChecks = getPasswordChecks(passwordValue);
    const passedCount = Object.values(passwordChecks).filter(Boolean).length;
    const strengthMeta =
        passedCount <= 2
            ? { label: 'Weak', barClass: 'bg-red-500', textClass: 'text-red-600' }
            : passedCount <= 4
            ? { label: 'Good', barClass: 'bg-amber-500', textClass: 'text-amber-700' }
            : { label: 'Strong', barClass: 'bg-emerald-600', textClass: 'text-emerald-700' };

    const passwordField = register('password', {
        required: 'Password is required',
        minLength: { value: 8, message: 'Minimum 8 characters required' },
        maxLength: { value: 64, message: 'Maximum 64 characters allowed' },
        pattern: {
            value: PASSWORD_REGEX,
            message: 'Must include uppercase, lowercase, number & special character',
        },
    });

    const onSubmit = async (data) => {
        if (shouldRedirect) return;

        if (honeypot.trim() !== '') {
            toast.error('Unable to process registration. Please refresh and try again.');
            return;
        }

        if (!isHumanReady) {
            toast.error('Please review your details briefly before creating an account.');
            return;
        }

        if (!acceptedTerms) {
            setTermsError('Please accept the Terms & Conditions and Privacy Policy.');
            return;
        }
        setTermsError('');

        const cleanName = String(data.name || '').trim().replace(/\s+/g, ' ');
        const cleanEmail = String(data.email || '').trim().toLowerCase();

        try {
            const response = await axiosInstance.post('/register', {
                name: cleanName,
                email: cleanEmail,
                password: data.password,
                repeat_password: data.repeat_password,
            });

            toast.success(response.data?.message || 'Account created successfully! Please sign in.');
            setShouldRedirect(true);
        } catch (error) {
            const status = error.response?.status;
            const errorMsg =
                status === 429
                    ? 'Too many registration attempts. Please wait a few minutes and try again.'
                    : error.response?.data?.message ||
                      'Unable to create account right now. Please try again.';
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

                {/* HEADER */}
                <div className="text-center mb-6 space-y-1.5">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20">
                        <span className="w-2 h-2 rounded-full bg-[#1B4B9C]" />
                        <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                            Collector Registration
                        </span>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
                        Create Your Account
                    </h1>
                    <p className="text-xs font-medium text-[#462E25]/65">
                        Join LuxeResin Art to track handcrafted orders, reviews, and LuxeResin Pay.
                    </p>
                </div>

                {/* FORM */}
                <form onSubmit={handleFormSubmit} noValidate className="space-y-3.5">
                    {/* Accessible Zero-Overflow Honeypot Field */}
                    <div aria-hidden="true" className="sr-only">
                        <label htmlFor="company_website">Company Website</label>
                        <input
                            id="company_website"
                            name="company_website"
                            type="text"
                            tabIndex={-1}
                            autoComplete="off"
                            value={honeypot}
                            onChange={(e) => setHoneypot(e.target.value)}
                        />
                    </div>

                    {/* FULL NAME */}
                    <div>
                        <label
                            htmlFor="register-name"
                            className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-1.5"
                        >
                            Full Name
                        </label>
                        <input
                            id="register-name"
                            type="text"
                            autoComplete="name"
                            maxLength={60}
                            placeholder="e.g. Aarav Sharma"
                            className={`w-full px-4 py-2.5 bg-[#F4F8FD] border ${
                                errors.name
                                    ? 'border-red-500 focus:ring-red-500/20'
                                    : 'border-[#2B5CA8]/20 focus:border-[#2B5CA8] focus:ring-[#356EC4]/25'
                            } rounded-2xl text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:outline-none focus:ring-2 transition-all text-sm font-semibold`}
                            {...register('name', {
                                required: 'Full name is required',
                                validate: (val) => {
                                    const trimmed = String(val || '').trim();
                                    if (trimmed.length < 3) return 'Minimum 3 characters required';
                                    if (trimmed.length > 60) return 'Maximum 60 characters allowed';
                                    if (!NAME_REGEX.test(trimmed)) {
                                        return 'Only letters, spaces, dots, hyphens & apostrophes allowed';
                                    }
                                    return true;
                                },
                            })}
                        />
                        {errors.name && (
                            <p className="text-red-600 text-[11px] mt-1 font-bold">
                                {errors.name.message}
                            </p>
                        )}
                    </div>

                    {/* EMAIL ADDRESS */}
                    <div>
                        <label
                            htmlFor="register-email"
                            className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-1.5"
                        >
                            Email Address
                        </label>
                        <input
                            id="register-email"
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
                                    if (!EMAIL_REGEX.test(clean)) {
                                        return 'Please enter a valid email address';
                                    }
                                    const domain = clean.split('@')[1] || '';
                                    if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
                                        return 'Temporary/disposable emails are not allowed. Use a real email.';
                                    }
                                    return true;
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
                        <label
                            htmlFor="register-password"
                            className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-1.5"
                        >
                            Password
                        </label>
                        <div className="relative">
                            <input
                                id="register-password"
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                maxLength={64}
                                placeholder="Create a strong password"
                                className={`w-full pl-4 pr-11 py-2.5 bg-[#F4F8FD] border ${
                                    errors.password
                                        ? 'border-red-500 focus:ring-red-500/20'
                                        : 'border-[#2B5CA8]/20 focus:border-[#2B5CA8] focus:ring-[#356EC4]/25'
                                } rounded-2xl text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:outline-none focus:ring-2 transition-all text-sm font-semibold`}
                                {...passwordField}
                                onChange={(e) => {
                                    passwordField.onChange(e);
                                    setPasswordValue(e.target.value);
                                }}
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
                                    <span className={passwordChecks.minLength ? 'text-emerald-700' : 'text-[#462E25]/50'}>
                                        {passwordChecks.minLength ? '✓' : '•'} 8+ characters
                                    </span>
                                    <span className={passwordChecks.hasUpper ? 'text-emerald-700' : 'text-[#462E25]/50'}>
                                        {passwordChecks.hasUpper ? '✓' : '•'} Uppercase (A–Z)
                                    </span>
                                    <span className={passwordChecks.hasLower ? 'text-emerald-700' : 'text-[#462E25]/50'}>
                                        {passwordChecks.hasLower ? '✓' : '•'} Lowercase (a–z)
                                    </span>
                                    <span className={passwordChecks.hasNumber ? 'text-emerald-700' : 'text-[#462E25]/50'}>
                                        {passwordChecks.hasNumber ? '✓' : '•'} Number (0–9)
                                    </span>
                                    <span className={`col-span-2 ${passwordChecks.hasSpecial ? 'text-emerald-700' : 'text-[#462E25]/50'}`}>
                                        {passwordChecks.hasSpecial ? '✓' : '•'} Special character (!@#$%^&*)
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

                    {/* REPEAT PASSWORD */}
                    <div>
                        <label
                            htmlFor="register-repeat-password"
                            className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-1.5"
                        >
                            Confirm Password
                        </label>
                        <div className="relative">
                            <input
                                id="register-repeat-password"
                                type={showRepeatPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                maxLength={64}
                                placeholder="Re-enter your password"
                                className={`w-full pl-4 pr-11 py-2.5 bg-[#F4F8FD] border ${
                                    errors.repeat_password
                                        ? 'border-red-500 focus:ring-red-500/20'
                                        : 'border-[#2B5CA8]/20 focus:border-[#2B5CA8] focus:ring-[#356EC4]/25'
                                } rounded-2xl text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:outline-none focus:ring-2 transition-all text-sm font-semibold`}
                                {...register('repeat_password', {
                                    required: 'Please confirm your password',
                                    validate: (value, formValues) =>
                                        value === formValues.password || 'Passwords do not match',
                                })}
                            />
                            <button
                                type="button"
                                onClick={() => setShowRepeatPassword((prev) => !prev)}
                                aria-label={
                                    showRepeatPassword
                                        ? 'Hide confirm password'
                                        : 'Show confirm password'
                                }
                                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-[#462E25]/60 hover:text-[#1B4B9C] cursor-pointer transition-colors"
                            >
                                <EyeIcon open={showRepeatPassword} />
                            </button>
                        </div>
                        {errors.repeat_password && (
                            <p className="text-red-600 text-[11px] mt-1 font-bold">
                                {errors.repeat_password.message}
                            </p>
                        )}
                    </div>

                    {/* EXPLICIT LEGAL CONSENT */}
                    <div className="pt-1">
                        <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={acceptedTerms}
                                onChange={(e) => {
                                    setAcceptedTerms(e.target.checked);
                                    if (e.target.checked) setTermsError('');
                                }}
                                className="mt-0.5 w-4 h-4 rounded accent-[#1B4B9C] cursor-pointer shrink-0"
                            />
                            <span className="text-xs font-medium text-[#462E25]/75 leading-relaxed">
                                I agree to LuxeResin Art&apos;s{' '}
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
                            </span>
                        </label>
                        {termsError && (
                            <p className="text-red-600 text-[11px] mt-1 font-bold">{termsError}</p>
                        )}
                    </div>

                    {/* SUBMIT CTA */}
                    <button
                        type="submit"
                        disabled={isSubmitting || shouldRedirect}
                        className="btn-sheen relative overflow-hidden w-full py-3 px-6 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.5)] hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer mt-1"
                    >
                        {isSubmitting
                            ? 'Creating Account...'
                            : shouldRedirect
                            ? 'Redirecting to Sign In...'
                            : 'Create Account'}
                    </button>
                </form>

                {/* LOGIN LINK */}
                <div className="mt-6 text-center border-t border-[#462E25]/10 pt-4">
                    <p className="text-xs font-medium text-[#462E25]/70">
                        Already have an account?{' '}
                        <Link
                            to="/login"
                            className="text-[#1B4B9C] font-black hover:text-[#462E25] hover:underline transition-colors"
                        >
                            Sign in here
                        </Link>
                    </p>
                </div>
            </div>
        </section>
    );
};

export default Register;