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

export const streamInvoicePdf = (order, res) => {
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

    const invoiceNo = cleanText(
        order.invoiceNumber || `ORD-${String(order._id).slice(-8).toUpperCase()}`,
        40
    );
    const safeFileName = `LuxeResin-Invoice-${invoiceNo.replace(/[^A-Za-z0-9_-]/g, '')}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');

    const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        compress: true,
        info: {
            Title: `Invoice ${invoiceNo}`,
            Author: storeName,
            Subject: `Order Invoice #${String(order._id).slice(-8).toUpperCase()}`,
        },
    });

    // Stream error & client abort guards (prevents unhandled crashes on dropped connections)
    doc.on('error', (err) => {
        console.error('❌ PDF stream error:', err.message);
        if (!res.headersSent) {
            res.status(500).json({ success: false, message: 'Failed to generate invoice PDF.' });
        } else if (!res.writableEnded) {
            res.end();
        }
    });

    res.on('close', () => {
        if (!res.writableEnded) {
            doc.end();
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

    const docTitle = storeGstin ? 'TAX INVOICE' : 'RETAIL INVOICE';
    doc.fillColor('#FCF6BA')
        .font('Helvetica-Bold')
        .fontSize(15)
        .text(docTitle, 350, 50, { width: 187, align: 'right' });

    doc.fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(`Invoice No: ${invoiceNo}`, 350, 72, { width: 187, align: 'right' });

    doc.fillColor('#CCCCCC')
        .font('Helvetica')
        .fontSize(8.5)
        .text(`Date: ${formatDateIST(order.invoiceGeneratedAt || order.createdAt)}`, 350, 88, {
            width: 187,
            align: 'right',
        });

    if (storeGstin) {
        doc.fillColor('#FCF6BA')
            .font('Helvetica-Bold')
            .fontSize(8)
            .text(`GSTIN: ${storeGstin}`, 350, 100, { width: 187, align: 'right' });
    }

    // ==================== 2. BILLING & ORDER META ====================
    let y = 132;
    const addr = order.shippingAddress || {};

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
        .text(cleanText(addr.fullName || order.user?.full_name || 'Customer', 80), PAGE_LEFT + 12, y + 24, {
            width: 228,
        });

    doc.fillColor(MUTED)
        .font('Helvetica')
        .fontSize(8.5)
        .text(cleanText(addr.streetAddress || '', 160), PAGE_LEFT + 12, y + 40, { width: 228 })
        .text(
            cleanText(
                `${addr.city || ''}, ${addr.state || ''} - ${addr.pincode || ''}`,
                100
            ),
            PAGE_LEFT + 12,
            y + 62,
            { width: 228 }
        )
        .text(`Phone: ${cleanText(addr.phone || '-', 15)}`, PAGE_LEFT + 12, y + 75, { width: 228 });

    // Right Box: Order & Payment Summary
    doc.fillColor(GOLD)
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('ORDER & PAYMENT DETAILS', 315, y + 10);

    const shortOrderId = `#${String(order._id).slice(-8).toUpperCase()}`;
    const paymentLabel =
        order.paymentMethod === 'LUXERESIN_PAY'
            ? 'LuxeResin Pay (Prepaid)'
            : order.paymentMethod === 'ONLINE'
            ? 'Online (Razorpay)'
            : 'Cash on Delivery (COD)';

    const txnRef = cleanText(order.utrNumber || order.transactionId || '-', 40);
    const awbInfo = order.shipment?.awbNumber
        ? `${cleanText(order.shipment.courierName, 25)} (${cleanText(order.shipment.awbNumber, 30)})`
        : 'Pending Dispatch';

    doc.fillColor(DARK)
        .font('Helvetica')
        .fontSize(8.5)
        .text(`Order Ref: `, 315, y + 26, { continued: true })
        .font('Helvetica-Bold')
        .text(shortOrderId);

    doc.font('Helvetica')
        .text(`Payment: `, 315, y + 40, { continued: true })
        .font('Helvetica-Bold')
        .text(`${paymentLabel} [${cleanText(order.paymentStatus, 15)}]`);

    doc.font('Helvetica')
        .text(`Txn / Ref: `, 315, y + 54, { continued: true })
        .font('Helvetica-Bold')
        .text(txnRef, { width: 225 });

    doc.font('Helvetica')
        .text(`Shipment: `, 315, y + 68, { continued: true })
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
        const itemName = cleanText(item.name || 'Resin Artifact', 120);
        const specsParts = [
            item.selectedSize ? `Size: ${cleanText(item.selectedSize, 40)}` : '',
            item.selectedColor ? `Color: ${cleanText(item.selectedColor, 40)}` : '',
        ].filter(Boolean);

        const addons = Array.isArray(item.selectedAddons)
            ? item.selectedAddons
                  .map((a) => cleanText(typeof a === 'string' ? a : a?.addonName, 40))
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

        // Multi-page overflow guard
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
    if (y + 135 > 760) {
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
    addSummaryRow('Items Subtotal', formatMoney(order.itemsTotal));

    if (Number(order.discountAmount) > 0) {
        const couponTag = order.couponCode ? ` (${cleanText(order.couponCode, 20)})` : '';
        addSummaryRow(`Discount${couponTag}`, `- ${formatMoney(order.discountAmount)}`, {
            color: '#15803D',
        });
    }

    addSummaryRow(
        'Insured Shipping',
        Number(order.shippingCharge) === 0 ? 'Complimentary' : formatMoney(order.shippingCharge)
    );

    if (Number(order.taxAmount) > 0) {
        addSummaryRow('Taxes', formatMoney(order.taxAmount));
    }

    y += 4;
    doc.rect(summaryX, y - 4, summaryWidth, 26).fill(DARK);
    doc.fillColor('#FCF6BA')
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text('GRAND TOTAL', summaryX + 10, y + 3, { width: 110 })
        .text(formatMoney(order.finalTotal), summaryX + 120, y + 3, {
            width: 100,
            align: 'right',
        });

    doc.roundedRect(summaryX, summaryStartY, summaryWidth, y - summaryStartY + 22, 4)
        .strokeColor(BORDER)
        .lineWidth(0.8)
        .stroke();

    // ==================== 5. FOOTER & LEGAL NOTE ====================
    const footerY = Math.max(y + 44, 750);
    doc.moveTo(PAGE_LEFT, footerY).lineTo(PAGE_RIGHT, footerY).strokeColor(GOLD).lineWidth(0.8).stroke();

    doc.fillColor(MUTED)
        .font('Helvetica')
        .fontSize(7.8)
        .text(
            'This is a computer-generated invoice and does not require a physical signature. All handcrafted resin artworks are inspected before insured dispatch.',
            PAGE_LEFT,
            footerY + 8,
            { width: CONTENT_WIDTH, align: 'center' }
        )
        .fillColor(GOLD)
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(`Thank you for collecting with ${storeName}.`, PAGE_LEFT, footerY + 26, {
            width: CONTENT_WIDTH,
            align: 'center',
        });

    doc.end();
};