import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { type NavigateOptions, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useForm } from "./useForm.ts";

interface RecordFormOptions<Draft extends object, Saved> {
  /** Present means edit. */
  recordId: string | undefined;
  /** The fetched record; the draft loads from it once. */
  record: Saved | null | undefined;
  emptyDraft: Draft;
  draftFor: (record: Saved) => Draft;
  /** Where a cancel lands, and a save unless `savedLanding` is given. */
  listPath: NavigateOptions["to"];
  /** Where a save lands instead, e.g. the record's own page. */
  savedLanding?: NavigateOptions;
  /** Marked stale after a save. */
  savedQueryKey: QueryKey;
}

/**
 * A form that creates or edits one saved record: `useForm`, plus loading the
 * record, saving back to its list, and dismissing. The screen keeps its own
 * query, mutations and submit.
 */
export const useRecordForm = <Draft extends object, Saved>({
  recordId,
  record,
  emptyDraft,
  draftFor,
  listPath,
  savedLanding,
  savedQueryKey,
}: RecordFormOptions<Draft, Saved>) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const form = useForm(emptyDraft);
  const { load, reset, setErrors, setFormError } = form;
  const isEditing = Boolean(recordId);
  // Loaded once per record: a refetch on window focus must not wipe edits in
  // progress, but moving to another record's edit page must load that one.
  const [loadedRecordId, setLoadedRecordId] = useState<string | undefined>(undefined);
  const hasLoaded = isEditing && loadedRecordId === recordId;

  useEffect(() => {
    if (!record || hasLoaded) {
      return;
    }
    setLoadedRecordId(recordId);
    load(draftFor(record));
    setErrors({});
    setFormError(null);
  }, [record, recordId, hasLoaded, load, draftFor, setErrors, setFormError]);

  const saveCallbacks = {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: savedQueryKey });
      navigate(savedLanding ?? { to: listPath });
    },
    onError: (error: { message: string }) => setFormError(error.message),
  };

  const handleDismiss = () => {
    if (!isEditing) {
      navigate({ to: listPath });
      return;
    }
    reset();
  };

  return {
    ...form,
    isEditing,
    hasLoaded,
    // Nothing to edit until the record arrives; a failed load must not save over it.
    canShowForm: !isEditing || hasLoaded,
    // `get` answers null for an unknown id, which isn't an error to the query.
    isMissing: isEditing && record === null,
    saveCallbacks,
    handleDismiss,
  };
};
