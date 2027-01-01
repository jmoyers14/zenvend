import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ApiMachine, ApiUnattachedSales } from "../../apiTypes.ts";
import { trpc } from "../../trpc.ts";
import { ActionMenu, Alert, ErrorNote, focusRing } from "../../ui.tsx";
import { formatShortDateTime } from "../../utils/dates.ts";
import { plural } from "../../utils/text.ts";
import { machineWithReader } from "./cardReader.ts";
import { UnfinishedLinks } from "./UnfinishedLinks.tsx";

const SALES = { one: "sale", many: "sales" };

/** Reported sales that count for no machine yet, and what to do about them. Nothing when there are none. */
export function ReportedSalesNotice({
  machines,
  locationNameById,
}: {
  machines: ApiMachine[];
  locationNameById: ReadonlyMap<string, string>;
}) {
  const attentionQuery = useQuery(trpc.sales.needingAttention.queryOptions());
  const unfinishedLinksQuery = useQuery(trpc.machines.unfinishedCardReaderLinks.queryOptions());
  const { failedSaleCount = 0 } = attentionQuery.data ?? {};
  // A reader that hasn't finished moving has its own notice, and its sales aren't "from before" yet.
  const movingReaders = unfinishedLinksQuery.data ?? [];
  const unattached = (attentionQuery.data?.unattached ?? []).filter(
    ({ cardReader }) => !machineWithReader(movingReaders, cardReader),
  );

  return (
    <>
      <ErrorNote
        message={
          attentionQuery.error
            ? `Couldn't check for reported sales without a machine: ${attentionQuery.error.message}`
            : null
        }
      />
      <UnfinishedLinks machines={machines} />
      {unattached.length > 0 ? (
        <Alert tone="warning" title="Some reported sales don't belong to a machine">
          <ul className="grid gap-2 pt-1.5">
            {unattached.map((sales) => (
              <UnattachedSalesRow
                key={`${sales.cardReader.provider}/${sales.cardReader.deviceId}`}
                sales={sales}
                machines={machines}
                locationNameById={locationNameById}
              />
            ))}
          </ul>
        </Alert>
      ) : null}
      {failedSaleCount > 0 ? (
        <Alert
          tone="warning"
          title={`${plural(failedSaleCount, { one: "reported sale", many: "reported sales" })} couldn't be read`}
        >
          Kept until Zenvend can read what the card reader sent. Not counted for any machine until then.
        </Alert>
      ) : null}
    </>
  );
}

function UnattachedSalesRow({
  sales: { cardReader, saleCount },
  machines,
  locationNameById,
}: {
  sales: ApiUnattachedSales;
  machines: ApiMachine[];
  locationNameById: ReadonlyMap<string, string>;
}) {
  const navigate = useNavigate();
  const machine = machineWithReader(machines, cardReader);
  const linkedAt = machine?.cardReaderLinkedAt;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>
        <span className="font-mono text-mono text-ink">{cardReader.deviceId}</span>
        {": "}
        {plural(saleCount, SALES)}
        {machine && linkedAt
          ? ` from before it went on ${machine.name} (${formatShortDateTime(linkedAt)})`
          : null}
        {machine && !linkedAt ? `. It's on ${machine.name}, but without a date.` : null}
      </span>
      {machine ? (
        <Link
          to="/machines/$machineId/edit"
          params={{ machineId: machine.id }}
          className={`rounded-sm text-label text-link hover:underline ${focusRing}`}
        >
          {linkedAt ? "Change the date" : "Add the date"}
        </Link>
      ) : (
        <ActionMenu
          label={`Choose the machine for reader ${cardReader.deviceId}`}
          triggerText="Choose its machine"
          align="start"
          items={machines.map(({ id, name, locationId }) => ({
            value: id,
            // Several machines can share a name, so the location tells them apart.
            label: [name, locationNameById.get(locationId)].filter(Boolean).join(" · "),
          }))}
          onSelect={(machineId) =>
            navigate({
              to: "/machines/$machineId/edit",
              params: { machineId },
              search: { readerProvider: cardReader.provider, readerDeviceId: cardReader.deviceId },
            })
          }
        />
      )}
    </li>
  );
}
