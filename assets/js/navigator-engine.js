/**
 * Pure ESM engine for the PoE 2 Craft Navigator.
 * Zero DOM dependencies, zero external libraries.
 */

function round2(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function safeCost(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

function findStep(recipe, stepId) {
  if (!recipe || !Array.isArray(recipe.steps)) return null;
  return recipe.steps.find((step) => step.id === stepId) || null;
}

function computeTotalDiv(recipe, history) {
  const startStep = findStep(recipe, recipe?.startStepId);
  const baseStartCost = safeCost(startStep?.costDiv);
  const sumAdded = (Array.isArray(history) ? history : []).reduce(
    (acc, entry) => acc + safeCost(entry?.addedDiv),
    0
  );
  return round2(baseStartCost + sumAdded);
}

export function normalizeSearch(text) {
  return String(text ?? "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е");
}

export function filterRecipes(recipes, filters = {}) {
  if (!Array.isArray(recipes)) return [];

  const {
    category = "all",
    budgetTier = "all",
    status = "all",
    query = ""
  } = filters || {};

  const normQuery = normalizeSearch(query);

  return recipes.filter((recipe) => {
    if (!recipe) return false;

    if (category && category !== "all" && recipe.category !== category) {
      return false;
    }
    if (budgetTier && budgetTier !== "all" && recipe.budgetTier !== budgetTier) {
      return false;
    }
    if (status && status !== "all" && recipe.status !== status) {
      return false;
    }

    if (normQuery) {
      const haystack = normalizeSearch(
        [
          recipe.title,
          recipe.titleEn,
          recipe.summary,
          recipe.budgetLabel,
          Array.isArray(recipe.searchTags) ? recipe.searchTags.join(" ") : "",
          Array.isArray(recipe.sources) ? recipe.sources.join(" ") : ""
        ].join(" ")
      );
      if (!haystack.includes(normQuery)) {
        return false;
      }
    }

    return true;
  });
}

export function createWalkState(recipe) {
  const startStep = findStep(recipe, recipe?.startStepId);
  return {
    recipeId: recipe?.id ?? "",
    currentStepId: recipe?.startStepId ?? "",
    history: [],
    totalDiv: round2(safeCost(startStep?.costDiv))
  };
}

export function applyChoice(recipe, state, choiceIndex) {
  if (!recipe || !state || !Number.isInteger(choiceIndex) || choiceIndex < 0) {
    return state;
  }

  const currentStep = findStep(recipe, state.currentStepId);
  if (
    !currentStep ||
    currentStep.kind === "terminal" ||
    !Array.isArray(currentStep.choices) ||
    choiceIndex >= currentStep.choices.length
  ) {
    return state;
  }

  const choice = currentStep.choices[choiceIndex];
  if (!choice) return state;

  const nextStep = findStep(recipe, choice.nextStepId);
  if (!nextStep) return state;

  const addedDiv = round2(safeCost(choice.extraCostDiv) + safeCost(nextStep.costDiv));
  const nextHistory = [
    ...(Array.isArray(state.history) ? state.history : []),
    {
      stepId: currentStep.id,
      stepTitle: currentStep.title,
      choiceLabel: choice.label,
      choiceTone: choice.tone,
      addedDiv
    }
  ];

  return {
    recipeId: state.recipeId,
    currentStepId: nextStep.id,
    history: nextHistory,
    totalDiv: computeTotalDiv(recipe, nextHistory)
  };
}

export function stepBack(recipe, state) {
  if (!recipe || !state || !Array.isArray(state.history) || state.history.length === 0) {
    return state;
  }

  const lastEntry = state.history[state.history.length - 1];
  const nextHistory = state.history.slice(0, -1);

  return {
    recipeId: state.recipeId,
    currentStepId: lastEntry.stepId,
    history: nextHistory,
    totalDiv: computeTotalDiv(recipe, nextHistory)
  };
}

export function resolveDeepLink(recipes, searchString) {
  const params = new URLSearchParams(searchString ?? "");
  const rawId = params.get("recipe");
  const trimmedId = String(rawId ?? "").trim();

  if (!trimmedId) {
    return { recipe: null, notFoundId: null };
  }

  const found = Array.isArray(recipes)
    ? recipes.find((recipe) => recipe && recipe.id === trimmedId) || null
    : null;

  if (found) {
    return { recipe: found, notFoundId: null };
  }

  return { recipe: null, notFoundId: trimmedId };
}
