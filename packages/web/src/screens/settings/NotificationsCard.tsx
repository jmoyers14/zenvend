import { useMutation, useQuery } from "@tanstack/react-query";
import { queryClient, trpc } from "../../trpc.ts";
import { Card, ErrorNote, Switch } from "../../ui.tsx";

/** What the signed-in member hears about, in this business only. */
export function NotificationsCard() {
  const settingsQuery = useQuery(trpc.notificationSettings.get.queryOptions());
  const update = useMutation(
    trpc.notificationSettings.update.mutationOptions({
      // Returned, so the switch shows the new choice until the saved one is back.
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.notificationSettings.get.queryKey() }),
    }),
  );
  const settings = update.isPending ? update.variables : settingsQuery.data;

  return (
    <Card className="grid gap-4 p-6">
      <h2 className="font-display text-heading text-ink">Notifications</h2>
      <ErrorNote
        message={
          settingsQuery.error ? `Couldn't load your notification settings: ${settingsQuery.error.message}` : null
        }
      />
      <ErrorNote message={update.error ? `Couldn't save your choice: ${update.error.message}` : null} />
      <Switch
        title="Sale emails"
        description="Get an email each time a card reader reports a sale. Only changes what you get, not other members."
        isChecked={settings?.wantsSaleEmails ?? false}
        isDisabled={!settingsQuery.data || update.isPending}
        onChange={(wantsSaleEmails) => update.mutate({ wantsSaleEmails })}
      />
    </Card>
  );
}
