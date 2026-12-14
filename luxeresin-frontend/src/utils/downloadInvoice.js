import axiosInstance from '../services/axiosInstance';

const extractFilename = (contentDisposition, fallbackName) => {
    if (!contentDisposition) return fallbackName;
    const match = contentDisposition.match(/filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i);
    if (!match?.[1]) return fallbackName;

    try {
        const clean = decodeURIComponent(match[1]).replace(/[^A-Za-z0-9._-]/g, '');
        return clean.toLowerCase().endsWith('.pdf') ? clean : fallbackName;
    } catch {
        return fallbackName;
    }
};

const parseBlobErrorMessage = async (error) => {
    const blobData = error?.response?.data;
    if (blobData instanceof Blob) {
        try {
            const text = await blobData.text();
            const parsed = JSON.parse(text);
            if (parsed?.message) return parsed.message;
        } catch {
            // Non-JSON blob error, fallback below
        }
    }
    return (
        error?.response?.data?.message ||
        error?.message ||
        'Failed to download invoice PDF.'
    );
};

// Matches backend compliance guard (no invoice on Cancelled or Unpaid Online orders)
export const canDownloadOrderInvoice = (order) => {
    if (!order?._id) return false;
    if (['CANCELLED', 'RTO'].includes(order.orderStatus)) return false;
    if (order.paymentStatus === 'FAILED') return false;
    if (order.paymentMethod === 'ONLINE' && order.paymentStatus !== 'COMPLETED') {
        return false;
    }
    return true;
};

export const downloadOrderInvoicePdf = async (order) => {
    if (!order?._id) {
        throw new Error('Invalid order reference.');
    }

    try {
        const response = await axiosInstance.get(`/order/${order._id}/invoice`, {
            responseType: 'blob',
            headers: { Accept: 'application/pdf' },
        });

        const contentType = String(response.headers?.['content-type'] || '').toLowerCase();
        if (!contentType.includes('application/pdf')) {
            const text = await response.data.text();
            try {
                const parsed = JSON.parse(text);
                throw new Error(parsed?.message || 'Unable to generate invoice PDF.');
            } catch (parseErr) {
                if (parseErr instanceof SyntaxError) {
                    throw new Error('Unexpected response received while downloading invoice.', {
                        cause: parseErr,
                    });
                }
                throw parseErr;
            }
        }

        const shortId = String(order._id).slice(-8).toUpperCase();
        const safeInv = order.invoiceNumber
            ? String(order.invoiceNumber).replace(/[^A-Za-z0-9_-]/g, '')
            : `ORD-${shortId}`;
        const fallbackName = `LuxeResin-Invoice-${safeInv}.pdf`;

        const fileName = extractFilename(
            response.headers?.['content-disposition'],
            fallbackName
        );

        const pdfBlob = new Blob([response.data], { type: 'application/pdf' });
        const blobUrl = window.URL.createObjectURL(pdfBlob);

        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();

        window.setTimeout(() => {
            window.URL.revokeObjectURL(blobUrl);
        }, 1500);

        return fileName;
    } catch (error) {
        const message = await parseBlobErrorMessage(error);
        throw new Error(message, { cause: error });
    }
};