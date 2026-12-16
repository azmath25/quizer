// Pure helpers keep draft edits independent of the original TeX upload flow.
export function changedQuizSlots(slots, savedItems, order) {
  const saved = new Map(savedItems.map((item) => [item.itemId, item]));
  const included = new Set(order);
  return slots.filter((item) => {
    if (!included.has(item.itemId)) return false;
    const old = saved.get(item.itemId);
    return !old || item.itemId.startsWith("new_") ||
      item.points !== old.points ||
      item.problemId !== old.problemId ||
      item.problemRevisionId !== old.problemRevisionId;
  });
}

export function buildFinalQuizSaveRequest({ quizId, expectedDraftVersion, current, draft, order, currentOrder }) {
  const patch = {};
  for (const key of ["title", "description", "subject", "difficulty"])
    if (current[key] !== draft[key]) patch[key] = current[key];
  const settings = {};
  for (const [key, value] of Object.entries(current.settings))
    if (value !== draft.settings[key]) settings[key] = value;
  if (Object.keys(settings).length) patch.settings = settings;
  const changedOrder = order.length !== currentOrder.length ||
    order.some((itemId, i) => itemId !== currentOrder[i]);
  if (!Object.keys(patch).length && !changedOrder) return null;
  return {
    quizId,
    expectedDraftVersion,
    ...(Object.keys(patch).length ? { patch } : {}),
    ...(changedOrder ? { itemOrder: order } : {}),
  };
}

/**
 * Only called AFTER an acknowledged saveQuizDraft slot batch.
 * Advancing the baseline prevents subsequent retries from resending writes
 * that succeeded before a partial failure. IDs must be mapped to server IDs.
 */
export function rememberSavedQuizSlots(savedItems, committedSlots) {
  const byId = new Map(savedItems.map((item) => [item.itemId, item]));
  for (const slot of committedSlots) {
    const snapshot = {
      itemId: slot.itemId,
      problemId: slot.problemId,
      problemRevisionId: slot.problemRevisionId,
      points: slot.points,
    };
    const previous = byId.get(slot.itemId);
    if (previous) Object.assign(previous, snapshot);
    else {
      savedItems.push(snapshot);
      byId.set(slot.itemId, snapshot);
    }
  }
  return savedItems;
}

// A version alone cannot distinguish a remote-only change from a local edit.
// Record the server baseline and reconcile fields separately from quiz structure.
export function slotSignature(order, slots) {
  const byId = new Map(slots.map(s => [s.itemId, s]));
  return JSON.stringify(order.map(id => {
    const s = byId.get(id);
    return [id, s?.problemId, s?.problemRevisionId, s?.points];
  }));
}

export function restoreQuizChanges(saved, current) {
  const base = saved?.base;
  if (!base?.fields || !Number.isSafeInteger(base.version) ||
      base.version > current.version || typeof base.structure !== "string" ||
      !saved.fields || !Array.isArray(saved.order) || !Array.isArray(saved.slots) ||
      !Array.isArray(saved.removed))
    throw Error("This local draft has no compatible version. Review the saved copy before discarding it.");
  const fields = {};
  for (const [key, remote] of Object.entries(current.fields)) {
    const local = saved.fields[key], before = base.fields[key];
    if (local === before || local === remote) continue;
    if (remote !== before || typeof local !== typeof remote)
      throw Error("Conflicting edit to " + key + ". The latest version is still open. Review your local copy.");
    fields[key] = local;
  }
  const local = slotSignature(saved.order, saved.slots);
  const useLocal = local !== base.structure && local !== current.structure;
  if (useLocal && current.structure !== base.structure)
    throw Error("Questions changed in both versions. Review the local copy before applying changes.");
  return { fields, useLocal };
}
