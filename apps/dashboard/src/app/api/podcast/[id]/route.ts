import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { addPiece, answer, editedFile, removePodcast, retryPodcast } from "../../../../podcasts";
import { videoAnswer } from "../../../../range";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

/** Play or download the finished edit. Players seek in long films by asking for ranges. */
export async function GET(request: Request, { params }: Context) {
  return answer(request, async () => {
    const { file, size, name } = await editedFile((await params).id);
    const part = videoAnswer(request, size);
    if (part instanceof Response) return part;
    const { headers } = part;
    if (new URL(request.url).searchParams.has("download")) {
      const title = name.replace(/\.[^.]*$/, "") + "-edit.mp4";
      headers.set(
        "Content-Disposition",
        "attachment; filename*=UTF-8''" + encodeURIComponent(title).replace(/['()*]/g, escape),
      );
    }
    return new Response(
      Readable.toWeb(
        createReadStream(file, { start: part.start, end: part.end }),
      ) as ReadableStream,
      {
        status: part.status,
        headers,
      },
    );
  });
}

/** One piece of the recording, starting at the byte named by ?from=. */
export async function PUT(request: Request, { params }: Context) {
  return answer(request, async () => {
    const from = Number(new URL(request.url).searchParams.get("from"));
    const piece = Buffer.from(await request.arrayBuffer());
    return Response.json({ received: await addPiece((await params).id, from, piece) });
  });
}

/** Start a failed edit again. */
export async function POST(request: Request, { params }: Context) {
  return answer(request, async () => {
    await retryPodcast((await params).id);
    return new Response(null, { status: 204 });
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return answer(request, async () => {
    await removePodcast((await params).id);
    return new Response(null, { status: 204 });
  });
}
