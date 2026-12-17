import { Clock, Plus, Trash2, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type ScheduleSlot = { open: string; close: string };
export type WeeklySchedule = Partial<Record<DayKey, ScheduleSlot[]>>;
type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

const DAYS: Array<{ key: DayKey; label: string }> = [
  { key: "mon", label: "Monday" }, { key: "tue", label: "Tuesday" }, { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" }, { key: "fri", label: "Friday" }, { key: "sat", label: "Saturday" },
  { key: "sun", label: "Sunday" },
];

export const COMMON_TIMEZONES = [
  "Europe/Amsterdam", "Europe/Brussels", "Europe/London", "Europe/Dublin", "Europe/Berlin", "Europe/Paris",
  "Europe/Madrid", "Europe/Rome", "Europe/Zurich", "Europe/Vienna", "Europe/Stockholm", "Europe/Copenhagen",
  "Europe/Oslo", "Europe/Helsinki", "Europe/Warsaw", "Europe/Prague", "Europe/Lisbon", "Europe/Athens",
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Toronto",
  "America/Sao_Paulo", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "UTC",
];

interface Props {
  timezone: string | null;
  schedule: WeeklySchedule | null;
  scheduleLabel: string | null;
  onChange: (next: { timezone: string | null; schedule: WeeklySchedule | null; scheduleLabel: string | null }) => void;
}

export const SupportScheduleEditor = ({ timezone, schedule, scheduleLabel, onChange }: Props) => {
  const enabled = !!timezone && !!schedule;
  const sched: WeeklySchedule = schedule || {};
  const emit = (patch: Partial<{ timezone: string | null; schedule: WeeklySchedule | null; scheduleLabel: string | null }>) =>
    onChange({ timezone, schedule, scheduleLabel, ...patch });
  const setDay = (day: DayKey, slots: ScheduleSlot[]) => emit({ schedule: { ...sched, [day]: slots } });

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label className="flex items-center gap-2"><Globe className="h-4 w-4" /> Timezone</Label>
        <p className="text-xs text-muted-foreground">Opening hours are evaluated in this timezone (daylight saving handled automatically). Leave empty to keep using the free-text support hours.</p>
        <Select
          value={timezone || "none"}
          onValueChange={(v) => {
            if (v === "none") emit({ timezone: null, schedule: null });
            else emit({ timezone: v, schedule: schedule || { mon: [{ open: "09:00", close: "17:00" }], tue: [{ open: "09:00", close: "17:00" }], wed: [{ open: "09:00", close: "17:00" }], thu: [{ open: "09:00", close: "17:00" }], fri: [{ open: "09:00", close: "17:00" }], sat: [], sun: [] } });
          }}
        >
          <SelectTrigger><SelectValue placeholder="No structured schedule" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No structured schedule</SelectItem>
            {COMMON_TIMEZONES.map((tz) => <SelectItem key={tz} value={tz}>{tz}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {enabled && (
        <>
          <div className="space-y-2">
            <Label htmlFor="schedule_label" className="flex items-center gap-2"><Clock className="h-4 w-4" /> Schedule label</Label>
            <p className="text-xs text-muted-foreground">How the assistant names these hours, e.g. "Shop and phone opening hours".</p>
            <Input id="schedule_label" value={scheduleLabel || ""} placeholder="Opening hours" onChange={(e) => emit({ scheduleLabel: e.target.value || null })} />
          </div>
          <div className="space-y-2">
            <Label className="flex items-center gap-2"><Clock className="h-4 w-4" /> Weekly schedule</Label>
            <p className="text-xs text-muted-foreground">A day without time slots is closed.</p>
            <div className="space-y-2">
              {DAYS.map(({ key, label }) => {
                const slots = sched[key] || [];
                return (
                  <div key={key} className="flex flex-wrap items-center gap-2">
                    <span className="w-24 text-sm">{label}</span>
                    {slots.length === 0 && <span className="text-xs text-muted-foreground">Closed</span>}
                    {slots.map((slot, i) => (
                      <div key={i} className="flex items-center gap-1">
                        <Input type="time" aria-label={`${label} opens`} className="w-28" value={slot.open}
                          onChange={(e) => setDay(key, slots.map((s, j) => (j === i ? { ...s, open: e.target.value } : s)))} />
                        <span>–</span>
                        <Input type="time" aria-label={`${label} closes`} className="w-28" value={slot.close}
                          onChange={(e) => setDay(key, slots.map((s, j) => (j === i ? { ...s, close: e.target.value } : s)))} />
                        <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label} slot`} onClick={() => setDay(key, slots.filter((_, j) => j !== i))}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <Button type="button" variant="ghost" size="sm" onClick={() => setDay(key, [...slots, { open: "09:00", close: "17:00" }])}>
                      <Plus className="h-4 w-4 mr-1" /> Add hours
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
