import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import type { ApiProductPricing } from "../../apiTypes.ts";
import { useRecordForm } from "../../forms/index.ts";
import {
  Badge,
  Button,
  DeleteSection,
  ErrorNote,
  eyebrowLinkClass,
  Fact,
  FactsPanel,
  Field,
  FormSection,
  MoneyInput,
  Page,
  PageHeader,
  pageLinkClass,
  SaveBar,
  SectionDivider,
  Switch,
  TextInput,
} from "../../ui.tsx";
import { formatShortDate } from "../../utils/dates.ts";
import {
  formatCents,
  formatPercent,
  formatSignedCents,
  parseDollarsToCents,
} from "../../utils/money.ts";
import { queryClient, trpc, trpcClient } from "../../trpc.ts";
import { CatalogSearch } from "./CatalogSearch.tsx";
import { buildPricingDisplay } from "./pricing.ts";
import {
  buildProductInput,
  catalogNameFor,
  categorySuggestionsFor,
  draftFor,
  EMPTY_PRODUCT_DRAFT,
  priceInputFor,
} from "./productForm.ts";

const FORM_ID = "product-form";

/** Create + edit form: `productId` present means edit. */
export function ProductFormScreen({ productId }: { productId?: string }) {
  const [upcNote, setUpcNote] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const categoryListId = useId();

  const existing = useQuery({
    ...trpc.products.get.queryOptions({ id: productId ?? "" }),
    enabled: Boolean(productId),
  });
  // Edit only: a product being created has no purchase history by definition.
  const pricingList = useQuery({
    ...trpc.products.pricing.queryOptions(),
    enabled: Boolean(productId),
  });
  const products = useQuery(trpc.products.list.queryOptions());

  const form = useRecordForm({
    recordId: productId,
    record: existing.data,
    emptyDraft: EMPTY_PRODUCT_DRAFT,
    draftFor,
    listPath: "/products",
    savedQueryKey: trpc.products.pathKey(),
  });
  const { draft, errors, editDraft, isEditing } = form;
  const create = useMutation(trpc.products.create.mutationOptions(form.saveCallbacks));
  const update = useMutation(trpc.products.update.mutationOptions(form.saveCallbacks));

  const lookUpUpc = async () => {
    setUpcNote(null);
    setIsLookingUp(true);
    try {
      const found = await trpcClient.candidates.byCode.query({ code: draft.upc.trim() });
      if (!found) {
        setUpcNote("No catalog match for that UPC. Enter the details by hand.");
        return;
      }
      // Prefill, but never clobber something typed, even while the lookup ran.
      editDraft((current) => ({
        name: current.name.trim() ? current.name : (catalogNameFor(found) ?? current.name),
        imageUrl: found.imageUrl ?? current.imageUrl,
      }));
    } catch (error) {
      setUpcNote(error instanceof Error ? error.message : "Lookup failed");
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    form.setFormError(null);
    const result = buildProductInput(draft);
    if ("errors" in result) {
      form.setErrors(result.errors);
      return;
    }
    if (productId) {
      update.mutate({ id: productId, ...result.input });
      return;
    }
    create.mutate(result.input);
  };

  const pricing = pricingList.data?.find((row) => row.productId === productId);
  const savedName = existing.data?.name;
  const meta = [
    existing.data?.category,
    pricing ? `Last bought ${formatShortDate(pricing.purchasedAt)} at ${pricing.vendor}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <Page max="form" className="grid gap-8">
        <PageHeader
          eyebrow={
            <>
              <Link to="/products" className={eyebrowLinkClass}>
                Products
              </Link>{" "}
              / {isEditing ? "Edit product" : "New product"}
            </>
          }
          title={isEditing ? (savedName ?? "…") : "New product"}
          badge={
            isEditing && existing.data ? (
              <Badge tone={existing.data.active ? "success" : "neutral"}>
                {existing.data.active ? "Active" : "Inactive"}
              </Badge>
            ) : undefined
          }
          meta={meta || undefined}
          aside={
            <Link to="/products" className={pageLinkClass}>
              ← Back to products
            </Link>
          }
        />

        <ErrorNote
          message={existing.error ? `Couldn't load this product: ${existing.error.message}` : null}
        />
        <ErrorNote message={form.isMissing ? "This product doesn't exist. It may have been deleted." : null} />
        {isEditing && existing.isLoading ? (
          <p className="text-body text-muted-strong">Loading…</p>
        ) : null}

        {/* Creating only: on an existing product a pick would overwrite its name, UPC and photo. */}
        {isEditing ? null : (
          <CatalogSearch
            onPick={(pick) =>
              editDraft({ name: pick.name, upc: pick.upc, imageUrl: pick.imageUrl ?? draft.imageUrl })
            }
          />
        )}

        {form.canShowForm ? (
          <form id={FORM_ID} onSubmit={handleSubmit} noValidate>
            <FormSection
              title="Basics"
              description="What the product is called and how you find it when restocking."
            >
              <div className="grid gap-5 sm:grid-cols-[120px_minmax(0,1fr)]">
                <ProductPhoto
                  imageUrl={draft.imageUrl}
                  name={draft.name}
                  emptyHint={isEditing ? "Look up adds one" : "Fill from catalog or Look up adds one"}
                  onRemove={() => editDraft({ imageUrl: null })}
                />
                <div className="grid gap-5">
                  <Field
                    label="Name"
                    hint='Include the size, e.g. "7up - 12 oz", so similar products stay distinct.'
                    error={errors.name}
                  >
                    <TextInput value={draft.name} onChange={(event) => editDraft({ name: event.target.value })} />
                  </Field>
                  <Field
                    label="Category"
                    hint="Pick one you already use, or type a new one."
                    error={errors.category}
                  >
                    <TextInput
                      list={categoryListId}
                      autoComplete="off"
                      placeholder="e.g. Chips"
                      value={draft.category}
                      onChange={(event) => editDraft({ category: event.target.value })}
                    />
                  </Field>
                  <datalist id={categoryListId}>
                    {categorySuggestionsFor(products.data ?? []).map((category) => (
                      <option key={category} value={category} />
                    ))}
                  </datalist>
                </div>
              </div>
              <SectionDivider />
              <Field
                label="UPC"
                isOptional
                // A lookup miss is information, not a validation error.
                hint={upcNote ?? "Scan it or type it in, then Look up to pull the name and photo."}
              >
                <div className="flex gap-2">
                  <TextInput
                    inputMode="numeric"
                    autoComplete="off"
                    className="font-mono tabular-nums"
                    placeholder="e.g. 078000113464"
                    value={draft.upc}
                    onChange={(event) => {
                      setUpcNote(null);
                      editDraft({ upc: event.target.value });
                    }}
                  />
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={lookUpUpc}
                    disabled={isLookingUp || draft.upc.trim() === ""}
                  >
                    {isLookingUp ? "Looking up…" : "Look up"}
                  </Button>
                </div>
              </Field>
            </FormSection>

            <FormSection
              title="Pricing"
              description="The default price for slots with this product. You can still change it per slot."
            >
              <PricingFields
                price={draft.price}
                error={errors.price}
                pricing={pricing}
                onPriceChange={(price) => editDraft({ price })}
              />
            </FormSection>

            <FormSection title="Rules" description="Tax, and how this product behaves during visits.">
              <Field label="Tax class" isOptional hint="Used for California vending tax rules.">
                <TextInput
                  value={draft.taxClass}
                  onChange={(event) => editDraft({ taxClass: event.target.value })}
                />
              </Field>
              <SectionDivider />
              <Switch
                title="Track expiration dates"
                description="On for anything with a printed best-by date. Turn it off for gum, bulk candy and non-food, and visits will stop asking for a date."
                isChecked={draft.tracksExpiration}
                onChange={(tracksExpiration) => editDraft({ tracksExpiration })}
              />
              <SectionDivider />
              <Switch
                title="Active"
                description="Inactive products stay in history and reports but drop out of pickers."
                isChecked={draft.isActive}
                onChange={(isActive) => editDraft({ isActive })}
              />
            </FormSection>
          </form>
        ) : null}

        {form.formError ? (
          <div ref={form.formErrorRef} className="scroll-mb-28">
            <ErrorNote message={form.formError} />
          </div>
        ) : null}

        {productId && existing.data ? (
          <DeleteProductSection productId={productId} productName={existing.data.name} />
        ) : null}
      </Page>
      <SaveBar
        isDirty={form.isDirty}
        // "All changes saved" would be untrue for a product that doesn't exist yet.
        summary={!isEditing && !form.isDirty ? "Nothing entered yet" : undefined}
        saveLabel={isEditing ? "Save changes" : "Create product"}
        dismissal={isEditing ? "discard" : "cancel"}
        onDismiss={form.handleDismiss}
        formId={FORM_ID}
        isSaving={create.isPending || update.isPending}
      />
    </>
  );
}

/** The server refuses a product still in a pack or a machine, and says why. */
function DeleteProductSection({
  productId,
  productName,
}: {
  productId: string;
  productName: string;
}) {
  const navigate = useNavigate();
  const remove = useMutation(
    trpc.products.remove.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: trpc.products.list.queryKey() });
        navigate({ to: "/products" });
      },
    }),
  );
  return (
    <DeleteSection
      recordKind="product"
      recordName={productName}
      description="Remove this product from your catalog."
      isDeleting={remove.isPending}
      error={remove.error?.message ?? null}
      onDelete={() => remove.mutate({ id: productId })}
      onDismiss={() => remove.reset()}
    />
  );
}

/** The product photo from the catalog or a UPC lookup; there's no upload yet. */
function ProductPhoto({
  imageUrl,
  name,
  emptyHint,
  onRemove,
}: {
  imageUrl: string | null;
  name: string;
  /** How a photo gets added from here. */
  emptyHint: string;
  onRemove: () => void;
}) {
  if (!imageUrl) {
    return (
      <div className="flex size-[120px] flex-col items-center justify-center gap-1.5 rounded-panel border border-dashed border-line-strong bg-app p-2 text-center text-body-sm text-muted-strong">
        No photo yet
        <span className="text-xs">{emptyHint}</span>
      </div>
    );
  }
  return (
    <div className="grid justify-items-center gap-1">
      <img
        src={imageUrl}
        alt={name || "Product"}
        className="size-[120px] rounded-panel border border-line bg-card object-contain"
      />
      <Button variant="text" size="sm" onClick={onRemove}>
        Remove photo
      </Button>
    </div>
  );
}

/**
 * The price field and, once the product has been bought, what it cost and
 * what you keep, recomputed on every keystroke.
 */
function PricingFields({
  price,
  error,
  pricing,
  onPriceChange,
}: {
  price: string;
  error: string | undefined;
  pricing: ApiProductPricing | undefined;
  onPriceChange: (price: string) => void;
}) {
  const priceCents = parseDollarsToCents(price) ?? 0;
  const display = pricing ? buildPricingDisplay(pricing, priceCents) : null;
  const suggested = display?.suggestedPriceCents ?? null;

  const priceField = (
    <Field
      label="Price"
      error={error}
      hint={
        suggested === null ? undefined : (
          <>
            Suggested{" "}
            <span className="font-mono font-medium text-ink tabular-nums">{formatCents(suggested)}</span>.{" "}
            <Button
              variant="text"
              size="sm"
              onClick={() => onPriceChange(priceInputFor(suggested))}
            >
              Use it
            </Button>
          </>
        )
      }
    >
      <MoneyInput value={price} onChange={(event) => onPriceChange(event.target.value)} />
    </Field>
  );

  if (!pricing || !display) {
    return <div className="max-w-[200px]">{priceField}</div>;
  }

  return (
    <div className="grid items-start gap-6 sm:grid-cols-[200px_minmax(0,1fr)]">
      {priceField}
      <FactsPanel>
        <Fact
          label="Last paid"
          detail={`${pricing.vendor} · ${formatShortDate(pricing.purchasedAt)}`}
          value={`${formatCents(display.unitCostCents)} / unit`}
        />
        <Fact
          label="You keep per sale"
          value={formatSignedCents(display.grossPerUnitCents)}
          tone={display.grossPerUnitCents < 0 ? "danger" : "success"}
        />
        {display.marginFraction === null ? null : (
          <Fact
            label={display.isUnderTarget ? "Margin, under target" : "Margin"}
            value={formatPercent(display.marginFraction)}
            tone={display.isUnderTarget ? "warning" : "success"}
          />
        )}
      </FactsPanel>
    </div>
  );
}
