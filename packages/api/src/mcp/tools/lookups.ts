import type { Machine } from "../../services/MachineService/MachineService.ts";
import type { Product } from "../../services/ProductService/ProductService.ts";
import { type AgentScope, AgentToolError } from "./AgentTool.ts";

/** The `machine` param's description, shared so every tool says the same. */
export const MACHINE_DESCRIPTION =
  'Which machine: a name, tag code or id from list_machines. Add the location when names repeat, e.g. "Snack Machine at Prographics".';

/** A machine as the read tools name it: with its location, since names repeat. */
export interface ResolvedMachine extends Machine {
  locationName: string;
}

/** One candidate in an ambiguous lookup's `data.machines`. */
export interface MachineChoice {
  id: string;
  name: string;
  locationName: string;
  tagCode: string | null;
}

/**
 * Name to id, inside the tool. A model that had to call `find_machine` before
 * every read would spend half its turns on plumbing, and the id it carried
 * across would be the thing it got wrong.
 *
 * Exact id, tag code, or full name wins outright; then part of a name; then
 * every word starting a word of the name or location, for "Prographics snack"
 * when names repeat. Each pass only runs when the one before found nothing, and
 * anything ambiguous comes back as a question listing the candidates, never as
 * a guess.
 */
export const resolveMachine = async (
  scope: AgentScope,
  query: string,
): Promise<ResolvedMachine> => {
  const [machines, locationNames] = await Promise.all([
    scope.services.machineService.list(scope.orgId),
    buildLocationNames(scope),
  ]);
  const candidates: ResolvedMachine[] = machines.map((machine) => ({
    ...machine,
    locationName: nameOr(locationNames, machine.locationId, "unknown location"),
  }));
  const wanted = query.trim().toLowerCase();
  const wantedWords = wordsOf(wanted).filter((word) => !FILLER_WORDS.has(word));

  const isExact = (machine: ResolvedMachine) =>
    machine.id.toLowerCase() === wanted ||
    machine.name.toLowerCase() === wanted ||
    machine.tagCode?.toLowerCase() === wanted;
  const isPartOfName = (machine: ResolvedMachine) =>
    machine.name.toLowerCase().includes(wanted);
  const hasEveryWord = (machine: ResolvedMachine) => {
    const words = wordsOf(`${machine.name} ${machine.locationName}`.toLowerCase());
    return wantedWords.every((wantedWord) =>
      words.some((word) => word.startsWith(wantedWord)),
    );
  };
  const passes =
    wantedWords.length === 0
      ? [isExact, isPartOfName]
      : [isExact, isPartOfName, hasEveryWord];

  const matches =
    passes
      .map((isMatch) => candidates.filter(isMatch))
      .find((found) => found.length > 0) ?? [];
  const onlyMatch = matches[0];
  if (onlyMatch !== undefined && matches.length === 1) {
    return onlyMatch;
  }

  const shown = matches.length === 0 ? candidates : matches;
  const heading =
    matches.length === 0
      ? `No machine in ${scope.orgName} matches "${query}". The machines are:`
      : `"${query}" matches ${matches.length} machines:`;
  const lines = [
    heading,
    ...shown.map(choiceLineFor),
    "Pass the id, or name the location too.",
  ];
  throw new AgentToolError(lines.join("\n"), {
    machines: shown.map(choiceFor),
  });
};

/** Words a model adds around a name and location that no machine carries. */
const FILLER_WORDS = new Set(["at", "in", "on", "the"]);

const wordsOf = (text: string): string[] =>
  text.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);

const choiceLineFor = (machine: ResolvedMachine): string => {
  const tag = machine.tagCode === null ? "" : `, tag ${machine.tagCode}`;
  return `- ${machine.name} at ${machine.locationName}${tag} (id ${machine.id})`;
};

const choiceFor = (machine: ResolvedMachine): MachineChoice => ({
  id: machine.id,
  name: machine.name,
  locationName: machine.locationName,
  tagCode: machine.tagCode,
});

/** Product id to name, for the many reads that store ids and report names. */
export const buildProductNames = async (
  scope: AgentScope,
): Promise<Map<string, string>> => {
  const products = await scope.services.productService.list(scope.orgId);
  return new Map(products.map((product) => [product.id, product.name]));
};

export const buildLocationNames = async (
  scope: AgentScope,
): Promise<Map<string, string>> => {
  const locations = await scope.services.locationService.list(scope.orgId);
  return new Map(locations.map((location) => [location.id, location.name]));
};

/**
 * A missing name is reported as missing. Falling back to the raw id would read
 * as a product called "68f3a1b2c4d5e6f708192a3b".
 */
export const nameOr = (
  names: Map<string, string>,
  id: string,
  fallback = "unknown product",
): string => names.get(id) ?? fallback;

export const productOr = (
  products: Map<string, Product>,
  id: string,
): Product | null => products.get(id) ?? null;
