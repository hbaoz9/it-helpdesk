import BrandMark from '../../shared/layout/BrandMark';

interface LandingBrandLogoProps {
  compact?: boolean;
}

export default function LandingBrandLogo({
  compact = false,
}: LandingBrandLogoProps) {
  return (
    <span className={`sd-brand-wrap${compact ? ' is-compact' : ''}`}>
      <span className="sd-brand-icon-frame" aria-hidden="true">
        <BrandMark className="sd-brand-icon-img" />
      </span>
      <span className="sd-brand-text">
        <strong className="sd-brand-name">SmartDesk</strong>
        {!compact && (
          <small className="sd-brand-tagline">INTELLIGENT IT SUPPORT</small>
        )}
      </span>
    </span>
  );
}
