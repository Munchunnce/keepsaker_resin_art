import PolicyLayout from "./PolicyLayout";

const RefundPolicy = () => {
  return (
    <PolicyLayout
      title="Refund & Cancellation Policy"
      subtitle="Clear guidelines for order cancellations, transit damage claims, and wallet refunds."
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">1. Standard (Ready-to-Ship) Order Cancellation</h2>
        <p>
          You may cancel a standard order before it is dispatched (typically within 12–24 hours of order placement, while the status is Confirmed or Paid). Once an order moves to Shipped status, cancellation is no longer possible.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">2. Damaged, Defective, or Incorrect Delivery</h2>
        <p>
          Each piece undergoes multi-point quality inspection before dispatch. If you receive a damaged or wrong item, please email{" "}
          <a href="mailto:vimalkumarak479@gmail.com" className="text-[#D4AF37] underline">
            vimalkumarak479@gmail.com
          </a>{" "}
          within <span className="text-white font-semibold">48 hours of delivery</span> along with clear photos and a continuous unboxing video showing the intact shipping label and outer packaging. Verified claims qualify for a free replacement or refund.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">3. Bespoke / Custom Art Commissions</h2>
        <p>
          Because bespoke resin artworks are crafted specifically to your chosen dimensions, theme, and reference photo, <span className="text-white font-semibold">custom orders cannot be cancelled or refunded</span> once payment is completed and crafting begins. Verified transit damage is covered under free repair or replacement when reported within 48 hours with an unboxing video.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[#FCF6BA]">4. Refund Mode &amp; Settlement Timelines</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <span className="text-white font-semibold">LuxeResin Pay Wallet:</span> Approved cancellations and wallet-eligible refunds are credited immediately to your LuxeResin Pay balance.
          </li>
          <li>
            <span className="text-white font-semibold">Original Payment Source (Razorpay):</span> Where applicable, refunds to your bank account, UPI ID, or card are initiated within 48 hours of approval and typically reflect within <span className="text-white font-semibold">5–7 business days</span>.
          </li>
        </ul>
      </section>
    </PolicyLayout>
  );
};

export default RefundPolicy;