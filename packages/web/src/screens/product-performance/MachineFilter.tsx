import type { ApiProductPerformanceReport } from "../../apiTypes.ts";
import { Button, focusRing } from "../../ui.tsx";

type PerformanceMachine = ApiProductPerformanceReport["machines"][number];

const summaryOf = (selectedIds: readonly string[], machines: readonly PerformanceMachine[]): string => {
  if (selectedIds.length === 0) {
    return "All machines";
  }
  if (selectedIds.length === 1) {
    return machines.find((machine) => machine.machineId === selectedIds[0])?.machineName ?? "1 machine";
  }
  return `${selectedIds.length} machines`;
};

const byLocation = (machines: readonly PerformanceMachine[]) => {
  const groups = new Map<string, { locationName: string; machines: PerformanceMachine[] }>();
  for (const machine of machines) {
    const group = groups.get(machine.locationId) ?? { locationName: machine.locationName, machines: [] };
    group.machines.push(machine);
    groups.set(machine.locationId, group);
  }
  return [...groups];
};

/** One or more machines, grouped by location. None picked is every machine. */
export function MachineFilter({
  machines,
  selectedIds,
  onChange,
}: {
  /** Every machine visited in the period, retired ones included. */
  machines: readonly PerformanceMachine[];
  selectedIds: readonly string[];
  onChange: (machineIds: string[]) => void;
}) {
  const toggle = (machineId: string) =>
    onChange(
      selectedIds.includes(machineId)
        ? selectedIds.filter((id) => id !== machineId)
        : [...selectedIds, machineId],
    );

  return (
    <details className="relative">
      <summary
        className={`flex h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-line-strong bg-card px-4 text-button text-ink hover:border-action ${focusRing}`}
      >
        {summaryOf(selectedIds, machines)}
        <span aria-hidden="true" className="text-muted-strong">
          ▾
        </span>
      </summary>
      <div className="absolute right-0 z-10 mt-2 grid w-72 max-w-[calc(100vw-2rem)] gap-3 rounded-card border border-line bg-card p-4 shadow-card">
        {machines.length === 0 ? (
          <p className="text-body-sm text-ink-soft">No machine was visited in this period.</p>
        ) : null}
        {byLocation(machines).map(([locationId, group]) => (
          <fieldset key={locationId} className="grid gap-1.5">
            <legend className="mb-1 text-overline text-muted-strong uppercase">
              {group.locationName}
            </legend>
            {group.machines.map((machine) => (
              <label key={machine.machineId} className="flex items-center gap-2.5 text-body text-ink">
                <input
                  type="checkbox"
                  className={`size-4 accent-primary-600 ${focusRing}`}
                  checked={selectedIds.includes(machine.machineId)}
                  onChange={() => toggle(machine.machineId)}
                />
                {machine.machineName}
              </label>
            ))}
          </fieldset>
        ))}
        {selectedIds.length > 0 ? (
          <Button variant="text" size="sm" onClick={() => onChange([])}>
            Show all machines
          </Button>
        ) : null}
      </div>
    </details>
  );
}
