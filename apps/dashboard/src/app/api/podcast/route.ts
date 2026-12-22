import { answer, createPodcast } from "../../../podcasts";

export const dynamic = "force-dynamic";

/** Announce a recording: its name, its size and that it is yours. The pieces follow by PUT. */
export async function POST(request: Request) {
  return answer(request, async () =>
    Response.json({ id: await createPodcast(await request.json().catch(() => null)) }),
  );
}
