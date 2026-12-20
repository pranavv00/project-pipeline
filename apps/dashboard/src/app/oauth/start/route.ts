import { handleStart } from "../../../oauth";
import { oauthDeps } from "../../../runtime";
export const dynamic = "force-dynamic";
// https://nextjs.org/docs/app/api-reference/file-conventions/route
/** Begin connecting one brand's YouTube channel or Instagram account. */
export async function POST(request: Request) {
  return handleStart(request, await oauthDeps());
}
