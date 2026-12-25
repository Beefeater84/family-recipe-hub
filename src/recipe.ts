// Recipe format, version 1. The contract is doc/adr/0001-recipe-format.md.
export const SCHEMA_VERSION = 1;

export type FoundIn = 'description' | 'speech' | 'frame' | 'text' | 'image';

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack', 'dessert'] as const;
export type Meal = typeof MEALS[number];

export interface Ingredient {
  name: string;
  amount: number | null;
  unit: string | null;
  note: string | null;
  optional: boolean;
  quote?: string;
  found_in?: FoundIn;
}

export interface Recipe {
  id: string;
  language: string;
  title: string;
  servings: number | null;
  time_minutes: number | null;
  /** Missing or empty: not known. */
  meals?: Meal[];
  ingredients: Ingredient[];
  steps: string[];
}

export interface Extraction {
  schema_version: typeof SCHEMA_VERSION;
  source: { type: 'url' | 'text' | 'image'; value: string };
  status: 'ok' | 'no_recipe' | 'error';
  /** Set by the app, not by the extraction: whether the recipes are in the database. */
  saved?: boolean;
  recipes: Recipe[];
}
