import PolicyLayout from "./PolicyLayout";

const ContactUs = () => {
  return (
    <PolicyLayout
      title="Contact Us"
      subtitle="Reach out for order support, bespoke art consultations, or compliance queries."
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-5 rounded-sm bg-[#121212] border border-white/10 space-y-3">
          <h2 className="text-xs font-black uppercase tracking-[0.2em] text-[#D4AF37]">
            Registered Business Details
          </h2>
          <p className="text-white font-semibold text-base">LuxeResin Art</p>
          <p>
            <span className="text-gray-400">Proprietor:</span> Vimal Kumar Chaudhary
          </p>
          <p>
            <span className="text-gray-400">Studio &amp; Operating Address:</span>
            <br />
            Srimatpur Panchayat, Munger District,
            <br />
            Bihar - 811201, India
          </p>
        </div>

        <div className="p-5 rounded-sm bg-[#121212] border border-white/10 space-y-3">
          <h2 className="text-xs font-black uppercase tracking-[0.2em] text-[#D4AF37]">
            Customer Support Desk
          </h2>
          <p>
            <span className="text-gray-400">Support Email:</span>{" "}
            <a href="mailto:vimalkumarak479@gmail.com" className="text-[#FCF6BA] underline">
              vimalkumarak479@gmail.com
            </a>
          </p>
          <p>
            <span className="text-gray-400">Phone / WhatsApp:</span>{" "}
            <a href="tel:+919800000000" className="text-white font-semibold">
              +91 98000 00000
            </a>
          </p>
          <p>
            <span className="text-gray-400">Support Hours:</span>
            <br />
            Monday – Saturday, 10:00 AM – 6:00 PM IST
          </p>
          <p className="text-xs text-gray-500 pt-1">
            We respond to all email and order queries within 24 business hours.
          </p>
        </div>
      </div>
    </PolicyLayout>
  );
};

export default ContactUs;