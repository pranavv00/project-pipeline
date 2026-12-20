import { handleCallback } from "../../../oauth";
import { oauthDeps } from "../../../runtime";
export const dynamic = "force-dynamic";
// https://nextjs.org/docs/app/api-reference/file-conventions/route
/** The provider's redirect target. Register this exact path as the OAuth redirect URI. */
export async function GET(request: Request) {
  return handleCallback(request, await oauthDeps());
}
