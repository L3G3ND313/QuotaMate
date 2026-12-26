interface BrandLogoProps {
  size?: 'small' | 'large';
}

export function BrandLogo({ size = 'small' }: BrandLogoProps) {
  return (
    <img
      className={`brand-logo ${size === 'large' ? 'brand-logo-large' : ''}`}
      src="./quotamate-symbol.svg"
      alt=""
      aria-hidden="true"
      draggable="false"
    />
  );
}
