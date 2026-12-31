import PDFDocument from 'pdfkit';

const formatMoney = (amount) => {
    const num = Number(amount) || 0;
    return `Rs. ${num.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
};

const formatDateIST = (value) => {
    const date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
    });
};

const cleanText = (val = '', maxLen = 180) =>
    String(val ?? '')
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, maxLen);

export const streamInvoicePdf = (order, res, { isBespoke = false } = {}) => {
    const storeName = cleanText(process.env.STORE_NAME || 'LuxeResin Art', 80);
    const storeAddress = cleanText(
        process.env.STORE_ADDRESS || 'Handcrafted Luxury Resin Studio, India',
        180
    );
    const storeEmail = cleanText(
        process.env.STORE_SUPPORT_EMAIL || process.env.SMTP_MAIL || 'support@luxeresinart.in',
        100
    );
    const storePhone = cleanText(process.env.STORE_PHONE || '', 30);
    const storeGstin = cleanText(process.env.STORE_GSTIN || '', 25);

    const fallbackPrefix = isBespoke ? 'BSP' : 'ORD';
    const invoiceNo = cleanText(
        order.invoiceNumber || `${fallbackPrefix}-${String(order._id).slice(-8).toUpperCase()}`,
        40
    );
    const safeToken = invoiceNo.replace(/[^A-Za-z0-9_-]/g, '') || 'Receipt';
    const safeFileName = `LuxeResin-${isBespoke ? 'Bespoke-' : ''}Invoice-${safeToken}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        compress: true,
        info: {
            Title: `${isBespoke ? 'Bespoke ' : ''}Invoice ${invoiceNo}`,
            Author: storeName,
            Subject: `${isBespoke ? 'Bespoke Commission' : 'Order'} Invoice #${String(order._id).slice(-8).toUpperCase()}`,
        },
    });

    // Stream error & premature client abort guards (prevents memory leaks & crashes)
    doc.on('error', (err) => {
        console.error('❌ PDF stream error:', err.message);
        if (!res.headersSent) {
            res.status(500).json({ success: false, message: 'Failed to generate invoice PDF.' });
        } else if (!res.writableEnded) {
            res.end();
        }
    });

    res.on('close', () => {
        if (!res.writableFinished && !doc.destroyed) {
            doc.unpipe(res);
            doc.destroy();
        }
    });

    doc.pipe(res);

    const PAGE_LEFT = 40;
    const PAGE_RIGHT = 555;
    const CONTENT_WIDTH = PAGE_RIGHT - PAGE_LEFT;
    const GOLD = '#B38728';
    const DARK = '#111111';
    const MUTED = '#555555';
    const LIGHT_BG = '#F8F7F4';
    const BORDER = '#E2DDD3';

    // ==================== 1. HEADER BAND ====================
    doc.rect(PAGE_LEFT, 36, CONTENT_WIDTH, 76).fill(DARK);
    doc.rect(PAGE_LEFT, 110, CONTENT_WIDTH, 3).fill(GOLD);

    doc.fillColor('#FCF6BA')
        .font('Helvetica-Bold')
        .fontSize(20)
        .text(storeName.toUpperCase(), PAGE_LEFT + 18, 50, { width: 290 });

    doc.fillColor('#CCCCCC')
        .font('Helvetica')
        .fontSize(8.5)
        .text(storeAddress, PAGE_LEFT + 18, 75, { width: 290 });

    const contactLine = [storeEmail, storePhone].filter(Boolean).join('  |  ');
    doc.fillColor('#AAAAAA')
        .fontSize(8)
        .text(contactLine, PAGE_LEFT + 18, 92, { width: 290 });

    const docTitle = storeGstin
        ? isBespoke
            ? 'BESPOKE TAX INVOICE'
            : 'TAX INVOICE'
        : isBespoke
          ? 'BESPOKE INVOICE'
          : 'RETAIL INVOICE';

    doc.fillColor('#FCF6BA')
        .font('Helvetica-Bold')
        .fontSize(isBespoke ? 13.5 : 15)
        .text(docTitle, 340, 50, { width: 197, align: 'right' });

    doc.fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(`Invoice No: ${invoiceNo}`, 340, 72, { width: 197, align: 'right' });

    doc.fillColor('#CCCCCC')
        .font('Helvetica')
        .fontSize(8.5)
        .text(
            `Date: ${formatDateIST(order.invoiceGeneratedAt || order.paidAt || order.createdAt)}`,
            340,
            88,
            { width: 197, align: 'right' }
        );

    if (storeGstin) {
        doc.fillColor('#FCF6BA')
            .font('Helvetica-Bold')
            .fontSize(8)
            .text(`GSTIN: ${storeGstin}`, 340, 100, { width: 197, align: 'right' });
    }

    // ==================== 2. BILLING & ORDER META ====================
    let y = 132;
    const addr = order.shippingAddress || {};
    const streetLine = cleanText(addr.streetAddress || addr.address || '', 160);
    const cityState = [cleanText(addr.city || '', 50), cleanText(addr.state || '', 50)]
        .filter(Boolean)
        .join(', ');
    const pinPart = cleanText(addr.pincode || '', 12);
    const cityPinLine = [cityState, pinPart].filter(Boolean).join(' - ');

    doc.roundedRect(PAGE_LEFT, y, 252, 92, 4).fillAndStroke(LIGHT_BG, BORDER);
    doc.roundedRect(303, y, 252, 92, 4).fillAndStroke(LIGHT_BG, BORDER);

    // Left Box: Bill / Ship To
    doc.fillColor(GOLD)
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('BILLED & SHIPPED TO', PAGE_LEFT + 12, y + 10);

    doc.fillColor(DARK)
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text(
            cleanText(addr.fullName || order.user?.full_name || order.user?.name || 'Customer', 80),
            PAGE_LEFT + 12,
            y + 24,
            { width: 228 }
        );

    doc.fillColor(MUTED)
        .font('Helvetica')
        .fontSize(8.5)
        .text(streetLine || '-', PAGE_LEFT + 12, y + 40, { width: 228, height: 22 })
        .text(cityPinLine || '-', PAGE_LEFT + 12, y + 62, { width: 228 })
        .text(`Phone: ${cleanText(addr.phone || '-', 15)}`, PAGE_LEFT + 12, y + 75, {
            width: 228,
        });

    // Right Box: Order & Payment Summary
    doc.fillColor(GOLD)
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(isBespoke ? 'COMMISSION & PAYMENT DETAILS' : 'ORDER & PAYMENT DETAILS', 315, y + 10);

    const shortOrderId = `#${String(order._id).slice(-8).toUpperCase()}`;
    const paymentLabel =
        order.paymentMethod === 'LUXERESIN_PAY'
            ? isBespoke
                ? 'LuxeResin Pay (100% Prepaid)'
                : 'LuxeResin Pay (Prepaid)'
            : order.paymentMethod === 'RAZORPAY'
              ? 'Razorpay (100% Prepaid)'
              : order.paymentMethod === 'ONLINE'
                ? 'Online (Razorpay)'
                : 'Cash on Delivery (COD)';

    const txnRef = cleanText(
        order.razorpayPaymentId || order.utrNumber || order.transactionId || '-',
        40
    );
    const awbInfo = order.shipment?.awbNumber
        ? `${cleanText(order.shipment.courierName, 25)} (${cleanText(order.shipment.awbNumber, 30)})`
        : isBespoke
          ? 'In Studio Crafting'
          : 'Pending Dispatch';

    doc.fillColor(DARK)
        .font('Helvetica')
        .fontSize(8.5)
        .text(isBespoke ? 'Commission: ' : 'Order Ref: ', 315, y + 26, { continued: true })
        .font('Helvetica-Bold')
        .text(shortOrderId);

    doc.font('Helvetica')
        .text('Payment: ', 315, y + 40, { continued: true })
        .font('Helvetica-Bold')
        .text(`${paymentLabel} [${cleanText(order.paymentStatus, 15)}]`);

    doc.font('Helvetica')
        .text('Txn / Ref: ', 315, y + 54, { continued: true })
        .font('Helvetica-Bold')
        .text(txnRef, { width: 225 });

    doc.font('Helvetica')
        .text('Shipment: ', 315, y + 68, { continued: true })
        .font('Helvetica-Bold')
        .text(awbInfo, { width: 225 });

    // ==================== 3. ITEMS TABLE ====================
    y = 242;

    const drawTableHeader = (topY) => {
        doc.rect(PAGE_LEFT, topY, CONTENT_WIDTH, 24).fill(DARK);
        doc.fillColor('#FCF6BA').font('Helvetica-Bold').fontSize(8.5);
        doc.text('#', PAGE_LEFT + 8, topY + 8, { width: 22 });
        doc.text('ITEM & SPECIFICATIONS', PAGE_LEFT + 34, topY + 8, { width: 240 });
        doc.text('QTY', PAGE_LEFT + 280, topY + 8, { width: 35, align: 'right' });
        doc.text('UNIT PRICE', PAGE_LEFT + 325, topY + 8, { width: 88, align: 'right' });
        doc.text('LINE TOTAL', PAGE_LEFT + 420, topY + 8, { width: 87, align: 'right' });
        return topY + 24;
    };

    y = drawTableHeader(y);

    const items = Array.isArray(order.orderItems) ? order.orderItems : [];
    items.forEach((item, index) => {
        const itemName = cleanText(item.name || 'Resin Artifact', 140);
        const specsParts = [
            item.selectedSize ? `Size: ${cleanText(item.selectedSize, 60)}` : '',
            item.selectedColor ? `Color: ${cleanText(item.selectedColor, 40)}` : '',
            item.customSpec ? cleanText(item.customSpec, 100) : '',
        ].filter(Boolean);

        const addons = Array.isArray(item.selectedAddons)
            ? item.selectedAddons
                  .map((a) =>
                      cleanText(typeof a === 'string' ? a : a?.addonName || a?.name, 60)
                  )
                  .filter(Boolean)
            : [];

        const specsLine = specsParts.join('  |  ');
        const addonsLine = addons.length > 0 ? `Add-ons: ${addons.join(', ')}` : '';

        doc.font('Helvetica-Bold').fontSize(9);
        const nameHeight = doc.heightOfString(itemName, { width: 240 });
        doc.font('Helvetica').fontSize(7.8);
        const specsHeight = specsLine ? doc.heightOfString(specsLine, { width: 240 }) + 2 : 0;
        const addonsHeight = addonsLine ? doc.heightOfString(addonsLine, { width: 240 }) + 2 : 0;
        const rowHeight = Math.max(28, nameHeight + specsHeight + addonsHeight + 14);

        if (y + rowHeight > 710) {
            doc.addPage();
            y = drawTableHeader(45);
        }

        if (index % 2 === 1) {
            doc.rect(PAGE_LEFT, y, CONTENT_WIDTH, rowHeight).fill(LIGHT_BG);
        }

        const textTop = y + 7;
        doc.fillColor(MUTED)
            .font('Helvetica')
            .fontSize(8.5)
            .text(String(index + 1), PAGE_LEFT + 8, textTop, { width: 22 });

        doc.fillColor(DARK)
            .font('Helvetica-Bold')
            .fontSize(9)
            .text(itemName, PAGE_LEFT + 34, textTop, { width: 240 });

        let specY = textTop + nameHeight + 2;
        if (specsLine) {
            doc.fillColor(MUTED)
                .font('Helvetica')
                .fontSize(7.8)
                .text(specsLine, PAGE_LEFT + 34, specY, { width: 240 });
            specY += specsHeight;
        }
        if (addonsLine) {
            doc.fillColor(GOLD)
                .font('Helvetica')
                .fontSize(7.8)
                .text(addonsLine, PAGE_LEFT + 34, specY, { width: 240 });
        }

        doc.fillColor(DARK)
            .font('Helvetica')
            .fontSize(8.5)
            .text(String(item.quantity || 1), PAGE_LEFT + 280, textTop, {
                width: 35,
                align: 'right',
            })
            .text(formatMoney(item.priceAtPurchase), PAGE_LEFT + 325, textTop, {
                width: 88,
                align: 'right',
            })
            .font('Helvetica-Bold')
            .text(formatMoney(item.itemFinalPrice), PAGE_LEFT + 420, textTop, {
                width: 87,
                align: 'right',
            });

        y += rowHeight;
        doc.moveTo(PAGE_LEFT, y).lineTo(PAGE_RIGHT, y).strokeColor(BORDER).lineWidth(0.6).stroke();
    });

    // ==================== 4. TOTALS SUMMARY ====================
    if (y + 150 > 760) {
        doc.addPage();
        y = 50;
    }

    y += 16;
    const summaryX = 325;
    const summaryWidth = 230;

    const addSummaryRow = (label, value, { bold = false, color = DARK } = {}) => {
        doc.fillColor(color)
            .font(bold ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(bold ? 10 : 8.8)
            .text(label, summaryX + 10, y, { width: 115 })
            .text(value, summaryX + 125, y, { width: 95, align: 'right' });
        y += bold ? 18 : 15;
    };

    const summaryStartY = y - 6;
    addSummaryRow(isBespoke ? 'Studio Quote Total' : 'Items Subtotal', formatMoney(order.itemsTotal));

    if (Number(order.discountAmount) > 0) {
        const couponTag = order.couponCode ? ` (${cleanText(order.couponCode, 20)})` : '';
        addSummaryRow(`Discount${couponTag}`, `- ${formatMoney(order.discountAmount)}`, {
            color: '#15803D',
        });
    }

    addSummaryRow(
        'Insured Shipping',
        Number(order.shippingCharge || 0) === 0 ? 'Complimentary' : formatMoney(order.shippingCharge)
    );

    if (Number(order.taxAmount) > 0) {
        addSummaryRow('Taxes', formatMoney(order.taxAmount));
    }

    y += 4;
    doc.rect(summaryX, y - 4, summaryWidth, 26).fill(DARK);
    doc.fillColor('#FCF6BA')
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text(isBespoke ? 'TOTAL PAID' : 'GRAND TOTAL', summaryX + 10, y + 3, { width: 110 })
        .text(formatMoney(order.finalTotal), summaryX + 120, y + 3, {
            width: 100,
            align: 'right',
        });

    doc.roundedRect(summaryX, summaryStartY, summaryWidth, y - summaryStartY + 22, 4)
        .strokeColor(BORDER)
        .lineWidth(0.8)
        .stroke();

    // ==================== 5. FOOTER & LEGAL NOTE ====================
    if (y + 85 > 785) {
        doc.addPage();
        y = 50;
    }

    const footerY = Math.min(Math.max(y + 44, 744), 752);
    doc.moveTo(PAGE_LEFT, footerY).lineTo(PAGE_RIGHT, footerY).strokeColor(GOLD).lineWidth(0.8).stroke();

    const legalNote = isBespoke
        ? 'This is a computer-generated invoice for a custom handcrafted resin commission. Confirmed 100% prepaid bespoke artworks are handcrafted to order and are strictly non-cancellable and non-refundable.'
        : 'This is a computer-generated invoice and does not require a physical signature. All handcrafted resin artworks are inspected before insured dispatch.';

    doc.fillColor(MUTED)
        .font('Helvetica')
        .fontSize(7.6)
        .text(legalNote, PAGE_LEFT, footerY + 8, { width: CONTENT_WIDTH, align: 'center' })
        .fillColor(GOLD)
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(`Thank you for collecting with ${storeName}.`, PAGE_LEFT, footerY + 30, {
            width: CONTENT_WIDTH,
            align: 'center',
        });

    doc.end();
};

// ADAPTER FOR PAID BESPOKE COMMISSIONS -> Reuses the exact same hardened zero-buffer PDF engine
export const streamBespokeInvoicePdf = (customArtReq, res) => {
    const discountAmount = Math.max(0, Number(customArtReq.discountAmount) || 0);
    const paidAmount = Math.max(
        0,
        Number(
            customArtReq.amountPaid ||
                customArtReq.finalPayableAmount ||
                customArtReq.estimatedPrice ||
                0
        )
    );
    const quotedTotal = Math.max(0, Number(customArtReq.estimatedPrice) || 0);
    // Guarantee clean invoice math: Subtotal - Discount = Total Paid
    const itemsTotal =
        quotedTotal > 0 && Math.round(quotedTotal - discountAmount) === Math.round(paidAmount)
            ? quotedTotal
            : paidAmount + discountAmount;

    const toneLabel = customArtReq.textTone === 'WHITE' ? 'Pearl White' : 'Gold Foil';
    const engravingSpec = customArtReq.customText
        ? `Engraving (${toneLabel}): "${cleanText(customArtReq.customText, 40)}"`
        : '';

    const normalizedBespoke = {
        _id: customArtReq._id,
        user: customArtReq.user,
        invoiceNumber: customArtReq.invoiceNumber,
        invoiceGeneratedAt: customArtReq.invoiceGeneratedAt || customArtReq.paidAt,
        paidAt: customArtReq.paidAt,
        createdAt: customArtReq.createdAt,
        shippingAddress: customArtReq.shippingAddress || {},
        paymentMethod: customArtReq.paymentMethod || 'RAZORPAY',
        paymentStatus: customArtReq.paymentStatus || 'COMPLETED',
        razorpayPaymentId: customArtReq.razorpayPaymentId || '',
        utrNumber: customArtReq.utrNumber || '',
        shipment: customArtReq.shipment || {},
        couponCode: customArtReq.couponCode || null,
        discountAmount,
        shippingCharge: 0,
        taxAmount: 0,
        itemsTotal,
        finalTotal: paidAmount,
        orderItems: [
            {
                name: `${cleanText(customArtReq.theme || 'Bespoke Resin Art', 80)} — ${cleanText(customArtReq.shape || 'Custom', 30)} Frame`,
                selectedSize: cleanText(customArtReq.dimensions || 'Custom Size', 60),
                customSpec: engravingSpec,
                selectedAddons: Array.isArray(customArtReq.selectedAddons)
                    ? customArtReq.selectedAddons.map((a) =>
                          typeof a === 'string' ? a : a?.name
                      )
                    : [],
                quantity: 1,
                priceAtPurchase: itemsTotal,
                itemFinalPrice: itemsTotal,
            },
        ],
    };

    return streamInvoicePdf(normalizedBespoke, res, { isBespoke: true });
};