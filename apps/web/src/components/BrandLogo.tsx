import React from "react";

interface BrandLogoProps {
  variant?: "primary" | "compact";
  showTagline?: boolean;
  className?: string;
}

/**
 * Twiggy Genie brand mark.
 * Uses the official four-color palette (#064E36, #16A34A, #FF7900, #FFF4D9)
 * and genie-with-cloche concept. Drop-in replacement for owner-supplied raster
 * artwork once placed in public/.
 */
export function BrandLogo({
  variant = "primary",
  showTagline = false,
  className = "",
}: BrandLogoProps) {
  if (variant === "compact") {
    return (
      <div className={`inline-flex items-center gap-2 ${className}`}>
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FF7900]/40 bg-[#064E36] text-xs font-extrabold tracking-tight text-[#FFF4D9] shadow-xs"
          aria-label="Twiggy Genie"
        >
          TG
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-3 ${className}`}>
      {/* Friendly genie mascot presenting a food cloche */}
      <svg
        viewBox="0 0 64 64"
        className="h-11 w-11 shrink-0"
        role="img"
        aria-label="Twiggy Genie mascot presenting a food cloche"
      >
        <rect width="64" height="64" rx="16" fill="#064E36" />
        {/* Warm cream glow */}
        <circle cx="32" cy="34" r="22" fill="#FFF4D9" fillOpacity="0.14" />
        {/* Genie head & turban */}
        <path
          d="M20 24c0-7 5-12 12-12s12 5 12 12c-4-2-8-3-12-3s-8 1-12 3z"
          fill="#FF7900"
        />
        <circle cx="32" cy="14" r="2.5" fill="#FFF4D9" />
        <circle cx="32" cy="26" r="7" fill="#FFF4D9" />
        <circle cx="29.5" cy="25.5" r="1.1" fill="#064E36" />
        <circle cx="34.5" cy="25.5" r="1.1" fill="#064E36" />
        <path d="M29.5 28.5c1.5 1.4 3.5 1.4 5 0" stroke="#064E36" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        {/* Food cloche dome */}
        <path d="M18 44a14 14 0 0 1 28 0H18z" fill="#16A34A" />
        <circle cx="32" cy="29.5" r="2" fill="#FF7900" />
        {/* Cloche platter */}
        <rect x="14" y="44" width="36" height="4" rx="2" fill="#FFF4D9" />
        <path d="M22 52h20" stroke="#FF7900" strokeWidth="2.5" strokeLinecap="round" />
      </svg>

      <div className="leading-tight">
        <div className="flex items-baseline gap-1">
          <span className="text-lg font-extrabold tracking-tight text-[#064E36]">Twiggy</span>
          <span className="text-lg font-extrabold tracking-tight text-[#FF7900]">Genie</span>
        </div>
        {showTagline && (
          <p className="text-[11px] font-semibold tracking-wide text-[#064E36]/80">
            Good Food, with a Genie Touch!
          </p>
        )}
      </div>
    </div>
  );
}
