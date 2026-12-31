import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchMyOrders, updateOrderLive } from '../features/order/orderSlice';
import {
    fetchMyCustomRequests,
    createCustomArtPaymentOrder,
    verifyCustomArtPayment,
    payCustomArtWithWallet,
    applyBespokeCoupon,
    withdrawCustomArtRequest,
    updateCustomArtLive,
} from '../features/customArt/customArtSlice';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axiosInstance from '../services/axiosInstance';
import WalletPinModal from '../components/wallet/WalletPinModal';
import toast from 'react-hot-toast';
import { acquireSharedSocket } from '../utils/socket';
import { loadRazorpayScript } from '../utils/loadRazorpay';
import { canDownloadOrderInvoice, downloadOrderInvoicePdf, canDownloadBespokeInvoice, downloadBespokeInvoicePdf } from '../utils/downloadInvoice';

// STANDARD ORDER LIVE STEPS
const STANDARD_STEPS = [
    { key: 'PLACED', label: 'Placed', icon: '✓' },
    { key: 'PROCESSING', label: 'Crafting', icon: '🎨' },
    { key: 'SHIPPED', label: 'Shipped', icon: '🚚' },
    { key: 'DELIVERED', label: 'Delivered', icon: '✨' },
];

// BESPOKE PROGRESS STEPS (100% Prepaid Flow)
const BESPOKE_STEPS = [
    { key: 'PAID', label: 'Full Paid', icon: '💳' },
    { key: 'IN_MAKING', label: 'In Making', icon: '🎨' },
    { key: 'SHIPPED', label: 'Shipped', icon: '🚚' },
    { key: 'DELIVERED', label: 'Delivered', icon: '✨' },
];

const UNPAID_WITHDRAWABLE_STATUSES = new Set([
    'PENDING',
    'REVIEWING',
    'ACCEPTED',
    'AWAITING_ADVANCE',
]);

// SCULPTED 3D CLOUD PUFF CLUSTER (Unified LuxeResin Sky Theme)
const CloudCluster = ({ className = '', scale = 1 }) => (
    <div
        className={`relative pointer-events-none ${className}`}
        style={{ transform: `scale(${scale})` }}
    >
        <div className="w-64 h-16 rounded-full bg-white/35 blur-[18px]" />
        <div className="absolute -top-7 left-10 w-36 h-20 rounded-full bg-white/45 blur-[16px]" />
        <div className="absolute -top-10 left-24 w-32 h-24 rounded-full bg-[#FFFDFB]/48 blur-[18px]" />
        <div className="absolute -top-4 right-8 w-28 h-16 rounded-full bg-[#E8F2FF]/38 blur-[16px]" />
        <div className="absolute top-5 left-6 w-52 h-10 rounded-full bg-[#1C468C]/25 blur-[18px]" />
    </div>
);

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

// Defense-in-depth XSS guard for external courier links
const isSafeHttpsUrl = (url = '') => {
    try {
        const parsed = new URL(String(url).trim());
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
};

const formatShortDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
};

const getOrderStatusBadge = (status) => {
    switch (status) {
        case 'DELIVERED':
            return 'bg-emerald-50 text-emerald-700 border-emerald-200 shadow-sm';
        case 'SHIPPED':
            return 'bg-[#E5EFFA] text-[#1B4B9C] border-[#2B5CA8]/30 shadow-sm';
        case 'CANCELLED':
            return 'bg-red-50 text-red-600 border-red-200';
        case 'RTO':
            return 'bg-orange-50 text-orange-700 border-orange-200';
        default:
            return 'bg-[#462E25] text-[#F7ECE6] border-[#462E25] shadow-md';
    }
};

const getBespokeStatusBadge = (status) => {
    switch (status) {
        case 'PENDING':
        case 'REVIEWING':
            return 'bg-amber-50 text-amber-800 border-amber-200';
        case 'PAID':
        case 'ADVANCE_PAID':
        case 'DELIVERED':
            return 'bg-emerald-50 text-emerald-700 border-emerald-200';
        case 'REJECTED':
        case 'CANCELLED':
            return 'bg-red-50 text-red-600 border-red-200';
        default:
            return 'bg-[#E5EFFA] text-[#1B4B9C] border-[#2B5CA8]/30 shadow-sm';
    }
};

const MyOrders = () => {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const location = useLocation();

    const [activeTab, setActiveTab] = useState(
        location.state?.tab === 'BESPOKE' ? 'BESPOKE' : 'STANDARD'
    );

    // ORDER CANCEL MODAL STATES
    const [orderToCancel, setOrderToCancel] = useState(null);
    const [cancellingOrderId, setCancellingOrderId] = useState(null);

    // BESPOKE WITHDRAW UNPAID MODAL STATES
    const [bespokeToWithdraw, setBespokeToWithdraw] = useState(null);
    const [withdrawingBespokeId, setWithdrawingBespokeId] = useState(null);

    // BESPOKE WIP PHOTO LIGHTBOX
    const [lightboxPhoto, setLightboxPhoto] = useState(null);

    // INVOICE PDF
    const [downloadingInvoiceId, setDownloadingInvoiceId] = useState(null);

    // BESPOKE CHECKOUT MODAL STATES (Razorpay + LuxeResin Pay + Promo Coupon)
    const [selectedRequest, setSelectedRequest] = useState(null);
    const [bespokePaymentMethod, setBespokePaymentMethod] = useState('LUXERESIN_PAY');
    const [processingPayment, setProcessingPayment] = useState(false);
    const [couponInput, setCouponInput] = useState('');
    const [appliedCoupon, setAppliedCoupon] = useState(null);
    const [applyingCoupon, setApplyingCoupon] = useState(false);

    // LUXERESIN PAY WALLET STATES
    const [wallet, setWallet] = useState(null);
    const [walletLoading, setWalletLoading] = useState(true);
    const [pinModalOpen, setPinModalOpen] = useState(false);
    const [pinModalMode, setPinModalMode] = useState('PAY');

    const { user } = useSelector((state) => state.auth);
    const { myOrders = [], loading: ordersLoading, error: ordersError } = useSelector(
        (state) => state.order
    );
    const {
        myRequests = [],
        myMeta,
        loading: requestsLoading,
        error: requestsError,
    } = useSelector((state) => state.customArt);

    const userData = user?.user || user?.data || user;
    const currentUserId = userData?._id || userData?.id || null;
    const savedAddress = userData?.address || {};

    const [shippingAddress, setShippingAddress] = useState({
        fullName: savedAddress.fullName || userData?.full_name || '',
        phone: savedAddress.phone || '',
        address: savedAddress.streetAddress || '',
        city: savedAddress.city || '',
        state: savedAddress.state || '',
        pincode: savedAddress.pincode || '',
    });

    // Synchronous anti-double-tap payment lock
    const paymentLockRef = useRef(false);

    // Live snapshots for accurate real-time Socket.IO diff toasts (zero stale closures)
    const myRequestsMapRef = useRef(new Map());
    const myOrdersMapRef = useRef(new Map());
    const selectedRequestIdRef = useRef(null);

    useEffect(() => {
        const nextMap = new Map();
        (Array.isArray(myRequests) ? myRequests : []).forEach((item) => {
            if (item?._id) nextMap.set(item._id, item);
        });
        myRequestsMapRef.current = nextMap;
    }, [myRequests]);

    useEffect(() => {
        const nextMap = new Map();
        (Array.isArray(myOrders) ? myOrders : []).forEach((item) => {
            if (item?._id) nextMap.set(item._id, item);
        });
        myOrdersMapRef.current = nextMap;
    }, [myOrders]);

    useEffect(() => {
        selectedRequestIdRef.current = selectedRequest?._id || null;
    }, [selectedRequest]);

    const refreshWallet = async () => {
        try {
            const res = await axiosInstance.get('/wallet');
            setWallet(res.data?.data || null);
        } catch {
            setWallet(null);
        } finally {
            setWalletLoading(false);
        }
    };

    const handleCopyAwb = async (awbNumber) => {
        if (!awbNumber) return;
        try {
            await navigator.clipboard.writeText(awbNumber);
            toast.success('Tracking number copied! 📋');
        } catch {
            toast.error('Unable to copy tracking number.');
        }
    };

    // 1. INITIAL DATA FETCH (Orders, Bespoke & Live Wallet)
    useEffect(() => {
        dispatch(fetchMyOrders());
        dispatch(fetchMyCustomRequests());
    }, [dispatch]);

    useEffect(() => {
        let isMounted = true;
        const loadWallet = async () => {
            try {
                const res = await axiosInstance.get('/wallet');
                if (isMounted) setWallet(res.data?.data || null);
            } catch {
                if (isMounted) setWallet(null);
            } finally {
                if (isMounted) setWalletLoading(false);
            }
        };
        loadWallet();
        return () => {
            isMounted = false;
        };
    }, []);

    // 2. AUTHENTICATED PRIVATE SOCKET.IO (Standard + Bespoke + Live Wallet + Rich Toasts)
    useEffect(() => {
        const { socket, release } = acquireSharedSocket();

        const handleOrderStatusUpdated = (updatedOrder) => {
            if (!updatedOrder?._id) return;

            const orderUserId =
                typeof updatedOrder.user === 'object'
                    ? updatedOrder.user?._id
                    : updatedOrder.user;

            if (currentUserId && orderUserId && String(orderUserId) !== String(currentUserId)) {
                return;
            }

            const prevOrder = myOrdersMapRef.current.get(updatedOrder._id);
            dispatch(updateOrderLive(updatedOrder));

            const shortId = updatedOrder._id.slice(-8).toUpperCase();
            if (prevOrder && prevOrder.orderStatus !== updatedOrder.orderStatus) {
                toast.success(
                    `Order #${shortId} is now ${updatedOrder.orderStatus.replace(/_/g, ' ')}!`,
                    { id: `order-${updatedOrder._id}-${updatedOrder.orderStatus}`, icon: '✨' }
                );
            } else if (
                prevOrder &&
                !prevOrder.shipment?.awbNumber &&
                updatedOrder.shipment?.awbNumber
            ) {
                toast.success(
                    `Order #${shortId} shipped via ${updatedOrder.shipment.courierName || 'Courier'}!`,
                    {
                        id: `order-ship-${updatedOrder._id}-${updatedOrder.shipment.awbNumber}`,
                        icon: '🚚',
                    }
                );
            }
        };

        const handleCustomArtUpdated = (updatedReq) => {
            if (!updatedReq?._id) return;

            const reqUserId =
                typeof updatedReq.user === 'object'
                    ? updatedReq.user?._id
                    : updatedReq.user;

            if (currentUserId && reqUserId && String(reqUserId) !== String(currentUserId)) {
                return;
            }

            const prevReq = myRequestsMapRef.current.get(updatedReq._id);
            dispatch(updateCustomArtLive(updatedReq));

            if (selectedRequestIdRef.current === updatedReq._id) {
                if (
                    updatedReq.paymentStatus === 'COMPLETED' ||
                    ['CANCELLED', 'REJECTED'].includes(updatedReq.status)
                ) {
                    setSelectedRequest(null);
                    setAppliedCoupon(null);
                    setCouponInput('');
                } else {
                    setSelectedRequest(updatedReq);
                    if (
                        prevReq &&
                        Number(prevReq.estimatedPrice) !== Number(updatedReq.estimatedPrice)
                    ) {
                        setAppliedCoupon(null);
                    }
                }
            }

            const shortId = updatedReq._id.slice(-6).toUpperCase();
            const toastKey = `bespoke-${updatedReq._id}-${updatedReq.status}-${updatedReq.wipPhotos?.length || 0}-${updatedReq.shipment?.awbNumber || ''}`;

            if (prevReq) {
                const prevWipCount = prevReq.wipPhotos?.length || 0;
                const nextWipCount = updatedReq.wipPhotos?.length || 0;

                if (
                    ['ACCEPTED', 'AWAITING_ADVANCE'].includes(updatedReq.status) &&
                    !['ACCEPTED', 'AWAITING_ADVANCE'].includes(prevReq.status)
                ) {
                    toast.success(
                        `Studio Quote Ready (#${shortId}): ₹${Number(updatedReq.estimatedPrice || 0).toLocaleString('en-IN')} — Ready to pay!`,
                        { id: toastKey, icon: '💎', duration: 5000 }
                    );
                } else if (nextWipCount > prevWipCount) {
                    toast.success(`New Studio Crafting Photo uploaded for #${shortId}!`, {
                        id: toastKey,
                        icon: '📸',
                        duration: 4500,
                    });
                } else if (!prevReq.shipment?.awbNumber && updatedReq.shipment?.awbNumber) {
                    toast.success(
                        `Bespoke #${shortId} shipped via ${updatedReq.shipment.courierName || 'Courier'}!`,
                        { id: toastKey, icon: '🚚', duration: 5000 }
                    );
                } else if (
                    prevReq.paymentStatus !== 'COMPLETED' &&
                    updatedReq.paymentStatus === 'COMPLETED'
                ) {
                    toast.success(
                        `Payment confirmed for Bespoke #${shortId}! Crafting locked.`,
                        { id: toastKey, icon: '🎉', duration: 5000 }
                    );
                } else if (prevReq.status !== updatedReq.status) {
                    toast.success(
                        `Bespoke #${shortId} updated to ${String(updatedReq.status).replace(/_/g, ' ')}`,
                        { id: toastKey, icon: '🎨' }
                    );
                }
            }
        };

        const handleWalletBalanceUpdated = (payload) => {
            if (payload?.wallet) {
                setWallet((prev) => ({ ...(prev || {}), ...payload.wallet }));
            }
        };

        socket.on('order-status-updated', handleOrderStatusUpdated);
        socket.on('custom-art-updated', handleCustomArtUpdated);
        socket.on('wallet-balance-updated', handleWalletBalanceUpdated);

        return () => {
            socket.off('order-status-updated', handleOrderStatusUpdated);
            socket.off('custom-art-updated', handleCustomArtUpdated);
            socket.off('wallet-balance-updated', handleWalletBalanceUpdated);
            release();
        };
    }, [dispatch, currentUserId]);

    // CUSTOMER ORDER CANCEL HANDLER (Standard Orders Only)
    const handleConfirmCancelOrder = async () => {
        if (!orderToCancel || cancellingOrderId) return;

        try {
            setCancellingOrderId(orderToCancel._id);
            const { data } = await axiosInstance.put(`/order/cancel/${orderToCancel._id}`);
            const updatedOrder = data?.data;

            if (updatedOrder) {
                dispatch(updateOrderLive(updatedOrder));
            }

            if (Number(data?.refundedAmountInRupees) > 0) {
                refreshWallet();
            }

            toast.success(
                data?.message ||
                    `Order #${orderToCancel._id.slice(-8).toUpperCase()} cancelled successfully.`,
                { id: `order-${orderToCancel._id}-CANCELLED` }
            );
            setOrderToCancel(null);
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to cancel order.'));
        } finally {
            setCancellingOrderId(null);
        }
    };

    // CUSTOMER WITHDRAW UNPAID BESPOKE QUOTE (Frees active slot — strictly blocked once paid)
    const handleConfirmWithdrawBespoke = async () => {
        if (!bespokeToWithdraw || withdrawingBespokeId) return;
        try {
            setWithdrawingBespokeId(bespokeToWithdraw._id);
            await dispatch(withdrawCustomArtRequest(bespokeToWithdraw._id)).unwrap();
            toast.success('Unpaid quote withdrawn. Your active bespoke slot is now free!', {
                id: `bespoke-withdraw-${bespokeToWithdraw._id}`,
            });
            setBespokeToWithdraw(null);
        } catch (error) {
            toast.error(getErrorMessage(error, 'Could not withdraw request.'));
        } finally {
            setWithdrawingBespokeId(null);
        }
    };

    // PDF Download
    const handleDownloadInvoice = async (order) => {
        if (!order?._id || downloadingInvoiceId) return;
        try {
            setDownloadingInvoiceId(order._id);
            await downloadOrderInvoicePdf(order);
            toast.success('Invoice PDF downloaded! 📄');
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to download invoice PDF.'));
        } finally {
            setDownloadingInvoiceId(null);
        }
    };

    // PDF Download
    const handleDownloadBespokeInvoice = async (req) => {
        if (!req?._id || downloadingInvoiceId) return;
        try {
            setDownloadingInvoiceId(req._id);
            await downloadBespokeInvoicePdf(req);
            toast.success('Bespoke Invoice PDF downloaded! 📄');
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to download bespoke invoice PDF.'));
        } finally {
            setDownloadingInvoiceId(null);
        }
    };

    const handleOpenPaymentModal = (req) => {
        const reqAddr = req?.shippingAddress || {};
        const profileAddr = userData?.address || {};

        setShippingAddress((prev) => ({
            fullName:
                prev.fullName ||
                reqAddr.fullName ||
                profileAddr.fullName ||
                userData?.full_name ||
                '',
            phone: prev.phone || reqAddr.phone || profileAddr.phone || '',
            address: prev.address || reqAddr.address || profileAddr.streetAddress || '',
            city: prev.city || reqAddr.city || profileAddr.city || '',
            state: prev.state || reqAddr.state || profileAddr.state || '',
            pincode: prev.pincode || reqAddr.pincode || profileAddr.pincode || '',
        }));
        setSelectedRequest(req);
        setCouponInput('');
        setAppliedCoupon(null);
        refreshWallet();
    };

    const handleClosePaymentModal = () => {
        if (processingPayment || paymentLockRef.current) return;
        setSelectedRequest(null);
        setCouponInput('');
        setAppliedCoupon(null);
    };

    const handleApplyBespokeCoupon = async () => {
        if (!selectedRequest || applyingCoupon) return;
        const cleanCode = couponInput.trim().toUpperCase();
        if (!cleanCode) {
            toast.error('Please enter a promo coupon code.');
            return;
        }
        try {
            setApplyingCoupon(true);
            const result = await dispatch(
                applyBespokeCoupon({ id: selectedRequest._id, code: cleanCode })
            ).unwrap();
            setAppliedCoupon({
                code: result.code,
                discountAmount: Number(result.discountAmount || 0),
                finalTotal: Number(result.finalTotal || 0),
            });
            toast.success(
                result.message ||
                    `Coupon ${result.code} applied! Saved ₹${Number(result.discountAmount || 0).toLocaleString('en-IN')}.`
            );
        } catch (error) {
            setAppliedCoupon(null);
            toast.error(getErrorMessage(error, 'Invalid or ineligible coupon code.'));
        } finally {
            setApplyingCoupon(false);
        }
    };

    const getValidatedBespokeAddress = () => {
        const cleanAddress = {
            fullName: shippingAddress.fullName.trim(),
            phone: shippingAddress.phone.trim(),
            address: shippingAddress.address.trim(),
            city: shippingAddress.city.trim(),
            state: shippingAddress.state.trim(),
            pincode: shippingAddress.pincode.trim(),
        };

        if (!cleanAddress.fullName || !cleanAddress.address || !cleanAddress.city) {
            toast.error('Please fill complete delivery address!');
            return null;
        }
        if (!/^[0-9]{10}$/.test(cleanAddress.phone)) {
            toast.error('Phone number must be exactly 10 digits!');
            return null;
        }
        if (!/^[0-9]{6}$/.test(cleanAddress.pincode)) {
            toast.error('Pincode must be exactly 6 digits!');
            return null;
        }
        return cleanAddress;
    };

    // BESPOKE LUXERESIN PAY 6-DIGIT PIN AUTHORIZATION
    const handleBespokeWalletConfirm = async (walletPin) => {
        if (paymentLockRef.current || processingPayment || !selectedRequest) return;

        const cleanAddress = getValidatedBespokeAddress();
        if (!cleanAddress) return;

        paymentLockRef.current = true;
        try {
            setProcessingPayment(true);
            const result = await dispatch(
                payCustomArtWithWallet({
                    id: selectedRequest._id,
                    walletPin,
                    shippingAddress: cleanAddress,
                    couponCode: appliedCoupon?.code || null,
                })
            ).unwrap();

            refreshWallet();
            setPinModalOpen(false);
            setSelectedRequest(null);
            setAppliedCoupon(null);
            setCouponInput('');
            toast.success(
                result?.message || 'Full Payment Verified via LuxeResin Pay! 🎉',
                { id: `bespoke-paid-${selectedRequest._id}` }
            );
        } catch (error) {
            toast.error(getErrorMessage(error, 'LuxeResin Pay payment failed.'));
        } finally {
            setProcessingPayment(false);
            paymentLockRef.current = false;
        }
    };

    // 100% FULL PREPAID BESPOKE PAYMENT SUBMIT (LuxeResin Pay OR Razorpay)
    const handleBespokeCheckoutSubmit = async (e) => {
        e.preventDefault();
        if (paymentLockRef.current || processingPayment || !selectedRequest) return;

        const cleanAddress = getValidatedBespokeAddress();
        if (!cleanAddress) return;

        const payable = appliedCoupon
            ? Number(appliedCoupon.finalTotal)
            : Number(selectedRequest.estimatedPrice) || 0;

        // BRANCH 1: LUXERESIN PAY (Opens PIN Modal — lock activates on PIN confirm)
        if (bespokePaymentMethod === 'LUXERESIN_PAY') {
            const balance = Number(wallet?.balanceInRupees || 0);

            if (walletLoading || !wallet) {
                return toast.error('Loading LuxeResin Pay vault... please wait a moment.');
            }
            if (wallet.isFrozen) {
                return toast.error('Your LuxeResin Pay wallet is frozen. Please use Razorpay.');
            }
            if (balance < payable) {
                return toast.error('Insufficient LuxeResin Pay balance. Please add money first.');
            }

            if (!wallet.pinSet) {
                setPinModalMode('SETUP');
                setPinModalOpen(true);
                return;
            }

            setPinModalMode('PAY');
            setPinModalOpen(true);
            return;
        }

        // BRANCH 2: RAZORPAY FLOW (With Optional Coupon Binding)
        paymentLockRef.current = true;
        try {
            setProcessingPayment(true);

            const sdkLoaded = await loadRazorpayScript();
            if (!sdkLoaded) {
                toast.error('Razorpay SDK failed to load. Please check your internet connection.');
                setProcessingPayment(false);
                paymentLockRef.current = false;
                return;
            }

            const orderPayload = await dispatch(
                createCustomArtPaymentOrder({
                    id: selectedRequest._id,
                    shippingAddress: cleanAddress,
                    couponCode: appliedCoupon?.code || null,
                })
            ).unwrap();

            const razorpayOrder = orderPayload?.razorpayOrder;
            const razorpayKey = orderPayload?.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID;

            if (!razorpayOrder?.id || !razorpayKey) {
                throw new Error('Payment gateway initialization failed.');
            }

            const options = {
                key: razorpayKey,
                amount: razorpayOrder.amount,
                currency: razorpayOrder.currency || 'INR',
                name: 'LuxeResin Art',
                description: `Bespoke: ${selectedRequest.theme} (${selectedRequest.shape})`,
                order_id: razorpayOrder.id,
                prefill: {
                    name: cleanAddress.fullName,
                    email: userData?.email || '',
                    contact: cleanAddress.phone,
                },
                notes: {
                    customArtId: selectedRequest._id,
                },
                theme: {
                    color: '#1B4B9C',
                },
                handler: async (response) => {
                    try {
                        await dispatch(
                            verifyCustomArtPayment({
                                id: selectedRequest._id,
                                verificationData: {
                                    razorpay_order_id: response.razorpay_order_id,
                                    razorpay_payment_id: response.razorpay_payment_id,
                                    razorpay_signature: response.razorpay_signature,
                                },
                            })
                        ).unwrap();

                        toast.success(
                            'Full Payment Verified! 🎉 Your bespoke masterpiece is confirmed.',
                            { id: `bespoke-paid-${selectedRequest._id}` }
                        );
                        setSelectedRequest(null);
                        setAppliedCoupon(null);
                        setCouponInput('');
                    } catch (verifyErr) {
                        toast.error(
                            getErrorMessage(verifyErr, 'Payment verification failed. Contact support.')
                        );
                    } finally {
                        setProcessingPayment(false);
                        paymentLockRef.current = false;
                    }
                },
                modal: {
                    ondismiss: () => {
                        setProcessingPayment(false);
                        paymentLockRef.current = false;
                        toast('Payment cancelled. You can retry anytime.', { icon: 'ℹ️' });
                    },
                },
            };

            const rzp = new window.Razorpay(options);
            rzp.on('payment.failed', (failureResp) => {
                setProcessingPayment(false);
                paymentLockRef.current = false;
                toast.error(failureResp?.error?.description || 'Payment failed. Please try again.');
            });
            rzp.open();
        } catch (error) {
            setProcessingPayment(false);
            paymentLockRef.current = false;
            toast.error(getErrorMessage(error, 'Could not start Razorpay checkout.'));
        }
    };

    const getStepIndex = (status) => {
        if (status === 'ADVANCE_PAID') return 0; // Legacy compatibility
        return BESPOKE_STEPS.findIndex((s) => s.key === status);
    };

    const getStandardStepIndex = (status) =>
        STANDARD_STEPS.findIndex((s) => s.key === status);

    const safeOrders = Array.isArray(myOrders) ? myOrders : [];
    const safeRequests = Array.isArray(myRequests) ? myRequests : [];

    const isInitialLoading =
        ordersLoading && safeOrders.length === 0 && requestsLoading && safeRequests.length === 0;

    const baseQuoteAmount = selectedRequest ? Number(selectedRequest.estimatedPrice) || 0 : 0;
    const discountAmount = appliedCoupon ? Number(appliedCoupon.discountAmount || 0) : 0;
    const fullPayableAmount = appliedCoupon
        ? Number(appliedCoupon.finalTotal || Math.max(1, baseQuoteAmount - discountAmount))
        : baseQuoteAmount;
    const walletBalance = Number(wallet?.balanceInRupees || 0);
    const hasSufficientWalletBalance = walletBalance >= fullPayableAmount;
    const allowBespokeCoupons = myMeta?.allowCoupons !== false;

    if (isInitialLoading) {
        return (
            <div className="min-h-screen bg-gradient-to-b from-[#1B4B9C] via-[#346DC3] to-[#508AD9] flex flex-col justify-center items-center px-4">
                <div className="bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[28px] px-8 py-7 shadow-[0_28px_60px_-15px_rgba(12,35,82,0.5)] flex flex-col items-center gap-4 text-center">
                    <div className="w-11 h-11 rounded-full border-4 border-[#DCE9FA] border-t-[#1B4B9C] animate-spin" />
                    <p className="font-black text-[#462E25] uppercase tracking-[0.24em] text-xs">
                        Unlocking Your Vault Collection...
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="relative min-h-screen py-12 md:py-20 bg-[#2C64BC] text-[#462E25] selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C] overflow-x-clip">
            <style>{`
                @keyframes cloudGlideLeft {
                    0% { transform: translate3d(0%, 0, 0); }
                    100% { transform: translate3d(-50%, 0, 0); }
                }
                @keyframes cloudGlideRight {
                    0% { transform: translate3d(-50%, 0, 0); }
                    100% { transform: translate3d(0%, 0, 0); }
                }
                @keyframes sheenSweep {
                    0% { transform: translateX(-140%) skewX(-20deg); }
                    100% { transform: translateX(240%) skewX(-20deg); }
                }
                @keyframes letterPop3D {
                    0% {
                        opacity: 0;
                        transform: translate3d(0, 26px, 0) scale(0.75) rotateX(-55deg);
                        filter: blur(6px);
                    }
                    65% {
                        opacity: 1;
                        transform: translate3d(0, -4px, 0) scale(1.06) rotateX(8deg);
                        filter: blur(0px);
                    }
                    100% {
                        opacity: 1;
                        transform: translate3d(0, 0, 0) scale(1) rotateX(0deg);
                        filter: blur(0px);
                    }
                }
                @keyframes vaultFadeIn {
                    0% { opacity: 0; transform: translate3d(0, 12px, 0); }
                    100% { opacity: 1; transform: translate3d(0, 0, 0); }
                }

                .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
                .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
                .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }
                .animate-vault-fade { animation: vaultFadeIn 380ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }

                .text-3d-sky {
                    color: #FFFDFB;
                    text-shadow:
                        0 1px 0 #DCE9FA,
                        0 2px 0 #A8C6F0,
                        0 3px 0 #6D9BDF,
                        0 4px 0 #3767B4,
                        0 5px 0 #214789,
                        0 14px 28px rgba(10, 29, 68, 0.62);
                }
                .text-3d-sky-accent {
                    color: #F7ECE6;
                    text-shadow:
                        0 1px 0 #E7D2C6,
                        0 2px 0 #C59F8B,
                        0 3px 0 #8F644F,
                        0 4px 0 #5C3D30,
                        0 12px 24px rgba(24, 18, 36, 0.58);
                }

                .letter-3d-pop {
                    display: inline-block;
                    opacity: 0;
                    transform-origin: bottom center;
                    will-change: transform, opacity;
                    animation: letterPop3D 0.6s cubic-bezier(0.22, 1, 0.36, 1) forwards;
                }

                .btn-sheen::after {
                    content: "";
                    position: absolute;
                    inset: 0;
                    width: 45%;
                    background: linear-gradient(90deg, transparent, rgba(255,255,255,0.38), transparent);
                    transform: translateX(-140%) skewX(-20deg);
                }
                .btn-sheen:hover::after {
                    animation: sheenSweep 0.85s ease-out;
                }
            `}</style>

            {/* FULL-HEIGHT UNIFIED SKY BLUE & FLOWING CLOUDS BACKDROP */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#1B4B9C] via-[#346DC3] via-50% to-[#508AD9]"
            >
                <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[780px] h-[340px] rounded-full bg-[#B9D8FF]/28 blur-[120px]" />

                <div className="absolute inset-x-0 top-[2%] h-52 flex w-[200%] will-change-transform animate-cloud-band-slow">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-6 left-[5%]" scale={1.15} />
                            <CloudCluster className="absolute top-20 left-[38%]" scale={0.85} />
                            <CloudCluster className="absolute top-6 left-[72%]" scale={1.1} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 top-[30%] h-52 flex w-[200%] will-change-transform animate-cloud-band-mid">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-12 left-[14%]" scale={1.2} />
                            <CloudCluster className="absolute top-4 left-[54%]" scale={0.95} />
                            <CloudCluster className="absolute top-16 left-[84%]" scale={1.05} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 top-[62%] h-56 flex w-[200%] will-change-transform animate-cloud-band-fast">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-10 left-[8%]" scale={1.2} />
                            <CloudCluster className="absolute top-22 left-[46%]" scale={0.95} />
                            <CloudCluster className="absolute top-8 left-[78%]" scale={1.15} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 bottom-[2%] h-48 flex w-[200%] will-change-transform animate-cloud-band-slow">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-10 left-[6%]" scale={1.25} />
                            <CloudCluster className="absolute top-6 left-[44%]" scale={1.05} />
                            <CloudCluster className="absolute top-14 left-[76%]" scale={1.2} />
                        </div>
                    ))}
                </div>
            </div>

            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                {/* HEADER & 3D TABS */}
                <div className="flex flex-col md:flex-row items-start md:items-end justify-between mb-10 pb-8 border-b border-white/25 gap-6">
                    <div className="space-y-3">
                        <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 border border-white backdrop-blur-xl shadow-[0_12px_28px_-10px_rgba(16,42,92,0.45)]">
                            <span className="relative flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#356EC4]" />
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-extrabold text-[#462E25] uppercase tracking-[0.24em]">
                                Private Ledger &amp; Live Tracking
                            </span>
                        </div>

                        <h1
                            aria-label="Your Vault"
                            className="text-4xl sm:text-5xl font-black tracking-tight leading-[1.08]"
                            style={{ perspective: '900px' }}
                        >
                            <span aria-hidden="true" className="inline-flex flex-wrap gap-x-[0.26em]">
                                {[
                                    { word: 'Your', cls: 'text-3d-sky', offset: 0 },
                                    { word: 'Vault', cls: 'text-3d-sky-accent', offset: 5 },
                                ].map(({ word, cls, offset }) => (
                                    <span key={word} className="inline-block whitespace-nowrap">
                                        {word.split('').map((char, idx) => (
                                            <span
                                                key={`${word}-${idx}`}
                                                className={`letter-3d-pop ${cls}`}
                                                style={{ animationDelay: `${(offset + idx) * 55}ms` }}
                                            >
                                                {char}
                                            </span>
                                        ))}
                                    </span>
                                ))}
                            </span>
                        </h1>

                        <p className="text-xs font-bold text-[#FFFDFB]/95 uppercase tracking-[0.2em] drop-shadow-[0_2px_10px_rgba(12,35,82,0.65)]">
                            Manage Standard Orders &amp; Bespoke Commissions
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-3 w-full md:w-auto">
                        {/* LIVE LUXERESIN PAY QUICK PILL */}
                        <Link
                            to="/luxeresin-pay"
                            className="inline-flex items-center justify-between sm:justify-center gap-2.5 px-4 py-2 rounded-full bg-[#FFFDFB]/90 hover:bg-[#FFFDFB] backdrop-blur-xl border border-white shadow-[0_12px_28px_-10px_rgba(16,42,92,0.42)] transition-all"
                        >
                            <span className="text-[10px] font-black uppercase tracking-[0.18em] text-[#2B5CA8]">
                                ✦ LuxeResin Pay
                            </span>
                            <span className="text-xs font-black text-[#462E25]">
                                {walletLoading
                                    ? 'Checking...'
                                    : `₹${walletBalance.toLocaleString('en-IN')}`}
                            </span>
                        </Link>

                        {/* FROSTED SEGMENTED TABS */}
                        <div className="flex w-full sm:w-auto bg-[#FFFDFB]/90 backdrop-blur-xl p-1.5 rounded-2xl border border-white shadow-[0_18px_38px_-14px_rgba(16,42,92,0.45)]">
                            <button
                                type="button"
                                onClick={() => setActiveTab('STANDARD')}
                                className={`flex-1 sm:flex-none px-5 py-3 text-[11px] font-black tracking-[0.16em] uppercase transition-all rounded-xl cursor-pointer ${
                                    activeTab === 'STANDARD'
                                        ? 'bg-[#462E25] text-[#F7ECE6] shadow-[0_10px_24px_-8px_rgba(70,46,37,0.6)]'
                                        : 'text-[#462E25]/70 hover:text-[#2B5CA8]'
                                }`}
                            >
                                Standard ({safeOrders.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('BESPOKE')}
                                className={`flex-1 sm:flex-none px-5 py-3 text-[11px] font-black tracking-[0.16em] uppercase transition-all rounded-xl cursor-pointer ${
                                    activeTab === 'BESPOKE'
                                        ? 'bg-[#462E25] text-[#F7ECE6] shadow-[0_10px_24px_-8px_rgba(70,46,37,0.6)]'
                                        : 'text-[#462E25]/70 hover:text-[#2B5CA8]'
                                }`}
                            >
                                Bespoke ({safeRequests.length})
                            </button>
                        </div>
                    </div>
                </div>

                {/* ==================== TAB 1: STANDARD ORDERS ==================== */}
                {activeTab === 'STANDARD' && (
                    <div className="space-y-8 animate-vault-fade">
                        {ordersError && (
                            <div className="p-5 text-center bg-red-50/95 backdrop-blur-xl border border-red-200 rounded-2xl text-red-700 text-xs font-black uppercase tracking-widest shadow-md">
                                {ordersError}
                            </div>
                        )}

                        {ordersLoading && safeOrders.length === 0 ? (
                            <div className="py-16 text-center bg-[#FFFDFB]/92 backdrop-blur-xl rounded-[28px] border border-white text-[#2B5CA8] font-black uppercase tracking-widest text-xs animate-pulse shadow-xl">
                                Loading Standard Orders...
                            </div>
                        ) : safeOrders.length === 0 ? (
                            <div className="py-20 px-6 text-center bg-[#FFFDFB]/94 backdrop-blur-xl rounded-[28px] border border-white shadow-[0_28px_60px_-18px_rgba(12,35,82,0.5)]">
                                <div className="w-20 h-20 mx-auto bg-[#E5EFFA] border border-white rounded-full flex items-center justify-center mb-5 shadow-inner">
                                    <span className="text-3xl">📦</span>
                                </div>
                                <h3 className="text-2xl font-black text-[#462E25] mb-2">
                                    No Standard Orders Yet
                                </h3>
                                <p className="text-[#462E25]/65 font-bold uppercase tracking-widest text-[11px] mb-8">
                                    Acquire your first handcrafted resin artifact.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => navigate('/products')}
                                    className="btn-sheen relative overflow-hidden px-8 py-4 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold tracking-[0.2em] uppercase rounded-full shadow-[0_16px_32px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer"
                                >
                                    Shop Collection →
                                </button>
                            </div>
                        ) : (
                            safeOrders.map((order) => {
                                const status = order.orderStatus || 'PLACED';
                                const isActiveGoldStatus =
                                    status === 'PLACED' || status === 'PROCESSING';
                                const canCancel = status === 'PLACED' || status === 'PROCESSING';
                                const isPaid = order.paymentStatus === 'COMPLETED';
                                const isRefundedToWallet =
                                    order.refundStatus === 'REFUNDED_TO_WALLET';
                                const txnRef = order.utrNumber || order.transactionId;
                                const standardStepIdx = getStandardStepIndex(status);
                                const shipment = order.shipment || {};
                                const hasShipment =
                                    Boolean(shipment.awbNumber) &&
                                    !['CANCELLED', 'RTO'].includes(status);
                                const safeTrackingUrl = isSafeHttpsUrl(shipment.trackingUrl)
                                    ? shipment.trackingUrl
                                    : '';

                                return (
                                    <div
                                        key={order._id}
                                        className="relative overflow-hidden bg-[#FFFDFB]/94 backdrop-blur-xl p-6 sm:p-8 md:p-10 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.16)] transition-all duration-300"
                                    >
                                        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                                        {/* TOP ORDER HEADER */}
                                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-[#462E25]/10 pb-6 mb-7 gap-4">
                                            <div>
                                                <p className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em] mb-1.5">
                                                    Order Reference
                                                </p>
                                                <div className="flex flex-wrap items-center gap-2.5">
                                                    <p className="text-lg sm:text-xl font-black text-[#462E25] tracking-wider font-mono">
                                                        #{order._id?.slice(-8).toUpperCase()}
                                                    </p>
                                                    {order.invoiceNumber && (
                                                        <span className="px-2.5 py-1 text-[9px] font-mono font-extrabold uppercase tracking-wider rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/25 text-[#1B4B9C]">
                                                            {order.invoiceNumber}
                                                        </span>
                                                    )}
                                                    <span className="px-3 py-1 text-[9px] font-extrabold uppercase tracking-widest rounded-full bg-[#F4F8FD] border border-[#462E25]/12 text-[#462E25]/80">
                                                        {order.paymentMethod || 'COD'} •{' '}
                                                        {order.paymentStatus || 'PENDING'}
                                                    </span>
                                                    {isRefundedToWallet && (
                                                        <Link
                                                            to="/luxeresin-pay"
                                                            className="px-3 py-1 text-[9px] font-black uppercase tracking-widest rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition-colors"
                                                        >
                                                            ⚡ Refunded to LuxeResin Pay
                                                        </Link>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="text-left sm:text-right">
                                                <p className="text-[10px] font-black text-[#462E25]/55 uppercase tracking-[0.25em] mb-1.5">
                                                    Live Status
                                                </p>
                                                <span
                                                    className={`inline-flex items-center px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] rounded-full border transition-all ${getOrderStatusBadge(
                                                        status
                                                    )}`}
                                                >
                                                    {isActiveGoldStatus && (
                                                        <span className="w-2 h-2 rounded-full bg-[#8CB1E8] mr-2 animate-pulse" />
                                                    )}
                                                    {status === 'RTO' ? 'Returned (RTO)' : status}
                                                </span>
                                            </div>
                                        </div>

                                        {/* LIVE ORDER PROGRESS STEPPER */}
                                        {standardStepIdx !== -1 && (
                                            <div className="mb-7 bg-[#F4F8FD] px-4 sm:px-7 py-6 rounded-2xl border border-[#2B5CA8]/15">
                                                <div className="relative px-2 sm:px-6">
                                                    <div className="absolute top-4 left-6 right-6 sm:left-10 sm:right-10 h-1 bg-[#DCE9FA] rounded-full z-0">
                                                        <div
                                                            className="h-full bg-gradient-to-r from-[#1B4B9C] via-[#356EC4] to-[#462E25] rounded-full transition-all duration-700 ease-out"
                                                            style={{
                                                                width: `${(standardStepIdx / (STANDARD_STEPS.length - 1)) * 100}%`,
                                                            }}
                                                        />
                                                    </div>

                                                    <div className="relative z-10 flex justify-between items-start">
                                                        {STANDARD_STEPS.map((step, idx) => {
                                                            const isDone = idx <= standardStepIdx;
                                                            const isCurrent =
                                                                idx === standardStepIdx;
                                                            return (
                                                                <div
                                                                    key={step.key}
                                                                    className="flex flex-col items-center text-center w-16 sm:w-24"
                                                                >
                                                                    <div
                                                                        className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-xs sm:text-sm font-black transition-all duration-500 ${
                                                                            isDone
                                                                                ? 'bg-[#462E25] text-[#F7ECE6] shadow-[0_8px_18px_-4px_rgba(70,46,37,0.45)]'
                                                                                : 'bg-[#FFFDFB] text-[#462E25]/40 border border-[#2B5CA8]/20'
                                                                        } ${isCurrent ? 'ring-4 ring-[#356EC4]/30 scale-105' : ''}`}
                                                                    >
                                                                        {step.icon}
                                                                    </div>
                                                                    <span
                                                                        className={`text-[9px] font-black uppercase tracking-wider mt-2 ${
                                                                            isDone
                                                                                ? 'text-[#462E25]'
                                                                                : 'text-[#462E25]/45'
                                                                        }`}
                                                                    >
                                                                        {step.label}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* RETURN TO ORIGIN (RTO) NOTICE BANNER */}
                                        {status === 'RTO' && (
                                            <div className="mb-7 p-4 sm:p-5 rounded-2xl bg-orange-50 border border-orange-200 space-y-1.5">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <p className="text-[10px] font-black uppercase tracking-[0.22em] text-orange-700">
                                                        ↩ Returned to Origin (RTO)
                                                    </p>
                                                    {order.rtoMarkedAt && (
                                                        <span className="text-[11px] font-bold text-[#462E25]/65">
                                                            Updated:{' '}
                                                            {formatShortDate(order.rtoMarkedAt)}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs font-medium text-[#462E25] leading-relaxed">
                                                    {order.rtoReason ||
                                                        'This COD shipment could not be delivered and was returned to our studio.'}
                                                </p>
                                                {shipment.awbNumber && (
                                                    <p className="text-[11px] font-mono font-bold text-[#462E25]/70 pt-0.5">
                                                        Ref AWB: {shipment.awbNumber}
                                                        {shipment.courierName
                                                            ? ` (${shipment.courierName})`
                                                            : ''}
                                                    </p>
                                                )}
                                            </div>
                                        )}

                                        {/* LIVE COURIER & AWB TRACKING PANEL */}
                                        {hasShipment && (
                                            <div className="mb-7 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#E5EFFA] via-[#F4F8FD] to-[#FFFDFB] border border-[#2B5CA8]/30 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                                <div className="space-y-1.5 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                                                            🚚 Insured Courier Dispatch
                                                        </span>
                                                        <span className="px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider rounded-full bg-[#2B5CA8] text-[#FFFDFB]">
                                                            {shipment.courierName}
                                                        </span>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                                                        <span className="text-xs text-[#462E25]/65 font-extrabold uppercase tracking-wider">
                                                            AWB:
                                                        </span>
                                                        <span className="text-sm font-mono font-black text-[#462E25] tracking-wide break-all">
                                                            {shipment.awbNumber}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleCopyAwb(shipment.awbNumber)
                                                            }
                                                            className="px-2.5 py-0.5 text-[9px] font-black uppercase tracking-widest rounded-full bg-[#FFFDFB] hover:bg-[#462E25] text-[#2B5CA8] hover:text-[#F7ECE6] border border-[#2B5CA8]/25 transition-colors cursor-pointer"
                                                        >
                                                            Copy
                                                        </button>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-[#462E25]/75 pt-0.5">
                                                        {shipment.shippedAt && (
                                                            <span>
                                                                Dispatched:{' '}
                                                                <strong className="text-[#462E25]">
                                                                    {formatShortDate(
                                                                        shipment.shippedAt
                                                                    )}
                                                                </strong>
                                                            </span>
                                                        )}
                                                        {shipment.deliveredAt ? (
                                                            <span className="text-emerald-700 font-extrabold">
                                                                ✓ Delivered on{' '}
                                                                {formatShortDate(
                                                                    shipment.deliveredAt
                                                                )}
                                                            </span>
                                                        ) : (
                                                            shipment.estimatedDelivery && (
                                                                <span>
                                                                    Est. Delivery:{' '}
                                                                    <strong className="text-[#1B4B9C]">
                                                                        {formatShortDate(
                                                                            shipment.estimatedDelivery
                                                                        )}
                                                                    </strong>
                                                                </span>
                                                            )
                                                        )}
                                                    </div>
                                                </div>

                                                {safeTrackingUrl && (
                                                    <a
                                                        href={safeTrackingUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="btn-sheen relative overflow-hidden shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[11px] font-extrabold uppercase tracking-[0.18em] shadow-md hover:-translate-y-0.5 transition-all"
                                                    >
                                                        Track Package <span>↗</span>
                                                    </a>
                                                )}
                                            </div>
                                        )}

                                        {/* ORDER ITEMS */}
                                        <div className="space-y-3.5">
                                            {order.orderItems?.map((item, idx) => (
                                                <div
                                                    key={item._id || idx}
                                                    className="flex flex-col sm:flex-row items-start sm:items-center gap-5 p-4 rounded-2xl bg-[#F4F8FD] border border-[#2B5CA8]/15 group hover:border-[#2B5CA8]/35 transition-colors"
                                                >
                                                    <div className="w-20 h-20 sm:w-24 sm:h-24 bg-[#E5EFFA] rounded-2xl overflow-hidden flex-shrink-0 border border-white shadow-sm">
                                                        <img
                                                            src={
                                                                item.image ||
                                                                'https://via.placeholder.com/150'
                                                            }
                                                            alt={item.name}
                                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                                        />
                                                    </div>

                                                    <div className="flex-1 w-full min-w-0">
                                                        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2">
                                                            <div className="min-w-0">
                                                                <h4 className="font-black text-[#462E25] text-base sm:text-lg leading-snug">
                                                                    {item.name}
                                                                </h4>

                                                                <div className="flex flex-wrap items-center gap-2 text-[10px] font-extrabold text-[#462E25]/75 mt-2 uppercase tracking-wider">
                                                                    <span className="bg-[#FFFDFB] border border-[#462E25]/12 px-2.5 py-1 rounded-full text-[#462E25]">
                                                                        Qty: {item.quantity}
                                                                    </span>
                                                                    {item.selectedSize && (
                                                                        <span className="bg-[#FFFDFB] border border-[#462E25]/12 px-2.5 py-1 rounded-full">
                                                                            Size:{' '}
                                                                            {item.selectedSize}
                                                                        </span>
                                                                    )}
                                                                    {item.selectedColor && (
                                                                        <span className="bg-[#FFFDFB] border border-[#462E25]/12 px-2.5 py-1 rounded-full">
                                                                            Color:{' '}
                                                                            {item.selectedColor}
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                {Array.isArray(item.selectedAddons) &&
                                                                    item.selectedAddons.length >
                                                                        0 && (
                                                                        <p className="text-[11px] text-[#2B5CA8] font-bold mt-2">
                                                                            + Add-ons:{' '}
                                                                            {item.selectedAddons.join(
                                                                                ', '
                                                                            )}
                                                                        </p>
                                                                    )}
                                                            </div>

                                                            <div className="font-black text-[#462E25] text-lg flex-shrink-0">
                                                                ₹
                                                                {Number(
                                                                    item.itemFinalPrice || 0
                                                                ).toLocaleString('en-IN')}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {/* ORDER FOOTER */}
                                        <div className="mt-8 pt-6 border-t border-[#462E25]/10 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6">
                                            <div className="space-y-3">
                                                <div>
                                                    <p className="text-[10px] font-black text-[#462E25]/55 uppercase tracking-[0.2em] mb-0.5">
                                                        Date of Purchase
                                                    </p>
                                                    <p className="text-sm font-extrabold text-[#462E25]">
                                                        {formatShortDate(order.createdAt)}
                                                    </p>
                                                </div>

                                                {order.shippingAddress?.city && (
                                                    <p className="text-xs font-medium text-[#462E25]/75">
                                                        📍{' '}
                                                        <span className="text-[#462E25] font-bold">
                                                            {order.shippingAddress.fullName}
                                                        </span>
                                                        , {order.shippingAddress.city},{' '}
                                                        {order.shippingAddress.state} (
                                                        {order.shippingAddress.pincode})
                                                    </p>
                                                )}

                                                {txnRef && (isPaid || isRefundedToWallet) && (
                                                    <p className="text-[10px] font-mono font-semibold text-[#462E25]/55">
                                                        TXN: {txnRef}
                                                    </p>
                                                )}

                                                {(canDownloadOrderInvoice(order) || canCancel) && (
                                                    <div className="pt-1 flex flex-wrap items-center gap-2.5">
                                                        {canDownloadOrderInvoice(order) && (
                                                            <button
                                                                type="button"
                                                                disabled={
                                                                    downloadingInvoiceId ===
                                                                    order._id
                                                                }
                                                                onClick={() =>
                                                                    handleDownloadInvoice(order)
                                                                }
                                                                className="px-4 py-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#1B4B9C] bg-[#E5EFFA] hover:bg-[#2B5CA8] hover:text-[#FFFDFB] border border-[#2B5CA8]/25 rounded-full transition-all cursor-pointer disabled:opacity-45"
                                                            >
                                                                {downloadingInvoiceId === order._id
                                                                    ? 'Generating PDF...'
                                                                    : '📄 Download Invoice'}
                                                            </button>
                                                        )}

                                                        {canCancel && (
                                                            <button
                                                                type="button"
                                                                disabled={
                                                                    cancellingOrderId === order._id
                                                                }
                                                                onClick={() =>
                                                                    setOrderToCancel(order)
                                                                }
                                                                className="px-4 py-2 text-[10px] font-black uppercase tracking-[0.16em] text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 hover:border-red-300 rounded-full transition-all cursor-pointer disabled:opacity-40"
                                                            >
                                                                {cancellingOrderId === order._id
                                                                    ? 'Cancelling...'
                                                                    : 'Cancel Order'}
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="text-left sm:text-right w-full sm:w-auto px-6 py-4 bg-[#F4F8FD] rounded-2xl border border-[#2B5CA8]/20">
                                                <div className="flex sm:justify-end gap-3 text-[10px] font-extrabold text-[#462E25]/60 uppercase tracking-wider mb-1">
                                                    {Number(order.discountAmount) > 0 && (
                                                        <span className="text-emerald-700">
                                                            Saved ₹
                                                            {Number(
                                                                order.discountAmount
                                                            ).toLocaleString('en-IN')}
                                                        </span>
                                                    )}
                                                    <span>
                                                        {Number(order.shippingCharge) === 0
                                                            ? 'Free Shipping'
                                                            : `Shipping ₹${Number(order.shippingCharge || 0).toLocaleString('en-IN')}`}
                                                    </span>
                                                </div>
                                                <p className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.2em] mb-0.5">
                                                    {status === 'RTO'
                                                        ? 'Order Returned (COD)'
                                                        : status === 'CANCELLED' &&
                                                            !isRefundedToWallet
                                                          ? 'Order Cancelled'
                                                          : isRefundedToWallet
                                                            ? 'Refunded to Wallet'
                                                            : isPaid
                                                              ? 'Total Paid'
                                                              : 'Total Payable'}
                                                </p>
                                                <p className="text-3xl font-black text-[#462E25] tracking-tight">
                                                    ₹
                                                    {Number(order.finalTotal || 0).toLocaleString(
                                                        'en-IN'
                                                    )}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                )}

                {/* ==================== TAB 2: BESPOKE REQUESTS ==================== */}
                {activeTab === 'BESPOKE' && (
                    <div className="space-y-8 animate-vault-fade">
                        {/* LIVE BESPOKE QUOTA & NEW COMMISSION BAR */}
                        <div className="bg-[#FFFDFB]/92 backdrop-blur-xl px-5 py-4 rounded-2xl border border-white shadow-[0_18px_38px_-14px_rgba(16,42,92,0.42)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-3">
                                <span
                                    className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${
                                        (myMeta?.activeUnpaidCount || 0) >=
                                        (myMeta?.maxActiveUnpaidRequests || 2)
                                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                                            : 'bg-[#E5EFFA] text-[#1B4B9C] border-[#2B5CA8]/25'
                                    }`}
                                >
                                    Active Unpaid Quotes: {myMeta?.activeUnpaidCount || 0} /{' '}
                                    {myMeta?.maxActiveUnpaidRequests || 2}
                                </span>
                                <span className="text-[11px] font-semibold text-[#462E25]/70">
                                    Live updates active • Confirmed paid artworks are non-cancellable
                                </span>
                            </div>

                            <button
                                type="button"
                                onClick={() => navigate('/custom-art')}
                                className="px-5 py-2 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em] shadow-md transition-all cursor-pointer shrink-0"
                            >
                                + New Commission
                            </button>
                        </div>

                        {requestsError && (
                            <div className="p-5 text-center bg-red-50/95 backdrop-blur-xl border border-red-200 rounded-2xl text-red-700 text-xs font-black uppercase tracking-widest shadow-md">
                                {requestsError}
                            </div>
                        )}

                        {requestsLoading && safeRequests.length === 0 ? (
                            <div className="py-16 text-center bg-[#FFFDFB]/92 backdrop-blur-xl rounded-[28px] border border-white text-[#2B5CA8] font-black uppercase tracking-widest text-xs animate-pulse shadow-xl">
                                Loading Bespoke Commissions...
                            </div>
                        ) : safeRequests.length === 0 ? (
                            <div className="py-20 px-6 text-center bg-[#FFFDFB]/94 backdrop-blur-xl rounded-[28px] border border-white shadow-[0_28px_60px_-18px_rgba(12,35,82,0.5)]">
                                <div className="w-20 h-20 mx-auto bg-[#E5EFFA] border border-white rounded-full flex items-center justify-center mb-5 shadow-inner">
                                    <span className="text-3xl">🎨</span>
                                </div>
                                <h3 className="text-2xl font-black text-[#462E25] mb-2">
                                    No Bespoke Requests Yet
                                </h3>
                                <p className="text-[#462E25]/65 font-bold uppercase tracking-widest text-[11px] mb-8">
                                    Commission a one-of-a-kind resin masterpiece crafted to your
                                    vision.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => navigate('/custom-art')}
                                    className="btn-sheen relative overflow-hidden px-8 py-4 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold tracking-[0.2em] uppercase rounded-full shadow-[0_16px_32px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer"
                                >
                                    ✦ Request Custom Art
                                </button>
                            </div>
                        ) : (
                            safeRequests.map((req) => {
                                const currentStepIdx = getStepIndex(req.status);
                                const estimatedPrice = Number(req.estimatedPrice) || 0;
                                const systemEstimate = Number(req.systemCalculatedEstimate) || 0;
                                const paidTotal = Number(req.amountPaid || req.advancePaid || 0);
                                const paymentRef = req.razorpayPaymentId || req.utrNumber;
                                const isFullyPaid =
                                    req.paymentStatus === 'COMPLETED' ||
                                    ['PAID', 'IN_MAKING', 'SHIPPED', 'DELIVERED'].includes(
                                        req.status
                                    );
                                const canWithdraw =
                                    !isFullyPaid &&
                                    req.paymentStatus !== 'REFUNDED' &&
                                    UNPAID_WITHDRAWABLE_STATUSES.has(req.status);
                                const isQuoteExpired =
                                    !isFullyPaid &&
                                    req.quoteExpiresAt &&
                                    new Date(req.quoteExpiresAt) < new Date();
                                const statusLabel = (req.status || 'PENDING').replace(/_/g, ' ');
                                const shipment = req.shipment || {};
                                const hasShipment = Boolean(shipment.awbNumber) && isFullyPaid;
                                const safeTrackingUrl = isSafeHttpsUrl(shipment.trackingUrl)
                                    ? shipment.trackingUrl
                                    : '';
                                const wipPhotos = Array.isArray(req.wipPhotos) ? req.wipPhotos : [];

                                return (
                                    <div
                                        key={req._id}
                                        className="relative overflow-hidden bg-[#FFFDFB]/94 backdrop-blur-xl p-6 sm:p-8 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.16)] flex flex-col gap-7 transition-all duration-300"
                                    >
                                        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                                        <div className="flex flex-col md:flex-row gap-8">
                                            <div className="w-full md:w-1/3 flex-shrink-0">
                                                <div className="w-full aspect-square rounded-2xl overflow-hidden border-2 border-white shadow-[0_18px_36px_-12px_rgba(16,42,92,0.38)] mb-4 bg-[#E5EFFA]">
                                                    <img
                                                        src={req.referenceImage}
                                                        alt={req.theme}
                                                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                                                    />
                                                </div>
                                                <p className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.22em]">
                                                    {req.theme}
                                                </p>
                                                <p className="text-xs text-[#462E25]/65 font-bold mt-1">
                                                    Requested: {formatShortDate(req.createdAt)}
                                                </p>
                                                {req.neededByDate && (
                                                    <p className="text-[11px] font-extrabold text-[#1B4B9C] mt-1">
                                                        📅 Event Date:{' '}
                                                        {formatShortDate(req.neededByDate)}
                                                    </p>
                                                )}
                                            </div>

                                            <div className="w-full md:w-2/3 flex flex-col justify-between">
                                                <div>
                                                    <div className="flex flex-wrap justify-between items-start gap-3 mb-5">
                                                        <div>
                                                            <div className="flex flex-wrap items-center gap-2 mb-1">
                                                                <p className="text-[10px] font-black text-[#462E25]/55 uppercase tracking-[0.25em] font-mono">
                                                                    Ref #
                                                                    {req._id
                                                                        ?.slice(-6)
                                                                        .toUpperCase()}
                                                                </p>
                                                                {req.invoiceNumber && (
                                                                    <span className="px-2.5 py-0.5 text-[9px] font-mono font-extrabold uppercase tracking-wider rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/25 text-[#1B4B9C]">
                                                                        {req.invoiceNumber}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <h3 className="text-2xl font-black text-[#462E25] tracking-tight">
                                                                {req.shape} Design
                                                            </h3>
                                                        </div>

                                                        <span
                                                            className={`px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] rounded-full border ${getBespokeStatusBadge(
                                                                req.status
                                                            )}`}
                                                        >
                                                            {statusLabel}
                                                        </span>
                                                    </div>

                                                    <div className="grid grid-cols-2 gap-3.5 mb-4">
                                                        <div className="bg-[#F4F8FD] p-3.5 rounded-2xl border border-[#2B5CA8]/15">
                                                            <p className="text-[9px] font-black text-[#2B5CA8] uppercase tracking-widest">
                                                                Dimensions
                                                            </p>
                                                            <p className="text-sm font-extrabold text-[#462E25] mt-1">
                                                                {req.dimensions}
                                                            </p>
                                                        </div>
                                                        <div className="bg-[#F4F8FD] p-3.5 rounded-2xl border border-[#2B5CA8]/15">
                                                            <p className="text-[9px] font-black text-[#2B5CA8] uppercase tracking-widest">
                                                                Engraving (
                                                                {req.textTone === 'WHITE'
                                                                    ? 'Pearl White'
                                                                    : 'Gold Foil'}
                                                                )
                                                            </p>
                                                            <p className="text-sm font-extrabold text-[#462E25] mt-1">
                                                                {req.customText || 'None'}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    {Array.isArray(req.selectedAddons) &&
                                                        req.selectedAddons.length > 0 && (
                                                            <div className="flex flex-wrap gap-2 mb-4">
                                                                {req.selectedAddons.map(
                                                                    (addon, idx) => (
                                                                        <span
                                                                            key={`${addon.name}-${idx}`}
                                                                            className="px-3 py-1 rounded-full text-[10px] font-extrabold bg-[#E5EFFA] text-[#1B4B9C] border border-[#2B5CA8]/20"
                                                                        >
                                                                            ✦ {addon.name} (+₹
                                                                            {Number(
                                                                                addon.price || 0
                                                                            ).toLocaleString(
                                                                                'en-IN'
                                                                            )}
                                                                            )
                                                                        </span>
                                                                    )
                                                                )}
                                                            </div>
                                                        )}

                                                    {req.adminNotes && (
                                                        <div className="bg-[#E5EFFA]/75 text-[#462E25] p-4 rounded-2xl border border-[#2B5CA8]/25 mb-5">
                                                            <p className="text-[9px] font-black text-[#1B4B9C] uppercase tracking-[0.25em] mb-1">
                                                                ✨ Studio Artist Note
                                                            </p>
                                                            <p className="text-xs font-semibold text-[#462E25]/90 leading-relaxed">
                                                                &quot;{req.adminNotes}&quot;
                                                            </p>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="mt-auto border-t border-[#462E25]/10 pt-5 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
                                                    <div>
                                                        <p className="text-[10px] font-black text-[#462E25]/60 uppercase tracking-[0.2em] mb-1">
                                                            {estimatedPrice > 0
                                                                ? 'Verified Studio Quote (100% Prepaid)'
                                                                : 'Estimated Range (Awaiting Verification)'}
                                                        </p>
                                                        {estimatedPrice > 0 ? (
                                                            <div>
                                                                <p className="text-3xl font-black text-[#462E25] tracking-tight">
                                                                    ₹
                                                                    {estimatedPrice.toLocaleString(
                                                                        'en-IN'
                                                                    )}
                                                                </p>
                                                                {!isFullyPaid &&
                                                                    req.quoteExpiresAt && (
                                                                        <p
                                                                            className={`text-[10px] font-extrabold mt-1 ${
                                                                                isQuoteExpired
                                                                                    ? 'text-red-600'
                                                                                    : 'text-[#2B5CA8]'
                                                                            }`}
                                                                        >
                                                                            {isQuoteExpired
                                                                                ? '⚠️ Quote expired — contact studio to refresh'
                                                                                : `Valid until ${formatShortDate(req.quoteExpiresAt)}`}
                                                                        </p>
                                                                    )}
                                                            </div>
                                                        ) : (
                                                            <div>
                                                                <p className="text-xl font-black text-[#2B5CA8]">
                                                                    {systemEstimate > 0
                                                                        ? `~₹${systemEstimate.toLocaleString('en-IN')}`
                                                                        : 'Evaluating...'}
                                                                </p>
                                                                <p className="text-[10px] font-bold text-[#462E25]/55 mt-0.5">
                                                                    Admin artist verification in
                                                                    progress
                                                                </p>
                                                            </div>
                                                        )}
                                                    </div>

                                                    <div className="flex flex-col sm:items-end gap-2.5 w-full sm:w-auto">
                                                        {/* PAY NOW BUTTON (Only on Approved & Non-Expired Quotes) */}
                                                        {['ACCEPTED', 'AWAITING_ADVANCE'].includes(
                                                            req.status
                                                        ) &&
                                                            estimatedPrice > 0 &&
                                                            !isFullyPaid &&
                                                            !isQuoteExpired && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        handleOpenPaymentModal(req)
                                                                    }
                                                                    className="btn-sheen relative overflow-hidden w-full sm:w-auto px-7 py-4 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] font-extrabold uppercase tracking-[0.18em] text-xs rounded-full shadow-[0_16px_32px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer"
                                                                >
                                                                    Pay ₹
                                                                    {estimatedPrice.toLocaleString(
                                                                        'en-IN'
                                                                    )}{' '}
                                                                    Now
                                                                </button>
                                                            )}

                                                            {canDownloadBespokeInvoice(req) && (
                                                            <button
                                                                type="button"
                                                                disabled={
                                                                    downloadingInvoiceId === req._id
                                                                }
                                                                onClick={() =>
                                                                    handleDownloadBespokeInvoice(
                                                                        req
                                                                    )
                                                                }
                                                                className="px-4 py-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#1B4B9C] bg-[#E5EFFA] hover:bg-[#2B5CA8] hover:text-[#FFFDFB] border border-[#2B5CA8]/25 rounded-full transition-all cursor-pointer disabled:opacity-45"
                                                            >
                                                                {downloadingInvoiceId === req._id
                                                                    ? 'Generating PDF...'
                                                                    : '📄 Download Invoice'}
                                                            </button>
                                                        )}

                                                        {/* WITHDRAW UNPAID QUOTE BUTTON */}
                                                        {canWithdraw && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setBespokeToWithdraw(req)
                                                                }
                                                                className="px-4 py-2 text-[10px] font-black uppercase tracking-[0.16em] text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-full transition-colors cursor-pointer"
                                                            >
                                                                Withdraw Unpaid Quote
                                                            </button>
                                                        )}

                                                        {/* VERIFIED PAYMENT SUMMARY BADGE */}
                                                        {currentStepIdx !== -1 && (
                                                            <div className="w-full sm:w-auto bg-emerald-50 p-4 rounded-2xl border border-emerald-200 text-left sm:text-right">
                                                                <p className="text-xs font-black text-emerald-700">
                                                                    ✅ Full Paid: ₹
                                                                    {paidTotal.toLocaleString(
                                                                        'en-IN'
                                                                    )}
                                                                </p>
                                                                {req.couponCode &&
                                                                    Number(req.discountAmount) >
                                                                        0 && (
                                                                        <p className="text-[10px] font-extrabold text-emerald-700 mt-0.5">
                                                                            🎟️ {req.couponCode}{' '}
                                                                            (-₹
                                                                            {Number(
                                                                                req.discountAmount
                                                                            ).toLocaleString(
                                                                                'en-IN'
                                                                            )}
                                                                            )
                                                                        </p>
                                                                    )}
                                                                {paymentRef && (
                                                                    <p className="text-[10px] font-mono font-semibold text-emerald-800/70 mt-0.5">
                                                                        Ref: {paymentRef}
                                                                    </p>
                                                                )}
                                                                <p className="text-[10px] font-extrabold text-[#462E25]/80 mt-1.5">
                                                                    🔒 Non-cancellable &amp;
                                                                    Non-refundable
                                                                </p>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        {/* BESPOKE INSURED COURIER TRACKING PANEL */}
                                        {hasShipment && (
                                            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#E5EFFA] via-[#F4F8FD] to-[#FFFDFB] border border-[#2B5CA8]/30 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                                <div className="space-y-1.5 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                                                            🚚 Insured Bespoke Dispatch
                                                        </span>
                                                        <span className="px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider rounded-full bg-[#2B5CA8] text-[#FFFDFB]">
                                                            {shipment.courierName}
                                                        </span>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                                                        <span className="text-xs text-[#462E25]/65 font-extrabold uppercase tracking-wider">
                                                            AWB:
                                                        </span>
                                                        <span className="text-sm font-mono font-black text-[#462E25] tracking-wide break-all">
                                                            {shipment.awbNumber}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleCopyAwb(shipment.awbNumber)
                                                            }
                                                            className="px-2.5 py-0.5 text-[9px] font-black uppercase tracking-widest rounded-full bg-[#FFFDFB] hover:bg-[#462E25] text-[#2B5CA8] hover:text-[#F7ECE6] border border-[#2B5CA8]/25 transition-colors cursor-pointer"
                                                        >
                                                            Copy
                                                        </button>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-[#462E25]/75 pt-0.5">
                                                        {shipment.shippedAt && (
                                                            <span>
                                                                Dispatched:{' '}
                                                                <strong className="text-[#462E25]">
                                                                    {formatShortDate(
                                                                        shipment.shippedAt
                                                                    )}
                                                                </strong>
                                                            </span>
                                                        )}
                                                        {shipment.deliveredAt ? (
                                                            <span className="text-emerald-700 font-extrabold">
                                                                ✓ Delivered on{' '}
                                                                {formatShortDate(
                                                                    shipment.deliveredAt
                                                                )}
                                                            </span>
                                                        ) : (
                                                            shipment.estimatedDelivery && (
                                                                <span>
                                                                    Est. Delivery:{' '}
                                                                    <strong className="text-[#1B4B9C]">
                                                                        {formatShortDate(
                                                                            shipment.estimatedDelivery
                                                                        )}
                                                                    </strong>
                                                                </span>
                                                            )
                                                        )}
                                                    </div>
                                                </div>

                                                {safeTrackingUrl && (
                                                    <a
                                                        href={safeTrackingUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="btn-sheen relative overflow-hidden shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[11px] font-extrabold uppercase tracking-[0.18em] shadow-md hover:-translate-y-0.5 transition-all"
                                                    >
                                                        Track Package <span>↗</span>
                                                    </a>
                                                )}
                                            </div>
                                        )}

                                        {/* STUDIO WORK-IN-PROGRESS (WIP) PHOTOS */}
                                        {wipPhotos.length > 0 && (
                                            <div className="p-5 rounded-2xl bg-[#F4F8FD] border border-[#2B5CA8]/20">
                                                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#2B5CA8] mb-3">
                                                    📸 Live Studio Crafting Proof ({wipPhotos.length})
                                                </p>
                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                                    {wipPhotos.map((photo) => (
                                                        <button
                                                            key={photo._id || photo.url}
                                                            type="button"
                                                            onClick={() => setLightboxPhoto(photo)}
                                                            className="group relative aspect-square rounded-xl overflow-hidden border border-white shadow-sm bg-[#E5EFFA] cursor-pointer text-left"
                                                        >
                                                            <img
                                                                src={photo.url}
                                                                alt={
                                                                    photo.caption ||
                                                                    'Studio WIP Progress'
                                                                }
                                                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                                            />
                                                            {photo.caption && (
                                                                <span className="absolute inset-x-0 bottom-0 bg-[#102A5C]/80 text-[#FFFDFB] text-[9px] font-bold px-2 py-1 truncate">
                                                                    {photo.caption}
                                                                </span>
                                                            )}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* 3D HD LIVE PROGRESS TRACKER */}
                                        {currentStepIdx !== -1 && (
                                            <div className="bg-[#F4F8FD] p-5 sm:p-8 rounded-2xl border border-[#2B5CA8]/20">
                                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-8 gap-2">
                                                    <div>
                                                        <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#2B5CA8]">
                                                            Live Crafting Progress
                                                        </p>
                                                        <h4 className="text-lg font-black tracking-tight mt-0.5 text-[#462E25]">
                                                            Masterpiece Status
                                                        </h4>
                                                    </div>
                                                    {req.shippingAddress?.city && (
                                                        <p className="text-[11px] font-bold text-[#462E25]/70">
                                                            📍 Delivering to:{' '}
                                                            <span className="text-[#462E25] font-extrabold">
                                                                {req.shippingAddress.fullName},{' '}
                                                                {req.shippingAddress.city}
                                                            </span>
                                                        </p>
                                                    )}
                                                </div>

                                                <div className="relative px-1 sm:px-6">
                                                    <div className="absolute top-5 left-7 right-7 sm:left-12 sm:right-12 h-1 bg-[#DCE9FA] rounded-full z-0">
                                                        <div
                                                            className="h-full bg-gradient-to-r from-[#1B4B9C] via-[#356EC4] to-[#462E25] rounded-full transition-all duration-1000 ease-in-out"
                                                            style={{
                                                                width: `${(currentStepIdx / (BESPOKE_STEPS.length - 1)) * 100}%`,
                                                            }}
                                                        />
                                                    </div>

                                                    <div className="relative z-10 flex justify-between items-start">
                                                        {BESPOKE_STEPS.map((step, idx) => {
                                                            const isCompleted =
                                                                idx <= currentStepIdx;
                                                            const isCurrent =
                                                                idx === currentStepIdx;

                                                            return (
                                                                <div
                                                                    key={step.key}
                                                                    className="flex flex-col items-center text-center w-16 sm:w-24"
                                                                >
                                                                    <div
                                                                        className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-sm sm:text-base font-black transition-all duration-500 ${
                                                                            isCompleted
                                                                                ? 'bg-[#462E25] text-[#F7ECE6] shadow-[0_10px_22px_-6px_rgba(70,46,37,0.5)] scale-105'
                                                                                : 'bg-[#FFFDFB] text-[#462E25]/40 border border-[#2B5CA8]/20'
                                                                        } ${isCurrent ? 'ring-4 ring-[#356EC4]/30 scale-110' : ''}`}
                                                                    >
                                                                        {step.icon}
                                                                    </div>
                                                                    <p
                                                                        className={`text-[9px] sm:text-[10px] font-black uppercase tracking-wider mt-3 transition-colors duration-300 leading-tight ${
                                                                            isCompleted
                                                                                ? 'text-[#462E25]'
                                                                                : 'text-[#462E25]/45'
                                                                        }`}
                                                                    >
                                                                        {step.label}
                                                                    </p>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                )}
            </div>

            {/* STANDARD ORDER CANCELLATION MODAL */}
            {orderToCancel && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2752]/75 backdrop-blur-md p-4">
                    <div className="bg-[#FFFDFB] border border-white rounded-[28px] max-w-md w-full p-6 sm:p-7 text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.65)]">
                        <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-xl mb-4">
                            ⚠️
                        </div>
                        <p className="text-[10px] font-black text-red-600 uppercase tracking-[0.25em]">
                            Confirm Cancellation
                        </p>
                        <h3 className="text-xl font-black tracking-tight mt-1 text-[#462E25]">
                            Cancel Order #{orderToCancel._id?.slice(-8).toUpperCase()}?
                        </h3>
                        <p className="text-xs font-medium text-[#462E25]/75 mt-2.5 leading-relaxed">
                            Kya aap sach mein is order ko cancel karna chahte hain? Cancel hone ke
                            baad is action ko undo nahi kiya ja sakta.
                        </p>

                        {orderToCancel.paymentStatus === 'COMPLETED' && (
                            <div className="mt-4 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 leading-relaxed">
                                ⚡ Prepaid order cancel karne par ₹
                                {Number(orderToCancel.finalTotal || 0).toLocaleString('en-IN')}{' '}
                                turant aapke <strong>LuxeResin Pay</strong> wallet mein instant
                                refund ho jayega!
                            </div>
                        )}

                        <div className="flex items-center justify-end gap-3 mt-6">
                            <button
                                type="button"
                                disabled={Boolean(cancellingOrderId)}
                                onClick={() => setOrderToCancel(null)}
                                className="px-5 py-2.5 text-[10px] font-extrabold uppercase tracking-widest bg-[#E5EFFA] hover:bg-[#DCE9FA] text-[#462E25] rounded-full transition-colors cursor-pointer disabled:opacity-40"
                            >
                                Keep Order
                            </button>
                            <button
                                type="button"
                                disabled={Boolean(cancellingOrderId)}
                                onClick={handleConfirmCancelOrder}
                                className="px-5 py-2.5 text-[10px] font-extrabold uppercase tracking-widest bg-red-600 hover:bg-red-700 text-[#FFFDFB] rounded-full shadow-md transition-colors cursor-pointer disabled:opacity-40"
                            >
                                {cancellingOrderId ? 'Cancelling...' : 'Yes, Cancel Order'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* BESPOKE UNPAID WITHDRAW CONFIRMATION MODAL */}
            {bespokeToWithdraw && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2752]/75 backdrop-blur-md p-4">
                    <div className="bg-[#FFFDFB] border border-white rounded-[28px] max-w-md w-full p-6 sm:p-7 text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.65)]">
                        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-xl mb-4">
                            🎨
                        </div>
                        <p className="text-[10px] font-black text-amber-700 uppercase tracking-[0.25em]">
                            Withdraw Unpaid Quote
                        </p>
                        <h3 className="text-xl font-black tracking-tight mt-1 text-[#462E25]">
                            Withdraw {bespokeToWithdraw.theme}?
                        </h3>
                        <p className="text-xs font-medium text-[#462E25]/75 mt-2.5 leading-relaxed">
                            Since no payment has been made yet, withdrawing this request will cancel
                            the quote and immediately free up your active bespoke request slot.
                        </p>

                        <div className="flex items-center justify-end gap-3 mt-6">
                            <button
                                type="button"
                                disabled={Boolean(withdrawingBespokeId)}
                                onClick={() => setBespokeToWithdraw(null)}
                                className="px-5 py-2.5 text-[10px] font-extrabold uppercase tracking-widest bg-[#E5EFFA] hover:bg-[#DCE9FA] text-[#462E25] rounded-full transition-colors cursor-pointer disabled:opacity-40"
                            >
                                Keep Quote
                            </button>
                            <button
                                type="button"
                                disabled={Boolean(withdrawingBespokeId)}
                                onClick={handleConfirmWithdrawBespoke}
                                className="px-5 py-2.5 text-[10px] font-extrabold uppercase tracking-widest bg-red-600 hover:bg-red-700 text-[#FFFDFB] rounded-full shadow-md transition-colors cursor-pointer disabled:opacity-40"
                            >
                                {withdrawingBespokeId ? 'Withdrawing...' : 'Yes, Withdraw'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* WIP STUDIO PHOTO LIGHTBOX */}
            {lightboxPhoto && (
                <div
                    onClick={() => setLightboxPhoto(null)}
                    className="fixed inset-0 z-50 bg-[#0F2752]/80 backdrop-blur-md flex items-center justify-center p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-[#FFFDFB] border border-white rounded-[24px] max-w-2xl w-full p-5 shadow-2xl"
                    >
                        <div className="flex items-center justify-between mb-3">
                            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#2B5CA8]">
                                {lightboxPhoto.caption || 'Studio Crafting Progress'}
                            </p>
                            <button
                                type="button"
                                onClick={() => setLightboxPhoto(null)}
                                className="w-8 h-8 rounded-full bg-[#E5EFFA] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] font-bold text-sm cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>
                        <img
                            src={lightboxPhoto.url}
                            alt={lightboxPhoto.caption || 'WIP Photo'}
                            className="w-full max-h-[75vh] object-contain rounded-2xl bg-[#E5EFFA]/60"
                        />
                    </div>
                </div>
            )}

            {/* 100% FULL PREPAID BESPOKE CHECKOUT MODAL (COUPON + LUXERESIN PAY + RAZORPAY) */}
            {selectedRequest && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2752]/75 backdrop-blur-md p-4 overflow-y-auto">
                    <div className="bg-[#FFFDFB] border border-white rounded-[28px] max-w-3xl w-full p-6 sm:p-8 text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.68)] relative my-8 overflow-hidden">
                        <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                        <button
                            type="button"
                            disabled={processingPayment}
                            onClick={handleClosePaymentModal}
                            aria-label="Close payment modal"
                            className="absolute top-5 right-5 w-9 h-9 rounded-full bg-[#E5EFFA] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] flex items-center justify-center text-sm font-bold transition-colors cursor-pointer disabled:opacity-40"
                        >
                            ✕
                        </button>

                        <div className="border-b border-[#462E25]/10 pb-5 mb-6 pr-10">
                            <p className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em]">
                                Bespoke Vault Checkout • 100% Prepaid
                            </p>
                            <h3 className="text-2xl font-black tracking-tight mt-1 text-[#462E25]">
                                {selectedRequest.shape} — {selectedRequest.theme}
                            </h3>
                        </div>

                        <form
                            onSubmit={handleBespokeCheckoutSubmit}
                            className="grid grid-cols-1 md:grid-cols-2 gap-8"
                        >
                            {/* LEFT COLUMN: DELIVERY ADDRESS */}
                            <div className="space-y-4">
                                <h4 className="text-xs font-black uppercase tracking-[0.2em] text-[#2B5CA8] mb-2">
                                    1. Delivery Details
                                </h4>

                                <div>
                                    <label className="text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]/75 block mb-1">
                                        Full Name
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        placeholder="Enter receiver's name"
                                        value={shippingAddress.fullName}
                                        onChange={(e) =>
                                            setShippingAddress({
                                                ...shippingAddress,
                                                fullName: e.target.value,
                                            })
                                        }
                                        className="w-full bg-[#F4F8FD] border border-[#462E25]/15 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 rounded-xl px-4 py-2.5 text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 outline-none transition-all"
                                    />
                                </div>

                                <div>
                                    <label className="text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]/75 block mb-1">
                                        WhatsApp / Phone Number
                                    </label>
                                    <input
                                        type="tel"
                                        inputMode="numeric"
                                        required
                                        maxLength={10}
                                        placeholder="10-digit mobile number"
                                        value={shippingAddress.phone}
                                        onChange={(e) =>
                                            setShippingAddress({
                                                ...shippingAddress,
                                                phone: e.target.value
                                                    .replace(/\D/g, '')
                                                    .slice(0, 10),
                                            })
                                        }
                                        className="w-full bg-[#F4F8FD] border border-[#462E25]/15 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 rounded-xl px-4 py-2.5 text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 outline-none transition-all"
                                    />
                                </div>

                                <div>
                                    <label className="text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]/75 block mb-1">
                                        Complete Street Address
                                    </label>
                                    <textarea
                                        rows="2"
                                        required
                                        placeholder="House No, Building, Area, Landmark"
                                        value={shippingAddress.address}
                                        onChange={(e) =>
                                            setShippingAddress({
                                                ...shippingAddress,
                                                address: e.target.value,
                                            })
                                        }
                                        className="w-full bg-[#F4F8FD] border border-[#462E25]/15 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 rounded-xl px-4 py-2.5 text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 outline-none transition-all"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]/75 block mb-1">
                                            City
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            placeholder="City"
                                            value={shippingAddress.city}
                                            onChange={(e) =>
                                                setShippingAddress({
                                                    ...shippingAddress,
                                                    city: e.target.value,
                                                })
                                            }
                                            className="w-full bg-[#F4F8FD] border border-[#462E25]/15 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 rounded-xl px-4 py-2.5 text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 outline-none transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]/75 block mb-1">
                                            Pincode
                                        </label>
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            required
                                            maxLength={6}
                                            placeholder="6-digit Pincode"
                                            value={shippingAddress.pincode}
                                            onChange={(e) =>
                                                setShippingAddress({
                                                    ...shippingAddress,
                                                    pincode: e.target.value
                                                        .replace(/\D/g, '')
                                                        .slice(0, 6),
                                                })
                                            }
                                            className="w-full bg-[#F4F8FD] border border-[#462E25]/15 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 rounded-xl px-4 py-2.5 text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 outline-none transition-all"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]/75 block mb-1">
                                        State (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="e.g. Bihar, Maharashtra"
                                        value={shippingAddress.state}
                                        onChange={(e) =>
                                            setShippingAddress({
                                                ...shippingAddress,
                                                state: e.target.value,
                                            })
                                        }
                                        className="w-full bg-[#F4F8FD] border border-[#462E25]/15 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 rounded-xl px-4 py-2.5 text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 outline-none transition-all"
                                    />
                                </div>
                            </div>

                            {/* RIGHT COLUMN: COUPON + PAYMENT METHOD & SUMMARY */}
                            <div className="flex flex-col justify-between bg-[#F4F8FD] p-5 rounded-2xl border border-[#2B5CA8]/20 space-y-4">
                                <div className="space-y-3.5">
                                    <div className="flex justify-between items-center">
                                        <h4 className="text-xs font-black uppercase tracking-[0.2em] text-[#2B5CA8]">
                                            2. Secure Payment
                                        </h4>
                                        <span className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full font-black uppercase tracking-wider">
                                            100% Prepaid
                                        </span>
                                    </div>

                                    {/* BESPOKE PROMO COUPON BOX */}
                                    {allowBespokeCoupons && (
                                        <div className="bg-[#FFFDFB] p-3.5 rounded-2xl border border-[#2B5CA8]/20 space-y-2">
                                            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#2B5CA8]">
                                                🎟️ Promo Coupon Offer
                                            </p>
                                            {appliedCoupon ? (
                                                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200">
                                                    <div>
                                                        <p className="text-xs font-black text-emerald-800 font-mono">
                                                            {appliedCoupon.code} Applied
                                                        </p>
                                                        <p className="text-[10px] font-bold text-emerald-700">
                                                            Saved ₹
                                                            {discountAmount.toLocaleString('en-IN')}
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setAppliedCoupon(null);
                                                            setCouponInput('');
                                                        }}
                                                        className="px-2.5 py-1 rounded-full bg-white text-red-600 text-[9px] font-black uppercase tracking-wider border border-red-200 cursor-pointer"
                                                    >
                                                        Remove
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="flex gap-2">
                                                    <input
                                                        type="text"
                                                        value={couponInput}
                                                        onChange={(e) =>
                                                            setCouponInput(
                                                                e.target.value.toUpperCase()
                                                            )
                                                        }
                                                        placeholder="Enter coupon code"
                                                        maxLength={32}
                                                        className="flex-1 min-w-0 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl px-3 py-2 text-xs font-bold font-mono uppercase text-[#462E25] outline-none focus:border-[#2B5CA8]"
                                                    />
                                                    <button
                                                        type="button"
                                                        disabled={applyingCoupon}
                                                        onClick={handleApplyBespokeCoupon}
                                                        className="px-4 py-2 rounded-xl bg-[#2B5CA8] hover:bg-[#1B4B9C] text-[#FFFDFB] text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer disabled:opacity-50"
                                                    >
                                                        {applyingCoupon ? '...' : 'Apply'}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    <div className="bg-[#FFFDFB] p-4 rounded-2xl border border-white shadow-sm space-y-2">
                                        <div className="flex justify-between text-xs font-medium text-[#462E25]/75">
                                            <span>Verified Studio Quote</span>
                                            <span className="font-extrabold text-[#462E25]">
                                                ₹{baseQuoteAmount.toLocaleString('en-IN')}
                                            </span>
                                        </div>
                                        {discountAmount > 0 && (
                                            <div className="flex justify-between text-xs font-bold text-emerald-700">
                                                <span>Coupon ({appliedCoupon?.code})</span>
                                                <span>
                                                    -₹{discountAmount.toLocaleString('en-IN')}
                                                </span>
                                            </div>
                                        )}
                                        <div className="flex justify-between text-xs font-medium text-[#462E25]/75">
                                            <span>Insured Packaging &amp; Delivery</span>
                                            <span className="font-extrabold text-emerald-700">
                                                Included
                                            </span>
                                        </div>
                                        <div className="border-t border-[#462E25]/10 pt-2 flex justify-between items-center">
                                            <span className="text-[11px] font-black uppercase tracking-wider text-[#462E25]">
                                                Total Payable Now
                                            </span>
                                            <span className="text-2xl font-black text-[#462E25]">
                                                ₹{fullPayableAmount.toLocaleString('en-IN')}
                                            </span>
                                        </div>
                                    </div>

                                    {/* PAYMENT OPTIONS: LUXERESIN PAY vs RAZORPAY */}
                                    <div className="space-y-2.5">
                                        <label
                                            className={`flex items-start justify-between gap-2 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                                                bespokePaymentMethod === 'LUXERESIN_PAY'
                                                    ? 'bg-[#FFFDFB] border-[#2B5CA8] shadow-sm ring-2 ring-[#356EC4]/15'
                                                    : 'bg-[#FFFDFB]/70 border-[#462E25]/12 hover:border-[#2B5CA8]/40'
                                            }`}
                                        >
                                            <div className="flex items-start gap-2.5">
                                                <input
                                                    type="radio"
                                                    name="bespokePayment"
                                                    checked={
                                                        bespokePaymentMethod === 'LUXERESIN_PAY'
                                                    }
                                                    onChange={() =>
                                                        setBespokePaymentMethod('LUXERESIN_PAY')
                                                    }
                                                    className="mt-1 accent-[#2B5CA8] cursor-pointer"
                                                />
                                                <div>
                                                    <p className="text-xs font-black text-[#462E25]">
                                                        ✦ LuxeResin Pay (1-Tap PIN)
                                                    </p>
                                                    <p className="text-[11px] font-medium text-[#462E25]/70 mt-0.5">
                                                        Balance:{' '}
                                                        <span
                                                            className={`font-extrabold ${
                                                                hasSufficientWalletBalance
                                                                    ? 'text-emerald-700'
                                                                    : 'text-amber-700'
                                                            }`}
                                                        >
                                                            {walletLoading
                                                                ? 'Checking...'
                                                                : `₹${walletBalance.toLocaleString('en-IN')}`}
                                                        </span>
                                                    </p>
                                                </div>
                                            </div>
                                            {!walletLoading && !hasSufficientWalletBalance && (
                                                <Link
                                                    to="/luxeresin-pay"
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="shrink-0 px-3 py-1 rounded-full bg-[#462E25] text-[#F7ECE6] text-[9px] font-black uppercase tracking-wider hover:bg-[#35221B]"
                                                >
                                                    + Add
                                                </Link>
                                            )}
                                        </label>

                                        <label
                                            className={`flex items-start gap-2.5 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                                                bespokePaymentMethod === 'RAZORPAY'
                                                    ? 'bg-[#FFFDFB] border-[#2B5CA8] shadow-sm ring-2 ring-[#356EC4]/15'
                                                    : 'bg-[#FFFDFB]/70 border-[#462E25]/12 hover:border-[#2B5CA8]/40'
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="bespokePayment"
                                                checked={bespokePaymentMethod === 'RAZORPAY'}
                                                onChange={() => setBespokePaymentMethod('RAZORPAY')}
                                                className="mt-1 accent-[#2B5CA8] cursor-pointer"
                                            />
                                            <div>
                                                <p className="text-xs font-black text-[#462E25]">
                                                    Razorpay (UPI / Cards / Netbanking)
                                                </p>
                                                <p className="text-[11px] font-medium text-[#462E25]/70 mt-0.5">
                                                    PhonePe, Google Pay, Paytm &amp; Cards
                                                </p>
                                            </div>
                                        </label>
                                    </div>

                                    <p className="text-[10px] font-bold text-red-700/90 bg-red-50/80 border border-red-200 rounded-xl px-3 py-2 leading-snug">
                                        🔒 Once paid, custom resin commissions are handcrafted to
                                        order and are strictly non-cancellable &amp; non-refundable.
                                    </p>
                                </div>

                                <button
                                    type="submit"
                                    disabled={
                                        processingPayment ||
                                        (bespokePaymentMethod === 'LUXERESIN_PAY' &&
                                            (!hasSufficientWalletBalance || wallet?.isFrozen))
                                    }
                                    className="btn-sheen relative overflow-hidden w-full py-4 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] font-extrabold uppercase tracking-[0.18em] text-xs rounded-full shadow-[0_16px_32px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-50 disabled:hover:translate-y-0"
                                >
                                    {processingPayment
                                        ? 'Processing Secure Payment...'
                                        : bespokePaymentMethod === 'LUXERESIN_PAY'
                                          ? `Pay ₹${fullPayableAmount.toLocaleString('en-IN')} via LuxeResin Pay`
                                          : `Pay ₹${fullPayableAmount.toLocaleString('en-IN')} via Razorpay`}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* LUXERESIN PAY 6-DIGIT PIN MODAL (BESPOKE PAYMENT) */}
            <WalletPinModal
                isOpen={pinModalOpen}
                onClose={() => setPinModalOpen(false)}
                mode={pinModalMode}
                amountInRupees={fullPayableAmount}
                title="Authorize Bespoke Payment"
                onConfirmPin={handleBespokeWalletConfirm}
                onPinUpdated={async () => {
                    await refreshWallet();
                    setPinModalMode('PAY');
                    setPinModalOpen(true);
                }}
            />
        </div>
    );
};

export default MyOrders;