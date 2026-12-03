import type { Machine } from "../../services/MachineService/MachineService.ts";
import type { Product } from "../../services/ProductService/ProductService.ts";
import { type AgentScope, AgentToolError } from "./AgentTool.ts";

/** The `machine` param's description, shared so every tool says the same. */
export const MACHINE_DESCRIPTION =
  'Which machine: a name, tag code or id from list_machines. Add the location when names repeat, e.g. "Snack Machine at Prographics".';

/**
 * Name to id, inside the tool. A model that had to call `find_machine` before
 * every read would spend half its turns on plumbing, and the id it carried
 * across would be the thing it got wrong.
 *
 * Exact id, tag code, or full name wins outright; then part of a name; then
 * every word found in the name or location, for "Prographics snack" when names
 * repeat. Each pass only runs when the one before found nothing, and anything
 * ambiguous comes back as a question listing the candidates, never as a guess.
 */
export const resolveMachine = async (
  scope: AgentScope,
  machine: string,
): Promise<Machine> => {
  const [machines, locationNames] = await Promise.all([
    scope.services.machineService.list(scope.orgId),
    buildLocationNames(scope),
  ]);
  const candidates = machines.map((each) => ({
    machine: each,
    locationName: locationNames.get(each.locationId) ?? "unknown location",
  }));
  const wanted = machine.trim().toLowerCase();
  const wantedWords = wordsOf(wanted).filter((word) => !FILLER_WORDS.has(word));

  const isExact = ({ machine: each }: MachineCandidate) =>
    each.id.toLowerCase() === wanted ||
    each.name.toLowerCase() === wanted ||
    each.tagCode?.toLowerCase() === wanted;
  const isPartOfName = ({ machine: each }: MachineCandidate) =>
    each.name.toLowerCase().includes(wanted);
  const hasEveryWord = ({ machine: each, locationName }: MachineCandidate) => {
    const words = wordsOf(`${each.name} ${locationName}`.toLowerCase());
    return (
      wantedWords.length > 0 &&
      wantedWords.every((wantedWord) =>
        words.some((word) => word.includes(wantedWord)),
      )
    );
  };

  const matches =
    [isExact, isPartOfName, hasEveryWord]
      .map((isMatch) => candidates.filter(isMatch))
      .find((found) => found.length > 0) ?? [];
  const onlyMatch = matches[0];
  if (onlyMatch !== undefined && matches.length === 1) {
    return onlyMatch.machine;
  }

  const shown = matches.length === 0 ? candidates : matches;
  const question =
    matches.length === 0
      ? `No machine in ${scope.orgName} matches "${machine}". The machines are:`
      : `"${machine}" matches ${matches.length} machines:`;
  throw new AgentToolError(
    [question, ...shown.map(describeForChoice), "Pass the id, or name the location too."].join("\n"),
    { machines: shown.map(summarizeForChoice) },
  );
};

interface MachineCandidate {
  machine: Machine;
  locationName: string;
}

/** Words a model adds around a name and location that no machine carries. */
const FILLER_WORDS = new Set(["at", "in", "on", "the"]);

const wordsOf = (text: string): string[] =>
  text.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);

const describeForChoice = ({ machine, locationName }: MachineCandidate): string => {
  const tag = machine.tagCode === null ? "" : `, tag ${machine.tagCode}`;
  return `- ${machine.name} at ${locationName}${tag} (id ${machine.id})`;
};

const summarizeForChoice = ({
  machine,
  locationName,
}: MachineCandidate): {
  id: string;
  name: string;
  locationName: string;
  tagCode: string | null;
} => ({
  id: machine.id,
  name: machine.name,
  locationName,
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
