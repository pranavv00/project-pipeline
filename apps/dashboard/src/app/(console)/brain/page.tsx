import { BrainScreen } from "../../../screens/brain/brain";

export const metadata = { title: "Brain" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return <BrainScreen query={await searchParams} />;
}
