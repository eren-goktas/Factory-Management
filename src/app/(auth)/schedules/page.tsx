import DailyPlan from "@/components/DailyPlan";
import ScheduleList from "./ScheduleList";

export default function SchedulesPage({ searchParams }: { searchParams: { day?: string } }) {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Schedules</h1>
      <DailyPlan day={searchParams.day} />
      <ScheduleList />
    </div>
  );
}
