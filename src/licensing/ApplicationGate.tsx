import React from "react";
import { useLicense } from "./LicenseContext";
import { ActivationScreen } from "./ui/ActivationScreen";
import { StartupSplashScreen } from "@/components/StartupSplashScreen";

export const ApplicationGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { licenseState, isLicensed } = useLicense();

  // 1. Startup verification phase
  if (licenseState === "BOOTING" || licenseState === "CHECKING_LICENSE") {
    return (
      <StartupSplashScreen
        statusMessage={
          licenseState === "BOOTING"
            ? "Initializing Novix Cloud runtime..."
            : "Verifying license with license server..."
        }
      />
    );
  }

  // 2. Authorized license state (Active or Valid Offline Grace) -> Launch existing ERP
  if (isLicensed) {
    return <>{children}</>;
  }

  // 3. Unlicensed or invalid -> Render activation screen
  return <ActivationScreen />;
};
