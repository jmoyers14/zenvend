import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import type { ApiLastPurchase } from "../../apiTypes.ts";
import { useRecordForm } from "../../forms/index.ts";
import {
  Badge,
  Button,
  ChipGroup,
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
import { queryClient, trpc } from "../../trpc.ts";
import { BarcodeListField } from "./BarcodeListField.tsx";
import { CatalogSearch } from "./CatalogSearch.tsx";
import { buildPricingDisplay } from "./pricing.ts";
import {
  barcodesAfterAdding,
  buildProductInput,
  CATEGORY_GROUP_OPTIONS,
  draftFor,
  EMPTY_PRODUCT_DRAFT,
  matchingCategoryFor,
  priceInputFor,
} from "./productForm.ts";

const FORM_ID = "product-form";

/** Create + edit form: `productId` present means edit. */
export function ProductFormScreen({ productId }: { productId?: string }) {
  // Kept out of the draft: half-typed text isn't a change to the product.
  const [newBarcode, setNewBarcode] = useState("");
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
  const categories = useQuery(trpc.categories.list.queryOptions());

  const form = useRecordForm({
    recordId: productId,
    record: existing.data,
    emptyDraft: EMPTY_PRODUCT_DRAFT,
    draftFor,
    listPath: "/products",
    savedLanding: productId ? { to: "/products/$productId", params: { productId } } : undefined,
    savedQueryKey: trpc.products.pathKey(),
  });
  const { draft, errors, editDraft, isEditing } = form;
  const isNewCategory =
    draft.category.trim() !== "" &&
    categories.isSuccess &&
    matchingCategoryFor(draft.category, categories.data) === null;
  const create = useMutation(trpc.products.create.mutationOptions(form.saveCallbacks));
  const update = useMutation(trpc.products.update.mutationOptions(form.saveCallbacks));

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    form.setFormError(null);
    // Without the list every category reads as new, so Save would stop on a group nobody was asked for.
    if (!categories.isSuccess) {
      form.setFormError(
        categories.error
          ? `Couldn't load categories: ${categories.error.message}`
          : "Categories are still loading. Try again in a moment.",
      );
      return;
    }
    const result = buildProductInput(draft, { newBarcode, categories: categories.data });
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
  const lastPurchase = pricing?.lastPurchase ?? null;
  const savedName = existing.data?.name;
  const meta = [
    existing.data?.category,
    lastPurchase
      ? `Last bought ${formatShortDate(lastPurchase.purchasedAt)} at ${lastPurchase.vendor}`
      : null,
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
            productId ? (
              <Link to="/products/$productId" params={{ productId }} className={pageLinkClass}>
                ← Back to product
              </Link>
            ) : (
              <Link to="/products" className={pageLinkClass}>
                ← Back to products
              </Link>
            )
          }
        />

        <ErrorNote
          message={existing.error ? `Couldn't load this product: ${existing.error.message}` : null}
        />
        <ErrorNote
          message={categories.error ? `Couldn't load categories: ${categories.error.message}` : null}
        />
        <ErrorNote message={form.isMissing ? "This product doesn't exist. It may have been deleted." : null} />
        {isEditing && existing.isLoading ? (
          <p className="text-body text-muted-strong">Loading…</p>
        ) : null}

        {/* Creating only: on an existing product a pick would overwrite its name and photo. */}
        {isEditing ? null : (
          <CatalogSearch
            onPick={(pick) =>
              editDraft((current) => {
                const added = barcodesAfterAdding(current.barcodes, pick.upc);
                return {
                  name: pick.name,
                  barcodes: "barcodes" in added ? added.barcodes : current.barcodes,
                  imageUrl: pick.imageUrl ?? current.imageUrl,
                };
              })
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
                  emptyHint={
                    isEditing ? "Check a barcode to find one" : "Fill from catalog or Check a barcode"
                  }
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
                    {(categories.data ?? []).map((category) => (
                      <option key={category.id} value={category.name} />
                    ))}
                  </datalist>
                  {isNewCategory ? (
                    <div className="grid gap-2">
                      <ChipGroup
                        label={`Group for the new category "${draft.category.trim()}"`}
                        isLabelVisible
                        options={CATEGORY_GROUP_OPTIONS}
                        value={draft.categoryGroup}
                        onChange={(categoryGroup) => editDraft({ categoryGroup })}
                      />
                      {errors.categoryGroup ? (
                        <p className="text-body-sm font-bold text-danger">{errors.categoryGroup}</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
              <SectionDivider />
              <BarcodeListField
                barcodes={draft.barcodes}
                productId={productId}
                newBarcode={newBarcode}
                error={errors.barcodes}
                filledIn={draft}
                onNewBarcodeChange={(text) => {
                  setNewBarcode(text);
                  form.clearErrors(["barcodes"]);
                }}
                onBarcodesChange={(barcodes) => editDraft({ barcodes })}
                onFillFromCatalog={(fill) => editDraft(fill)}
              />
            </FormSection>

            <FormSection
              title="Pricing"
              description="The default price for slots with this product. You can still change it per slot."
            >
              <PricingFields
                price={draft.price}
                error={errors.price}
                lastPurchase={lastPurchase}
                suggestedPriceCents={pricing?.suggestedPriceCents ?? null}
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
        onDismiss={() => {
          setNewBarcode("");
          form.handleDismiss();
        }}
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

/** The product photo from the catalog or a barcode Check; there's no upload yet. */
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
  lastPurchase,
  suggestedPriceCents,
  onPriceChange,
}: {
  price: string;
  error: string | undefined;
  lastPurchase: ApiLastPurchase | null;
  suggestedPriceCents: number | null;
  onPriceChange: (price: string) => void;
}) {
  const priceCents = parseDollarsToCents(price) ?? 0;
  const display = lastPurchase ? buildPricingDisplay(lastPurchase, priceCents) : null;

  const priceField = (
    <Field
      label="Price"
      error={error}
      hint={
        suggestedPriceCents === null ? undefined : (
          <>
            Suggested{" "}
            <span className="font-mono font-medium text-ink tabular-nums">{formatCents(suggestedPriceCents)}</span>.{" "}
            <Button
              variant="text"
              size="sm"
              onClick={() => onPriceChange(priceInputFor(suggestedPriceCents))}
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

  if (!lastPurchase || !display) {
    return <div className="max-w-[200px]">{priceField}</div>;
  }

  return (
    <div className="grid items-start gap-6 sm:grid-cols-[200px_minmax(0,1fr)]">
      {priceField}
      <FactsPanel>
        <Fact
          label="Last paid"
          detail={`${lastPurchase.vendor} · ${formatShortDate(lastPurchase.purchasedAt)}`}
          value={`${formatCents(lastPurchase.unitCostCents)} / unit`}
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
