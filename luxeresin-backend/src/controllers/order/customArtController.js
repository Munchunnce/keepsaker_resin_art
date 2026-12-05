import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import Joi from 'joi';
import CustomArtRequest from '../../models/customArtRequest.js';
import walletService from '../../services/walletService.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import sendEmail from '../../utils/sendEmail.js';
import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';

const razorpayInstance = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
});

const customArtController = {
    // 1. CUSTOMER REQUEST BHEJEGA (Uploads Photo)
    async submitRequest(req, res, next) {
        try {
            if (!req.file) {
                return res.status(400).json({ success: false, message: 'Please upload a reference image!' });
            }

            const cloudResult = await cloudinary.uploader.upload(req.file.path, {
                folder: 'luxeresin_custom_requests'
            });

            fs.unlinkSync(req.file.path);

            const { theme, shape, customText, dimensions, description } = req.body;

            const newRequest = new CustomArtRequest({
                user: req.user._id,
                theme,
                shape,
                customText,
                dimensions,
                description,
                referenceImage: cloudResult.secure_url
            });

            await newRequest.save();

            return res.status(201).json({
                success: true,
                message: 'Your custom masterpiece request has been submitted! Our team will review it.',
                data: newRequest
            });
        } catch (error) {
            if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            return next(error);
        }
    },

    // 2. CUSTOMER APNI REQUESTS DEKHEGA
    async getMyRequests(req, res, next) {
        try {
            const requests = await CustomArtRequest.find({ user: req.user._id }).sort({
                createdAt: -1
            });

            return res.status(200).json({ success: true, data: requests });
        } catch (error) {
            return next(error);
        }
    },

    // 3. CREATE RAZORPAY ORDER (100% FULL PREPAID — ZERO-TRUST)
    async createRazorpayOrder(req, res, next) {
        try {
            const { shippingAddress } = req.body;

            if (
                !shippingAddress ||
                !shippingAddress.fullName?.trim() ||
                !shippingAddress.address?.trim() ||
                !shippingAddress.city?.trim()
            ) {
                return next(CustomErrorHandler.badRequest('Complete delivery address is required.'));
            }
            if (!/^[0-9]{10}$/.test(String(shippingAddress.phone || '').trim())) {
                return next(CustomErrorHandler.badRequest('Phone number must be exactly 10 digits.'));
            }
            if (!/^[0-9]{6}$/.test(String(shippingAddress.pincode || '').trim())) {
                return next(CustomErrorHandler.badRequest('Pincode must be exactly 6 digits.'));
            }

            const request = await CustomArtRequest.findOne({
                _id: req.params.id,
                user: req.user._id
            });

            if (!request) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (request.paymentStatus === 'COMPLETED' || request.status === 'PAID') {
                return next(
                    CustomErrorHandler.badRequest('Full payment is already completed for this commission.')
                );
            }

            if (!['ACCEPTED', 'AWAITING_ADVANCE'].includes(request.status)) {
                return next(CustomErrorHandler.badRequest('Quote is not ready for payment yet.'));
            }

            const fullAmount = Number(request.estimatedPrice);
            const amountInPaise = Math.round(fullAmount * 100);
            if (!amountInPaise || amountInPaise < 100) {
                return next(CustomErrorHandler.badRequest('Invalid quotation amount for online payment.'));
            }

            const razorpayOrder = await razorpayInstance.orders.create({
                amount: amountInPaise,
                currency: 'INR',
                receipt: `bespoke_${request._id.toString().slice(-12)}`
            });

            request.shippingAddress = {
                fullName: shippingAddress.fullName.trim(),
                phone: String(shippingAddress.phone).trim(),
                address: shippingAddress.address.trim(),
                city: shippingAddress.city.trim(),
                pincode: String(shippingAddress.pincode).trim()
            };
            request.razorpayOrderId = razorpayOrder.id;
            await request.save();

            return res.status(200).json({
                success: true,
                data: {
                    razorpayOrder,
                    keyId: process.env.RAZORPAY_KEY_ID
                }
            });
        } catch (error) {
            return next(error);
        }
    },

    // 4. VERIFY RAZORPAY PAYMENT (Timing-Safe HMAC + Order-ID Binding)
    async verifyRazorpayPayment(req, res, next) {
        try {
            const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

            if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
                return next(CustomErrorHandler.badRequest('Missing Razorpay verification parameters.'));
            }

            const request = await CustomArtRequest.findOne({
                _id: req.params.id,
                user: req.user._id
            }).populate('user', 'full_name name email');

            if (!request) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (request.paymentStatus === 'COMPLETED' && request.status === 'PAID') {
                return res.status(200).json({
                    success: true,
                    message: 'Payment already verified.',
                    data: request
                });
            }

            if (!request.razorpayOrderId || request.razorpayOrderId !== razorpay_order_id) {
                return next(
                    CustomErrorHandler.badRequest('Razorpay Order ID mismatch! Verification rejected.')
                );
            }

            const body = `${razorpay_order_id}|${razorpay_payment_id}`;
            const expectedSignature = crypto
                .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
                .update(body)
                .digest('hex');

            const expectedBuf = Buffer.from(expectedSignature, 'utf8');
            const receivedBuf = Buffer.from(String(razorpay_signature), 'utf8');
            const isAuthentic =
                expectedBuf.length === receivedBuf.length &&
                crypto.timingSafeEqual(expectedBuf, receivedBuf);

            if (!isAuthentic) {
                return next(CustomErrorHandler.badRequest('Invalid Payment Signature! Verification failed.'));
            }

            const fullAmount = Number(request.estimatedPrice) || 0;
            request.status = 'PAID';
            request.paymentMethod = 'RAZORPAY';
            request.paymentStatus = 'COMPLETED';
            request.amountPaid = fullAmount;
            request.advancePaid = fullAmount;
            request.razorpayPaymentId = razorpay_payment_id;
            request.utrNumber = razorpay_payment_id;
            request.paidAt = new Date();
            await request.save();

            const io = req.app.get('io');
            if (io) {
                io.emit('custom-art-updated', request);
            }

            if (request.user?.email) {
                try {
                    const customerName = request.user.full_name || request.user.name || 'Valued Client';
                    await sendEmail({
                        email: request.user.email,
                        subject: `LuxeResin Art - Bespoke Order Confirmed! (#${request._id.toString().slice(-6).toUpperCase()})`,
                        message: `
                            <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                                <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art Bespoke</h2>
                                <h3>100% Full Payment Verified ✨</h3>
                                <p>Hi ${customerName},</p>
                                <p>Your full payment of <strong>₹${fullAmount.toLocaleString('en-IN')}</strong> for <strong>${request.theme} (${request.shape})</strong> has been received.</p>
                                <p><strong>Commission ID:</strong> ${request._id}</p>
                                <p><strong>Razorpay Payment ID:</strong> ${razorpay_payment_id}</p>
                                <p style="font-size: 12px; color: #666; margin-top: 16px;">Our artisans will begin crafting your custom piece shortly. Track live progress in Your Vault.</p>
                            </div>
                        `
                    });
                } catch (emailErr) {
                    console.error('Bespoke customer email failed:', emailErr);
                }
            }

            const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
            if (adminEmail) {
                try {
                    await sendEmail({
                        email: adminEmail,
                        subject: `NEW PAID BESPOKE ORDER - ₹${fullAmount} (${request.theme})`,
                        message: `
                            <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #D4AF37;">
                                <h2 style="color: #333;">Bespoke Full Payment Received! 💎</h2>
                                <p><strong>Commission ID:</strong> ${request._id}</p>
                                <p><strong>Full Amount Paid:</strong> ₹${fullAmount.toLocaleString('en-IN')}</p>
                                <p><strong>Razorpay Payment ID:</strong> ${razorpay_payment_id}</p>
                                <p><strong>Theme / Shape:</strong> ${request.theme} (${request.shape} - ${request.dimensions})</p>
                                <p><strong>Customer:</strong> ${request.shippingAddress?.fullName} (${request.shippingAddress?.phone})</p>
                                <p><strong>City:</strong> ${request.shippingAddress?.city} - ${request.shippingAddress?.pincode}</p>
                            </div>
                        `
                    });
                } catch (adminErr) {
                    console.error('Bespoke admin email failed:', adminErr);
                }
            }

            return res.status(200).json({
                success: true,
                message: 'Full Payment Verified! 🎉 Your bespoke masterpiece is now confirmed.',
                data: request
            });
        } catch (error) {
            return next(error);
        }
    },

    // 4B. PAY BESPOKE COMMISSION WITH LUXERESIN PAY (1-Tap 6-Digit PIN + ACID Atomic)
    async payWithWallet(req, res, next) {
        const schema = Joi.object({
            walletPin: Joi.string()
                .pattern(/^[0-9]{6}$/)
                .required()
                .messages({
                    'any.required': '6-digit LuxeResin Pay PIN is required.',
                    'string.pattern.base': 'LuxeResin Pay PIN must be exactly 6 numeric digits.'
                }),
            shippingAddress: Joi.object({
                fullName: Joi.string().trim().required(),
                phone: Joi.string()
                    .pattern(/^[0-9]{10}$/)
                    .required()
                    .messages({ 'string.pattern.base': 'Phone number must be exactly 10 digits.' }),
                address: Joi.string().trim().required(),
                city: Joi.string().trim().required(),
                pincode: Joi.string()
                    .pattern(/^[0-9]{6}$/)
                    .required()
                    .messages({ 'string.pattern.base': 'Pincode must be exactly 6 digits.' })
            }).required()
        });

        const { error, value } = schema.validate(req.body);
        if (error) return next(error);

        try {
            const preCheck = await CustomArtRequest.findOne({
                _id: req.params.id,
                user: req.user._id
            }).select('status paymentStatus estimatedPrice');

            if (!preCheck) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (preCheck.paymentStatus === 'COMPLETED' || preCheck.status === 'PAID') {
                return next(
                    CustomErrorHandler.badRequest('Full payment is already completed for this commission.')
                );
            }

            if (!['ACCEPTED', 'AWAITING_ADVANCE'].includes(preCheck.status)) {
                return next(CustomErrorHandler.badRequest('Quote is not ready for payment yet.'));
            }

            // PIN verification hamesha transaction se bahar (anti-rollback brute-force lock)
            await walletService.getOrCreateWallet(req.user._id);
            await walletService.verifyPin(req.user._id, value.walletPin);

            const session = await mongoose.startSession();
            let updatedWallet = null;
            let fullAmount = 0;

            try {
                await session.withTransaction(async () => {
                    // Atomic status lock inside ACID session
                    const request = await CustomArtRequest.findOne({
                        _id: req.params.id,
                        user: req.user._id,
                        paymentStatus: { $ne: 'COMPLETED' },
                        status: { $in: ['ACCEPTED', 'AWAITING_ADVANCE'] }
                    }).session(session);

                    if (!request) {
                        throw CustomErrorHandler.badRequest(
                            'This bespoke commission is already paid or not ready for payment.'
                        );
                    }

                    // ZERO-TRUST: Price hamesha DB ke estimatedPrice se
                    fullAmount = Number(request.estimatedPrice) || 0;
                    const amountInPaise = Math.round(fullAmount * 100);
                    if (!amountInPaise || amountInPaise < 100) {
                        throw CustomErrorHandler.badRequest('Invalid quotation amount for payment.');
                    }

                    const debitResult = await walletService.debitWallet({
                        userId: req.user._id,
                        amountInPaise,
                        pin: value.walletPin,
                        category: 'BESPOKE_PAYMENT',
                        idempotencyKey: `bespoke_pay_${request._id.toString()}`,
                        referenceOrderId: request._id,
                        referenceModel: 'CustomArtRequest',
                        description: `Bespoke Art #${request._id.toString().slice(-6).toUpperCase()} (${request.theme})`,
                        externalSession: session,
                        skipPinVerification: true
                    });

                    updatedWallet = debitResult.wallet;
                    const walletRef = `LRPAY_${debitResult.transaction._id.toString().slice(-8).toUpperCase()}`;

                    request.shippingAddress = {
                        fullName: value.shippingAddress.fullName.trim(),
                        phone: value.shippingAddress.phone.trim(),
                        address: value.shippingAddress.address.trim(),
                        city: value.shippingAddress.city.trim(),
                        pincode: value.shippingAddress.pincode.trim()
                    };
                    request.status = 'PAID';
                    request.paymentMethod = 'LUXERESIN_PAY';
                    request.paymentStatus = 'COMPLETED';
                    request.amountPaid = fullAmount;
                    request.advancePaid = fullAmount;
                    request.walletTransactionId = debitResult.transaction._id;
                    request.utrNumber = walletRef;
                    request.paidAt = new Date();

                    await request.save({ session });
                });
            } finally {
                await session.endSession();
            }

            const populatedRequest = await CustomArtRequest.findById(req.params.id).populate(
                'user',
                'full_name name email'
            );

            // LIVE SOCKET UPDATES
            const io = req.app.get('io');
            if (io) {
                io.emit('custom-art-updated', populatedRequest);
                if (updatedWallet) {
                    io.to(`user_${req.user._id.toString()}`).emit('wallet-balance-updated', {
                        wallet: {
                            balanceInPaise: updatedWallet.balanceInPaise,
                            balanceInRupees: Number((updatedWallet.balanceInPaise / 100).toFixed(2))
                        }
                    });
                }
            }

            // EMAIL 1: Customer Confirmation
            if (populatedRequest?.user?.email) {
                try {
                    const customerName =
                        populatedRequest.user.full_name || populatedRequest.user.name || 'Valued Client';
                    await sendEmail({
                        email: populatedRequest.user.email,
                        subject: `LuxeResin Art - Bespoke Order Confirmed via LuxeResin Pay! (#${populatedRequest._id.toString().slice(-6).toUpperCase()})`,
                        message: `
                            <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                                <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art Bespoke</h2>
                                <h3>100% Paid via LuxeResin Pay ⚡</h3>
                                <p>Hi ${customerName},</p>
                                <p>Your full payment of <strong>₹${fullAmount.toLocaleString('en-IN')}</strong> for <strong>${populatedRequest.theme} (${populatedRequest.shape})</strong> has been confirmed.</p>
                                <p><strong>Commission ID:</strong> ${populatedRequest._id}</p>
                                <p><strong>Wallet Ref:</strong> ${populatedRequest.utrNumber}</p>
                            </div>
                        `
                    });
                } catch (emailErr) {
                    console.error('Bespoke wallet customer email failed:', emailErr);
                }
            }

            // EMAIL 2: Admin Alert
            const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
            if (adminEmail) {
                try {
                    await sendEmail({
                        email: adminEmail,
                        subject: `NEW PAID BESPOKE ORDER (LUXERESIN PAY) - ₹${fullAmount} (${populatedRequest.theme})`,
                        message: `
                            <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px solid #D4AF37;">
                                <h2 style="color: #333;">Bespoke Paid via LuxeResin Pay 💎</h2>
                                <p><strong>Commission ID:</strong> ${populatedRequest._id}</p>
                                <p><strong>Full Amount Paid:</strong> ₹${fullAmount.toLocaleString('en-IN')}</p>
                                <p><strong>Wallet Ref:</strong> ${populatedRequest.utrNumber}</p>
                                <p><strong>Theme / Shape:</strong> ${populatedRequest.theme} (${populatedRequest.shape} - ${populatedRequest.dimensions})</p>
                                <p><strong>Customer:</strong> ${populatedRequest.shippingAddress?.fullName} (${populatedRequest.shippingAddress?.phone})</p>
                                <p><strong>City:</strong> ${populatedRequest.shippingAddress?.city} - ${populatedRequest.shippingAddress?.pincode}</p>
                            </div>
                        `
                    });
                } catch (adminErr) {
                    console.error('Bespoke wallet admin email failed:', adminErr);
                }
            }

            return res.status(200).json({
                success: true,
                message: 'Full Payment Verified via LuxeResin Pay! 🎉 Your bespoke masterpiece is confirmed.',
                data: populatedRequest,
                walletBalanceInRupees: Number((updatedWallet.balanceInPaise / 100).toFixed(2))
            });
        } catch (error) {
            return next(error);
        }
    },

    // 5. ADMIN SAARI REQUESTS DEKHEGA
    async getAllRequests(req, res, next) {
        try {
            const requests = await CustomArtRequest.find()
                .populate('user', 'full_name email')
                .sort({ createdAt: -1 });

            return res.status(200).json({ success: true, data: requests });
        } catch (error) {
            return next(error);
        }
    },

    // 6. ADMIN STATUS AUR PRICE UPDATE KAREGA
    async updateRequest(req, res, next) {
        try {
            const { status, estimatedPrice, adminNotes } = req.body;

            const existing = await CustomArtRequest.findById(req.params.id);
            if (!existing) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            const updatePayload = {
                status,
                adminNotes
            };
            if (existing.paymentStatus !== 'COMPLETED') {
                updatePayload.estimatedPrice = Number(estimatedPrice) || 0;
            }

            const request = await CustomArtRequest.findByIdAndUpdate(
                req.params.id,
                updatePayload,
                { new: true }
            ).populate('user', 'full_name email');

            const io = req.app.get('io');
            if (io) {
                io.emit('custom-art-updated', request);
            }

            return res.status(200).json({
                success: true,
                message: 'Request updated successfully!',
                data: request
            });
        } catch (error) {
            return next(error);
        }
    }
};

export default customArtController;