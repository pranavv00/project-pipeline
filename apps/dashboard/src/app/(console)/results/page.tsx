import { ResultsScreen } from "../../../screens/results/results";

export const metadata = { title: "Results" };

// https://nextjs.org/docs/app/api-reference/file-conventions/page
/** The brand and how far the list is open live in the URL, so reload and Back keep both. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ brand?: string | string[]; show?: string | string[] }>;
}) {
  const { brand, show } = await searchParams;
  const wanted = Number(show);
  return (
    <ResultsScreen
      slug={typeof brand === "string" ? brand : undefined}
      show={Number.isInteger(wanted) && wanted > 0 ? wanted : undefined}
    />
  );
}
