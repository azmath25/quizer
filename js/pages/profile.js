import { api } from "../services/api.js";
import { mountStarred } from "../components/starred.js";
import {
  resendVerification,
  reloadAccount,
  logout,
  refreshSession,
} from "../firebase-client.js";
import { applyAppearance, getPreferredTheme } from "../components/shell.js";
import { bindForm, action, message } from "../components/ui.js";

function storageSize(bytes) {
  const mb = bytes / 1048576;
  const value = mb < 1024 ? mb : mb / 1024;
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + (mb < 1024 ? " MB" : " GB");
}

export async function mount(root, session) {
  let profile = session.profile;
  const nameForm = root.querySelector("#profile-form");
  const name = nameForm.elements.displayName;
  const edit = root.querySelector("#edit-name");
  const sizeForm = root.querySelector("#appearance-form");
  const sizeButton = sizeForm.querySelector("button");
  const sizeStatus = sizeForm.querySelector("[data-message]");
  const preview = sizeForm.querySelector(".appearance-preview p");
  const selectedSize = () => Number(sizeForm.elements.textScale.value);
  const savedSize = () => profile.preferences?.textScale ?? 1;
  const hint = sizeStatus.textContent;

  function editName(open) {
    nameForm.hidden = !open;
    edit.setAttribute("aria-expanded", String(open));
    name.value = profile.displayName;
    message(nameForm, "", "success");
    if (open) {
      name.focus();
      name.select();
    } else edit.focus();
  }
  edit.addEventListener("click", () => editName(nameForm.hidden));
  nameForm.querySelector("#cancel-name").addEventListener("click", () => editName(false));
  nameForm.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !edit.disabled) editName(false);
  });
  sizeForm.addEventListener("change", () => {
    preview.style.fontSize = 16 * selectedSize() + "px";
    sizeStatus.textContent = hint;
    sizeButton.disabled = selectedSize() === savedSize();
  });

  // Both forms share a profile version. Keep them in sync while a write is pending.
  async function save(changes) {
    const controls = root.querySelectorAll("#edit-name, #profile-form :is(button,input), #appearance-form :is(button,input)");
    controls.forEach((node) => { node.disabled = true; });
    try {
      profile = await api("updateProfile", { ...changes, expectedVersion: profile.version });
      await refreshSession();
    } finally {
      controls.forEach((node) => { node.disabled = false; });
      sizeButton.disabled = selectedSize() === savedSize();
    }
  }
  bindForm(nameForm, async (data) => {
    const displayName = data.get("displayName").trim();
    if (displayName !== profile.displayName) {
      await save({ displayName });
      root.querySelector("#profile-display-name").textContent = profile.displayName;
      root.querySelector(".profile-summary .avatar").textContent = profile.displayName.slice(0, 1).toUpperCase();
      message(root, "Name saved.", "success");
    }
    editName(false);
  });
  bindForm(sizeForm, async () => {
    if (sizeButton.disabled) return;
    const preferences = {
      theme: getPreferredTheme(profile.preferences),
      textScale: selectedSize(),
    };
    await save({ preferences });
    applyAppearance(profile.preferences);
    sizeStatus.textContent = "Text size saved.";
  });

  mountStarred(root.querySelector("#profile-stars"), {
    count: root.querySelector("#star-count"),
    limit: 4,
  });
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
  if (location.hash === "#appearance") {
    root.querySelector("#appearance").scrollIntoView({ block: "center" });
  }
  if (session.capabilities.teach) {
    const node = root.querySelector("#usage");
    const meter = root.querySelector("#usage-meter");
    try {
      const { finalizedBytes, limitBytes } = await api("getUploadUsage");
      node.textContent = `${storageSize(finalizedBytes)} of ${storageSize(limitBytes)} used`;
      if (limitBytes > 0) {
        meter.max = limitBytes;
        meter.value = finalizedBytes;
        meter.hidden = false;
      }
    } catch {
      node.textContent = "Storage usage is temporarily unavailable.";
    }
  }
}
