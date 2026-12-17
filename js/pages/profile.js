import { api } from "../services/api.js";
import { mountStarred } from "../components/starred.js";
import {
  resendVerification,
  reloadAccount,
  logout,
  refreshSession
} from "../firebase-client.js";
import { applyAppearance, getPreferredTheme } from "../components/shell.js";
import {
  bindForm,
  action,
  message,
  points,
} from "../components/ui.js";
export async function mount(root, session) {
  let profile = session.profile;
  bindForm(root.querySelector("#profile-form"), async (data) => {
    profile = await api("updateProfile", {
      displayName: data.get("displayName"),
      expectedVersion: profile.version,
    });
    root.querySelector("#profile-display-name").textContent = profile.displayName;
    root.querySelector(".profile-summary .avatar").textContent = profile.displayName.slice(0,1).toUpperCase();
    await refreshSession();
    message(root.querySelector("#profile-form"), "Name saved.", "success");
  });
  bindForm(root.querySelector("#appearance-form"), async (data) => {
    const preferences = {
      theme: getPreferredTheme(profile.preferences),
      textScale: Number(data.get("textScale")),
    };
    profile = await api("updateProfile", {
      preferences,
      expectedVersion: profile.version,
    });
    applyAppearance(preferences);
    message(
      root.querySelector("#appearance-form"),
      "Appearance saved.",
      "success",
    );
  });
  mountStarred(root.querySelector("#profile-stars"));
  action(root, "#verify", async () => {
    await resendVerification();
    message(root, "Verification email sent.", "success");
  });
  action(root, "#reload-account", async () => {
    await reloadAccount();
    location.reload();
  });
  action(root, "#logout", logout);
  action(root, "#replay-tour", async () => {
    const { startTour } = await import("../components/tour.js?v=13");
    startTour(session, { force: true });
  });
  action(root, "#copy-uid", async () => {
    await navigator.clipboard.writeText(profile.uid);
    message(root, "Account ID copied.", "success");
  });
  if (session.capabilities.teach) {
    const node = root.querySelector("#usage");
    try {
      const usage = await api("getUploadUsage");
      node.textContent = `${points(usage.finalizedBytes / 1048576)} MB used of ${points(usage.limitBytes / 1048576)} MB. Images are stored separately from quizzes.`;
    } catch { node.textContent = "Storage usage is temporarily unavailable. Your profile remains usable."; }
  }
}
