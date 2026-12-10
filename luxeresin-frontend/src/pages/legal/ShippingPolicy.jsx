import PolicyLayout from "./PolicyLayout";

const ShippingPolicy = () => {
  return (
    <PolicyLayout
      title="Shipping & Delivery Policy"
      subtitle="Crafting timelines, dispatch schedules, and nationwide courier delivery."
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">1. Crafting &amp; Dispatch Timelines</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <span className="text-white font-semibold">Standard Ready-to-Ship Orders:</span> Packed and dispatched within <span className="text-white font-semibold">2–4 business days</span> of order confirmation.
          </li>
          <li>
            <span className="text-white font-semibold">Bespoke Custom Art Commissions:</span> Multi-layer pouring, curing, sanding, and gloss finishing require <span className="text-white font-semibold">7–14 business days</span> before dispatch.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">2. Estimated Transit Time Across India</h2>
        <p>
          We ship pan-India via trusted courier partners. Once dispatched, standard delivery typically takes <span className="text-white font-semibold">4–8 business days</span> depending on your city and PIN code. Remote locations may require 1–2 additional transit days.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">3. Shipping Charges &amp; Protective Packaging</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <span className="text-white font-semibold">Standard Orders of ₹5,000 &amp; Above:</span>{" "}
            <span className="text-[#FCF6BA] font-semibold">Complimentary insured shipping</span> across India (calculated on the order value after applicable coupon discounts).
          </li>
          <li>
            <span className="text-white font-semibold">Standard Orders Below ₹5,000:</span> A flat{" "}
            <span className="text-white font-semibold">₹250 insured shipping fee</span> applies.
          </li>
          <li>
            <span className="text-white font-semibold">Bespoke &amp; Oversized Artworks:</span> Shipping charges (if applicable based on weight and dimensions) are specified clearly in your custom quotation prior to payment.
          </li>
        </ul>
        <p className="pt-1">
          Final applicable shipping charges are always displayed transparently at checkout before you complete payment. Every resin artwork is secured in multi-layer bubble cushioning and rigid outer boxes for safe transit.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">4. Real-Time Order Tracking</h2>
        <p>
          Live order milestones (Confirmed, In Making, Shipped, Delivered) can be tracked anytime inside your <span className="text-white font-semibold">My Orders</span> dashboard and via email alerts.
        </p>
      </section>
    </PolicyLayout>
  );
};

export default ShippingPolicy;