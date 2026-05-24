export function PricingPage({
  priceUsd,
  onSubscribe,
  onBack,
  loading,
  stripeConfigured,
  devBypass,
}: {
  priceUsd: number;
  onSubscribe: () => void;
  onBack: () => void;
  loading: boolean;
  stripeConfigured: boolean;
  devBypass: boolean;
}) {
  return (
    <main className="landing">
      <h1>Pricing</h1>
      <p className="lead">
        One plan for payment teams monitoring Tempo settlement addresses.
      </p>

      <div className="pricing-card">
        <h2>Pro</h2>
        <div className="pricing">
          <span className="price">${priceUsd}</span>
          <span className="per">/ month</span>
        </div>
        <ul className="features">
          <li>Up to 25 watched deposit addresses</li>
          <li>Webhook + email alerts</li>
          <li>Token and amount filters</li>
          <li>30-day payment history</li>
          <li>Signed webhook payloads</li>
        </ul>
        <button
          type="button"
          className="primary"
          disabled={loading || (!stripeConfigured && !devBypass)}
          onClick={onSubscribe}
        >
          {loading ? "Redirecting…" : `Subscribe for $${priceUsd}/month`}
        </button>
      </div>

      <button type="button" className="text-btn" onClick={onBack}>
        ← Back
      </button>
    </main>
  );
}
