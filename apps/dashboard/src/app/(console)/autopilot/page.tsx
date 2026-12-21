import { AutopilotScreen } from "../../../screens/autopilot/autopilot";

export const metadata = { title: "Autopilot" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return <AutopilotScreen query={await searchParams} />;
}
