import mongoose from 'mongoose';
import { Product } from '../models/index.js';
import CustomErrorHandler from '../services/CustomErrorHandler.js';

// Structured 409 Conflict error (Checkout Luxury Inventory Popup ke liye)
export const createStockConflictError = (conflicts = []) => {
    const first = conflicts[0];
    const message =
        conflicts.length === 1 && first
            ? first.availableStock <= 0
                ? `Sorry, "${first.name}" just sold out.`
                : `Only ${first.availableStock} unit(s) of "${first.name}" left in stock.`
            : 'Some artifacts in your bag have updated vault availability.';

    const err = CustomErrorHandler.badRequest(message);
    err.status = 409;
    err.code = 'INSUFFICIENT_STOCK';
    err.conflicts = conflicts;
    return err;
};

// Same product ke alag sizes/colors ko ek saath sum karta hai
export const aggregateOrderQuantities = (orderItems = []) => {
    const qtyMap = new Map();

    for (const item of orderItems) {
        const rawId = item?.productId || item?.product;
        const pid = rawId ? String(rawId) : '';
        const qty = Math.max(0, Math.floor(Number(item?.quantity || 0)));

        if (pid && mongoose.Types.ObjectId.isValid(pid) && qty > 0) {
            const existing = qtyMap.get(pid);
            qtyMap.set(pid, {
                qty: (existing?.qty || 0) + qty,
                name: existing?.name || item?.name || 'Item',
                image: existing?.image || item?.image || '',
            });
        }
    }

    return qtyMap;
};

// Pre-check: Razorpay popup khulne se pehle saare conflicts ek saath catch karta hai
export const assertStockAvailable = async (orderItems = [], { session = null } = {}) => {
    const qtyMap = aggregateOrderQuantities(orderItems);
    if (qtyMap.size === 0) return;

    const productIds = Array.from(qtyMap.keys());
    const query = Product.find({ _id: { $in: productIds } })
        .select('name slug images isActive inStock stock')
        .lean()
        .maxTimeMS(3000);

    if (session) query.session(session);

    const products = await query;
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const conflicts = [];

    for (const [productId, { qty, name, image }] of qtyMap.entries()) {
        const product = productById.get(productId);
        const isUnavailable = !product || !product.isActive || !product.inStock;
        const available = isUnavailable ? 0 : Math.max(0, Number(product.stock ?? 0));

        if (isUnavailable || available < qty) {
            conflicts.push({
                productId,
                name: product?.name || name || 'Artifact',
                slug: product?.slug || '',
                image: product?.images?.[0] || image || '',
                requestedQty: qty,
                availableStock: available,
                isSoldOut: available <= 0,
            });
        }
    }

    if (conflicts.length > 0) {
        throw createStockConflictError(conflicts);
    }
};

// Atomic Stock Deduction (strict = oversell-proof | allowSoftClamp = captured Razorpay safety)
export const deductStockForOrderItems = async (
    orderItems = [],
    { session = null, allowSoftClamp = false } = {}
) => {
    const qtyMap = aggregateOrderQuantities(orderItems);
    if (qtyMap.size === 0) return 0;

    const sessionOpt = session ? { session } : {};
    let totalDeducted = 0;

    if (allowSoftClamp) {
        // Captured Razorpay payment kabhi fail nahi hoga — stock 0 par clamp hokar inStock: false hoga
        for (const [productId, { qty }] of qtyMap.entries()) {
            const prodQuery = Product.findById(productId)
                .select('stock inStock')
                .lean()
                .maxTimeMS(3000);
            if (session) prodQuery.session(session);

            const product = await prodQuery;
            if (!product) continue;

            const currentStock = Math.max(0, Number(product.stock ?? 0));
            const deductQty = Math.min(currentStock, qty);
            const remaining = currentStock - deductQty;

            if (deductQty > 0) {
                const updateDoc = { $inc: { stock: -deductQty } };
                if (remaining <= 0) {
                    updateDoc.$set = { inStock: false };
                }
                await Product.updateOne({ _id: productId }, updateDoc, sessionOpt);
                totalDeducted += deductQty;
            } else if (currentStock <= 0 && product.inStock) {
                await Product.updateOne(
                    { _id: productId, stock: { $lte: 0 } },
                    { $set: { inStock: false } },
                    sessionOpt
                );
            }
        }

        return totalDeducted;
    }

    // Strict Oversell-Proof Deduction (LuxeResin Pay & COD)
    const deductedEntries = [];

    try {
        for (const [productId, { qty, name, image }] of qtyMap.entries()) {
            const updatedProduct = await Product.findOneAndUpdate(
                {
                    _id: productId,
                    isActive: true,
                    inStock: true,
                    stock: { $gte: qty },
                },
                { $inc: { stock: -qty } },
                { returnDocument: 'after', ...sessionOpt }
            )
                .select('name stock')
                .lean()
                .maxTimeMS(3000);

            if (!updatedProduct) {
                const latestQuery = Product.findById(productId)
                    .select('name slug images stock inStock isActive')
                    .lean()
                    .maxTimeMS(2500);
                if (session) latestQuery.session(session);
                const latest = await latestQuery;

                const isUnavailable = !latest || !latest.isActive || !latest.inStock;
                const available = isUnavailable ? 0 : Math.max(0, Number(latest.stock ?? 0));

                throw createStockConflictError([
                    {
                        productId,
                        name: latest?.name || name || 'Artifact',
                        slug: latest?.slug || '',
                        image: latest?.images?.[0] || image || '',
                        requestedQty: qty,
                        availableStock: available,
                        isSoldOut: available <= 0,
                    },
                ]);
            }

            deductedEntries.push({ productId, qty });
            totalDeducted += qty;

            // Race-safe out-of-stock sync
            if (Number(updatedProduct.stock) <= 0) {
                await Product.updateOne(
                    { _id: productId, stock: { $lte: 0 } },
                    { $set: { inStock: false } },
                    sessionOpt
                );
            }
        }

        return totalDeducted;
    } catch (err) {
        // Non-transactional (COD) flow mein partial deduction ko turant rollback karein
        if (!session && deductedEntries.length > 0) {
            const rollbackOps = deductedEntries.map(({ productId, qty }) => ({
                updateOne: {
                    filter: { _id: productId },
                    update: {
                        $inc: { stock: qty },
                        $set: { inStock: true },
                    },
                },
            }));
            await Product.bulkWrite(rollbackOps, { ordered: false }).catch((rbErr) => {
                console.error('⚠️ Stock rollback failed:', rbErr.message);
            });
        }
        throw err;
    }
};

// Atomic Stock Restoration (Cancel / RTO)
export const restoreStockForOrderItems = async (orderItems = [], { session = null } = {}) => {
    const qtyMap = aggregateOrderQuantities(orderItems);
    if (qtyMap.size === 0) return 0;

    let totalRestored = 0;
    const bulkOps = Array.from(qtyMap.entries()).map(([productId, { qty }]) => {
        totalRestored += qty;
        return {
            updateOne: {
                filter: { _id: productId },
                update: {
                    $inc: { stock: qty },
                    $set: { inStock: true },
                },
            },
        };
    });

    const writeOpts = session ? { ordered: false, session } : { ordered: false };
    await Product.bulkWrite(bulkOps, writeOpts);
    return totalRestored;
};