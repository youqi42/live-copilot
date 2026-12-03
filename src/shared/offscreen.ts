// Reasons the shared offscreen document is created with. Reasons are fixed at creation, so every
// module adds its own here (captions will add 'USER_MEDIA').
export const OFFSCREEN_REASONS: chrome.offscreen.Reason[] = ['WORKERS' as chrome.offscreen.Reason];
export const OFFSCREEN_JUSTIFICATION = 'Runs on-device models (chat mood and intent tagging) for the LIVE dashboard.';
