import { type KeyboardEvent, useState } from "react";
import { Button, Field, IconButton, TextInput } from "../../ui.tsx";
import { trpcClient } from "../../trpc.ts";
import {
  type BarcodeCheck,
  type BarcodeCheckTone,
  barcodeCheckFor,
  barcodesAfterAdding,
} from "./productForm.ts";

type CatalogMatch = NonNullable<BarcodeCheck["catalogMatch"]>;

type CheckState = { isChecking: true } | { isChecking: false; check: BarcodeCheck };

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
  onNewBarcodeChange,
  onBarcodesChange,
  onUseCatalogMatch,
}: {
  barcodes: string[];
  /** Absent while creating: every code that resolves to a product is someone else's. */
  productId: string | undefined;
  newBarcode: string;
  error: string | undefined;
  onNewBarcodeChange: (text: string) => void;
  onBarcodesChange: (barcodes: string[]) => void;
  onUseCatalogMatch: (match: CatalogMatch) => void;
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

  // Enter in this input means Add; it must not submit the whole form.
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") {
      return;
    }
    event.preventDefault();
    handleAdd();
  };

  const handleCheck = async (barcode: string) => {
    setChecks((current) => ({ ...current, [barcode]: { isChecking: true } }));
    try {
      const resolution = await trpcClient.barcodes.resolve.query({ code: barcode });
      const check = barcodeCheckFor(resolution, productId);
      setChecks((current) => ({ ...current, [barcode]: { isChecking: false, check } }));
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Check failed";
      setChecks((current) => ({
        ...current,
        [barcode]: { isChecking: false, check: { tone: "danger", message, catalogMatch: null } },
      }));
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
              state={checks[barcode]}
              onCheck={() => handleCheck(barcode)}
              onRemove={() => onBarcodesChange(barcodes.filter((code) => code !== barcode))}
              onUseCatalogMatch={onUseCatalogMatch}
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
          onKeyDown={handleKeyDown}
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
  state,
  onCheck,
  onRemove,
  onUseCatalogMatch,
}: {
  barcode: string;
  state: CheckState | undefined;
  onCheck: () => void;
  onRemove: () => void;
  onUseCatalogMatch: (match: CatalogMatch) => void;
}) {
  const check = state && !state.isChecking ? state.check : null;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <span className="font-mono text-mono text-ink tabular-nums">{barcode}</span>
      {check ? (
        <span className={`text-body-sm font-bold ${TONE_TEXT[check.tone]}`}>{check.message}</span>
      ) : null}
      {check?.catalogMatch ? (
        <Button
          variant="text"
          size="sm"
          onClick={() => check.catalogMatch && onUseCatalogMatch(check.catalogMatch)}
        >
          Use name and photo
        </Button>
      ) : null}
      <span className="ml-auto flex items-center gap-1">
        <Button variant="secondary" size="sm" onClick={onCheck} disabled={state?.isChecking}>
          {state?.isChecking ? "Checking…" : "Check"}
        </Button>
        <IconButton label={`Remove barcode ${barcode}`} tone="danger" onClick={onRemove}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </IconButton>
      </span>
    </li>
  );
}
