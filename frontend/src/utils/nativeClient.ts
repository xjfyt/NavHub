// Presentation hint only. A UA token never grants access to an API or to native features.
export function isNavHubClient(
  userAgent = globalThis.navigator?.userAgent ?? "",
) {
  return /(?:^|\s)NavHubClient\/\d+(?:\.\d+)*(?:\s|$)/.test(userAgent);
}

// A browser preference may be synced from a different device. Leave it intact
// and let the app route a separate window without replacing the workspace.
export function opensInPlace(preference?: string, client = isNavHubClient()) {
  return !client && preference === "current";
}

// Older clients still delegate SSO to a separate browser session.
export function supportsWebSso(
  userAgent = globalThis.navigator?.userAgent ?? "",
) {
  return (
    isNavHubClient(userAgent) &&
    /(?:^|\s)NavHubWebSSO\/1(?:\s|$)/.test(userAgent)
  );
}
