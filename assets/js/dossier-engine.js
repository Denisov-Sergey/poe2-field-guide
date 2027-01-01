/**
 * Pure ESM engine for PoE 2 Field Guide — Item Dossiers v2 & ID Cheatsheet.
 * Zero DOM dependencies so all filtering and deep-link logic is unit-tested in Node.
 */

export function normalizeSearch(text) {
  return String(text ?? "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е");
}

function tokenizeQuery(query) {
  const norm = normalizeSearch(query);
  if (!norm) return [];
  return norm.split(/\s+/).filter(Boolean);
}

function buildDossierHaystack(dossier) {
  const parts = [
    dossier.title,
    dossier.titleEn,
    dossier.summary
  ];

  if (Array.isArray(dossier.searchTags)) {
    for (const tag of dossier.searchTags) {
      parts.push(tag);
    }
  }

  if (Array.isArray(dossier.mods)) {
    for (const mod of dossier.mods) {
      if (mod && typeof mod === "object") {
        parts.push(mod.en, mod.ru);
      }
    }
  }

  if (Array.isArray(dossier.paths)) {
    for (const path of dossier.paths) {
      if (path && typeof path === "object") {
        parts.push(path.title);
      }
    }
  }

  return normalizeSearch(parts.filter(Boolean).join(" "));
}

export function filterDossiers(
  dossiers,
  { category = "all", budgetTier = "all", status = "all", query = "" } = {}
) {
  if (!Array.isArray(dossiers)) return [];

  const tokens = tokenizeQuery(query);

  return dossiers.filter((dossier) => {
    if (!dossier || typeof dossier !== "object") return false;
    if (category && category !== "all" && dossier.category !== category) {
      return false;
    }
    if (budgetTier && budgetTier !== "all" && dossier.budgetTier !== budgetTier) {
      return false;
    }
    if (status && status !== "all" && dossier.status !== status) {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = buildDossierHaystack(dossier);
      for (const token of tokens) {
        if (!haystack.includes(token)) return false;
      }
    }
    return true;
  });
}

export function filterMods(
  mods,
  { subTab = null, filterMode = "all", query = "" } = {}
) {
  if (!Array.isArray(mods)) return [];
  if (filterMode === "traps") return [];

  const tokens = tokenizeQuery(query);

  return mods.filter((mod) => {
    if (!mod || typeof mod !== "object") return false;

    if (subTab !== null && subTab !== undefined && subTab !== "") {
      if (mod.subTab !== null && mod.subTab !== undefined && mod.subTab !== subTab) {
        return false;
      }
    }

    switch (filterMode) {
      case "S":
        if (mod.tier !== "S") return false;
        break;
      case "A":
        if (mod.tier !== "A") return false;
        break;
      case "prefix":
        if (mod.slot !== "prefix") return false;
        break;
      case "suffix":
        if (mod.slot !== "suffix") return false;
        break;
      case "corrupted":
        if (mod.slot !== "corrupted") return false;
        break;
      case "all":
      default:
        break;
    }

    if (tokens.length > 0) {
      const haystack = normalizeSearch(`${mod.en ?? ""} ${mod.ru ?? ""} ${mod.who ?? ""}`);
      for (const token of tokens) {
        if (!haystack.includes(token)) return false;
      }
    }

    return true;
  });
}

export function resolveDossierLink(dossiers, searchString) {
  const params = new URLSearchParams(String(searchString ?? ""));
  const tabParam = params.get("tab");
  const requestedTab = tabParam === "cheatsheet" ? "cheatsheet" : "dossiers";

  const itemId = (params.get("item") ?? "").trim();
  const legacyId = (params.get("recipe") ?? "").trim();
  const targetId = itemId || legacyId;

  if (!targetId) {
    return { dossier: null, tab: requestedTab, notFoundId: null };
  }

  const list = Array.isArray(dossiers) ? dossiers : [];
  const found = list.find((d) => {
    if (!d || typeof d !== "object") return false;
    if (d.id === targetId) return true;
    if (Array.isArray(d.legacyIds) && d.legacyIds.includes(targetId)) return true;
    return false;
  });

  if (!found) {
    return { dossier: null, tab: "dossiers", notFoundId: targetId };
  }

  return { dossier: found, tab: "dossiers", notFoundId: null };
}
