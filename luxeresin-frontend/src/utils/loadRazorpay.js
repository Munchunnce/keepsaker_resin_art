let razorpayLoadPromise = null;

export const loadRazorpayScript = () => {
    if (typeof window !== 'undefined' && window.Razorpay) {
        return Promise.resolve(true);
    }

    if (razorpayLoadPromise) {
        return razorpayLoadPromise;
    }

    razorpayLoadPromise = new Promise((resolve) => {
        const existingScript = document.querySelector(
            'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
        );

        if (existingScript) {
            existingScript.addEventListener('load', () => resolve(true));
            existingScript.addEventListener('error', () => {
                razorpayLoadPromise = null;
                resolve(false);
            });
            return;
        }

        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.async = true;
        script.onload = () => resolve(true);
        script.onerror = () => {
            razorpayLoadPromise = null;
            resolve(false);
        };
        document.body.appendChild(script);
    });

    return razorpayLoadPromise;
};