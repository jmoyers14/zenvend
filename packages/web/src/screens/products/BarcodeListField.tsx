import { useState } from "react";
import { Button, Field, IconButton, RemoveIcon, TextInput } from "../../ui.tsx";
import { trpcClient } from "../../trpc.ts";
import { onEnterKey } from "../../utils/keyboard.ts";
import {
  type BarcodeCheck,
  type BarcodeCheckTone,
  barcodeCheckFor,
  barcodesAfterAdding,
  type CatalogFill,
  catalogFillFor,
  catalogFillLabelFor,
  type ProductDraft,
} from "./productForm.ts";

type CheckState = BarcodeCheck | "checking";

const TONE_TEXT: Record<BarcodeCheckTone, string> = {
  success: "text-success",
  danger: "text-danger",
  neutral: "text-muted-strong",
};

/**
 * A product's unit barcodes: add, remove, and Check what each one is attached
 * to. The half-typed code stays with the screen, outside the draft, so typing
 * alone never marks the form dirty.
 */
export function BarcodeListField({
  barcodes,
  productId,
  newBarcode,
  error,
  filledIn,
  onNewBarcodeChange,
  onBarcodesChange,
  onFillFromCatalog,
}: {
  barcodes: string[];
  /** Absent while creating: every code that resolves to a product is someone else's. */
  productId: string | undefined;
  newBarcode: string;
  error: string | undefined;
  /** What the form already has, so a catalog match only offers what's empty. */
  filledIn: Pick<ProductDraft, "name" | "imageUrl">;
  onNewBarcodeChange: (text: string) => void;
  onBarcodesChange: (barcodes: string[]) => void;
  onFillFromCatalog: (fill: CatalogFill) => void;
}) {
  const [addError, setAddError] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, CheckState>>({});

  const handleAdd = () => {
    const result = barcodesAfterAdding(barcodes, newBarcode);
    if ("error" in result) {
      setAddError(result.error);
      return;
    }
    setAddError(null);
    onBarcodesChange(result.barcodes);
    onNewBarcodeChange("");
  };

  const handleCheck = async (barcode: string) => {
    const setCheck = (state: CheckState) =>
      setChecks((current) => ({ ...current, [barcode]: state }));
    setCheck("checking");
    try {
      const resolution = await trpcClient.barcodes.resolve.query({ code: barcode });
      setCheck(barcodeCheckFor(resolution, productId));
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Check failed";
      setCheck({ tone: "danger", message });
    }
  };

  return (
    <Field
      label="Barcodes"
      isOptional
      hint="Scan or type a code, then Add. One product can carry several; Check shows where a code already is."
      error={addError ?? error}
    >
      {barcodes.length > 0 ? (
        <ul className="grid divide-y divide-divider rounded-control border border-field">
          {barcodes.map((barcode) => (
            <BarcodeRow
              key={barcode}
              barcode={barcode}
              checkState={checks[barcode]}
              filledIn={filledIn}
              onCheck={() => handleCheck(barcode)}
              onRemove={() => onBarcodesChange(barcodes.filter((code) => code !== barcode))}
              onFillFromCatalog={onFillFromCatalog}
            />
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <TextInput
          inputMode="numeric"
          autoComplete="off"
          className="font-mono tabular-nums"
          placeholder="e.g. 078000113464"
          value={newBarcode}
          // Enter in this input means Add; it must not submit the whole form.
          onKeyDown={onEnterKey(handleAdd)}
          onChange={(event) => {
            setAddError(null);
            onNewBarcodeChange(event.target.value);
          }}
        />
        <Button
          variant="secondary"
          size="lg"
          onClick={handleAdd}
          disabled={newBarcode.trim() === ""}
        >
          Add
        </Button>
      </div>
    </Field>
  );
}

function BarcodeRow({
  barcode,
  checkState,
  filledIn,
  onCheck,
  onRemove,
  onFillFromCatalog,
}: {
  barcode: string;
  checkState: CheckState | undefined;
  filledIn: Pick<ProductDraft, "name" | "imageUrl">;
  onCheck: () => void;
  onRemove: () => void;
  onFillFromCatalog: (fill: CatalogFill) => void;
}) {
  const isChecking = checkState === "checking";
  const check = isChecking ? undefined : checkState;
  const fill = check?.catalogMatch ? catalogFillFor(check.catalogMatch, filledIn) : {};
  const fillLabel = catalogFillLabelFor(fill);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <span className="font-mono text-mono text-ink tabular-nums">{barcode}</span>
      {check ? (
        <span className={`text-body-sm font-bold ${TONE_TEXT[check.tone]}`}>{check.message}</span>
      ) : null}
      {fillLabel ? (
        <Button variant="text" size="sm" onClick={() => onFillFromCatalog(fill)}>
          {fillLabel}
        </Button>
      ) : null}
      <span className="ml-auto flex items-center gap-1">
        <Button variant="secondary" size="sm" onClick={onCheck} disabled={isChecking}>
          {isChecking ? "Checking…" : "Check"}
        </Button>
        <IconButton label={`Remove barcode ${barcode}`} tone="danger" onClick={onRemove}>
          <RemoveIcon />
        </IconButton>
      </span>
    </li>
  );
}
