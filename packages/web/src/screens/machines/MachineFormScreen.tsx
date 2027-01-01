import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { ApiMachine } from "../../apiTypes.ts";
import { queryClient, trpc, trpcClient } from "../../trpc.ts";
import { isSameDraft } from "../../forms/draftEquality.ts";
import { useRecordForm } from "../../forms/index.ts";
import {
  Alert,
  Badge,
  DeleteSection,
  ErrorNote,
  eyebrowLinkClass,
  Field,
  FieldRow,
  FormSection,
  focusRing,
  Page,
  PageHeader,
  pageLinkClass,
  SaveBar,
  SectionDivider,
  Select,
  Switch,
  TextInput,
} from "../../ui.tsx";
import { plural } from "../../utils/text.ts";
import {
  type CardReader,
  machineWithReader,
  READER_PROVIDER_LABELS,
  type ReaderProvider,
} from "./cardReader.ts";
import {
  buildMachineInput,
  buildSlotCodeMappings,
  changedReaderLinkFor,
  dependentErrorKeysFor,
  draftFor,
  EMPTY_MACHINE_DRAFT,
  fieldErrorsFor,
  type MachineDraft,
  type MachineFieldErrors,
  orphanedSlotCodesFor,
  readerPatchFor,
  templateNamed,
  templatePrefillFor,
} from "./machineForm.ts";
import { MACHINE_KIND_LABELS, type MachineKind } from "./machineKind.ts";
import { ReportedSlotCodes, type SlotOption } from "./ReportedSlotCodes.tsx";
import { SlotsField } from "./SlotsField.tsx";
import { slotsValueToShelves } from "./slotGrid.ts";
import { buildTemplateInput } from "./templateForm.ts";
import { UnfinishedLinks } from "./UnfinishedLinks.tsx";

const FORM_ID = "machine-form";

/** Create + edit form: `machineId` present means edit. */
export function MachineFormScreen({
  machineId,
  pickedReader = null,
}: {
  machineId?: string;
  /** A card reader to fill in, when the machine was picked for it. */
  pickedReader?: CardReader | null;
}) {
  // Bumped when a template replaces the layout, so the grid controls reopen to fit it.
  const [layoutVersion, setLayoutVersion] = useState(0);

  const locationsQuery = useQuery(trpc.locations.list.queryOptions());
  const templatesQuery = useQuery(trpc.machineTemplates.list.queryOptions());
  const machineQuery = useQuery({
    ...trpc.machines.get.queryOptions({ id: machineId ?? "" }),
    enabled: Boolean(machineId),
  });
  // To say which machine a card reader would move from.
  const machinesQuery = useQuery(trpc.machines.list.queryOptions());
  // Which slots the live planogram fills. A new layout can drop some of them,
  // which the warning in Layout calls out.
  const currentPlanogramQuery = useQuery({
    ...trpc.planograms.getCurrent.queryOptions({ machineId: machineId ?? "" }),
    enabled: Boolean(machineId),
  });

  const form = useRecordForm({
    recordId: machineId,
    record: machineQuery.data,
    emptyDraft: EMPTY_MACHINE_DRAFT,
    draftFor,
    listPath: "/machines",
    savedQueryKey: trpc.machines.pathKey(),
  });
  // Edits are told from what the form loaded, not the live machine: a reader
  // moved elsewhere meanwhile would look like an edit here, and be taken back.
  const { draft, saved: savedDraft, errors, isEditing } = form;
  const savedMachine = machineQuery.data;
  // Kept so a retry finishes a new machine whose reader didn't link, instead of adding it twice.
  const createdMachineIdRef = useRef<string | null>(null);
  const hasSentLinkRef = useRef(false);

  const saveMachine = async (input: ReturnType<typeof buildMachineInput>): Promise<void> => {
    const existingId = machineId ?? createdMachineIdRef.current;
    let id = existingId;
    if (!id) {
      const created = await trpcClient.machines.create.mutate({ ...input, cardReader: null });
      id = created.id;
      createdMachineIdRef.current = id;
    }
    // Before the update, which would otherwise date a changed reader from now.
    const link = changedReaderLinkFor({ draft, savedDraft, hasSentLink: hasSentLinkRef.current });
    if (link) {
      hasSentLinkRef.current = true;
      await trpcClient.machines.linkCardReader.mutate({ id, ...link });
    }
    if (existingId) {
      await trpcClient.machines.update.mutate({ id, ...input });
    }
    // Last, because a slot picked here may be new in this layout.
    if (!isSameDraft(draft.slotCodeByReportedCode, savedDraft.slotCodeByReportedCode)) {
      await trpcClient.machines.setSlotCodeMappings.mutate({
        id,
        slotCodeMappings: buildSlotCodeMappings(draft),
      });
    }
  };
  const save = useMutation({
    mutationFn: saveMachine,
    ...form.saveCallbacks,
    // Even a save that stopped partway may have moved sales.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: trpc.machines.pathKey() });
      queryClient.invalidateQueries({ queryKey: trpc.sales.pathKey() });
    },
  });
  const createTemplate = useMutation(trpc.machineTemplates.create.mutationOptions());

  // An edit also clears any error that depended on it.
  const editDraft = (patch: Partial<MachineDraft>) => {
    form.editDraft(patch);
    form.clearErrors(dependentErrorKeysFor(patch));
  };

  const editReader = (patch: Parameters<typeof readerPatchFor>[0]["patch"]) =>
    editDraft(readerPatchFor({ draft, savedDraft, patch }));

  // Once, when the machine has loaded, so it can't undo an edit.
  const { hasLoaded } = form;
  const hasFilledReaderRef = useRef(false);
  useEffect(() => {
    if (!hasLoaded || !pickedReader || hasFilledReaderRef.current) {
      return;
    }
    hasFilledReaderRef.current = true;
    editReader({ readerProvider: pickedReader.provider, readerDeviceId: pickedReader.deviceId });
  });

  // Prefill on pick, never in an effect, which would clobber edits in progress.
  const applyTemplate = (templateId: string) => {
    const template = templatesQuery.data?.find((row) => row.id === templateId);
    if (!template) {
      editDraft({ templateId: null });
      return;
    }
    editDraft(templatePrefillFor({ draft, template }));
    setLayoutVersion((version) => version + 1);
  };

  // Saved before the machine so it can carry the template's id; a same-named
  // template is reused, so a retry after a failed save doesn't clash.
  const saveTemplateIfRequested = async (): Promise<string | null> => {
    if (!draft.shouldSaveAsTemplate) {
      return draft.templateId;
    }
    const reusable = templateNamed({
      name: draft.newTemplateName,
      templates: templatesQuery.data ?? [],
    });
    if (reusable) {
      return reusable.id;
    }
    const savedTemplate = await createTemplate.mutateAsync(
      buildTemplateInput({ ...draft, name: draft.newTemplateName }),
    );
    queryClient.invalidateQueries({ queryKey: trpc.machineTemplates.list.queryKey() });
    return savedTemplate.id;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    form.setFormError(null);
    const fieldErrors = fieldErrorsFor(draft);
    form.setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) {
      return;
    }
    let templateId: string | null;
    try {
      templateId = await saveTemplateIfRequested();
    } catch (templateError) {
      form.setFormError(`Couldn't save the template: ${(templateError as Error).message}`);
      return;
    }
    save.mutate(buildMachineInput({ draft, templateId }));
  };

  const savedLocationName = locationsQuery.data?.find(
    (location) => location.id === savedMachine?.locationId,
  )?.name;
  const otherMachines = (machinesQuery.data ?? []).filter(({ id }) => id !== machineId);
  const plannedSlots = currentPlanogramQuery.data?.slots ?? [];
  const slotOptions: SlotOption[] = slotsValueToShelves(draft.slots)
    .flat()
    .map((slotCode) => ({
      slotCode,
      priceCents: plannedSlots.find((slot) => slot.slotCode === slotCode)?.priceCents ?? null,
    }));
  const orphanedSlotCodes = orphanedSlotCodesFor({
    shelves: slotsValueToShelves(draft.slots),
    plannedSlotCodes: plannedSlots.map((slot) => slot.slotCode),
  });
  const templates = templatesQuery.data ?? [];
  const hasNoLocations = locationsQuery.isSuccess && locationsQuery.data.length === 0;

  return (
    <>
      <Page max="form" className="grid gap-8">
        <PageHeader
          eyebrow={
            <>
              <Link to="/machines" className={eyebrowLinkClass}>
                Machines
              </Link>{" "}
              / {isEditing ? "Edit machine" : "New machine"}
            </>
          }
          title={isEditing ? (savedMachine?.name ?? "…") : "New machine"}
          badge={
            isEditing && savedMachine ? (
              <Badge tone={savedMachine.active ? "success" : "neutral"}>
                {savedMachine.active ? "Active" : "Inactive"}
              </Badge>
            ) : undefined
          }
          meta={savedLocationName}
          aside={
            <Link to="/machines" className={pageLinkClass}>
              ← Back to machines
            </Link>
          }
        />

        <ErrorNote
          message={machineQuery.error ? `Couldn't load this machine: ${machineQuery.error.message}` : null}
        />
        <ErrorNote message={form.isMissing ? "This machine doesn't exist. It may have been deleted." : null} />
        {savedMachine ? <UnfinishedLinks machines={[savedMachine]} /> : null}
        {isEditing && machineQuery.isLoading ? (
          <p className="text-body text-muted-strong">Loading…</p>
        ) : null}

        {form.canShowForm ? (
          <form id={FORM_ID} onSubmit={handleSubmit} noValidate>
            <FormSection title="Placement" description="Where the machine stands and what it sells.">
              <Field label="Name" error={errors.name} hint="e.g. Break room snack">
                <TextInput
                  value={draft.name}
                  onChange={(event) => editDraft({ name: event.target.value })}
                />
              </Field>
              <FieldRow>
                <Field
                  label="Location"
                  error={errors.locationId}
                  hint={
                    hasNoLocations ? (
                      <>
                        No locations yet.{" "}
                        <Link
                          to="/locations/new"
                          className={`rounded-sm text-link hover:underline ${focusRing}`}
                        >
                          Add one
                        </Link>{" "}
                        first.
                      </>
                    ) : undefined
                  }
                >
                  <Select
                    value={draft.locationId}
                    onChange={(event) => editDraft({ locationId: event.target.value })}
                  >
                    <option value="">Pick a location</option>
                    {locationsQuery.data?.map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Type">
                  <Select
                    value={draft.kind}
                    onChange={(event) => editDraft({ kind: event.target.value as MachineKind })}
                  >
                    {Object.entries(MACHINE_KIND_LABELS).map(([kind, label]) => (
                      <option key={kind} value={kind}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </FieldRow>
              <SectionDivider />
              <Switch
                title="Active"
                description="Turn this off when a machine leaves your route. Its visits and sales stay in your history."
                isChecked={draft.isActive}
                onChange={(isActive) => editDraft({ isActive })}
              />
            </FormSection>

            <FormSection title="Hardware" description="What's printed on the machine.">
              <div className="grid gap-5 sm:grid-cols-3">
                <Field label="Make" isOptional>
                  <TextInput
                    value={draft.make}
                    onChange={(event) => editDraft({ make: event.target.value })}
                  />
                </Field>
                <Field label="Model" isOptional>
                  <TextInput
                    value={draft.model}
                    onChange={(event) => editDraft({ model: event.target.value })}
                  />
                </Field>
                <Field label="Serial" isOptional>
                  <TextInput
                    className="font-mono"
                    value={draft.serial}
                    onChange={(event) => editDraft({ serial: event.target.value })}
                  />
                </Field>
              </div>
              <Field label="QR tag" isOptional hint="The code on the sticker, e.g. VP-001.">
                <TextInput
                  className="font-mono"
                  value={draft.tagCode}
                  onChange={(event) => editDraft({ tagCode: event.target.value })}
                />
              </Field>
            </FormSection>

            <FormSection
              title="Card reader"
              description="Sales it reports from the date on belong to this machine."
            >
              <CardReaderFields
                draft={draft}
                errors={errors}
                otherMachines={otherMachines}
                isSavedWithoutDate={Boolean(savedMachine?.cardReader && !savedMachine.cardReaderLinkedAt)}
                onReaderChange={editReader}
                onLinkedAtChange={(readerLinkedAt) => editDraft({ readerLinkedAt })}
              />
              {machineId && savedMachine?.cardReader && savedMachine.cardReaderLinkedAt ? (
                <>
                  <SectionDivider />
                  <ReportedSlotCodes
                    machineId={machineId}
                    slotOptions={slotOptions}
                    slotCodeByReportedCode={draft.slotCodeByReportedCode}
                    savedSlotCodeByReportedCode={draftFor(savedMachine).slotCodeByReportedCode}
                    onChange={(slotCodeByReportedCode) => editDraft({ slotCodeByReportedCode })}
                  />
                </>
              ) : null}
            </FormSection>

            <FormSection
              title="Layout"
              description="The slots as you see them standing in front of the machine."
            >
              {templates.length > 0 ? (
                <Field
                  label="Start from a template"
                  isOptional
                  hint="Fills in the layout below. The machine keeps its own copy, so later template edits won't touch it."
                >
                  <Select
                    value={draft.templateId ?? ""}
                    onChange={(event) => applyTemplate(event.target.value)}
                  >
                    <option value="">None</option>
                    {templates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name} ({template.slots.flat().length} slots)
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <SlotsField
                // Remounts when a saved layout or a template arrives, so the grid
                // controls open to fit it (e.g. shelf by shelf for a narrower shelf).
                key={`${form.hasLoaded}-${layoutVersion}`}
                value={draft.slots}
                onChange={(slots) => editDraft({ slots })}
              />
              {orphanedSlotCodes.length > 0 ? (
                <Alert
                  tone="warning"
                  title={`This layout drops ${plural(orphanedSlotCodes.length, { one: "slot", many: "slots" })} the current planogram fills`}
                >
                  <p>
                    <span className="font-mono">{orphanedSlotCodes.join(", ")}</span> would no
                    longer exist on the machine. Saving is fine; those assignments just stop showing.
                    Create a new planogram version to clean them up.
                  </p>
                </Alert>
              ) : null}
              <SectionDivider />
              <Switch
                title="Save this layout as a template"
                description="Reuse it the next time you add a machine like this one."
                isChecked={draft.shouldSaveAsTemplate}
                onChange={(shouldSaveAsTemplate) => editDraft({ shouldSaveAsTemplate })}
              />
              {draft.shouldSaveAsTemplate ? (
                <Field
                  label="Template name"
                  error={errors.newTemplateName}
                  hint="e.g. AMS 39, 6 shelves"
                >
                  <TextInput
                    value={draft.newTemplateName}
                    onChange={(event) => editDraft({ newTemplateName: event.target.value })}
                  />
                </Field>
              ) : null}
            </FormSection>
          </form>
        ) : null}

        {form.formError ? (
          <div ref={form.formErrorRef} className="scroll-mb-28">
            <ErrorNote message={form.formError} />
          </div>
        ) : null}

        {machineId && savedMachine ? (
          <DeleteMachineSection machineId={machineId} machineName={savedMachine.name} />
        ) : null}
      </Page>
      <SaveBar
        isDirty={form.isDirty}
        // "All changes saved" would be untrue for a machine that doesn't exist yet.
        summary={!isEditing && !form.isDirty ? "Nothing entered yet" : undefined}
        saveLabel={isEditing ? "Save changes" : "Create machine"}
        dismissal={isEditing ? "discard" : "cancel"}
        onDismiss={form.handleDismiss}
        formId={FORM_ID}
        isSaving={save.isPending || createTemplate.isPending}
      />
    </>
  );
}

/** The reader's provider, then its device ID and date once there is one. */
function CardReaderFields({
  draft,
  errors,
  otherMachines,
  isSavedWithoutDate,
  onReaderChange,
  onLinkedAtChange,
}: {
  draft: MachineDraft;
  errors: MachineFieldErrors;
  otherMachines: ApiMachine[];
  isSavedWithoutDate: boolean;
  onReaderChange: (patch: Parameters<typeof readerPatchFor>[0]["patch"]) => void;
  onLinkedAtChange: (readerLinkedAt: string) => void;
}) {
  const providerField = (
    <Field label="Card reader">
      <Select
        value={draft.readerProvider}
        onChange={(event) =>
          onReaderChange({ readerProvider: event.target.value as ReaderProvider | "" })
        }
      >
        <option value="">None</option>
        {Object.entries(READER_PROVIDER_LABELS).map(([provider, label]) => (
          <option key={provider} value={provider}>
            {label}
          </option>
        ))}
      </Select>
    </Field>
  );
  if (!draft.readerProvider) {
    return providerField;
  }
  const currentHolder = machineWithReader(otherMachines, {
    provider: draft.readerProvider,
    deviceId: draft.readerDeviceId.trim(),
  });
  return (
    <>
      <FieldRow>
        {providerField}
        <Field label="Device ID" error={errors.readerDeviceId}>
          <TextInput
            className="font-mono"
            value={draft.readerDeviceId}
            onChange={(event) => onReaderChange({ readerDeviceId: event.target.value })}
          />
        </Field>
      </FieldRow>
      {isSavedWithoutDate && !draft.readerLinkedAt ? (
        <Alert tone="warning" title="This reader needs a date">
          Until you say when it went on this machine, its sales don't count for any machine.
        </Alert>
      ) : null}
      {currentHolder ? (
        <Alert tone="warning" title={`This reader is on ${currentHolder.name}`}>
          Saving moves it here, with its sales from the date below on. {currentHolder.name} keeps the
          earlier ones.
        </Alert>
      ) : null}
      <Field
        label="On this machine since"
        error={errors.readerLinkedAt}
        hint="When you put the reader on. If you get it wrong, change it and save again."
      >
        <TextInput
          type="datetime-local"
          value={draft.readerLinkedAt}
          onChange={(event) => onLinkedAtChange(event.target.value)}
        />
      </Field>
    </>
  );
}

/** The server refuses a machine with planogram history and says to make it inactive instead. */
function DeleteMachineSection({
  machineId,
  machineName,
}: {
  machineId: string;
  machineName: string;
}) {
  const navigate = useNavigate();
  const remove = useMutation(
    trpc.machines.remove.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: trpc.machines.list.queryKey() });
        navigate({ to: "/machines" });
      },
    }),
  );
  return (
    <DeleteSection
      recordKind="machine"
      recordName={machineName}
      description="For a machine added by mistake. One with a planogram stays; make it inactive instead."
      isDeleting={remove.isPending}
      error={remove.error?.message ?? null}
      onDelete={() => remove.mutate({ id: machineId })}
      onDismiss={() => remove.reset()}
    />
  );
}
