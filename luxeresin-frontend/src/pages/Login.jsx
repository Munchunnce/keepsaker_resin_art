import { useForm } from 'react-hook-form';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import axiosInstance, { setAccessToken } from '../services/axiosInstance'; 
import { verifyAuthStatus } from '../features/auth/authSlice'; 

const Login = () => {
    const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm();
    const navigate = useNavigate();
    const location = useLocation();
    const dispatch = useDispatch();

    const from = location.state?.from?.pathname || '/';

    const onSubmit = async (data) => {
        try {
            const response = await axiosInstance.post('/login', {
                email: data.email,
                password: data.password
            });

            const token = response.data.access_token;
            setAccessToken(token);

            await dispatch(verifyAuthStatus()).unwrap();

            toast.success('Welcome back to The Vault! 💎');
            navigate(from, { replace: true });

        } catch (error) {
            const errorMsg = error.response?.data?.message || 'Invalid keys to the vault.';
            toast.error(errorMsg);
        }
    };

    return (
        <div className="min-h-screen relative flex items-center justify-center p-4 overflow-hidden group perspective-1000">

            {/* FULL SCREEN HD ANIMATED BACKGROUND WITH 3D HOVER */}
            <div className="absolute inset-0 z-0 overflow-hidden bg-black">
                <img 
                    src="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=100&w=2560&auto=format&fit=crop" 
                    alt="Luxury HD Resin Art" 
                    className="w-full h-full object-cover scale-110 opacity-85 contrast-125 saturate-[1.2] transition-all duration-[15000ms] ease-out group-hover:scale-125 group-hover:rotate-2 animate-[pulse_8s_ease-in-out_infinite]"
                />
                
                {/* LIGHTER OVERLAYS */}
                <div className="absolute inset-0 bg-gradient-to-b from-[#050505]/70 via-[#050505]/20 to-[#050505]/80 transition-opacity duration-1000 group-hover:opacity-80"></div>
                <div className="absolute inset-0 bg-[#D4AF37]/10 mix-blend-overlay pointer-events-none animate-pulse"></div>
            </div>

            {/* 3D FLOATING CENTERED FORM */}
            <div className="relative z-10 w-full max-w-md bg-[#0a0a0a]/60 backdrop-blur-2xl rounded-2xl shadow-[0_10px_40px_rgba(0,0,0,0.8)] border border-white/10 hover:border-[#D4AF37]/50 hover:shadow-[0_20px_80px_rgba(212,175,55,0.3)] transition-all duration-500 transform-gpu hover:-translate-y-3 hover:scale-[1.02] p-8 sm:p-10">
                
                {/* BACK GLOW EFFECT */}
                <div className="absolute -inset-1 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] rounded-2xl blur-xl opacity-0 hover:opacity-20 transition-opacity duration-700 pointer-events-none -z-10"></div>

                {/* HEADER */}
                <div className="text-center mb-10 space-y-3 relative z-20">
                    <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.4em] group-hover:tracking-[0.6em] transition-all duration-700 drop-shadow-md">Return to Excellence</p>
                    <h2 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight pb-1 drop-shadow-[0_5px_15px_rgba(212,175,55,0.4)]">
                        Enter The Vault
                    </h2>
                    <p className="text-xs text-gray-200 font-medium tracking-wide drop-shadow-sm">
                        Use your keys to access your curated collection.
                    </p>
                </div>

                {/* FORM */}
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 relative z-20">
                    
                    <div className="group/input relative">
                        <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-300 mb-2 group-focus-within/input:text-[#D4AF37] transition-colors drop-shadow-md">
                            Email Address
                        </label>
                        <input
                            type="email"
                            className={`w-full px-4 py-3 bg-[#050505]/80 border ${errors.email ? 'border-red-500/80' : 'border-white/10'} rounded-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#D4AF37] focus:border-[#D4AF37] hover:border-white/30 transition-all shadow-inner text-sm font-bold`}
                            placeholder="munchun@example.com"
                            {...register('email', { required: 'Email is required' })}
                        />
                        {errors.email && <p className="text-red-400 text-[10px] mt-1.5 font-bold uppercase tracking-wide drop-shadow-md">{errors.email.message}</p>}
                    </div>

                    <div className="group/input relative">
                        <div className="flex justify-between items-center mb-2">
                            <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-300 group-focus-within/input:text-[#D4AF37] transition-colors drop-shadow-md">
                                Password
                            </label>
                            <Link to="/forgot-password" className="text-[10px] font-bold text-gray-400 hover:text-[#D4AF37] transition-colors uppercase tracking-widest">
                                Forgot password?
                            </Link>
                        </div>
                        <input
                            type="password"
                            className={`w-full px-4 py-3 bg-[#050505]/80 border ${errors.password ? 'border-red-500/80' : 'border-white/10'} rounded-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#D4AF37] focus:border-[#D4AF37] hover:border-white/30 transition-all shadow-inner text-sm font-bold`}
                            placeholder="••••••••"
                            {...register('password', { required: 'Password is required' })}
                        />
                        {errors.password && <p className="text-red-400 text-[10px] mt-1.5 font-bold uppercase tracking-wide drop-shadow-md">{errors.password.message}</p>}
                    </div>

                    {/* LEGAL CONSENT LINE */}
                    <p className="text-[11px] text-gray-300 text-center leading-relaxed pt-1">
                        By signing in, you agree to LuxeResin Art&apos;s{' '}
                        <Link
                            to="/terms-and-conditions"
                            className="text-[#D4AF37] font-bold hover:text-[#FCF6BA] underline transition-colors"
                        >
                            Terms &amp; Conditions
                        </Link>{' '}
                        and{' '}
                        <Link
                            to="/privacy-policy"
                            className="text-[#D4AF37] font-bold hover:text-[#FCF6BA] underline transition-colors"
                        >
                            Privacy Policy
                        </Link>
                        .
                    </p>

                    <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full relative overflow-hidden group/btn flex justify-center py-4 px-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest rounded-sm focus:outline-none disabled:opacity-50 transition-all duration-500 shadow-[0_0_20px_rgba(212,175,55,0.4)] hover:shadow-[0_0_40px_rgba(212,175,55,0.8)] mt-4 cursor-pointer transform-gpu hover:scale-105"
                    >
                        {/* Shimmer Effect */}
                        <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/40 to-transparent -translate-x-full group-hover/btn:translate-x-full transition-transform duration-1000"></div>
                        <span className="relative z-10">{isSubmitting ? 'Unlocking...' : 'Unlock Now'}</span>
                    </button>
                </form>

                {/* REGISTER LINK */}
                <div className="mt-8 text-center border-t border-white/10 pt-6 relative z-20">
                    <p className="text-xs text-gray-300 font-medium drop-shadow-sm">
                        New to the Vault?{' '}
                        <Link to="/register" className="text-[#D4AF37] font-black hover:text-[#FCF6BA] hover:underline transition-colors tracking-widest drop-shadow-[0_0_8px_rgba(212,175,55,0.6)]">
                            Create an account
                        </Link>
                    </p>
                </div>
            </div>
        </div>
    );
};

export default Login;