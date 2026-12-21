import { StylesScreen } from "../../../screens/styles/styles";

export const metadata = { title: "Styles" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return <StylesScreen query={await searchParams} />;
}
