import { AccountsScreen } from "../../../screens/accounts/accounts";

export const metadata = { title: "Accounts" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return <AccountsScreen query={await searchParams} />;
}
