import { TodayExperience } from "@/components/today-experience";
import { demoPlannerSnapshot } from "@/data/demo-planner";

export default function Home() {
  return <TodayExperience initialSnapshot={demoPlannerSnapshot} />;
}
