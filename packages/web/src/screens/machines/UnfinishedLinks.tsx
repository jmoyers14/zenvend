import { useMutation, useQuery } from "@tanstack/react-query";
import type { ApiMachine, ApiUnfinishedCardReaderLink } from "../../apiTypes.ts";
import { queryClient, trpc } from "../../trpc.ts";
import { Alert, Button, ErrorNote } from "../../ui.tsx";

/** These machines' card reader links that saved but failed before moving their sales. Nothing when there are none. */
export function UnfinishedLinks({ machines }: { machines: ApiMachine[] }) {
  const linksQuery = useQuery(trpc.machines.unfinishedCardReaderLinks.queryOptions());

  return (
    <>
      <ErrorNote
        message={
          linksQuery.error
            ? `Couldn't check for card readers that haven't finished moving: ${linksQuery.error.message}`
            : null
        }
      />
      {linksQuery.data?.map((link) => {
        const machine = machines.find(({ id }) => id === link.machineId);
        return machine ? (
          <UnfinishedLinkAlert key={link.machineId} link={link} machineName={machine.name} />
        ) : null;
      })}
    </>
  );
}

function UnfinishedLinkAlert({
  link: { machineId, cardReader },
  machineName,
}: {
  link: ApiUnfinishedCardReaderLink;
  machineName: string;
}) {
  const finish = useMutation(
    trpc.machines.finishCardReaderLink.mutationOptions({
      onSettled: () => {
        queryClient.invalidateQueries({ queryKey: trpc.machines.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.sales.pathKey() });
      },
    }),
  );
  return (
    <>
      <Alert
        tone="warning"
        title={`Reader ${cardReader.deviceId} hasn't finished moving to ${machineName}`}
        action={
          <Button
            variant="secondary"
            size="sm"
            disabled={finish.isPending}
            onClick={() => finish.mutate({ id: machineId })}
          >
            {finish.isPending ? "Finishing…" : "Finish"}
          </Button>
        }
      >
        The reader and its date are saved, but some of its past sales may still be in the wrong place.
      </Alert>
      <ErrorNote message={finish.error ? `Couldn't finish: ${finish.error.message}` : null} />
    </>
  );
}
