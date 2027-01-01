import type { ApiMachine, ApiMachineTemplate } from "../../apiTypes.ts";
import { localDateTimeToIso, toLocalDateTimeInput } from "../../utils/localDateTime.ts";
import { nullIfBlank } from "../../utils/text.ts";
import type { CardReader, ReaderProvider } from "./cardReader.ts";
import type { MachineKind } from "./machineKind.ts";
import {
  emptySlotsValue,
  type SlotsValue,
  shelvesToSlotsValue,
  slotsValueToShelves,
} from "./slotGrid.ts";

/**
 * The machine form's draft and how it becomes what the API takes. Pure, so
 * the rules are tested without a browser.
 */

/** Strings because they back inputs; trimmed only on save. */
export interface MachineDraft {
  locationId: string;
  name: string;
  kind: MachineKind;
  make: string;
  model: string;
  serial: string;
  tagCode: string;
  /** Layout lineage. Carried through edits so saving doesn't erase it. */
  templateId: string | null;
  slots: SlotsValue;
  shouldSaveAsTemplate: boolean;
  newTemplateName: string;
  /** "" is no card reader. */
  readerProvider: ReaderProvider | "";
  readerDeviceId: string;
  /** A `datetime-local` value: when the reader went on this machine. */
  readerLinkedAt: string;
  /** The slots picked by hand, by the code the reader sends. */
  slotCodeByReportedCode: Record<string, string>;
  isActive: boolean;
}

export const EMPTY_MACHINE_DRAFT: MachineDraft = {
  locationId: "",
  name: "",
  kind: "snack",
  make: "",
  model: "",
  serial: "",
  tagCode: "",
  templateId: null,
  slots: emptySlotsValue(),
  shouldSaveAsTemplate: false,
  newTemplateName: "",
  readerProvider: "",
  readerDeviceId: "",
  readerLinkedAt: "",
  slotCodeByReportedCode: {},
  isActive: true,
};

/** A saved machine, reopened for editing. */
export const draftFor = (machine: ApiMachine): MachineDraft => ({
  ...EMPTY_MACHINE_DRAFT,
  locationId: machine.locationId,
  name: machine.name,
  kind: machine.kind,
  make: machine.make ?? "",
  model: machine.model ?? "",
  serial: machine.serial ?? "",
  tagCode: machine.tagCode ?? "",
  templateId: machine.templateId,
  slots: shelvesToSlotsValue(machine.slots),
  readerProvider: machine.cardReader?.provider ?? "",
  readerDeviceId: machine.cardReader?.deviceId ?? "",
  readerLinkedAt: machine.cardReaderLinkedAt ? toLocalDateTimeInput(machine.cardReaderLinkedAt) : "",
  slotCodeByReportedCode: Object.fromEntries(
    machine.slotCodeMappings.map(({ reportedSlotCode, slotCode }) => [reportedSlotCode, slotCode]),
  ),
  isActive: machine.active,
});

/**
 * What a picked template fills in. Make and model fill only when blank; kind
 * always applies, since the select has no empty state to test for.
 */
export const templatePrefillFor = ({
  draft,
  template,
}: {
  draft: MachineDraft;
  template: ApiMachineTemplate;
}): Partial<MachineDraft> => ({
  templateId: template.id,
  kind: template.kind,
  make: draft.make.trim() ? draft.make : (template.make ?? ""),
  model: draft.model.trim() ? draft.model : (template.model ?? ""),
  slots: shelvesToSlotsValue(template.slots),
});

export type MachineFieldErrors = Partial<
  Record<"locationId" | "name" | "readerDeviceId" | "readerLinkedAt" | "newTemplateName", string>
>;

/**
 * Errors that belong to another field's choice: turning the reader or the
 * template off makes its follow-up fields' errors moot.
 */
const DEPENDENT_ERROR_KEYS: Partial<
  Record<keyof MachineDraft, (keyof MachineFieldErrors)[]>
> = {
  readerProvider: ["readerDeviceId", "readerLinkedAt"],
  shouldSaveAsTemplate: ["newTemplateName"],
};

/** The follow-up errors an edit to these fields makes moot. */
export const dependentErrorKeysFor = (
  patch: Partial<MachineDraft>,
): (keyof MachineFieldErrors)[] =>
  (Object.keys(patch) as (keyof MachineDraft)[]).flatMap((key) => DEPENDENT_ERROR_KEYS[key] ?? []);

/** Every field that's wrong, each under its own key. Empty when the draft can save. */
export const fieldErrorsFor = (draft: MachineDraft): MachineFieldErrors => ({
  ...(draft.locationId ? {} : { locationId: "Pick a location" }),
  ...(draft.name.trim() ? {} : { name: "Enter a name" }),
  ...(draft.readerProvider && !draft.readerDeviceId.trim()
    ? { readerDeviceId: "Enter the reader's device ID" }
    : {}),
  ...(draft.readerProvider && !localDateTimeToIso(draft.readerLinkedAt)
    ? { readerLinkedAt: "Enter when the reader went on this machine" }
    : {}),
  ...(draft.shouldSaveAsTemplate && !draft.newTemplateName.trim()
    ? { newTemplateName: "Name the template you're saving" }
    : {}),
});

/**
 * A template of the same name, any case. Saving the layout again reuses it,
 * so a retry after a failed machine save doesn't trip the name clash.
 */
export const templateNamed = ({
  name,
  templates,
}: {
  name: string;
  templates: ApiMachineTemplate[];
}): ApiMachineTemplate | undefined => {
  const wanted = name.trim().toLowerCase();
  return templates.find((template) => template.name.toLowerCase() === wanted);
};

const readerOf = (draft: MachineDraft): CardReader | null =>
  draft.readerProvider
    ? { provider: draft.readerProvider, deviceId: draft.readerDeviceId.trim() }
    : null;

const isSameReader = (a: MachineDraft, b: MachineDraft): boolean =>
  a.readerProvider === b.readerProvider && a.readerDeviceId.trim() === b.readerDeviceId.trim();

/**
 * An edit to the reader, with what it does to the date. The saved date belongs
 * to the saved reader: another reader must not inherit it, or it would bring
 * its sales since then along.
 */
export const readerPatchFor = ({
  draft,
  savedDraft,
  patch,
}: {
  draft: MachineDraft;
  savedDraft: MachineDraft;
  patch: Partial<Pick<MachineDraft, "readerProvider" | "readerDeviceId">>;
}): Partial<MachineDraft> => {
  const { readerLinkedAt } = draft;
  if (isSameReader({ ...draft, ...patch }, savedDraft)) {
    return { ...patch, readerLinkedAt: readerLinkedAt || savedDraft.readerLinkedAt };
  }
  return { ...patch, readerLinkedAt: readerLinkedAt === savedDraft.readerLinkedAt ? "" : readerLinkedAt };
};

/**
 * The link to make when this draft saves. Null without a reader, or when
 * neither it nor its date changed. Once a link was sent it's always sent
 * again: it may have saved its date and failed before moving the sales.
 */
export const changedReaderLinkFor = ({
  draft,
  savedDraft,
  hasSentLink,
}: {
  draft: MachineDraft;
  savedDraft: MachineDraft;
  hasSentLink: boolean;
}): { cardReader: CardReader; linkedAt: string } | null => {
  const cardReader = readerOf(draft);
  const linkedAt = localDateTimeToIso(draft.readerLinkedAt);
  const isUnchanged = isSameReader(draft, savedDraft) && draft.readerLinkedAt === savedDraft.readerLinkedAt;
  return cardReader && linkedAt && (hasSentLink || !isUnchanged) ? { cardReader, linkedAt } : null;
};

export const buildSlotCodeMappings = (draft: MachineDraft) =>
  Object.entries(draft.slotCodeByReportedCode).map(([reportedSlotCode, slotCode]) => ({
    reportedSlotCode,
    slotCode,
  }));

/** The draft as the API takes it. Check `fieldErrorsFor` first. */
export const buildMachineInput = ({
  draft,
  templateId,
}: {
  draft: MachineDraft;
  templateId: string | null;
}) => ({
  locationId: draft.locationId,
  name: draft.name.trim(),
  kind: draft.kind,
  make: nullIfBlank(draft.make),
  model: nullIfBlank(draft.model),
  serial: nullIfBlank(draft.serial),
  tagCode: nullIfBlank(draft.tagCode),
  templateId,
  slots: slotsValueToShelves(draft.slots),
  cardReader: readerOf(draft),
  active: draft.isActive,
});

/**
 * Slot codes the live planogram fills that a layout no longer has. Saving
 * still goes through; those assignments just stop showing on the face.
 */
export const orphanedSlotCodesFor = ({
  shelves,
  plannedSlotCodes,
}: {
  shelves: string[][];
  plannedSlotCodes: string[];
}): string[] => {
  const codes = new Set(shelves.flat());
  return plannedSlotCodes.filter((code) => !codes.has(code));
};
