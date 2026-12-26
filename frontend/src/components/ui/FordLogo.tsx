interface FordLogoProps {
  className?: string;
}

export function FordLogo({ className = 'w-12 h-5' }: FordLogoProps) {
  return (
    <svg
      viewBox="0 0 120 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Ford"
      role="img"
    >
      {/* Outer silver/white ring */}
      <ellipse cx="60" cy="24" rx="58" ry="22" fill="#232527" stroke="#ffffff" strokeWidth="2.5" />
      {/* Inner light-blue accent ring */}
      <ellipse cx="60" cy="24" rx="53" ry="17.5" fill="#232527" stroke="#232527" strokeWidth="1.25" />
      {/* Classic italic Ford wordmark */}
      <text
        x="60"
        y="30.5"
        textAnchor="middle"
        fill="#ffffff"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontStyle="italic"
        fontWeight="700"
        fontSize="21"
        letterSpacing="0.5"
      >
        Ford
      </text>
    </svg>
  );
}
