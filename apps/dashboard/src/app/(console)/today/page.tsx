import { TodayScreen, type Query } from "../../../screens/today/today";

export const metadata = { title: "Today" };

export default async function Today({ searchParams }: { searchParams: Promise<Query> }) {
  return <TodayScreen query={await searchParams} />;
}
