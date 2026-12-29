import type { Recipe } from '../types';

export type DishKind =
  | 'soup' | 'pizza' | 'salad' | 'burger' | 'sandwich' | 'pancake' | 'cake' | 'cookie' | 'bread' | 'dessert'
  | 'drink' | 'pasta' | 'curry' | 'oven' | 'fish' | 'shrimp' | 'chicken' | 'meat' | 'egg' | 'vegetable' | 'other';

// Order matters: the kind of dish says more than its ingredients ("kippensoep" is a soup).
// Dutch compounds glue words together, so most patterns match inside a word.
const RULES: [DishKind, RegExp][] = [
  ['soup', /soep|bouillon|\bsoup|\bramen\b|bisque|chowder/],
  ['pizza', /pizza|flammkuchen|plaattaart/],
  ['burger', /burger/],
  ['pancake', /pannenkoek|pancake|poffertje|wafel|waffle|crepe/],
  ['salad', /salade|\bsalad|slaatje|coleslaw/],
  ['sandwich', /sandwich|tosti|\bwraps?\b|broodje|taco|burrito|quesadilla/],
  ['pasta', /pasta|spaghetti|macaroni|lasagne|lasagna|penne|tagliatelle|gnocchi|noodle|noedel|mie\b|ravioli|risotto/],
  ['cookie', /koekje|cookie|brownie|biscuit/],
  ['bread', /bananenbrood|banana bread|\bbread|brood|focaccia|croissant|scone/],
  ['cake', /taart|cake|cupcake|muffin|cheesecake|\bpie\b/],
  ['dessert', /dessert|toetje|nagerecht|\bijs\b|ice cream|mousse|pudding|tiramisu|\bvla\b|panna cotta/],
  ['drink', /smoothie|cocktail|limonade|milkshake|\bdrank|\bdrink|\bthee\b|koffie/],
  ['curry', /curry|stoof|stew|chili|stamppot|hutspot|goulash|\bdahl?\b|tajine|rendang/],
  ['oven', /ovenschotel|ovengerecht|casserole|gratin|traybake|quiche/],
  ['shrimp', /garna|gamba|shrimp|prawn/],
  ['fish', /\bvis|zalm|tonijn|kabeljauw|forel|salmon|\btuna|\bcod\b|\bfish/],
  ['chicken', /\bkip|kalkoen|chicken|turkey/],
  ['meat', /gehakt|biefstuk|rund|varken|spek|\bham\b|worst|vlees|beef|pork|steak|meatball/],
  ['egg', /\bei(eren)?\b|omelet|frittata|shakshuka|\beggs?\b/],
  ['vegetable', /groente|aubergine|courgette|bloemkool|broccoli|spinazie|wortel|paprika|vegetable|vegetarisch|vegan/],
];

/** Guesses what kind of dish this is from its title, then from its categories and tags. */
export function dishKind(recipe: Pick<Recipe, 'title' | 'categories' | 'tags'>): DishKind {
  for (const source of [recipe.title, [...recipe.categories, ...recipe.tags].join(' ')]) {
    const text = source.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    const rule = RULES.find(([, pattern]) => pattern.test(text));
    if (rule) return rule[0];
  }
  return 'other';
}
