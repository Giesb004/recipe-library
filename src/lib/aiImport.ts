import { MAX_BODY, MAX_PHOTOS, MAX_TEXT, readExtraction, type Extraction } from './aiRecipe';
import { UserFacingError } from './errors';
import { createId } from './ids';
import { recipePhoto } from './image';
import { parseIngredient } from './ingredientParser';
import { detectLanguage, emptyRecipe, type ParseResult } from './recipeParser';
import { convertTemperaturesInText } from './units';

export type AiSource = string | File[];

export function toDraft(data: Extraction): ParseResult {
  const recipe = emptyRecipe();
  recipe.title = data.title;
  recipe.servings = data.servings || null;
  recipe.prepTime = data.prepTime || null;
  recipe.cookTime = data.cookTime || null;
  recipe.totalTime = data.totalTime || null;
  recipe.notes = data.notes;
  recipe.language = detectLanguage([data.title, ...data.groups.flatMap((g) => g.ingredients), ...data.steps].join('\n'));
  if (data.groups.length) {
    recipe.ingredientGroups = data.groups.map((group) => ({
      id: createId(),
      name: group.name || null,
      ingredients: group.ingredients.map((line) => parseIngredient(line)),
    }));
  }
  recipe.steps = data.steps.map((line) => ({ id: createId(), text: convertTemperaturesInText(line).text }));
  const warnings = ['AI kan recepten verkeerd lezen. Vergelijk hoeveelheden, tijden en temperaturen met het origineel.'];
  if (!recipe.title) warnings.push('Vul een titel in.');
  if (!recipe.servings) warnings.push('Vul het aantal personen in om te kunnen omrekenen.');
  if (!data.groups.length) warnings.push('Er zijn geen ingrediënten gevonden.');
  if (!recipe.steps.length) warnings.push('Er zijn geen bereidingsstappen gevonden.');
  return { recipe, warnings };
}

export function inputProblem(source: AiSource) {
  if (typeof source === 'string') {
    if (!source.trim()) return 'Plak eerst het recept.';
    if (source.trim().length > MAX_TEXT) return 'Kort het recept in tot 16.000 tekens om AI te gebruiken.';
  } else if (!source.length || source.length > MAX_PHOTOS) {
    return 'Kies maximaal drie foto’s per keer.';
  }
  return null;
}

export async function recognizeRecipe(source: AiSource, key: string, signal: AbortSignal): Promise<ParseResult> {
  const problem = inputProblem(source);
  if (problem) throw new UserFacingError(problem);
  const photos: string[] = [];
  if (typeof source !== 'string') {
    for (const file of source) {
      signal.throwIfAborted();
      photos.push(await recipePhoto(file));
    }
  }
  const body = JSON.stringify(typeof source === 'string' ? { text: source.trim() } : { photos });
  if (new Blob([body]).size > MAX_BODY) throw new UserFacingError('Deze foto’s zijn te groot. Kies minder foto’s of snijd ze bij.');
  signal.throwIfAborted();
  const response = await fetch('https://recipe-library-ai.koengiesbers.workers.dev/api/recognize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', body, signal,
  });
  if (response.status === 401) throw new UserFacingError('Controleer je persoonlijke importcode en probeer het opnieuw.');
  if (response.status === 413) throw new UserFacingError('Kies minder foto’s of snijd ze bij.');
  if (response.status === 429) throw new UserFacingError('Te veel AI-imports. Wacht een minuut of importeer zonder AI.');
  if (response.status === 422) throw new UserFacingError('Geen leesbaar recept gevonden. Probeer een duidelijkere foto van het geschreven recept of plak de tekst.');
  if (!response.ok) throw new UserFacingError('AI is niet beschikbaar of het dagtegoed is op. Importeren zonder AI werkt nog wel.');
  return toDraft(readExtraction(await response.json()));
}
