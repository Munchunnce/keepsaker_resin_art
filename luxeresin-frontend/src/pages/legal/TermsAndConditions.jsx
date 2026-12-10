import PolicyLayout from "./PolicyLayout";

const TermsAndConditions = () => {
  return (
    <PolicyLayout
      title="Terms & Conditions"
      subtitle="Governing rules for purchases, custom commissions, and LuxeResin Pay."
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">1. General &amp; Business Ownership</h2>
        <p>
          Welcome to <span className="text-white font-semibold">LuxeResin Art</span> (luxeresinart.com), operated by <span className="text-white font-semibold">Vimal Kumar Chaudhary</span>, based in Srimatpur Panchayat, Munger District, Bihar, India. By accessing this website or placing an order, you agree to these Terms &amp; Conditions.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">2. Handcrafted Artisanal Nature</h2>
        <p>
          Every resin decor piece on LuxeResin Art is individually hand-poured and cured. Subtle variations in colour swirls, metallic veining, and surface finish are natural hallmarks of authentic handmade resin art and do not constitute product defects.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">3. Bespoke Custom Commissions</h2>
        <p>
          Custom art requests are reviewed by our studio before a final quotation is issued. Crafting begins only after you approve the quoted amount and complete online payment.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">4. Pricing, Payments &amp; LuxeResin Pay Wallet</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>All prices are listed in Indian Rupees (INR / ₹). Online payments are processed via Razorpay; Cash on Delivery (COD) is available on eligible standard orders.</li>
          <li>
            <span className="text-white font-semibold">LuxeResin Pay Wallet:</span> LuxeResin Pay is a closed-loop store wallet valid exclusively for purchases on LuxeResin Art. Wallet funds are non-transferable and cannot be withdrawn to external bank accounts or cash.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">5. Governing Law &amp; Jurisdiction</h2>
        <p>
          These terms are governed by the laws of India, with exclusive jurisdiction vested in the competent courts of Munger, Bihar, India.
        </p>
      </section>
    </PolicyLayout>
  );
};

export default TermsAndConditions;