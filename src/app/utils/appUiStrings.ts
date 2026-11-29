// Interface texts the mobile app shows (buttons, navigation, the paywall and
// common screens). English is the source; other base languages are translated
// in the dashboard. These are seeded as UI strings alongside the backend's own
// push texts. English values here are starting defaults — refine the wording
// in the dashboard without touching this file.
export const APP_UI_STRINGS: {
  key: string;
  english: string;
  description: string;
  group: string;
}[] = [
  // Buttons
  { key: "button.continue", english: "Continue", description: "Primary continue button", group: "button" },
  { key: "button.next", english: "Next", description: "Advance to the next step", group: "button" },
  { key: "button.back", english: "Back", description: "Go to the previous step", group: "button" },
  { key: "button.cancel", english: "Cancel", description: "Dismiss without saving", group: "button" },
  { key: "button.save", english: "Save", description: "Save changes", group: "button" },
  { key: "button.retry", english: "Try again", description: "Retry after an error", group: "button" },
  { key: "button.start", english: "Start", description: "Start a lesson", group: "button" },
  { key: "button.checkAnswer", english: "Check", description: "Check the current answer", group: "button" },
  { key: "button.skip", english: "Skip", description: "Skip the current item", group: "button" },
  { key: "button.gotIt", english: "Got it", description: "Acknowledge a message", group: "button" },

  // Navigation / menus
  { key: "nav.home", english: "Home", description: "Home tab label", group: "menu" },
  { key: "nav.vocabulary", english: "Vocabulary", description: "Vocabulary tab label", group: "menu" },
  { key: "nav.profile", english: "Profile", description: "Profile tab label", group: "menu" },
  { key: "nav.settings", english: "Settings", description: "Settings menu label", group: "menu" },
  { key: "nav.subscription", english: "Subscription", description: "Subscription menu label", group: "menu" },

  // Paywall
  { key: "paywall.title", english: "Unlock every tower", description: "Paywall headline", group: "paywall" },
  { key: "paywall.subtitle", english: "Learn without limits with a subscription.", description: "Paywall subtitle", group: "paywall" },
  { key: "paywall.monthly", english: "Monthly", description: "Monthly plan label", group: "paywall" },
  { key: "paywall.yearly", english: "Yearly", description: "Yearly plan label", group: "paywall" },
  { key: "paywall.freeTrial", english: "Start free trial", description: "Free-trial call to action", group: "paywall" },
  { key: "paywall.subscribe", english: "Subscribe", description: "Subscribe call to action", group: "paywall" },
  { key: "paywall.restore", english: "Restore purchases", description: "Restore previous purchases", group: "paywall" },
  { key: "paywall.terms", english: "Terms of Service", description: "Link to the terms", group: "paywall" },
  { key: "paywall.privacy", english: "Privacy Policy", description: "Link to the privacy policy", group: "paywall" },

  // Settings
  { key: "settings.language", english: "Interface language", description: "Interface-language setting", group: "settings" },
  { key: "settings.notifications", english: "Notifications", description: "Notifications setting", group: "settings" },
  { key: "settings.changePassword", english: "Change password", description: "Change-password action", group: "settings" },
  { key: "settings.logout", english: "Log out", description: "Log-out action", group: "settings" },

  // Onboarding
  { key: "onboarding.chooseTarget", english: "Which language do you want to learn?", description: "Onboarding: pick the target language", group: "onboarding" },
  { key: "onboarding.chooseBase", english: "Which language do you speak?", description: "Onboarding: pick the base language", group: "onboarding" },
];
