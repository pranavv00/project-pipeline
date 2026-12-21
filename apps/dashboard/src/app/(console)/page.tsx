import { TodayScreen, type Query } from "../../screens/today/today";

export const metadata = { title: "Today" };

/** The console opens on Today. */
export default async function Home({ searchParams }: { searchParams: Promise<Query> }) {
  return <TodayScreen query={await searchParams} />;
}
