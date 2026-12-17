import logoLightImage from "@/assets/zerohassle-logo-light.png";
import logoDarkImage from "@/assets/zerohassle-logo-dark.png";
import { useTheme } from "next-themes";

interface ZeroHassleLogoProps {
  className?: string;
  size?: "small" | "medium" | "large" | "xlarge";
  /** Set to true for above-the-fold logo to prioritize LCP */
  priority?: boolean;
}

export const ZeroHassleLogo = ({ 
  className = "", 
  size = "medium",
  priority = false
}: ZeroHassleLogoProps) => {
  const { resolvedTheme } = useTheme();
  const dimensions = {
    small: { width: 140, height: 24 },
    medium: { width: 200, height: 34 },
    large: { width: 280, height: 48 },
    xlarge: { width: 360, height: 62 },
  };

  const { width, height } = dimensions[size];
  const logoImage = resolvedTheme === 'dark' ? logoDarkImage : logoLightImage;
  
  return (
    <img 
      src={logoImage} 
      alt="ZeroHassle" 
      width={width} 
      height={height}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding={priority ? "sync" : "async"}
      className={`transition-opacity duration-300 ease-in-out ${className}`}
      style={{ objectFit: 'contain' }}
    />
  );
};

// Icon-only version for favicon and small displays
export const ZeroHassleIcon = ({ className = "", size = 32 }: { className?: string; size?: number }) => {
  return (
    <svg 
      width={size} 
      height={size} 
      viewBox="0 0 60 60" 
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <linearGradient id="zhGradientIcon" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#1E3A8A"/>
          <stop offset="100%" stopColor="#22C55E"/>
        </linearGradient>
      </defs>
      {/* Head circle with gradient */}
      <circle cx="30" cy="28" r="20" fill="none" stroke="url(#zhGradientIcon)" strokeWidth="4"/>
      {/* Left headphone */}
      <path d="M8 25 Q4 28 6 36 Q8 44 14 44 L14 38 Q10 38 10 32 Q10 28 12 26" fill="#1E3A8A"/>
      {/* Right headphone */}
      <path d="M52 25 Q56 28 54 36 Q52 44 46 44 L46 38 Q50 38 50 32 Q50 28 48 26" fill="#22C55E"/>
      {/* Headband arc */}
      <path d="M12 24 Q30 4 48 24" stroke="url(#zhGradientIcon)" strokeWidth="4" fill="none" strokeLinecap="round"/>
      {/* Eyes */}
      <rect x="22" y="24" width="4" height="5" rx="1" fill="#1E3A8A"/>
      <rect x="34" y="24" width="4" height="5" rx="1" fill="#22C55E"/>
      {/* Smile */}
      <path d="M22 34 Q30 42 38 34" stroke="#64748B" strokeWidth="3" fill="none" strokeLinecap="round"/>
    </svg>
  );
};

// Small powered-by badge for free plan chat widgets
export const ZeroHasslePoweredBy = ({ className = "" }: { className?: string }) => {
  const { resolvedTheme } = useTheme();
  const logoImage = resolvedTheme === 'dark' ? logoDarkImage : logoLightImage;
  
  return (
    <a 
      href="https://your-domain.example" 
      target="_blank" 
      rel="noopener noreferrer"
      className={`flex items-center gap-2 text-sm text-gray-400 hover:text-gray-600 transition-colors ${className}`}
    >
      <span>Powered by</span>
      <img 
        src={logoImage} 
        alt="ZeroHassle" 
        width={480}
        height={80}
        className="transition-opacity duration-300 ease-in-out"
        style={{ objectFit: 'contain' }}
      />
    </a>
  );
};

// Email-compatible inline logo as base64 or hosted URL
export const getEmailLogoHtml = (height: number = 240) => {
  return `
    <div style="text-align: center; margin-bottom: 16px;">
      <img src="https://your-domain.example/images/zerohassle-logo-light.png" alt="ZeroHassle" style="height: ${height}px; width: auto;" />
    </div>
  `;
};
