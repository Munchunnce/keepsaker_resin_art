import { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';

const Footer = () => {
    const [vipEmail, setVipEmail] = useState('');

    const handleSubscribe = (e) => {
        e.preventDefault();
        if (!vipEmail.trim()) {
            toast.error('Please enter a valid email address.');
            return;
        }
        toast.success('Welcome to the LuxeResin Art Private List! ✦');
        setVipEmail('');
    };

    return (
        <footer className="bg-[#030303] text-gray-400 border-t border-white/5 relative overflow-hidden pt-20 pb-12">
            {/* Ambient Gold Glow Background */}
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[600px] h-[200px] bg-gradient-to-t from-[#D4AF37]/10 to-transparent blur-[120px] pointer-events-none"></div>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 pb-16 border-b border-white/5">
                    
                    {/* Brand Info (3 cols) */}
                    <div className="lg:col-span-3 space-y-5">
                        <Link
                            to="/"
                            className="inline-block text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight"
                        >
                            LUXERESIN ART
                        </Link>
                        <p className="text-xs text-gray-400 leading-relaxed max-w-sm font-medium">
                            Forging timeless masterpieces in obsidian and gold. Each artifact is uniquely handcrafted to elevate elite living spaces with uncompromising luxury.
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-black tracking-widest text-gray-500 uppercase">
                            <span>✦ Handcrafted</span>
                            <span>•</span>
                            <span>✦ Obsidian &amp; Gold</span>
                            <span>•</span>
                            <span>✦ Certified</span>
                        </div>
                        <p className="text-[11px] text-[#D4AF37]/90 font-bold tracking-wide">
                            Secured by Razorpay • UPI, Cards &amp; LuxeResin Pay
                        </p>
                    </div>

                    {/* Navigation (2 cols) */}
                    <div className="lg:col-span-2 space-y-4">
                        <h4 className="text-[10px] font-black text-white uppercase tracking-[0.3em]">Navigation</h4>
                        <ul className="space-y-3 text-xs font-bold">
                            <li><Link to="/" className="hover:text-[#D4AF37] transition-colors">Home Vault</Link></li>
                            <li><Link to="/products" className="hover:text-[#D4AF37] transition-colors">Shop Artifacts</Link></li>
                            <li><Link to="/custom-art" className="hover:text-[#D4AF37] transition-colors">Bespoke Art</Link></li>
                            <li><Link to="/cart" className="hover:text-[#D4AF37] transition-colors">Shopping Bag</Link></li>
                            <li><Link to="/my-orders" className="hover:text-[#D4AF37] transition-colors">My Acquisitions</Link></li>
                        </ul>
                    </div>

                    {/* Collections (2 cols) */}
                    <div className="lg:col-span-2 space-y-4">
                        <h4 className="text-[10px] font-black text-white uppercase tracking-[0.3em]">Collections</h4>
                        <ul className="space-y-3 text-xs font-bold text-gray-400">
                            <li>
                                <Link to="/products?search=Geode" className="hover:text-[#D4AF37] transition-colors">
                                    Spiritual Geodes
                                </Link>
                            </li>
                            <li>
                                <Link to="/products?search=Clock" className="hover:text-[#D4AF37] transition-colors">
                                    Ocean Wave Clocks
                                </Link>
                            </li>
                            <li>
                                <Link to="/products?search=Furniture" className="hover:text-[#D4AF37] transition-colors">
                                    Custom Furniture
                                </Link>
                            </li>
                            <li>
                                <Link to="/products?search=Frame" className="hover:text-[#D4AF37] transition-colors">
                                    Royal Frames
                                </Link>
                            </li>
                        </ul>
                    </div>

                    {/* Policies & Support — Razorpay KYC Required (2 cols) */}
                    <div className="lg:col-span-2 space-y-4">
                        <h4 className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.3em]">Policies &amp; Support</h4>
                        <ul className="space-y-3 text-xs font-bold text-gray-400">
                            <li>
                                <Link to="/privacy-policy" className="hover:text-[#D4AF37] transition-colors">
                                    Privacy Policy
                                </Link>
                            </li>
                            <li>
                                <Link to="/terms-and-conditions" className="hover:text-[#D4AF37] transition-colors">
                                    Terms &amp; Conditions
                                </Link>
                            </li>
                            <li>
                                <Link to="/refund-policy" className="hover:text-[#D4AF37] transition-colors">
                                    Refund &amp; Cancellation
                                </Link>
                            </li>
                            <li>
                                <Link to="/shipping-policy" className="hover:text-[#D4AF37] transition-colors">
                                    Shipping &amp; Delivery
                                </Link>
                            </li>
                            <li>
                                <Link to="/contact-us" className="hover:text-[#D4AF37] transition-colors">
                                    Contact Us
                                </Link>
                            </li>
                        </ul>
                    </div>

                    {/* Newsletter / Concierge (3 cols) */}
                    <div className="lg:col-span-3 space-y-4">
                        <h4 className="text-[10px] font-black text-white uppercase tracking-[0.3em]">VIP Concierge</h4>
                        <p className="text-xs text-gray-400 font-medium">
                            Subscribe for private releases and bespoke resin art invitations.
                        </p>
                        <form onSubmit={handleSubscribe} className="flex flex-col gap-2">
                            <input
                                type="email"
                                required
                                value={vipEmail}
                                onChange={(e) => setVipEmail(e.target.value)}
                                placeholder="Enter your email"
                                className="bg-[#0a0a0a] border border-white/10 px-4 py-2.5 rounded-sm text-white text-xs focus:outline-none focus:border-[#D4AF37]/50 placeholder-gray-700 font-bold"
                            />
                            <button
                                type="submit"
                                className="py-2.5 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black font-black text-[10px] uppercase tracking-[0.2em] rounded-sm hover:scale-[1.02] transition-transform cursor-pointer"
                            >
                                Join Private List
                            </button>
                        </form>
                    </div>

                </div>

                {/* Bottom Bar */}
                <div className="mt-10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-gray-500 font-bold tracking-wider">
                    <p>© {new Date().getFullYear()} LuxeResin Art. All Rights Reserved.</p>
                    <div className="flex items-center gap-4 text-[10px] uppercase tracking-[0.2em]">
                        <Link to="/privacy-policy" className="hover:text-[#D4AF37] transition-colors">
                            Privacy
                        </Link>
                        <span>•</span>
                        <Link to="/terms-and-conditions" className="hover:text-[#D4AF37] transition-colors">
                            Terms
                        </Link>
                        <span>•</span>
                        <Link to="/contact-us" className="hover:text-[#D4AF37] transition-colors">
                            Support
                        </Link>
                    </div>
                    <p className="text-[10px] uppercase tracking-[0.25em] text-[#D4AF37]/80">
                        Forged with Obsidian &amp; Gold Aesthetic
                    </p>
                </div>
            </div>
        </footer>
    );
};

export default Footer;