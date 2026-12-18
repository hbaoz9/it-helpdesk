import smartDeskLogo from '../../assets/smartdesk-logo.png';

export default function BrandMark({ className, size = 40 }: { className?: string; size?: number }) {
  return (
    <img
      src={smartDeskLogo}
      alt=""
      width={size}
      height={size}
      decoding="async"
      className={className}
      style={{ objectFit: 'contain' }}
    />
  );
}
