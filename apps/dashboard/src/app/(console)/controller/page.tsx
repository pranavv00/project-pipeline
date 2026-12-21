import { ControllerScreen } from "../../../screens/controller/controller";

export const metadata = { title: "Controller" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return <ControllerScreen query={await searchParams} />;
}
