export interface SettingsSection {
  id: string;
  label: string;
}

/** The parts of the Settings page this person can see, in page order, for the "Jump to" links. Mirrors what the page shows. */
export function settingsSections(show: { profile: boolean; einvoice: boolean; gateway: boolean; digest: boolean; activity: boolean; dataExport: boolean }): SettingsSection[] {
  const all: [boolean, SettingsSection][] = [
    [show.profile, { id: "business", label: "Business" }],
    [show.profile, { id: "signature", label: "Signature" }],
    [show.profile, { id: "defaults", label: "Defaults" }],
    [show.profile, { id: "numbering", label: "Numbering" }],
    [show.einvoice, { id: "einvoice", label: "E-invoicing" }],
    [show.gateway, { id: "payments", label: "Payments" }],
    [show.digest, { id: "daily-email", label: "Daily email" }],
    [true, { id: "team", label: "Team" }],
    [true, { id: "install", label: "Install" }],
    [show.activity, { id: "activity", label: "Activity" }],
    [show.dataExport, { id: "your-data", label: "Your data" }],
  ];
  return all.filter(([on]) => on).map(([, s]) => s);
}
