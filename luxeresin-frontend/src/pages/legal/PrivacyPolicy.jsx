import PolicyLayout from "./PolicyLayout";

const PrivacyPolicy = () => {
  return (
    <PolicyLayout
      title="Privacy Policy"
      subtitle="How LuxeResin Art collects, protects, and uses your personal information."
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">1. Information We Collect</h2>
        <p>
          When you browse or place an order on <span className="text-white font-semibold">LuxeResin Art</span> (luxeresinart.com), we collect essential details required to fulfill your order, including your full name, email address, mobile number, shipping address, PIN code, and transaction history. For bespoke custom art commissions, we also store reference images and customization notes uploaded by you.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">2. How We Use Your Information</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-gray-300">
          <li>To craft, pack, dispatch, and deliver your standard and custom resin art orders.</li>
          <li>To send order confirmations, payment receipts, and live order status updates via email and in-app notifications.</li>
          <li>To maintain your LuxeResin Pay closed-loop wallet ledger and prevent unauthorized account activity.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">3. Payment Security (Razorpay PCI-DSS Compliance)</h2>
        <p>
          All online payments (UPI, Credit/Debit Cards, and NetBanking) are processed securely through <span className="text-white font-semibold">Razorpay</span>. LuxeResin Art does not collect, process, or store your raw card numbers, CVV, netbanking credentials, or UPI PINs on our servers.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">4. Third-Party Infrastructure Partners</h2>
        <p>
          We never sell or rent your personal data. Necessary order details are shared strictly with trusted partners required for service delivery: Razorpay (payments), Cloudinary (media storage), transactional email providers, and courier logistics partners.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">5. Data Security &amp; Your Rights</h2>
        <p>
          Account passwords and wallet PINs are protected using cryptographic hashing, and all communication is encrypted via HTTPS. For data access, correction, or deletion requests, write to us at{" "}
          <a href="mailto:vimalkumarak478@gmail.com" className="text-[#D4AF37] underline">
            vimalkumarak478@gmail.com
          </a>
          .
        </p>
      </section>
    </PolicyLayout>
  );
};

export default PrivacyPolicy;