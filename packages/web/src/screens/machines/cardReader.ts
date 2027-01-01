import type { ApiMachine } from "../../apiTypes.ts";

export type CardReader = NonNullable<ApiMachine["cardReader"]>;
export type ReaderProvider = CardReader["provider"];

export const READER_PROVIDER_LABELS: Record<ReaderProvider, string> = {
  cantaloupe: "Cantaloupe",
  nayax: "Nayax",
};

const isReaderProvider = (value: unknown): value is ReaderProvider =>
  Object.keys(READER_PROVIDER_LABELS).some((provider) => provider === value);

export const machineWithReader = <Machine extends Pick<ApiMachine, "cardReader">>(
  machines: readonly Machine[],
  { provider, deviceId }: CardReader,
): Machine | undefined =>
  machines.find(
    ({ cardReader }) => cardReader?.provider === provider && cardReader.deviceId === deviceId,
  );

/** A card reader as URL search params. */
export interface CardReaderSearch {
  readerProvider?: ReaderProvider;
  readerDeviceId?: string;
}

/** The params when they name a card reader, or none. */
export const cardReaderSearchFrom = ({
  readerProvider,
  readerDeviceId,
}: Record<string, unknown>): CardReaderSearch =>
  isReaderProvider(readerProvider) && typeof readerDeviceId === "string"
    ? { readerProvider, readerDeviceId }
    : {};

export const cardReaderFrom = ({
  readerProvider,
  readerDeviceId,
}: CardReaderSearch): CardReader | null =>
  readerProvider && readerDeviceId ? { provider: readerProvider, deviceId: readerDeviceId } : null;
