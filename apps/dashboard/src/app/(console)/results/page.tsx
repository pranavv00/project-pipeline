import { ResultsScreen } from "../../../screens/results/results";

export const metadata = { title: "Results" };

// https://nextjs.org/docs/app/api-reference/file-conventions/page
/** Keep the same brand selected across rail navigation and reloads. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ brand?: string | string[] }>;
}) {
  const { brand } = await searchParams;
  return <ResultsScreen slug={typeof brand === "string" ? brand : undefined} />;
}
