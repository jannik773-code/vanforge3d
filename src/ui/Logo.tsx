import { Box } from "lucide-react";
import { tr } from "../core/i18n";

/** Brand slogan; stays English in every UI language. */
export const BRAND_SLOGAN = "Plan it. Build it. Live it.";

/** Word mark: cube outline + "VAN" in the text color + "FORGE" in the brand orange. */
export function Logo({ size = 15, title }: { size?: number; title?: string }) {
  return (
    <span className="logo" style={{ fontSize: size }} title={title} aria-label="VanForge" role="img">
      <Box className="logo-cube" size={Math.round(size * 1.25)} strokeWidth={2} aria-hidden />
      <span className="logo-word" aria-hidden>
        VAN<span className="logo-forge">FORGE</span>
      </span>
    </span>
  );
}

/** App icon in small places (phone toolbar): orange cube on the dark brand square. */
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} role="img" aria-label="VanForge">
      <Box size={Math.round(size * 0.62)} strokeWidth={2.2} aria-hidden />
    </span>
  );
}

/** Large lockup for the about dialog: word mark, slogan, claim. */
export function LogoHero() {
  return (
    <div className="logo-hero">
      <Logo size={26} />
      <div className="logo-slogan">{BRAND_SLOGAN}</div>
      <div className="logo-claim">{tr("Dein kostenloser 3D-Camperplaner.")}</div>
    </div>
  );
}
